"""
Eventos do calendário acadêmico (matrícula, rematrícula, extraordinária, ...)
a partir dos PDFs linkados em https://saa.unb.br/calendario-academico-graduacao/.

A página tem acordeões "Calendário de Verão", "Calendário por Atividade" e
"Calendário de Matrícula" com links do tipo
    "Calendário de Matrícula 2027.1 (15/12/2026)"
    "Calendário por Atividades 2027.1 (11/12/2026)"
    "Calendário de Verão de 2027 – 2026.4 (04/11/2026)"
A data entre parênteses é a VERSÃO do PDF: retificação sai como link novo com
outra data, então ficamos com a versão mais recente por (tipo, período). A URL
não é usada para identificar nada (o padrão de nome muda).

Fluxo: descobrir_pdfs (HTML) -> baixar_pdf (só https://saa.unb.br, sem seguir
redirect para outro host, limite de tamanho, %PDF) -> extrair_paginas_pdf
(pdfplumber, só leitura de texto) -> parse_matricula / parse_verao /
parse_atividades (funções puras sobre palavras/linhas/tabelas, testáveis sem
rede) -> validar_evento (linha suspeita NÃO é devolvida: gravar data errada é
pior que faltar; vira aviso).

Saída: lista de eventos no formato da tabela public.calendario_academico_eventos
(periodo, tipo, executor, ordem, data_inicio, data_fim [timestamptz ISO -03:00],
descricao, texto_bruto, fonte='scraper', pdf_url, pdf_versao).

Uso manual (sem banco):
  cd DBA/scraping
  python scraping_calendario_eventos.py                 # baixa e imprime resumo
  python scraping_calendario_eventos.py --saida x.json  # grava o JSON
  python scraping_calendario_eventos.py --arquivo m.pdf --tipo matricula
"""

import argparse
import io
import json
import re
import sys
import time
import unicodedata
from datetime import date, datetime, time as dtime, timedelta, timezone
from urllib.parse import urljoin, urlparse

import requests
from bs4 import BeautifulSoup

URL_CALENDARIO = "https://saa.unb.br/calendario-academico-graduacao/"
HOST_PERMITIDO = "saa.unb.br"
MAX_BYTES_PDF = 2 * 1024 * 1024
MAX_PAGINAS_PDF = 12
MAX_REDIRECTS = 3
TIMEOUT = (10, 60)
HEADERS = {"User-Agent": "Mozilla/5.0 (NoFluxo calendario-eventos)"}
TZ_BRASILIA = timezone(timedelta(hours=-3))

# Colunas do Calendário de Matrícula (tabela sem bordas): por coordenada x.
X_FIM_DATA = 180  # data: x0 < 180 (e o token tem cara de data/conectivo)
X_INICIO_DESCRICAO = 245  # executor: até aqui; descrição: x0 >= 245

# Janela de sanidade em torno do período de aulas.
DIAS_ANTES_AULAS = 120
DIAS_DEPOIS_AULAS = 60
MAX_DIAS_JANELA_CURTA = 60

SEQUENCIA_MATRICULA = [
    "matricula",
    "matricula_coordenacao",
    "processamento_matricula",
    "resultado_matricula",
    "ajuste_vagas_pre_rematricula",
    "rematricula",
    "rematricula_coordenacao",
    "processamento_rematricula",
    "resultado_rematricula",
    "ajuste_vagas_pre_extraordinaria",
    "matricula_extraordinaria",
    "solicitacao_sei_flexibilizacao",
]

# Eventos que duram poucos dias: intervalo > 60 dias é erro de digitação na fonte
# (ex.: 2026.2 "30/01 e 31/07/2026" no processamento, que devia ser 30/07).
TIPOS_JANELA_CURTA = set(SEQUENCIA_MATRICULA) - {"solicitacao_sei_flexibilizacao"}

# Tipos de um dia só: ordem = MMDD da data (ex.: 02/04 -> 402), estável quando
# uma retificação do PDF insere outro feriado no meio (a posição cronológica
# mudaria a chave dos seguintes e o loader pularia/duplicaria o evento errado).
TIPOS_DIA_UNICO = {
    "feriado",
    "ponto_facultativo",
    "marco_25pct",
    "marco_50pct",
    "marco_75pct",
}

PRECEDENCIA = ("matricula", "verao", "atividades")


class ParseErro(ValueError):
    """O PDF não tem a estrutura esperada (cabeçalho, período, tabela)."""


class DownloadRecusado(RuntimeError):
    """Download bloqueado pelas regras de segurança (host, tamanho, tipo)."""


# ---------------------------------------------------------------------------
# Utilitários de texto e data
# ---------------------------------------------------------------------------


def _sem_acento(s):
    return "".join(
        c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c)
    )


def _norm(s):
    """Minúsculas, sem acento, travessões como '-', espaços colapsados."""
    s = (s or "").replace("–", "-").replace("—", "-")
    return re.sub(r"\s+", " ", _sem_acento(s)).strip().lower()


def _limpa(s):
    return re.sub(r"\s+", " ", s or "").strip()


def _executor(s):
    return re.sub(r"\s*/\s*", "/", _limpa(s))


RE_DATA = re.compile(r"(?<![\d/])(\d{1,2})/(\d{1,2})(?:/(\d{4}))?(?![\d/])")
RE_DATA_BR = r"\d{2}/\d{2}/\d{4}"
RE_HORA_PREFIXO = re.compile(r"(\d{1,2})h(\d{2})?\s*(?:do\s+dia\s*)?$")
RE_ATE_PREFIXO = re.compile(
    r"\bate\b(?:\s+as)?\s*(?:\d{1,2}h(?:\d{2})?\s*)?(?:do\s+dia\s*)?$"
)
RE_COLUNA_DATA = re.compile(
    r"^(?:ate |a partir de )?\d{1,2}/\d{1,2}(?:/\d{4})?"
    r"(?:\s*(?:a|e)?\s*\d{1,2}/\d{1,2}/\d{4})?$"
)


