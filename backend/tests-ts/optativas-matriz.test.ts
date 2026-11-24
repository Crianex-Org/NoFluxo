/**
 * Recomendação de optativas pela matriz do aluno no planejador (/assistente/chat,
 * /planejamento/chat): buscar_materias_unb separa as optativas do curso do resto
 * do catálogo, e listar_optativas_do_curso atende pedido sem tema.
 *
 * Caso real (17/11/2026): com a Claude, "me recomenda optativas de IA" voltava
 * "o sistema não me informa quais dessas são optativas válidas para o seu curso"
 * — a busca devolvia o catálogo inteiro marcado só como "disponivel".
 */

type Row = Record<string, any>;
const db: Record<string, Row[]> = {
    materias: [],
    turmas: [],
    users: [],
    dados_users: [],
    historicos_usuarios: [],
    matrizes: [],
    materias_por_curso: [],
    pre_requisitos: [],
    equivalencias: [],
};

function makeTable(rows: Row[]) {
    return {
        select(_cols: string) {
            const filtrosIn: Array<[string, any[]]> = [];
            const filtrosEq: Array<[string, any]> = [];
            let single = false;
            let limitN: number | null = null;
            const builder: any = {
                in(col: string, vals: any[]) { filtrosIn.push([col, vals]); return builder; },
                eq(col: string, val: any) { filtrosEq.push([col, val]); return builder; },
                like() { return builder; },
                or() { return builder; },
                order() { return builder; },
                limit(n: number) { limitN = n; return builder; },
                maybeSingle() { single = true; return builder; },
                then(resolve: (v: any) => any) {
                    let out = rows.filter(
                        (r) => filtrosEq.every(([c, v]) => r[c] === v) && filtrosIn.every(([c, vals]) => vals.includes(r[c]))
                    );
                    if (limitN != null) out = out.slice(0, limitN);
                    return resolve({ data: single ? out[0] ?? null : out, error: null });
                },
            };
            return builder;
        },
    };
}

jest.mock("../src/supabase_wrapper", () => ({
    SupabaseWrapper: {
        get: () => ({
            from: (t: string) => makeTable(db[t] ?? []),
            rpc: async () => ({ data: "2026.2", error: null }),
        }),
    },
}));

const mockBuscarMaterias = jest.fn();
jest.mock("../src/services/sabia.service", () => ({
    SabiaService: jest.fn().mockImplementation(() => ({ buscarMaterias: mockBuscarMaterias })),
}));

import { defaultRegistry } from "../src/services/agente/tools";
import { criarContextoLeve, type AgenteContexto } from "../src/services/agente/context";
import type { MateriaInput } from "../src/types/planejamento";

const materia = (codigo: string, nome: string, tipo: 0 | 1, extra: Partial<MateriaInput> = {}): MateriaInput => ({
    codigo, nome, creditos: 4, carga_horaria: 60, nivel: tipo === 0 ? 1 : 0,
    obrigatoria: tipo === 0, tipo_natureza: tipo, preRequisitos: null, coRequisitos: null, ...extra,
});

const FLUXOGRAMA = JSON.stringify({
    dados_fluxograma: [[
        { codigo: "OPT0002", status: "APR" },
        { codigo: "OPT0006", status: "MATR" },
    ]],
});

/** Aluno com plano: matriz no contexto, como montarContextoAgente monta. */
function ctxComPlano(): AgenteContexto {
    return {
        ...criarContextoLeve("7"),
        idCurso: "1856",
        materias: [
            materia("OPT0001", "APRENDIZADO DE MAQUINA", 1),
            materia("OPT0002", "REDES NEURAIS", 1),
            materia("OPT0003", "VISAO COMPUTACIONAL", 1, { equivalencias: [{ condicoes: ["NEW0003"], operador: "OU" }] }),
            materia("OPT0004", "INTELIGENCIA ARTIFICIAL 2", 1),
            materia("OPT0005", "MINERACAO DE DADOS", 1),
            materia("OPT0006", "ESTATISTICA APLICADA", 1),
            materia("OBR0001", "ALGORITMOS", 0),
        ],
        fluxogramaAtual: FLUXOGRAMA,
        codigosComOferta: new Set(["OPT0001", "OPT0004"]),
        exigidaMatriz: { total: 3210, obrigatoria: 2100, optativa: 1110, complementar: 0 },
        cargaHorariaIntegralizada: { total: 2130, obrigatoria: 1440, optativa: 690, complementar: 0 },
        restricoes: { adiar: [], priorizar: [], limitesPersonalizados: {}, adicionar: ["OPT0005"], adicionarEm: {} },
    };
}

