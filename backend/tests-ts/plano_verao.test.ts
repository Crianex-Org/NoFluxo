import { gerarPlanoCompletov2, periodoVerao } from "../src/services/plano_formatura.service";
import type { MateriaInput } from "../src/types/planejamento";

const mat = (codigo: string, extra: Partial<MateriaInput> = {}): MateriaInput => ({
    codigo, nome: codigo, creditos: 4, carga_horaria: 60, nivel: 1, obrigatoria: true, ...extra,
});
const preReq = (codigo: string) => ({ operador: "OU", condicoes: [codigo] });
const zero = { total: 0, obrigatoria: 0, optativa: 0, complementar: 0 };
const matr = JSON.stringify({ dados_fluxograma: [[{ codigo: "MAT0001", status: "MATR", ano_periodo: "2026.2" }]] });

function gerar(materias: MateriaInput[], ofertados: string[], fluxograma: string | null = matr, ativo = "2026.2") {
    return gerarPlanoCompletov2("u", "c", 3, zero, zero, fluxograma, materias,
        { limiteCreditos: 8, objetivo: "equilibrado", trabalha: false },
        undefined, ativo, { periodo: "2026.4", codigos: new Set(ofertados) });
}
const codigos = (s: { materias: unknown[] }) => (s.materias as { codigo: string }[]).map((m) => m.codigo).sort();

describe("plano de formatura com verão", () => {
    it("usa em janeiro o verão do ano anterior (horário de Brasília)", () => {
        expect(periodoVerao(new Date("2026-12-04T12:00:00Z"))).toBe("2026.4");
        expect(periodoVerao(new Date("2027-01-10T12:00:00Z"))).toBe("2026.4");
        expect(periodoVerao(new Date("2027-01-01T01:00:00Z"))).toBe("2026.4");
        expect(periodoVerao(new Date("2027-02-10T12:00:00Z"))).toBe("2027.4");
    });

    it("põe até 2 matérias ofertadas numa coluna antes do .1 e adianta a formatura", () => {
        const materias = ["A", "B", "C", "D", "E", "F"].map((c) => mat(c));
        const sem = gerar(materias, []);
        const com = gerar(materias, ["A", "B", "C"]);

        expect(sem.plano.some((s) => s.tipo === "verao")).toBe(false);
        expect(com.plano[0]).toMatchObject({ tipo: "verao", semestre: "2026.4", indice: -1, creditos: 8 });
        expect(codigos(com.plano[0])).toEqual(["A", "B"]);
        expect(com.plano[1]).toMatchObject({ indice: 0, semestre: "2027.1" });
        expect(com.semestresRestantes).toBe(sem.semestresRestantes - 1);
        expect(com.formaturaEstimada).toBe("2027.2");
    });

    it("sem matrícula em curso, o verão fica entre o .2 e o .1", () => {
        const plano = gerar(["A", "B", "C", "D"].map((c) => mat(c)), ["C", "D"], null).plano;
        expect(plano.map((s) => s.semestre)).toEqual(["2026.2", "2026.4"]);
    });

    it("respeita pré-requisito e libera o dependente depois do verão", () => {
        const materias = [mat("A"), mat("B", { preRequisitos: preReq("A") })];
        const plano = gerar(materias, ["A", "B"]).plano;
        expect(codigos(plano[0])).toEqual(["A"]);
        expect(codigos(plano[1])).toEqual(["B"]);
    });

    it("deixa de fora matéria sem turma, estágio e co-requisito sem oferta", () => {
        const materias = [
            mat("A", { coRequisitos: preReq("B") }),
            mat("B"),
            mat("E", { nome: "Estágio Supervisionado" }),
        ];
        const plano = gerar(materias, ["A", "E"]).plano;
        expect(plano.some((s) => s.tipo === "verao")).toBe(false);
    });
});

describe("verão com base no período letivo de férias (dez/2026 → 2027.1)", () => {
    it("MATR de 2026.2 encerrado e base 2027.1: verão 2026.4 antes do 2027.1", () => {
        const plano = gerar(["A", "B", "C", "D"].map((c) => mat(c)), ["C", "D"], matr, "2027.1").plano;
        expect(plano[0]).toMatchObject({ tipo: "verao", semestre: "2026.4" });
        expect(plano[1]).toMatchObject({ indice: 0, semestre: "2027.1" });
    });

    it("sem MATR e base 2027.1: verão 2026.4 antes do 2027.1", () => {
        const plano = gerar(["A", "B", "C", "D"].map((c) => mat(c)), ["C", "D"], null, "2027.1").plano;
        expect(plano.map((s) => s.semestre)).toEqual(["2026.4", "2027.1"]);
    });

    describe("verão cadastrado no calendário (doCalendario)", () => {
        const gerarCal = (materias: MateriaInput[], ofertados: string[], fluxograma: string | null = matr) =>
            gerarPlanoCompletov2("u", "c", 3, zero, zero, fluxograma, materias,
                { limiteCreditos: 8, objetivo: "equilibrado", trabalha: false },
                undefined, "2026.2", { periodo: "2026.4", codigos: new Set(ofertados), doCalendario: true });

        it("sem nenhuma matéria do aluno ofertada, a coluna do verão aparece vazia", () => {
            const r = gerarCal(["A", "B", "C"].map((c) => mat(c)), []);
            const verao = r.plano.find((s) => s.tipo === "verao");
            expect(verao).toMatchObject({ semestre: "2026.4", indice: -1, creditos: 0, materias: [] });
            // coluna vazia não adianta a formatura nem conta como semestre
            expect(r.formaturaEstimada).not.toBe("2026.4");
            expect(r.plano.filter((s) => s.tipo !== "verao").length).toBe(r.semestresRestantes);
        });

        it("com oferta, aloca como antes", () => {
            const r = gerarCal(["A", "B", "C", "D"].map((c) => mat(c)), ["A", "B"]);
            expect(codigos(r.plano[0])).toEqual(["A", "B"]);
        });

        it("fora do calendário (sem doCalendario) e sem oferta: sem coluna, como antes", () => {
            expect(gerar(["A", "B"].map((c) => mat(c)), []).plano.some((s) => s.tipo === "verao")).toBe(false);
        });
    });
});
