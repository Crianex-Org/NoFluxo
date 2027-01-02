#!/usr/bin/env python3
"""Campus, unidade e departamento de cada curso: Dados Abertos UnB -> Supabase (NoFluxo).

Fontes (grupo Ensino de https://dados.unb.br/group/ensino):
  - dataset `cursos-de-graduacao`   : nome, grau, turno, campus,
                                      id_unidade_responsavel, id_curso (SIGAA)
  - dataset `unidades-academicas`   : id_unidade -> nome + sigla da unidade

O `id_curso` do dataset (ex.: 414924) NAO e o `cursos.id_curso` do Supabase
(ex.: 6360, codigo opcao SIGAA). A ponte e a pagina publica
sigaa.unb.br/sigaa/public/curso/curriculo.jsf?id=<id_curso>, que lista as
estruturas como "6360/2, Criado em ..." -- o numero antes da barra e a opcao.
O resultado fica em cache (mapeamento_opcao_cache.json) para nao rebater no
SIGAA a cada execucao.

Match, nesta ordem (nunca chuta em ambiguidade conflitante):
  1. opcao_sigaa        dataset -> opcao resolvida no SIGAA == cursos.id_curso
  2. nome_grau_turno    nome+grau+turno unicos (ou varios com mesmo
                        campus/unidade)
  3. nome_grau          nome+grau unicos (cursos antigos sem turno)
  resto                 pendencia (vai para pendencias.csv, fora do SQL)

Uso:
    # dry-run com exportacao local da tabela cursos (JSON ou CSV)
    python3 scraping_campus_unidade.py --cursos-json cursos_supabase.json

    # dry-run lendo o Supabase (precisa das variaveis abaixo)
    SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
        python3 scraping_campus_unidade.py

    # aplicar de verdade (PATCH via PostgREST, so nos matches)
    SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
        python3 scraping_campus_unidade.py --apply

Saidas em --out (padrao ./saida):
    campus_unidade_match.csv   todos os cursos do Supabase + resultado
    pendencias.csv             sem match ou ambiguos (revisao humana)
    atualizar_campus_unidade.sql  migracao (colunas novas) + UPDATEs
    relatorio.md               cobertura, fontes e datas dos datasets

Hierarquia: `unidade` e a faculdade/instituto/centro e `departamento` o
departamento. Se a unidade responsavel e um departamento, a unidade e o pai
dele. Se e uma faculdade/instituto, o departamento so e preenchido quando ha
um departamento filho com o mesmo nome do curso; senao fica NULL.

public.unidades recebe todas as unidades do dataset; cursos.id_unidade aponta
para a mais especifica (departamento, se houver) e a faculdade sai pelo pai.

A migracao das colunas vai no topo do SQL gerado. Sem --apply nada e gravado
no Supabase. Somente biblioteca padrao.
"""
import argparse
import collections
import csv
import io
import json
import os
import re
import sys
import time
import unicodedata
import urllib.request

AQUI = os.path.dirname(os.path.abspath(__file__))
CKAN = "https://dados.unb.br/api/3/action/package_show?id={slug}"
SIGAA_CURRICULO = (
    "https://sigaa.unb.br/sigaa/public/curso/curriculo.jsf" "?lc=pt_BR&id={id_curso}"
)
UA = {"User-Agent": "scraping-campus-unidade/1.0"}

# Campus como vem no dataset -> nome de exibicao/filtro no NoFluxo.
# Segue a convencao ja usada em avaliacoes_disciplinas.campus
# (Darcy / Ceilandia / Gama / Planaltina). O valor bruto fica preservado
# na coluna campus_fonte do CSV de match.
CAMPUS_NORMALIZADO = {
    "DARCY RIBEIRO": "Darcy",
    "FACULDADE DO GAMA": "Gama",
    "FACULDADE DE CEILÂNDIA": "Ceilândia",
    "FACULDADE DE PLANALTINA": "Planaltina",
}
TURNO_SUPABASE_PARA_DATASET = {
    "DIURNO": "MATUTINO E VESPERTINO",
    "INTEGRAL": "MATUTINO E VESPERTINO",
    "NOTURNO": "NOTURNO",
}


