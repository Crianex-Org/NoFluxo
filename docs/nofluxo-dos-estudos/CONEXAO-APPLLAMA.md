# Conectar Appllama ao Codex

Verificação: 2026-10-14. Guia para conectar a biblioteca de referências de design usada no planejamento do Nofluxo dos Estudos.

## Endpoint e conta

O endpoint oficial é `https://mcp.appllama.io/mcp`, com transporte HTTP remoto/Streamable HTTP e autorização pela conta Appllama. O acesso MCP faz parte do plano Pro. Não é necessário instalar um servidor Appllama local. Ver [setup do fornecedor](https://appllama.io/mcp) e [repositório oficial](https://github.com/Appllama/appllama-skills).

As skills `appllama-usage` e `appllama-app-design-skill` já estão instaladas nesta máquina; `flutter-app-design` adapta a implementação ao stack Dart. Skills e conexão MCP são coisas distintas.

## Estado local observado —14/10/2026

- Servidor `Appllama` configurado e autenticado via OAuth; ferramentas reais `get_credits`, `list_my_boards`, `search_apps`, `list_app_screens`, `search_screens` e `get_screen` executadas.
- A sessão não expôs namespace Appllama diretamente; o broker MCP do CLI instalado acessou a configuração existente, com contexto efêmero de ferramenta, sem iniciar modelo, subagente ou tarefa persistente. Nenhuma credencial foi extraída ou salva no repo.
- Pesquisa:94telas únicas;4detalhes selecionados,22créditos usados. [Padrões e implementação](DESIGN-APPLLAMA-20261014.md).
- A ausência de listagem em search_plugins permanece uma limitação daquele catálogo; não impede o servidor MCP já conectado.

## Configuração sem CLI

Adicionar esta seção à configuração do Codex, preservando as seções existentes:

```toml
[mcp_servers.appllama]
url = "https://mcp.appllama.io/mcp"
```

A documentação oficial descreve configuração compartilhada pelos clientes desktop/CLI/IDE, a opção MCP servers em Settings, registro de URL Streamable HTTP, reinício e Authenticate para OAuth. Usar essa opção quando disponível no cliente; a interface específica desta instalação não foi inspecionada. Ver [documentação OpenAI de MCP](https://learn.chatgpt.com/docs/extend/mcp?surface=cli).

Após salvar a entrada, reiniciar/recarregar o cliente para que leia o servidor, completar a autorização da conta Appllama e conferir que o servidor está conectado. Uma entrada TOML salva, isoladamente, não comprova autenticação nem ferramentas disponíveis.

## Configuração pelo CLI quando disponível

```bash
codex mcp add appllama --url https://mcp.appllama.io/mcp
codex mcp login appllama
codex mcp list
```

`login` inicia a autorização OAuth. Completar o fluxo de conta no navegador; não colocar senha/token em arquivo do repositório. Não executar `add` novamente se a entrada já existe, sem primeiro reconciliar a configuração.

## Prova de conexão e pesquisa

Na próxima sessão que exponha o servidor, começar por `get_credits`, que é gratuito. Isso verifica acesso e saldo antes de consultas que gastam créditos. Depois, uma pesquisa pequena de app/fluxo pertinente pode verificar acesso real à biblioteca; não declarar conexão confirmada só porque o endpoint responde.

O fornecedor declara 1.500 créditos/mês no Pro; chamadas de pesquisa consomem créditos e `get_credits` é a exceção gratuita. Essas condições vêm do [fornecedor](https://appllama.io/mcp) e podem mudar. A conexão não autoriza contratar ou aumentar uma assinatura.

Pesquisa posterior: estudar percursos completos de aprendizagem, revisão e leitura; registrar padrões/IDs e referências permitidas, sem espelhar a biblioteca. Aplicar a identidade NoFluxo e os controles/navegação Flutter. O conector Appllama pesquisa design; ele não é o futuro MCP editorial que publica questões no Supabase.