async function executar(tool: string, args: Record<string, unknown>, ctx: AgenteContexto) {
    return JSON.parse((await defaultRegistry.execute(tool, args, ctx)).resultado);
}

beforeEach(() => {
    for (const k of Object.keys(db)) db[k].length = 0;
    mockBuscarMaterias.mockReset();
});

describe("buscar_materias_unb com a matriz no plano", () => {
    beforeEach(() => {
        mockBuscarMaterias.mockResolvedValue([
            { codigo: "OPT0001", nome: "APRENDIZADO DE MAQUINA", similaridade: 0.9 },
            { codigo: "OUT0001", nome: "IA PARA BIOLOGIA", similaridade: 0.85 },
            { codigo: "OPT0002", nome: "REDES NEURAIS", similaridade: 0.8 },
            { codigo: "OBR0001", nome: "ALGORITMOS", similaridade: 0.75 },
            { codigo: "NEW0003", nome: "VISAO COMPUTACIONAL", similaridade: 0.7 },
            { codigo: "OPT0005", nome: "MINERACAO DE DADOS", similaridade: 0.65 },
        ]);
    });

    it("separa optativas do curso, módulo livre e não recomendáveis", async () => {
        const r = await executar("buscar_materias_unb", { termos_busca: ["inteligencia artificial"] }, ctxComPlano());

        expect(r.matriz_considerada).toBe(true);
        expect(r.optativas_do_curso.map((m: any) => m.codigo)).toEqual(["OPT0001", "NEW0003", "OPT0004"]);
        expect(r.outras_disciplinas_modulo_livre.map((m: any) => m.codigo)).toEqual(["OUT0001"]);
        expect(r.nao_recomendaveis).toEqual([
            { codigo: "OPT0002", nome: "REDES NEURAIS", motivo: "ja_concluida" },
            { codigo: "OBR0001", nome: "ALGORITMOS", motivo: "obrigatoria_do_curso" },
            { codigo: "OPT0005", nome: "MINERACAO DE DADOS", motivo: "ja_adicionada_ao_plano" },
        ]);
        expect(r.aviso).toBeUndefined();
    });

    it("marca oferta no período, carga horária e equivalência", async () => {
        const r = await executar("buscar_materias_unb", { termos_busca: ["inteligencia artificial"] }, ctxComPlano());
        const porCodigo = Object.fromEntries(r.optativas_do_curso.map((m: any) => [m.codigo, m]));

        expect(porCodigo.OPT0001).toMatchObject({ tem_turma_no_periodo: true, carga_horaria: 60 });
        expect(porCodigo.NEW0003).toMatchObject({ equivale_a: "OPT0003", tem_turma_no_periodo: false });
        // Não veio da busca semântica: entrou pelo nome da optativa da matriz.
        expect(porCodigo.OPT0004).toMatchObject({ similaridade: 0, tem_turma_no_periodo: true });
    });

    it("marca a optativa cujo pré-requisito o aluno não cumpre (bateria de 24/11/2026)", async () => {
        db.materias.push(
            { id_materia: 1, codigo_materia: "OPT0001" },
            { id_materia: 3, codigo_materia: "OPT0003" },
            { id_materia: 4, codigo_materia: "OPT0004" }
        );
        db.pre_requisitos.push(
            { id_materia: 1, expressao_logica: "OPT0002" }, // concluída
            { id_materia: 3, expressao_logica: "OPT0006" }, // em curso
            { id_materia: 4, expressao_logica: "OPT0001" } // não cursada
        );
        const busca = await executar("buscar_materias_unb", { termos_busca: ["inteligencia artificial"] }, ctxComPlano());
        const porCodigo = Object.fromEntries(busca.optativas_do_curso.map((m: any) => [m.codigo, m]));
        expect(porCodigo.OPT0004.pre_requisito_pendente).toBe("OPT0001");
        expect(porCodigo.OPT0001.pre_requisito_pendente).toBeUndefined();
        // Equivalente (NEW0003) usa o pré-requisito da optativa da matriz (OPT0003).
        expect(porCodigo.NEW0003.pre_requisito_pendente).toBeUndefined();

        const lista = await executar("listar_optativas_do_curso", {}, ctxComPlano());
        const naLista = Object.fromEntries(lista.optativas.map((m: any) => [m.codigo, m]));
        expect(naLista.OPT0004.pre_requisito_pendente).toBe("OPT0001");
        expect(naLista.OPT0001.pre_requisito_pendente).toBeUndefined();
    });

    it("sem optativa da matriz no resultado, avisa e sugere listar", async () => {
        mockBuscarMaterias.mockResolvedValue([{ codigo: "OUT0001", nome: "IA PARA BIOLOGIA", similaridade: 0.85 }]);
        const r = await executar("buscar_materias_unb", { termos_busca: ["biologia"] }, ctxComPlano());

        expect(r.optativas_do_curso).toEqual([]);
        expect(r.aviso).toContain("listar_optativas_do_curso");
        expect(r.aviso).toContain("módulo livre");
    });
});

