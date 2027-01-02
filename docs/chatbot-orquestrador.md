# Orquestrador Darcy — implementação atual

> **Evolução:** este orquestrador virou a **Darcy única** — um agente, uma conversa e o
> perfil do aluno no contexto para as telas Assistente, Plano e Montador. Contrato atual,
> mapa do que entra no contexto/tool/nunca e a migration nova da sessão
> (`20261007000000_chat_sessions_darcy.sql`, idempotente): **[darcy-unificada.md](darcy-unificada.md)**.
> O resto deste documento é o histórico das fases 1–4.

`backend/src/controllers/chat_controller.ts` chama
`backend/src/services/chat/orquestrador_agent.ts::createOrquestradorAgent` e utiliza
`SupabaseSession` com identidade autenticada para `chat_sessions`/`chat_items`.
Integralização e optativas estão registradas; grade e módulo livre são registrados
quando `apenasComOferta && curriculoCompleto && horarioLivre`. Revisores/wrappers
checados na fonte têm escopos específicos e não provam eficácia geral do modelo.

Trazido da branch `correcao_darcyAI` no merge com a `release/v2.4.0` (29/11/2026, local;
[plano](../plans/2026-11-23_darcy-respostas-diretas.md)):
- `listar_optativas_do_curso` (optativas da matriz sem tema) entra na lista
  `TOOLS_DO_REGISTRY`; turmas por código (até 8) e opiniões já vinham do registry;
- as tools do registry passam por `medirTool` e o `/chat/send` grava `ai_tool_calls`;
- `buscar_optativas` usa as mesmas regras do planejador: complemento pelo nome, optativa
  substituta (`equivale_a`) e `pre_requisito_pendente`;
- `buscar_optativas` e `buscar_modulo_livre` usam a busca ranqueada
  (`agente/busca_ranqueada.ts`): optativas comparadas direto com os termos, módulo livre
  do catálogo sem genéricas e cortes por tipo; o atuador cita até 3 módulos livres numa
  linha à parte;
- a integralização traz horas exigidas e que faltam, com o mesmo cálculo da tela do Fluxograma;
- a resposta de `/chat/send` traz `nomes` (código → nome das matérias citadas,
  `services/chat/nomes_materias.ts`) para o chip do chat; o modelo continua escrevendo
  só o código.

Ficaram com a release: a janela da sessão (`TURNOS_NA_JANELA`, ordem por `id`) no lugar
do corte de 10 turnos, e a resposta do atuador de integralização volta a passar pelo
orquestrador (sem `stopAtToolNames`), porque a Darcy única pode combinar tools no turno.

O modelo é a Claude (`CLAUDE_MODELS.AGENTE`), com `effort` de `CLAUDE_EFFORT_CHAT`.

Antes do orquestrador, o [filtro de escopo](darcy-filtro-de-escopo.md) (Claude
Haiku, resposta `0`/`1`) barra perguntas fora do escopo acadêmico sem rodar o
agente; ele também vale para `/assistente/chat` e `/planejamento/chat`.

O Python em `mcp_agent/api_producao.py` oferece recomendação e busca semântica por
HTTP (pela Claude desde 19/11/2026), enquanto o backend também chama a Claude diretamente. A documentação
canônica é o [dossier IA](kb/subsystems/darcy-ai-orchestration.md) e o
[dossier backend](kb/subsystems/backend-api-and-motor2.md).

A narrativa anterior sobre schema remoto/pending migration e instruções destrutivas
foi removida. Os exports/migrations rastreados não comprovam o schema instalado;
confira a [fronteira de dados](kb/subsystems/data-ingestion-and-schema.md) antes de
propor SQL. Nenhuma migration é aplicada automaticamente pela KB.
