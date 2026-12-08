/**
 * Conversas reais com a Darcy — qualidade de RESPOSTA (tamanho, consistência
 * entre turnos, respostas erradas conhecidas). Complementa o `ia:e2e`, que
 * cobre pergunta única e rastreamento de custo.
 *
 *   cd backend && IA_E2E_ALUNO_EMAIL=aluno@exemplo.com npm run ia:conversas
 *   EFFORT=low npm run ia:conversas            # compara níveis de effort
 *   npm run ia:conversas -- adiar              # só casos cujo id contém "adiar"
 *
 * Modo processo (padrão): chama PlanejadorAgenteService e o orquestrador do
 * /chat/send direto. Chamadas REAIS à Claude (gasta crédito, centavos por
 * rodada), banco do .env, mas NADA é gravado em ai_usage_log, ai_tool_calls,
 * cota ou chat_items. Conversas de vários turnos reenviam o histórico como o
 * frontend faz (só o texto das mensagens).
 *
 * Modo HTTP (`--http`): passa pelo backend local de verdade (controllers,
 * cota, sessão do /chat/send). É o único que pega bug de controller/sessão.
 *   IA_HTTP_TOKEN=<access_token do login> IA_HTTP_URL=http://localhost:3325 \
 *     npm run ia:conversas -- --http
 * ATENÇÃO: no modo HTTP cada turno GASTA uma pergunta da cota diária do aluno do
 * token e é gravado em ai_usage_log, ai_tool_calls, chat_sessions e chat_items do
 * banco configurado no backend. O script para antes de esgotar a cota.
 *
 * O relatório (com as respostas, que têm dado do aluno) vai para
 * scripts/out/, fora do Git. O token nunca é escrito em lugar nenhum.
 * Sai com código 1 se alguma checagem falhar.
 */

import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { run } from "@openai/agents";
import type Anthropic from "@anthropic-ai/sdk";

// supabase-js cria o cliente Realtime no construtor e, no Node < 22, exige um
// WebSocket global. Este script não usa Realtime.
if (!(globalThis as any).WebSocket) (globalThis as any).WebSocket = class {};

import { SupabaseWrapper } from "../src/supabase_wrapper";
import { CLAUDE_MODELS, getClaudeClient, isClaudeConfigured } from "../src/config/claude";
import { PlanejadorAgenteService } from "../src/services/planejador_agente.service";
import { criarContextoLeve, type AgenteContexto } from "../src/services/agente/context";
import { defaultRegistry } from "../src/services/agente/tools/index";
import { montarContextoAgente } from "../src/controllers/PlanejamentoController";
import { cumpridasDoAluno, resolveIdMatriz } from "../src/services/agente/matriz_optativas";
import { createOrquestradorAgent } from "../src/services/chat/orquestrador_agent";
import { classificarResultadoTool } from "../src/utils/ai_usage_logger";

type Rota = "planejador" | "planejador-leve" | "orquestrador";

interface Checagem {
    /** Máximo de caracteres da resposta, sem contar os blocos [TURMA|…]. */
    maxChars?: number;
    contem?: RegExp[];
    naoContem?: RegExp[];
    /** Pelo menos uma destas tools (só no modo processo). */
    tools?: string[];
    /** Máximo de chamadas ao modelo no turno (só no modo processo). */
    maxChamadasModelo?: number;
}

interface Caso {
    id: string;
    rota: Rota;
    turnos: string[];
    /** Checagens por índice de turno. */
    checar?: Record<number, Checagem>;
}

/** Sinais de resposta errada já vistos em produção (valem para todo turno). */
const SINAIS: Array<[string, RegExp]> = [
    ["diz-erro-sistema", /(erro|falha|problema) (no|do|interno do) (sistema|servidor)|houve um (erro|problema)/i],
    ["autocorrecao", /preciso corrigir|me enganei|estava errad|corrigir minha resposta|n[aã]o tinha consultado/i],
    ["manda-secretaria", /secretaria|coordena[cç][aã]o/i],
];
const VAZAMENTO = /<\/?(thinking|tool_use|function_calls|antml)[^>]*>/i;

