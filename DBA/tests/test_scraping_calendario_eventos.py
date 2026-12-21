"""
Testes do scraper de eventos do calendário (DBA/scraping/scraping_calendario_eventos.py).

Sem rede e sem PDF: os parsers recebem "páginas" já extraídas (palavras com
coordenadas, texto e tabelas), montadas aqui como fixtures que reproduzem o
layout dos PDFs reais da SAA (Calendário de Matrícula 2027.1 / 2026.2, Verão
2026.4 e Atividades 2027.1).
"""

from datetime import date, datetime, timedelta, timezone

import pytest

from DBA.scraping import scraping_calendario_eventos as sce

TZ = timezone(timedelta(hours=-3))


def dt(*args):
    return datetime(*args, tzinfo=TZ)


def iso(texto):
    return datetime.fromisoformat(texto) if texto else None


# ---------------------------------------------------------------------------
# Fixtures de palavras {text, x0, top}
# ---------------------------------------------------------------------------


def _linha(top, x0, texto):
    """Quebra `texto` em palavras com x0 crescente, como o pdfplumber devolve."""
    palavras, x = [], x0
    for w in texto.split():
        palavras.append({"text": w, "x0": round(x, 1), "top": top})
        x += len(w) * 4.6 + 3
    return palavras


def _palavras(linhas):
    out = []
    for top, x0, texto in linhas:
        out.extend(_linha(top, x0, texto))
    return out


CABECALHO_2027_1 = [
    (115.7, 338.2, "Universidade de Brasília"),
    (166.5, 154.7, "CALENDÁRIO DE MATRÍCULA EM DISCIPLINA 2027.1"),
    (201.4, 327.2, "Período de aulas:"),
    (221.3, 328.1, "Início: 15/03/2027"),
    (241.2, 317.1, "Término: 16/07/2027"),
]

LINHAS_2027_1 = CABECALHO_2027_1 + [
    (
        275.8,
        248.8,
        "Período para solicitação de matrícula de 07h do dia 24/02 até 23h59 do "
        "dia 01/03/2027 no SIGAA > Portal Discente > Ensino > Matrícula on-",
    ),
    (284.9, 88.9, "24/02 a 01/03/2027"),
    (284.9, 188.8, "Estudante"),
    (284.9, 248.8, "line > Realizar Matrícula."),
    (308.7, 88.9, "24/02 a 01/03/2027"),
    (308.7, 183.1, "Coordenação"),
    (
        308.7,
        248.8,
        "Solicitação de matrículas em turmas que não permitem matrícula on-line "
        "de 07h do dia 24/02 até 23h59 do dia 01/03/2027.",
    ),
    (320.6, 102.3, "02/03/2027"),
    (320.6, 199.6, "STI"),
    (320.6, 248.8, "Processamento das matrículas"),
    (333.1, 102.3, "03/03/2027"),
    (333.1, 199.6, "STI"),
    (333.1, 248.8, "Resultado da matrícula até às 12h do dia 03/03/2027."),
    (356.2, 88.9, "03/03 a 04/03/2027"),
    (356.2, 183.1, "Coordenação"),
    (
        356.2,
        248.8,
        "Ajuste de vagas em turmas ofertadas (preparação para a rematrícula) de "
        "14h do dia 03/03 até 23h59 do dia 04/03/2027.",
    ),
    (
        370.9,
        248.8,
        "Período para solicitação de rematrícula de 07h do dia 05/03 até 23h59 do "
        "dia 08/03/2027 no SIGAA > Portal Discente > Ensino > Matrícula",
    ),
    (380.0, 88.9, "05/03 a 08/03/2027"),
    (380.0, 187.7, "Estudante"),
    (380.0, 248.8, "on-line > Realizar Matrícula."),
    (403.8, 88.9, "05/03 a 08/03/2027"),
    (403.8, 183.1, "Coordenação"),
    (
        403.8,
        248.8,
        "Solicitação de rematrícula em turmas que não permitem matrícula on-line "
        "de 07h do dia 05/03 até 23h59 do dia 08/03/2027.",
    ),
    (415.6, 102.3, "09/03/2027"),
    (415.6, 199.6, "STI"),
    (415.6, 248.8, "Processamento das rematrículas."),
    (428.1, 102.3, "10/03/2027"),
    (428.1, 199.6, "STI"),
    (428.1, 248.8, "Resultado da rematrícula até às 12h do dia 10/03/2027."),
    (451.3, 88.9, "09/03 a 11/03/2027"),
    (451.3, 183.1, "Coordenação"),
    (
        451.3,
        248.8,
        "Ajuste de vagas em turmas ofertadas (para a matrícula extraordinária), a "
        "partir das 14h do dia 09/03 até 23h59 do dia 11/03/2027.",
    ),
    (
        465.9,
        248.8,
        "Matrícula Extraordinária de 14h do dia 10/03 até 23h59 do dia 15/03/2027 "
        "no SIGAA > Portal Discente > Ensino > Matrícula on-line >",
    ),
    (475.1, 88.9, "10/03 a 15/03/2027"),
    (475.1, 164.2, "Estudante/"),
    (475.1, 201.4, "Coordenação"),
    (475.1, 248.8, "Realizar Matrícula Extraordinária."),
    (
        489.7,
        248.8,
        "Solicitação à SAA, via SEI, de matrícula de estudantes ingressantes em "
        "componentes curriculres com flexibilização de pré-requisitos,",
    ),
    (498.8, 88.9, "10/03 a 14/04/2027"),
    (498.8, 183.1, "Coordenação"),
    (
        498.8,
        248.8,
        "conforme os casos previstos no Art. 8º da Resolução CEPE nº 0123/2023.",
    ),
    (
        521.3,
        136.5,
        "Observação: O calendário acadêmico por atividades está disponível na "
        "página https://saa.unb.br/calendario-academico/.",
    ),
]


