/**
 * Universidades atendidas (DEC-UFRN-001): enum de código, espelho de `public.universidade`.
 * Horários, regex de código e marca entram aqui nos PRs seguintes do EPIC #394 (PR5, PR6, PR9).
 */

export type Universidade = "unb" | "ufrn";

export const UNIVERSIDADES: Record<Universidade, { sigla: string; nome: string }> = {
    unb: { sigla: "UnB", nome: "Universidade de Brasília" },
    ufrn: { sigla: "UFRN", nome: "Universidade Federal do Rio Grande do Norte" },
};

/** Quem não tem usuário (rota pública sem token, contexto sem aluno) vê a UnB. */
export const UNIVERSIDADE_PADRAO: Universidade = "unb";

export function ehUniversidade(valor: unknown): valor is Universidade {
    return typeof valor === "string" && Object.prototype.hasOwnProperty.call(UNIVERSIDADES, valor);
}
