"""
Funções puras (sem rede, sem Supabase/Gemini/Claude) usadas pelo api_producao.

Ficam fora do api_producao.py porque importar aquele módulo já configura os
clientes globais (Supabase, Gemini, Claude); aqui dá para testar o parse da
resposta do Sabiá e a normalização dos termos de busca isoladamente.
"""

import json
import os
import re
import uuid
from math import ceil

# Cliente da Claude (SDK Anthropic). Até 11/2026 era a Maritaca, descontinuada
# (#430); os tetos abaixo vieram de lá e continuam valendo. O padrão do SDK é
# 600s de timeout e 2 retries: com o provedor pendurado, uma única request do
# aluno ficava presa por muito tempo segurando worker do uvicorn.
#
# O read timeout do httpx conta o tempo SEM receber byte, não a resposta
# inteira. Isso só funciona como "timeout de inatividade" no STREAM, em que os
# tokens chegam aos poucos. SEM stream o 1º byte só chega quando a geração
# termina, então o read timeout vira o teto da geração INTEIRA. Por isso cada
# tipo de chamada tem o seu teto (connect sempre curto):
#   - padrão do cliente (geração em stream): 90s sem chunk;
#   - roteamento (sem stream, resposta curta de tool call): 60s;
#   - geração final sem stream do /recomendar (max_tokens=5000): 240s.
# Nenhuma delas faz retry: o SDK também re-tenta em timeout, o que re-gera (e
# cobra) a resposta inteira e dobra o pior caso, estourando o teto do backend
# (SABIA_TIMEOUT_MS / SABIA_STREAM_IDLE_TIMEOUT_MS em sabia.service.ts).
LLM_CONNECT_TIMEOUT_S = 10.0
LLM_TIMEOUT_S = 90.0
LLM_ROTEAMENTO_TIMEOUT_S = 60.0
LLM_GERACAO_SEM_STREAM_TIMEOUT_S = 240.0
LLM_MAX_RETRIES = 0

# Modelos: os mesmos nomes de variável do backend (backend/src/config/claude.ts).
# O nome gravado em ai_usage_log.model casa com ai_pricing no custo do dashboard.
MODELO_PADRAO = "claude-haiku-5-5"


def modelo_roteamento(env=None):
    """Escolha da ferramenta: classificação curta (CLAUDE_MODEL_CLASSIFICACAO)."""
    env = os.environ if env is None else env
    return env.get("CLAUDE_MODEL_CLASSIFICACAO") or MODELO_PADRAO


def modelo_geracao(env=None):
    """Geração da lista/explicação (CLAUDE_MODEL_AGENTE)."""
    env = os.environ if env is None else env
    return env.get("CLAUDE_MODEL_AGENTE") or MODELO_PADRAO


def _timeout_httpx(read_s):
    # Import tardio: mantém este módulo importável sem as dependências (testes).
    # O SDK da Anthropic usa o httpx2 e recusa um httpx.Timeout: a classe vem
    # do próprio SDK.
    from anthropic import Timeout

    return Timeout(read_s, connect=LLM_CONNECT_TIMEOUT_S)


def claude_client_kwargs(api_key):
    """Argumentos do `Anthropic(...)`, com timeout e retries limitados."""
    return {
        "api_key": api_key,
        "timeout": _timeout_httpx(LLM_TIMEOUT_S),
        "max_retries": LLM_MAX_RETRIES,
    }


def opcoes_roteamento():
    """`with_options(...)` da 1ª chamada (roteamento, sem stream)."""
    return {
        "timeout": _timeout_httpx(LLM_ROTEAMENTO_TIMEOUT_S),
        "max_retries": LLM_MAX_RETRIES,
    }


def opcoes_geracao_sem_stream():
    """`with_options(...)` da geração final SEM stream (/recomendar): o read
    timeout aqui é o teto da geração inteira."""
    return {
        "timeout": _timeout_httpx(LLM_GERACAO_SEM_STREAM_TIMEOUT_S),
        "max_retries": LLM_MAX_RETRIES,
    }


def pior_caso_recomendar_s():
    """Pior caso de /recomendar no Python só com as chamadas de LLM (sem
    retries): roteamento + geração final, cada uma com seu connect."""
    return (
        LLM_ROTEAMENTO_TIMEOUT_S
        + LLM_GERACAO_SEM_STREAM_TIMEOUT_S
        + 2 * LLM_CONNECT_TIMEOUT_S
    )


def tools_para_claude(tools):
    """Tools no formato de Chat Completions -> formato da Messages API."""
    return [
        {
            "name": t["function"]["name"],
            "description": t["function"].get("description", ""),
            "input_schema": t["function"].get(
                "parameters", {"type": "object", "properties": {}}
            ),
        }
        for t in tools
    ]


def _campo(obj, nome, padrao=None):
    """Lê atributo do objeto do SDK ou chave de dict (testes usam dicts)."""
    if isinstance(obj, dict):
        return obj.get(nome, padrao)
    return getattr(obj, nome, padrao)


