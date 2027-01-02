"""Escopo por universidade dos scripts de carga da UnB (EPIC #394, F1 PR2).

Os scripts 01 a 05 de DBA/database carregam só a UnB. Com linhas da UFRN no
mesmo banco, nenhum deles pode ler, alterar ou apagar o que é de outra
universidade. Cada teste semeia UnB e UFRN num banco falso em memória (o
subconjunto do PostgREST que os scripts usam), roda a função real do script e
confere que as linhas da UFRN continuam idênticas.
"""

import copy
import importlib.util
import json
import re
import sys
import types
from pathlib import Path

import pytest

DBA_DIR = Path(__file__).resolve().parents[1]
DBA_DATABASE = DBA_DIR / "database"

# Chave primária gerada pelo banco quando o insert não a informa.
CHAVES = {
    "cursos": "id_curso",
    "matrizes": "id_matriz",
    "materias": "id_materia",
    "turmas": "id_turmas",
}
# Mesmas tabelas que recebem `universidade DEFAULT 'unb'` na migration 20261125.
COM_UNIVERSIDADE = {"cursos", "matrizes", "materias", "calendario_academico"}
# Join embutido (`tabela!inner(...)`) -> coluna de ligação.
JOINS = {("turmas", "materias"): "id_materia"}
# Colunas GENERATED: o banco preenche; o valor não importa para o escopo.
GERADAS = {"calendario_academico": {"limite_matricula_25pct": None}}


def com_geradas(tabela, linha):
    return {**GERADAS.get(tabela, {}), **linha}


class Resposta:
    def __init__(self, data, count=None):
        self.data = data
        self.count = count


class BancoFalso:
    def __init__(self, tabelas):
        self.tabelas = {
            nome: [com_geradas(nome, linha) for linha in linhas]
            for nome, linhas in tabelas.items()
        }
        self._proximo_id = 50_000

    def table(self, nome):
        return Consulta(self, nome)

    def linhas(self, tabela, **filtro):
        return [
            linha
            for linha in self.tabelas.get(tabela, [])
            if all(linha.get(coluna) == valor for coluna, valor in filtro.items())
        ]

    def novo_id(self):
        self._proximo_id += 1
        return self._proximo_id


