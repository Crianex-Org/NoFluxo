"""Testes do scraper de pré-requisitos/equivalências (DBA/scraping).

Importam o módulo de produção e usam HTML no formato da página pública de
detalhes do componente no SIGAA, sem rede. Issue #108: a equivalência
específica CIC0097 -> FGA0137 (Banco de Dados 1) não chegava ao JSON.
"""

import os
import sys
from pathlib import Path

import pytest
from bs4 import BeautifulSoup

from DBA.scraping import scraping_equivalencias as se

sys.path.insert(
    0,
    os.path.join(
        os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "database"
    ),
)
from expressao_parser import parse_expression  # noqa: E402

FIXTURES = Path(__file__).resolve().parent / "fixtures"


@pytest.fixture(scope="module")
def cic0097():
    html = (FIXTURES / "sigaa_componente_CIC0097.html").read_text(encoding="utf-8")
    return se.parse_detalhes_componente(html)


def _pagina_especificas(*linhas):
    """Página com a tabela de específicas aninhada como no SIGAA."""
    return f"""
    <table class="visualizacao"><tr><th>Nome:</th><td>COMPONENTE X</td></tr>
      <tr><td colspan="2"><table class="subFormulario">
        <caption>Equival&#234;ncia(s) Espec&#237;fica(s)</caption>
        <thead><tr><th class="colMatriz">Equival&#234;ncias Espec&#237;ficas</th>
          <th class="colMatriz">Matriz Curricular</th><th class="colCurriculo">Curr</th>
          <th class="colData">Inicio</th><th class="colData">Fim</th></tr></thead>
        <tbody>{''.join(linhas)}</tbody>
      </table></td></tr>
    </table>
    """


def _linha(expr_html, matriz, curriculo, inicio, fim=None):
    fim_td = "" if fim is None else f'<td class="colData">{fim}</td>'
    return (
        f'<tr><td class="colMatriz">{expr_html}</td>'
        f'<td class="colMatriz">{matriz}</td>'
        f'<td class="colCurriculo">{curriculo}</td>'
        f'<td class="colData">{inicio}</td>{fim_td}</tr>'
    )


def _ac(codigo):
    return f"<ACRONYM title='{codigo} - NOME'>{codigo}</ACRONYM>"


# ---------------------------------------------------------------------------
# Caso da issue #108: CIC0097 tem equivalência específica com FGA0137
# ---------------------------------------------------------------------------
class TestCIC0097:
    def test_captura_especifica_fga0137_por_curriculo(self, cic0097):
        especificas = cic0097["equivalencias_especificas"]
        assert [e["expressao"] for e in especificas] == ["( FGA0137 )"] * 2
        assert [e["curriculo"] for e in especificas] == [
            "1856/3 - 2025.1",
            "1741/3 - 2026.1",
        ]
        assert especificas[0] == {
            "expressao": "( FGA0137 )",
            "matriz_curricular": "CIENCIA DA COMPUTACAO - Bacharelado - Presencial - D",
            "curriculo": "1856/3 - 2025.1",
            "data_vigencia": "2017.1",
            "fim_vigencia": "",
        }

    def test_linhas_aninhadas_nao_duplicam(self, cic0097):
        # A tabela de específicas fica dentro da "visualizacao": iterar as
        # linhas de cada tabela visitava a mesma linha mais de uma vez.
        chaves = [
            (e["expressao"], e["curriculo"])
            for e in cic0097["equivalencias_especificas"]
        ]
        assert len(chaves) == len(set(chaves))

    def test_generica_separada_da_especifica(self, cic0097):
        assert cic0097["equivalencias"] == "( CIC0018 OU CIC0096 )"
        assert "FGA0137" not in cic0097["equivalencias"]
        especificas = " ".join(
            e["expressao"] for e in cic0097["equivalencias_especificas"]
        )
        assert "CIC0018" not in especificas and "CIC0096" not in especificas

    def test_demais_campos(self, cic0097):
        assert cic0097["nome"] == "BANCOS DE DADOS"
        assert cic0097["unidade_responsavel"].strip() == "DEPTO CIÊNCIAS DA COMPUTAÇÃO"
        assert cic0097["co_requisitos"] == "-"
        assert cic0097["pre_requisitos"] == (
            "( ( CIC0090 ) ) OU ( ( CIC0007 ) E "
            "( EST0092 OU EST0091 OU EST0090 OU EST0003 ) )"
        )
        assert cic0097["ementa"].startswith("NIVEIS DE ABSTRACAO")
        # Linhas que embrulham subtabelas não viram pares rótulo/valor
        assert "Outros componentes que têm esse componente como equivalente" not in (
            cic0097["ementa"]
        )

    def test_expressao_especifica_e_parseavel(self, cic0097):
        expr = cic0097["equivalencias_especificas"][0]["expressao"]
        assert parse_expression(expr) == "FGA0137"