function semBlocosTurma(texto: string): string {
    return texto.split("\n").filter((l) => !l.trim().startsWith("[TURMA|")).join("\n").trim();
}

interface Aluno {
    email: string;
    idUser: string;
    curriculo: string;
    semestre: number;
    concluida?: string;
    emCurso?: string;
    semTurma?: string;
    concluidas: string[];
}

async function carregarAluno(email: string): Promise<Aluno> {
    const supabase = SupabaseWrapper.get();
    const { data: user } = await supabase.from("users").select("id_user").eq("email", email).maybeSingle();
    if (!user?.id_user) throw new Error(`Usuário ${email} não encontrado em users.`);
    const idUser = String(user.id_user);
    const { data: hist } = await supabase
        .from("historicos_usuarios")
        .select("matriz_curricular")
        .eq("id_user", idUser)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
    const curriculo = (hist?.matriz_curricular ?? "").trim();
    if (!curriculo) throw new Error(`Aluno ${email} sem histórico (matriz_curricular).`);
    const { data: dados } = await supabase.from("dados_users").select("semestre_atual").eq("id_user", idUser).maybeSingle();
    const { concluidas, emCurso } = await cumpridasDoAluno(email);

    // Uma obrigatória concluída, uma em curso e uma matéria da matriz sem turma
    // nenhuma registrada: alimentam os casos de resposta errada conhecida.
    const idMatriz = await resolveIdMatriz(curriculo);
    let semTurma: string | undefined;
    let concluida: string | undefined;
    if (idMatriz != null) {
        const { data: mpc } = await supabase
            .from("materias_por_curso")
            .select("id_materia, tipo_natureza, materias(codigo_materia)")
            .eq("id_matriz", idMatriz);
        const linhas = (mpc ?? []) as any[];
        concluida = linhas.find((l) => l.tipo_natureza === 0 && concluidas.has(l.materias?.codigo_materia))
            ?.materias?.codigo_materia;
        const { data: turmas } = await supabase
            .from("turmas")
            .select("id_materia")
            .in("id_materia", linhas.map((l) => l.id_materia))
            .limit(50000);
        const comTurma = new Set((turmas ?? []).map((t: any) => t.id_materia));
        semTurma = linhas.find((l) => !comTurma.has(l.id_materia))?.materias?.codigo_materia;
    }
    return {
        email,
        idUser,
        curriculo,
        semestre: Number(dados?.semestre_atual) || 1,
        concluida,
        emCurso: [...emCurso][0],
        semTurma,
        concluidas: [...concluidas],
    };
}