describe("buscar_materias_unb sem plano", () => {
    beforeEach(() => {
        mockBuscarMaterias.mockResolvedValue([
            { codigo: "OPT0001", nome: "APRENDIZADO DE MAQUINA", similaridade: 0.9 },
            { codigo: "OUT0001", nome: "IA PARA BIOLOGIA", similaridade: 0.85 },
        ]);
    });

    it("sem login/matriz: devolve a busca e avisa que a matriz não é conhecida", async () => {
        const r = await executar("buscar_materias_unb", { termos_busca: ["ia"] }, criarContextoLeve());

        expect(r.matriz_considerada).toBe(false);
        expect(r.materias).toHaveLength(2);
        expect(r.aviso_matriz).toContain("envie o histórico");
    });

    it("logado sem plano: acha a matriz pelo histórico e classifica", async () => {
        db.users.push({ email: "aluno@unb.br", id_user: 42 });
        db.historicos_usuarios.push({ id_user: 42, matriz_curricular: "1856/3 - 2025.1" });
        db.matrizes.push({ id_matriz: 328, curriculo_completo: "1856/3 - 2025.1" });
        db.materias_por_curso.push(
            { id_matriz: 328, tipo_natureza: 1, materias: { codigo_materia: "OPT0001", nome_materia: "APRENDIZADO DE MAQUINA", carga_horaria: 60 } },
            { id_matriz: 328, tipo_natureza: 0, materias: { codigo_materia: "OBR0001", nome_materia: "ALGORITMOS", carga_horaria: 60 } },
        );
        db.dados_users.push({ id_user: 42, fluxograma_atual: JSON.stringify({ dados_fluxograma: [[]] }) });

        const ctx = { ...criarContextoLeve(), emailAluno: "aluno@unb.br" };
        const r = await executar("buscar_materias_unb", { termos_busca: ["ia"] }, ctx);

        expect(r.matriz_considerada).toBe(true);
        expect(r.optativas_do_curso.map((m: any) => m.codigo)).toEqual(["OPT0001"]);
        expect(r.outras_disciplinas_modulo_livre.map((m: any) => m.codigo)).toEqual(["OUT0001"]);
    });

    it("logado sem histórico enviado: matriz desconhecida", async () => {
        db.users.push({ email: "aluno@unb.br", id_user: 42 });
        const ctx = { ...criarContextoLeve(), emailAluno: "aluno@unb.br" };
        const r = await executar("buscar_materias_unb", { termos_busca: ["ia"] }, ctx);
        expect(r.matriz_considerada).toBe(false);
    });
});

