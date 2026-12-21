/**
 * public.calendario_academico_eventos (supabase/migrations/20261220130000_calendario_academico_eventos.sql)
 * no PGlite com o schema de produção.
 *
 * - tabela, CHECKs (formato do período, fonte, data_fim >= data_inicio) e a chave única;
 * - trigger: UPDATE de dado pela role do PostgREST `service_role` (loader do scraper)
 *   mantém fonte='scraper'; sem claim (SQL Editor, role postgres) ou com outra role vira
 *   'manual'; linha 'manual' não é alterada pelo service_role; INSERT fora do service_role
 *   nasce 'manual'; atualizado_em sempre renovado;
 * - RLS: anon/authenticated só leem; escrita bloqueada; service_role escreve;
 * - COMMENT documenta o vocabulário de `tipo` e a regra do 'manual';
 * - reaplicar a migration não quebra (idempotente).
 *
 * Os papéis anon/authenticated/service_role existem no pglite_runner.mjs (service_role com
 * BYPASSRLS, como no Supabase). A claim do JWT é simulada com set_config, como o PostgREST faz.
 */

import { lerMigration, Job, rodarCenarios } from "./pglite_supabase";

const MIGRATION = "20261220130000_calendario_academico_eventos.sql";

/** A migration sem BEGIN/COMMIT (e com \r\n normalizado), para rodar dentro da transação do job. */
const migrationSemTransacao = () =>
    lerMigration(MIGRATION)
        .replace(/\r\n/g, "\n")
        .replace(/^(BEGIN|COMMIT);$/gim, "");

/**
 * Uma linha gravada pelo loader (service_role), com atualizado_em antigo (trigger desligado
 * só para isso, senão ele renova o carimbo); a claim volta a vazia (= sem claim).
 */
const SEED = `
  SELECT set_config('request.jwt.claim.role', 'service_role', false);
  INSERT INTO public.calendario_academico_eventos (periodo, tipo, executor, ordem, data_inicio, data_fim, descricao)
  VALUES ('2027.1', 'matricula', 'Estudante', 0, '2027-02-24 00:00:00-03', '2027-03-01 23:59:59-03', 'Matrícula');
  ALTER TABLE public.calendario_academico_eventos DISABLE TRIGGER USER;
  UPDATE public.calendario_academico_eventos SET atualizado_em = '2000-01-01 00:00:00+00';
  ALTER TABLE public.calendario_academico_eventos ENABLE TRIGGER USER;
  SELECT set_config('request.jwt.claim.role', '', false);
`;

/** Claims como o PostgREST as publica (formato antigo e novo). */
const CLAIM_ROLE = (role: string) => `SELECT set_config('request.jwt.claim.role', '${role}', false);`;
const CLAIMS_JSON = (role: string) => `SELECT set_config('request.jwt.claims', '{"role":"${role}","sub":"x"}', false);`;

const ALTERA_FIM = `UPDATE public.calendario_academico_eventos SET data_fim = '2027-03-02 23:59:59-03'
    WHERE periodo = '2027.1' AND tipo = 'matricula'
    RETURNING fonte, (atualizado_em > '2000-01-01'::timestamptz) AS renovado,
              to_char(data_fim AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS fim`;

const INSERE = (periodo: string, extra = "") => `INSERT INTO public.calendario_academico_eventos (periodo, tipo${extra ? ", " + extra.split("=")[0] : ""})
    VALUES ('${periodo}', 'rematricula'${extra ? ", " + extra.split("=")[1] : ""}) RETURNING fonte`;

const comSeed = (setup: string, query: string): Job => ({ setup: `${SEED}\n${setup}`, query });

