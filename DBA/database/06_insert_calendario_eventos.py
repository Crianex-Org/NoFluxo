#!/usr/bin/env python3
"""
Fase 6: eventos do calendário acadêmico (matrícula, rematrícula,
extraordinária, trancamentos, marcos, feriados...) em
public.calendario_academico_eventos, a partir dos PDFs da SAA.

A coleta é feita por DBA/scraping/scraping_calendario_eventos.py (chamado
aqui, ou lido de um JSON com --json). Os PDFs ficam só em memória.

Regras:
- Chave: (periodo, tipo, executor, ordem). UPSERT com
  on_conflict="periodo,tipo,executor,ordem".
- Linha com fonte='manual' (editada pelo usuário) NUNCA é sobrescrita: lemos as
  chaves existentes dos períodos coletados e pulamos as manuais (relatório diz
  quantas). Tudo o que este script grava vai com fonte='scraper'.
- Falha de download/parse de UM PDF vira aviso (::warning::) e segue com os
  outros; linha suspeita (validação do scraper) não é gravada.
- Falha ao gravar é fatal (exit 1). Tabela inexistente (migration não aplicada)
  -> erro claro, exit 2. O workflow roda este passo com continue-on-error,
  depois do 05 (que já gravou os períodos .1/.2/.4).
- A ordem vem do scraper: MMDD da data em tipos de dia único (feriado,
  ponto_facultativo, marcos), estável em retificações; 0, 1, ... pelo início
  nos demais. Mesmo assim, se num grupo (periodo, tipo, executor) o conjunto
  de chaves novas difere do gravado E o grupo tem linha manual, o grupo
  inteiro NÃO é gravado (::warning::): gravar por chave exata poderia
  sobrescrever/duplicar o evento errado.
- Linhas antigas do scraper que sumiram do PDF NÃO são apagadas (sem DELETE):
  as órfãs dos grupos coletados viram ::warning::.

Uso:
  cd DBA/database
  python 06_insert_calendario_eventos.py [--dry-run] [--json CAMINHO]
"""

import argparse
import json
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

from supabase import create_client
from tenacity import retry, retry_if_exception, stop_after_attempt, wait_exponential

from config import DBA_ROOT, SUPABASE_URL, SUPABASE_KEY

sys.path.insert(0, str(DBA_ROOT / "scraping"))
import scraping_calendario_eventos as sce  # noqa: E402

TABELA = "calendario_academico_eventos"
CHAVE = ("periodo", "tipo", "executor", "ordem")
ON_CONFLICT = ",".join(CHAVE)
MIGRATION = "supabase/migrations/20261220130000_calendario_academico_eventos.sql"
EXIT_TABELA_AUSENTE = 2
RE_PERIODO = re.compile(r"^\d{4}\.[124]$")

supabase = create_client(SUPABASE_URL, SUPABASE_KEY)


class TabelaAusente(RuntimeError):
    pass


def tabela_ausente(exc):
    """PostgREST/Postgres dizendo que a tabela (ou coluna) não existe."""
    s = str(exc).lower()
    return any(
        k in s
        for k in (
            "pgrst205",
            "pgrst204",
            "42p01",
            "could not find the table",
            f'relation "public.{TABELA}" does not exist',
            f'relation "{TABELA}" does not exist',
        )
    )


def reconectar():
    global supabase
    supabase = create_client(SUPABASE_URL, SUPABASE_KEY)


@retry(
    stop=stop_after_attempt(5),
    wait=wait_exponential(multiplier=1, min=2, max=15),
    retry=retry_if_exception(lambda e: not isinstance(e, TabelaAusente)),
    reraise=True,
)
def db(op, *args, **kwargs):
    try:
        return op(*args, **kwargs)
    except Exception as e:
        if tabela_ausente(e):
            raise TabelaAusente(str(e)) from e
        reconectar()
        time.sleep(2)
        raise


def _ts(valor, campo):
    if valor is None:
        return None
    try:
        dt = datetime.fromisoformat(str(valor))
    except ValueError as e:
        raise ValueError(f"{campo} não é timestamp ISO: {valor!r}") from e
    if dt.tzinfo is None:
        raise ValueError(f"{campo} sem fuso horário: {valor!r}")
    return dt


