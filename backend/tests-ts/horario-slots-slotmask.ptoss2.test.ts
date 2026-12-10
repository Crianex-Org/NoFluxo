/**
 * PTOSS-2 (FGA0314) - slotMaskFromHorario: projeto CAIXA-PRETA primeiro (particionamento de
 * equivalencia + valor limite), complemento CAIXA-BRANCA (decisoes, lacos e MC/DC).
 * Bit de cada slot: dia * 16 + offset(turno) + (modulo - 1), com offset M=0, T=5, N=12.
 */
import { slotMaskFromHorario, maskDosTurnos } from "../src/utils/horario_slots";

const bit = (i: number): bigint => 1n << BigInt(i);

describe("slotMaskFromHorario - CAIXA-PRETA (particionamento de equivalencia + valor limite)", () => {
    // Condicoes de entrada: E1 horario (vazio / sem padrao / valido), E2 dia, E3 turno, E4 modulo
    // Classes validas: V1 vazio/nulo, V2 dia 2..7, V3 turno M|T|N (qualquer caixa), V4 modulo dentro do turno
    // Classes invalidas: I1 texto sem padrao, I2 dia 1/8/0, I3 turno fora de MTN, I4 modulo 0/8, I5 modulo > max do turno

    describe("E1 - horario ausente (V1) e sem padrao (I1) -> 0n", () => {
        it.each([
            ["null", null],
            ["undefined", undefined],
            ["string vazia", ""],
            ["so espacos", "   "],
            ["texto sem padrao SIGAA (I1)", "A DEFINIR"],
        ])("%s", (_nome, entrada) => {
            expect(slotMaskFromHorario(entrada as string | null | undefined)).toBe(0n);
        });
    });

    describe("E2 - dia da semana (V2 = 2..7; I2 = fora do intervalo)", () => {
        it.each([
            ["limite inferior valido: 2 (segunda)", "2M1", bit(0)],
            ["interior: 4 (quarta)", "4M1", bit(32)],
            ["limite superior valido: 7 (sabado)", "7M1", bit(80)],
        ])("%s", (_nome, entrada, esperado) => {
            expect(slotMaskFromHorario(entrada)).toBe(esperado);
        });

        it.each([
            ["limite abaixo: dia 1 (I2)", "1M1"],
            ["limite acima: dia 8 (I2)", "8M1"],
            ["dia 0 (I2)", "0M1"],
        ])("%s -> 0n", (_nome, entrada) => {
            expect(slotMaskFromHorario(entrada)).toBe(0n);
        });
    });

    describe("E3 - turno (V3 = M|T|N; I3 = outras letras)", () => {
        it.each([
            ["manha", "2M1", bit(0)],
            ["tarde", "2T1", bit(5)],
            ["noite", "2N1", bit(12)],
            ["minusculo e normalizado", "2t1", bit(5)],
        ])("%s", (_nome, entrada, esperado) => {
            expect(slotMaskFromHorario(entrada)).toBe(esperado);
        });

        it.each([
            ["turno X (I3)", "2X1"],
            ["turno P (I3)", "2P1"],
        ])("%s -> 0n", (_nome, entrada) => {
            expect(slotMaskFromHorario(entrada)).toBe(0n);
        });
    });

    describe("E4 - modulo por turno (valor limite: M 1..5, T 1..7, N 1..4)", () => {
        it.each([
            ["M: minimo 1", "2M1", bit(0)],
            ["M: maximo 5", "2M5", bit(4)],
            ["T: minimo 1", "2T1", bit(5)],
            ["T: maximo 7", "2T7", bit(11)],
            ["N: minimo 1", "2N1", bit(12)],
            ["N: maximo 4", "2N4", bit(15)],
        ])("limite valido - %s", (_nome, entrada, esperado) => {
            expect(slotMaskFromHorario(entrada)).toBe(esperado);
        });

        it.each([
            ["M: 6 esta acima do maximo (I5)", "2M6"],
            ["M: 7 esta acima do maximo (I5)", "2M7"],
            ["T: nao existe T8, nao casa o padrao (I4)", "2T8"],
            ["N: 5 esta acima do maximo (I5)", "2N5"],
            ["modulo 0 nao casa o padrao (I4)", "2M0"],
        ])("limite invalido - %s -> 0n", (_nome, entrada) => {
            expect(slotMaskFromHorario(entrada)).toBe(0n);
        });

        it("mistura de modulos validos e invalidos preserva so os validos", () => {
            // M56: 5 valido, 6 ignorado
            expect(slotMaskFromHorario("2M56")).toBe(bit(4));
            // N345: 3 e 4 validos, 5 ignorado
            expect(slotMaskFromHorario("2N345")).toBe(bit(14) | bit(15));
        });
    });

    describe("combinacoes e formato SIGAA real", () => {
        it("varios dias e modulos no mesmo bloco: 24M12 = (seg,qua) x (M1,M2)", () => {
            expect(slotMaskFromHorario("24M12")).toBe(bit(0) | bit(1) | bit(32) | bit(33));
        });

        it("dois blocos separados por espaco: 246M12 35T34", () => {
            const esperado =
                bit(0) | bit(1) | bit(32) | bit(33) | bit(64) | bit(65) | // 2,4,6 x M1,M2
                bit(16 + 5 + 2) | bit(16 + 5 + 3) | bit(48 + 5 + 2) | bit(48 + 5 + 3); // 3,5 x T3,T4
            expect(slotMaskFromHorario("246M12 35T34")).toBe(esperado);
        });

        it("tolera espacos dentro do bloco: '2 M 12' == '2M12'", () => {
            expect(slotMaskFromHorario("2 M 12")).toBe(slotMaskFromHorario("2M12"));
        });

        it("ultimo slot possivel: 7N4 = bit 95", () => {
            expect(slotMaskFromHorario("7N4")).toBe(bit(95));
        });

        it("e idempotente para o mesmo slot repetido: 2M1 2M1 == 2M1", () => {
            expect(slotMaskFromHorario("2M1 2M1")).toBe(bit(0));
        });
    });
});