const CENARIOS = {
    colunas: {
        query: `SELECT column_name, data_type, is_nullable, column_default IS NOT NULL AS tem_default
                FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'calendario_academico_eventos'
                ORDER BY ordinal_position`,
    },
    seed_fonte_padrao: comSeed("", "SELECT fonte, executor, ordem FROM public.calendario_academico_eventos"),

    // trigger
    update_service_role_claim: comSeed(CLAIM_ROLE("service_role"), ALTERA_FIM),
    update_service_role_claims_json: comSeed(CLAIMS_JSON("service_role"), ALTERA_FIM),
    update_sem_claim: comSeed("", ALTERA_FIM),
    update_authenticated_claim: comSeed(CLAIMS_JSON("authenticated"), ALTERA_FIM),
    update_so_fonte_volta_scraper: comSeed(
        `UPDATE public.calendario_academico_eventos SET descricao = 'editado à mão';`,
        `UPDATE public.calendario_academico_eventos SET fonte = 'scraper' RETURNING fonte`
    ),
    update_so_texto_bruto_nao_marca: comSeed(
        "",
        `UPDATE public.calendario_academico_eventos SET texto_bruto = 'linha do PDF', pdf_url = 'https://x' RETURNING fonte,
            (atualizado_em > '2000-01-01'::timestamptz) AS renovado`
    ),
    service_role_nao_sobrescreve_manual: comSeed(
        `UPDATE public.calendario_academico_eventos SET data_fim = '2027-03-05 23:59:59-03';\n${CLAIM_ROLE("service_role")}`,
        `${ALTERA_FIM.split("RETURNING")[0]} RETURNING fonte, to_char(data_fim AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS fim`
    ),
    // service_role nunca tira o flag manual, nem em UPDATE sem mudança de dado
    service_role_nao_tira_manual_sem_mudar_dado: comSeed(
        `UPDATE public.calendario_academico_eventos SET descricao = 'editado à mão';\n${CLAIM_ROLE("service_role")}`,
        `UPDATE public.calendario_academico_eventos SET fonte = 'scraper', texto_bruto = 'linha nova do PDF'
            RETURNING fonte, descricao, texto_bruto`
    ),
    upsert_loader_identico_nao_tira_manual: comSeed(
        `UPDATE public.calendario_academico_eventos SET descricao = 'Matrícula ';
         UPDATE public.calendario_academico_eventos SET descricao = 'Matrícula';\n${CLAIM_ROLE("service_role")}`,
        `INSERT INTO public.calendario_academico_eventos (periodo, tipo, executor, ordem, data_inicio, data_fim, descricao, fonte, pdf_url)
         VALUES ('2027.1', 'matricula', 'Estudante', 0, '2027-02-24 00:00:00-03', '2027-03-01 23:59:59-03', 'Matrícula', 'scraper', 'https://saa.unb.br/x.pdf')
         ON CONFLICT ON CONSTRAINT calendario_academico_eventos_chave
         DO UPDATE SET fonte = excluded.fonte, pdf_url = excluded.pdf_url, descricao = excluded.descricao
         RETURNING fonte, pdf_url`
    ),
    // service_role detectado também por current_user (sem claim de JWT)
    set_role_service_role_insert_sem_claim: {
        setup: "SET LOCAL ROLE service_role;",
        query: INSERE("2027.1"),
    },
    set_role_service_role_update_sem_claim: comSeed("SET LOCAL ROLE service_role;", ALTERA_FIM),
    insert_sem_claim_nasce_manual: { query: INSERE("2027.1") },
    insert_service_role_nasce_scraper: { setup: CLAIM_ROLE("service_role"), query: INSERE("2027.1") },

    // CHECKs e chave única
    periodo_invalido: { query: INSERE("2027.3") },
    periodo_verao_ok: { setup: CLAIM_ROLE("service_role"), query: INSERE("2026.4") },
    // como service_role: fora dele o trigger já troca fonte por 'manual' antes do CHECK
    fonte_invalida: { setup: CLAIM_ROLE("service_role"), query: INSERE("2027.1", "fonte='outra'") },
    datas_invertidas: {
        query: `INSERT INTO public.calendario_academico_eventos (periodo, tipo, data_inicio, data_fim)
                VALUES ('2027.1', 'feriado', '2027-03-02', '2027-03-01') RETURNING id`,
    },
    datas_mesmo_instante_ok: {
        query: `INSERT INTO public.calendario_academico_eventos (periodo, tipo, data_inicio, data_fim)
                VALUES ('2027.1', 'feriado', '2027-03-01', '2027-03-01') RETURNING tipo`,
    },
    chave_duplicada: comSeed(
        "",
        `INSERT INTO public.calendario_academico_eventos (periodo, tipo, executor, ordem)
         VALUES ('2027.1', 'matricula', 'Estudante', 0) RETURNING id`
    ),
    mesma_chave_outra_ordem_ok: comSeed(
        "",
        `INSERT INTO public.calendario_academico_eventos (periodo, tipo, executor, ordem)
         VALUES ('2027.1', 'matricula', 'Estudante', 1) RETURNING ordem`
    ),
    upsert_loader: comSeed(
        CLAIM_ROLE("service_role"),
        `INSERT INTO public.calendario_academico_eventos (periodo, tipo, executor, ordem, data_fim)
         VALUES ('2027.1', 'matricula', 'Estudante', 0, '2027-03-03 23:59:59-03')
         ON CONFLICT ON CONSTRAINT calendario_academico_eventos_chave
         DO UPDATE SET data_fim = excluded.data_fim
         RETURNING fonte, to_char(data_fim AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS fim`
    ),

    // RLS / grants
    rls_ligada: {
        query: `SELECT relrowsecurity FROM pg_class WHERE oid = 'public.calendario_academico_eventos'::regclass`,
    },
    anon_le: comSeed("SET LOCAL ROLE anon;", "SELECT tipo FROM public.calendario_academico_eventos"),
    authenticated_le: comSeed("SET LOCAL ROLE authenticated;", "SELECT tipo FROM public.calendario_academico_eventos"),
    anon_insere: {
        setup: "SET LOCAL ROLE anon;",
        query: `INSERT INTO public.calendario_academico_eventos (periodo, tipo) VALUES ('2027.1', 'x') RETURNING id`,
    },
    authenticated_altera: comSeed(
        "SET LOCAL ROLE authenticated;",
        `UPDATE public.calendario_academico_eventos SET descricao = 'hack' RETURNING id`
    ),
    anon_apaga: comSeed("SET LOCAL ROLE anon;", `DELETE FROM public.calendario_academico_eventos RETURNING id`),
    service_role_escreve: {
        setup: `SET LOCAL ROLE service_role;\n${CLAIM_ROLE("service_role")}`,
        query: INSERE("2027.1"),
    },
    policies: {
        query: `SELECT polname, polcmd, array(SELECT rolname FROM pg_roles WHERE oid = ANY (polroles) ORDER BY 1) AS roles
                FROM pg_policy WHERE polrelid = 'public.calendario_academico_eventos'::regclass ORDER BY 1`,
    },
    indice_periodo: {
        query: `SELECT indexdef FROM pg_indexes WHERE schemaname = 'public'
                AND tablename = 'calendario_academico_eventos' AND indexdef ILIKE '%(periodo)%'`,
    },

    // documentação no catálogo
    comentario_tabela: { query: `SELECT obj_description('public.calendario_academico_eventos'::regclass, 'pg_class') AS c` },
    comentario_tipo: {
        query: `SELECT col_description('public.calendario_academico_eventos'::regclass,
                  (SELECT attnum FROM pg_attribute WHERE attrelid = 'public.calendario_academico_eventos'::regclass AND attname = 'tipo')) AS c`,
    },

    // idempotência: reaplicar com dados presentes
    reaplicar: {
        setup: `${SEED}\n${migrationSemTransacao()}\n${migrationSemTransacao()}`,
        query: `SELECT count(*)::int AS n,
                       (SELECT count(*)::int FROM pg_trigger WHERE tgrelid = 'public.calendario_academico_eventos'::regclass AND NOT tgisinternal) AS triggers,
                       (SELECT count(*)::int FROM pg_policy WHERE polrelid = 'public.calendario_academico_eventos'::regclass) AS policies
                FROM public.calendario_academico_eventos`,
    },
};