# ---------------------------------------------------------------------------
# Casos vizinhos: E/OU, vigência e colunas ausentes
# ---------------------------------------------------------------------------
class TestEquivalenciasEspecificas:
    def _parse(self, *linhas):
        soup = BeautifulSoup(_pagina_especificas(*linhas), "lxml")
        return se.extrair_equivalencias_especificas(soup)

    def test_expressao_com_e_ou(self):
        expr_html = f"( {_ac('FGA0137')} E {_ac('FGA0138')} ) OU {_ac('CIC0099')}"
        [esp] = self._parse(
            _linha(expr_html, "ENGENHARIA", "6360/1 - 2017.1", "2017.1", "")
        )
        assert esp["expressao"] == "( FGA0137 E FGA0138 ) OU CIC0099"
        assert parse_expression(esp["expressao"]) == {
            "operador": "OU",
            "condicoes": [
                {"operador": "E", "condicoes": ["FGA0137", "FGA0138"]},
                "CIC0099",
            ],
        }

    def test_ignora_especifica_com_fim_de_vigencia(self):
        linhas = (
            _linha(_ac("FGA0137"), "M1", "1856/3 - 2025.1", "2017.1", "2024.2"),
            _linha(_ac("FGA0138"), "M1", "1856/3 - 2025.1", "2025.1", ""),
        )
        assert [e["expressao"] for e in self._parse(*linhas)] == ["FGA0138"]

    def test_sem_coluna_de_fim_conta_como_vigente(self):
        [esp] = self._parse(_linha(_ac("FGA0137"), "M1", "1856/3 - 2025.1", "2017.1"))
        assert esp["fim_vigencia"] == ""
        assert esp["data_vigencia"] == "2017.1"

    def test_cabecalho_e_tabela_de_curriculos_nao_viram_equivalencia(self):
        # Header usa th.colMatriz; a tabela "Currículos" usa td.colMatriz sem acronym.
        curriculos = '<tr><td class="colMatriz">CIENCIA DA COMPUTACAO/CIC</td></tr>'
        assert self._parse(curriculos) == []

    def test_componente_sem_especificas(self):
        html = '<table class="visualizacao"><tr><th>Nome:</th><td>X</td></tr></table>'
        dados = se.parse_detalhes_componente(html)
        assert dados["equivalencias_especificas"] == []
        assert dados["equivalencias"] == "Não informado"


# ---------------------------------------------------------------------------
# Fluxo de busca: sessão precisa passar pela home pública antes do POST
# ---------------------------------------------------------------------------
_BUSCA_HTML = """
<form id="form" action="/sigaa/public/componentes/busca_componentes.jsf">
  <input type="hidden" name="form" value="form">
  <input type="hidden" name="javax.faces.ViewState" value="j_id1">
  <input type="submit" name="form:btnBuscarComponentes" value="Buscar Componentes">
</form>
"""


class _Resp:
    def __init__(self, text, url, status_code=200):
        self.text, self.url, self.status_code, self.headers = text, url, status_code, {}


class _FakeSession:
    def __init__(self, resultado_busca):
        self.resultado_busca = resultado_busca
        self.gets = []
        self.headers = {}

    def get(self, url, **_kw):
        self.gets.append(url)
        return _Resp(_BUSCA_HTML, url)

    def post(self, url, **_kw):
        return _Resp(self.resultado_busca, url)

    def close(self):
        pass


@pytest.fixture
def sessao(monkeypatch):
    criadas = []

    def instalar(resultado_busca):
        def fabrica():
            s = _FakeSession(resultado_busca)
            criadas.append(s)
            return s

        monkeypatch.setattr(se.requests, "Session", fabrica)
        monkeypatch.setattr(se.time, "sleep", lambda *_: None)
        monkeypatch.setattr(se, "DEBUG", False)
        monkeypatch.setattr(se, "MAX_RETRIES", 2)
        return criadas

    return instalar


class TestProcessarDepartamento:
    def test_visita_home_antes_da_busca(self, sessao):
        criadas = sessao("<p>Não foram encontrados resultados para a busca.</p>")
        assert se.processar_departamento(508) == {"departamento_id": 508, "turmas": []}
        assert criadas[0].gets[0] == se.SIGAA_HOME_URL
        assert criadas[0].gets[1].endswith("busca_componentes.jsf")

    def test_busca_vazia_nao_tenta_de_novo(self, sessao):
        criadas = sessao("<p>N&#227;o foram encontrados resultados para a busca.</p>")
        se.processar_departamento(840)
        assert len(criadas) == 1

    def test_pagina_sem_listagem_entra_no_retry(self, sessao):
        # Ex.: POST redirecionado para o portal público (/sigaa/public/)
        criadas = sessao("<html><title>SIGAA</title><p>Portal Público</p></html>")
        assert se.processar_departamento(508) == {"departamento_id": 508, "turmas": []}
        assert len(criadas) == se.MAX_RETRIES


# ---------------------------------------------------------------------------
# Utilitários
# ---------------------------------------------------------------------------
class TestScraperUtils:
    def test_remover_acentos(self):
        assert se._remover_acentos("ação") == "acao"
        assert se._remover_acentos("São João") == "Sao Joao"
        assert se._remover_acentos(None) is None
        assert se._remover_acentos(123) == 123

    def test_limpar_texto(self):
        assert se.limpar_texto("   Olá    mundo!  ") == "Olá mundo!"
        assert se.limpar_texto("\nTexto\ncom\nquebra") == "Texto com quebra"
        assert se.limpar_texto(None) is None

    def test_extrair_equivalencias(self):
        html = """
        <td></td>
        <td>
            <acronym title="MAT123 - Matemática Básica">MAT123</acronym>
            <acronym title="FIS456 - Física Geral">FIS456</acronym>
        </td>
        """
        cells = BeautifulSoup(html, "html.parser").find_all("td")
        resultado = se.extrair_equivalencias(cells)
        assert "MAT123 (Matemática Básica)" in resultado
        assert "FIS456 (Física Geral)" in resultado