def validar_linha(ev):
    """Evento do scraper -> linha da tabela. ValueError quando não presta."""
    periodo = str(ev.get("periodo") or "").strip()
    if not RE_PERIODO.match(periodo):
        raise ValueError(f"periodo fora do padrão AAAA.[124]: {periodo!r}")
    tipo = str(ev.get("tipo") or "").strip()
    if not tipo:
        raise ValueError("tipo vazio")
    ordem = ev.get("ordem") or 0
    if not isinstance(ordem, int) or not 0 <= ordem <= 32767:
        raise ValueError(f"ordem inválida: {ordem!r}")
    ini = _ts(ev.get("data_inicio"), "data_inicio")
    fim = _ts(ev.get("data_fim"), "data_fim")
    if ini and fim and ini > fim:
        raise ValueError(f"data_inicio {ini} posterior a data_fim {fim}")
    pdf_url = ev.get("pdf_url")
    if pdf_url:
        p = urlparse(pdf_url)
        if p.scheme != "https" or (p.hostname or "").lower() != sce.HOST_PERMITIDO:
            raise ValueError(
                f"pdf_url fora de https://{sce.HOST_PERMITIDO}: {pdf_url!r}"
            )
    return {
        "periodo": periodo,
        "tipo": tipo,
        "executor": str(ev.get("executor") or "").strip(),
        "ordem": ordem,
        "data_inicio": ini.isoformat() if ini else None,
        "data_fim": fim.isoformat() if fim else None,
        "descricao": ev.get("descricao") or None,
        "texto_bruto": ev.get("texto_bruto") or None,
        "fonte": "scraper",  # nunca 'manual' a partir daqui
        "pdf_url": pdf_url or None,
        "pdf_versao": ev.get("pdf_versao") or None,
        "atualizado_em": datetime.now(timezone.utc).isoformat(),
    }


def _chave(linha):
    return (
        linha["periodo"],
        linha["tipo"],
        linha.get("executor") or "",
        int(linha.get("ordem") or 0),
    )


def buscar_existentes(periodos):
    """chave -> fonte, para os períodos informados."""
    res = db(
        supabase.table(TABELA)
        .select("periodo, tipo, executor, ordem, fonte")
        .in_("periodo", sorted(periodos))
        .execute
    )
    return {_chave(r): r.get("fonte") for r in (res.data or [])}


def analisar_grupos(linhas, existentes):
    """
    Por grupo (periodo, tipo, executor) presente na coleta:
    - bloqueados: {grupo: (ordens_novas, ordens_gravadas)} quando o conjunto de
      chaves novas difere do gravado E o grupo tem linha 'manual' — a ordem
      pode ter mudado (retificação do PDF), e gravar por chave exata
      sobrescreveria/duplicaria o evento errado; o grupo inteiro não é gravado;
    - orfas: chaves 'scraper' gravadas do grupo que não vieram na coleta (só
      aviso; nada é apagado).
    """
    novas, gravadas = {}, {}
    for linha in linhas:
        chave = _chave(linha)
        novas.setdefault(chave[:3], set()).add(chave[3])
    for chave, fonte in existentes.items():
        gravadas.setdefault(chave[:3], {})[chave[3]] = fonte
    bloqueados, orfas = {}, []
    for grupo, ordens in novas.items():
        antigas = gravadas.get(grupo, {})
        if set(antigas) != ordens and "manual" in antigas.values():
            bloqueados[grupo] = (sorted(ordens), sorted(antigas))
            continue
        orfas.extend(
            grupo + (o,)
            for o, fonte in sorted(antigas.items())
            if o not in ordens and fonte != "manual"
        )
    return bloqueados, orfas


def gravar(linhas):
    db(supabase.table(TABELA).upsert(linhas, on_conflict=ON_CONFLICT).execute)


def _erro_tabela(e):
    print(
        f"::error::Tabela public.{TABELA} indisponível ({e}). Aplique a migration "
        f"{MIGRATION} no SQL Editor do Supabase e rode de novo. Os períodos "
        "letivos (fase 5) não são afetados."
    )
    return EXIT_TABELA_AUSENTE