let resultado: ReturnType<typeof rodarCenarios<keyof typeof CENARIOS>>;

beforeAll(() => {
    resultado = rodarCenarios([MIGRATION], CENARIOS);
}, 180_000);

function linhas(nome: keyof typeof CENARIOS): Record<string, any>[] {
    const res = resultado(nome);
    if (res.rows === undefined) throw new Error(`${nome}: ${res.error}`);
    return res.rows;
}

function erro(nome: keyof typeof CENARIOS): { error: string; code: string | null } {
    const res = resultado(nome);
    if (res.rows !== undefined) throw new Error(`${nome}: esperava erro, veio ${JSON.stringify(res.rows)}`);
    return res;
}

describe("tabela calendario_academico_eventos", () => {
    it("colunas com os tipos e nulidades do contrato", () => {
        const cols = Object.fromEntries(linhas("colunas").map((c) => [c.column_name, [c.data_type, c.is_nullable]]));
        expect(cols).toEqual({
            id: ["bigint", "NO"],
            periodo: ["text", "NO"],
            tipo: ["text", "NO"],
            executor: ["text", "NO"],
            ordem: ["smallint", "NO"],
            data_inicio: ["timestamp with time zone", "YES"],
            data_fim: ["timestamp with time zone", "YES"],
            descricao: ["text", "YES"],
            texto_bruto: ["text", "YES"],
            fonte: ["text", "NO"],
            pdf_url: ["text", "YES"],
            pdf_versao: ["date", "YES"],
            atualizado_em: ["timestamp with time zone", "NO"],
        });
    });

    it("defaults: fonte 'scraper' quando quem grava é o loader (service_role)", () => {
        expect(linhas("seed_fonte_padrao")).toEqual([{ fonte: "scraper", executor: "Estudante", ordem: 0 }]);
        expect(linhas("insert_service_role_nasce_scraper")).toEqual([{ fonte: "scraper" }]);
    });

    it("índice em (periodo)", () => {
        expect(linhas("indice_periodo").length).toBeGreaterThanOrEqual(1);
    });
});