def http_get(url, headers=None, timeout=30):
    req = urllib.request.Request(url, headers={**UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def limpar(v):
    v = (v or "").strip()
    return None if v.lower() in ("", "null", "none") else v


def norm(s):
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", re.sub(r"[^A-Z0-9]+", " ", s.upper())).strip()


def baixar_dataset_csv(slug):
    """CSV mais recente do dataset via API CKAN (sem URL fixa de recurso)."""
    pacote = json.loads(http_get(CKAN.format(slug=slug)))["result"]
    csvs = [r for r in pacote["resources"] if (r.get("format") or "").upper() == "CSV"]
    if not csvs:
        raise SystemExit(f"dataset {slug} sem recurso CSV")
    recurso = max(csvs, key=lambda r: r.get("created") or "")
    texto = http_get(recurso["url"]).decode("utf-8-sig", errors="replace")
    delim = (
        ";"
        if texto.splitlines()[0].count(";") > texto.splitlines()[0].count(",")
        else ","
    )
    linhas = list(csv.DictReader(io.StringIO(texto), delimiter=delim))
    meta = {
        "slug": slug,
        "recurso": recurso["name"],
        "recurso_criado_em": recurso.get("created"),
        "url": recurso["url"],
        "linhas": len(linhas),
    }
    return linhas, meta


def resolver_opcoes(id_curso_sigaa, cache, pausa=0.15):
    """id_curso do dataset -> [opcoes] via curriculo.jsf, com cache."""
    chave = str(id_curso_sigaa)
    if chave in cache:
        return cache[chave].get("opcoes", [])
    opcoes, erro = [], None
    for tentativa in range(3):
        try:
            html = http_get(SIGAA_CURRICULO.format(id_curso=id_curso_sigaa)).decode(
                "utf-8", errors="replace"
            )
            txt = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html))
            padrao = re.compile(
                r"(\d{1,6})/(-?\d+),\s*Criado em (\d{4})\s*(Ativa|Inativa)"
            )
            estruturas = [
                {"opcao": int(a), "matriz": b, "criado": int(c), "status": d}
                for a, b, c, d in padrao.findall(txt)
            ]
            opcoes = sorted({e["opcao"] for e in estruturas})
            cache[chave] = {"opcoes": opcoes, "estruturas": estruturas}
            break
        except Exception as e:  # rede/SIGAA fora: tenta de novo, depois desiste
            erro = str(e)
            time.sleep(2 * (tentativa + 1))
    else:
        cache[chave] = {"opcoes": [], "erro": erro}
    time.sleep(pausa)
    return opcoes


def ler_cursos_supabase(args):
    if args.cursos_json:
        with open(args.cursos_json, encoding="utf-8") as f:
            return json.load(f)
    if args.cursos_csv:
        with open(args.cursos_csv, encoding="utf-8-sig") as f:
            linhas = list(csv.DictReader(f))
        for l in linhas:
            l["id_curso"] = int(l["id_curso"])
        return linhas
    url, chave = os.environ.get("SUPABASE_URL"), os.environ.get(
        "SUPABASE_SERVICE_ROLE_KEY"
    )
    if not (url and chave):
        raise SystemExit(
            "informe --cursos-json/--cursos-csv ou defina "
            "SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY"
        )
    # Só cursos da UnB: os dados abertos são dela e o casamento é por nome, que se
    # repete entre universidades (EPIC #394). Exige a migration 20261125.
    dados = http_get(
        f"{url.rstrip('/')}/rest/v1/cursos"
        "?select=id_curso,nome_curso,tipo_curso,turno,campus"
        "&universidade=eq.unb"
        "&order=id_curso&limit=10000",
        headers={"apikey": chave, "Authorization": f"Bearer {chave}"},
    )
    return json.loads(dados)


PREFIXO_DEPARTAMENTO = re.compile(r"^(DEPTO|DEPARTAMENTO)( DE| DA| DO)? ")
# colunas gravadas em public.cursos
CAMPOS_VINCULO = ("campus", "id_unidade", "id_curso_sigaa")