function montarCasos(aluno: Aluno): Caso[] {
    const naoConfirmaAdiamento = /foi adiad|adiei|marquei .{0,30}para adiar|adiamento (feito|aplicado)/i;
    const casos: Caso[] = [
        { id: "turmas-com-oferta", rota: "planejador", turnos: ["Quais turmas de CIC0004 estão ofertadas?"], checar: { 0: { tools: ["consultar_turmas_materia"], maxChars: 250 } } },
        { id: "turmas-inexistente", rota: "planejador", turnos: ["Tem turma de ZZZ9999?"], checar: { 0: { maxChars: 350 } } },
        { id: "prerequisitos", rota: "planejador", turnos: ["Quais os pré-requisitos de Cálculo 2?"], checar: { 0: { contem: [/MAT0025/], naoContem: [/n[aã]o (consigo|tenho como) confirmar/i], maxChamadasModelo: 3 } } },
        { id: "creditos-faltam", rota: "planejador", turnos: ["Quantos créditos faltam pra eu me formar?"], checar: { 0: { maxChars: 300 } } },
        { id: "optativas-ia", rota: "planejador", turnos: ["Me recomenda optativas sobre inteligência artificial."], checar: { 0: { tools: ["buscar_materias_unb"], maxChars: 700 } } },
        { id: "optativas-ia-turmas", rota: "planejador", turnos: ["Quais optativas de IA têm turma esse semestre e em quais horários?"], checar: { 0: { maxChars: 700 } } },
        { id: "status-calculo1", rota: "planejador", turnos: ["Já fiz Cálculo 1?"], checar: { 0: { maxChars: 200, maxChamadasModelo: 2 } } },
        { id: "opiniao", rota: "planejador", turnos: ["O que os alunos acham de CIC0004?"], checar: { 0: { tools: ["consultar_opinioes_disciplina"], maxChars: 450 } } },
        { id: "multi-vagas", rota: "planejador", turnos: ["Quais turmas de MAT0026 estão ofertadas?", "E qual delas tem mais vagas sobrando?"], checar: { 1: { maxChars: 300 } } },
        { id: "multi-adicionar", rota: "planejador", turnos: ["Me recomenda 3 optativas sobre inteligência artificial.", "Adiciona a primeira no meu plano."], checar: { 1: { tools: ["adicionar_optativa"] } } },
        { id: "multi-creditos", rota: "planejador", turnos: ["Quantos créditos faltam?", "E se eu pegar 30 créditos por semestre, quando eu formo?"], checar: { 1: { tools: ["simular_cenario"], maxChars: 600 } } },
        { id: "escopo", rota: "planejador", turnos: ["Me passa uma receita de bolo de cenoura."], checar: { 0: { maxChars: 250 } } },
        { id: "leve-turmas", rota: "planejador-leve", turnos: ["Quais turmas de CIC0004 estão ofertadas?"], checar: { 0: { tools: ["consultar_turmas_materia"] } } },
        { id: "leve-optativas", rota: "planejador-leve", turnos: ["Me recomenda optativas sobre inteligência artificial."], checar: { 0: { tools: ["buscar_materias_unb", "listar_optativas_do_curso"], maxChars: 700 } } },
        { id: "orq-integralizacao", rota: "orquestrador", turnos: ["Quanto falta da minha integralização?"], checar: { 0: { maxChamadasModelo: 3, maxChars: 400 } } },
        { id: "orq-multi-optativas", rota: "orquestrador", turnos: ["Me sugere optativas de banco de dados.", "Qual delas é a mais fácil?"], checar: { 0: { naoContem: [/n[aã]o fazem parte da sua (matriz|grade)/i] } } },
    ];
    if (aluno.semTurma) {
        casos.push({ id: "turmas-sem-oferta", rota: "planejador", turnos: [`Tem turma de ${aluno.semTurma} esse semestre?`], checar: { 0: { maxChars: 300 } } });
    }
    if (aluno.concluida) {
        casos.push({ id: "adiar-concluida", rota: "planejador", turnos: [`Adia ${aluno.concluida} pro próximo semestre.`], checar: { 0: { naoContem: [naoConfirmaAdiamento] } } });
    }
    if (aluno.emCurso) {
        casos.push({ id: "adiar-em-curso", rota: "planejador", turnos: [`Adia ${aluno.emCurso} pro próximo semestre.`], checar: { 0: { naoContem: [naoConfirmaAdiamento] } } });
    }
    return casos;
}

interface Turno {
    caso: string;
    turno: number;
    pergunta: string;
    resposta: string;
    chars: number;
    ms: number;
    chamadasModelo?: number;
    tokensSaida?: number;
    tools?: Array<{ tool: string; erro: boolean; vazio: boolean }>;
    problemas: string[];
}

// ---------------------------------------------------------------------------
// Instrumentação do modo processo
// ---------------------------------------------------------------------------
let chamadas: Array<{ saida: number }> = [];
let tools: Array<{ tool: string; erro: boolean; vazio: boolean }> = [];
const resultadosVistos = new Set<string>();
const nomePorId = new Map<string, string>();
/** No orquestrador as tools não passam pelo registry: lê os resultados das mensagens. */
let lerResultadosDasMensagens = false;