def texto_da_resposta(resposta):
    """Junta os blocos de texto de uma resposta da Claude."""
    partes = []
    for bloco in _campo(resposta, "content", None) or []:
        if _campo(bloco, "type") == "text":
            partes.append(_campo(bloco, "text", "") or "")
    return "".join(partes)


def tool_use_da_resposta(resposta):
    """(nome, args) do primeiro bloco `tool_use`, ou None."""
    for bloco in _campo(resposta, "content", None) or []:
        if _campo(bloco, "type") == "tool_use":
            args = _campo(bloco, "input", {})
            return _campo(bloco, "name"), args if isinstance(args, dict) else {}
    return None


def linha_uso_claude(usage, modelo):
    """Tokens da resposta no formato do ai_usage_log (mesma conta do backend,
    claude_usage.ts): prompt = entrada equivalente a preço cheio, completion =
    saída, total = tokens reais."""
    if usage is None:
        return None
    entrada = _campo(usage, "input_tokens", 0) or 0
    saida = _campo(usage, "output_tokens", 0) or 0
    gravacao = _campo(usage, "cache_creation_input_tokens", 0) or 0
    leitura = _campo(usage, "cache_read_input_tokens", 0) or 0
    return {
        "model": modelo,
        "prompt_tokens": round(entrada + 1.25 * gravacao + 0.1 * leitura),
        "completion_tokens": saida,
        "total_tokens": entrada + gravacao + leitura + saida,
    }


# Teto de termos expandidos por busca semântica: cada termo vira 1 embedding
# Gemini + 1 RPC match_materias no Supabase. O prompt pede "EXATAMENTE 4".
MAX_TERMOS_BUSCA = 4
MAX_CHARS_TERMO = 80

# Modo detalhado do /buscar-materias (backend: services/agente/busca_ranqueada.ts):
# quantas candidatas cada termo pede ao match_materias. O padrão de 20 é o de
# sempre; o módulo livre pede mais porque a maior parte some nos filtros do
# backend (matriz do aluno, genéricas, sem turma). Medido em 24/11/2026: com 20,
# sobravam 4 módulos livres com turma; com 60, 10. A tabela não tem índice
# vetorial, então o banco já calcula a distância para todas as linhas e pedir
# mais quase não custa (~100 ms com 20, ~103 ms com 60).
CANDIDATAS_POR_TERMO_PADRAO = 20
CANDIDATAS_POR_TERMO_MAX = 100

# Prefixos de item de lista que o modelo usa antes do código: "1. ", "2) ",
# "- ", "* ", "• ", "**" (negrito), inclusive combinados ("1. **CIC0004").
_PREFIXO_LISTA = re.compile(r"^\s*(?:\d+[.)]\s*|[*\-•]\s*)+")
_CODIGO = re.compile(r"([A-Z]{3}\d{4})")
_NOTA = re.compile(r"Nota:\s*\**\s*(\d+(?:[.,]\d+)?)")


def normalizar_termos_busca(termos_busca) -> list:
    """Limpa os termos vindos do LLM: descarta vazios/não-string, corta cada um
    em MAX_CHARS_TERMO, remove duplicados (mantendo a ordem) e fica com no
    máximo MAX_TERMOS_BUSCA. Sem o teto, o modelo podia mandar 200 termos e
    gerar 200 embeddings + 200 RPCs numa só request."""
    if not isinstance(termos_busca, list):
        return []
    termos = (
        t.strip()[:MAX_CHARS_TERMO].strip()
        for t in termos_busca
        if isinstance(t, str) and t.strip()
    )
    return list(dict.fromkeys(termos))[:MAX_TERMOS_BUSCA]


def limitar_candidatas_por_termo(valor) -> int:
    """`candidatas_por_termo` do pedido, entre o padrão e o teto. Valor ausente,
    inválido ou menor que o padrão vira o padrão."""
    try:
        n = int(valor)
    except (TypeError, ValueError):
        return CANDIDATAS_POR_TERMO_PADRAO
    return max(CANDIDATAS_POR_TERMO_PADRAO, min(n, CANDIDATAS_POR_TERMO_MAX))


def combinar_candidatas_por_termo(resultados_por_termo: list) -> list:
    """Junta os resultados do match_materias de cada termo SEM cortar e sem
    escolher uma semelhança só: cada código aparece uma vez, com a semelhança
    em cada termo, na ordem dos termos (0.0 onde não apareceu). Quem dá a nota
    e corta é o backend, depois dos filtros do aluno.

    Antes a junção guardava só a maior semelhança e cortava em 25: optativas do
    aluno pertinentes a vários termos perdiam a vaga para matérias de outros
    cursos que só combinavam com o termo literal (a CIC0287 em "inteligência
    artificial", 24/11/2026)."""
    n_termos = len(resultados_por_termo)
    por_codigo: dict = {}
    for i, linhas in enumerate(resultados_por_termo):
        for item in linhas or []:
            cod = str(item.get("codigo_materia") or "").strip().upper()
            if not cod:
                continue
            atual = por_codigo.get(cod)
            if atual is None:
                atual = {
                    "codigo": cod,
                    "nome": item.get("nome_materia"),
                    "semelhancas": [0.0] * n_termos,
                }
                por_codigo[cod] = atual
            sim = round(float(item.get("similaridade") or 0), 4)
            atual["semelhancas"][i] = max(atual["semelhancas"][i], sim)
    return sorted(
        por_codigo.values(), key=lambda c: max(c["semelhancas"]), reverse=True
    )


