"""Testes do scraper do calendário acadêmico (DBA/scraping) e da validação
do loader (DBA/database/05_insert_calendario_academico.py).

Sem rede: usa HTML mínimo no formato do acordeão da página da SAA. O semestre
de verão (.4) aparece como "2026.4 (verão): 11/01 a 17/02/2027" -- início sem
ano e cruzando a virada do ano.
"""

import importlib.util
import sys
import types
from datetime import date
from pathlib import Path

import pytest

from DBA.scraping import scraping_calendario_academico as sc

HTML = """
<div class="eael-accordion-list">
  <div class="eael-accordion-header" aria-controls="c26">
    <span class="eael-accordion-tab-title">Períodos letivos de 2026</span>
  </div>
  <div class="eael-accordion-content" id="c26">
    <p>2026.1: 16/03 a 18/07/2026</p>
    <p>2026.2: 10/08 a 14/12/2026</p>
    <p>2026.4 (verão): 11/01 a 17/02/2027</p>
  </div>
  <div class="eael-accordion-header" aria-controls="c27">
    <span class="eael-accordion-tab-title">Períodos letivos de 2027</span>
  </div>
  <div class="eael-accordion-content" id="c27">
    <p>2027.1: 15/03 a 16/07/2027 ( 100 dias letivos )</p>
    <p>2027.3: 01/06 a 30/06/2027</p>
  </div>
</div>
"""


@pytest.fixture(scope="module")
def resultados():
    return {r["periodo"]: r for r in sc.parse_calendario(HTML)}


def test_resolver_datas_verao_cruza_ano():
    assert sc.resolver_datas("11/01", "17/02/2027") == (
        date(2027, 1, 11),
        date(2027, 2, 17),
    )


def test_parse_inclui_1_2_e_4(resultados):
    assert {"2026.1", "2026.2", "2026.4", "2027.1"} <= set(resultados)


def test_parse_ignora_outros_especiais(resultados):
    assert "2027.3" not in resultados


def test_verao_datas_e_rotulo(resultados):
    r = resultados["2026.4"]
    assert r["ano"] == 2026
    assert r["data_inicio"] == "11/01/2027"
    assert r["data_fim"] == "17/02/2027"


def _carregar_loader():
    """Importa 05_insert_calendario_academico sem Supabase/config reais."""
    fake_sb = types.ModuleType("supabase")
    fake_sb.create_client = lambda *a, **k: None
    fake_cfg = types.ModuleType("config")
    fake_cfg.DBA_ROOT = Path(".")
    fake_cfg.SUPABASE_URL = "x"
    fake_cfg.SUPABASE_KEY = "x"
    fake_cfg.UNIVERSIDADE = "unb"
    antigos = {k: sys.modules.get(k) for k in ("supabase", "config")}
    sys.modules["supabase"] = fake_sb
    sys.modules["config"] = fake_cfg
    try:
        modulo = "database/05_insert_calendario_academico"
        caminho = Path(__file__).resolve().parents[1] / (modulo + ".py")
        spec = importlib.util.spec_from_file_location("ins_cal", caminho)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod
    finally:
        for k, v in antigos.items():
            if v is None:
                sys.modules.pop(k, None)
            else:
                sys.modules[k] = v


@pytest.fixture(scope="module")
def loader():
    return _carregar_loader()


def _item(periodo, ano=2026):
    return {
        "periodo": periodo,
        "ano": ano,
        "data_inicio": "11/01/2027",
        "data_fim": "17/02/2027",
    }


def test_loader_aceita_verao(loader):
    linha = loader.validar(_item("2026.4"))
    assert linha["periodo"] == "2026.4"
    assert linha["data_inicio"] == "2027-01-11"
    assert linha["data_fim"] == "2027-02-17"


@pytest.mark.parametrize("periodo", ["2026.3", "2026.5", "2026.0", "2026-4", "26.4"])
def test_loader_rejeita_outros(loader, periodo):
    with pytest.raises(ValueError):
        loader.validar(_item(periodo))