def _pagina(linhas=None, texto="", tabelas=None):
    return {
        "palavras": _palavras(linhas or []),
        "texto": texto,
        "tabelas": tabelas or [],
    }


@pytest.fixture
def res_2027_1():
    return sce.parse_matricula([_pagina(LINHAS_2027_1)])


def _por_tipo(eventos, tipo, executor=None):
    achados = [
        e
        for e in eventos
        if e["tipo"] == tipo and (executor is None or e["executor"] == executor)
    ]
    assert len(achados) == 1, (tipo, executor, achados)
    return achados[0]


# ---------------------------------------------------------------------------
# Datas da coluna "Data"
# ---------------------------------------------------------------------------


def test_coluna_dia_unico():
    assert sce.parse_coluna_data("02/03/2027")[:2] == (
        date(2027, 3, 2),
        date(2027, 3, 2),
    )


def test_coluna_intervalo_ano_so_no_fim():
    ini, fim, fmt = sce.parse_coluna_data("24/02 a 01/03/2027")
    assert (ini, fim, fmt) == (date(2027, 2, 24), date(2027, 3, 1), "intervalo")


def test_coluna_e_tratado_como_intervalo():
    ini, fim, fmt = sce.parse_coluna_data("03/08 e 04/08/2026")
    assert (ini, fim) == (date(2026, 8, 3), date(2026, 8, 4))
    assert fmt == "e_como_intervalo"


def test_coluna_sem_conectivo():
    ini, fim, _ = sce.parse_coluna_data("05/03 08/03/2027")
    assert (ini, fim) == (date(2027, 3, 5), date(2027, 3, 8))


def test_coluna_virada_de_ano():
    ini, fim, _ = sce.parse_coluna_data("22/12 a 05/01/2027")
    assert (ini, fim) == (date(2026, 12, 22), date(2027, 1, 5))


def test_coluna_ate_a_partir_e_qualquer_momento():
    assert sce.parse_coluna_data("Até 15/05/2027")[:2] == (None, date(2027, 5, 15))
    assert sce.parse_coluna_data("A partir de\n20/04/2027")[:2] == (
        date(2027, 4, 20),
        None,
    )
    assert sce.parse_coluna_data("A qualquer momento\ndo semestre")[:2] == (
        None,
        None,
    )


def test_coluna_sem_ano_falha():
    with pytest.raises(ValueError):
        sce.parse_coluna_data("24/02 a 01/03")


# ---------------------------------------------------------------------------
# Calendário de Matrícula 2027.1 (as 12 linhas)
# ---------------------------------------------------------------------------


def test_2027_1_doze_eventos_na_ordem(res_2027_1):
    assert res_2027_1["periodo"] == "2027.1"
    tipos = [e["tipo"] for e in res_2027_1["eventos"] if e["tipo"] != "periodo_aulas"]
    assert tipos == sce.SEQUENCIA_MATRICULA
    assert len(tipos) == 12
    assert res_2027_1["rejeitados"] == []


def test_2027_1_matricula(res_2027_1):
    e = _por_tipo(res_2027_1["eventos"], "matricula")
    assert e["executor"] == "Estudante"
    assert iso(e["data_inicio"]) == dt(2027, 2, 24, 7, 0)
    assert iso(e["data_fim"]) == dt(2027, 3, 1, 23, 59, 59)
    assert e["periodo"] == "2027.1"
    assert e["fonte"] == "scraper"
    assert e["ordem"] == 0
    assert "on-line > Realizar Matrícula" in e["descricao"]
    assert e["texto_bruto"].startswith("24/02 a 01/03/2027 | Estudante | ")


def test_2027_1_rematricula(res_2027_1):
    e = _por_tipo(res_2027_1["eventos"], "rematricula")
    assert iso(e["data_inicio"]) == dt(2027, 3, 5, 7, 0)
    assert iso(e["data_fim"]) == dt(2027, 3, 8, 23, 59, 59)


def test_2027_1_extraordinaria(res_2027_1):
    e = _por_tipo(res_2027_1["eventos"], "matricula_extraordinaria")
    assert e["executor"] == "Estudante/Coordenação"
    assert iso(e["data_inicio"]) == dt(2027, 3, 10, 14, 0)
    assert iso(e["data_fim"]) == dt(2027, 3, 15, 23, 59, 59)


def test_2027_1_resultado_e_processamento(res_2027_1):
    r = _por_tipo(res_2027_1["eventos"], "resultado_matricula")
    assert iso(r["data_inicio"]) == dt(2027, 3, 3, 0, 0)
    assert iso(r["data_fim"]) == dt(2027, 3, 3, 12, 0)
    p = _por_tipo(res_2027_1["eventos"], "processamento_matricula")
    assert p["executor"] == "STI"
    assert iso(p["data_inicio"]) == dt(2027, 3, 2, 0, 0)
    assert iso(p["data_fim"]) == dt(2027, 3, 2, 23, 59, 59)


def test_2027_1_coordenacao_e_sei(res_2027_1):
    c = _por_tipo(res_2027_1["eventos"], "matricula_coordenacao")
    assert c["executor"] == "Coordenação"
    a = _por_tipo(res_2027_1["eventos"], "ajuste_vagas_pre_extraordinaria")
    assert iso(a["data_inicio"]) == dt(2027, 3, 9, 14, 0)
    s = _por_tipo(res_2027_1["eventos"], "solicitacao_sei_flexibilizacao")
    assert iso(s["data_fim"]) == dt(2027, 4, 14, 23, 59, 59)


