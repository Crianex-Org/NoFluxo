import { describe, it, expect } from 'vitest';
import {
	calcularIra,
	gerarPassoAPassoTex,
	iraAcumuladoPorPeriodo,
	proximoPeriodo,
	seDoPeriodo,
	type RegistroIra
} from './ira-simulador';

const reg = (codigo: string, anoPeriodo: string, mencao: string, creditos = 4): RegistroIra => ({
	codigo,
	anoPeriodo,
	mencao,
	creditos
});

describe('seDoPeriodo (Resolução CEG 0001/2020)', () => {
	it('conta semestres a partir do ingresso, com teto 6', () => {
		expect(seDoPeriodo('2023.1', '2023.1')).toBe(1);
		expect(seDoPeriodo('2023.2', '2023.1')).toBe(2);
		expect(seDoPeriodo('2025.2', '2023.1')).toBe(6);
		expect(seDoPeriodo('2030.1', '2023.1')).toBe(6);
		expect(seDoPeriodo('2023.1', '2022.2')).toBe(2);
	});

	it('verão segue a aritmética do SIGAA (2023.4 de quem entrou em 2023.1 vale 4)', () => {
		expect(seDoPeriodo('2023.4', '2023.1')).toBe(4);
	});
});

describe('proximoPeriodo', () => {
	it('avança só entre períodos regulares', () => {
		expect(proximoPeriodo('2025.1')).toBe('2025.2');
		expect(proximoPeriodo('2025.2')).toBe('2026.1');
	});
});

describe('calcularIra', () => {
	it('fecha com o cálculo à mão', () => {
		// 5·4·1 + 2·2·2 + 4·4·6 = 124 ; 4·1 + 2·2 + 4·6 = 32
		const r = calcularIra([
			reg('AAA0001', '2023.1', 'SS', 4),
			reg('AAA0002', '2023.2', 'MI', 2),
			reg('AAA0003', '2026.1', 'MS', 4)
		]);
		expect(r).not.toBeNull();
		expect(r!.somaNumerador).toBe(124);
		expect(r!.somaDenominador).toBe(32);
		expect(r!.ira).toBeCloseTo(3.875, 10);
		expect(r!.termos.map((t) => t.se)).toEqual([1, 2, 6]);
	});

	it('SR entra com peso 0 e puxa o IRA para baixo', () => {
		const r = calcularIra([reg('A', '2023.1', 'SS'), reg('B', '2023.1', 'SR')]);
		expect(r!.ira).toBeCloseTo(2.5, 10);
	});

	it('ignora quem não tem menção válida (trancamento, matrícula em curso)', () => {
		const r = calcularIra([reg('A', '2023.1', 'MM'), reg('B', '2023.1', '-'), reg('C', '2023.1', '')]);
		expect(r!.termos).toHaveLength(1);
		expect(r!.ira).toBe(3);
	});

	it('usa o período de ingresso informado como base do Se', () => {
		const r = calcularIra([reg('A', '2023.2', 'SS')], { primeiroPeriodo: '2023.1' });
		expect(r!.termos[0].se).toBe(2);
	});

	it('devolve null sem nenhuma disciplina com menção', () => {
		expect(calcularIra([])).toBeNull();
		expect(calcularIra([reg('A', '2023.1', '-')])).toBeNull();
	});
});

describe('iraAcumuladoPorPeriodo', () => {
	it('acumula semestre a semestre', () => {
		const m = iraAcumuladoPorPeriodo([reg('A', '2023.1', 'SS'), reg('B', '2023.2', 'MI')]);
		expect(m.get('2023.1')).toBe(5);
		// (20 + 2·4·2) / (4 + 8) = 36/12
		expect(m.get('2023.2')).toBe(3);
	});
});

describe('gerarPassoAPassoTex', () => {
	it('mostra fórmula, uma linha por disciplina, somas e resultado com vírgula', () => {
		const r = calcularIra([reg('AAA0001', '2023.1', 'SS', 4), reg('AAA0002', '2023.2', 'MI', 2)])!;
		const [formula, tabela, resultado] = gerarPassoAPassoTex(r);
		expect(formula).toContain('\\dfrac');
		expect(tabela).toContain('\\text{AAA0001}');
		expect(tabela).toContain('\\text{AAA0002}');
		expect(resultado).toContain('\\dfrac{28}{8}');
		expect(resultado).toContain('3{,}5');
		// IRA final sempre com 4 casas, sem arredondar.
		expect(resultado).toContain('\\boxed{3{,}5000}');
	});
});
