"""Regras de vinculo curso -> campus/unidade/departamento."""

import sys
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scraping"))

import scraping_campus_unidade as sc  # noqa: E402


def _unidade(ident, nome, pai="", sigla="X"):
    return {
        "id_unidade": ident,
        "nome": nome,
        "sigla": sigla,
        "ID_UNIDADE_RESPONSAVEL": pai,
        "UNIDADE_RESPONSAVEL": "",
    }


UNIDADES = {
    u["id_unidade"]: u
    for u in [
        _unidade("410", "FACULDADE DE CIÊNCIAS DA SAÚDE"),
        _unidade("422", "DEPTO ENFERMAGEM", "410"),
        _unidade("678", "DEPARTAMENTO DE FARMACIA", "410"),
        _unidade("672", "CAMPUS UNB CEILÂNDIA"),
    ]
}


def test_responsavel_departamento_usa_o_pai_como_unidade():
    unidade, depto = sc.hierarquia("422", "ENFERMAGEM", UNIDADES)
    assert (unidade["id_unidade"], depto["id_unidade"]) == ("410", "422")


def test_responsavel_faculdade_so_preenche_departamento_homonimo():
    assert sc.hierarquia("410", "FARMÁCIA", UNIDADES)[1]["id_unidade"] == "678"
    assert sc.hierarquia("410", "MEDICINA", UNIDADES)[1] is None
    assert sc.hierarquia("672", "ENFERMAGEM", UNIDADES)[1] is None


def _linha(id_sigaa, campus, id_unidade):
    return {
        "id_curso_sigaa": id_sigaa,
        "nome": "ENFERMAGEM",
        "grau": "Enfermeiro",
        "turno": "Matutino e Vespertino",
        "modalidade": "Presencial",
        "situacao": "ATIVO",
        "campus": campus,
        "campus_fonte": campus,
        "unidade": "U",
        "departamento": None,
        "id_unidade": id_unidade,
    }


CURSO = {
    "id_curso": 7412,
    "nome_curso": "ENFERMAGEM",
    "tipo_curso": "Enfermeiro",
    "turno": "DIURNO",
}


def test_homonimos_sem_opcao_viram_pendencia():
    linhas = [_linha(414295, "Darcy", 410), _linha(414902, "Ceilândia", 672)]
    resultado = sc.casar([CURSO], linhas, {}, usar_sigaa=False)[0]
    assert resultado["status"] == "pendencia"
    assert resultado["campus"] == ""


def test_opcao_sigaa_desambigua_homonimos():
    linhas = [_linha(414295, "Darcy", 410), _linha(414902, "Ceilândia", 672)]
    cache = {"414295": {"opcoes": [7412]}, "414902": {"opcoes": [7072]}}
    resultado = sc.casar([CURSO], linhas, cache)[0]
    assert (resultado["metodo"], resultado["campus"]) == ("opcao_sigaa", "Darcy")
    sql = sc.gerar_sql([resultado], [], [])
    assert sql.index("begin;") < sql.index("alter table")
    assert "where id_curso = 7412;" in sql


def test_curso_aponta_para_a_unidade_mais_especifica():
    curso = {
        "id_curso": "414295",
        "nome": "ENFERMAGEM",
        "campus": "DARCY RIBEIRO",
        "id_unidade_responsavel": "422",
    }
    linha = sc.enriquecer([curso], list(UNIDADES.values()))[0]
    assert linha["id_unidade"] == 422
    assert linha["unidade"] == "FACULDADE DE CIÊNCIAS DA SAÚDE"
    assert linha["departamento"] == "DEPTO ENFERMAGEM"


def test_tabela_de_unidades_com_pai_so_quando_ele_existe():
    linhas = sc.linhas_unidades(
        [_unidade("410", "FACULDADE", "77"), _unidade("422", "DEPTO X", "410")]
    )
    assert [(u["id_unidade"], u["id_unidade_pai"]) for u in linhas] == [
        (410, None),
        (422, 410),
    ]
    sql = sc.gerar_sql([], [], linhas)
    assert "create table if not exists public.unidades" in sql
    assert "enable row level security" in sql
    assert sql.index("insert into public.unidades") < sql.index(
        "alter table public.cursos"
    )


def test_registro_ja_casado_por_codigo_nao_e_reaproveitado_por_nome():
    presencial = _linha(414295, "Darcy", 410)
    a_distancia = {**CURSO, "id_curso": 2684}
    cache = {"414295": {"opcoes": [7412]}}
    primeiro, segundo = sc.casar([CURSO, a_distancia], [presencial], cache)
    assert primeiro["metodo"] == "opcao_sigaa"
    assert (segundo["status"], segundo["campus"]) == ("pendencia", "")


def test_le_do_supabase_so_os_cursos_da_unb(monkeypatch):
    """O casamento e por nome, que se repete na UFRN (EPIC #394)."""
    urls = []

    def http_get_falso(url, headers=None, timeout=30):
        urls.append(url)
        return b'[{"id_curso": 7412}]'

    monkeypatch.setenv("SUPABASE_URL", "http://supabase.test/")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "chave-de-teste")
    monkeypatch.setattr(sc, "http_get", http_get_falso)

    args = SimpleNamespace(cursos_json=None, cursos_csv=None)
    assert sc.ler_cursos_supabase(args) == [{"id_curso": 7412}]

    partes = urlsplit(urls[0])
    assert partes.path == "/rest/v1/cursos"
    assert parse_qs(partes.query)["universidade"] == ["eq.unb"]
