export type ExpressaoLogicaRecursiva =
    | string
    | { operador: "OU" | "E"; condicoes: ExpressaoLogicaRecursiva[] };

function norm(code: string): string {
    return (code || "").trim().toUpperCase();
}

function setHasCode(codes: Set<string>, code: string): boolean {
    const c = norm(code);
    return [...codes].some((x) => norm(x) === c);
}

/**
 * Extrai todos os códigos de matérias de uma expressão lógica recursiva.
 */
export function getCodigosFromExpressaoLogica(
    expr: ExpressaoLogicaRecursiva | null | undefined
): string[] {
    if (!expr) return [];
    if (typeof expr === "string") {
        const c = norm(expr);
        return c ? [c] : [];
    }
    if (expr && typeof expr === "object" && Array.isArray(expr.condicoes)) {
        return expr.condicoes.flatMap((c) => getCodigosFromExpressaoLogica(c));
    }
    return [];
}

/**
 * Extrai os códigos que substituem SOZINHOS a matéria de origem de uma linha de
 * `equivalencias` — usado para achar oferta em `turmas` quando a matéria da matriz
 * mudou de código.
 *
 * Diferente de getCodigosFromExpressaoLogica, que achata a expressão inteira: sob um
 * nó "E" os códigos só valem cursados JUNTOS ("quem fez X E Y está dispensado"), então
 * nenhum deles substitui isolado e o ramo inteiro é descartado. Operador desconhecido
 * também devolve vazio, mesma postura fail-fast de satisfazExpressaoLogica.
 *
 * Medido em produção: aproveita as ~11.4k expressões só com OU e descarta as 718
 * puramente E mais os ramos E das 1.265 mistas.
 *
 * Spec: docs/superpowers/specs/2026-08-03-equivalencias-oferta-turmas-design.md (D2)
 */
export function getSubstitutosFromExpressaoLogica(
    expr: ExpressaoLogicaRecursiva | null | undefined
): string[] {
    return [...coletarSubstitutos(expr, new Set<string>())];
}

function coletarSubstitutos(
    expr: ExpressaoLogicaRecursiva | null | undefined,
    acc: Set<string>
): Set<string> {
    if (!expr) return acc;

    if (typeof expr === "string") {
        const c = norm(expr);
        if (c) acc.add(c);
        return acc;
    }

    if (typeof expr === "object" && Array.isArray(expr.condicoes)) {
        // Só "OU" propaga: em "E" as condições valem juntas, nenhuma substitui sozinha.
        if (expr.operador?.toUpperCase() !== "OU") return acc;
        for (const c of expr.condicoes) coletarSubstitutos(c, acc);
    }

    return acc;
}

/**
 * Verifica se um código está contido na expressão.
 */
export function codigoContidoEmExpressaoLogica(
    expr: ExpressaoLogicaRecursiva | null | undefined,
    codigo: string
): boolean {
    const codigos = getCodigosFromExpressaoLogica(expr);
    const codigoNorm = norm(codigo);
    return codigos.some((c) => c === codigoNorm);
}

/**
 * Avalia se a expressão lógica é satisfeita pelo conjunto de códigos concluídos.
 * OU: qualquer condição satisfeita
 * E: todas as condições satisfeitas
 */
export function satisfazExpressaoLogica(
    expr: ExpressaoLogicaRecursiva | null | undefined,
    completedCodes: Set<string>
): boolean {
    if (!expr) return false;

    if (typeof expr === "string") {
        return setHasCode(completedCodes, expr);
    }

    if (expr && typeof expr === "object" && Array.isArray(expr.condicoes)) {
        if (expr.condicoes.length === 0) return false;
        
        const op = expr.operador?.toUpperCase();
        
        // Rejeita qualquer operador que não seja estritamente E ou OU (Fail-Fast)
        if (op !== "E" && op !== "OU") {
            return false;
        }

        const resultados = expr.condicoes.map((c) =>
            satisfazExpressaoLogica(c, completedCodes)
        );
        
        return op === "E" ? resultados.every(Boolean) : resultados.some(Boolean);
    }

    return false;
}

/**
 * Avalia com array de códigos (converte para Set internamente).
 */
export function satisfazExpressaoLogicaComArray(
    expr: ExpressaoLogicaRecursiva | null | undefined,
    completedCodes: string[]
): boolean {
    const set = new Set(completedCodes.map(norm));
    return satisfazExpressaoLogica(expr, set);
}

/** Regex para código de matéria (ex: MAT0026) */
const CODIGO_MATERIA_REGEX = /^[A-Za-z]{2,}\d{3,}$/;