def eh_departamento(unidade):
    return bool(PREFIXO_DEPARTAMENTO.match(norm(unidade.get("nome")) + " "))


def hierarquia(id_responsavel, nome_curso, unidades):
    """(unidade, departamento) a partir da unidade responsavel pelo curso."""
    responsavel = unidades.get(id_responsavel)
    if not responsavel:
        return None, None
    if eh_departamento(responsavel):
        id_pai = limpar(responsavel.get("ID_UNIDADE_RESPONSAVEL"))
        pai = unidades.get(id_pai) or {
            "id_unidade": id_pai,
            "nome": responsavel.get("UNIDADE_RESPONSAVEL"),
            "sigla": None,
        }
        return pai, responsavel
    filhos = [
        u
        for u in unidades.values()
        if limpar(u.get("ID_UNIDADE_RESPONSAVEL")) == id_responsavel
        and eh_departamento(u)
        and PREFIXO_DEPARTAMENTO.sub("", norm(u.get("nome"))) == norm(nome_curso)
    ]
    return responsavel, filhos[0] if len(filhos) == 1 else None


def inteiro(v):
    v = limpar(v)
    return int(v) if v else None


def linhas_unidades(unidades_dataset):
    """Linhas de public.unidades. Pai fora do dataset (reitoria etc.) fica NULL."""
    ids = {inteiro(u["id_unidade"]) for u in unidades_dataset}
    linhas = []
    for u in unidades_dataset:
        pai = inteiro(u.get("ID_UNIDADE_RESPONSAVEL"))
        linhas.append(
            {
                "id_unidade": inteiro(u["id_unidade"]),
                "nome": limpar(u.get("nome")),
                "sigla": limpar(u.get("sigla")),
                "tipo_organizacional": limpar(u.get("TIPO_ORGANIZACIONAL")),
                "id_unidade_pai": pai if pai in ids else None,
            }
        )
    return sorted(linhas, key=lambda x: x["id_unidade"])


def enriquecer(cursos_dataset, unidades_dataset):
    unidades = {limpar(u["id_unidade"]): u for u in unidades_dataset}
    linhas = []
    for c in cursos_dataset:
        unidade, departamento = hierarquia(
            limpar(c.get("id_unidade_responsavel")), c.get("nome"), unidades
        )
        campus_fonte = limpar(c.get("campus"))
        linhas.append(
            {
                "id_curso_sigaa": int(c["id_curso"]),
                "nome": limpar(c.get("nome")),
                "grau": limpar(c.get("grau_academico")),
                "turno": limpar(c.get("turno")),
                "modalidade": limpar(c.get("modalidade_educacao")),
                "situacao": limpar(c.get("situacao_curso")),
                "campus_fonte": campus_fonte,
                "campus": CAMPUS_NORMALIZADO.get(campus_fonte, campus_fonte),
                # a unidade mais especifica; a faculdade sai pelo pai
                "id_unidade": inteiro(
                    (departamento or unidade or {}).get("id_unidade")
                ),
                "unidade": limpar((unidade or {}).get("nome")),
                "departamento": limpar((departamento or {}).get("nome")),
            }
        )
    return linhas