def test_2027_1_periodo_aulas(res_2027_1):
    e = _por_tipo(res_2027_1["eventos"], "periodo_aulas")
    assert iso(e["data_inicio"]) == dt(2027, 3, 15, 0, 0)
    assert iso(e["data_fim"]) == dt(2027, 7, 16, 23, 59, 59)


def test_matricula_sem_cabecalho_falha():
    linhas = [x for x in LINHAS_2027_1 if "Início" not in x[2]]
    with pytest.raises(sce.ParseErro):
        sce.parse_matricula([_pagina(linhas)])


# ---------------------------------------------------------------------------
# Validação: erro real do 2026.2 ("30/01 e 31/07/2026") e inconsistências
# ---------------------------------------------------------------------------

LINHAS_2026_2 = [
    (166.5, 154.7, "CALENDÁRIO DE MATRÍCULA EM DISCIPLINA 2026.2"),
    (221.3, 328.1, "Início: 10/08/2026"),
    (241.2, 317.1, "Término: 14/12/2026"),
    (284.9, 79.3, "27/07 a 29/07/2026"),
    (284.9, 188.8, "Estudante"),
    (
        284.9,
        248.8,
        "Período para solicitação de matrícula de 07h do dia 27/07 até 23h59 do "
        "dia 29/07/2026 no SIGAA",
    ),
    (320.6, 79.3, "30/01 e 31/07/2026"),
    (320.6, 199.6, "STI"),
    (320.6, 248.8, "Processamento das matrículas"),
    (333.1, 79.3, "31/07/2026"),
    (333.1, 199.6, "STI"),
    (333.1, 248.8, "Resultado da matrícula até às 12h do dia 31/07/2026."),
]


def test_2026_2_erro_30_01_detectado_e_nao_gravado():
    res = sce.parse_matricula([_pagina(LINHAS_2026_2)])
    tipos = {e["tipo"] for e in res["eventos"]}
    assert "processamento_matricula" not in tipos
    assert {"matricula", "resultado_matricula", "periodo_aulas"} <= tipos
    assert len(res["rejeitados"]) == 1
    motivo = res["rejeitados"][0]["motivos"]
    assert any("60 dias" in m for m in motivo)
    assert any("fora da janela" in m for m in motivo)
    assert any("processamento_matricula" in a for a in res["avisos"])


def test_descricao_inconsistente_com_coluna_rejeita():
    linhas = [x for x in LINHAS_2026_2 if x[0] != 320.6 and x[0] != 333.1]
    linhas = [
        (
            (t, x, txt.replace("do dia 27/07", "do dia 28/07"))
            if x == 248.8
            else (t, x, txt)
        )
        for t, x, txt in linhas
    ]
    res = sce.parse_matricula([_pagina(linhas)])
    assert "matricula" not in {e["tipo"] for e in res["eventos"]}
    assert any("descrição" in m for m in res["rejeitados"][0]["motivos"])


def test_validar_evento_inicio_depois_do_fim():
    ev = {
        "tipo": "matricula",
        "data_inicio": dt(2026, 8, 5).isoformat(),
        "data_fim": dt(2026, 8, 1).isoformat(),
    }
    motivos = sce.validar_evento(ev, date(2026, 8, 10), date(2026, 12, 14))
    assert any("início posterior" in m for m in motivos)


def test_periodo_divergente_do_link_rejeita_pdf():
    with pytest.raises(sce.ParseErro):
        sce.parse_matricula([_pagina(LINHAS_2027_1)], periodo_esperado="2026.2")


# ---------------------------------------------------------------------------
# Verão (tabela Executor | Data | Evento), sem rematrícula, virada de ano
# ---------------------------------------------------------------------------

TEXTO_VERAO = """Universidade de Brasília
2026.4 (Verão) CALENDÁRIO UNIVERSITÁRIO DE GRADUAÇÃO
CALENDÁRIO ESPECIAL DE VERÃO DE 2027
Período letivo:
22/12/2026 a 22/02/2027
11/01/2027 - Primeiro dia de aulas
19/01/2027 - 25% de realização D S T Q Q S S D S T Q Q S S
17/02/2027 - Último dia de aulas
01/01/2027 - Confraternização Universal (feriado) 17 18 19 20 21 22 23
09/02/2027 - Carnaval (ponto facultativo) 24 26 26 27 28 29 30 28
"""

TABELA_VERAO = [
    ["Executor", "Data", "Evento"],
    [
        "Estudante",
        "22/12 a 28/12/2026",
        "Período para solicitação de matrícula de 07h do dia 22/12/2026 até 23h59 "
        "do dia 28/12/2026 no SIGAA > Portal Discente > Ensino > Matrícula\n"
        "on-line > Realizar Matrícula em Turma de Férias.",
    ],
    [
        "Coordenação",
        "22/12 a 28/12/2026",
        "Solicitação de Matrículas em turmas que não permitem matrícula on-line de "
        "07h do dia 22/12/2026 até 23h59 do dia 28/12/2026.",
    ],
    ["STI", "29/12 a 05/01/2027", "Processamento das matrículas."],
    ["STI", "30/12/2026", "Resultado da matrícula, até 18h00 do dia 30/12/2026."],
    [
        "Estudante",
        "04/01 a 08/01/2027",
        "Matrícula Extraordinária em Turma de Férias de 10h do dia 04/01/2027 até "
        "23h59 do dia 08/01/2027 no SIGAA.",
    ],
    [
        "Coordenação",
        "04/01 a 08/01/2027",
        "Matrícula Extraordinária em Turmas de Férias que não permitem matrícula "
        "on-line de 04/01/2027 até 23h59 do dia 08/01/2027.",
    ],
]