def _uuid_ou_none(valor):
    """UUID canônico ou None: a coluna é uuid e um valor inválido derrubaria o insert."""
    if not isinstance(valor, str):
        return None
    try:
        return str(uuid.UUID(valor))
    except ValueError:
        return None


def linha_uso_embeddings(
    endpoint, termos, duration_ms, success, user_id=None, pergunta_id=None
) -> dict:
    """Linha de `ai_usage_log` para as embeddings Gemini de uma busca.

    `genai.embed_content` não devolve contagem de tokens: aproxima por
    len(texto)/4. `user_id`/`pergunta_id` vêm do backend quando a busca é uma
    ferramenta chamada dentro de uma pergunta do Darcy; assim a linha entra
    na mesma pergunta no dashboard em vez de parecer uma pergunta a mais.
    """
    texto_concatenado = " ".join(termos)
    tokens_estimados = max(1, ceil(len(texto_concatenado) / 4))
    return {
        "endpoint": endpoint,
        "model": "gemini-embedding-001",
        "prompt_tokens": tokens_estimados,
        "completion_tokens": 0,
        "total_tokens": tokens_estimados,
        "duration_ms": duration_ms,
        "success": success,
        "request_excerpt": texto_concatenado[:120],
        "user_id": _uuid_ou_none(user_id),
        "pergunta_id": _uuid_ou_none(pergunta_id),
    }


def codigos_validos_de(dados_banco):
    """Conjunto de códigos presentes no JSON devolvido pela ferramenta
    (buscar_materias_unb usa `codigo`, buscar_optativas usa `codigo_materia`).

    Retorna None quando os dados não são uma lista JSON (ex.: mensagem de erro
    em texto) — nesse caso o parse não filtra nada, como antes.
    """
    try:
        dados = json.loads(dados_banco)
    except (ValueError, TypeError):
        return None
    if not isinstance(dados, list):
        return None
    codigos = set()
    for item in dados:
        if not isinstance(item, dict):
            continue
        cod = item.get("codigo") or item.get("codigo_materia") or ""
        cod = str(cod).strip().upper()
        if cod:
            codigos.add(cod)
    return codigos


def _parse_nota(linha: str):
    """Nota da linha, aceitando decimal com ponto ou vírgula, limitada a 0-10.
    Antes os não-dígitos eram removidos e "8.5/10" virava 85."""
    m = _NOTA.search(linha)
    if not m:
        return 7
    nota = max(0.0, min(10.0, float(m.group(1).replace(",", "."))))
    return int(nota) if nota.is_integer() else nota


def parse_resposta_sabia(texto: str, codigos_validos=None) -> list:
    """Extrai as disciplinas do texto da IA bloqueando qualquer duplicação.

    `codigos_validos`, quando informado, restringe o resultado aos códigos que
    vieram da ferramenta (evita card de disciplina inventada pelo modelo).
    """
    disciplinas = []
    codigos_vistos = set()  # O nosso rastreador de duplicatas

    for linha in (texto or "").split("\n"):
        # Remove o marcador de lista ("1. **", "- ", "• "...) e exige o código
        # logo em seguida: um código citado no meio da justificativa não vira item.
        linha = _PREFIXO_LISTA.sub("", linha).strip()
        codigo_match = _CODIGO.match(linha)
        if not codigo_match:
            continue

        try:
            codigo = codigo_match.group(1).upper()

            if codigos_validos is not None and codigo not in codigos_validos:
                continue

            # Se já vimos esse código pula para a próxima linha
            if codigo in codigos_vistos:
                continue

            codigos_vistos.add(codigo)  # Registra que já pegou essa matéria

            resto = linha[codigo_match.end() :].strip().lstrip("-").strip()

            nome = (
                resto.split("|")[0].strip()
                if "|" in resto
                else (
                    resto.split("Nota:")[0].strip()
                    if "Nota:" in resto
                    else resto.strip()
                )
            )
            nome = nome.strip("*").strip()

            justificativa = ""
            if "Motivo:" in linha:
                justificativa = linha.split("Motivo:")[1].strip().strip("*").strip()

            disciplinas.append(
                {
                    "codigo": codigo,
                    "nome": nome,
                    "nota": _parse_nota(linha),
                    "justificativa": justificativa,
                }
            )
        except Exception:
            continue

    return disciplinas