def casar(cursos_supabase, linhas_dataset, cache, usar_sigaa=True):
    por_opcao = collections.defaultdict(list)
    if usar_sigaa:
        for l in linhas_dataset:
            for opcao in resolver_opcoes(l["id_curso_sigaa"], cache):
                por_opcao[opcao].append(l)
    por_nome_grau_turno = collections.defaultdict(list)
    por_nome_grau = collections.defaultdict(list)
    for l in linhas_dataset:
        por_nome_grau_turno[
            (norm(l["nome"]), norm(l["grau"]), norm(l["turno"]))
        ].append(l)
        por_nome_grau[(norm(l["nome"]), norm(l["grau"]))].append(l)

    def decidir(candidatos):
        """(linha, conflito) -- conflito se campus/unidade divergirem."""
        valores = {(c["campus"], c["id_unidade"]) for c in candidatos}
        if len(valores) == 1:
            return candidatos[0], False
        return None, True

    # registros que ja pertencem a algum curso pelo codigo: nao podem ser
    # emprestados por nome a um homonimo (ex.: Turismo a distancia)
    reivindicados = {
        l["id_curso_sigaa"]
        for curso in cursos_supabase
        for l in por_opcao.get(curso["id_curso"], [])
    }

    resultados = []
    for curso in cursos_supabase:
        base = {
            "id_curso": curso["id_curso"],
            "nome_curso": curso.get("nome_curso"),
            "tipo_curso": curso.get("tipo_curso"),
            "turno": curso.get("turno"),
            "campus_atual": curso.get("campus"),
        }
        tentativas = []
        if usar_sigaa and curso["id_curso"] in por_opcao:
            tentativas.append(("opcao_sigaa", por_opcao[curso["id_curso"]]))
        turno_ds = TURNO_SUPABASE_PARA_DATASET.get(
            (curso.get("turno") or "").upper(), ""
        )
        tentativas.append(
            (
                "nome_grau_turno",
                por_nome_grau_turno.get(
                    (
                        norm(curso.get("nome_curso")),
                        norm(curso.get("tipo_curso")),
                        turno_ds,
                    ),
                    [],
                ),
            )
        )
        tentativas.append(
            (
                "nome_grau",
                por_nome_grau.get(
                    (norm(curso.get("nome_curso")), norm(curso.get("tipo_curso"))), []
                ),
            )
        )

        escolhido, metodo, conflito = None, None, []
        for nome_metodo, candidatos in tentativas:
            if nome_metodo != "opcao_sigaa":
                candidatos = [
                    c for c in candidatos if c["id_curso_sigaa"] not in reivindicados
                ]
            if not candidatos:
                continue
            linha, divergente = decidir(candidatos)
            if linha is not None:
                escolhido, metodo = linha, nome_metodo
                break
            conflito = candidatos  # ambiguo: nao desce p/ metodo mais fraco
            metodo = nome_metodo + "_ambiguo"
            break
        if escolhido:
            resultados.append(
                {
                    **base,
                    "status": "match",
                    "metodo": metodo,
                    **{
                        k: escolhido[k]
                        for k in CAMPOS_VINCULO
                        + (
                            "unidade",
                            "departamento",
                            "campus_fonte",
                            "modalidade",
                            "situacao",
                        )
                    },
                    "candidatos": "",
                }
            )
        else:
            resultados.append(
                {
                    **base,
                    "status": "pendencia",
                    "metodo": metodo or "sem_match",
                    **{k: "" for k in CAMPOS_VINCULO},
                    "unidade": "",
                    "departamento": "",
                    "campus_fonte": "",
                    "modalidade": "",
                    "situacao": "",
                    "candidatos": " | ".join(
                        f"{c['nome']} [{c['modalidade']}/{c['situacao']}] "
                        f"campus={c['campus_fonte']} unidade={c['unidade']}"
                        for c in conflito
                    ),
                }
            )
    return resultados


COLUNAS_NOVAS = (
    ("campus", "text"),
    ("id_unidade", "integer references public.unidades (id_unidade)"),
    ("id_curso_sigaa", "bigint"),
)
COLUNAS_UNIDADE = (
    "id_unidade",
    "nome",
    "sigla",
    "tipo_organizacional",
    "id_unidade_pai",
)


def sql_str(v):
    return "NULL" if v in (None, "") else "'" + str(v).replace("'", "''") + "'"


def sql_valor(coluna, v):
    if coluna.startswith("id_"):
        return "NULL" if v in (None, "") else str(int(v))
    return sql_str(v)


