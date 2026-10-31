import { describe, it, expect } from 'vitest';
import { isDadosFluxogramaUser } from './guards';

describe('isDadosFluxogramaUser', () => {
  const dadosValidosExemplo = {
    nomeCurso: 'Engenharia de Software',
    ira: 4.85,
    matricula: '190000000',
    horasIntegralizadas: 1200,
    suspensoes: [],
    anoAtual: '2026',
    matrizCurricular: '2023',
    semestreAtual: 5,
    dadosFluxograma: [],
  };

  const criarDadosCom = (alteracoes: Record<string, unknown>) => ({
    ...dadosValidosExemplo,
    ...alteracoes,
  });

  // =========================================================================
  // TESTES ESTRUTURAIS DE CAIXA-BRANCA (MC/DC)
  // =========================================================================
  describe('Parte I: Testes de Caixa-Branca (Cobertura MC/DC)', () => {
    it('deve aceitar um objeto válido de estudante calouro com IRA nulo (CT-CB01 / L01)', () => {
      const entrada = criarDadosCom({ ira: null });
      expect(isDadosFluxogramaUser(entrada)).toBe(true);
    });

    it('deve aceitar um objeto válido com IRA numérico preenchido (CT-CB02 / L02)', () => {
      const entrada = criarDadosCom({ ira: 8.5 });
      expect(isDadosFluxogramaUser(entrada)).toBe(true);
    });

    it('deve rejeitar entradas que não sejam objetos (CT-CB03 / L03)', () => {
      expect(isDadosFluxogramaUser(null)).toBe(false);
    });

    it('deve rejeitar quando nomeCurso não for uma string (CT-CB04 / L04)', () => {
      expect(isDadosFluxogramaUser(criarDadosCom({ nomeCurso: 123 }))).toBe(false);
    });

    it('deve rejeitar quando o IRA for inválido (nem null, nem número) (CT-CB05 / L05)', () => {
      expect(isDadosFluxogramaUser(criarDadosCom({ ira: 'invalido' }))).toBe(false);
    });

    it('deve rejeitar quando a matrícula não for uma string (CT-CB06 / L06)', () => {
      expect(isDadosFluxogramaUser(criarDadosCom({ matricula: 190000000 }))).toBe(false);
    });

    it('deve rejeitar quando horasIntegralizadas não for um número (CT-CB07 / L07)', () => {
      expect(isDadosFluxogramaUser(criarDadosCom({ horasIntegralizadas: '100' }))).toBe(false);
    });

    it('deve rejeitar quando suspensoes não for uma lista (CT-CB08 / L08)', () => {
      expect(isDadosFluxogramaUser(criarDadosCom({ suspensoes: 'nenhuma' }))).toBe(false);
    });

    it('deve rejeitar quando anoAtual não for uma string (CT-CB09 / L09)', () => {
      expect(isDadosFluxogramaUser(criarDadosCom({ anoAtual: 2026 }))).toBe(false);
    });

    it('deve rejeitar quando matrizCurricular não for uma string (CT-CB10 / L10)', () => {
      expect(isDadosFluxogramaUser(criarDadosCom({ matrizCurricular: 2023 }))).toBe(false);
    });

    it('deve rejeitar quando semestreAtual não for um número (CT-CB11 / L11)', () => {
      expect(isDadosFluxogramaUser(criarDadosCom({ semestreAtual: '5' }))).toBe(false);
    });

    it('deve rejeitar quando dadosFluxograma não for uma lista (CT-CB12 / L12)', () => {
      expect(isDadosFluxogramaUser(criarDadosCom({ dadosFluxograma: {} }))).toBe(false);
    });
  });

  // =========================================================================
  // TESTES FUNCIONAIS DE CAIXA-PRETA (CLASSES DE EQUIVALÊNCIA)
  // =========================================================================
  describe('Parte II: Testes de Caixa-Preta (Regras e Fronteiras)', () => {
    describe('Cenários de Sucesso (Caminho Feliz e Limites Válidos)', () => {
      it('deve validar um objeto totalmente preenchido (CP-01)', () => {
        expect(isDadosFluxogramaUser(dadosValidosExemplo)).toBe(true);
      });

      it('deve validar estudante sem histórico de IRA (calouro) (CP-02)', () => {
        expect(isDadosFluxogramaUser(criarDadosCom({ ira: null }))).toBe(true);
      });

      it('deve aceitar nome do curso como string vazia no limite (CP-03)', () => {
        expect(isDadosFluxogramaUser(criarDadosCom({ nomeCurso: '' }))).toBe(true);
      });

      it('deve aceitar IRA no limite inferior válido de 0.0 (CP-20)', () => {
        expect(isDadosFluxogramaUser(criarDadosCom({ ira: 0 }))).toBe(true);
      });

      it('deve aceitar IRA no limite superior válido de 10.0 (CP-21)', () => {
        expect(isDadosFluxogramaUser(criarDadosCom({ ira: 10 }))).toBe(true);
      });

      it('deve aceitar 0 horas integralizadas no limite inferior (CP-23)', () => {
        expect(isDadosFluxogramaUser(criarDadosCom({ horasIntegralizadas: 0 }))).toBe(true);
      });

      it('deve aceitar semestre 0 no limite da representação numérica (CP-24)', () => {
        expect(isDadosFluxogramaUser(criarDadosCom({ semestreAtual: 0 }))).toBe(true);
      });
    });

    describe('Validação de Tipos de Entrada Globais', () => {
      it('deve recusar entrada com valor null (CP-04)', () => {
        expect(isDadosFluxogramaUser(null)).toBe(false);
      });

      it('deve recusar entrada quando for recebido um Array em vez de Objeto (CP-05)', () => {
        expect(isDadosFluxogramaUser([])).toBe(false);
      });

      it('deve recusar entrada do tipo string (CP-06)', () => {
        expect(isDadosFluxogramaUser('fluxograma')).toBe(false);
      });

      it('deve recusar entrada do tipo number (CP-07)', () => {
        expect(isDadosFluxogramaUser(42)).toBe(false);
      });

      it('deve recusar entrada do tipo boolean (CP-08)', () => {
        expect(isDadosFluxogramaUser(true)).toBe(false);
      });

      it('deve recusar entrada quando for undefined (CP-09)', () => {
        expect(isDadosFluxogramaUser(undefined)).toBe(false);
      });
    });

    describe('Validação de Propriedades Individuais Incorretas', () => {
      it('deve falhar se nomeCurso for numérico (CP-10)', () => {
        expect(isDadosFluxogramaUser(criarDadosCom({ nomeCurso: 100 }))).toBe(false);
      });

      it('deve falhar se o IRA for fornecido como string numérica (CP-11)', () => {
        expect(isDadosFluxogramaUser(criarDadosCom({ ira: '8.5' }))).toBe(false);
      });

      it('deve falhar se o IRA for um valor NaN (CP-12)', () => {
        expect(isDadosFluxogramaUser(criarDadosCom({ ira: NaN }))).toBe(false);
      });

      it('deve falhar se o campo IRA for omitido/undefined (CP-22)', () => {
        expect(isDadosFluxogramaUser(criarDadosCom({ ira: undefined }))).toBe(false);
      });

      it('deve falhar se a matrícula for enviada como número (CP-13)', () => {
        expect(isDadosFluxogramaUser(criarDadosCom({ matricula: 200000000 }))).toBe(false);
      });

      it('deve falhar se horasIntegralizadas for uma string (CP-14)', () => {
        expect(isDadosFluxogramaUser(criarDadosCom({ horasIntegralizadas: '1200' }))).toBe(false);
      });

      it('deve falhar se a lista de suspensões for null (CP-15)', () => {
        expect(isDadosFluxogramaUser(criarDadosCom({ suspensoes: null }))).toBe(false);
      });

      it('deve falhar se anoAtual for numérico (CP-16)', () => {
        expect(isDadosFluxogramaUser(criarDadosCom({ anoAtual: 2026 }))).toBe(false);
      });

      it('deve falhar se matrizCurricular for numérica (CP-17)', () => {
        expect(isDadosFluxogramaUser(criarDadosCom({ matrizCurricular: 2023 }))).toBe(false);
      });

      it('deve falhar se semestreAtual for fornecido como string (CP-18)', () => {
        expect(isDadosFluxogramaUser(criarDadosCom({ semestreAtual: '6' }))).toBe(false);
      });

      it('deve falhar se dadosFluxograma for null (CP-19)', () => {
        expect(isDadosFluxogramaUser(criarDadosCom({ dadosFluxograma: null }))).toBe(false);
      });
    });

    describe('Testes de Caracterização de Runtime (Comportamento Atual do Type Guard)', () => {
      it('permite valores de IRA negativos por ser apenas uma checagem de tipo (CP-25)', () => {
        expect(isDadosFluxogramaUser(criarDadosCom({ ira: -1 }))).toBe(true);
      });

      it('permite valores de IRA acima de 10.0 por falta de validação de domínio (CP-26)', () => {
        expect(isDadosFluxogramaUser(criarDadosCom({ ira: 11 }))).toBe(true);
      });

      it('permite o valor Infinity para o IRA (CP-27)', () => {
        expect(isDadosFluxogramaUser(criarDadosCom({ ira: Infinity }))).toBe(true);
      });

      it('permite horas integralizadas com valores negativos (CP-28a)', () => {
        expect(isDadosFluxogramaUser(criarDadosCom({ horasIntegralizadas: -5 }))).toBe(true);
      });

      it('permite horas integralizadas com números fracionários (CP-28b)', () => {
        expect(isDadosFluxogramaUser(criarDadosCom({ horasIntegralizadas: 10.5 }))).toBe(true);
      });

      it('aceita arrays de fluxograma com itens internos malformatados (CP-28c)', () => {
        const entrada = criarDadosCom({ dadosFluxograma: [1, 'invalido', null] });
        expect(isDadosFluxogramaUser(entrada)).toBe(true);
      });

      it('aceita arrays de suspensões com elementos malformatados (CP-28d)', () => {
        const entrada = criarDadosCom({ suspensoes: [null, 42] });
        expect(isDadosFluxogramaUser(entrada)).toBe(true);
      });
    });
  });
});