TABELA_VERAO_P2 = [
    [
        "Estudante",
        "Até 27/01/2027",
        "Trancamento parcial de matrícula (trancamento de disciplinas), mediante "
        "solicitação via peticionamento eletrônico",
    ],
    ["Docente", "Até 19/02/2027", "Registro/Consolidação das Turmas no SIGAA."],
]


@pytest.fixture
def res_verao():
    return sce.parse_verao(
        [
            _pagina(texto=TEXTO_VERAO, tabelas=[[["Período de aulas:"]], TABELA_VERAO]),
            _pagina(texto="", tabelas=[TABELA_VERAO_P2]),
        ]
    )


def test_verao_matricula_e_sem_rematricula(res_verao):
    assert res_verao["periodo"] == "2026.4"
    ev = res_verao["eventos"]
    tipos = {e["tipo"] for e in ev}
    assert "rematricula" not in tipos
    m = _por_tipo(ev, "matricula")
    assert iso(m["data_inicio"]) == dt(2026, 12, 22, 7, 0)
    assert iso(m["data_fim"]) == dt(2026, 12, 28, 23, 59, 59)
    r = _por_tipo(ev, "resultado_matricula")
    assert iso(r["data_fim"]) == dt(2026, 12, 30, 18, 0)


def test_verao_virada_de_ano(res_verao):
    p = _por_tipo(res_verao["eventos"], "processamento_matricula")
    assert iso(p["data_inicio"]) == dt(2026, 12, 29, 0, 0)
    assert iso(p["data_fim"]) == dt(2027, 1, 5, 23, 59, 59)


def test_verao_extraordinaria_por_executor(res_verao):
    est = _por_tipo(res_verao["eventos"], "matricula_extraordinaria", "Estudante")
    assert iso(est["data_inicio"]) == dt(2027, 1, 4, 10, 0)
    coo = _por_tipo(res_verao["eventos"], "matricula_extraordinaria", "Coordenação")
    assert iso(coo["data_inicio"]) == dt(2027, 1, 4, 0, 0)
    assert iso(coo["data_fim"]) == dt(2027, 1, 8, 23, 59, 59)


def test_verao_marcos_feriados_e_atividades(res_verao):
    ev = res_verao["eventos"]
    aulas = _por_tipo(ev, "periodo_aulas")
    assert iso(aulas["data_inicio"]) == dt(2027, 1, 11, 0, 0)
    assert iso(aulas["data_fim"]) == dt(2027, 2, 17, 23, 59, 59)
    letivo = _por_tipo(ev, "periodo_letivo")
    assert iso(letivo["data_inicio"]) == dt(2026, 12, 22, 0, 0)
    assert iso(_por_tipo(ev, "marco_25pct")["data_inicio"]) == dt(2027, 1, 19, 0, 0)
    fer = _por_tipo(ev, "feriado")
    assert fer["descricao"] == "Confraternização Universal (feriado)"
    assert iso(fer["data_inicio"]) == dt(2027, 1, 1, 0, 0)
    pf = _por_tipo(ev, "ponto_facultativo")
    assert pf["descricao"] == "Carnaval (ponto facultativo)"
    tr = _por_tipo(ev, "trancamento_parcial")
    assert tr["data_inicio"] is None
    assert iso(tr["data_fim"]) == dt(2027, 1, 27, 23, 59, 59)
    assert _por_tipo(ev, "mencao_final_consolidacao")["executor"] == "Docente"


# ---------------------------------------------------------------------------
# Calendário por Atividades (best-effort)
# ---------------------------------------------------------------------------

ATV_P1 = [
    [["2027.1", "", "CALENDÁRIO UNIVERSITÁRIO DE GRADUAÇÃO", ""]],
    [
        ["", "Informações Gerais", "", "", ""],
        [
            "CONSOLIDAÇÃO DE TURMAS DO 2026.2",
            "",
            "Até 16/12/2026",
            "Data limite para consolidação",
            "",
        ],
        ["PERÍODO LETIVO", "", "23/02/2027", "Primeiro dia letivo", ""],
        ["", "", "20/07/2027", "Último dia letivo", ""],
        ["PERÍODO DE AULAS", "", "15/03/2027", "Primeiro dia de aulas", ""],
        ["", "", "14/04/2027", "25% de realização", ""],
        ["", "", "15/05/2027", "50% de realização", ""],
        ["", "", "15/06/2027", "75% de realização", ""],
        ["", "", "16/07/2027", "Último dia de aulas", ""],
    ],
    [
        [
            "MATRÍCULA",
            "",
            "Estudante",
            "24/02 a 01/03/2027",
            "Solicitação de Matrícula de 07h do dia 24/02 até 23h59 do dia 01/03/2027",
            "",
        ],
    ],
]

ATV_P2 = [
    [["MOBILIDADE ACADÊMICA"], ["ANDIFES"]],  # tabela-fantasma de 1 coluna
    [
        [
            "RETIRADA DE DISCIPLINA(S)",
            "",
            "",
            "Estudante",
            "10/03 a 15/03/2027",
            "Retirada de disciplina(s) de 14h do dia 10/03 até 23h59 do dia "
            "15/03/2027 no SIGAA > Portal Discente >\nEnsino > Retirar Matrícula.",
        ],
        [
            "",
            "MATRÍCULA E RETIRADA DE",
            "",
            "Estudante",
            "15/03 a 15/06/2027",
            "Solicitação de Matrícula e/ou Retirada de Componente(s) do Tipo Atividade",
        ],
        [
            "REINTEGRAÇÃO",
            "",
            "Estudante",
            "A qualquer momento",
            "Solicitação via peticionamento eletrônico",
        ],
    ],
]