/**
 * Normaliza expressao_logica vinda do banco (JSONB).
 * Pode vir como: string simples "MAT0026"; string com aspas "\"MAT0026\""; ou objeto {"operador","condicoes"}.
 */
export function parseExpressaoLogicaFromDb(
    value: unknown
): ExpressaoLogicaRecursiva | null {
    if (value == null) return null;
    if (typeof value === "string") {
        let s = value.trim();
        if (!s) return null;
        // Remove camadas de aspas: "MAT0026" ou \"MAT0026\"
        while (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
            s = s.slice(1, -1).trim();
        }
        if (s.length >= 4 && s.startsWith('\\"') && s.endsWith('\\"')) {
            s = s.slice(2, -2).trim();
        }
        if (!s) return null;
        // String que parece um único código de matéria (ex: MAT0026)
        if (CODIGO_MATERIA_REGEX.test(s)) return s.toUpperCase();
        // String que parece JSON (ex: retorno serializado)
        if (s.startsWith("{") || s.startsWith("[")) {
            try {
                const parsed = JSON.parse(value.trim()) as ExpressaoLogicaRecursiva;
                return parsed;
            } catch {
                return null;
            }
        }
        return s.toUpperCase();
    }
    if (typeof value === "object" && value !== null && "condicoes" in (value as object)) {
        return value as ExpressaoLogicaRecursiva;
    }
    return null;
}

/** Tira um par de parênteses que envolve a expressão inteira. */
function semParentesesExternos(texto: string): string {
    const t = texto.trim();
    if (!t.startsWith("(") || !t.endsWith(")")) return t;
    let nivel = 0;
    for (let i = 0; i < t.length; i++) {
        if (t[i] === "(") nivel++;
        if (t[i] === ")") nivel--;
        if (nivel === 0 && i < t.length - 1) return t;
    }
    return t.slice(1, -1).trim();
}

/** Posição do último operador fora de parênteses, ou -1. */
function operadorPrincipal(texto: string, op: "OU" | "E"): number {
    let nivel = 0;
    for (let i = texto.length - op.length; i >= 0; i--) {
        if (texto[i] === ")") nivel++;
        if (texto[i] === "(") nivel--;
        if (nivel !== 0 || texto.substring(i, i + op.length) !== op) continue;
        const antes = i === 0 || texto[i - 1] === " " || texto[i - 1] === ")";
        const fim = i + op.length;
        const depois = fim === texto.length || texto[fim] === " " || texto[fim] === "(";
        if (antes && depois) return i;
    }
    return -1;
}

/**
 * Texto SIGAA ("( A E B ) OU C") em árvore. Mesma precedência do avaliador
 * textual do frontend (`evaluateExpressionWithTracking` em
 * frontend/src/lib/utils/expressao-logica.ts): OU antes de E, operadores em
 * maiúsculas. Lado vazio é falso: some num OU e anula um E.
 */
export function parseExpressaoTextual(texto: string | null | undefined): ExpressaoLogicaRecursiva | null {
    const s = semParentesesExternos(texto ?? "");
    if (!s) return null;
    for (const op of ["OU", "E"] as const) {
        const i = operadorPrincipal(s, op);
        if (i < 0) continue;
        const esq = parseExpressaoTextual(s.slice(0, i));
        const dir = parseExpressaoTextual(s.slice(i + op.length));
        if (!esq || !dir) return op === "OU" ? esq ?? dir : null;
        return { operador: op, condicoes: [esq, dir] };
    }
    return s.toUpperCase();
}

/**
 * Expressão de uma linha de `equivalencias` como o frontend a avalia
 * (createEquivalenciaModelFromJson + evaluateExpressaoLogica): recursiva,
 * legado `{ materias, operador }` (sem operador = OU) ou texto "A OU B". Sem
 * `expressao_logica` utilizável, usa o texto de `expressao_original`.
 */
export function expressaoDeEquivalencia(logica: unknown, original?: unknown): ExpressaoLogicaRecursiva | null {
    const valor: unknown = typeof logica === "string" ? parseExpressaoLogicaFromDb(logica) : logica;
    if (typeof valor === "string") return parseExpressaoTextual(valor);
    if (valor && typeof valor === "object") {
        const o = valor as { condicoes?: unknown; materias?: unknown; operador?: unknown };
        if (Array.isArray(o.condicoes)) return valor as ExpressaoLogicaRecursiva;
        if (Array.isArray(o.materias)) {
            return {
                operador: o.operador === "E" ? "E" : "OU",
                condicoes: o.materias.map((m) => String(m).trim().toUpperCase()),
            };
        }
    }
    return parseExpressaoTextual(typeof original === "string" ? original : "");
}