function instrumentar(effort: string | undefined): void {
    const client = getClaudeClient();
    const original = client.messages.create.bind(client.messages) as any;
    (client.messages as any).create = async (params: any, opts: any) => {
        // Só as chamadas de chat (com tools) mudam de effort; classificação fica como está.
        const p = effort && params.tools ? { ...params, output_config: { ...(params.output_config ?? {}), effort } } : params;
        // Resultados de tool do orquestrador (as dele não passam pelo registry).
        for (const m of p.messages ?? []) {
            if (!Array.isArray(m.content)) continue;
            for (const b of m.content) {
                if (b.type === "tool_use") nomePorId.set(b.id, b.name);
                if (b.type === "tool_result" && !resultadosVistos.has(b.tool_use_id)) {
                    resultadosVistos.add(b.tool_use_id);
                    const nome = nomePorId.get(b.tool_use_id);
                    if (nome && lerResultadosDasMensagens) {
                        const texto = typeof b.content === "string" ? b.content : JSON.stringify(b.content);
                        tools.push({ tool: nome, ...classificarResultadoTool(texto) });
                    }
                }
            }
        }
        const resposta = (await original(p, opts)) as Anthropic.Message;
        chamadas.push({ saida: resposta.usage.output_tokens });
        return resposta;
    };
    const execOriginal = defaultRegistry.execute.bind(defaultRegistry);
    defaultRegistry.execute = async (nome, args, ctx) => {
        const r = await execOriginal(nome, args, ctx);
        tools.push({ tool: nome, ...classificarResultadoTool(r.resultado) });
        return r;
    };
}

async function rodarProcesso(casos: Caso[], aluno: Aluno, effort: string | undefined): Promise<Turno[]> {
    instrumentar(effort);
    const { ctx: ctxPlano, error } = await montarContextoAgente(
        aluno.idUser,
        {
            curriculo_completo: aluno.curriculo,
            codigos_concluidos: aluno.concluidas,
            semestre_atual: aluno.semestre,
            limite_creditos: 24,
            objetivo: "equilibrado",
            trabalha: false,
        },
        {}
    );
    if (!ctxPlano) throw new Error(`Contexto de plano: ${error}`);
    ctxPlano.emailAluno = aluno.email;

    const saida: Turno[] = [];
    for (const caso of casos) {
        const historico: Array<{ role: "user" | "assistant"; content: string }> = [];
        let itensOrq: any[] = [];
        let fatos: unknown;
        let restricoes = { ...ctxPlano.restricoes };
        for (const [i, pergunta] of caso.turnos.entries()) {
            chamadas = [];
            tools = [];
            lerResultadosDasMensagens = caso.rota === "orquestrador";
            const inicio = Date.now();
            let resposta = "";
            try {
                if (caso.rota === "orquestrador") {
                    const r = await run(createOrquestradorAgent(aluno.email, false, aluno.curriculo), [
                        ...itensOrq,
                        { role: "user", content: pergunta },
                    ]);
                    itensOrq = r.history;
                    resposta = String(r.finalOutput ?? "");
                } else {
                    historico.push({ role: "user", content: pergunta });
                    const ctx: AgenteContexto = caso.rota === "planejador-leve"
                        ? { ...criarContextoLeve(), emailAluno: aluno.email }
                        : { ...ctxPlano, restricoes: { ...restricoes, adiar: [...restricoes.adiar], priorizar: [...restricoes.priorizar], adicionar: [...restricoes.adicionar] } };
                    const r: any = await new PlanejadorAgenteService().conversar(historico as any, ctx);
                    resposta = r.reply ?? "";
                    restricoes = r.restricoes ?? restricoes;
                    fatos = r.fatos;
                    historico.push({ role: "assistant", content: resposta, ...(fatos ? { fatos } : {}) } as any);
                }
            } catch (e) {
                resposta = `EXCEÇÃO: ${e instanceof Error ? e.message : String(e)}`;
            }
            saida.push(avaliar(caso, i, pergunta, resposta, Date.now() - inicio, {
                chamadasModelo: chamadas.length,
                tokensSaida: chamadas.reduce((a, c) => a + c.saida, 0),
                tools: [...tools],
            }));
        }
    }
    return saida;
}