def _data_br(texto):
    return datetime.strptime(texto, "%d/%m/%Y").date()


def _parece_coluna_data(celula):
    n = _norm(celula)
    return bool(RE_COLUNA_DATA.match(n)) or n.startswith("a qualquer momento")


def parse_coluna_data(texto):
    """
    Coluna "Data" -> (inicio: date|None, fim: date|None, formato).

    'DD/MM/AAAA'               -> dia (inicio = fim)
    'DD/MM a DD/MM/AAAA'       -> intervalo (ano só no fim; mês início > mês
                                  fim => início no ano anterior)
    'DD/MM e DD/MM/AAAA'       -> e_como_intervalo (a SAA escreve "e" querendo
                                  dizer intervalo)
    'DD/MM DD/MM/AAAA'         -> sem_conectivo
    'Até DD/MM/AAAA'           -> (None, fim)
    'A partir de DD/MM/AAAA'   -> (inicio, None)
    'A qualquer momento...'    -> (None, None)
    """
    n = _norm(texto)
    achados = list(RE_DATA.finditer(n))
    if not achados:
        if n.startswith("a qualquer momento") or n.startswith("a criterio"):
            return None, None, "sem_data"
        raise ValueError(f"coluna de data sem data: {texto!r}")

    ultimo = achados[-1]
    if not ultimo.group(3):
        raise ValueError(f"data final sem ano: {texto!r}")
    fim = date(int(ultimo.group(3)), int(ultimo.group(2)), int(ultimo.group(1)))

    if len(achados) == 1:
        if n.startswith("ate "):
            return None, fim, "ate"
        if n.startswith("a partir"):
            return fim, None, "a_partir"
        return fim, fim, "dia"

    primeiro = achados[0]
    mes_i = int(primeiro.group(2))
    if primeiro.group(3):
        ano_i = int(primeiro.group(3))
    else:
        ano_i = fim.year - 1 if mes_i > fim.month else fim.year
    inicio = date(ano_i, mes_i, int(primeiro.group(1)))

    meio = n[primeiro.end() : ultimo.start()]
    if re.search(r"\ba\b", meio):
        formato = "intervalo"
    elif re.search(r"\be\b", meio):
        formato = "e_como_intervalo"
    else:
        formato = "sem_conectivo"
    return inicio, fim, formato


def _mencoes_descricao(descricao, referencia):
    """
    Datas citadas na descrição, cada uma com hora (se houver) e papel:
    'fim' quando precedida de "até [às] [HHhMM] [do dia]", senão 'inicio'.
    Datas sem ano herdam o ano da próxima data com ano (ou da referência),
    recuando um ano quando o mês é maior (virada de ano).
    """
    n = _norm(descricao)
    achados = list(RE_DATA.finditer(n))
    out = []
    for i, m in enumerate(achados):
        dia, mes = int(m.group(1)), int(m.group(2))
        if m.group(3):
            ano = int(m.group(3))
        else:
            prox = next((x for x in achados[i + 1 :] if x.group(3)), None)
            if prox is not None:
                base = date(int(prox.group(3)), int(prox.group(2)), int(prox.group(1)))
            elif referencia is not None:
                base = referencia
            else:
                continue
            ano = base.year - 1 if mes > base.month else base.year
        try:
            d = date(ano, mes, dia)
        except ValueError:
            continue
        prefixo = n[max(0, m.start() - 45) : m.start()]
        hora = None
        mh = RE_HORA_PREFIXO.search(prefixo)
        if mh:
            h, mi = int(mh.group(1)), int(mh.group(2) or 0)
            if h <= 23 and mi <= 59:
                hora = (h, mi)
        papel = "fim" if RE_ATE_PREFIXO.search(prefixo) else "inicio"
        out.append({"data": d, "hora": hora, "papel": papel})
    return out


def _iso(d, hora, padrao):
    if d is None:
        return None
    t = dtime(*hora) if hora else padrao
    return datetime.combine(d, t, TZ_BRASILIA).isoformat()


def montar_evento(periodo, tipo, executor, texto_data, descricao, texto_bruto=None):
    """
    Monta um evento a partir da coluna de data + descrição. Horários só vêm da
    descrição ("de 07h do dia X até 23h59 do dia Y", "até às 12h do dia X");
    sem horário explícito: início 00:00 e fim 23:59:59 (fuso -03:00).
    Só datas COM horário ("HHh[MM] do dia DD/MM") definem a janela: divergência
    delas com a coluna vai em `_inconsistencias` (validar_evento rejeita). Data
    citada sem horário no meio da frase ("... vaga na matrícula até 01/03/2027")
    não é a janela do evento: divergência dela vira só `_avisos` (::warning::).
    "23h59" no fim vira 23:59:59 (o último minuto conta inteiro).
    """
    inicio, fim, formato = parse_coluna_data(texto_data)
    inconsistencias, avisos = [], []
    h_ini = h_fim = None
    todas = _mencoes_descricao(descricao or "", fim or inicio)
    mencoes = [m for m in todas if m["hora"] is not None]
    if mencoes:
        m_ini = next((m for m in mencoes if m["papel"] == "inicio"), None)
        m_fim = next((m for m in reversed(mencoes) if m["papel"] == "fim"), None)
        if len(mencoes) >= 2:
            m_ini = m_ini or mencoes[0]
            m_fim = m_fim or mencoes[-1]
        if m_ini is not None and inicio is not None:
            if m_ini["data"] != inicio:
                inconsistencias.append(
                    f"início na descrição ({m_ini['data']:%d/%m/%Y}) difere da "
                    f"coluna de data ({inicio:%d/%m/%Y})"
                )
            else:
                h_ini = m_ini["hora"]
        if m_fim is not None and fim is not None:
            if m_fim["data"] != fim:
                inconsistencias.append(
                    f"fim na descrição ({m_fim['data']:%d/%m/%Y}) difere da "
                    f"coluna de data ({fim:%d/%m/%Y})"
                )
            else:
                h_fim = m_fim["hora"]
    if h_fim == (23, 59):
        h_fim = (23, 59, 59)
    limites = {d for d in (inicio, fim) if d is not None}
    for m in todas:
        if m["hora"] is None and limites and m["data"] not in limites:
            avisos.append(
                f"data citada sem horário na descrição ({m['data']:%d/%m/%Y}) "
                "fora das datas da coluna; gravado pela coluna de data"
            )

    descricao = _limpa(descricao)
    return {
        "periodo": periodo,
        "tipo": tipo,
        "executor": _executor(executor),
        "ordem": 0,
        "data_inicio": _iso(inicio, h_ini, dtime(0, 0)),
        "data_fim": _iso(fim, h_fim, dtime(23, 59, 59)),
        "descricao": descricao,
        "texto_bruto": texto_bruto
        or " | ".join([_limpa(texto_data), _executor(executor), descricao]),
        "fonte": "scraper",
        "_formato": formato,
        "_inconsistencias": inconsistencias,
        "_avisos": avisos,
    }