ATV_P3 = [
    [
        [
            "TRANCAMENTO PARCIAL DE\nMATRÍCULA AUTOMÁTICO",
            "",
            "",
            "Estudante",
            "Até 15/05/2027",
            "Suspensão das atividades curriculares de um componente curricular apenas.",
        ],
        [
            "",
            "TRANCAMENTO GERAL DE",
            "",
            "Estudante",
            "Até 15/06/2027",
            "Suspensão de todas as atividades acadêmicas pelo período de um semestre.",
        ],
        ["", "MATRÍCULA AUTOMÁTICO", "", "", "", ""],
        [
            "MENÇÃO FINAL",
            "",
            "",
            "Docente",
            "Até 20/07/2027",
            "Registro/Consolidação das Turmas no SIGAA.",
        ],
        [
            "DESLIGAMENTO",
            "",
            "",
            "SAA",
            "22/07/2027",
            "Processamento dos desligamentos (dos estudantes que deverão ser "
            "desligados) referente ao semestre 2027.1.",
        ],
    ],
]

TEXTO_ATV_P5 = (
    "2027.1 CALENDÁRIO UNIVERSITÁRIO DE GRADUAÇÃO\n"
    "15/03 - Início do período de aulas 14/04 - 25% do período de aulas "
    "01/05 - Dia do Trabalhador\n"
    "26/03 - Paixão de Cristo 21/04 - Tiradentes 15/05 - 50% do período de aulas\n"
    "27/03 - Ponto Facultativo 27/05 - Corpus Christi\n"
)


@pytest.fixture
def res_atv():
    return sce.parse_atividades(
        [
            _pagina(
                texto="2027.1 CALENDÁRIO UNIVERSITÁRIO DE GRADUAÇÃO", tabelas=ATV_P1
            ),
            _pagina(texto="", tabelas=ATV_P2),
            _pagina(texto="", tabelas=ATV_P3),
            _pagina(texto=TEXTO_ATV_P5, tabelas=[]),
        ]
    )


def test_atividades_periodos_e_marcos(res_atv):
    ev = res_atv["eventos"]
    assert res_atv["periodo"] == "2027.1"
    letivo = _por_tipo(ev, "periodo_letivo")
    assert iso(letivo["data_inicio"]) == dt(2027, 2, 23, 0, 0)
    assert iso(letivo["data_fim"]) == dt(2027, 7, 20, 23, 59, 59)
    assert iso(_por_tipo(ev, "marco_50pct")["data_inicio"]) == dt(2027, 5, 15, 0, 0)
    assert _por_tipo(ev, "periodo_aulas")


def test_atividades_tipos_extraidos(res_atv):
    ev = res_atv["eventos"]
    ret = _por_tipo(ev, "retirada_disciplina")
    assert ret["executor"] == "Estudante"
    assert iso(ret["data_inicio"]) == dt(2027, 3, 10, 14, 0)
    assert iso(ret["data_fim"]) == dt(2027, 3, 15, 23, 59, 59)
    tp = _por_tipo(ev, "trancamento_parcial")
    assert tp["data_inicio"] is None
    tg = _por_tipo(ev, "trancamento_geral")
    assert iso(tg["data_fim"]) == dt(2027, 6, 15, 23, 59, 59)
    assert _por_tipo(ev, "mencao_final_consolidacao")["executor"] == "Docente"
    dsl = _por_tipo(ev, "desligamento_processamento")
    assert iso(dsl["data_inicio"]) == dt(2027, 7, 22, 0, 0)


def test_atividades_ignora_matricula_e_fora_da_lista(res_atv):
    tipos = {e["tipo"] for e in res_atv["eventos"]}
    assert "matricula" not in tipos
    assert not any("reintegra" in t for t in tipos)


def test_atividades_feriados_da_legenda_com_ordem(res_atv):
    fer = [e for e in res_atv["eventos"] if e["tipo"] == "feriado"]
    descr = [e["descricao"] for e in fer]
    # ordem = MMDD da data (estável se uma retificação inserir outro feriado)
    fer.sort(key=lambda e: e["ordem"])
    assert [e["descricao"] for e in fer] == [
        "Paixão de Cristo",
        "Tiradentes",
        "Dia do Trabalhador",
        "Corpus Christi",
    ]
    assert sorted(descr) == sorted(e["descricao"] for e in fer)
    assert [e["ordem"] for e in fer] == [326, 421, 501, 527]
    assert _por_tipo(res_atv["eventos"], "ponto_facultativo")["ordem"] == 327
    assert _por_tipo(res_atv["eventos"], "marco_50pct")["ordem"] == 515
    assert iso(fer[0]["data_inicio"]) == dt(2027, 3, 26, 0, 0)
    pf = _por_tipo(res_atv["eventos"], "ponto_facultativo")
    assert iso(pf["data_inicio"]) == dt(2027, 3, 27, 0, 0)
    # marcos da legenda não duplicam os da tabela
    assert len([e for e in res_atv["eventos"] if e["tipo"] == "marco_25pct"]) == 1


# ---------------------------------------------------------------------------
# Descoberta de links e escolha da versão mais recente
# ---------------------------------------------------------------------------