def test_loader_ano_nao_bate(loader):
    with pytest.raises(ValueError):
        loader.validar(_item("2026.4", ano=2027))


def _item_datas(periodo, ano, ini, fim):
    return {"periodo": periodo, "ano": ano, "data_inicio": ini, "data_fim": fim}


def test_verao_formato_real_passa(loader):
    linha = loader.validar(_item_datas("2026.4", 2026, "11/01/2027", "17/02/2027"))
    assert linha["data_inicio"] == "2027-01-11"


def test_verao_inicio_no_proprio_ano_passa(loader):
    loader.validar(_item_datas("2026.4", 2026, "15/12/2026", "17/02/2027"))


@pytest.mark.parametrize(
    "ini,fim",
    [
        ("11/01/2029", "17/02/2029"),  # inicio longe do ano
        ("11/01/2025", "17/02/2027"),  # inicio antes do ano
        ("15/12/2026", "17/02/2029"),  # fim longe do ano
        ("17/02/2027", "11/01/2027"),  # fim <= inicio
    ],
)
def test_verao_datas_incoerentes_rejeitadas(loader, ini, fim):
    with pytest.raises(ValueError):
        loader.validar(_item_datas("2026.4", 2026, ini, fim))


class _Tabela:
    def __init__(self, cliente):
        self.c = cliente

    def upsert(self, linhas, on_conflict=None):
        self.c.chamadas.append([r["periodo"] for r in linhas])
        self.c.conflitos.append(on_conflict)
        self.c.universidades |= {r.get("universidade") for r in linhas}
        self._linhas = linhas
        return self

    def execute(self):
        if any(r["periodo"].endswith(".4") for r in self._linhas):
            if self.c.rejeita_verao:
                raise RuntimeError("violates check constraint")
        if self.c.rejeita_regulares and any(
            not r["periodo"].endswith(".4") for r in self._linhas
        ):
            raise RuntimeError("regulares falharam")
        return types.SimpleNamespace(data=[])


class _Cliente:
    def __init__(self, rejeita_verao=False, rejeita_regulares=False):
        self.chamadas = []
        self.conflitos = []
        self.universidades = set()
        self.rejeita_verao = rejeita_verao
        self.rejeita_regulares = rejeita_regulares

    def table(self, nome):
        return _Tabela(self)


def _linhas():
    return [{"periodo": p} for p in ("2027.1", "2026.4", "2027.2")]


def test_gravar_verao_rejeitado_vira_aviso(loader, monkeypatch, capsys):
    cli = _Cliente(rejeita_verao=True)
    monkeypatch.setattr(loader, "supabase", cli)
    monkeypatch.setattr(loader, "db", lambda op, *a, **k: op(*a, **k))
    ok = loader.gravar_periodos(_linhas())
    assert ok is True
    assert cli.chamadas == [["2027.1", "2027.2"], ["2026.4"]]
    saida = capsys.readouterr()
    assert "20261220120000_calendario_academico_aceita_verao.sql" in (
        saida.out + saida.err
    )


def test_gravar_regulares_falha_e_fatal(loader, monkeypatch):
    cli = _Cliente(rejeita_regulares=True)
    monkeypatch.setattr(loader, "supabase", cli)
    monkeypatch.setattr(loader, "db", lambda op, *a, **k: op(*a, **k))
    with pytest.raises(RuntimeError):
        loader.gravar_periodos(_linhas())


def test_gravar_tudo_ok(loader, monkeypatch):
    cli = _Cliente()
    monkeypatch.setattr(loader, "supabase", cli)
    monkeypatch.setattr(loader, "db", lambda op, *a, **k: op(*a, **k))
    assert loader.gravar_periodos(_linhas()) is True
    assert len(cli.chamadas) == 2
    assert cli.conflitos == ["universidade,periodo"] * 2
    assert cli.universidades == {"unb"}