def _evento_datas(periodo, tipo, inicio, fim, descricao, texto_bruto, executor=""):
    return {
        "periodo": periodo,
        "tipo": tipo,
        "executor": executor,
        "ordem": 0,
        "data_inicio": _iso(inicio, None, dtime(0, 0)),
        "data_fim": _iso(fim, None, dtime(23, 59, 59)),
        "descricao": descricao,
        "texto_bruto": texto_bruto,
        "fonte": "scraper",
        "_formato": "dia" if inicio == fim else "intervalo",
        "_inconsistencias": [],
    }


# ---------------------------------------------------------------------------
# Validação
# ---------------------------------------------------------------------------


def validar_evento(ev, aulas_inicio, aulas_fim):
    """
    Devolve a lista de motivos para NÃO gravar o evento (vazia = ok).
    - início posterior ao fim;
    - intervalo > 60 dias em eventos de janela curta (matrícula, rematrícula,
      processamento, resultado, ajuste, extraordinária);
    - datas da descrição divergentes da coluna de data;
    - datas fora de [início das aulas - 120 dias, fim das aulas + 60 dias].
    """
    motivos = list(ev.get("_inconsistencias") or [])
    ini = datetime.fromisoformat(ev["data_inicio"]) if ev.get("data_inicio") else None
    fim = datetime.fromisoformat(ev["data_fim"]) if ev.get("data_fim") else None

    if ini and fim and ini > fim:
        motivos.append(f"início posterior ao fim ({ini:%d/%m/%Y} > {fim:%d/%m/%Y})")
    if (
        ini
        and fim
        and ev.get("tipo") in TIPOS_JANELA_CURTA
        and (fim.date() - ini.date()).days > MAX_DIAS_JANELA_CURTA
    ):
        motivos.append(
            f"intervalo de {(fim.date() - ini.date()).days} dias (> "
            f"{MAX_DIAS_JANELA_CURTA} dias) para {ev['tipo']}"
        )
    if aulas_inicio and aulas_fim:
        piso = aulas_inicio - timedelta(days=DIAS_ANTES_AULAS)
        teto = aulas_fim + timedelta(days=DIAS_DEPOIS_AULAS)
        for rotulo, valor in (("início", ini), ("fim", fim)):
            if valor and not (piso <= valor.date() <= teto):
                motivos.append(
                    f"{rotulo} {valor:%d/%m/%Y} fora da janela do período "
                    f"[{piso:%d/%m/%Y}, {teto:%d/%m/%Y}]"
                )
    return motivos


def _filtrar_validos(periodo, eventos, aulas_inicio, aulas_fim):
    validos, rejeitados, avisos = [], [], []
    for ev in eventos:
        motivos = validar_evento(ev, aulas_inicio, aulas_fim)
        if motivos:
            rejeitados.append({"evento": ev, "motivos": motivos})
            avisos.append(
                f"{periodo} {ev['tipo']} ({ev['executor'] or '-'}): NÃO gravado — "
                f"{'; '.join(motivos)}. Texto: {ev['texto_bruto'][:160]!r}"
            )
        else:
            validos.append(ev)
            for aviso in ev.get("_avisos") or []:
                avisos.append(
                    f"{periodo} {ev['tipo']} ({ev['executor'] or '-'}): {aviso}. "
                    f"Texto: {ev['texto_bruto'][:160]!r}"
                )
    return validos, rejeitados, avisos


def _mmdd(ev):
    valor = ev.get("data_inicio") or ev.get("data_fim")
    if not valor:
        return 0
    d = datetime.fromisoformat(valor)
    return d.month * 100 + d.day


def atribuir_ordem(eventos):
    """
    Tipos de dia único (TIPOS_DIA_UNICO): ordem = MMDD da data (02/04 -> 402,
    cabe em smallint), que não muda quando uma retificação insere outro
    feriado. Demais tipos: 0; havendo mais de uma janela no mesmo (periodo,
    tipo, executor), 0, 1, 2... pelo início. Colisão de chave (dois feriados no
    mesmo dia) é resolvida depois por `consolidar` (primeiro vence, com aviso).
    """
    grupos = {}
    for ev in eventos:
        if ev["tipo"] in TIPOS_DIA_UNICO:
            ev["ordem"] = _mmdd(ev)
            continue
        grupos.setdefault((ev["periodo"], ev["tipo"], ev["executor"]), []).append(ev)
    for lista in grupos.values():
        lista.sort(key=lambda e: e["data_inicio"] or e["data_fim"] or "")
        for i, ev in enumerate(lista):
            ev["ordem"] = i
    return eventos