class Consulta:
    def __init__(self, banco, tabela):
        self.banco = banco
        self.tabela = tabela
        self.operacao = "select"
        self.dados = None
        self.filtros = []
        self.embutida = None
        self.conflito = []
        self.intervalo = None
        self.limite = None
        self.contar = False

    # --- construção da consulta -------------------------------------------
    def select(self, colunas="*", count=None):
        self.contar = count == "exact"
        achado = re.search(r"(\w+)!inner\(", colunas)
        self.embutida = achado.group(1) if achado else None
        return self

    def eq(self, coluna, valor):
        self.filtros.append((coluna, lambda atual: atual == valor))
        return self

    def lt(self, coluna, valor):
        self.filtros.append((coluna, lambda atual: atual is not None and atual < valor))
        return self

    def gte(self, coluna, valor):
        self.filtros.append(
            (coluna, lambda atual: atual is not None and atual >= valor)
        )
        return self

    def in_(self, coluna, valores):
        self.filtros.append((coluna, lambda atual: atual in set(valores)))
        return self

    def order(self, *_args, **_kwargs):
        return self

    def range(self, inicio, fim):
        self.intervalo = (inicio, fim)
        return self

    def limit(self, n):
        self.limite = n
        return self

    def delete(self):
        self.operacao = "delete"
        return self

    def update(self, campos):
        self.operacao = "update"
        self.dados = campos
        return self

    def insert(self, dados):
        self.operacao = "insert"
        self.dados = dados
        return self

    def upsert(self, dados, on_conflict=""):
        self.operacao = "upsert"
        self.dados = dados
        self.conflito = [c.strip() for c in on_conflict.split(",") if c.strip()]
        return self

    # --- execução ----------------------------------------------------------
    def _com_embutida(self, linha):
        if not self.embutida:
            return linha
        ligacao = JOINS[(self.tabela, self.embutida)]
        alvo = self.banco.linhas(self.embutida, **{ligacao: linha.get(ligacao)})
        return {**linha, self.embutida: dict(alvo[0])} if alvo else None

    def _casa(self, linha):
        for coluna, condicao in self.filtros:
            valor = linha
            for parte in coluna.split("."):
                valor = valor.get(parte) if isinstance(valor, dict) else None
            if not condicao(valor):
                return False
        return True

    def _gravar(self, novo, linhas):
        if self.operacao == "upsert":
            for linha in linhas:
                if all(linha.get(c) == novo.get(c) for c in self.conflito):
                    linha.update(novo)
                    return dict(linha)
        linha = com_geradas(self.tabela, novo)
        if self.tabela in COM_UNIVERSIDADE:
            linha.setdefault("universidade", "unb")
        chave = CHAVES.get(self.tabela)
        if chave and linha.get(chave) is None:
            linha[chave] = self.banco.novo_id()
        linhas.append(linha)
        return dict(linha)

    def execute(self):
        linhas = self.banco.tabelas.setdefault(self.tabela, [])
        if self.operacao in ("insert", "upsert"):
            novos = self.dados if isinstance(self.dados, list) else [self.dados]
            return Resposta([self._gravar(novo, linhas) for novo in novos])

        alvo = []
        for linha in linhas:
            vista = self._com_embutida(linha)
            if vista is not None and self._casa(vista):
                alvo.append((linha, vista))

        if self.operacao == "select":
            resultado = [dict(vista) for _, vista in alvo]
            total = len(resultado) if self.contar else None
            if self.intervalo:
                resultado = resultado[self.intervalo[0] : self.intervalo[1] + 1]
            if self.limite is not None:
                resultado = resultado[: self.limite]
            return Resposta(resultado, total)
        if self.operacao == "delete":
            ids = {id(linha) for linha, _ in alvo}
            self.banco.tabelas[self.tabela] = [x for x in linhas if id(x) not in ids]
            return Resposta([dict(linha) for linha, _ in alvo])
        for linha, _ in alvo:
            linha.update(self.dados)
        return Resposta([dict(linha) for linha, _ in alvo])


@pytest.fixture
def carregar_script(monkeypatch):
    """Importa um script de DBA/database com o cliente Supabase trocado pelo banco falso."""
    monkeypatch.setenv("SUPABASE_URL", "http://supabase-falso.invalid")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_teste")
    monkeypatch.syspath_prepend(str(DBA_DATABASE))
    # Os scripts fazem `from config import ...`: garante o config.py de DBA/database.
    for nome in ("config", "diff_utils"):
        monkeypatch.delitem(sys.modules, nome, raising=False)

    def carregar(caminho, banco):
        """`caminho` relativo a DBA/, sem `.py` (os nomes começam com dígito: sem import)."""
        falso = types.ModuleType("supabase")
        falso.create_client = lambda _url, _chave: banco
        monkeypatch.setitem(sys.modules, "supabase", falso)
        spec = importlib.util.spec_from_file_location(
            f"script_{Path(caminho).name}", DBA_DIR / f"{caminho}.py"
        )
        modulo = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(modulo)
        return modulo

    return carregar


def linhas_ufrn(banco):
    """Retrato de tudo que pertence à UFRN (direta ou indiretamente), para comparar antes/depois."""
    materias_ufrn = {
        m["id_materia"] for m in banco.linhas("materias", universidade="ufrn")
    }
    retrato = {
        t: copy.deepcopy(banco.linhas(t, universidade="ufrn"))
        for t in sorted(COM_UNIVERSIDADE)
    }
    retrato["turmas"] = copy.deepcopy(
        [t for t in banco.tabelas.get("turmas", []) if t["id_materia"] in materias_ufrn]
    )
    return retrato


