/// <reference types="jest" />
import { sanitizarTermosBusca } from "../src/services/chat/actuators/optativas_actuator";

describe("TDD - sanitizarTermosBusca", () => {
    describe("Ciclo 1: Limpeza de espaços e descarte de termos curtos/vazios", () => {
        it("remove espaços nas bordas e descarta termos com menos de 2 caracteres", () => {
            const entrada = ["  cálculo  ", "", "   ", "a", "álgebra linear"];
            const resultado = sanitizarTermosBusca(entrada);
            expect(resultado).toEqual(["cálculo", "álgebra linear"]);
        });
    });

    describe("Ciclo 2: Deduplicação de termos (case-insensitive)", () => {
        it("remove termos duplicados ignorando diferenças de maiúsculas e minúsculas", () => {
            const entrada = ["Cálculo", "cálculo", "ÁLGEBRA", "álgebra", "Física"];
            const resultado = sanitizarTermosBusca(entrada);
            expect(resultado).toEqual(["Cálculo", "ÁLGEBRA", "Física"]);
        });
    });

    describe("Ciclo 3: Limite máximo de termos (AVL - 4 termos)", () => {
        it("limita a lista aos 4 primeiros termos válidos quando houver excedente", () => {
            const entrada = ["termo1", "termo2", "termo3", "termo4", "termo5", "termo6"];
            const resultado = sanitizarTermosBusca(entrada);
            expect(resultado).toEqual(["termo1", "termo2", "termo3", "termo4"]);
        });
    });
});
