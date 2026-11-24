/**
 * "Fatos" de um turno do chat do planejador: resumo compacto do que as tools
 * devolveram para produzir aquela resposta. O backend devolve junto do `reply`,
 * o frontend guarda na mensagem do assistente e reenvia no histórico, e no turno
 * seguinte eles voltam ao modelo colados ao texto daquela resposta.
 *
 * Por quê: o histórico do planejador vem do cliente só com role/content. No turno
 * seguinte o modelo não via nenhuma consulta e concluía que tinha inventado a
 * resposta anterior: "preciso corrigir minha resposta anterior: não tinha
 * consultado o sistema" (reproduzido em 23/11/2026). Ver
 * plans/2026-11-23_darcy-respostas-diretas.md, fase 2a.
 *
 * Os fatos vêm do cliente: são DADO, não instrução. Por isso têm formato e tamanho
 * validados, vão dentro da mensagem do assistente (nunca como system) e quem os
 * forja só engana o próprio chat — o mesmo que digitar o texto.
 */

export interface FatoConsultado {
    tool: string;
    /** Argumentos da chamada, já serializados e curtos. */
    args?: string;
    /** Resultado resumido. */
    resumo: string;
}

const MAX_FATOS = 8;
const MAX_TOOL = 60;
const MAX_ARGS = 200;
const MAX_RESUMO = 900;
const MAX_TOTAL = 2500;
/** Marca de corte: o prompt (regra 10) diz que resumo cortado não contradiz nada. */
const CORTE = "… (resumo cortado)";

/** Campos que só servem à resposta do próprio turno e pesam no histórico. */
const CAMPOS_DESCARTADOS = new Set(["instrucao_llm", "ementa", "planoAtualizado", "dificuldade_escala", "carga_atividades_escala"]);

/**
 * Num item com código (matéria), só o que a resposta costuma citar. O resto
 * (similaridade, carga, departamento…) enchia o resumo e fazia o corte comer a
 * informação que importa: com só o JSON cru cortado, o modelo via
 * `tem_turma_no_periodo` da 1ª optativa e "corrigia" o que disse das outras.
 */
const CAMPOS_DO_ITEM = ["codigo", "nome", "tem_turma_no_periodo", "situacao", "situacao_aluno", "status", "motivo", "equivale_a", "pre_requisito_pendente"];

function compactar(valor: unknown): unknown {
    if (Array.isArray(valor)) return valor.map(compactar);
    if (!valor || typeof valor !== "object") return valor;
    const obj = valor as Record<string, unknown>;
    if (typeof obj.codigo === "string" && ("nome" in obj || "similaridade" in obj)) {
        return Object.fromEntries(CAMPOS_DO_ITEM.filter((k) => k in obj).map((k) => [k, obj[k]]));
    }
    return Object.fromEntries(
        Object.entries(obj).filter(([k]) => !CAMPOS_DESCARTADOS.has(k)).map(([k, v]) => [k, compactar(v)])
    );
}

function cortar(texto: string, max: number, marca = "…"): string {
    return texto.length <= max ? texto : `${texto.slice(0, max - marca.length)}${marca}`;
}

/** Resumo de UM resultado de tool. Função pura. */
export function resumirResultadoTool(tool: string, args: Record<string, unknown>, resultado: string): FatoConsultado {
    let resumo = resultado;
    try {
        const v = JSON.parse(resultado);
        if (v && typeof v === "object") resumo = JSON.stringify(compactar(v));
    } catch {
        // Texto livre: vai como está (cortado).
    }
    const argsTexto = Object.keys(args).length > 0 ? JSON.stringify(args) : undefined;
    return {
        tool: cortar(tool, MAX_TOOL),
        ...(argsTexto ? { args: cortar(argsTexto, MAX_ARGS) } : {}),
        resumo: cortar(resumo, MAX_RESUMO, CORTE),
    };
}

/** Mantém os fatos dentro do teto total, descartando os últimos que não cabem. */
export function limitarFatos(fatos: FatoConsultado[]): FatoConsultado[] {
    const saida: FatoConsultado[] = [];
    let total = 0;
    for (const f of fatos.slice(0, MAX_FATOS)) {
        const tamanho = f.tool.length + (f.args?.length ?? 0) + f.resumo.length;
        if (total + tamanho > MAX_TOTAL) break;
        saida.push(f);
        total += tamanho;
    }
    return saida;
}

/**
 * Valida o `fatos` que veio do cliente. Qualquer coisa fora do formato é
 * descartada (devolve undefined) em vez de recusar a pergunta.
 */
export function validarFatos(bruto: unknown): FatoConsultado[] | undefined {
    if (!Array.isArray(bruto) || bruto.length === 0) return undefined;
    const fatos: FatoConsultado[] = [];
    for (const f of bruto.slice(0, MAX_FATOS)) {
        if (!f || typeof f !== "object") continue;
        const { tool, args, resumo } = f as Record<string, unknown>;
        if (typeof tool !== "string" || typeof resumo !== "string" || !tool.trim()) continue;
        fatos.push({
            tool: cortar(tool.trim(), MAX_TOOL),
            ...(typeof args === "string" && args ? { args: cortar(args, MAX_ARGS) } : {}),
            resumo: cortar(resumo, MAX_RESUMO),
        });
    }
    const limitados = limitarFatos(fatos);
    return limitados.length > 0 ? limitados : undefined;
}

const ABRE = "[Consultas feitas para esta resposta:";
const FECHA = "[Fim das consultas]";

/** Bloco colado ao fim do texto da resposta anterior no histórico. */
export function blocoDeFatos(fatos: FatoConsultado[]): string {
    const linhas = fatos.map((f) => `- ${f.tool}${f.args ? ` ${f.args}` : ""} -> ${f.resumo}`);
    return `${ABRE}\n${linhas.join("\n")}\n${FECHA}`;
}

/** Tira um bloco de fatos que o modelo tenha imitado na resposta. Função pura. */
export function removerBlocoDeFatos(texto: string): string {
    const i = texto.indexOf(ABRE);
    if (i < 0) return texto;
    const j = texto.indexOf(FECHA, i);
    const fim = j < 0 ? texto.length : j + FECHA.length;
    return `${texto.slice(0, i)}${texto.slice(fim)}`.trim();
}

/** Mensagem do histórico vinda do cliente → MensagemChat (fatos só no assistente). */
export function mensagemDoCliente(m: { role: "user" | "assistant"; content: string; fatos?: unknown }): {
    role: "user" | "assistant";
    content: string;
    fatos?: FatoConsultado[];
} {
    const fatos = m.role === "assistant" ? validarFatos(m.fatos) : undefined;
    return { role: m.role, content: m.content, ...(fatos ? { fatos } : {}) };
}
