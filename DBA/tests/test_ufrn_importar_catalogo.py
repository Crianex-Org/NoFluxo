"""Importador do catálogo da UFRN pela API (EPIC #394, F3): DBA/ufrn/importar_catalogo.py e
DBA/ufrn/api_ufrn.py. A API e o banco são falsos; nada sai para a UFRN nem para o Supabase.
"""

import json

import pytest

from DBA.ufrn import api_ufrn
from DBA.ufrn import importar_catalogo as ic

CURSO = {
    "id-curso": 92127264,
    "curso": "TECNOLOGIA DA INFORMAÇÃO",
    "tipo-curso": "BACHARELADO",
    "municipio": "NATAL",
}
CURRICULO = {
    "id-matriz-curricular": 133797961,
    "id-curso": 92127264,
    "codigo-curriculo": "03",
    "ano": 2019,
    "periodo": 1,
    "turno": "N",
    "enfase": None,
    "ativo": True,
    "ch-total-minima": 300,
    "ch-optativas-minima": 60,
    "ch-complementar-minima": 0,
}


def comp(cid, codigo, semestre=0, ch=60, **extra):
    return {
        "id-componente": cid,
        "codigo": codigo,
        "nome": f"Componente {codigo}",
        "semestre-oferta": semestre,
        "carga-horaria-total": ch,
        "pre-requisitos": None,
        "co-requisitos": None,
        "equivalentes": None,
        "departamento": "IMD",
        **extra,
    }


COMPONENTES = [
    comp(1, "IMD0017", 1, 120),
    comp(2, "IMD0028", 2, 120, **{"pre-requisitos": "( IMD0017 ) "}),
    comp(
        3,
        "DIM0415",
        0,
        **{"pre-requisitos": "( FIL0103 OU DIM0505 ) ", "equivalentes": "ECT2535 "},
    ),
    comp(4, "DIM0437", 0, **{"pre-requisitos": "( DIM0601 E DIM0541.1 )"}),
    comp(5, "DIM0438", 0, **{"co-requisitos": "C0M0072 OU"}),
]


# --- transformação ------------------------------------------------------------


def test_linhas_de_curso_e_matriz_seguem_o_contrato_do_banco():
    assert ic.linha_curso(CURSO) == {
        "universidade": "ufrn",
        "id_externo": "92127264",
        "nome_curso": "TECNOLOGIA DA INFORMACAO",
        "tipo_curso": "Bacharelado",
        "turno": None,
        "campus": "NATAL",
    }
    m = ic.linha_matriz(1000000003, CURRICULO)
    assert m["curriculo_completo"] == "1000000003/03 - 2019.1 - NOTURNO"
    assert (m["versao"], m["ano_vigor"], m["status"], m["id_externo"]) == (
        "03",
        "2019.1",
        "Ativa",
        "133797961",
    )
    assert (
        m["ch_total_exigida"],
        m["ch_optativa_exigida"],
        m["ch_obrigatoria_exigida"],
    ) == (300, 60, 240)
    com_enfase = ic.texto_curriculo(
        7, {**CURRICULO, "turno": "MT", "enfase": "Computação"}
    )
    assert com_enfase == "7/03 - 2019.1 - MATUTINO E VESPERTINO - COMPUTACAO"


def test_plano_obrigatoria_por_semestre_e_rejeicoes_sem_correcao_silenciosa():
    rel = ic.Relatorio()
    plano = ic.planejar_curriculo(CURRICULO, CURSO, COMPONENTES, rel)
    assert plano.grade == [
        ("IMD0017", 1, 0),
        ("IMD0028", 2, 0),
        ("DIM0415", 0, 1),
        ("DIM0437", 0, 1),
        ("DIM0438", 0, 1),
    ]
    assert plano.requisitos["pre_requisitos"] == [
        ("IMD0028", "( IMD0017 )", "IMD0017"),
        (
            "DIM0415",
            "( FIL0103 OU DIM0505 )",
            {"operador": "OU", "condicoes": ["FIL0103", "DIM0505"]},
        ),
    ]
    assert plano.requisitos["equivalencias"] == [("DIM0415", "ECT2535", "ECT2535")]
    assert sorted((r["tipo"], r["codigo"]) for r in rel.rejeicoes) == [
        ("codigo_com_ponto", "DIM0437"),
        ("expressao_invalida", "DIM0438"),
    ]
    assert rel.avisos == []  # 120 + 120 = 300 - 60


def test_ch_obrigatoria_divergente_e_componente_repetido():
    rel = ic.Relatorio()
    repetidos = [comp(1, "IMD0017", 0, 60), comp(1, "IMD0017", 3, 60), comp(9, "", 1)]
    plano = ic.planejar_curriculo(CURRICULO, CURSO, repetidos, rel)
    assert plano.grade == [("IMD0017", 3, 0)]
    assert {r["tipo"] for r in rel.rejeicoes} == {"componente_sem_codigo"}
    assert rel.avisos == [
        {
            "tipo": "ch_obrigatoria_diverge",
            "curriculo": 133797961,
            "soma_obrigatorias": 60,
            "esperado": 240,
        }
    ]