def consolidar(eventos):
    """Remove duplicatas de (periodo, tipo, executor, ordem): o primeiro vence."""
    vistos, out = {}, []
    avisos = []
    for ev in eventos:
        chave = (ev["periodo"], ev["tipo"], ev["executor"], ev["ordem"])
        if chave in vistos:
            outro = vistos[chave]
            if (outro["data_inicio"], outro["data_fim"]) != (
                ev["data_inicio"],
                ev["data_fim"],
            ):
                avisos.append(
                    f"{ev['periodo']} {ev['tipo']}: fontes divergem "
                    f"({outro['data_inicio']}..{outro['data_fim']} vs "
                    f"{ev['data_inicio']}..{ev['data_fim']}); mantido o primeiro."
                )
            continue
        vistos[chave] = ev
        out.append(ev)
    return out, avisos


def _publico(ev):
    return {k: v for k, v in ev.items() if not k.startswith("_")}


# ---------------------------------------------------------------------------
# Calendário de Matrícula (1 página, tabela sem bordas -> coordenadas x)
# ---------------------------------------------------------------------------


def _agrupar_linhas(palavras, tolerancia=2.5):
    """[(top, [palavras ordenadas por x])], juntando tops próximos."""
    linhas = []
    for w in sorted(palavras, key=lambda w: (w["top"], w["x0"])):
        if linhas and abs(linhas[-1][0] - w["top"]) <= tolerancia:
            linhas[-1][1].append(w)
        else:
            linhas.append([w["top"], [w]])
    return [(top, sorted(ws, key=lambda w: w["x0"])) for top, ws in linhas]


def _texto(ws):
    return " ".join(w["text"] for w in ws)


def _juntar_linhas(textos):
    out = ""
    for t in textos:
        t = t.strip()
        if not t:
            continue
        if out.endswith("-"):
            out += t
        else:
            out = f"{out} {t}" if out else t
    return out


def _token_coluna_data(texto):
    n = _norm(texto)
    return bool(re.fullmatch(r"\d{1,2}/\d{1,2}(?:/\d{4})?", n)) or n in ("a", "e")


def classificar_matricula(descricao):
    d = _norm(descricao)
    regras = [
        (
            "ajuste_vagas_pre_extraordinaria",
            "ajuste de vagas" in d and "extraordin" in d,
        ),
        ("ajuste_vagas_pre_rematricula", "ajuste de vagas" in d),
        ("resultado_rematricula", d.startswith("resultado da rematr")),
        ("resultado_matricula", d.startswith("resultado da matr")),
        ("processamento_rematricula", d.startswith("processamento das rematr")),
        ("processamento_matricula", d.startswith("processamento das matr")),
        ("solicitacao_sei_flexibilizacao", "via sei" in d),
        ("matricula_extraordinaria", d.startswith("matricula extraordin")),
        ("rematricula_coordenacao", "rematr" in d and "nao permitem" in d),
        ("rematricula", "rematr" in d),
        ("matricula_coordenacao", "nao permitem" in d),
        ("matricula", re.search(r"solicitacao ?de matr", d) is not None),
    ]
    return next((tipo for tipo, ok in regras if ok), None)


def _cabecalho_matricula(linhas_pagina):
    texto = _norm("\n".join(_texto(ws) for _, ws in linhas_pagina))
    m_per = re.search(r"disciplina\s+(\d{4}\.[12])\b", texto)
    m_ini = re.search(r"inicio:\s*(" + RE_DATA_BR + ")", texto)
    m_fim = re.search(r"termino:\s*(" + RE_DATA_BR + ")", texto)
    if not (m_per and m_ini and m_fim):
        raise ParseErro(
            "cabeçalho do Calendário de Matrícula incompleto (período/Início/Término)"
        )
    top_termino = next(
        top for top, ws in linhas_pagina if "termino:" in _norm(_texto(ws))
    )
    top_obs = next(
        (
            top
            for top, ws in linhas_pagina
            if _norm(ws[0]["text"]).startswith("observa")
        ),
        float("inf"),
    )
    return (
        m_per.group(1),
        _data_br(m_ini.group(1)),
        _data_br(m_fim.group(1)),
        top_termino,
        top_obs,
    )


def parse_matricula(paginas, periodo_esperado=None):
    """
    Calendário de Matrícula: 1 página; colunas por x (data < 180, executor
    180–245, descrição >= 245). Cada linha da coluna de data é uma âncora; as
    linhas de executor/descrição vão para a âncora mais próxima em y (as
    descrições de 2 linhas ficam centradas na célula).
    """
    if not paginas:
        raise ParseErro("PDF sem páginas")
    palavras = paginas[0]["palavras"]
    linhas_pagina = _agrupar_linhas(palavras)
    periodo, aulas_ini, aulas_fim, top_ini, top_fim = _cabecalho_matricula(
        linhas_pagina
    )
    if periodo_esperado and periodo != periodo_esperado:
        raise ParseErro(f"PDF é do {periodo}, link dizia {periodo_esperado}")

    corpo = [w for w in palavras if top_ini + 3 < w["top"] < top_fim - 1]
    col_data, col_exec, col_desc = [], [], []
    for w in corpo:
        if w["x0"] < X_FIM_DATA and _token_coluna_data(w["text"]):
            col_data.append(w)
        elif w["x0"] < X_INICIO_DESCRICAO:
            col_exec.append(w)
        else:
            col_desc.append(w)

    ancoras = [
        {"top": top, "data": _texto(ws), "exec": [], "desc": []}
        for top, ws in _agrupar_linhas(col_data)
    ]
    if not ancoras:
        raise ParseErro("nenhuma linha com data na tabela do Calendário de Matrícula")

    def mais_proxima(top):
        return min(ancoras, key=lambda a: abs(a["top"] - top))

    for top, ws in _agrupar_linhas(col_exec):
        mais_proxima(top)["exec"].append(_texto(ws))
    for top, ws in _agrupar_linhas(col_desc):
        mais_proxima(top)["desc"].append(_texto(ws))

    avisos, eventos = [], []
    for a in ancoras:
        descricao = _juntar_linhas(a["desc"])
        executor = " ".join(a["exec"])
        tipo = classificar_matricula(descricao)
        if tipo is None:
            avisos.append(
                f"{periodo}: linha não reconhecida, ignorada: "
                f"{a['data']} | {executor} | {descricao[:120]!r}"
            )
            continue
        try:
            eventos.append(montar_evento(periodo, tipo, executor, a["data"], descricao))
        except ValueError as e:
            avisos.append(f"{periodo} {tipo}: data ilegível ({e}); ignorado.")

    tipos = [e["tipo"] for e in eventos]
    if tipos != SEQUENCIA_MATRICULA:
        avisos.append(
            f"{periodo}: sequência de eventos difere da esperada "
            f"({len(tipos)} eventos: {tipos})"
        )

    eventos.append(
        _evento_datas(
            periodo,
            "periodo_aulas",
            aulas_ini,
            aulas_fim,
            "Período de aulas",
            f"Início: {aulas_ini:%d/%m/%Y} | Término: {aulas_fim:%d/%m/%Y}",
        )
    )
    validos, rejeitados, avisos_val = _filtrar_validos(
        periodo, eventos, aulas_ini, aulas_fim
    )
    atribuir_ordem(validos)
    return {
        "periodo": periodo,
        "eventos": [_publico(e) for e in validos],
        "rejeitados": rejeitados,
        "avisos": avisos + avisos_val,
    }