describe("listar_optativas_do_curso", () => {
    it("lista as pendentes com turma no período, sem concluídas, em curso ou já no plano", async () => {
        const r = await executar("listar_optativas_do_curso", {}, ctxComPlano());

        expect(r.optativas.map((o: any) => o.codigo)).toEqual(["OPT0001", "OPT0004"]);
        expect(r.optativas[0]).toMatchObject({ nome: "APRENDIZADO DE MAQUINA", carga_horaria: 60, tem_turma_no_periodo: true });
        // OPT0001..OPT0004 e OPT0006 são da matriz; OPT0005 só entrou por estar no plano.
        expect(r.total_optativas_da_matriz).toBe(5);
        expect(r.total_pendentes).toBe(3);
        expect(r.horas_optativas_faltantes_no_curriculo).toBe(420);
        expect(r.instrucao_llm).toContain("confirmadas pelo sistema");
    });

    it("apenas_com_oferta=false traz também as sem turma, com oferta primeiro", async () => {
        const r = await executar("listar_optativas_do_curso", { apenas_com_oferta: false }, ctxComPlano());
        expect(r.optativas.map((o: any) => o.codigo)).toEqual(["OPT0001", "OPT0004", "OPT0003"]);
    });

    it("filtra por texto e respeita o limite", async () => {
        const filtrado = await executar("listar_optativas_do_curso", { filtro: "visão", apenas_com_oferta: false }, ctxComPlano());
        expect(filtrado.optativas.map((o: any) => o.codigo)).toEqual(["OPT0003"]);

        const limitado = await executar("listar_optativas_do_curso", { limite: 1 }, ctxComPlano());
        expect(limitado.optativas).toHaveLength(1);
        expect(limitado.total_encontradas).toBe(2);
    });

    it("se nenhuma pendente tem turma, mostra todas e avisa", async () => {
        const ctx = ctxComPlano();
        ctx.codigosComOferta = new Set(["OBR0001"]);
        const r = await executar("listar_optativas_do_curso", {}, ctx);
        expect(r.optativas).toHaveLength(3);
        expect(r.aviso).toContain("Nenhuma dessas optativas tem turma");
    });

    it("sem matriz: devolve sem_matriz e pede o histórico", async () => {
        const r = await executar("listar_optativas_do_curso", {}, criarContextoLeve());
        expect(r.aviso).toBe("sem_matriz");
        expect(r.optativas).toEqual([]);
        expect(r.instrucao_llm).toContain("histórico");
    });

    it("sem plano: matriz e oferta vêm do banco", async () => {
        db.users.push({ email: "aluno@unb.br", id_user: 42 });
        db.historicos_usuarios.push({ id_user: 42, matriz_curricular: "1856/3 - 2025.1" });
        db.matrizes.push({ id_matriz: 328, curriculo_completo: "1856/3 - 2025.1" });
        db.materias_por_curso.push(
            { id_matriz: 328, tipo_natureza: 1, materias: { codigo_materia: "OPT0001", nome_materia: "APRENDIZADO DE MAQUINA", carga_horaria: 60 } },
            { id_matriz: 328, tipo_natureza: 1, materias: { codigo_materia: "OPT0002", nome_materia: "REDES NEURAIS", carga_horaria: 60 } },
        );
        db.materias.push({ id_materia: 1, codigo_materia: "OPT0001" }, { id_materia: 2, codigo_materia: "OPT0002" });
        db.turmas.push({ id_materia: 2, ano_periodo: "2026.2" });

        const ctx = { ...criarContextoLeve(), emailAluno: "aluno@unb.br" };
        const r = await executar("listar_optativas_do_curso", {}, ctx);

        expect(r.matriz).toBe("1856/3 - 2025.1");
        expect(r.optativas.map((o: any) => o.codigo)).toEqual(["OPT0002"]);
        expect(r.horas_optativas_faltantes_no_curriculo).toBeUndefined();
    });
});