# --- gravação -------------------------------------------------------------------


class RepoFalso:
    def __init__(self):
        self.cursos, self.matrizes, self.materias = {}, {}, {}
        self.grade, self.req = {}, {}

    def salvar_curso(self, linha):
        self.cursos[linha["id_externo"]] = linha
        return 1000000000 + len(self.cursos)

    def salvar_matriz(self, linha):
        self.matrizes[linha["id_externo"]] = linha
        return 50

    def salvar_materias(self, linhas):
        for linha in linhas:
            self.materias.setdefault(linha["codigo_materia"], 700 + len(self.materias))
        return {
            linha["codigo_materia"]: self.materias[linha["codigo_materia"]]
            for linha in linhas
        }

    def substituir_grade(self, id_matriz, itens):
        self.grade[id_matriz] = itens

    def substituir_requisitos(self, tabela, ids_materia, linhas):
        self.req[tabela] = linhas


def test_gravar_liga_ids_e_equivalencia_vale_para_todos_os_cursos():
    repo = RepoFalso()
    plano = ic.planejar_curriculo(CURRICULO, CURSO, COMPONENTES, ic.Relatorio())
    out = ic.gravar(plano, repo)
    assert out == {
        "id_curso": 1000000001,
        "id_matriz": 50,
        "curriculo_completo": "1000000001/03 - 2019.1 - NOTURNO",
    }
    assert repo.matrizes["133797961"]["id_curso"] == 1000000001
    assert repo.grade[50][:2] == [(700, 1, 0), (701, 2, 0)]
    assert repo.req["pre_requisitos"][0] == {
        "id_materia": 701,
        "expressao_original": "( IMD0017 )",
        "expressao_logica": "IMD0017",
    }
    assert repo.req["equivalencias"] == [
        {
            "id_materia": 702,
            "expressao_original": "ECT2535",
            "expressao_logica": "ECT2535",
            "id_curso": None,
            "curriculo": None,
        }
    ]
    assert repo.req["co_requisitos"] == []


class ConsultaFalsa:
    """Subconjunto do PostgREST do supabase-py usado pelo RepositorioSupabase."""

    def __init__(self, banco, tabela):
        self.banco, self.tabela, self.filtros, self.op, self.dados = (
            banco,
            tabela,
            [],
            "select",
            None,
        )

    def select(self, *_):
        return self

    def eq(self, c, v):
        self.filtros.append((c, "eq", v))
        return self

    def in_(self, c, v):
        self.filtros.append((c, "in", list(v)))
        return self

    def is_(self, c, v):
        self.filtros.append((c, "is", v))
        return self

    def limit(self, _):
        return self

    def update(self, d):
        self.op, self.dados = "update", d
        return self

    def insert(self, d):
        self.op, self.dados = "insert", d
        return self

    def delete(self):
        self.op = "delete"
        return self

    def upsert(self, d, on_conflict=""):
        self.op, self.dados, self.on_conflict = "upsert", d, on_conflict
        return self

    def execute(self):
        self.banco.log.append(
            (self.tabela, self.op, self.filtros, getattr(self, "on_conflict", None))
        )
        linhas = (
            self.dados
            if isinstance(self.dados, list)
            else [self.dados] if self.dados else []
        )
        if self.op in ("insert", "upsert"):
            return type(
                "R",
                (),
                {
                    "data": [
                        {**r, "id_curso": 1, "id_matriz": 2, "id_materia": 3}
                        for r in linhas
                    ]
                },
            )
        if self.op == "select":
            return type("R", (), {"data": self.banco.selects.get(self.tabela, [])})
        return type("R", (), {"data": []})


class BancoFalso:
    def __init__(self, selects=None):
        self.selects, self.log = selects or {}, []

    def table(self, nome):
        return ConsultaFalsa(self, nome)


def test_repositorio_supabase_so_escreve_linhas_da_ufrn():
    banco = BancoFalso(
        {
            "cursos": [{"id_curso": 9}],
            "materias_por_curso": [{"id_materia_curso": 77, "id_materia": 5}],
        }
    )
    repo = ic.RepositorioSupabase(banco)
    assert repo.salvar_curso({"id_externo": "1"}) == 9
    _, op, filtros, _ = banco.log[-1]
    assert op == "update" and ("universidade", "eq", "ufrn") in filtros
    repo.salvar_materias([{"codigo_materia": "IMD0017"}])
    assert banco.log[-1][3] == "universidade,codigo_materia"
    repo.substituir_grade(2, [(3, 1, 0)])
    assert (
        "materias_por_curso",
        "delete",
        [("id_materia_curso", "in", [77])],
        None,
    ) in banco.log
    repo.substituir_requisitos("equivalencias", [3], [])
    assert banco.log[-1][2] == [("id_materia", "in", [3]), ("id_curso", "is", "null")]


