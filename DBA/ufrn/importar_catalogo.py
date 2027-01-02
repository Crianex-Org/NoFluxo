"""Importa o catálogo da UFRN pela API (EPIC #394, F3, PR10).

O portal de dados abertos (dados.ufrn.br) está fora do ar desde 28/11/2026; a fonte
é a própria API da UFRN, com token M2M (`api_ufrn.py`). O que a API chama de
"matriz curricular" é o currículo: o `id-curriculo` do discente.

Para cada currículo grava, só com `universidade = 'ufrn'`:
  cursos            um por curso da UFRN (`id_externo` = id-curso); o id_curso é o do NoFluxo
  matrizes          um por currículo (`id_externo` = id do currículo)
  materias          um por componente (chave `(universidade, codigo_materia)`, `id_externo` = id-componente)
  materias_por_curso  a grade: obrigatória se `semestre-oferta > 0` (nivel = semestre), senão optativa (nivel 0)
  pre_requisitos, co_requisitos, equivalencias  a expressão inteira por componente, como o script 02 da UnB

Expressões com código de ponto (`DIM0541.1`) e tokens inválidos da fonte vão para o relatório
de rejeições, sem correção silenciosa: o parser compartilhado ainda corta o ponto (PR6).

Uso (só no Supabase local, a menos de --permitir-remoto):
  SUPABASE_URL=http://127.0.0.1:58431 SUPABASE_SERVICE_ROLE_KEY=... \\
    python DBA/ufrn/importar_catalogo.py --curriculo 133797961 --dry-run
Opções: --curriculo ID (repetível), --curso ID (todos os currículos do curso), --ativos
(currículos ativos da graduação), --dry-run, --relatorio arquivo.json.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterable, Optional, Protocol
from urllib.parse import urlparse

_DBA = Path(__file__).resolve().parents[1]
for _p in (_DBA / "database", _DBA / "ufrn"):
    if str(_p) not in sys.path:
        sys.path.insert(0, str(_p))

from expressao_parser import (
    is_expressao_valida,
    normalize_input,
    parse_expression,
)  # noqa: E402

UNIVERSIDADE = "ufrn"
CODIGO_COMPONENTE = re.compile(r"^[A-Z]{2,}\d{3,}(\.\d+)?$")
CODIGO_COM_PONTO = re.compile(r"[A-Za-z]{2,}\d{3,}\.\d")
TURNOS = {
    "M": "MATUTINO",
    "T": "VESPERTINO",
    "N": "NOTURNO",
    "MT": "MATUTINO E VESPERTINO",
    "TN": "VESPERTINO E NOTURNO",
    "MN": "MATUTINO E NOTURNO",
    "MTN": "INTEGRAL",
}
HOSTS_LOCAIS = {"127.0.0.1", "localhost", "::1"}
TABELAS_REQUISITO = {
    "pre-requisitos": "pre_requisitos",
    "co-requisitos": "co_requisitos",
    "equivalentes": "equivalencias",
}


# --- relatório --------------------------------------------------------------


@dataclass
class Relatorio:
    rejeicoes: list = field(default_factory=list)
    avisos: list = field(default_factory=list)

    def rejeitar(self, tipo: str, **dados: Any) -> None:
        self.rejeicoes.append({"tipo": tipo, **dados})

    def avisar(self, tipo: str, **dados: Any) -> None:
        self.avisos.append({"tipo": tipo, **dados})


# --- transformação (pura) ---------------------------------------------------


def maiusculo_sem_acentos(texto: Optional[str]) -> str:
    s = unicodedata.normalize("NFKD", texto or "")
    return "".join(c for c in s if not unicodedata.combining(c)).upper().strip()


def linha_curso(curso: dict) -> dict:
    tipo = (curso.get("tipo-curso") or "").strip()
    return {
        "universidade": UNIVERSIDADE,
        "id_externo": str(curso["id-curso"]),
        "nome_curso": maiusculo_sem_acentos(curso.get("curso")),
        "tipo_curso": tipo.capitalize() or None,
        "turno": None,  # na UFRN o turno é do currículo, não do curso
        "campus": (curso.get("municipio") or "").strip() or None,
    }


def texto_curriculo(id_curso: int, cur: dict) -> str:
    """`id_curso/codigo - ano.periodo - TURNO[ - ÊNFASE]`: o código antes da barra é o id_curso, como na UnB."""
    turno = TURNOS.get(
        (cur.get("turno") or "").strip().upper(),
        (cur.get("turno") or "").strip().upper(),
    )
    partes = [
        f"{id_curso}/{(cur.get('codigo-curriculo') or '').strip()} - {cur.get('ano')}.{cur.get('periodo')}"
    ]
    if turno:
        partes.append(turno)
    if (cur.get("enfase") or "").strip():
        partes.append(maiusculo_sem_acentos(cur["enfase"]))
    return " - ".join(partes)


def _int(valor: Any) -> Optional[int]:
    try:
        return int(valor) if valor is not None else None
    except (TypeError, ValueError):
        return None


def linha_matriz(id_curso: int, cur: dict) -> dict:
    total = _int(cur.get("ch-total-minima"))
    opt = _int(cur.get("ch-optativas-minima"))
    comp = _int(cur.get("ch-complementar-minima"))
    obrig = total - (opt or 0) - (comp or 0) if total is not None else None
    return {
        "universidade": UNIVERSIDADE,
        "id_externo": str(cur["id-matriz-curricular"]),
        "id_curso": id_curso,
        "versao": (cur.get("codigo-curriculo") or "").strip() or "1",
        "ano_vigor": f"{cur.get('ano')}.{cur.get('periodo')}",
        "curriculo_completo": texto_curriculo(id_curso, cur),
        "ch_obrigatoria_exigida": obrig,
        "ch_optativa_exigida": opt,
        "ch_complementar_exigida": comp,
        "ch_total_exigida": total,
        "status": "Ativa" if cur.get("ativo") else "Inativa",
    }


def nivel(comp: dict) -> int:
    """Semestre de oferta; 0 = optativa (a API devolve `disciplina-obrigatoria` nulo)."""
    return max(_int(comp.get("semestre-oferta")) or 0, 0)


def linha_materia(comp: dict) -> dict:
    return {
        "universidade": UNIVERSIDADE,
        "id_externo": str(comp["id-componente"]),
        "codigo_materia": comp["codigo"].strip().upper(),
        "nome_materia": maiusculo_sem_acentos(comp.get("nome")),
        "carga_horaria": _int(comp.get("carga-horaria-total")),
        "ementa": (comp.get("ementa") or "").strip() or None,
        "departamento": (comp.get("departamento") or "").strip() or None,
    }


def converter_expressao(expr: Optional[str], codigo: str, campo: str, rel: Relatorio):
    """(original, lógica) ou None. Código com ponto e token inválido vão para o relatório."""
    original = normalize_input(expr or "")
    if not original:
        return None
    if CODIGO_COM_PONTO.search(original):
        rel.rejeitar("codigo_com_ponto", codigo=codigo, campo=campo, expressao=original)
        return None
    try:
        logica = parse_expression(original)
    except ValueError as e:
        rel.rejeitar(
            "expressao_invalida",
            codigo=codigo,
            campo=campo,
            expressao=original,
            erro=str(e),
        )
        return None
    if not is_expressao_valida(logica):
        rel.rejeitar(
            "expressao_invalida",
            codigo=codigo,
            campo=campo,
            expressao=original,
            erro="estrutura",
        )
        return None
    return original, logica


@dataclass
class PlanoCurriculo:
    curso: dict
    curriculo: dict  # DTO da API, para montar a matriz depois de saber o id_curso
    materias: list  # linhas de `materias`
    grade: list  # (codigo, nivel, tipo_natureza)
    requisitos: dict  # tabela -> [(codigo, original, logica)]


def planejar_curriculo(
    cur: dict, curso: dict, componentes: Iterable[dict], rel: Relatorio
) -> PlanoCurriculo:
    id_cur = cur["id-matriz-curricular"]
    por_id: dict = {}
    for comp in componentes:
        cid, codigo = (
            comp.get("id-componente"),
            (comp.get("codigo") or "").strip().upper(),
        )
        if cid is None or not codigo:
            rel.rejeitar("componente_sem_codigo", curriculo=id_cur, id_componente=cid)
            continue
        if not CODIGO_COMPONENTE.match(codigo):
            rel.avisar("codigo_fora_do_padrao", curriculo=id_cur, codigo=codigo)
        anterior = por_id.get(cid)
        # Mesmo componente repetido: vale a ocorrência obrigatória de menor semestre.
        if anterior is None or (
            nivel(comp) > 0 and (nivel(anterior) == 0 or nivel(comp) < nivel(anterior))
        ):
            por_id[cid] = comp

    materias, grade = [], []
    requisitos: dict = {t: [] for t in TABELAS_REQUISITO.values()}
    vistos: set = set()
    for comp in por_id.values():
        linha = linha_materia(comp)
        if linha["codigo_materia"] in vistos:
            rel.rejeitar(
                "codigo_duplicado", curriculo=id_cur, codigo=linha["codigo_materia"]
            )
            continue
        vistos.add(linha["codigo_materia"])
        materias.append(linha)
        n = nivel(comp)
        grade.append((linha["codigo_materia"], n, 0 if n > 0 else 1))
        for campo, tabela in TABELAS_REQUISITO.items():
            conv = converter_expressao(
                comp.get(campo), linha["codigo_materia"], campo, rel
            )
            if conv:
                requisitos[tabela].append((linha["codigo_materia"], *conv))

    ch_grade = sum(
        m["carga_horaria"] or 0 for m, (_, n, _t) in zip(materias, grade) if n > 0
    )
    total, opt, compl = (
        _int(cur.get(k))
        for k in ("ch-total-minima", "ch-optativas-minima", "ch-complementar-minima")
    )
    if total is not None and ch_grade != total - (opt or 0) - (compl or 0):
        rel.avisar(
            "ch_obrigatoria_diverge",
            curriculo=id_cur,
            soma_obrigatorias=ch_grade,
            esperado=total - (opt or 0) - (compl or 0),
        )
    return PlanoCurriculo(linha_curso(curso), cur, materias, grade, requisitos)


# --- gravação ---------------------------------------------------------------


class Repositorio(Protocol):
    def salvar_curso(self, linha: dict) -> int: ...

    def salvar_matriz(self, linha: dict) -> int: ...

    def salvar_materias(self, linhas: list) -> dict: ...

    def substituir_grade(self, id_matriz: int, itens: list) -> None: ...

    def substituir_requisitos(
        self, tabela: str, ids_materia: list, linhas: list
    ) -> None: ...


def gravar(plano: PlanoCurriculo, repo: Repositorio) -> dict:
    id_curso = repo.salvar_curso(plano.curso)
    matriz = linha_matriz(id_curso, plano.curriculo)
    id_matriz = repo.salvar_matriz(matriz)
    ids = repo.salvar_materias(plano.materias)
    repo.substituir_grade(id_matriz, [(ids[c], n, t) for c, n, t in plano.grade])
    for tabela, itens in plano.requisitos.items():
        linhas = [
            {"id_materia": ids[c], "expressao_original": o, "expressao_logica": lg}
            for c, o, lg in itens
        ]
        if (
            tabela == "equivalencias"
        ):  # equivalência do componente vale para todos os cursos
            for linha in linhas:
                linha.update({"id_curso": None, "curriculo": None})
        repo.substituir_requisitos(tabela, list(ids.values()), linhas)
    return {
        "id_curso": id_curso,
        "id_matriz": id_matriz,
        "curriculo_completo": matriz["curriculo_completo"],
    }


def _lotes(itens: list, tamanho: int = 100):
    for i in range(0, len(itens), tamanho):
        yield itens[i : i + tamanho]


class RepositorioSupabase:
    """Escreve só linhas da UFRN; o que é da UnB nunca entra num filtro de escrita."""

    def __init__(self, cliente: Any):
        self.db = cliente

    def _salvar_por_externo(self, tabela: str, chave: str, linha: dict) -> int:
        achado = (
            self.db.table(tabela)
            .select(chave)
            .eq("universidade", UNIVERSIDADE)
            .eq("id_externo", linha["id_externo"])
            .limit(1)
            .execute()
            .data
        )
        if achado:
            self.db.table(tabela).update(linha).eq(chave, achado[0][chave]).eq(
                "universidade", UNIVERSIDADE
            ).execute()
            return achado[0][chave]
        return self.db.table(tabela).insert(linha).execute().data[0][chave]

    def salvar_curso(self, linha: dict) -> int:
        return self._salvar_por_externo("cursos", "id_curso", linha)

    def salvar_matriz(self, linha: dict) -> int:
        return self._salvar_por_externo("matrizes", "id_matriz", linha)

    def salvar_materias(self, linhas: list) -> dict:
        ids: dict = {}
        for lote in _lotes(linhas):
            dados = (
                self.db.table("materias")
                .upsert(lote, on_conflict="universidade,codigo_materia")
                .execute()
                .data
            )
            ids.update({d["codigo_materia"]: d["id_materia"] for d in dados})
        return ids

    def substituir_grade(self, id_matriz: int, itens: list) -> None:
        novos = {i for i, _, _ in itens}
        atuais = (
            self.db.table("materias_por_curso")
            .select("id_materia_curso,id_materia")
            .eq("id_matriz", id_matriz)
            .execute()
            .data
        )
        sobrando = [
            a["id_materia_curso"] for a in atuais if a["id_materia"] not in novos
        ]
        for lote in _lotes(sobrando):
            self.db.table("materias_por_curso").delete().in_(
                "id_materia_curso", lote
            ).execute()
        linhas = [
            {"id_matriz": id_matriz, "id_materia": i, "nivel": n, "tipo_natureza": t}
            for i, n, t in itens
        ]
        for lote in _lotes(linhas):
            self.db.table("materias_por_curso").upsert(
                lote, on_conflict="id_matriz,id_materia"
            ).execute()

    def substituir_requisitos(
        self, tabela: str, ids_materia: list, linhas: list
    ) -> None:
        for lote in _lotes(ids_materia):
            q = self.db.table(tabela).delete().in_("id_materia", lote)
            if tabela == "equivalencias":
                q = q.is_("id_curso", "null")
            q.execute()
        for lote in _lotes(linhas):
            self.db.table(tabela).insert(lote).execute()


# --- execução ---------------------------------------------------------------


def carregar_env(caminho: Path, ambiente: Optional[dict] = None) -> None:
    """KEY=VALOR de um .env, sem sobrescrever o que já está no ambiente."""
    ambiente = os.environ if ambiente is None else ambiente
    if not caminho.is_file():
        return
    for linha in caminho.read_text(encoding="utf-8").splitlines():
        linha = linha.strip()
        if not linha or linha.startswith("#") or "=" not in linha:
            continue
        chave, valor = linha.split("=", 1)
        chave = chave.strip().removeprefix("export ").strip()
        ambiente.setdefault(chave, valor.strip().strip("'\""))


def checar_destino(url: str, permitir_remoto: bool) -> None:
    host = urlparse(url or "").hostname
    if not host:
        raise SystemExit("SUPABASE_URL ausente.")
    if host not in HOSTS_LOCAIS and not permitir_remoto:
        raise SystemExit(
            f"Destino {host} não é local. Nenhuma linha da UFRN entra em produção antes de PR2, PR3 e PR7 "
            "(plans/2026-11-28_ufrn-plano-de-acao.md); use --permitir-remoto só com autorização do mantenedor."
        )


def ids_curriculos(api: Any, args: argparse.Namespace) -> list:
    ids = list(args.curriculo or [])
    for id_curso in args.curso or []:
        ids += [c["id-matriz-curricular"] for c in api.curriculos_do_curso(id_curso)]
    if args.ativos:
        graduacao = {c["id-curso"] for c in api.cursos_graduacao()}
        ids += [
            c["id-matriz-curricular"]
            for c in api.curriculos_ativos()
            if c.get("id-curso") in graduacao
        ]
    return list(dict.fromkeys(ids))


def executar(
    api: Any, repo: Optional[Repositorio], curriculos: list, rel: Relatorio, log=print
) -> list:
    """Com repo None é dry-run: busca, valida e relata, sem escrever."""
    cursos_cache: dict = {}
    resultado = []
    for id_cur in curriculos:
        cur = api.curriculo(id_cur)
        if not cur:
            rel.rejeitar("curriculo_inexistente", curriculo=id_cur)
            continue
        id_curso_ufrn = cur.get("id-curso")
        if id_curso_ufrn not in cursos_cache:
            cursos_cache[id_curso_ufrn] = api.curso(id_curso_ufrn)
        curso = cursos_cache[id_curso_ufrn]
        if not curso:
            rel.rejeitar("curso_inexistente", curriculo=id_cur, id_curso=id_curso_ufrn)
            continue
        plano = planejar_curriculo(
            cur, curso, api.componentes_do_curriculo(id_cur), rel
        )
        resumo = {
            "curriculo": id_cur,
            "curso": plano.curso["nome_curso"],
            "componentes": len(plano.materias),
            "obrigatorias": sum(1 for _, n, _ in plano.grade if n > 0),
            "requisitos": {t: len(v) for t, v in plano.requisitos.items()},
        }
        if repo is not None:
            resumo.update(gravar(plano, repo))
        log(json.dumps(resumo, ensure_ascii=False))
        resultado.append(resumo)
    return resultado


def main(argv: Optional[list] = None) -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument(
        "--curriculo",
        type=int,
        action="append",
        help="id do currículo (id-curriculo do discente)",
    )
    ap.add_argument(
        "--curso",
        type=int,
        action="append",
        help="id-curso da UFRN: importa todos os currículos",
    )
    ap.add_argument(
        "--ativos", action="store_true", help="todos os currículos ativos da graduação"
    )
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument(
        "--relatorio", type=Path, help="grava o relatório de rejeições em JSON"
    )
    ap.add_argument("--permitir-remoto", action="store_true")
    args = ap.parse_args(argv)
    if not (args.curriculo or args.curso or args.ativos):
        ap.error("informe --curriculo, --curso ou --ativos")

    # Credenciais da UFRN; o que já está no ambiente (SUPABASE_URL incluída) tem precedência e passa pela trava.
    carregar_env(_DBA.parent / "backend" / ".env")

    from api_ufrn import ApiUfrn

    api = ApiUfrn.do_ambiente()
    repo = None
    if not args.dry_run:
        url = os.getenv("SUPABASE_URL", "")
        checar_destino(url, args.permitir_remoto)
        from supabase import create_client

        repo = RepositorioSupabase(
            create_client(url, os.environ["SUPABASE_SERVICE_ROLE_KEY"])
        )

    rel = Relatorio()
    resultado = executar(api, repo, ids_curriculos(api, args), rel)
    print(
        f"{'[dry-run] ' if args.dry_run else ''}{len(resultado)} currículo(s); "
        f"{len(rel.rejeicoes)} rejeição(ões); {len(rel.avisos)} aviso(s); {api.chamadas} chamada(s) à API"
    )
    if args.relatorio:
        args.relatorio.write_text(
            json.dumps(
                {
                    "curriculos": resultado,
                    "rejeicoes": rel.rejeicoes,
                    "avisos": rel.avisos,
                },
                ensure_ascii=False,
                indent=1,
            ),
            encoding="utf-8",
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