describe("buscar_optativas do orquestrador (/chat/send)", () => {
    // Caso real (24/11/2026): "optativas de banco de dados" para aluno de
    // Computação respondia "não fazem parte da sua matriz", sendo CIC0097
    // (Bancos de Dados) obrigatória dele.
    it("quando o tema só tem obrigatórias na matriz, diz que são obrigatórias", async () => {
        db.matrizes.push({ id_matriz: 9, curriculo_completo: "1856/3 - 2025.1" });
        db.materias_por_curso.push(
            { id_matriz: 9, id_materia: 1, tipo_natureza: 0 },
            { id_matriz: 9, id_materia: 2, tipo_natureza: 1 }
        );
        db.materias.push({ id_materia: 1, codigo_materia: "CIC0097" }, { id_materia: 2, codigo_materia: "OPT0001" });
        mockBuscarMaterias.mockResolvedValue([
            { codigo: "CIC0097", nome: "BANCOS DE DADOS", similaridade: 0.9 },
            { codigo: "FGA0135", nome: "SISTEMAS DE BANCOS DE DADOS", similaridade: 0.8 },
        ]);
        const { buscarOptativas } = await import("../src/services/chat/actuators/optativas_actuator");

        const r = JSON.parse(await buscarOptativas(["banco de dados"], false, undefined, "1856/3 - 2025.1"));
        expect(r.materias).toEqual([]);
        expect(r.obrigatorias_do_tema).toEqual([{ codigo: "CIC0097", nome: "BANCOS DE DADOS" }]);
        expect(r.aviso).toMatch(/OBRIGATÓRIAS/);
    });

    it("sem obrigatória do tema, diz que são de outros cursos", async () => {
        db.matrizes.push({ id_matriz: 9, curriculo_completo: "1856/3 - 2025.1" });
        db.materias_por_curso.push({ id_matriz: 9, id_materia: 2, tipo_natureza: 1 });
        db.materias.push({ id_materia: 2, codigo_materia: "OPT0001" });
        mockBuscarMaterias.mockResolvedValue([{ codigo: "FGA0135", nome: "SISTEMAS DE BANCOS DE DADOS", similaridade: 0.8 }]);
        const { buscarOptativas } = await import("../src/services/chat/actuators/optativas_actuator");

        const r = JSON.parse(await buscarOptativas(["banco de dados"], false, undefined, "1856/3 - 2025.1"));
        expect(r.obrigatorias_do_tema).toBeUndefined();
        expect(r.aviso).toMatch(/outros cursos/);
    });

    it("completa pelo nome a optativa que a busca semântica não trouxe (Cálculo 3, 24/11/2026)", async () => {
        db.matrizes.push({ id_matriz: 9, curriculo_completo: "1856/3 - 2025.1" });
        db.materias_por_curso.push(
            { id_matriz: 9, id_materia: 1, tipo_natureza: 0 },
            { id_matriz: 9, id_materia: 3, tipo_natureza: 1 },
            { id_matriz: 9, id_materia: 4, tipo_natureza: 1 }
        );
        db.materias.push(
            { id_materia: 1, codigo_materia: "MAT0025", nome_materia: "CÁLCULO 1" },
            { id_materia: 3, codigo_materia: "MAT0027", nome_materia: "CÁLCULO 3" },
            { id_materia: 4, codigo_materia: "CIC0287", nome_materia: "REDES NEURAIS" }
        );
        // Termo genérico: só variações de Cálculo 1, de vários departamentos.
        mockBuscarMaterias.mockResolvedValue([
            { codigo: "ICB0258", nome: "CÁLCULO 1", similaridade: 0.9 },
            { codigo: "MAT0025", nome: "CÁLCULO 1", similaridade: 0.88 },
        ]);
        const { buscarOptativas } = await import("../src/services/chat/actuators/optativas_actuator");

        const r = JSON.parse(await buscarOptativas(["cálculo"], false, undefined, "1856/3 - 2025.1"));
        expect(r.materias).toEqual([{ codigo: "MAT0027", nome: "CÁLCULO 3", similaridade: 0 }]);

        // Sem resultado da busca semântica, o nome ainda acha.
        mockBuscarMaterias.mockResolvedValue([]);
        const vazio = JSON.parse(await buscarOptativas(["calculo"], false, undefined, "1856/3 - 2025.1"));
        expect(vazio.materias.map((m: any) => m.codigo)).toEqual(["MAT0027"]);
    });
});

