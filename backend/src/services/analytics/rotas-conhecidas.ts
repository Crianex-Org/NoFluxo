/**
 * Rotas que o frontend pode reportar ao analytics (#353): o padrão de cada
 * `+page.svelte` de `frontend/src/routes`, já normalizado (`/meu-fluxograma/:courseName`).
 * O endpoint de ingestão é público; sem esta lista, quem quisesse poderia
 * encher o ranking com rotas inventadas. O que não está aqui conta em '/outros'.
 *
 * Telas do admin, `/dev` e `/auth/callback` não entram: o frontend nem as envia.
 * Ao criar uma página nova, acrescente a rota — o teste
 * `analytics-rotas-conhecidas.test.ts` do frontend falha se esta lista divergir.
 */
export const ROTAS_CONHECIDAS: ReadonlySet<string> = new Set([
    "/",
    "/404",
    "/acessibilidade",
    "/assistente",
    "/auth/reset-password",
    "/conheca",
    "/disciplinas",
    "/estudos/privacidade",
    "/estudos/regras",
    "/estudos/suporte",
    "/excluir-conta",
    "/fluxogramas",
    "/home",
    "/login",
    "/login-anonimo",
    "/meu-fluxograma",
    "/meu-fluxograma/:courseName",
    "/password-recovery",
    "/perfil",
    "/planejamento/grade",
    "/planejamento/turmas",
    "/plano-formatura",
    "/primeiro-acesso",
    "/privacidade",
    "/signup",
    "/simulador-ira",
    "/suporte",
    "/termos",
    "/upload-historico",
]);