# ---------------------------------------------------------------------------
# Tabelas (Verão e Atividades) e legenda
# ---------------------------------------------------------------------------


def _linhas_de_tabelas(paginas):
    """
    Linhas de tabela no formato (categoria, executor, data, descrição).
    A célula de data é a primeira com cara de data; executor é a célula logo
    antes dela (se preenchida); categoria = células anteriores, preenchida para
    baixo quando vazia. Tabelas-fantasma de 1 coluna são ignoradas.
    """
    categoria = ""
    for pagina in paginas:
        for tabela in pagina.get("tabelas") or []:
            if not tabela or max(len(r or []) for r in tabela) < 2:
                continue
            for linha in tabela:
                celulas = [_limpa(c) for c in (linha or [])]
                idx = next(
                    (i for i, c in enumerate(celulas) if c and _parece_coluna_data(c)),
                    None,
                )
                if idx is None:
                    continue
                executor = celulas[idx - 1] if idx >= 1 else ""
                antes = [c for c in celulas[: max(idx - 1, 0)] if c]
                if antes:
                    categoria = " ".join(antes)
                descricao = " ".join(c for c in celulas[idx + 1 :] if c)
                yield categoria, executor, celulas[idx], descricao


RE_LEGENDA = re.compile(
    r"(\d{2}/\d{2}(?:/\d{4})?)\s+-\s+(.+?)(?=\s+\d{2}/\d{2}(?:/\d{4})?\s+-\s+|$)"
)


def _itens_legenda(paginas):
    for pagina in paginas:
        for linha in (pagina.get("texto") or "").splitlines():
            for m in RE_LEGENDA.finditer(linha.strip()):
                desc = re.sub(r"(\s+(?:\d{1,2}|[DSTQ]))+\s*$", "", m.group(2)).strip()
                yield m.group(1), desc


def _data_legenda(texto, periodo):
    partes = texto.split("/")
    dia, mes = int(partes[0]), int(partes[1])
    if len(partes) == 3:
        return date(int(partes[2]), mes, dia)
    ano = int(periodo[:4])
    if periodo.endswith(".4") and mes <= 6:
        ano += 1
    return date(ano, mes, dia)


def _classificar_marco(desc_n):
    """Peças de período/marcos: devolve chave interna ou None."""
    if desc_n.startswith("primeiro dia letivo"):
        return "letivo_ini"
    if desc_n.startswith("ultimo dia letivo"):
        return "letivo_fim"
    if desc_n.startswith("primeiro dia de aulas") or desc_n.startswith(
        "inicio do periodo de aulas"
    ):
        return "aulas_ini"
    if desc_n.startswith("ultimo dia de aulas") or desc_n.startswith(
        "termino do periodo de aulas"
    ):
        return "aulas_fim"
    m = re.match(r"(25|50|75)\s*% d[eo] (?:realizacao|periodo de aulas)", desc_n)
    if m:
        return f"marco_{m.group(1)}pct"
    return None


def classificar_atividade(descricao, categoria=""):
    """Só os tipos que interessam do Calendário por Atividades (best-effort)."""
    d, c = _norm(descricao), _norm(categoria)
    if d.startswith("retirada de disciplina"):
        return "retirada_disciplina"
    if d.startswith("suspensao das atividades curriculares de um componente") or (
        d.startswith("trancamento parcial")
    ):
        return "trancamento_parcial"
    if d.startswith("suspensao de todas as atividades") or d.startswith(
        "trancamento geral"
    ):
        return "trancamento_geral"
    if d.startswith("registro/consolidacao das turmas") or (
        "mencao final" in c and "revisao" not in c and "consolida" in d
    ):
        return "mencao_final_consolidacao"
    if d.startswith("processamento dos desligamentos"):
        return "desligamento_processamento"
    return None


def _periodo_do_texto(paginas, padrao):
    texto = _norm(" ".join(p.get("texto") or "" for p in paginas))
    m = re.search(padrao, texto)
    return m.group(1) if m else None