describe("trigger: fonte='manual' em edição fora do service_role", () => {
    it.each(["update_service_role_claim", "update_service_role_claims_json"] as const)(
        "%s: loader (service_role) altera e mantém 'scraper'",
        (nome) => {
            expect(linhas(nome)).toEqual([{ fonte: "scraper", renovado: true, fim: "2027-03-02" }]);
        }
    );

    it.each(["update_sem_claim", "update_authenticated_claim"] as const)("%s: vira 'manual'", (nome) => {
        expect(linhas(nome)).toEqual([{ fonte: "manual", renovado: true, fim: "2027-03-02" }]);
    });

    it("só fonte alterada (sem mudar dado): o dono pode devolver a linha ao scraper", () => {
        expect(linhas("update_so_fonte_volta_scraper")).toEqual([{ fonte: "scraper" }]);
    });

    it("mudar só colunas fora da lista (texto_bruto, pdf_url) não marca 'manual', mas renova atualizado_em", () => {
        expect(linhas("update_so_texto_bruto_nao_marca")).toEqual([{ fonte: "scraper", renovado: true }]);
    });

    it("INSERT sem claim (SQL Editor) nasce 'manual'", () => {
        expect(linhas("insert_sem_claim_nasce_manual")).toEqual([{ fonte: "manual" }]);
    });
});

