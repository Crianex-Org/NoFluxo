import { describe, expect, it } from 'vitest';
import { sanitizeMatriculaFromFilename } from './pdfExtractor';

const nulo = null as unknown as string;

describe('sanitizeMatriculaFromFilename — caixa-preta (partição de equivalência e valor limite)', () => {
	it.each([
		{
			id: 1,
			caso: 'matrícula com o mínimo de 8 números',
			entrada: '12345678',
			esperado: '12345678'
		},
		{
			id: 2,
			caso: 'matrícula com o máximo de 12 números',
			entrada: '123456789012',
			esperado: '123456789012'
		},
		{
			id: 3,
			caso: 'histórico baixado duas vezes',
			entrada: '123456789 (2)',
			esperado: '123456789'
		},
		{
			id: 4,
			caso: 'cópia com "Cópia" em maiúscula',
			entrada: '12345678901 - Cópia',
			esperado: '12345678901'
		},
		{
			id: 5,
			caso: 'cópia baixada de novo',
			entrada: '231026330 - copia (1)',
			esperado: '231026330'
		},
		{
			id: 6,
			caso: 'parênteses colado e com 2 algarismos',
			entrada: '231026330(10)',
			esperado: '231026330'
		},
		{
			id: 7,
			caso: 'matrícula com letras na frente',
			entrada: 'mat231026330',
			esperado: '231026330'
		},
		{
			id: 8,
			caso: 'baixado duas vezes e depois copiado',
			entrada: '231026330 (2) - cópia',
			esperado: '231026330'
		},
		{
			id: 9,
			caso: 'nome do aluno no final',
			entrada: '231026330 (6) - Fulano',
			esperado: '231026330'
		},
		{ id: 10, caso: 'matrícula vazia', entrada: '', esperado: '' },
		{ id: 11, caso: 'matrícula nula', entrada: nulo, esperado: nulo },
		{
			id: 12,
			caso: 'matrícula que já veio como desconhecida',
			entrada: 'desconhecida',
			esperado: 'desconhecida'
		},
		{ id: 13, caso: 'nome que só tem o final de cópia', entrada: ' (2)', esperado: ' (2)' },
		{ id: 14, caso: '7 números, curto demais', entrada: '1234567 (2)', esperado: '1234567' },
		{
			id: 15,
			caso: '13 números, longo demais',
			entrada: '1234567890123',
			esperado: '1234567890123'
		},
		{ id: 16, caso: 'nome sem nenhum número', entrada: 'abc - cópia', esperado: 'abc' }
	])('caso $id: $caso ($entrada)', ({ entrada, esperado }) => {
		expect(sanitizeMatriculaFromFilename(entrada)).toBe(esperado);
	});
});

describe('sanitizeMatriculaFromFilename — caixa-branca (MC/DC)', () => {
	// Menor conjunto com 100% de MC/DC. Pares de independência:
	// C1: CT1 x CT3 | C2: CT2 x CT3 | C3: CT3 x CT5 | C4: CT3 x CT4 | C5: CT4 x CT5.
	// As entradas de D274 têm letras: com só números, os dois lados da decisão
	// devolvem a mesma string e o teste não veria o desvio errado.
	it.each([
		{ ct: 1, nome: 'Matrícula nula', cobertura: 'D269-VF', entrada: nulo, esperado: nulo },
		{
			ct: 2,
			nome: 'Matrícula já veio como desconhecida',
			cobertura: 'D269-FV',
			entrada: 'desconhecida',
			esperado: 'desconhecida'
		},
		{
			ct: 3,
			nome: 'Letras e 8 números (no mínimo)',
			cobertura: 'D269-FF, D274-VV',
			entrada: 'mat12345678',
			esperado: '12345678'
		},
		{
			ct: 4,
			nome: 'Letras e 13 números (acima do máximo)',
			cobertura: 'D274-VF, D276-V',
			entrada: 'mat1234567890123 (2)',
			esperado: 'mat1234567890123'
		},
		{
			ct: 5,
			nome: 'Nome que só tem o final de cópia',
			cobertura: 'D274-FV, D276-F',
			entrada: ' (2)',
			esperado: ' (2)'
		}
	])('CT$ct: $nome [$cobertura]', ({ entrada, esperado }) => {
		expect(sanitizeMatriculaFromFilename(entrada)).toBe(esperado);
	});

	// Complementares (caixa-preta): o MC/DC acima testa Qd = 0, 8 e 13. Os limites
	// 7 e 12 vêm da análise do valor limite.
	it.each([
		{
			ct: 6,
			nome: 'Letras e 7 números (abaixo do mínimo)',
			cobertura: 'D274-FV',
			entrada: 'mat1234567 (2)',
			esperado: 'mat1234567'
		},
		{
			ct: 7,
			nome: 'Letras e 12 números (no máximo)',
			cobertura: 'D274-VV',
			entrada: 'mat123456789012',
			esperado: '123456789012'
		}
	])('CT$ct: $nome [$cobertura]', ({ entrada, esperado }) => {
		expect(sanitizeMatriculaFromFilename(entrada)).toBe(esperado);
	});
});