def _parse_tabelado(paginas, periodo, aceita_matricula):
    """Núcleo comum de Verão e Atividades."""
    eventos, avisos, pecas = [], [], {}
    for categoria, executor, texto_data, descricao in _linhas_de_tabelas(paginas):
        dn = _norm(descricao)
        marco = _classificar_marco(dn)
        if marco:
            try:
                ini, fim, _ = parse_coluna_data(texto_data)
            except ValueError:
                continue
            pecas.setdefault(marco, (ini or fim, f"{texto_data} | {descricao}"))
            continue
        tipo = classificar_atividade(descricao, categoria)
        if tipo is None and aceita_matricula:
            tipo = classificar_matricula(descricao)
        if tipo is None:
            continue
        bruto = " | ".join(x for x in (categoria, executor, texto_data, descricao) if x)
        try:
            eventos.append(
                montar_evento(periodo, tipo, executor, texto_data, descricao, bruto)
            )
        except ValueError as e:
            avisos.append(f"{periodo} {tipo}: data ilegível ({e}); ignorado.")

    feriados = []
    for texto_data, desc in _itens_legenda(paginas):
        try:
            d = _data_legenda(texto_data, periodo)
        except ValueError:
            continue
        dn = _norm(desc)
        marco = _classificar_marco(dn)
        if marco:
            pecas.setdefault(marco, (d, f"{texto_data} - {desc}"))
            continue
        tipo = "ponto_facultativo" if "ponto facultativo" in dn else "feriado"
        feriados.append(
            _evento_datas(periodo, tipo, d, d, desc, f"{texto_data} - {desc}")
        )

    for tipo, (a, b) in (
        ("periodo_letivo", ("letivo_ini", "letivo_fim")),
        ("periodo_aulas", ("aulas_ini", "aulas_fim")),
    ):
        if a in pecas and b in pecas:
            eventos.append(
                _evento_datas(
                    periodo,
                    tipo,
                    pecas[a][0],
                    pecas[b][0],
                    (
                        "Período letivo"
                        if tipo == "periodo_letivo"
                        else "Período de aulas"
                    ),
                    f"{pecas[a][1]} / {pecas[b][1]}",
                )
            )
    for chave in ("marco_25pct", "marco_50pct", "marco_75pct"):
        if chave in pecas:
            d, bruto = pecas[chave]
            eventos.append(
                _evento_datas(
                    periodo, chave, d, d, f"{chave[6:8]}% do período de aulas", bruto
                )
            )
    eventos.extend(feriados)
    return eventos, avisos, pecas


def _referencia(pecas, eventos):
    if "aulas_ini" in pecas and "aulas_fim" in pecas:
        return pecas["aulas_ini"][0], pecas["aulas_fim"][0]
    if "letivo_ini" in pecas and "letivo_fim" in pecas:
        return pecas["letivo_ini"][0], pecas["letivo_fim"][0]
    return None, None


def _finalizar(periodo, eventos, avisos, aulas_ini, aulas_fim):
    if aulas_ini is None:
        raise ParseErro(f"{periodo}: sem período de aulas/letivo para validar as datas")
    validos, rejeitados, avisos_val = _filtrar_validos(
        periodo, eventos, aulas_ini, aulas_fim
    )
    atribuir_ordem(validos)
    validos, avisos_dup = consolidar(validos)
    return {
        "periodo": periodo,
        "eventos": [_publico(e) for e in validos],
        "rejeitados": rejeitados,
        "avisos": avisos + avisos_val + avisos_dup,
    }


def parse_verao(paginas, periodo_esperado=None):
    """
    Calendário de Verão (.4): tabela Executor | Data | Evento (matrícula,
    processamento, resultado, extraordinária; sem rematrícula), legenda com
    período letivo/aulas/marcos/feriados e, na pág. 2, trancamento/consolidação.
    """
    periodo = _periodo_do_texto(paginas, r"(\d{4}\.4)\s*\(verao\)") or periodo_esperado
    if not periodo:
        raise ParseErro("período de verão (AAAA.4) não encontrado no PDF")
    if periodo_esperado and periodo != periodo_esperado:
        raise ParseErro(f"PDF é do {periodo}, link dizia {periodo_esperado}")

    eventos, avisos, pecas = _parse_tabelado(paginas, periodo, aceita_matricula=True)
    texto = _norm(" ".join(p.get("texto") or "" for p in paginas))
    m = re.search(
        r"periodo letivo:?\s*(" + RE_DATA_BR + r")\s*a\s*(" + RE_DATA_BR + ")", texto
    )
    if m and not any(e["tipo"] == "periodo_letivo" for e in eventos):
        ini, fim = _data_br(m.group(1)), _data_br(m.group(2))
        bruto = f"Período letivo: {m.group(1)} a {m.group(2)}"
        pecas.setdefault("letivo_ini", (ini, bruto))
        pecas.setdefault("letivo_fim", (fim, bruto))
        eventos.append(
            _evento_datas(periodo, "periodo_letivo", ini, fim, "Período letivo", bruto)
        )
    if not any(e["tipo"] == "matricula" for e in eventos):
        avisos.append(f"{periodo}: tabela de matrícula do verão não encontrada")
    aulas_ini, aulas_fim = _referencia(pecas, eventos)
    return _finalizar(periodo, eventos, avisos, aulas_ini, aulas_fim)


def parse_atividades(paginas, periodo_esperado=None):
    """
    Calendário por Atividades (Word, ~5 págs.): tabelas Categoria | Executor |
    Data | Descrição. Best-effort: período letivo/aulas, marcos 25/50/75%,
    retirada, trancamentos, consolidação de menção, desligamento e feriados da
    legenda ('DD/MM - Descrição'). Eventos de matrícula vêm do PDF próprio.
    """
    periodo = (
        _periodo_do_texto(paginas, r"(\d{4}\.[12])\s+calendario universitario")
        or periodo_esperado
    )
    if not periodo:
        raise ParseErro("período (AAAA.1/.2) não encontrado no PDF de atividades")
    if periodo_esperado and periodo != periodo_esperado:
        raise ParseErro(f"PDF é do {periodo}, link dizia {periodo_esperado}")
    eventos, avisos, pecas = _parse_tabelado(paginas, periodo, aceita_matricula=False)
    aulas_ini, aulas_fim = _referencia(pecas, eventos)
    return _finalizar(periodo, eventos, avisos, aulas_ini, aulas_fim)


PARSERS = {
    "matricula": parse_matricula,
    "verao": parse_verao,
    "atividades": parse_atividades,
}


# ---------------------------------------------------------------------------
# Descoberta de links
# ---------------------------------------------------------------------------

