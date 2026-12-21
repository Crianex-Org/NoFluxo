/**
 * public.periodo_letivo_em(date) antes e depois de
 * supabase/migrations/20261220140000_periodo_letivo_em_ignora_verao.sql.
 *
 * O corpo da versão ANTIGA é o de produção (lido em 2026-12-20): duas buscas sem filtro de
 * ".4" e, no fim, a fórmula por mês. calendario_academico e periodo_letivo_vigente não estão
 * no baseline do repo, então o prelúdio os recria: a tabela com a coluna gerada
 * limite_matricula_25pct APROXIMADA (só para o teste) e um periodo_letivo_vigente MÍNIMO
 * (o de produção não está versionado) que só exercita a dependência de periodo_letivo_em.
 */

import { lerMigration, Job, rodarCenarios } from "./pglite_supabase";

const MIGRATION = "20261220140000_periodo_letivo_em_ignora_verao.sql";
const migrationSql = () => lerMigration(MIGRATION).replace(/\r\n/g, "\n");

const PRELUDIO = `
  CREATE TABLE public.calendario_academico (
    periodo text UNIQUE,
    ano int,
    data_inicio date,
    data_fim date,
    texto_bruto text,
    limite_matricula_25pct date GENERATED ALWAYS AS (data_inicio + ((data_fim - data_inicio) * 25 / 100)) STORED
  );
  INSERT INTO public.calendario_academico (periodo, ano, data_inicio, data_fim) VALUES
    ('2026.1', 2026, '2026-03-16', '2026-07-18'),
    ('2026.2', 2026, '2026-08-10', '2026-12-14'),
    ('2026.4', 2026, '2027-01-11', '2027-02-17'),
    ('2027.1', 2027, '2027-03-15', '2027-07-16'),
    ('2027.2', 2027, '2027-08-09', '2027-12-16'),
    ('2027.4', 2027, '2028-01-10', '2028-02-15');

  -- ANTIGA, como em produção.
  CREATE OR REPLACE FUNCTION public.periodo_letivo_em(p_hoje date)
   RETURNS text
   LANGUAGE sql
   STABLE
   SET search_path TO 'public'
  AS $function$
    SELECT COALESCE(
      (SELECT ca.periodo
         FROM public.calendario_academico ca
        WHERE p_hoje BETWEEN ca.data_inicio AND ca.data_fim
        ORDER BY ca.data_inicio
        LIMIT 1),
      (SELECT ca.periodo
         FROM public.calendario_academico ca
        WHERE ca.data_inicio > p_hoje
        ORDER BY ca.data_inicio
        LIMIT 1),
      extract(year from p_hoje)::text || '.' ||
        (CASE WHEN extract(month from p_hoje) <= 6 THEN '1' ELSE '2' END)
    );
  $function$;

  -- Stand-in mínimo (NÃO é o de produção): período de periodo_letivo_em + fase por data.
  CREATE OR REPLACE FUNCTION public.periodo_letivo_vigente(p_hoje date)
   RETURNS TABLE(periodo text, fase text)
   LANGUAGE sql
   STABLE
   SET search_path TO 'public'
  AS $function$
    SELECT ca.periodo,
           CASE WHEN p_hoje < ca.data_inicio - 21 THEN 'recesso'
                WHEN p_hoje < ca.data_inicio THEN 'pre_matricula'
                WHEN p_hoje <= ca.data_fim THEN 'letivo'
                ELSE 'recesso' END
      FROM public.calendario_academico ca
     WHERE ca.periodo = public.periodo_letivo_em(p_hoje);
  $function$;
`;

const EM = (d: string) => `SELECT public.periodo_letivo_em('${d}') AS p`;
const APLICA = migrationSql();

const DATAS = [
    "2026-12-20", "2027-01-20", "2027-02-20", "2026-08-20", "2026-07-25", "2026-03-20", "2027-12-20",
];

const CENARIOS: Record<string, Job> = {
    vigente: {
        setup: APLICA,
        query: "SELECT periodo, fase FROM public.periodo_letivo_vigente('2026-12-20')",
    },
    idempotente: { setup: `${APLICA}\n${APLICA}`, query: EM("2026-12-20") },
};
for (const d of DATAS) {
    CENARIOS[`antiga_${d}`] = { query: EM(d) };
    CENARIOS[`nova_${d}`] = { setup: APLICA, query: EM(d) };
}

let resultado: ReturnType<typeof rodarCenarios<string>>;

beforeAll(() => {
    resultado = rodarCenarios([], CENARIOS, PRELUDIO);
}, 180_000);

function linhas(nome: string): Record<string, any>[] {
    const res = resultado(nome);
    if (res.rows === undefined) throw new Error(`${nome}: ${res.error}`);
    return res.rows;
}
const valor = (nome: string) => linhas(nome)[0].p;

describe("periodo_letivo_em com a função ANTIGA (documenta o bug)", () => {
    it("20/12/2026 devolve o verão 2026.4", () => expect(valor("antiga_2026-12-20")).toBe("2026.4"));
    it("20/01/2027 devolve o verão 2026.4", () => expect(valor("antiga_2027-01-20")).toBe("2026.4"));
});

describe("periodo_letivo_em depois da migration", () => {
    it.each([
        ["2026-12-20", "2027.1"], // férias: próximo período regular
        ["2027-01-20", "2027.1"], // dentro do verão: ignora o .4
        ["2027-02-20", "2027.1"],
        ["2026-08-20", "2026.2"],
        ["2026-07-25", "2026.2"], // entre 2026.1 e 2026.2: próximo a começar
        ["2026-03-20", "2026.1"],
        // Limite conhecido: 2027.4 é ignorado e não há 2028.1 na tabela; depois do último
        // período regular (2027.2) vale a fórmula por mês (dezembro -> '.2'), ou seja 2027.2.
        ["2027-12-20", "2027.2"],
    ])("%s -> %s", (d, esperado) => expect(valor(`nova_${d}`)).toBe(esperado));

    it("periodo_letivo_vigente(2026-12-20): 2027.1 em recesso", () => {
        expect(linhas("vigente")).toEqual([{ periodo: "2027.1", fase: "recesso" }]);
    });

    it("é idempotente (aplicar 2x)", () => expect(valor("idempotente")).toBe("2027.1"));
});
