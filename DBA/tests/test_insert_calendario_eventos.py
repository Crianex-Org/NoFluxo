"""
Testes do loader DBA/database/06_insert_calendario_eventos.py, sem Supabase real.

Regra crítica: linha com fonte='manual' (editada pelo usuário) nunca é
sobrescrita pelo scraper.
"""

import importlib.util
import json
import sys
import types
from pathlib import Path

import pytest

DBA_DIR = Path(__file__).resolve().parents[1]
MIGRATION = "supabase/migrations/20261220130000_calendario_academico_eventos.sql"


def _carregar_loader():
    fake_sb = types.ModuleType("supabase")
    fake_sb.create_client = lambda *a, **k: None
    fake_cfg = types.ModuleType("config")
    fake_cfg.DBA_ROOT = DBA_DIR
    fake_cfg.SUPABASE_URL = "x"
    fake_cfg.SUPABASE_KEY = "x"
    antigos = {k: sys.modules.get(k) for k in ("supabase", "config")}
    sys.modules["supabase"] = fake_sb
    sys.modules["config"] = fake_cfg
    try:
        modulo = "database/06_insert_calendario_eventos"
        caminho = DBA_DIR / (modulo + ".py")
        spec = importlib.util.spec_from_file_location("ins_cal_ev", caminho)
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


class _Query:
    def __init__(self, cli, op, payload=None, **kw):
        self.cli, self.op, self.payload, self.kw = cli, op, payload, kw

    def in_(self, coluna, valores):
        self.kw["in"] = (coluna, list(valores))
        return self

    def execute(self):
        self.cli.chamadas.append((self.op, self.payload, self.kw))
        erro = self.cli.erros.get(self.op)
        if erro is not None:
            raise erro
        if self.op == "select":
            return types.SimpleNamespace(data=list(self.cli.existentes))
        return types.SimpleNamespace(data=self.payload)


class _Tabela:
    def __init__(self, cli, nome):
        self.cli = cli
        cli.tabelas.append(nome)

    def select(self, colunas):
        return _Query(self.cli, "select", colunas=colunas)

    def upsert(self, linhas, on_conflict=None):
        return _Query(self.cli, "upsert", linhas, on_conflict=on_conflict)


class _Cliente:
    def __init__(self, existentes=(), erros=None):
        self.existentes = list(existentes)
        self.erros = erros or {}
        self.chamadas = []
        self.tabelas = []

    def table(self, nome):
        return _Tabela(self, nome)

    def upserts(self):
        return [c for c in self.chamadas if c[0] == "upsert"]


def _ev(tipo="matricula", executor="Estudante", ordem=0, periodo="2027.1", **kw):
    base = {
        "periodo": periodo,
        "tipo": tipo,
        "executor": executor,
        "ordem": ordem,
        "data_inicio": "2027-02-24T07:00:00-03:00",
        "data_fim": "2027-03-01T23:59:00-03:00",
        "descricao": "Período para solicitação de matrícula",
        "texto_bruto": "24/02 a 01/03/2027 | Estudante | ...",
        "fonte": "scraper",
        "pdf_url": "https://saa.unb.br/wp-content/uploads/2026/12/m.pdf",
        "pdf_versao": "2026-12-15",
    }
    base.update(kw)
    return base


@pytest.fixture
def sem_retry(loader, monkeypatch):
    monkeypatch.setattr(loader, "db", lambda op, *a, **k: op(*a, **k))


def _usar(loader, monkeypatch, cli):
    monkeypatch.setattr(loader, "supabase", cli)
    return cli


def test_pula_linha_manual(loader, monkeypatch, sem_retry, capsys):
    cli = _usar(
        loader,
        monkeypatch,
        _Cliente(
            existentes=[
                {
                    "periodo": "2027.1",
                    "tipo": "matricula",
                    "executor": "Estudante",
                    "ordem": 0,
                    "fonte": "manual",
                },
                {
                    "periodo": "2027.1",
                    "tipo": "rematricula",
                    "executor": "Estudante",
                    "ordem": 0,
                    "fonte": "scraper",
                },
            ]
        ),
    )
    eventos = [
        _ev(),
        _ev(tipo="rematricula"),
        _ev(tipo="resultado_matricula", executor="STI"),
    ]
    rc = loader.processar(eventos)
    assert rc == 0
    (upsert,) = cli.upserts()
    enviados = {(r["tipo"], r["executor"]) for r in upsert[1]}
    assert enviados == {("rematricula", "Estudante"), ("resultado_matricula", "STI")}
    assert upsert[2]["on_conflict"] == "periodo,tipo,executor,ordem"
    assert all(r["fonte"] == "scraper" for r in upsert[1])
    assert set(cli.tabelas) == {"calendario_academico_eventos"}
    out = capsys.readouterr().out
    assert "1 linha(s) manual(is) preservada(s)" in out