def processar(eventos, avisos=(), dry_run=False):
    """Valida, separa as manuais e grava. Devolve o exit code."""
    for aviso in avisos:
        print(f"::warning::{aviso}")

    linhas, invalidas = [], 0
    for ev in eventos:
        try:
            linhas.append(validar_linha(ev))
        except (ValueError, TypeError, AttributeError) as e:
            invalidas += 1
            print(f"::warning::evento inválido ignorado ({e}): {ev!r:.200}")

    if not linhas:
        print("::warning::Nenhum evento de calendário válido para gravar.")
        return 1

    vistos, unicas = set(), []
    for linha in linhas:
        if _chave(linha) not in vistos:
            vistos.add(_chave(linha))
            unicas.append(linha)

    try:
        existentes = buscar_existentes({x["periodo"] for x in unicas})
    except TabelaAusente as e:
        return _erro_tabela(e)
    except Exception as e:
        print(f"::error::Falha ao ler {TABELA}: {e}")
        return 1

    bloqueados, orfas = analisar_grupos(unicas, existentes)
    for grupo in sorted(bloqueados):
        novas, antigas = bloqueados[grupo]
        print(
            f"::warning::{' / '.join(grupo)}: chaves (ordem) do PDF {novas} diferem "
            f"das gravadas {antigas} e o grupo tem linha manual; grupo NÃO gravado "
            "para não sobrescrever nem duplicar a edição manual. Confira no SQL "
            "Editor e ajuste a ordem da linha manual (ou devolva-a ao scraper com "
            "SET fonte = 'scraper')."
        )
    for chave in orfas:
        print(
            f"::warning::{' / '.join(str(x) for x in chave)}: linha do scraper "
            "sumiu do PDF mais novo; mantida (não apagada). Confira e apague à mão "
            "se não vale mais."
        )

    gravar_linhas, manuais = [], []
    novos = atualizados = 0
    for linha in unicas:
        if _chave(linha)[:3] in bloqueados:
            continue
        fonte = existentes.get(_chave(linha))
        if fonte == "manual":
            manuais.append(linha)
            continue
        gravar_linhas.append(linha)
        if fonte is None:
            novos += 1
        else:
            atualizados += 1

    print(f"  Eventos coletados: {len(unicas)} (inválidos ignorados: {invalidas})")
    print(f"  Novos: {novos} | já do scraper (atualizados): {atualizados}")
    print(f"  {len(manuais)} linha(s) manual(is) preservada(s) (não sobrescritas)")
    for linha in manuais:
        print(f"    [MANUAL] {' / '.join(str(x) for x in _chave(linha))}")

    if not gravar_linhas:
        print("\n  Nada a gravar.")
        return 0
    if dry_run:
        print(f"\n  [DRY-RUN] {len(gravar_linhas)} linha(s) seriam gravadas.")
        return 0

    try:
        gravar(gravar_linhas)
    except TabelaAusente as e:
        return _erro_tabela(e)
    except Exception as e:
        print(f"::error::Falha ao gravar eventos do calendário: {e}")
        return 1
    print(f"\n  {len(gravar_linhas)} linha(s) gravada(s) em {TABELA}.")
    return 0


def _ler_json(caminho):
    with open(caminho, encoding="utf-8") as f:
        dados = json.load(f)
    if isinstance(dados, list):
        return dados, []
    return dados.get("eventos") or [], dados.get("avisos") or []


def main(argv=None):
    ap = argparse.ArgumentParser(
        description="Carrega os eventos do calendário acadêmico (PDFs da SAA)."
    )
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument(
        "--json", help="lê eventos de um JSON (saída do scraper) em vez de baixar"
    )
    args = ap.parse_args(argv)

    print("Fase 6: Eventos do calendário acadêmico")
    if args.dry_run:
        print("  [DRY-RUN] Nenhuma alteração será persistida.")

    if args.json:
        eventos, avisos = _ler_json(Path(args.json).resolve())
    else:
        try:
            saida = sce.coletar_eventos()
        except Exception as e:
            print(f"::error::Coleta dos PDFs do calendário falhou: {e}")
            return 1
        sce._imprimir_resumo({"pdfs": saida["pdfs"]})
        eventos, avisos = saida["eventos"], saida["avisos"]

    print(flush=True)
    return processar(eventos, avisos, dry_run=args.dry_run)


if __name__ == "__main__":
    sys.exit(main())