# --- execução --------------------------------------------------------------------


class ApiFalsa:
    def __init__(self):
        self.chamadas = 0

    def curriculo(self, id_cur):
        return CURRICULO if id_cur == 133797961 else None

    def curso(self, _):
        return CURSO

    def componentes_do_curriculo(self, _):
        return COMPONENTES

    def curriculos_do_curso(self, _):
        return [CURRICULO, {**CURRICULO, "id-matriz-curricular": 1}]

    def cursos_graduacao(self):
        return [CURSO]

    def curriculos_ativos(self):
        return [CURRICULO, {**CURRICULO, "id-matriz-curricular": 5, "id-curso": 1}]


def test_dry_run_nao_escreve_e_relata_curriculo_inexistente():
    rel = ic.Relatorio()
    out = ic.executar(ApiFalsa(), None, [133797961, 404], rel, log=lambda *_: None)
    assert out == [
        {
            "curriculo": 133797961,
            "curso": "TECNOLOGIA DA INFORMACAO",
            "componentes": 5,
            "obrigatorias": 2,
            "requisitos": {"pre_requisitos": 2, "co_requisitos": 0, "equivalencias": 1},
        }
    ]
    assert {"tipo": "curriculo_inexistente", "curriculo": 404} in rel.rejeicoes


def test_selecao_de_curriculos_sem_repeticao_e_ativos_so_da_graduacao():
    args = ic.argparse.Namespace(curriculo=[133797961], curso=[92127264], ativos=True)
    assert ic.ids_curriculos(ApiFalsa(), args) == [133797961, 1]


def test_trava_de_destino_e_env_sem_sobrescrever(tmp_path):
    ic.checar_destino("http://127.0.0.1:58431", False)
    with pytest.raises(SystemExit, match="não é local"):
        ic.checar_destino("https://abc.supabase.co", False)
    ic.checar_destino("https://abc.supabase.co", True)
    env_arquivo = tmp_path / ".env"
    env_arquivo.write_text(
        "# c\nSUPABASE_URL=https://prod\nexport UFRN_API_KEY='k'\n", encoding="utf-8"
    )
    ambiente = {"SUPABASE_URL": "http://127.0.0.1:58431"}
    ic.carregar_env(env_arquivo, ambiente)
    assert ambiente == {"SUPABASE_URL": "http://127.0.0.1:58431", "UFRN_API_KEY": "k"}


# --- cliente M2M ------------------------------------------------------------------


def transporte_falso(respostas):
    pedidos = []

    def t(url, headers, method):
        pedidos.append((method, url, headers))
        for chave, fila in respostas.items():
            if chave in url:
                return fila.pop(0) if isinstance(fila, list) else fila
        return 404, b""

    return t, pedidos


def test_api_pagina_com_token_e_chave():
    pagina = json.dumps([{"id": i} for i in range(100)]).encode()
    t, pedidos = transporte_falso(
        {
            "oauth/token": (200, b'{"access_token": "T"}'),
            "offset=0": (200, pagina),
            "offset=100": (200, b"[]"),
        }
    )
    api = api_ufrn.ApiUfrn("id", "seg", "chave", transporte=t, pausa_s=0)
    assert len(api.componentes_do_curriculo(1)) == 100
    get = [p for p in pedidos if p[0] == "GET"]
    assert len(get) == 2 and "id-matriz-curricular=1" in get[0][1]
    assert (
        get[0][2]["Authorization"] == "Bearer T" and get[0][2]["x-api-key"] == "chave"
    )


def test_api_renova_token_em_401_espera_em_429_e_falha_em_400():
    esperas = []
    t, pedidos = transporte_falso(
        {
            "oauth/token": [
                (200, b'{"access_token": "A"}'),
                (200, b'{"access_token": "B"}'),
            ],
            "/cursos/1": [(401, b""), (429, b""), (200, b'{"id-curso": 1}')],
            "/cursos/2": (400, b"erro"),
        }
    )
    api = api_ufrn.ApiUfrn(
        "id", "seg", "chave", transporte=t, pausa_s=0, dormir=esperas.append
    )
    assert api.curso(1) == {"id-curso": 1}
    assert [p[2].get("Authorization") for p in pedidos if p[0] == "GET"] == [
        "Bearer A",
        "Bearer B",
        "Bearer B",
    ]
    assert esperas == [2]
    with pytest.raises(api_ufrn.ErroApiUfrn, match="HTTP 400"):
        api.curso(2)


def test_api_exige_credenciais():
    with pytest.raises(api_ufrn.ErroApiUfrn, match="ausentes"):
        api_ufrn.ApiUfrn("", "", "")