def test_fonte_manual_no_evento_e_forcada_para_scraper(loader, monkeypatch, sem_retry):
    cli = _usar(loader, monkeypatch, _Cliente())
    assert loader.processar([_ev(fonte="manual")]) == 0
    assert cli.upserts()[0][1][0]["fonte"] == "scraper"


def test_select_filtra_periodos(loader, monkeypatch, sem_retry):
    cli = _usar(loader, monkeypatch, _Cliente())
    loader.processar([_ev(), _ev(periodo="2026.4")])
    sel = [c for c in cli.chamadas if c[0] == "select"][0]
    assert sel[2]["in"] == ("periodo", ["2026.4", "2027.1"])


def test_tabela_ausente_erro_claro_sem_retry(loader, monkeypatch, capsys):
    erro = Exception(
        "{'code': 'PGRST205', 'message': \"Could not find the table "
        "'public.calendario_academico_eventos' in the schema cache\"}"
    )
    cli = _usar(loader, monkeypatch, _Cliente(erros={"select": erro}))
    monkeypatch.setattr(loader, "reconectar", lambda: None)
    rc = loader.processar([_ev()])
    assert rc == loader.EXIT_TABELA_AUSENTE
    assert len(cli.chamadas) == 1  # não ficou retentando
    saida = capsys.readouterr()
    assert MIGRATION in saida.out + saida.err


def test_falha_de_gravacao_e_fatal(loader, monkeypatch, sem_retry, capsys):
    _usar(loader, monkeypatch, _Cliente(erros={"upsert": RuntimeError("boom")}))
    assert loader.processar([_ev()]) == 1
    assert "::error::" in capsys.readouterr().out


def test_dry_run_nao_grava(loader, monkeypatch, sem_retry):
    cli = _usar(loader, monkeypatch, _Cliente())
    assert loader.processar([_ev()], dry_run=True) == 0
    assert cli.upserts() == []


def test_sem_eventos_validos_falha(loader, monkeypatch, sem_retry, capsys):
    cli = _usar(loader, monkeypatch, _Cliente())
    assert loader.processar([]) == 1
    assert cli.chamadas == []


@pytest.mark.parametrize(
    "campo,valor",
    [
        ("periodo", "2027.3"),
        ("tipo", ""),
        ("data_inicio", "2027-13-01T00:00:00-03:00"),
        ("data_fim", "2027-02-01T00:00:00-03:00"),  # fim antes do início
        ("pdf_url", "https://evil.com/x.pdf"),
        ("ordem", -1),
    ],
)
def test_validar_linha_rejeita(loader, campo, valor):
    with pytest.raises(ValueError):
        loader.validar_linha(_ev(**{campo: valor}))


def test_validar_linha_aceita_datas_nulas(loader):
    linha = loader.validar_linha(
        _ev(tipo="trancamento_parcial", data_inicio=None, executor=None)
    )
    assert linha["data_inicio"] is None
    assert linha["executor"] == ""
    assert "atualizado_em" in linha


def test_linha_invalida_vira_aviso_e_segue(loader, monkeypatch, sem_retry, capsys):
    cli = _usar(loader, monkeypatch, _Cliente())
    assert loader.processar([_ev(periodo="xx"), _ev(tipo="rematricula")]) == 0
    assert len(cli.upserts()[0][1]) == 1
    assert "::warning::" in capsys.readouterr().out


def test_main_com_json_e_avisos(loader, monkeypatch, sem_retry, tmp_path, capsys):
    cli = _usar(loader, monkeypatch, _Cliente())
    arq = tmp_path / "ev.json"
    arq.write_text(
        json.dumps({"eventos": [_ev()], "avisos": ["PDF 2026.2 falhou"]}),
        encoding="utf-8",
    )
    assert loader.main(["--json", str(arq)]) == 0
    assert len(cli.upserts()) == 1
    assert "::warning::PDF 2026.2 falhou" in capsys.readouterr().out


def test_main_coleta_quebrada_nao_explode(loader, monkeypatch, sem_retry, capsys):
    def boom(**_):
        raise ConnectionError("SAA fora do ar")

    monkeypatch.setattr(loader.sce, "coletar_eventos", boom)
    _usar(loader, monkeypatch, _Cliente())
    assert loader.main([]) == 1
    assert "SAA fora do ar" in capsys.readouterr().out