_VERSAO = r"\(\s*(\d{2}/\d{2}/\d{4})\s*\)"
# Nos links reconhecidos pelo texto a versão é opcional: sem "(dd/mm/aaaa)" o
# link ainda vale (como a versão mais antiga possível) e gera aviso.
_VERSAO_OPCIONAL = r"(?:\s*" + _VERSAO + r")?"
RE_LINKS = {
    "matricula": re.compile(
        r"calendario de matricula\D*?(\d{4}\.[12])(?!\d)" + _VERSAO_OPCIONAL
    ),
    "atividades": re.compile(
        r"calendario por atividades?\D*?(\d{4}\.[12])(?!\d)" + _VERSAO_OPCIONAL
    ),
    "verao": re.compile(r"calendario de verao.*?(\d{4}\.4)(?!\d)" + _VERSAO_OPCIONAL),
}
RE_LINK_GENERICO = re.compile(r"(\d{4}\.[124])\s*" + _VERSAO)


def _titulo_acordeao(a, soup):
    for anc in a.parents:
        ident = anc.get("id") if hasattr(anc, "get") else None
        if ident:
            header = soup.find(attrs={"aria-controls": ident})
            if header is not None:
                return _norm(header.get_text(" ", strip=True))
        classes = anc.get("class") or [] if hasattr(anc, "get") else []
        if any("accordion-content" in c for c in classes):
            header = anc.find_previous_sibling(
                class_=lambda c: c and "accordion-header" in c
            )
            if header is not None:
                return _norm(header.get_text(" ", strip=True))
    return ""


def _tipo_do_titulo(titulo):
    if "verao" in titulo:
        return "verao"
    if "atividade" in titulo:
        return "atividades"
    if "matricula" in titulo:
        return "matricula"
    return None


def _classificar_link(a, soup):
    texto = _norm(a.get_text(" ", strip=True))
    for tipo, rx in RE_LINKS.items():
        m = rx.search(texto)
        if m:
            return tipo, m.group(1), m.group(2)
    m = RE_LINK_GENERICO.search(texto)
    if not m:
        return None
    tipo = _tipo_do_titulo(_titulo_acordeao(a, soup))
    if tipo is None:
        return None
    if (tipo == "verao") != m.group(1).endswith(".4"):
        return None
    return tipo, m.group(1), m.group(2)


def descobrir_pdfs(html, base_url=URL_CALENDARIO, avisos=None):
    """
    Links de PDF de calendário na página, um por (tipo, período): o de versão
    (data entre parênteses) mais recente; empate -> o que aparece por último.
    Link reconhecido pelo texto sem "(dd/mm/aaaa)": versao=None, conta como a
    versão mais antiga possível (só é usado sem outro do mesmo período) e gera
    um aviso por link em `avisos` (se informada).
    """
    soup = BeautifulSoup(html, "html.parser")
    escolhidos = {}
    for a in soup.find_all("a", href=True):
        url = urljoin(base_url, a["href"].strip())
        if not urlparse(url).path.lower().endswith(".pdf"):
            continue
        info = _classificar_link(a, soup)
        if info is None:
            continue
        tipo, periodo, versao_txt = info
        if versao_txt is None:
            versao = None
            if avisos is not None:
                avisos.append(
                    f"link do calendário {tipo} {periodo} sem data de versão "
                    f"'(dd/mm/aaaa)': {_limpa(a.get_text(' ', strip=True))!r} "
                    f"({url}); tratado como a versão mais antiga"
                )
        else:
            try:
                versao = _data_br(versao_txt)
            except ValueError:
                continue
        atual = escolhidos.get((tipo, periodo))
        if atual is None or (versao or date.min) >= (atual["versao"] or date.min):
            escolhidos[(tipo, periodo)] = {
                "tipo_calendario": tipo,
                "periodo": periodo,
                "versao": versao,
                "url": url,
                "texto": _limpa(a.get_text(" ", strip=True)),
            }
    return sorted(
        escolhidos.values(),
        key=lambda x: (PRECEDENCIA.index(x["tipo_calendario"]), x["periodo"]),
    )


# ---------------------------------------------------------------------------
# Download e extração
# ---------------------------------------------------------------------------


def _nova_sessao():
    s = requests.Session()
    s.headers.update(HEADERS)
    return s


def _validar_url(url):
    p = urlparse(url)
    if p.scheme != "https":
        raise DownloadRecusado(f"esquema não permitido (só https): {url}")
    if (p.hostname or "").lower() != HOST_PERMITIDO:
        raise DownloadRecusado(f"host não permitido (só {HOST_PERMITIDO}): {url}")
    if p.port not in (None, 443) or p.username or p.password:
        raise DownloadRecusado(f"URL com porta/credenciais não permitida: {url}")


def baixar_pdf(url, session=None, max_bytes=MAX_BYTES_PDF, timeout=TIMEOUT):
    """
    Baixa o PDF em memória. Só https://saa.unb.br; redirects seguidos à mão e
    revalidados (redirect para outro host = recusa); limite de tamanho pelo
    Content-Length e pelo stream; Content-Type de PDF e assinatura %PDF.
    """
    session = session or _nova_sessao()
    atual = url
    for _ in range(MAX_REDIRECTS + 1):
        _validar_url(atual)
        resp = session.get(atual, stream=True, timeout=timeout, allow_redirects=False)
        try:
            if resp.status_code in (301, 302, 303, 307, 308):
                destino = resp.headers.get("Location")
                if not destino:
                    raise DownloadRecusado("redirect sem Location")
                atual = urljoin(atual, destino)
                continue
            if resp.status_code != 200:
                raise DownloadRecusado(f"HTTP {resp.status_code} em {atual}")
            ctype = (resp.headers.get("Content-Type") or "").lower()
            if "pdf" not in ctype and "octet-stream" not in ctype:
                raise DownloadRecusado(f"Content-Type inesperado: {ctype!r}")
            declarado = str(resp.headers.get("Content-Length") or "")
            if declarado.isdigit() and int(declarado) > max_bytes:
                raise DownloadRecusado(
                    f"tamanho declarado {declarado} bytes > limite {max_bytes}"
                )
            buf = bytearray()
            for pedaco in resp.iter_content(chunk_size=64 * 1024):
                buf.extend(pedaco)
                if len(buf) > max_bytes:
                    raise DownloadRecusado(f"tamanho > limite de {max_bytes} bytes")
            if not bytes(buf[:5]).startswith(b"%PDF"):
                raise DownloadRecusado("conteúdo não começa com %PDF")
            return bytes(buf)
        finally:
            resp.close()
    raise DownloadRecusado(f"redirects demais a partir de {url}")


