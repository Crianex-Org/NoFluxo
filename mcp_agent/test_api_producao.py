"""
Rotas da Sabiá (api_producao) com a API da Claude simulada: o roteamento escolhe
a ferramenta por `tool_use`, a geração recebe os dados do banco no `system` e o
uso de tokens chega ao backend com o modelo `claude-*` (antes era a Maritaca,
descontinuada, #430).

Precisa das dependências do mcp_agent (requirements.txt); sem elas é pulado.
Nada sai para a rede: a Claude responde por um transport em memória, e Supabase
e Gemini não são chamados (a ferramenta usada aqui é substituída).

Rodar a partir de mcp_agent/:
    python -m pytest test_api_producao.py
"""

import json
import os

import pytest

pytest.importorskip("fastapi")
pytest.importorskip("supabase")
pytest.importorskip("google.generativeai")
anthropic = pytest.importorskip("anthropic")
httpx2 = pytest.importorskip("httpx2")

os.environ.setdefault("SUPABASE_URL", "http://localhost:54321")
os.environ.setdefault("SUPABASE_SERVICE_ROLE_KEY", "chave-de-teste")
os.environ.setdefault("GOOGLE_API_KEY", "chave-de-teste")
os.environ["ANTHROPIC_API_KEY"] = "chave-de-teste"
os.environ["MCP_AGENT_API_KEY"] = "chave-mcp"

import api_producao as api  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

CABECALHO = {"X-API-Key": "chave-mcp"}


def _mensagem(body, content, stop_reason, entrada, saida):
    return {
        "id": "msg",
        "type": "message",
        "role": "assistant",
        "model": body["model"],
        "stop_reason": stop_reason,
        "stop_sequence": None,
        "content": content,
        "usage": {"input_tokens": entrada, "output_tokens": saida},
    }


def _stream(body, pedacos, entrada, saida):
    eventos = [
        (
            "message_start",
            {
                "type": "message_start",
                "message": _mensagem(body, [], None, entrada, 1),
            },
        ),
        (
            "content_block_start",
            {
                "type": "content_block_start",
                "index": 0,
                "content_block": {"type": "text", "text": ""},
            },
        ),
    ]
    for p in pedacos:
        eventos.append(
            (
                "content_block_delta",
                {
                    "type": "content_block_delta",
                    "index": 0,
                    "delta": {"type": "text_delta", "text": p},
                },
            )
        )
    eventos += [
        ("content_block_stop", {"type": "content_block_stop", "index": 0}),
        (
            "message_delta",
            {
                "type": "message_delta",
                "delta": {"stop_reason": "end_turn", "stop_sequence": None},
                "usage": {"output_tokens": saida},
            },
        ),
        ("message_stop", {"type": "message_stop"}),
    ]
    texto = "".join(f"event: {e}\ndata: {json.dumps(d)}\n\n" for e, d in eventos)
    return httpx2.Response(
        200, text=texto, headers={"content-type": "text/event-stream"}
    )


@pytest.fixture
def claude(monkeypatch):
    """Claude simulada: tool_use no roteamento, texto na geração (com ou sem
    stream). Devolve a lista de requisições recebidas."""
    pedidos = []
    resposta_final = "Cálculo 1 trata de limites e derivadas."

    def responder(req):
        body = json.loads(req.content)
        pedidos.append(body)
        if body.get("tools"):
            tool = {
                "type": "tool_use",
                "id": "t1",
                "name": "explicar_materia",
                "input": {"materia": "Cálculo 1"},
            }
            return httpx2.Response(
                200, json=_mensagem(body, [tool], "tool_use", 300, 20)
            )
        if body.get("stream"):
            return _stream(
                body, ["Cálculo 1 trata ", "de limites e derivadas."], 500, 40
            )
        texto = [{"type": "text", "text": resposta_final}]
        return httpx2.Response(200, json=_mensagem(body, texto, "end_turn", 500, 40))

    cliente = anthropic.Anthropic(
        api_key="chave-de-teste",
        max_retries=0,
        http_client=httpx2.Client(transport=httpx2.MockTransport(responder)),
    )
    monkeypatch.setattr(api, "client_claude", cliente)
    monkeypatch.setattr(
        api,
        "ferramenta_explicar_materia",
        lambda termo: {"encontrada": True, "nome": termo, "ementa": "Limites."},
    )
    return pedidos


