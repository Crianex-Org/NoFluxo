/**
 * PTOSS-2 (FGA0314) - descreverMask desenvolvida com TDD (ciclos Red-Green-Refactor).
 */
import { slotMaskFromHorario, maskDosTurnos, descreverMask } from "../src/utils/horario_slots";

const bit = (i: number): bigint => 1n << BigInt(i);

describe("descreverMask (TDD)", () => {
    it("ciclo 1: mascara vazia descreve como string vazia", () => {
        expect(descreverMask(0n)).toBe("");
    });

    it("ciclo 2: um unico slot vira dia + turno + modulo", () => {
        expect(descreverMask(slotMaskFromHorario("2M1"))).toBe("2M1");
        expect(descreverMask(slotMaskFromHorario("7N4"))).toBe("7N4");
    });

    it("ciclo 3: modulos contiguos do mesmo dia e turno sao agrupados (2M12)", () => {
        expect(descreverMask(slotMaskFromHorario("2M12"))).toBe("2M12");
        expect(descreverMask(slotMaskFromHorario("5T34"))).toBe("5T34");
    });

    it("ciclo 4: dias com os mesmos modulos sao fundidos e blocos distintos separados por espaco", () => {
        expect(descreverMask(slotMaskFromHorario("24M12"))).toBe("24M12");
        expect(descreverMask(slotMaskFromHorario("246M12 35T34"))).toBe("246M12 35T34");
    });

    it("ciclo 5: mascara negativa e invalida e lanca RangeError", () => {
        expect(() => descreverMask(-1n)).toThrow(RangeError);
    });

    it("ciclo 6: ida e volta - cada um dos 96 slots e qualquer mascara sobrevivem a descrever -> parse", () => {
        for (let i = 0; i < 96; i++) {
            expect(slotMaskFromHorario(descreverMask(bit(i)))).toBe(bit(i));
        }
        const todas = maskDosTurnos(["M", "T", "N"]);
        expect(slotMaskFromHorario(descreverMask(todas))).toBe(todas);
        const mista = slotMaskFromHorario("246M12 35T34 7N1234");
        expect(slotMaskFromHorario(descreverMask(mista))).toBe(mista);
    });

    it("bits acima do slot 95 sao ignorados (fora do universo de horarios)", () => {
        expect(descreverMask(bit(96) | bit(0))).toBe("2M1");
    });
});
