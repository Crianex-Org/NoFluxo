/**
 * casar_disciplinas com UnB e UFRN no mesmo catálogo (20261129_casar_disciplinas_universidade.sql).
 * A universidade vem do login (users.universidade pelo auth.uid()); sem login, UnB. Os dois catálogos têm
 * um curso com o mesmo nome e uma matéria com o mesmo código, que é o caso que confundia a busca.
 */

import { Job, rodarCenarios } from "./pglite_supabase";

const MIGRATIONS = [
    "20260928_casar_disciplinas_premortem.sql",
    "20261125_universidade_multi_tenant.sql",
    "20261125c_unicidades_compostas.sql",
    "20261129_casar_disciplinas_universidade.sql",
];

type Json = Record<string, any>;

const ALUNO_UNB = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const ALUNO_UFRN = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const ID_CURSO_UFRN = 1000000003;
const CURRICULO_UFRN = "1000000003/03 - 2019.1 - NOTURNO";

const CATALOGO = `
  INSERT INTO users (auth_id, email, nome_completo, universidade) VALUES
    ('${ALUNO_UNB}', 'aluno@unb.br', 'Aluno UnB', 'unb'),
    ('${ALUNO_UFRN}', 'aluno@ufrn.br', 'Aluno UFRN', 'ufrn');
  INSERT INTO cursos (id_curso, nome_curso, tipo_curso, turno, universidade) VALUES
    (6360, 'ENGENHARIA DE SOFTWARE', 'Bacharelado', 'DIURNO', 'unb'),
    (${ID_CURSO_UFRN}, 'ENGENHARIA DE SOFTWARE', 'Bacharelado', 'NOTURNO', 'ufrn');
  INSERT INTO matrizes (id_matriz, id_curso, versao, ano_vigor, curriculo_completo, universidade) VALUES
    (2, 6360, '2', '2024.1', '6360/2 - 2024.1', 'unb'),
    (9, ${ID_CURSO_UFRN}, '03', '2019.1', '${CURRICULO_UFRN}', 'ufrn');
  INSERT INTO materias (id_materia, nome_materia, codigo_materia, carga_horaria, universidade) VALUES
    (20, 'CALCULO 1', 'MAT0025', 60, 'unb'),
    (40, 'CALCULO I UFRN', 'MAT0025', 90, 'ufrn'),
    (41, 'ESTRUTURAS DE DADOS', 'IMD0029', 90, 'ufrn');
  INSERT INTO materias_por_curso (id_materia, nivel, id_matriz, tipo_natureza) VALUES
    (20, 1, 2, 0), (40, 1, 9, 0), (41, 2, 9, 0);
`;

const HISTORICO = [
    { tipo_dado: "Disciplina Regular", codigo: "MAT0025", nome: "CALCULO", status: "APR", mencao: "8,0", creditos: 4, carga_horaria: 60, ano_periodo: "2024.1", prefixo: "", professor: "" },
];

function comoAluno(authId: string | null): string {
    return authId ? `SELECT set_config('request.jwt.claim.sub', '${authId}', true);` : "";
}

function casar(authId: string | null, payload: Json): Job {
    return {
        setup: CATALOGO + comoAluno(authId),
        query: "SELECT public.casar_disciplinas($1::jsonb) AS r",
        params: [JSON.stringify({ extracted_data: HISTORICO, ...payload })],
    };
}