# Ids da UFRN vêm do IDENTITY da migration (a partir de 1.000.000.000).
CURSO_UFRN_SEM_MATRIZ = 1_000_000_000
CURSO_UFRN_COM_MATRIZ = 1_000_000_001


def catalogo_misto():
    return BancoFalso(
        {
            "cursos": [
                {
                    "id_curso": 6360,
                    "nome_curso": "ENGENHARIA DE SOFTWARE",
                    "tipo_curso": "Bacharelado",
                    "turno": "DIURNO",
                    "universidade": "unb",
                },
                {
                    "id_curso": CURSO_UFRN_SEM_MATRIZ,
                    "nome_curso": "CIÊNCIA E TECNOLOGIA",
                    "tipo_curso": "Bacharelado",
                    "turno": "DIURNO",
                    "universidade": "ufrn",
                },
                {
                    "id_curso": CURSO_UFRN_COM_MATRIZ,
                    "nome_curso": "ENGENHARIA DE COMPUTAÇÃO",
                    "tipo_curso": "Bacharelado",
                    "turno": "NOTURNO",
                    "universidade": "ufrn",
                },
            ],
            "matrizes": [
                {
                    "id_matriz": 1,
                    "id_curso": 6360,
                    "curriculo_completo": "6360/2 - 2024.1",
                    "universidade": "unb",
                },
                {
                    "id_matriz": 2,
                    "id_curso": CURSO_UFRN_COM_MATRIZ,
                    "curriculo_completo": "UFRN EC 02 - 2023.1",
                    "universidade": "ufrn",
                },
            ],
            "materias": [
                {
                    "id_materia": 10,
                    "codigo_materia": "CIC0004",
                    "nome_materia": "ALGORITMOS",
                    "ementa": "UnB",
                    "universidade": "unb",
                },
                {
                    "id_materia": 20,
                    "codigo_materia": "DIM0541.1",
                    "nome_materia": "ESTRUTURAS DE DADOS",
                    "ementa": "UFRN",
                    "universidade": "ufrn",
                },
                {
                    "id_materia": 21,
                    "codigo_materia": "ECT2101",
                    "nome_materia": "PRÉ-CÁLCULO",
                    "ementa": "UFRN",
                    "universidade": "ufrn",
                },
            ],
            "turmas": [
                {
                    "id_turmas": 100,
                    "id_materia": 10,
                    "turma": "01",
                    "ano_periodo": "2026.2",
                    "last_updated_at": "2026-11-01T00:00:00Z",
                },
                {
                    "id_turmas": 101,
                    "id_materia": 10,
                    "turma": "02",
                    "ano_periodo": "2026.2",
                    "last_updated_at": "2026-11-28T12:00:00Z",
                },
                {
                    "id_turmas": 102,
                    "id_materia": 10,
                    "turma": "01",
                    "ano_periodo": "2026.1",
                    "last_updated_at": "2026-05-01T00:00:00Z",
                },
                {
                    "id_turmas": 200,
                    "id_materia": 20,
                    "turma": "01",
                    "ano_periodo": "2026.2",
                    "last_updated_at": "2026-11-01T00:00:00Z",
                },
                {
                    "id_turmas": 201,
                    "id_materia": 21,
                    "turma": "01",
                    "ano_periodo": "2026.2",
                    "last_updated_at": "2026-11-01T00:00:00Z",
                },
            ],
            "calendario_academico": [
                {
                    "periodo": "2026.2",
                    "ano": 2026,
                    "data_inicio": "2026-08-10",
                    "data_fim": "2026-12-12",
                    "universidade": "unb",
                },
                {
                    "periodo": "2027.2",
                    "ano": 2027,
                    "data_inicio": "2027-08-02",
                    "data_fim": "2027-12-17",
                    "universidade": "ufrn",
                },
            ],
        }
    )


def test_config_fixa_a_unb(carregar_script):
    # Os scripts 01 a 05 importam esta constante: o valor define o escopo de todos.
    config = carregar_script("database/config", BancoFalso({}))

    assert config.UNIVERSIDADE == "unb"