describe("slotMaskFromHorario - complemento CAIXA-BRANCA (decisoes, lacos e MC/DC)", () => {
    // Decisoes do codigo (linhas de src/utils/horario_slots.ts):
    //   D1 L25  if (!raw)                                  1 condicao
    //   D2 L31  while (match)                              1 condicao (0, 1 e N iteracoes)
    //   D3 L39  if (diaIndex === undefined)                1 condicao (defensiva)
    //   D4 L42  if (modulo < 1 || modulo > maxModulo)      2 condicoes -> MC/DC
    //
    // Tabela verdade de D4 (A = modulo < 1, B = modulo > maxModulo):
    //   caso | A | B | D4 | exemplo viavel?
    //   T1   | F | F | F  | sim  -> 2M5  (modulo 5 no turno M)
    //   T2   | F | T | T  | sim  -> 2M6  (modulo 6 no turno M)
    //   T3   | T | F | T  | NAO  -> a regex so aceita [1-7], logo modulo >= 1 sempre
    //   T4   | T | T | T  | NAO  -> idem
    // Par de independencia de B: (T1, T2). Par de independencia de A: (T1, T3) - inviavel.
    // Conclusao: MC/DC 100% e inatingivel para A; o teste documenta o par viavel de B.

    it("D1 verdadeira: entrada vazia nao entra no laco (0n)", () => {
        expect(slotMaskFromHorario("")).toBe(0n);
    });

    it("D2 com 0 iteracoes: texto nao vazio sem padrao SIGAA", () => {
        expect(slotMaskFromHorario("ENSINO A DISTANCIA")).toBe(0n);
    });

    it("D2 com 1 iteracao: um unico bloco", () => {
        expect(slotMaskFromHorario("5T7")).toBe(bit(48 + 5 + 6));
    });

    it("D2 com N iteracoes: tres blocos em turnos diferentes", () => {
        expect(slotMaskFromHorario("2M1 3T1 4N1")).toBe(bit(0) | bit(16 + 5) | bit(32 + 12));
    });

    it("D4 - par de independencia de B, caso T1 (A=F, B=F): slot e incluido", () => {
        expect(slotMaskFromHorario("2M5")).toBe(bit(4));
    });

    it("D4 - par de independencia de B, caso T2 (A=F, B=T): slot e descartado", () => {
        expect(slotMaskFromHorario("2M6")).toBe(0n);
    });

    it("D4 - B tambem independente no turno N (N4 incluido, N5 descartado)", () => {
        expect(slotMaskFromHorario("2N4")).toBe(bit(15));
        expect(slotMaskFromHorario("2N5")).toBe(0n);
    });

    it("D4 - no turno T o maximo (7) coincide com o limite da regex: B nunca e verdadeira", () => {
        // Achado estrutural: para T, "modulo > 7" nao e alcancavel via regex [1-7].
        expect(slotMaskFromHorario("2T1234567")).toBe(maskDosTurnos(["T"]) & (bit(5) | bit(6) | bit(7) | bit(8) | bit(9) | bit(10) | bit(11)));
    });

    it("lacos aninhados: produto cartesiano dias x modulos (3 dias x 3 modulos = 9 bits)", () => {
        const m = slotMaskFromHorario("246M123");
        let n = 0;
        for (let i = 0; i < 96; i++) if ((m >> BigInt(i)) & 1n) n++;
        expect(n).toBe(9);
    });

    it("regex global e recriada a cada chamada: chamadas alternadas nao vazam estado (lastIndex)", () => {
        const a = slotMaskFromHorario("246M12 35T34");
        slotMaskFromHorario("2M1");
        const b = slotMaskFromHorario("246M12 35T34");
        expect(b).toBe(a);
    });
});