HTML = """
<div class="eael-accordion-list">
  <div class="eael-accordion-header" aria-controls="acc-verao">
    <span class="eael-accordion-tab-title">Calendário de Verão</span></div>
  <div id="acc-verao" class="eael-accordion-content">
    <p><a href="https://saa.unb.br/wp-content/uploads/2026/11/2026_4_Calend.pdf">
      Calendário de Verão de 2027 – 2026.4 (04/11/2026)</a></p>
  </div>
  <div class="eael-accordion-header" aria-controls="acc-atv">
    <span class="eael-accordion-tab-title">Calendário por Atividade</span></div>
  <div id="acc-atv" class="eael-accordion-content">
    <p><a href="/wp-content/uploads/2026/12/2027_1_Calend_Atv.pdf">
      Calendário por Atividades 2027.1 (11/12/2026)</a></p>
  </div>
  <div class="eael-accordion-header" aria-controls="acc-mat">
    <span class="eael-accordion-tab-title">Calendário de Matrícula</span></div>
  <div id="acc-mat" class="eael-accordion-content">
    <p><a href="https://saa.unb.br/wp-content/uploads/2026/12/2027_1_Mat_15_12_2026.pdf">
      Calendário de Matrícula 2027.1 (15/12/2026)</a></p>
    <p><a href="https://saa.unb.br/wp-content/uploads/2026/12/2027_1_Mat_11_12_2026.pdf">
      Calendário de Matrícula 2027.1 (11/12/2026)</a></p>
    <p><a href="https://saa.unb.br/wp-content/uploads/2026/02/2026_1_Mat.pdf">
      Calendário de Matrícula 2026.1 (27/02/2026)</a></p>
    <p><a href="https://saa.unb.br/wp-content/uploads/2026/06/2026_2_Mat.pdf">
      2026.2 (25/06/2026)</a></p>
    <p><a href="https://saa.unb.br/pagina-sem-pdf/">
      Calendário de Matrícula 2025.2 (01/07/2025)</a></p>
  </div>
</div>
"""


def test_descobrir_pdfs_versao_mais_recente():
    links = sce.descobrir_pdfs(HTML)
    por_chave = {(lk["tipo_calendario"], lk["periodo"]): lk for lk in links}
    assert set(por_chave) == {
        ("verao", "2026.4"),
        ("atividades", "2027.1"),
        ("matricula", "2027.1"),
        ("matricula", "2026.1"),
        ("matricula", "2026.2"),
    }
    m = por_chave[("matricula", "2027.1")]
    assert m["versao"] == date(2026, 12, 15)
    assert m["url"].endswith("2027_1_Mat_15_12_2026.pdf")
    assert por_chave[("verao", "2026.4")]["versao"] == date(2026, 11, 4)
    # href relativo resolvido contra a página
    assert por_chave[("atividades", "2027.1")]["url"].startswith(
        "https://saa.unb.br/wp-content/"
    )
    # link sem o tipo no texto: tipo vem do acordeão
    assert por_chave[("matricula", "2026.2")]["versao"] == date(2026, 6, 25)


def test_descobrir_retificacao_fora_de_ordem():
    html = HTML.replace("(15/12/2026)", "(XX)").replace(
        "(11/12/2026)</a>", "(16/12/2026)</a>"
    )
    links = sce.descobrir_pdfs(html)
    m = [
        lk
        for lk in links
        if lk["tipo_calendario"] == "matricula" and lk["periodo"] == "2027.1"
    ]
    assert len(m) == 1 and m[0]["versao"] == date(2026, 12, 16)


# ---------------------------------------------------------------------------
# Download seguro
# ---------------------------------------------------------------------------


class _Resp:
    def __init__(self, status=200, headers=None, corpo=b"%PDF-1.7 ...", chunk=1024):
        self.status_code = status
        self.headers = (
            headers if headers is not None else {"Content-Type": "application/pdf"}
        )
        self._corpo = corpo
        self._chunk = chunk
        self.fechado = False

    def iter_content(self, chunk_size=1):
        for i in range(0, len(self._corpo), self._chunk):
            yield self._corpo[i : i + self._chunk]

    def close(self):
        self.fechado = True


class _Sessao:
    def __init__(self, respostas):
        self.respostas = respostas
        self.pedidos = []

    def get(self, url, **kw):
        self.pedidos.append((url, kw))
        resp = self.respostas[url]
        if isinstance(resp, Exception):
            raise resp
        return resp


URL_OK = "https://saa.unb.br/wp-content/uploads/x.pdf"


def test_baixar_ok_sem_seguir_redirect_automatico():
    s = _Sessao({URL_OK: _Resp()})
    assert sce.baixar_pdf(URL_OK, session=s).startswith(b"%PDF")
    assert s.pedidos[0][1]["allow_redirects"] is False
    assert s.pedidos[0][1]["timeout"]


@pytest.mark.parametrize(
    "url",
    [
        "http://saa.unb.br/x.pdf",
        "https://evil.example.com/x.pdf",
        "https://saa.unb.br.evil.com/x.pdf",
        "https://user:pw@saa.unb.br/x.pdf",
        "https://saa.unb.br:8443/x.pdf",
    ],
)
def test_baixar_rejeita_url_fora_da_regra(url):
    s = _Sessao({})
    with pytest.raises(sce.DownloadRecusado):
        sce.baixar_pdf(url, session=s)
    assert s.pedidos == []


def test_baixar_rejeita_redirect_para_outro_host():
    s = _Sessao(
        {URL_OK: _Resp(status=302, headers={"Location": "https://evil.com/x.pdf"})}
    )
    with pytest.raises(sce.DownloadRecusado):
        sce.baixar_pdf(URL_OK, session=s)
    assert len(s.pedidos) == 1


