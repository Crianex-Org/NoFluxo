# Orquestrador Darcy — implementação atual

`backend/src/controllers/chat_controller.ts` chama
`backend/src/services/chat/orquestrador_agent.ts::createOrquestradorAgent` e utiliza
`SupabaseSession` com identidade autenticada para `chat_sessions`/`chat_items`.
Integralização e optativas estão registradas; grade e módulo livre são registrados
quando `apenasComOferta && curriculoCompleto && horarioLivre`. Revisores/wrappers
checados na fonte têm escopos específicos e não provam eficácia geral do modelo.

Desde 24/11/2026 (local, [plano](../plans/2026-11-23_darcy-respostas-diretas.md)):
- a sessão devolve os itens em ordem de `created_at` e `id`, com no máximo 10 turnos;
- a resposta revisada do atuador de integralização vai direto ao aluno (`stopAtToolNames`);
- há as tools `consultar_opinioes_disciplina`, `consultar_turmas_materia` (por código, até 8) e `listar_optativas_do_curso` (optativas da matriz sem tema);
- `buscar_optativas` usa as mesmas regras do planejador: complemento pelo nome, optativa substituta (`equivale_a`) e `pre_requisito_pendente`;
- desde 29/11/2026, `buscar_optativas` e `buscar_modulo_livre` usam a busca ranqueada (`agente/busca_ranqueada.ts`): optativas comparadas direto com os termos, módulo livre do catálogo sem genéricas e cortes por tipo. `buscar_optativas` devolve `materias` (optativas) e `modulo_livre`, e o atuador cita até 3 módulos livres numa linha à parte;
- a integralização traz horas exigidas e que faltam, com o mesmo cálculo da tela do Fluxograma;
- o adaptador da Claude reenvia o `thinking` só no turno atual (senão o corte de 10 turnos dava 400);
- as tools dos atuadores gravam `ai_tool_calls`.

Desde 29/11/2026 (local), a resposta de `/chat/send` traz `nomes` (código → nome das
matérias citadas, `services/chat/nomes_materias.ts`) para o chip do chat do Montador
mostrar o nome; o modelo continua escrevendo só o código.

O modelo é a Claude (`CLAUDE_MODELS.AGENTE`), com `effort` de `CLAUDE_EFFORT_CHAT`.

Antes do orquestrador, o [filtro de escopo](darcy-filtro-de-escopo.md) (Maritaca
`s5-free`, resposta `0`/`1`) barra perguntas fora do escopo acadêmico sem rodar o
agente; ele também vale para `/assistente/chat` e `/planejamento/chat`.

O Python em `mcp_agent/api_producao.py` oferece recomendação e busca semântica por
HTTP, enquanto o backend também faz geração Maritaca diretamente. A documentação
canônica é o [dossier IA](kb/subsystems/darcy-ai-orchestration.md) e o
[dossier backend](kb/subsystems/backend-api-and-motor2.md).

A narrativa anterior sobre schema remoto/pending migration e instruções destrutivas
foi removida. Os exports/migrations rastreados não comprovam o schema instalado;
confira a [fronteira de dados](kb/subsystems/data-ingestion-and-schema.md) antes de
propor SQL. Nenhuma migration é aplicada automaticamente pela KB.