describe("mesmas regras no Montador e no planejador sem plano (24/11/2026)", () => {
    /** Aluno logado sem plano: matriz 328 com OPT0001 (exige OPT0009) e a substituta NEW0001. */
    function alunoSemPlano() {
        db.users.push({ email: "aluno@unb.br", id_user: 42 });
        db.historicos_usuarios.push({ id_user: 42, matriz_curricular: "1856/3 - 2025.1" });
        db.matrizes.push({ id_matriz: 328, id_curso: 7, curriculo_completo: "1856/3 - 2025.1" });
        db.materias_por_curso.push({
            id_matriz: 328,
            id_materia: 1,
            tipo_natureza: 1,
            materias: { codigo_materia: "OPT0001", nome_materia: "APRENDIZADO DE MAQUINA", carga_horaria: 60 },
        });
        db.materias.push({ id_materia: 1, codigo_materia: "OPT0001", nome_materia: "APRENDIZADO DE MAQUINA" });
        db.equivalencias.push({ id_materia: 1, expressao_logica: { operador: "OU", condicoes: ["NEW0001"] } });
        db.pre_requisitos.push({ id_materia: 1, expressao_logica: "OPT0009" });
        db.dados_users.push({ id_user: 42, fluxograma_atual: JSON.stringify({ dados_fluxograma: [[]] }) });
    }

    it("planejador sem plano reconhece a optativa substituta (equivale_a)", async () => {
        alunoSemPlano();
        mockBuscarMaterias.mockResolvedValue([{ codigo: "NEW0001", nome: "APRENDIZADO DE MAQUINA NOVA", similaridade: 0.9 }]);
        const r = await executar("buscar_materias_unb", { termos_busca: ["ia"] }, { ...criarContextoLeve(), emailAluno: "aluno@unb.br" });

        expect(r.optativas_do_curso).toEqual([
            expect.objectContaining({ codigo: "NEW0001", equivale_a: "OPT0001", pre_requisito_pendente: "OPT0009" }),
        ]);
    });

    it("Montador: aceita a substituta e marca o pré-requisito pendente", async () => {
        alunoSemPlano();
        mockBuscarMaterias.mockResolvedValue([
            { codigo: "OPT0001", nome: "APRENDIZADO DE MAQUINA", similaridade: 0.9 },
            { codigo: "NEW0001", nome: "APRENDIZADO DE MAQUINA NOVA", similaridade: 0.8 },
            { codigo: "OUT0001", nome: "IA PARA BIOLOGIA", similaridade: 0.7 },
        ]);
        const { buscarOptativas } = await import("../src/services/chat/actuators/optativas_actuator");

        const r = JSON.parse(await buscarOptativas(["ia"], false, "aluno@unb.br", "1856/3 - 2025.1"));
        expect(r.materias).toEqual([
            { codigo: "OPT0001", nome: "APRENDIZADO DE MAQUINA", similaridade: 0.9, pre_requisito_pendente: "OPT0009" },
            { codigo: "NEW0001", nome: "APRENDIZADO DE MAQUINA NOVA", similaridade: 0.8, equivale_a: "OPT0001", pre_requisito_pendente: "OPT0009" },
        ]);
    });

    it("Montador: substituta de optativa já cursada não é recomendada", async () => {
        alunoSemPlano();
        db.dados_users[0].fluxograma_atual = JSON.stringify({ dados_fluxograma: [[{ codigo: "OPT0001", status: "APR" }]] });
        mockBuscarMaterias.mockResolvedValue([{ codigo: "NEW0001", nome: "APRENDIZADO DE MAQUINA NOVA", similaridade: 0.8 }]);
        const { buscarOptativas } = await import("../src/services/chat/actuators/optativas_actuator");

        const r = JSON.parse(await buscarOptativas(["ia"], false, "aluno@unb.br", "1856/3 - 2025.1"));
        expect(r.materias).toEqual([]);
        expect(String(r.aviso)).toMatch(/já cursou/);
    });

    it("Montador: listar_optativas_do_curso lista as optativas da matriz sem tema", async () => {
        alunoSemPlano();
        process.env.ANTHROPIC_API_KEY ??= "test-key";
        const { createOrquestradorAgent } = await import("../src/services/chat/orquestrador_agent");
        const { RunContext } = await import("@openai/agents");
        const orquestrador = createOrquestradorAgent("aluno@unb.br", false, "1856/3 - 2025.1");
        const listar = ((orquestrador as any).tools as any[]).find((t) => t.name === "listar_optativas_do_curso");

        const r = JSON.parse(await listar.invoke(new RunContext({}), JSON.stringify({ filtro: null })));
        expect(r.optativas).toEqual([
            expect.objectContaining({ codigo: "OPT0001", tem_turma_no_periodo: false, pre_requisito_pendente: "OPT0009" }),
        ]);
    });
});
