import { describe, it, expect } from 'vitest';
import {
    isString,
    isNumber,
    isBoolean,
    isObject,
    isArray,
    isNonEmptyString,
    isDadosMateria,
    isDadosFluxogramaUser,
    isUserModel,
    hasFluxogramaData,
    hasToken,
    isMateriaModel,
    isPreRequisitoModel,
    isCoRequisitoModel,
    isCursoModel,
    isMinimalCursoModel,
    isEquivalenciaModel,
    isApiError,
    isApiResponse,
    assertIsString,
    assertIsNumber,
    assertIsUserModel,
    assertIsCursoModel,
} from './guards'; // Ajuste o import para o caminho correto do seu arquivo

describe('Type Guards e Assertion Functions', () => {
    
    describe('isString', () => {
        it('deve retornar true para strings', () => {
            expect(isString('teste')).toBe(true);
        });
        it('deve retornar false para não-strings', () => {
            expect(isString(123)).toBe(false);
            expect(isString(null)).toBe(false);
        });
    });

    describe('isNumber', () => {
        it('deve retornar true para números válidos', () => {
            expect(isNumber(10)).toBe(true);
            expect(isNumber(3.14)).toBe(true);
        });
        it('deve retornar false para NaN e não-números', () => {
            expect(isNumber(NaN)).toBe(false);
            expect(isNumber('10')).toBe(false);
            expect(isNumber(null)).toBe(false);
        });
    });

    describe('isBoolean', () => {
        it('deve retornar true para booleanos', () => {
            expect(isBoolean(true)).toBe(true);
            expect(isBoolean(false)).toBe(true);
        });
        it('deve retornar false para não-booleanos', () => {
            expect(isBoolean(1)).toBe(false);
            expect(isBoolean('true')).toBe(false);
        });
    });

    describe('isObject', () => {
        it('deve retornar true para objetos literais', () => {
            expect(isObject({})).toBe(true);
            expect(isObject({ a: 1 })).toBe(true);
        });
        it('deve retornar false para null, arrays e primitivos', () => {
            expect(isObject(null)).toBe(false);
            expect(isObject([])).toBe(false);
            expect(isObject('string')).toBe(false);
        });
    });

    describe('isArray', () => {
        it('deve retornar true para arrays', () => {
            expect(isArray([])).toBe(true);
            expect(isArray([1, 2])).toBe(true);
        });
        it('deve retornar false para não-arrays', () => {
            expect(isArray({})).toBe(false);
            expect(isArray('array')).toBe(false);
        });
    });

    describe('isNonEmptyString', () => {
        it('deve retornar true para strings não vazias', () => {
            expect(isNonEmptyString('abc')).toBe(true);
        });
        it('deve retornar false para strings vazias, com espaços ou não-strings', () => {
            expect(isNonEmptyString('')).toBe(false);
            expect(isNonEmptyString('   ')).toBe(false);
            expect(isNonEmptyString(123)).toBe(false);
        });
    });

    describe('isDadosMateria', () => {
        const validDadosMateria = {
            codigoMateria: 'CIC001',
            mencao: 'MS',
            professor: 'Fulano',
            status: 'APROVADO',
        };

        it('deve retornar true para DadosMateria válido', () => {
            expect(isDadosMateria(validDadosMateria)).toBe(true);
        });
        it('deve retornar false para objetos inválidos ou propriedades incorretas', () => {
            expect(isDadosMateria(null)).toBe(false);
            expect(isDadosMateria({ ...validDadosMateria, codigoMateria: 123 })).toBe(false);
        });
    });

    describe('isDadosFluxogramaUser', () => {
        const validFluxogramaUser = {
            nomeCurso: 'Ciência da Computação',
            ira: 4.5,
            matricula: '200000000',
            horasIntegralizadas: 150,
            suspensoes: [],
            anoAtual: '2026',
            matrizCurricular: '1',
            semestreAtual: 2,
            dadosFluxograma: [],
        };

        it('deve retornar true para DadosFluxogramaUser válido (com ira número ou null)', () => {
            expect(isDadosFluxogramaUser(validFluxogramaUser)).toBe(true);
            expect(isDadosFluxogramaUser({ ...validFluxogramaUser, ira: null })).toBe(true);
        });
        it('deve retornar false para objetos inválidos', () => {
            expect(isDadosFluxogramaUser(null)).toBe(false);
            expect(isDadosFluxogramaUser({ ...validFluxogramaUser, nomeCurso: 123 })).toBe(false);
        });
    });

    describe('isUserModel', () => {
        const validUser = {
            idUser: 1,
            email: 'teste@unb.br',
            nomeCompleto: 'Usuário Teste',
        };

        it('deve retornar true para UserModel válido', () => {
            expect(isUserModel(validUser)).toBe(true);
        });
        it('deve retornar false para UserModel inválido', () => {
            expect(isUserModel(null)).toBe(false);
            expect(isUserModel({ ...validUser, idUser: '1' })).toBe(false);
        });
    });

    describe('hasFluxogramaData', () => {
        it('deve retornar true se dadosFluxograma estiver presente', () => {
            const user = { idUser: 1, email: 'a@a.com', nomeCompleto: 'A', dadosFluxograma: {} as any };
            expect(hasFluxogramaData(user)).toBe(true);
        });
        it('deve retornar false se dadosFluxograma for null ou undefined', () => {
            const userNull = { idUser: 1, email: 'a@a.com', nomeCompleto: 'A', dadosFluxograma: null as any };
            const userUndefined = { idUser: 1, email: 'a@a.com', nomeCompleto: 'A', dadosFluxograma: undefined as any };
            expect(hasFluxogramaData(userNull)).toBe(false);
            expect(hasFluxogramaData(userUndefined)).toBe(false);
        });
    });

    describe('hasToken', () => {
        it('deve retornar true se o token for uma string não vazia', () => {
            const user = { idUser: 1, email: 'a@a.com', nomeCompleto: 'A', token: 'token-abc' };
            expect(hasToken(user)).toBe(true);
        });
        it('deve retornar false se o token estiver vazio ou ausente', () => {
            const userEmpty = { idUser: 1, email: 'a@a.com', nomeCompleto: 'A', token: '' };
            expect(hasToken(userEmpty)).toBe(false);
        });
    });

    describe('isMateriaModel', () => {
        const validMateria = {
            ementa: 'Ementa...',
            idMateria: 1,
            nomeMateria: 'Calculo',
            codigoMateria: 'MAT001',
            nivel: 1,
            creditos: 6,
        };

        it('deve retornar true para MateriaModel válido', () => {
            expect(isMateriaModel(validMateria)).toBe(true);
        });
        it('deve retornar false para objeto inválido', () => {
            expect(isMateriaModel(null)).toBe(false);
            expect(isMateriaModel({ ...validMateria, creditos: '6' })).toBe(false);
        });
    });

    describe('isPreRequisitoModel', () => {
        const validPre = {
            idPreRequisito: 1,
            idMateria: 2,
            idMateriaRequisito: 1,
            codigoMateriaRequisito: 'MAT001',
            nomeMateriaRequisito: 'Calculo',
        };

        it('deve retornar true para PreRequisitoModel válido', () => {
            expect(isPreRequisitoModel(validPre)).toBe(true);
        });
        it('deve retornar false para objeto inválido', () => {
            expect(isPreRequisitoModel(null)).toBe(false);
            expect(isPreRequisitoModel({ ...validPre, idPreRequisito: '1' })).toBe(false);
        });
    });

    describe('isCoRequisitoModel', () => {
        const validCo = {
            idCoRequisito: 1,
            idMateria: 2,
            idMateriaCoRequisito: 1,
            codigoMateriaCoRequisito: 'MAT001',
            nomeMateriaCoRequisito: 'Calculo',
        };

        it('deve retornar true para CoRequisitoModel válido', () => {
            expect(isCoRequisitoModel(validCo)).toBe(true);
        });
        it('deve retornar false para objeto inválido', () => {
            expect(isCoRequisitoModel(null)).toBe(false);
            expect(isCoRequisitoModel({ ...validCo, idCoRequisito: '1' })).toBe(false);
        });
    });

    describe('isCursoModel', () => {
        const validCurso = {
            nomeCurso: 'Computação',
            matrizCurricular: '1',
            idCurso: 1,
            classificacao: 'Bacharelado',
            tipoCurso: 'Presencial',
            materias: [],
            semestres: 8,
        };

        it('deve retornar true para CursoModel válido', () => {
            expect(isCursoModel(validCurso)).toBe(true);
        });
        it('deve retornar false para objeto inválido', () => {
            expect(isCursoModel(null)).toBe(false);
            expect(isCursoModel({ ...validCurso, semestres: '8' })).toBe(false);
        });
    });

    describe('isMinimalCursoModel', () => {
        const validMinimal = {
            nomeCurso: 'Computação',
            matrizCurricular: '1',
            idCurso: 1,
            tipoCurso: 'Presencial',
            classificacao: 'Bacharelado',
        };

        it('deve retornar true para MinimalCursoModel válido', () => {
            expect(isMinimalCursoModel(validMinimal)).toBe(true);
        });
        it('deve retornar false para objeto inválido', () => {
            expect(isMinimalCursoModel(null)).toBe(false);
            expect(isMinimalCursoModel({ ...validMinimal, idCurso: '1' })).toBe(false);
        });
    });

    describe('isEquivalenciaModel', () => {
        const validEquiv = {
            idEquivalencia: 1,
            codigoMateriaOrigem: 'A',
            nomeMateriaOrigem: 'Mat A',
            codigoMateriaEquivalente: 'B',
            nomeMateriaEquivalente: 'Mat B',
            expressao: 'A ou B',
        };

        it('deve retornar true para EquivalenciaModel válido', () => {
            expect(isEquivalenciaModel(validEquiv)).toBe(true);
        });
        it('deve retornar false para objeto inválido', () => {
            expect(isEquivalenciaModel(null)).toBe(false);
            expect(isEquivalenciaModel({ ...validEquiv, idEquivalencia: '1' })).toBe(false);
        });
    });

    describe('isApiError', () => {
        it('deve retornar true para ApiError válido', () => {
            expect(isApiError({ code: 'ERR_01', message: 'Erro' })).toBe(true);
        });
        it('deve retornar false para inválidos', () => {
            expect(isApiError(null)).toBe(false);
            expect(isApiError({ code: 123, message: 'Erro' })).toBe(false);
        });
    });

    describe('isApiResponse', () => {
        it('deve retornar true para ApiResponse válido', () => {
            expect(isApiResponse({ success: true, data: {} })).toBe(true);
        });
        it('deve retornar false para inválidos', () => {
            expect(isApiResponse(null)).toBe(false);
            expect(isApiResponse({ success: 'true' })).toBe(false);
        });
    });

    describe('assertIsString', () => {
        it('não deve lançar erro se for string', () => {
            expect(() => assertIsString('teste')).not.toThrow();
        });
        it('deve lançar TypeError se não for string', () => {
            expect(() => assertIsString(123)).toThrow(TypeError);
        });
    });

    describe('assertIsNumber', () => {
        it('não deve lançar erro se for número', () => {
            expect(() => assertIsNumber(123)).not.toThrow();
        });
        it('deve lançar TypeError se não for número', () => {
            expect(() => assertIsNumber('123')).toThrow(TypeError);
        });
    });

    describe('assertIsUserModel', () => {
        const validUser = { idUser: 1, email: 'a@a.com', nomeCompleto: 'A' };
        it('não deve lançar erro se for UserModel', () => {
            expect(() => assertIsUserModel(validUser)).not.toThrow();
        });
        it('deve lançar TypeError se não for UserModel', () => {
            expect(() => assertIsUserModel(null)).toThrow(TypeError);
        });
    });

    describe('assertIsCursoModel', () => {
        const validCurso = {
            nomeCurso: 'Computação',
            matrizCurricular: '1',
            idCurso: 1,
            classificacao: 'Bacharelado',
            tipoCurso: 'Presencial',
            materias: [],
            semestres: 8,
        };
        it('deve passar se for CursoModel válido', () => {
            expect(() => assertIsCursoModel(validCurso)).not.toThrow();
        });
        it('deve lançar TypeError se não for CursoModel', () => {
            expect(() => assertIsCursoModel(null)).toThrow(TypeError);
        });
    });
});