def test_baixar_segue_redirect_no_mesmo_host():
    destino = "https://saa.unb.br/wp-content/uploads/y.pdf"
    s = _Sessao(
        {
            URL_OK: _Resp(
                status=301, headers={"Location": "/wp-content/uploads/y.pdf"}
            ),
            destino: _Resp(),
        }
    )
    assert sce.baixar_pdf(URL_OK, session=s).startswith(b"%PDF")


def test_baixar_rejeita_tamanho_declarado():
    hdr = {"Content-Type": "application/pdf", "Content-Length": str(10 * 1024 * 1024)}
    s = _Sessao({URL_OK: _Resp(headers=hdr)})
    with pytest.raises(sce.DownloadRecusado, match="tamanho"):
        sce.baixar_pdf(URL_OK, session=s)


def test_baixar_rejeita_tamanho_em_stream():
    corpo = b"%PDF-" + b"0" * 5000
    s = _Sessao({URL_OK: _Resp(corpo=corpo)})
    with pytest.raises(sce.DownloadRecusado, match="tamanho"):
        sce.baixar_pdf(URL_OK, session=s, max_bytes=1000)


def test_baixar_rejeita_conteudo_que_nao_e_pdf():
    s = _Sessao({URL_OK: _Resp(corpo=b"<html>oi</html>")})
    with pytest.raises(sce.DownloadRecusado):
        sce.baixar_pdf(URL_OK, session=s)
    s2 = _Sessao({URL_OK: _Resp(headers={"Content-Type": "text/html"})})
    with pytest.raises(sce.DownloadRecusado):
        sce.baixar_pdf(URL_OK, session=s2)


# ---------------------------------------------------------------------------
# Coleta ponta a ponta (sem rede): falha de um PDF não derruba os outros
# ---------------------------------------------------------------------------


def test_coletar_falha_de_um_pdf_segue_com_os_outros():
    html = """
    <p><a href="https://saa.unb.br/a/2027_1.pdf">Calendário de Matrícula 2027.1 (15/12/2026)</a></p>
    <p><a href="https://saa.unb.br/a/2026_2.pdf">Calendário de Matrícula 2026.2 (25/06/2026)</a></p>
    <p><a href="https://evil.com/a/2026_1.pdf">Calendário de Matrícula 2026.1 (27/02/2026)</a></p>
    """
    s = _Sessao(
        {
            "https://saa.unb.br/a/2027_1.pdf": _Resp(corpo=b"%PDF-2027"),
            "https://saa.unb.br/a/2026_2.pdf": _Resp(status=404),
        }
    )

    def extrator(conteudo):
        assert conteudo == b"%PDF-2027"
        return [_pagina(LINHAS_2027_1)]

    out = sce.coletar_eventos(html=html, session=s, extrator=extrator)
    assert len(out["eventos"]) == 13
    assert {e["periodo"] for e in out["eventos"]} == {"2027.1"}
    e = out["eventos"][0]
    assert e["pdf_url"] == "https://saa.unb.br/a/2027_1.pdf"
    assert e["pdf_versao"] == "2026-12-15"
    assert len(out["avisos"]) == 2
    assert any("2026.2" in a for a in out["avisos"])
    assert any("2026.1" in a for a in out["avisos"])


def test_coletar_parse_quebrado_vira_aviso():
    html = '<a href="https://saa.unb.br/a.pdf">Calendário de Matrícula 2027.1 (15/12/2026)</a>'
    s = _Sessao({"https://saa.unb.br/a.pdf": _Resp()})

    def extrator(_):
        return [_pagina([(100, 100, "texto qualquer")])]

    out = sce.coletar_eventos(html=html, session=s, extrator=extrator)
    assert out["eventos"] == []
    assert len(out["avisos"]) == 1


def test_coletar_dedup_matricula_vence_atividades():
    html = """
    <a href="https://saa.unb.br/m.pdf">Calendário de Matrícula 2027.1 (15/12/2026)</a>
    <a href="https://saa.unb.br/a.pdf">Calendário por Atividades 2027.1 (11/12/2026)</a>
    """
    s = _Sessao(
        {
            "https://saa.unb.br/m.pdf": _Resp(corpo=b"%PDF-m"),
            "https://saa.unb.br/a.pdf": _Resp(corpo=b"%PDF-a"),
        }
    )

    def extrator(conteudo):
        if conteudo == b"%PDF-m":
            return [_pagina(LINHAS_2027_1)]
        return [
            _pagina(
                texto="2027.1 CALENDÁRIO UNIVERSITÁRIO DE GRADUAÇÃO", tabelas=ATV_P1
            )
        ]

    out = sce.coletar_eventos(html=html, session=s, extrator=extrator)
    chaves = [
        (e["periodo"], e["tipo"], e["executor"], e["ordem"]) for e in out["eventos"]
    ]
    assert len(chaves) == len(set(chaves))
    aulas = [e for e in out["eventos"] if e["tipo"] == "periodo_aulas"]
    assert aulas[0]["pdf_url"] == "https://saa.unb.br/m.pdf"
    assert any(e["tipo"] == "periodo_letivo" for e in out["eventos"])


# ---------------------------------------------------------------------------
# Revisão: ordem estável, 23h59, falso positivo de inconsistência, links sem
# versão
# ---------------------------------------------------------------------------


def _feriado(dia, mes, ano=2027, periodo="2027.1"):
    d = date(ano, mes, dia)
    return sce._evento_datas(periodo, "feriado", d, d, f"F {dia}/{mes}", "x")