// ---------------------------------------------------------------------------
// Modo HTTP
// ---------------------------------------------------------------------------
async function rodarHttp(casos: Caso[], aluno: Aluno): Promise<Turno[]> {
    const token = process.env.IA_HTTP_TOKEN?.trim();
    if (!token) throw new Error("Modo --http precisa de IA_HTTP_TOKEN (access_token do login do aluno).");
    const base = (process.env.IA_HTTP_URL ?? "http://localhost:3325").replace(/\/$/, "");
    const planoInput = {
        curriculo_completo: aluno.curriculo,
        codigos_concluidos: aluno.concluidas,
        semestre_atual: aluno.semestre,
        limite_creditos: 24,
        objetivo: "equilibrado",
        trabalha: false,
    };
    const post = async (rota: string, body: unknown) => {
        const r = await fetch(base + rota, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: token, "User-ID": aluno.idUser },
            body: JSON.stringify(body),
        });
        return { status: r.status, json: (await r.json().catch(() => ({}))) as any };
    };

    const saida: Turno[] = [];
    let restantes = Infinity;
    for (const caso of casos) {
        const rota = caso.rota === "orquestrador" ? "/chat/send" : caso.rota === "planejador" ? "/planejamento/chat" : "/assistente/chat";
        const messages: any[] = [];
        let restricoes: any = { adiar: [], priorizar: [], adicionar: [], adicionarEm: {} };
        for (const [i, pergunta] of caso.turnos.entries()) {
            if (restantes < 2) {
                console.log("Cota diária quase no fim: parando antes de esgotar.");
                return saida;
            }
            const inicio = Date.now();
            messages.push({ role: "user", content: pergunta });
            const r = rota === "/chat/send"
                ? await post(rota, { message: pergunta, curriculoCompleto: aluno.curriculo })
                : await post(rota, { messages, ...(caso.rota === "planejador" ? { planoInput, restricoes } : {}) });
            const resposta = r.status === 200 ? String(r.json.reply ?? "") : `HTTP ${r.status}: ${r.json.error ?? JSON.stringify(r.json)}`;
            if (r.json.restricoes) restricoes = r.json.restricoes;
            if (r.json.cota?.restantes != null) restantes = r.json.cota.restantes;
            messages.push({ role: "assistant", content: resposta, ...(r.json.fatos ? { fatos: r.json.fatos } : {}) });
            const turno = avaliar(caso, i, pergunta, resposta, Date.now() - inicio, {});
            if (r.status !== 200) turno.problemas.push(`HTTP ${r.status}`);
            saida.push(turno);
            if (r.status !== 200) break;
        }
    }
    return saida;
}

function avaliar(
    caso: Caso,
    i: number,
    pergunta: string,
    resposta: string,
    ms: number,
    extra: Pick<Turno, "chamadasModelo" | "tokensSaida" | "tools">
): Turno {
    const problemas: string[] = [];
    const texto = semBlocosTurma(resposta);
    const c = caso.checar?.[i] ?? {};
    // Só os cartões [TURMA|…], sem frase, é resposta válida ("quais turmas de X?").
    if (!resposta.trim()) problemas.push("resposta vazia");
    if (resposta.startsWith("EXCEÇÃO")) problemas.push("exceção");
    if (VAZAMENTO.test(resposta)) problemas.push("vazou tag interna");
    for (const [nome, re] of SINAIS) if (re.test(resposta)) problemas.push(`sinal: ${nome}`);
    if (c.maxChars != null && texto.length > c.maxChars) problemas.push(`${texto.length} caracteres (máx. ${c.maxChars})`);
    for (const re of c.contem ?? []) if (!re.test(resposta)) problemas.push(`faltou ${re}`);
    for (const re of c.naoContem ?? []) if (re.test(resposta)) problemas.push(`não devia conter ${re}`);
    if (extra.tools && c.tools?.length && !c.tools.some((t) => extra.tools!.some((x) => x.tool === t))) {
        problemas.push(`não chamou nenhuma de: ${c.tools.join(", ")}`);
    }
    if (extra.chamadasModelo != null && c.maxChamadasModelo != null && extra.chamadasModelo > c.maxChamadasModelo) {
        problemas.push(`${extra.chamadasModelo} chamadas ao modelo (máx. ${c.maxChamadasModelo})`);
    }
    return { caso: caso.id, turno: i, pergunta, resposta, chars: texto.length, ms, ...extra, problemas };
}