def test_04_reconciliacao_so_apaga_turmas_obsoletas_da_unb(
    carregar_script, monkeypatch
):
    banco = catalogo_misto()
    ufrn_antes = linhas_ufrn(banco)
    script = carregar_script("database/04_reconciliar_turmas", banco)
    monkeypatch.setattr(
        sys,
        "argv",
        [
            "04_reconciliar_turmas.py",
            "--ano-periodo",
            "2026.2",
            "--run-started-at",
            "2026-11-28T00:00:00Z",
        ],
    )

    script.main()

    restantes = sorted(t["id_turmas"] for t in banco.tabelas["turmas"])
    # 100 (UnB, obsoleta em 2026.2) sai; 101 (tocada na rodada) e 102 (outro período) ficam.
    assert restantes == [101, 102, 200, 201]
    assert linhas_ufrn(banco) == ufrn_antes


def test_04_turma_de_outra_universidade_na_rodada_nao_libera_a_exclusao(
    carregar_script, monkeypatch
):
    banco = catalogo_misto()
    # A coleta da UnB não tocou nada, mas uma carga da UFRN rodou no mesmo intervalo.
    banco.linhas("turmas", id_turmas=101)[0]["last_updated_at"] = "2026-11-01T00:00:00Z"
    banco.linhas("turmas", id_turmas=200)[0]["last_updated_at"] = "2026-11-28T12:00:00Z"
    script = carregar_script("database/04_reconciliar_turmas", banco)
    inicio = "2026-11-28T00:00:00Z"
    monkeypatch.setattr(
        sys,
        "argv",
        ["04.py", "--ano-periodo", "2026.2", "--run-started-at", inicio],
    )

    assert script.contar_turmas_tocadas("2026.2", inicio) == 0
    script.main()

    assert sorted(t["id_turmas"] for t in banco.tabelas["turmas"]) == [
        100,
        101,
        102,
        200,
        201,
    ]


def test_01_normalizacao_de_legado_ignora_outra_universidade_e_ids_gerados(
    carregar_script,
):
    banco = catalogo_misto()
    banco.tabelas["cursos"] += [
        {
            "id_curso": 108150,
            "nome_curso": "LEGADO NOTURNO",
            "tipo_curso": "Bacharelado",
            "turno": "NOTURNO",
            "universidade": "unb",
        },
        # Curso da UnB criado pelo fallback sem id: o IDENTITY já gera >= 1.000.000.000.
        {
            "id_curso": 1_000_000_002,
            "nome_curso": "GERADO",
            "tipo_curso": "Bacharelado",
            "turno": "DIURNO",
            "universidade": "unb",
        },
    ]
    banco.tabelas["matrizes"].append(
        {
            "id_matriz": 3,
            "id_curso": 108150,
            "curriculo_completo": "8150/1 - 2010.1",
            "universidade": "unb",
        }
    )
    ufrn_antes = linhas_ufrn(banco)
    script = carregar_script("database/01_insert_cursos_matrizes_materias", banco)

    script.normalizar_cursos_id_legado()

    ids = sorted(c["id_curso"] for c in banco.tabelas["cursos"])
    assert ids == [
        6360,
        8150,
        CURSO_UFRN_SEM_MATRIZ,
        CURSO_UFRN_COM_MATRIZ,
        1_000_000_002,
    ]
    assert banco.linhas("cursos", id_curso=8150)[0]["universidade"] == "unb"
    assert banco.linhas("matrizes", id_matriz=3)[0]["id_curso"] == 8150
    assert linhas_ufrn(banco) == ufrn_antes