describe("trigger com linha do scraper", () => {
    it("upsert do loader (ON CONFLICT na chave) altera linha 'scraper' e ela continua 'scraper'", () => {
        expect(linhas("upsert_loader")).toEqual([{ fonte: "scraper", fim: "2027-03-03" }]);
    });

    it("service_role não sobrescreve linha 'manual' (mantém o dado editado)", () => {
        expect(linhas("service_role_nao_sobrescreve_manual")).toEqual([{ fonte: "manual", fim: "2027-03-05" }]);
    });

    it("service_role nunca tira o flag 'manual', mesmo sem mudar dado (UPDATE ou upsert idêntico)", () => {
        expect(linhas("service_role_nao_tira_manual_sem_mudar_dado")).toEqual([
            { fonte: "manual", descricao: "editado à mão", texto_bruto: null },
        ]);
        expect(linhas("upsert_loader_identico_nao_tira_manual")).toEqual([{ fonte: "manual", pdf_url: null }]);
    });

    it("SET ROLE service_role sem claim de JWT também conta como loader (current_user)", () => {
        expect(linhas("set_role_service_role_insert_sem_claim")).toEqual([{ fonte: "scraper" }]);
        expect(linhas("set_role_service_role_update_sem_claim")).toEqual([{ fonte: "scraper", renovado: true, fim: "2027-03-02" }]);
    });
});

describe("CHECKs e chave única", () => {
    it.each(["periodo_invalido", "fonte_invalida", "datas_invertidas"] as const)("%s: violação de CHECK", (nome) => {
        expect(erro(nome).code).toBe("23514");
    });

    it("verão (.4) e janela de um instante são aceitos", () => {
        expect(linhas("periodo_verao_ok")).toEqual([{ fonte: "scraper" }]);
        expect(linhas("datas_mesmo_instante_ok")).toEqual([{ tipo: "feriado" }]);
    });

    it("(periodo, tipo, executor, ordem) é única; outra ordem é aceita", () => {
        expect(erro("chave_duplicada").code).toBe("23505");
        expect(linhas("mesma_chave_outra_ordem_ok")).toEqual([{ ordem: 1 }]);
    });
});

describe("RLS", () => {
    it("ligada, com uma policy de SELECT para anon e authenticated e nenhuma de escrita", () => {
        expect(linhas("rls_ligada")).toEqual([{ relrowsecurity: true }]);
        const pols = linhas("policies");
        expect(pols).toHaveLength(1);
        expect(pols[0].polcmd).toBe("r");
        expect(pols[0].roles).toEqual(["anon", "authenticated"]);
    });

    it.each(["anon_le", "authenticated_le"] as const)("%s: calendário é público", (nome) => {
        expect(linhas(nome)).toEqual([{ tipo: "matricula" }]);
    });

    it.each(["anon_insere", "authenticated_altera", "anon_apaga"] as const)("%s: escrita negada", (nome) => {
        expect(erro(nome).code).toBe("42501");
    });

    it("service_role (loader) escreve", () => {
        expect(linhas("service_role_escreve")).toEqual([{ fonte: "scraper" }]);
    });
});

describe("documentação e idempotência", () => {
    it("COMMENT da tabela explica a regra do 'manual'", () => {
        const c = String(linhas("comentario_tabela")[0].c ?? "").replace(/\r\n/g, "\n");
        expect(c).toMatch(/manual/);
        expect(c).toMatch(/nunca/i);
    });

    it("COMMENT de tipo lista o vocabulário", () => {
        const c = String(linhas("comentario_tipo")[0].c ?? "").replace(/\r\n/g, "\n");
        for (const t of ["matricula", "rematricula", "matricula_extraordinaria", "periodo_aulas", "trancamento_geral", "feriado", "marco_50pct"]) {
            expect(c).toContain(t);
        }
    });

    it("reaplicar duas vezes com dados presentes mantém dados, 1 trigger e 1 policy", () => {
        expect(linhas("reaplicar")).toEqual([{ n: 1, triggers: 1, policies: 1 }]);
    });
});