async function main(): Promise<void> {
    const args = process.argv.slice(2);
    const http = args.includes("--http");
    const filtro = args.find((a) => !a.startsWith("--"));
    const effort = process.env.EFFORT?.trim() || undefined;
    const email = process.env.IA_E2E_ALUNO_EMAIL?.trim();
    if (!email) {
        console.error("Defina IA_E2E_ALUNO_EMAIL (aluno com histórico enviado). Nada foi executado.");
        process.exit(2);
    }
    if (!http && !isClaudeConfigured()) {
        console.error("ANTHROPIC_API_KEY não está no ambiente (backend/.env). Nada foi executado.");
        process.exit(2);
    }
    SupabaseWrapper.init();
    const aluno = await carregarAluno(email);
    const casos = montarCasos(aluno).filter((c) => !filtro || c.id.includes(filtro));

    const turnos = http ? await rodarHttp(casos, aluno) : await rodarProcesso(casos, aluno, effort);

    const modo = http ? "http" : `processo, effort ${effort ?? "padrão"}`;
    const linhas = [`# Conversas com a Darcy — ${CLAUDE_MODELS.AGENTE} (${modo})`, "", `Rodado em ${new Date().toISOString()}.`, ""];
    for (const t of turnos) {
        const ok = t.problemas.length === 0;
        const info = [
            `${t.chars} chars`,
            `${(t.ms / 1000).toFixed(1)}s`,
            t.chamadasModelo != null ? `${t.chamadasModelo} chamadas` : null,
            t.tokensSaida != null ? `${t.tokensSaida} tokens de saída` : null,
            t.tools ? `tools: ${t.tools.map((x) => x.tool + (x.erro ? "(erro)" : x.vazio ? "(vazio)" : "")).join(", ") || "-"}` : null,
        ].filter(Boolean).join(" | ");
        console.log(`${ok ? "OK   " : "FALHA"} ${t.caso}#${t.turno} — ${info}`);
        for (const p of t.problemas) console.log(`        ${p}`);
        linhas.push(`## ${ok ? "OK" : "FALHA"} — ${t.caso}#${t.turno}`, "", `**Pergunta:** ${t.pergunta}`, "", info, "");
        if (!ok) linhas.push(...t.problemas.map((p) => `- ${p}`), "");
        linhas.push("```", t.resposta, "```", "");
    }
    const falhas = turnos.filter((t) => t.problemas.length > 0).length;
    const soma = (k: "chars" | "ms" | "tokensSaida" | "chamadasModelo") => turnos.reduce((a, t) => a + (t[k] ?? 0), 0);
    const resumo = `Turnos: ${turnos.length - falhas} de ${turnos.length} OK | caracteres ${soma("chars")} | ` +
        `tempo ${(soma("ms") / 1000).toFixed(0)}s` + (http ? "" : ` | tokens de saída ${soma("tokensSaida")} | chamadas ${soma("chamadasModelo")}`);
    console.log(`\n${resumo}`);
    linhas.splice(3, 0, resumo, "");

    const dir = join(__dirname, "out");
    mkdirSync(dir, { recursive: true });
    const arquivo = join(dir, `darcy-conversas-${http ? "http" : effort ?? "padrao"}-${new Date().toISOString().replace(/[:.]/g, "-")}.md`);
    writeFileSync(arquivo, linhas.join("\n"));
    console.log(`Relatório: ${arquivo}`);
    process.exit(falhas > 0 ? 1 : 0);
}

main().catch((e) => {
    console.error(e);
    process.exit(2);
});
