/**
 * Busca de disciplinas da Darcy: recall das optativas esperadas, módulos livres
 * com turma, genéricas e latência, com dados reais (plano
 * plans/2026-11-24_darcy-busca-ranqueada-optativas.md, fases 0 e 3).
 *
 *   cd backend && IA_E2E_ALUNO_EMAIL=aluno@exemplo.com npm run ia:busca
 *   npm run ia:busca -- --bruto    # também imprime o ranking por vetor (calibração)
 *
 * Modo processo: chama o Python (/buscar-materias, modo detalhado) e o banco do
 * .env, só leitura. Gasta embeddings do Gemini (centavos); não chama a Claude e
 * não grava nada. Os termos de cada caso são fixos, para comparar rodadas; na
 * conversa real quem escolhe os termos é o modelo.
 *
 * O relatório (com o histórico do aluno) vai para scripts/out/, fora do Git.
 */

import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";

// supabase-js cria o cliente Realtime no construtor e, no Node < 22, exige um
// WebSocket global. Este script não usa Realtime.
if (!(globalThis as any).WebSocket) (globalThis as any).WebSocket = class {};

import { SupabaseWrapper } from "../src/supabase_wrapper";
import { SabiaService } from "../src/services/sabia.service";
import { matrizDoAlunoNoServidor } from "../src/services/agente/matriz_optativas";
import {
    candidatasPorTermo,
    codigosComTurmaNoPeriodo,
    ehDisciplinaGenerica,
    notaCombinada,
    ranquearPorVetor,
    vetoresDasOptativas,
    type TipoBusca,
} from "../src/services/agente/busca_ranqueada";
import { defaultRegistry } from "../src/services/agente/tools/index";
import { criarContextoLeve } from "../src/services/agente/context";
import { buscarOptativas } from "../src/services/chat/actuators/optativas_actuator";
import { sugerirModuloLivre } from "../src/services/chat/actuators/modulo_livre_actuator";

interface Caso {
    id: string;
    tipo: TipoBusca;
    termos: string[];
    /** Optativas que precisam aparecer entre as 8 primeiras. */
    esperadas: string[];
    /** Não podem vir como optativa recomendada. */
    proibidas: string[];
}

const CASOS: Caso[] = [
    {
        id: "ia-termos-do-modelo",
        tipo: "ambos",
        // Os quatro termos que o modelo usou nas três rodadas de 24/11.
        termos: ["inteligência artificial", "IA", "aprendizado de máquina", "sistemas inteligentes"],
        esperadas: ["CIC0287", "CIC0193", "CIC0286"],
        proibidas: ["ICE0006"],
    },
    {
        id: "ia-subtemas",
        tipo: "ambos",
        termos: ["inteligência artificial", "aprendizado de máquina", "redes neurais", "visão computacional"],
        esperadas: ["CIC0287", "CIC0193", "CIC0286"],
        proibidas: ["ICE0006"],
    },
    {
        id: "redes-neurais",
        tipo: "ambos",
        termos: ["redes neurais", "aprendizado profundo", "deep learning"],
        esperadas: ["CIC0287"],
        proibidas: ["CIC0235"],
    },
    {
        id: "calculo",
        tipo: "ambos",
        termos: ["cálculo", "cálculo diferencial e integral", "cálculo vetorial"],
        esperadas: ["MAT0027"],
        proibidas: ["MAT0025", "MAT0026"],
    },
    {
        id: "banco-de-dados",
        tipo: "ambos",
        termos: ["banco de dados", "SQL", "modelagem de dados"],
        esperadas: [],
        proibidas: ["CIC0097", "CIC0101"],
    },
    {
        id: "economia",
        tipo: "ambos",
        termos: ["economia", "microeconomia", "macroeconomia"],
        esperadas: [],
        proibidas: [],
    },
    {
        id: "ia-so-modulo-livre",
        tipo: "modulo_livre",
        termos: ["inteligência artificial", "aprendizado de máquina", "redes neurais"],
        esperadas: [],
        proibidas: [],
    },
];