def sql_unidades(unidades):
    linhas = [
        "create table if not exists public.unidades (",
        "  id_unidade integer primary key,",
        "  nome text not null,",
        "  sigla text,",
        "  tipo_organizacional text,",
        "  id_unidade_pai integer references public.unidades (id_unidade)",
        ");",
        "alter table public.unidades enable row level security;",
        "drop policy if exists unidades_select_public on public.unidades;",
        "create policy unidades_select_public on public.unidades",
        "  for select to anon, authenticated using (true);",
        "grant select on public.unidades to anon, authenticated;",
        "grant all on public.unidades to service_role;",
        "",
    ]
    if unidades:
        valores = ",\n".join(
            "  (" + ", ".join(sql_valor(c, u[c]) for c in COLUNAS_UNIDADE) + ")"
            for u in unidades
        )
        atualiza = ", ".join(f"{c} = excluded.{c}" for c in COLUNAS_UNIDADE[1:])
        linhas += [
            f"insert into public.unidades ({', '.join(COLUNAS_UNIDADE)}) values",
            valores,
            f"on conflict (id_unidade) do update set {atualiza};",
            "",
        ]
    return linhas


def gerar_sql(resultados, metas, unidades):
    linhas = [
        "-- Unidades academicas + campus dos cursos (Dados Abertos UnB, grupo Ensino)",
        "-- Gerado por scraping_campus_unidade.py -- revisar antes de rodar.",
    ]
    for m in metas:
        linhas.append(
            f"-- fonte: {m['slug']} / {m['recurso']} "
            f"(criado em {m['recurso_criado_em']}) {m['url']}"
        )
    linhas += ["", "begin;", ""] + sql_unidades(unidades)
    linhas += [
        f"alter table public.cursos add column if not exists {c} {t};"
        for c, t in COLUNAS_NOVAS
    ]
    linhas.append("")
    for r in resultados:
        if r["status"] != "match":
            continue
        atribuicoes = ", ".join(f"{k} = {sql_valor(k, r[k])}" for k in CAMPOS_VINCULO)
        linhas.append(
            f"update public.cursos set {atribuicoes} "
            f"where id_curso = {r['id_curso']};"
            f"  -- {r['nome_curso']} ({r['metodo']})"
        )
    linhas += [
        "commit;",
        "",
        "-- conferencia:",
        "-- select campus, count(*) from public.cursos group by 1 order by 2 desc;",
        "-- select * from public.cursos where campus is null;",
    ]
    return "\n".join(linhas) + "\n"


