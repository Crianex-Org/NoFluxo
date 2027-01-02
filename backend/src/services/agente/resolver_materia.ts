/**
 * Resolve o código de uma matéria a partir do NOME que o aluno usou ("Cálculo 2",
 * "calculo II", "Algoritmos e Programação de Computadores").
 *
 * Antes as tools só aceitavam código, e a regra 9 do prompt mandava descobrir o
 * código pela busca semântica: "Cálculo 2" trazia CÁLCULO 3 em 1º lugar e a
 * pergunta gastava 4-5 chamadas ao modelo. Aqui a comparação é por nome EXATO
 * (sem acento, sem caixa, romano = arábico), e entre homônimos (há três
 * "CÁLCULO 1" na base: MAT0025, IFD0359, ICB0258) vale o da matriz do aluno.
 */

import { SupabaseWrapper } from "../../supabase_wrapper";
import { removeAccents } from "../../utils/text.utils";
import { norm, type AgenteContexto } from "./context";
import { obterMatrizDoAluno } from "./matriz_optativas";
import { universidadeDoContexto } from "../universidade.service";

const ROMANOS: Record<string, string> = {
    I: "1", II: "2", III: "3", IV: "4", V: "5", VI: "6", VII: "7", VIII: "8", IX: "9", X: "10",
};

/** Forma canônica de um nome de matéria para comparação exata. Função pura. */
export function normalizarNomeMateria(nome: string): string {
    return removeAccents(nome || "")
        .toUpperCase()
        .replace(/[^A-Z0-9 ]+/g, " ")
        .split(/\s+/)
        .filter(Boolean)
        .map((p) => ROMANOS[p] ?? p)
        .join(" ");
}

/**
 * Padrões ILIKE que acham o nome com ou sem acento: cada vogal e "C" da palavra
 * mais longa vira "_" (um caractere qualquer), já que o banco guarda "CÁLCULO"
 * e o aluno digita "calculo". Para não casar meia base (o curinga é largo), a
 * palavra tem de aparecer INTEIRA: sozinha, no início, no fim ou no meio do
 * nome. A comparação exata acontece depois, em memória. Função pura.
 */
export function padroesIlikeDoNome(nomeNormalizado: string): string[] {
    const palavras = nomeNormalizado.split(" ").filter((p) => p.length >= 3 && !/^\d+$/.test(p));
    if (palavras.length === 0) return [];
    const maior = palavras.reduce((a, b) => (b.length > a.length ? b : a));
    const w = maior.replace(/[AEIOUC]/g, "_");
    return [w, `${w} %`, `% ${w}`, `% ${w} %`];
}

export type MateriaResolvida = { codigo: string } | { resultado: string };

/**
 * Código da matéria a partir de `args.codigo` ou `args.nome`. Quando não dá
 * para resolver, devolve `resultado` pronto para a tool repassar ao modelo.
 */
export async function resolverMateria(
    args: Record<string, unknown>,
    ctx: AgenteContexto
): Promise<MateriaResolvida> {
    const codigo = typeof args.codigo === "string" ? norm(args.codigo) : "";
    if (codigo) return { codigo };

    const nome = typeof args.nome === "string" ? args.nome.trim() : "";
    if (!nome) {
        return { resultado: JSON.stringify({ erro_de_uso: "Informe 'codigo' ou 'nome' da matéria." }) };
    }
    const alvo = normalizarNomeMateria(nome);

    // 1. Matriz já carregada (contexto com plano): sem ida ao banco.
    const daMatriz = ctx.materias.filter((m) => normalizarNomeMateria(m.nome) === alvo);
    if (daMatriz.length === 1) return { codigo: norm(daMatriz[0].codigo) };

    // 2. Catálogo inteiro da universidade do aluno, com preferência pela matriz do aluno entre homônimos.
    const padroes = padroesIlikeDoNome(alvo);
    const candidatos: Array<{ codigo: string; nome: string; departamento: string | null }> = [];
    if (padroes.length > 0) {
        const universidade = await universidadeDoContexto(ctx);
        const respostas = await Promise.all(
            padroes.map((p) =>
                SupabaseWrapper.get()
                    .from("materias")
                    .select("codigo_materia, nome_materia, departamento")
                    .eq("universidade", universidade)
                    .ilike("nome_materia", p)
                    .limit(500)
            )
        );
        if (respostas.some((r) => r.error)) {
            return { resultado: JSON.stringify({ erro: "Falha ao procurar a matéria pelo nome." }) };
        }
        const vistos = new Set<string>();
        for (const r of respostas.flatMap((x) => (x.data ?? []) as any[])) {
            const codigo = norm(r.codigo_materia);
            if (vistos.has(codigo) || normalizarNomeMateria(r.nome_materia ?? "") !== alvo) continue;
            vistos.add(codigo);
            candidatos.push({ codigo, nome: r.nome_materia, departamento: r.departamento?.trim() || null });
        }
    }

    if (candidatos.length === 1) return { codigo: candidatos[0].codigo };
    if (candidatos.length > 1) {
        const doCurso = new Set<string>(ctx.materias.map((m) => norm(m.codigo)));
        const matriz = await obterMatrizDoAluno(ctx);
        if (matriz) {
            for (const c of matriz.obrigatorias) doCurso.add(c);
            for (const c of matriz.optativas.keys()) doCurso.add(c);
        }
        const preferidos = candidatos.filter((c) => doCurso.has(c.codigo));
        if (preferidos.length === 1) return { codigo: preferidos[0].codigo };
        return {
            resultado: JSON.stringify({
                situacao: "ambiguo",
                mensagem: `Há ${candidatos.length} matérias chamadas "${nome}". Pergunte ao aluno qual delas (pelo código) ou use a do curso dele.`,
                opcoes: (preferidos.length > 1 ? preferidos : candidatos).slice(0, 5),
            }),
        };
    }

    return {
        resultado: JSON.stringify({
            situacao: "nome_nao_encontrado",
            mensagem: `Nenhuma matéria com o nome exato "${nome}". Se for um apelido ou parte do nome, use buscar_materias_unb para achar o código.`,
        }),
    };
}

/** Propriedades de schema compartilhadas pelas tools que aceitam código OU nome. */
export const PROPRIEDADES_CODIGO_OU_NOME = {
    codigo: {
        type: "string",
        description: "Código da matéria (ex: MAT0026). Use quando souber o código.",
    },
    nome: {
        type: "string",
        description:
            "Nome da matéria como o aluno escreveu (ex: 'Cálculo 2'), quando não souber o código. A tool resolve o código pelo nome exato.",
    },
} as const;