const fmt = (n: number) => n.toFixed(3);

async function main(): Promise<void> {
    const bruto = process.argv.includes("--bruto");
    const email = process.env.IA_E2E_ALUNO_EMAIL?.trim();
    if (!email) {
        console.error("Defina IA_E2E_ALUNO_EMAIL (aluno com histórico enviado). Nada foi executado.");
        process.exit(2);
    }
    SupabaseWrapper.init();
    const matriz = await matrizDoAlunoNoServidor(email);
    if (!matriz) throw new Error("Aluno sem matriz/histórico.");
    const sabia = new SabiaService();
    const pendentes = [...matriz.optativas.keys()].filter((c) => !matriz.concluidas.has(c) && !matriz.emCurso.has(c));
    const vetores = await vetoresDasOptativas(pendentes);
    const semVetor = pendentes.filter((c) => !vetores.has(c));

    const linhas: string[] = [
        `# Busca da Darcy — ${new Date().toISOString()}`,
        "",
        `Matriz ${matriz.curriculoCompleto}: ${matriz.optativas.size} optativas, ${pendentes.length} pendentes, ${semVetor.length} sem vetor (${semVetor.join(" ") || "-"}).`,
        "",
    ];
    let falhas = 0;

    for (const caso of CASOS) {
        const t0 = Date.now();
        const det = await sabia.buscarMateriasDetalhado(caso.termos, { candidatasPorTermo: candidatasPorTermo(caso.tipo) });
        const msBusca = Date.now() - t0;
        linhas.push(`## ${caso.id} (${caso.tipo})`, "", `Termos: ${caso.termos.join(" · ")} — busca ${msBusca} ms`, "");
        if (!det) {
            linhas.push("Python sem modo detalhado: nada medido.", "");
            falhas++;
            continue;
        }

        if (bruto) {
            const rank = ranquearPorVetor(det.vetoresTermos, vetores);
            linhas.push("Ranking por vetor (optativas pendentes):", "", "| # | código | nota | semelhanças | nome |", "|---|---|---|---|---|");
            rank.slice(0, 15).forEach((r, i) =>
                linhas.push(`| ${i + 1} | ${r.codigo} | ${fmt(r.nota)} | ${r.semelhancas.map(fmt).join(" / ")} | ${matriz.optativas.get(r.codigo)?.nome ?? ""} |`)
            );
            for (const c of [...caso.esperadas, ...caso.proibidas]) {
                const i = rank.findIndex((r) => r.codigo === c);
                if (i >= 15) linhas.push(`| ${i + 1} | ${c} | ${fmt(rank[i].nota)} | ${rank[i].semelhancas.map(fmt).join(" / ")} | ${matriz.optativas.get(c)?.nome ?? ""} |`);
            }
            const ml = det.candidatas
                .filter((c) => !matriz.optativas.has(c.codigo) && !matriz.obrigatorias.has(c.codigo))
                .map((c) => ({ ...c, nota: notaCombinada(c.semelhancas) }))
                .sort((a, b) => b.nota - a.nota);
            const genericas = ml.filter((c) => ehDisciplinaGenerica(c.nome));
            linhas.push(
                "",
                `Catálogo: ${det.candidatas.length} candidatas, ${ml.length} fora da matriz, ${genericas.length} genéricas (${genericas.slice(0, 6).map((g) => g.codigo).join(" ")}).`,
                ""
            );
        }

        // Saída real das tools (o que o aluno veria).
        const ctx = { ...criarContextoLeve(), emailAluno: email };
        const t1 = Date.now();
        const plan = JSON.parse((await defaultRegistry.execute("buscar_materias_unb", { termos_busca: caso.termos, tipo: caso.tipo }, ctx)).resultado);
        const msPlan = Date.now() - t1;
        const t2 = Date.now();
        const mont =
            caso.tipo === "modulo_livre"
                ? await sugerirModuloLivre(caso.termos, true, email, matriz.curriculoCompleto ?? "")
                : JSON.parse(await buscarOptativas(caso.termos, true, email, matriz.curriculoCompleto, caso.tipo));
        const msMont = Date.now() - t2;

        const optPlan: string[] = (plan.optativas_do_curso ?? []).map((m: any) => m.codigo);
        const mlPlan: string[] = (plan.outras_disciplinas_modulo_livre ?? []).map((m: any) => m.codigo);
        const optMont: string[] = caso.tipo === "modulo_livre" ? [] : (mont.materias ?? []).map((m: any) => m.codigo);
        const mlMont: Array<{ codigo: string; nome: string }> = caso.tipo === "modulo_livre" ? mont.materias ?? [] : mont.modulo_livre ?? [];

        const problemas: string[] = [];
        // O Montador só mostra o que tem turma no período: lá só cobra as esperadas com turma.
        const comTurma = (await codigosComTurmaNoPeriodo(caso.esperadas)) ?? new Set(caso.esperadas);
        for (const e of caso.esperadas) {
            if (!optPlan.slice(0, 8).includes(e)) problemas.push(`Plano: ${e} fora das 8 optativas`);
            if (comTurma.has(e) && !optMont.slice(0, 8).includes(e)) problemas.push(`Montador: ${e} fora das 8 optativas`);
        }
        for (const p of caso.proibidas) {
            if (optPlan.includes(p)) problemas.push(`Plano: ${p} veio como optativa`);
            if (optMont.includes(p)) problemas.push(`Montador: ${p} veio como optativa`);
        }
        const genMont = mlMont.filter((m) => ehDisciplinaGenerica(m.nome)).map((m) => m.codigo);
        if (genMont.length) problemas.push(`Montador: genéricas no módulo livre (${genMont.join(" ")})`);
        if (caso.tipo === "modulo_livre" && mlMont.length < 5) problemas.push(`Montador: só ${mlMont.length} módulos livres com turma (meta: 5)`);
        if (caso.tipo === "modulo_livre" && mlMont.some((m) => matriz.optativas.has(norm(m.codigo)) || matriz.obrigatorias.has(norm(m.codigo)))) {
            problemas.push("Montador: matéria da matriz como módulo livre");
        }
        falhas += problemas.length ? 1 : 0;

        linhas.push(
            `- Plano de Formatura (${msPlan} ms): optativas ${optPlan.join(" ") || "-"} | módulo livre ${mlPlan.join(" ") || "-"}${plan.aviso ? ` | aviso: ${plan.aviso}` : ""}`,
            `- Montador (${msMont} ms): optativas ${optMont.join(" ") || "-"} | módulo livre ${mlMont.map((m) => m.codigo).join(" ") || "-"}${mont.aviso ? ` | aviso: ${mont.aviso}` : ""}`,
            "",
            problemas.length ? problemas.map((p) => `- **FALHA:** ${p}`).join("\n") : "- OK",
            ""
        );
        console.log(`${problemas.length ? "FALHA" : "OK   "} ${caso.id} — Plano ${msPlan} ms, Montador ${msMont} ms${problemas.length ? "\n        " + problemas.join("\n        ") : ""}`);
    }

    const resumo = `Casos: ${CASOS.length - falhas} de ${CASOS.length} OK`;
    console.log(`\n${resumo}`);
    linhas.splice(3, 0, resumo, "");
    const dir = join(__dirname, "out");
    mkdirSync(dir, { recursive: true });
    const arquivo = join(dir, `darcy-busca-${new Date().toISOString().replace(/[:.]/g, "-")}.md`);
    writeFileSync(arquivo, linhas.join("\n"));
    console.log(`Relatório: ${arquivo}`);
    process.exit(falhas > 0 ? 1 : 0);
}

function norm(c: string): string {
    return c.trim().toUpperCase();
}

main().catch((e) => {
    console.error(e);
    process.exit(2);
});