const CENARIOS = {
    ufrn_por_nome: casar(ALUNO_UFRN, { curso_extraido: "ENGENHARIA DE SOFTWARE", matriz_curricular: "" }),
    unb_por_nome: casar(ALUNO_UNB, { curso_extraido: "ENGENHARIA DE SOFTWARE", matriz_curricular: "" }),
    sem_login_por_nome: casar(null, { curso_extraido: "ENGENHARIA DE SOFTWARE", matriz_curricular: "" }),
    ufrn_palavras_chave: casar(ALUNO_UFRN, { curso_extraido: "PALAVRAS_CHAVE:SOFTWARE", matriz_curricular: "" }),
    ufrn_sigaa: casar(ALUNO_UFRN, {
        curso_extraido: "TECNOLOGIA DA INFORMACAO",
        matriz_curricular: CURRICULO_UFRN,
        id_curso_selecionado: ID_CURSO_UFRN,
        matriz_selecionada: CURRICULO_UFRN,
    }),
    ufrn_escolhe_curso_da_unb: casar(ALUNO_UFRN, { curso_extraido: "CURSO QUE NAO EXISTE", id_curso_selecionado: 6360 }),
    ufrn_codigo_do_curriculo_da_unb: casar(ALUNO_UFRN, { curso_extraido: "CURSO QUE NAO EXISTE", matriz_curricular: "6360/2" }),
    ufrn_sem_curso: casar(ALUNO_UFRN, { curso_extraido: "" }),
    unb_sem_curso: casar(ALUNO_UNB, { curso_extraido: "" }),
};

const r = rodarCenarios(MIGRATIONS, CENARIOS);

function saida(nome: keyof typeof CENARIOS): Json {
    const res = r(nome);
    if (res.rows === undefined) throw new Error(`${nome}: ${res.error}`);
    return res.rows[0].r;
}

const matrizesDisponiveis = (out: Json) => out.cursos_disponiveis.map((c: Json) => c.matriz_curricular).sort();

describe("casar_disciplinas — catálogo de entrada restrito à universidade de quem chama", () => {
    it("mesmo nome de curso: o aluno da UFRN cai na matriz da UFRN e casa a matéria da UFRN", () => {
        const out = saida("ufrn_por_nome");
        expect(out.error).toBeUndefined();
        expect(out.matriz_curricular).toBe(CURRICULO_UFRN);
        const calc = out.disciplinas_casadas.find((d: Json) => d.codigo === "MAT0025");
        expect(calc).toMatchObject({ id_materia: 40 });
    });

    it("o aluno da UnB continua na matriz da UnB, com a matéria da UnB", () => {
        const out = saida("unb_por_nome");
        expect(out.matriz_curricular).toBe("6360/2 - 2024.1");
        expect(out.disciplinas_casadas.find((d: Json) => d.codigo === "MAT0025")).toMatchObject({ id_materia: 20 });
    });

    it("sem login vale a UnB", () => {
        expect(saida("sem_login_por_nome").matriz_curricular).toBe("6360/2 - 2024.1");
    });

    it("palavras-chave só acham cursos da universidade do aluno", () => {
        expect(saida("ufrn_palavras_chave").matriz_curricular).toBe(CURRICULO_UFRN);
    });

    it("importação do SIGAA (curso e matriz já escolhidos) resolve direto", () => {
        const out = saida("ufrn_sigaa");
        expect(out.error).toBeUndefined();
        expect(out.matriz_curricular).toBe(CURRICULO_UFRN);
    });

    it("curso escolhido de outra universidade não casa; a lista oferecida é só da UFRN", () => {
        const out = saida("ufrn_escolhe_curso_da_unb");
        expect(out.error).toBe("Curso não encontrado");
        expect(matrizesDisponiveis(out)).toEqual([CURRICULO_UFRN]);
    });

    it("código de currículo da UnB não resolve para o aluno da UFRN", () => {
        const out = saida("ufrn_codigo_do_curriculo_da_unb");
        expect(out.error).toBe("Curso não encontrado");
        expect(matrizesDisponiveis(out)).toEqual([CURRICULO_UFRN]);
    });

    it("sem curso no histórico, cada aluno vê só os cursos da sua universidade", () => {
        expect(matrizesDisponiveis(saida("ufrn_sem_curso"))).toEqual([CURRICULO_UFRN]);
        expect(matrizesDisponiveis(saida("unb_sem_curso"))).toEqual(["6360/2 - 2024.1"]);
    });
});