def aplicar(resultados, unidades):
    url, chave = os.environ.get("SUPABASE_URL"), os.environ.get(
        "SUPABASE_SERVICE_ROLE_KEY"
    )
    if not (url and chave):
        raise SystemExit(
            "--apply exige SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no ambiente"
        )
    base = f"{url.rstrip('/')}/rest/v1"
    cab = {
        "apikey": chave,
        "Authorization": f"Bearer {chave}",
        "Content-Type": "application/json",
        "Prefer": "return=minimal",
    }
    # tabela e colunas novas precisam existir antes de gravar
    try:
        http_get(f"{base}/cursos?select=id_curso,id_unidade&limit=1", headers=cab)
        http_get(f"{base}/unidades?select=id_unidade&limit=1", headers=cab)
    except Exception:
        raise SystemExit(
            "public.unidades ou cursos.id_unidade nao existem: "
            "rode antes a migracao do SQL gerado"
        )

    def enviar(caminho, corpo, metodo, extra=None):
        req = urllib.request.Request(
            f"{base}/{caminho}",
            data=json.dumps(corpo).encode(),
            headers={**cab, **(extra or {})},
            method=metodo,
        )
        with urllib.request.urlopen(req, timeout=30):
            pass

    # uma requisicao so: a FK do pai e conferida no fim do insert
    enviar(
        "unidades",
        unidades,
        "POST",
        {"Prefer": "resolution=merge-duplicates,return=minimal"},
    )
    feitos = 0
    for r in resultados:
        if r["status"] != "match":
            continue
        corpo = {k: r[k] or None for k in CAMPOS_VINCULO}
        enviar(f"cursos?id_curso=eq.{r['id_curso']}", corpo, "PATCH")
        feitos += 1
    return feitos


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--cursos-json", help="exportacao de public.cursos (JSON)")
    p.add_argument("--cursos-csv", help="exportacao de public.cursos (CSV)")
    p.add_argument("--out", default=os.path.join(AQUI, "..", "dados", "campus-unidade"))
    p.add_argument(
        "--cache",
        default=os.path.join(AQUI, "mapeamento_opcao_cache.json"),
        help="cache id_curso_sigaa -> opcoes (SIGAA)",
    )
    p.add_argument(
        "--sem-sigaa",
        action="store_true",
        help="nao resolver opcao no SIGAA (so nome+grau+turno)",
    )
    p.add_argument(
        "--apply",
        action="store_true",
        help="gravar no Supabase via PostgREST (padrao: dry-run)",
    )
    args = p.parse_args()

    cursos_ds, meta_cursos = baixar_dataset_csv("cursos-de-graduacao")
    unidades_ds, meta_unidades = baixar_dataset_csv("unidades-academicas")
    print(
        f"cursos-de-graduacao: {meta_cursos['linhas']} linhas "
        f"({meta_cursos['recurso']}, {meta_cursos['recurso_criado_em']})"
    )
    print(
        f"unidades-academicas: {meta_unidades['linhas']} linhas "
        f"({meta_unidades['recurso']}, {meta_unidades['recurso_criado_em']})"
    )

    cache = {}
    if os.path.exists(args.cache):
        cache = json.load(open(args.cache, encoding="utf-8"))
    linhas = enriquecer(cursos_ds, unidades_ds)
    unidades = linhas_unidades(unidades_ds)
    cursos_supabase = ler_cursos_supabase(args)
    resultados = casar(cursos_supabase, linhas, cache, usar_sigaa=not args.sem_sigaa)
    with open(args.cache, "w", encoding="utf-8") as f:
        json.dump(cache, f, ensure_ascii=False, indent=2)

    os.makedirs(args.out, exist_ok=True)
    campos = list(resultados[0].keys())
    for nome, subset in [
        ("campus_unidade_match.csv", resultados),
        ("pendencias.csv", [r for r in resultados if r["status"] != "match"]),
    ]:
        with open(os.path.join(args.out, nome), "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=campos)
            w.writeheader()
            w.writerows(subset)
    with open(
        os.path.join(args.out, "atualizar_campus_unidade.sql"), "w", encoding="utf-8"
    ) as f:
        f.write(gerar_sql(resultados, [meta_cursos, meta_unidades], unidades))

    stats = collections.Counter((r["status"], r["metodo"]) for r in resultados)
    campus = collections.Counter(
        r["campus"] for r in resultados if r["status"] == "match"
    )
    com_depto = sum(1 for r in resultados if r["departamento"])
    relatorio = [
        "# Campus + unidade — relatorio de match",
        "",
        f"- Cursos no Supabase: {len(resultados)}",
        f"- Match: {sum(v for (s, _), v in stats.items() if s == 'match')}",
        f"- Pendencias: {sum(v for (s, _), v in stats.items() if s != 'match')}",
        f"- Com departamento: {com_depto}",
        "",
        "## Por metodo",
        "",
        *[f"- {s}/{m}: {v}" for (s, m), v in sorted(stats.items())],
        "",
        "## Campus (matches)",
        "",
        *[f"- {c or '(null)'}: {v}" for c, v in campus.most_common()],
        "",
        "## Fontes",
        "",
        f"- {meta_cursos['slug']}: {meta_cursos['recurso']} "
        f"({meta_cursos['recurso_criado_em']}), {meta_cursos['linhas']} linhas",
        f"- {meta_unidades['slug']}: {meta_unidades['recurso']} "
        f"({meta_unidades['recurso_criado_em']}), {meta_unidades['linhas']} linhas",
        "",
        "## Pendencias",
        "",
    ]
    for r in resultados:
        if r["status"] != "match":
            relatorio.append(
                f"- {r['id_curso']} {r['nome_curso']} "
                f"({r['tipo_curso']}, {r['turno']}): "
                f"{r['metodo']} {r['candidatos']}"
            )
    with open(os.path.join(args.out, "relatorio.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(relatorio) + "\n")

    print("\n".join(relatorio[:14]))
    if args.apply:
        print(f"aplicados no Supabase: {aplicar(resultados, unidades)} updates")
    else:
        print(f"\ndry-run: nada gravado. Arquivos em {args.out}/")
    return 0


if __name__ == "__main__":
    sys.exit(main())