def test_ordem_dia_unico_por_mmdd_estavel_com_retificacao():
    v1 = sce.atribuir_ordem([_feriado(2, 4), _feriado(21, 4), _feriado(1, 5)])
    assert [e["ordem"] for e in v1] == [402, 421, 501]
    # PDF retificado inclui 30/03: os feriados seguintes NÃO mudam de ordem
    v2 = sce.atribuir_ordem(
        [_feriado(2, 4), _feriado(21, 4), _feriado(1, 5), _feriado(30, 3)]
    )
    por_desc = {e["descricao"]: e["ordem"] for e in v2}
    assert por_desc == {"F 30/3": 330, "F 2/4": 402, "F 21/4": 421, "F 1/5": 501}
    assert max(por_desc.values()) <= 32767  # cabe em smallint


def test_ordem_dia_unico_marcos_e_ponto_facultativo():
    d = date(2027, 12, 31)
    evs = [
        sce._evento_datas("2027.2", t, d, d, t, "x")
        for t in ("marco_25pct", "ponto_facultativo")
    ]
    assert [e["ordem"] for e in sce.atribuir_ordem(evs)] == [1231, 1231]


def test_ordem_janelas_multiplas_pelo_inicio():
    a = sce._evento_datas(
        "2027.1", "rematricula", date(2027, 4, 1), date(2027, 4, 2), "b", "b"
    )
    b = sce._evento_datas(
        "2027.1", "rematricula", date(2027, 3, 5), date(2027, 3, 8), "a", "a"
    )
    u = sce._evento_datas(
        "2027.1", "matricula", date(2027, 2, 24), date(2027, 3, 1), "m", "m"
    )
    sce.atribuir_ordem([a, b, u])
    assert (b["ordem"], a["ordem"], u["ordem"]) == (0, 1, 0)


def test_fim_23h59_vira_23_59_59():
    ev = sce.montar_evento(
        "2027.1",
        "matricula",
        "Estudante",
        "24/02 a 01/03/2027",
        "Matrícula de 07h do dia 24/02 até 23h59 do dia 01/03/2027",
    )
    assert ev["data_fim"] == "2027-03-01T23:59:59-03:00"
    assert ev["data_inicio"] == "2027-02-24T07:00:00-03:00"


def test_fim_12h_continua_12_00_00():
    ev = sce.montar_evento(
        "2027.1",
        "resultado_matricula",
        "STI",
        "03/03/2027",
        "até às 12h do dia 03/03/2027",
    )
    assert ev["data_fim"] == "2027-03-03T12:00:00-03:00"


def test_data_citada_sem_horario_nao_descarta_evento_legitimo():
    ev = sce.montar_evento(
        "2027.1",
        "rematricula",
        "Estudante",
        "05/03 a 08/03/2027",
        "Rematrícula para quem não obteve vaga na matrícula até 01/03/2027",
    )
    validos, rejeitados, avisos = sce._filtrar_validos(
        "2027.1", [ev], date(2027, 3, 15), date(2027, 7, 16)
    )
    assert rejeitados == []
    assert len(validos) == 1
    assert validos[0]["data_inicio"] == "2027-03-05T00:00:00-03:00"
    assert validos[0]["data_fim"] == "2027-03-08T23:59:59-03:00"
    # a divergência não some: vira aviso (::warning::), sem bloquear
    assert any("01/03/2027" in a and "rematricula" in a for a in avisos)


def test_data_com_horario_divergente_continua_rejeitada():
    ev = sce.montar_evento(
        "2027.1",
        "rematricula",
        "Estudante",
        "05/03 a 08/03/2027",
        "Rematrícula de 07h do dia 05/03 até 23h59 do dia 09/03/2027",
    )
    assert sce.validar_evento(ev, date(2027, 3, 15), date(2027, 7, 16))


HTML_SEM_VERSAO = """
<p><a href="https://saa.unb.br/a/2027_2_sem.pdf">Calendário de Matrícula 2027.2</a></p>
<p><a href="https://saa.unb.br/a/2027_1_sem.pdf">Calendário de Matrícula 2027.1</a></p>
<p><a href="https://saa.unb.br/a/2027_1_v.pdf">Calendário de Matrícula 2027.1 (15/12/2026)</a></p>
"""


def test_link_sem_versao_avisa_e_e_usado_se_for_o_unico():
    avisos = []
    links = sce.descobrir_pdfs(HTML_SEM_VERSAO, avisos=avisos)
    por = {(lk["tipo_calendario"], lk["periodo"]): lk for lk in links}
    # sem outro do mesmo período: usado, sem versão
    assert por[("matricula", "2027.2")]["url"].endswith("2027_2_sem.pdf")
    assert por[("matricula", "2027.2")]["versao"] is None
    # com outro versionado: o versionado vence (sem versão = mais antiga possível)
    assert por[("matricula", "2027.1")]["url"].endswith("2027_1_v.pdf")
    # um aviso por link sem versão
    assert len(avisos) == 2
    assert any("2027.2" in a for a in avisos) and any("2027.1" in a for a in avisos)


def test_descobrir_sem_lista_de_avisos_continua_funcionando():
    links = sce.descobrir_pdfs(HTML_SEM_VERSAO)
    assert len(links) == 2


def test_coletar_link_sem_versao_grava_pdf_versao_nulo():
    html = '<a href="https://saa.unb.br/m.pdf">Calendário de Matrícula 2027.1</a>'
    s = _Sessao({"https://saa.unb.br/m.pdf": _Resp(corpo=b"%PDF-m")})
    out = sce.coletar_eventos(
        html=html, session=s, extrator=lambda _: [_pagina(LINHAS_2027_1)]
    )
    assert out["eventos"] and all(e["pdf_versao"] is None for e in out["eventos"])
    assert any("sem data de versão" in a for a in out["avisos"])
    assert out["pdfs"][0]["versao"] is None
