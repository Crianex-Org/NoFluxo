/**
 * Paridade backend x frontend: os cenários de fixtures/modulo-livre-paridade.json
 * também rodam em frontend/src/lib/stores/fluxograma.store.moduloLivre.test.ts.
 */
import cenarios from "./fixtures/modulo-livre-paridade.json";
import { calcularModuloLivre, integralizadasDe } from "../src/services/agente/modulo_livre_cursado";

describe("paridade de módulo livre (backend)", () => {
    test.each(cenarios as any[])("$nome", (c) => {
        const disciplinas = c.historico.map(([codigo, status, codigo_equivalente]: string[]) => ({
            codigo,
            status,
            codigo_equivalente,
            carga_horaria: 60,
        }));
        const daMatriz = [...c.obrigatorias, ...c.optativas];
        const r = calcularModuloLivre(
            integralizadasDe(disciplinas),
            new Set(daMatriz),
            // No backend o recorte por origem é feito na consulta (.in id_materia da matriz).
            c.equivalencias.filter((e: any[]) => daMatriz.includes(e[0])).map((e: any[]) => e[1]),
            new Map()
        );
        expect(r.disciplinas.map((d) => d.codigo).sort()).toEqual(c.moduloLivre);
    });
});