# ---------------------------------------------------------------------------
# Revisão: grupo com linha manual e chaves diferentes não é gravado; órfãs só
# viram aviso
# ---------------------------------------------------------------------------


def _existente(tipo, ordem, fonte="scraper", executor="", periodo="2027.1"):
    return {
        "periodo": periodo,
        "tipo": tipo,
        "executor": executor,
        "ordem": ordem,
        "fonte": fonte,
    }


def _feriado(ordem, dia):
    return _ev(
        tipo="feriado",
        executor="",
        ordem=ordem,
        data_inicio=f"2027-{dia}T00:00:00-03:00",
        data_fim=f"2027-{dia}T23:59:59-03:00",
        descricao=f"feriado {dia}",
    )


def test_retificacao_com_feriado_novo_nao_duplica_nem_sobrescreve_manual(
    loader, monkeypatch, sem_retry, capsys
):
    # carga anterior: feriados 02/04, 21/04 (editado à mão), 01/05
    cli = _usar(
        loader,
        monkeypatch,
        _Cliente(
            existentes=[
                _existente("feriado", 402),
                _existente("feriado", 421, fonte="manual"),
                _existente("feriado", 501),
            ]
        ),
    )
    # PDF retificado inclui 30/03
    eventos = [
        _feriado(330, "03-30"),
        _feriado(402, "04-02"),
        _feriado(421, "04-21"),
        _feriado(501, "05-01"),
        _ev(),  # outro grupo segue normal
    ]
    assert loader.processar(eventos) == 0
    (upsert,) = cli.upserts()
    assert [r["tipo"] for r in upsert[1]] == ["matricula"]
    out = capsys.readouterr().out
    assert "::warning::" in out and "feriado" in out and "manual" in out
    assert {c[0] for c in cli.chamadas} == {"select", "upsert"}


def test_grupo_manual_com_ordem_antiga_cronologica_tambem_e_protegido(
    loader, monkeypatch, sem_retry, capsys
):
    # dados gravados com a ordem cronológica antiga (0, 1, 2) e 1 manual
    cli = _usar(
        loader,
        monkeypatch,
        _Cliente(
            existentes=[
                _existente("feriado", 0),
                _existente("feriado", 1, fonte="manual"),
                _existente("feriado", 2),
            ]
        ),
    )
    eventos = [_feriado(402, "04-02"), _feriado(421, "04-21"), _feriado(501, "05-01")]
    assert loader.processar(eventos) == 0
    assert cli.upserts() == []
    assert "::warning::" in capsys.readouterr().out


def test_mesmas_chaves_com_manual_pula_so_a_manual(loader, monkeypatch, sem_retry):
    cli = _usar(
        loader,
        monkeypatch,
        _Cliente(
            existentes=[
                _existente("feriado", 402),
                _existente("feriado", 421, fonte="manual"),
            ]
        ),
    )
    assert loader.processar([_feriado(402, "04-02"), _feriado(421, "04-21")]) == 0
    (upsert,) = cli.upserts()
    assert [r["ordem"] for r in upsert[1]] == [402]


def test_grupo_sem_manual_com_chaves_novas_grava(loader, monkeypatch, sem_retry):
    cli = _usar(loader, monkeypatch, _Cliente(existentes=[_existente("feriado", 402)]))
    assert loader.processar([_feriado(330, "03-30"), _feriado(402, "04-02")]) == 0
    (upsert,) = cli.upserts()
    assert sorted(r["ordem"] for r in upsert[1]) == [330, 402]


def test_orfas_do_scraper_so_viram_aviso(loader, monkeypatch, sem_retry, capsys):
    cli = _usar(
        loader,
        monkeypatch,
        _Cliente(
            existentes=[
                _existente("feriado", 402),
                _existente("feriado", 421),
                _existente("feriado", 501),
            ]
        ),
    )
    assert loader.processar([_feriado(402, "04-02"), _feriado(501, "05-01")]) == 0
    (upsert,) = cli.upserts()
    assert sorted(r["ordem"] for r in upsert[1]) == [402, 501]
    assert {c[0] for c in cli.chamadas} == {"select", "upsert"}  # sem DELETE
    out = capsys.readouterr().out
    assert any(
        "::warning::" in linha and "421" in linha and "feriado" in linha
        for linha in out.splitlines()
    )