def test_recomendar_roteia_e_gera_pela_claude(claude):
    r = TestClient(api.app).post(
        "/recomendar", json={"interesse": "explique cálculo 1"}, headers=CABECALHO
    )
    assert r.status_code == 200, r.text
    corpo = r.json()
    assert corpo["resposta_completa"] == "Cálculo 1 trata de limites e derivadas."
    assert corpo["disciplinas"] == []  # modo explicação é prosa

    roteamento, geracao = claude
    assert roteamento["tool_choice"] == {"type": "auto"}
    assert roteamento["system"] == api.ROUTING_PROMPT
    assert {t["name"] for t in roteamento["tools"]} == {
        "buscar_materias_unb",
        "buscar_optativas_curso",
        "explicar_materia",
    }
    assert all("input_schema" in t for t in roteamento["tools"])
    assert geracao["max_tokens"] == 5000
    assert "DADOS DO BANCO" in geracao["system"]
    assert '"ementa": "Limites."' in geracao["system"]
    assert geracao["messages"] == [{"role": "user", "content": "explique cálculo 1"}]

    assert corpo["usage"] == [
        {
            "model": "claude-haiku-5-5",
            "prompt_tokens": 300,
            "completion_tokens": 20,
            "total_tokens": 320,
        },
        {
            "model": "claude-haiku-5-5",
            "prompt_tokens": 500,
            "completion_tokens": 40,
            "total_tokens": 540,
        },
    ]


def test_recomendar_stream_manda_texto_e_uso_da_geracao(claude):
    r = TestClient(api.app).post(
        "/recomendar-stream",
        json={"interesse": "explique cálculo 1"},
        headers=CABECALHO,
    )
    assert r.status_code == 200
    eventos = [
        json.loads(linha[6:])
        for linha in r.text.splitlines()
        if linha.startswith("data: ")
    ]
    estagios = [e["stage"] for e in eventos]
    assert estagios == ["thinking", "searching", "generating", "usage", "done"]
    assert eventos[-1]["resultado"] == "Cálculo 1 trata de limites e derivadas."
    uso = eventos[-2]["calls"]
    assert [u["completion_tokens"] for u in uso] == [20, 40]
    assert all(u["model"] == "claude-haiku-5-5" for u in uso)
    assert claude[1]["stream"] is True


def test_erro_da_claude_vira_evento_de_erro_com_uso(monkeypatch):
    def recusar(req):
        return httpx2.Response(
            400,
            json={
                "type": "error",
                "error": {
                    "type": "invalid_request_error",
                    "message": "Your credit balance is too low to access the Anthropic API.",
                },
            },
        )

    cliente = anthropic.Anthropic(
        api_key="chave-de-teste",
        max_retries=0,
        http_client=httpx2.Client(transport=httpx2.MockTransport(recusar)),
    )
    monkeypatch.setattr(api, "client_claude", cliente)
    r = TestClient(api.app).post(
        "/recomendar-stream", json={"interesse": "redes"}, headers=CABECALHO
    )
    eventos = [
        json.loads(linha[6:])
        for linha in r.text.splitlines()
        if linha.startswith("data: ")
    ]
    assert [e["stage"] for e in eventos] == ["thinking", "usage", "error"]
    # O backend reconhece a falta de crédito por este texto (maritaca_errors.ts).
    assert "credit balance is too low" in eventos[-1]["message"]


def test_sem_chave_compartilhada_recusa():
    r = TestClient(api.app).post("/recomendar", json={"interesse": "x"})
    assert r.status_code == 401