def extrair_paginas_pdf(conteudo, max_paginas=MAX_PAGINAS_PDF):
    """
    pdfplumber (pdfminer) só lê texto/coordenadas: nada do PDF é executado.
    Devolve [{palavras: [{text, x0, top}], texto, tabelas}] por página.
    """
    import pdfplumber  # import tardio: os parsers/testes não dependem dele

    paginas = []
    with pdfplumber.open(io.BytesIO(conteudo)) as pdf:
        if len(pdf.pages) > max_paginas:
            raise ParseErro(f"PDF com {len(pdf.pages)} páginas (> {max_paginas})")
        for pg in pdf.pages:
            paginas.append(
                {
                    "palavras": [
                        {
                            "text": w["text"],
                            "x0": float(w["x0"]),
                            "top": float(w["top"]),
                        }
                        for w in pg.extract_words()
                    ],
                    "texto": pg.extract_text() or "",
                    "tabelas": pg.extract_tables() or [],
                }
            )
    return paginas


def baixar_pagina(url=URL_CALENDARIO, session=None, tentativas=3, espera=10):
    session = session or _nova_sessao()
    for i in range(tentativas):
        try:
            resp = session.get(url, timeout=TIMEOUT)
            resp.raise_for_status()
            return resp.text
        except requests.exceptions.RequestException:
            if i == tentativas - 1:
                raise
            time.sleep(espera)
    raise RuntimeError("tentativas deve ser > 0")


def coletar_eventos(url=URL_CALENDARIO, session=None, html=None, extrator=None):
    """
    Descobre, baixa e interpreta os PDFs. Falha em UM PDF (download, parse)
    vira aviso e a coleta segue com os demais. Devolve
    {"eventos": [...], "avisos": [...], "pdfs": [...]}.
    """
    session = session or _nova_sessao()
    extrator = extrator or extrair_paginas_pdf
    if html is None:
        html = baixar_pagina(url, session)
    avisos, pdfs, todos = [], [], []
    links = descobrir_pdfs(html, base_url=url, avisos=avisos)
    if not links:
        avisos.append(f"nenhum link de PDF de calendário encontrado em {url}")
    for link in links:
        versao_iso = link["versao"].isoformat() if link["versao"] else None
        rotulo = f"{link['tipo_calendario']} {link['periodo']} " + (
            f"(versão {link['versao']:%d/%m/%Y})" if link["versao"] else "(sem versão)"
        )
        try:
            conteudo = baixar_pdf(link["url"], session=session)
            paginas = extrator(conteudo)
            res = PARSERS[link["tipo_calendario"]](
                paginas, periodo_esperado=link["periodo"]
            )
        except Exception as e:  # um PDF ruim não pode derrubar os outros
            avisos.append(
                f"Calendário {rotulo}: falhou ({type(e).__name__}: {e}); "
                "seguindo com os demais."
            )
            continue
        avisos.extend(res["avisos"])
        for ev in res["eventos"]:
            ev["pdf_url"] = link["url"]
            ev["pdf_versao"] = versao_iso
        todos.extend(res["eventos"])
        pdfs.append(
            {
                **{k: v for k, v in link.items() if k != "versao"},
                "versao": versao_iso,
                "eventos": len(res["eventos"]),
                "rejeitados": len(res["rejeitados"]),
            }
        )
    eventos, avisos_dup = consolidar(todos)
    return {"eventos": eventos, "avisos": avisos + avisos_dup, "pdfs": pdfs}


def _imprimir_resumo(saida, stream=sys.stdout):
    for pdf in saida.get("pdfs", []):
        print(
            f"  {pdf['tipo_calendario']:<10} {pdf['periodo']} "
            f"v{pdf['versao'] or '(sem versão)'}: "
            f"{pdf['eventos']} evento(s), {pdf['rejeitados']} rejeitado(s)",
            file=stream,
        )
    for aviso in saida.get("avisos", []):
        print(f"::warning::{aviso}", file=stream)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--saida", help="grava o JSON de eventos neste caminho")
    ap.add_argument("--arquivo", help="interpreta um PDF local (verificação manual)")
    ap.add_argument("--tipo", choices=sorted(PARSERS), default="matricula")
    ap.add_argument("--periodo", help="período esperado (com --arquivo)")
    args = ap.parse_args(argv)

    if args.arquivo:
        with open(args.arquivo, "rb") as f:
            paginas = extrair_paginas_pdf(f.read())
        res = PARSERS[args.tipo](paginas, periodo_esperado=args.periodo)
        saida = {
            "eventos": res["eventos"],
            "avisos": res["avisos"],
            "rejeitados": [
                {"tipo": r["evento"]["tipo"], "motivos": r["motivos"]}
                for r in res["rejeitados"]
            ],
        }
    else:
        saida = coletar_eventos()
        _imprimir_resumo(saida)

    texto = json.dumps(saida, ensure_ascii=False, indent=2)
    if args.saida:
        with open(args.saida, "w", encoding="utf-8") as f:
            f.write(texto)
        print(f"{len(saida['eventos'])} evento(s) gravados em {args.saida}")
    else:
        print(texto)
    return 0 if saida["eventos"] else 1


if __name__ == "__main__":
    sys.exit(main())