def test_01_curso_homonimo_da_ufrn_nao_e_reaproveitado(carregar_script):
    banco = catalogo_misto()
    banco.tabelas["cursos"].append(
        {
            "id_curso": 1_000_000_003,
            "nome_curso": "CIÊNCIA DA COMPUTAÇÃO",
            "tipo_curso": "Bacharelado",
            "turno": "DIURNO",
            "universidade": "ufrn",
        }
    )
    ufrn_antes = linhas_ufrn(banco)
    script = carregar_script("database/01_insert_cursos_matrizes_materias", banco)
    script.load_cache_cursos()

    id_curso = script.get_or_create_curso(
        1856, "CIÊNCIA DA COMPUTAÇÃO", "Bacharelado", "DIURNO"
    )

    assert id_curso == 1856
    assert banco.linhas("cursos", id_curso=1856)[0]["universidade"] == "unb"
    assert linhas_ufrn(banco) == ufrn_antes


def test_01_materia_da_ufrn_nao_e_lida_nem_atualizada(carregar_script):
    banco = catalogo_misto()
    ufrn_antes = linhas_ufrn(banco)
    script = carregar_script("database/01_insert_cursos_matrizes_materias", banco)
    script.load_cache_cursos()
    script.load_cache_matrizes()
    script.load_cache_materias()

    assert set(script.CACHE_ID_MATERIA) == {"CIC0004"}
    assert {c for c in script.CACHE_CURSOS_BY_ID} == {6360}
    assert set(script.CACHE_MATRIZ_BY_CURRICULO) == {"6360/2 - 2024.1"}

    # Mesmo código numa rodada da UnB: vira matéria nova da UnB, sem tocar a da UFRN.
    script.get_or_create_materia(
        {"codigo": "ECT2101", "nome": "OUTRA", "ementa": "UnB"}, {}
    )
    # Atualização acumulada com id de outra universidade não é aplicada.
    script.UPDATES_MATERIAS[21] = {"ementa": "sobrescrita"}
    script.flush_updates()

    assert [
        m["universidade"] for m in banco.linhas("materias", codigo_materia="ECT2101")
    ] == ["ufrn", "unb"]
    assert linhas_ufrn(banco) == ufrn_antes


@pytest.mark.parametrize(
    "arquivo, carregadores",
    [
        (
            "database/02_insert_pre_requisitos_equivalencias",
            [
                "load_cache_materias",
                "load_cache_curriculo_id_curso",
                "load_cache_id_cursos_validos",
            ],
        ),
        ("database/03_insert_turmas", ["load_cache_materias"]),
    ],
)
def test_02_e_03_so_carregam_catalogo_da_unb(carregar_script, arquivo, carregadores):
    banco = catalogo_misto()
    script = carregar_script(arquivo, banco)
    for nome in carregadores:
        getattr(script, nome)()

    assert set(script.CACHE_ID_MATERIA) == {"CIC0004"}
    if "02_" in arquivo:
        assert set(script.CACHE_CURRICULO_ID_CURSO) == {"6360/2 - 2024.1"}
        assert script.SET_ID_CURSOS_VALIDOS == {6360}


def test_05_calendario_nao_sobrescreve_periodo_de_outra_universidade(
    carregar_script, monkeypatch, tmp_path
):
    banco = catalogo_misto()
    ufrn_antes = linhas_ufrn(banco)
    origem = tmp_path / "calendario.json"
    origem.write_text(
        json.dumps(
            [
                {
                    "periodo": "2026.2",
                    "ano": 2026,
                    "data_inicio": "10/08/2026",
                    "data_fim": "12/12/2026",
                },
                {
                    "periodo": "2027.2",
                    "ano": 2027,
                    "data_inicio": "09/08/2027",
                    "data_fim": "11/12/2027",
                },
            ]
        ),
        encoding="utf-8",
    )
    script = carregar_script("database/05_insert_calendario_academico", banco)
    monkeypatch.setattr(
        sys, "argv", ["05_insert_calendario_academico.py", "--json", str(origem)]
    )

    assert set(script.buscar_existentes()) == {"2026.2"}
    script.main()

    unb = {
        c["periodo"]: c
        for c in banco.linhas("calendario_academico", universidade="unb")
    }
    assert unb["2027.2"]["data_inicio"] == "2027-08-09"
    assert linhas_ufrn(banco) == ufrn_antes
