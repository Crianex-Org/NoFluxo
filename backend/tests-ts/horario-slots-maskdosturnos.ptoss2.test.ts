/**
 * PTOSS-2 (FGA0314) - maskDosTurnos: projeto CAIXA-BRANCA primeiro (decisoes e condicoes),
 * complemento CAIXA-PRETA (propriedades da especificacao).
 */
import { slotMaskFromHorario, maskDosTurnos, type Turno } from "../src/utils/horario_slots";

const bit = (i: number): bigint => 1n << BigInt(i);

describe("maskDosTurnos - projeto CAIXA-BRANCA primeiro", () => {
    // Tabela de decisoes e condicoes (nenhuma decisao composta -> cobertura de decisao/branch; sem MC/DC):
    //   D1 L59  if (set.size === 0)        T / F
    //   D2 L63  if (!set.has(turno))       T / F, avaliada 6 dias x 3 turnos
    //   L61     for dia 0..5               6 iteracoes
    //   L64     for m < TURNO_MAX_MODULO   5 (M), 7 (T), 4 (N) iteracoes
    //
    // Caso | entrada     | D1 | D2 (M,T,N)  | resultado esperado
    //  W1  | []          | T  | -           | 0n
    //  W2  | ["M"]       | F  | F, T, T     | 30 bits (5 modulos x 6 dias)
    //  W3  | ["T"]       | F  | T, F, T     | 42 bits (7 x 6)
    //  W4  | ["N"]       | F  | T, T, F     | 24 bits (4 x 6)
    //  W5  | ["M","T","N"]| F | F, F, F     | 96 bits = (1n << 96n) - 1n
    const popcount = (m: bigint): number => {
        let n = 0;
        for (; m > 0n; m >>= 1n) if (m & 1n) n++;
        return n;
    };

    it("W1 (D1=T): conjunto vazio retorna 0n", () => {
        expect(maskDosTurnos([])).toBe(0n);
    });

    it("W2 (D1=F, D2=F so em M): manha ocupa 5 bits em cada um dos 6 dias", () => {
        const m = maskDosTurnos(["M"]);
        expect(popcount(m)).toBe(30);
        for (let dia = 0; dia < 6; dia++) expect(m & (0b11111n << BigInt(dia * 16))).toBe(0b11111n << BigInt(dia * 16));
    });

    it("W3 (D2=F so em T): tarde ocupa 7 bits (offsets 5..11) por dia", () => {
        const m = maskDosTurnos(["T"]);
        expect(popcount(m)).toBe(42);
        expect(m & 0xffffn).toBe(0b111_1111n << 5n);
    });

    it("W4 (D2=F so em N): noite ocupa 4 bits (offsets 12..15) por dia", () => {
        const m = maskDosTurnos(["N"]);
        expect(popcount(m)).toBe(24);
        expect(m & 0xffffn).toBe(0b1111n << 12n);
    });

    it("W5 (D2=F nos tres): todos os turnos geram 96 bits setados", () => {
        expect(maskDosTurnos(["M", "T", "N"])).toBe((1n << 96n) - 1n);
    });

    // Complemento CAIXA-PRETA: a especificacao ("mascara dos turnos informados") exige
    // propriedades que a analise estrutural, sozinha, nao verifica.
    describe("complemento caixa-preta (classes de equivalencia da entrada)", () => {
        it("duplicatas nao alteram o resultado", () => {
            expect(maskDosTurnos(["M", "M", "M"])).toBe(maskDosTurnos(["M"]));
        });

        it("a ordem dos turnos nao importa", () => {
            expect(maskDosTurnos(["N", "M", "T"])).toBe(maskDosTurnos(["T", "N", "M"]));
        });

        it("aceita qualquer Iterable (Set e generator), nao so array", () => {
            function* gen(): Generator<Turno> {
                yield "M";
                yield "N";
            }
            expect(maskDosTurnos(new Set<Turno>(["M", "N"]))).toBe(maskDosTurnos(["M", "N"]));
            expect(maskDosTurnos(gen())).toBe(maskDosTurnos(["M", "N"]));
        });

        it("turnos distintos geram mascaras disjuntas e a uniao e a soma", () => {
            const m = maskDosTurnos(["M"]);
            const t = maskDosTurnos(["T"]);
            const n = maskDosTurnos(["N"]);
            expect(m & t).toBe(0n);
            expect(t & n).toBe(0n);
            expect(m & n).toBe(0n);
            expect(maskDosTurnos(["M", "T"])).toBe(m | t);
        });

        it("valor limite: nunca seta bit acima de 95 (96 slots no total)", () => {
            expect(maskDosTurnos(["M", "T", "N"]) >> 96n).toBe(0n);
        });

        it("consistente com slotMaskFromHorario: todos os dias, todos os modulos da manha", () => {
            expect(maskDosTurnos(["M"])).toBe(slotMaskFromHorario("234567M12345"));
        });

        it("valor invalido em runtime (turno fora de M|T|N) e ignorado, sem lancar", () => {
            expect(maskDosTurnos(["X" as Turno])).toBe(0n);
            expect(maskDosTurnos(["X" as Turno, "N"])).toBe(maskDosTurnos(["N"]));
        });
    });
});
