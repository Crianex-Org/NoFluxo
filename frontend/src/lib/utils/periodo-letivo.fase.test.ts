import { describe, it, expect } from 'vitest';
import {
	rotuloFase,
	resumoJanelas,
	normalizarIso,
	normalizarJanelas,
	normalizarDataPura,
	normalizarOrigemFase,
	normalizarVerao,
	type JanelasPeriodo
} from './periodo-letivo';

const SEM: JanelasPeriodo = { matricula: null, rematricula: null, matriculaExtraordinaria: null };
const JANELAS: JanelasPeriodo = {
	matricula: { inicio: '2027-02-24T08:00:00-03:00', fim: '2027-03-01T23:59:00-03:00' },
	rematricula: { inicio: '2027-03-05T08:00:00-03:00', fim: '2027-03-08T18:00:00-03:00' },
	matriculaExtraordinaria: { inicio: '2027-03-10T08:00:00-03:00', fim: '2027-03-15T18:00:00-03:00' }
};
const AGORA = new Date('2027-01-10T12:00:00-03:00');

describe('rotuloFase', () => {
	it('férias com data de início conhecida', () => {
		expect(
			rotuloFase({ fase: 'ferias', periodo: '2027.1', dataInicio: '2027-03-15' })
		).toBe('Período sem aulas — 2027.1 começa em 15/03');
	});
	it('férias sem data de início: não inventa', () => {
		expect(rotuloFase({ fase: 'ferias', periodo: '2027.1' })).toBe('Período sem aulas');
		expect(rotuloFase({ fase: 'ferias', periodo: '2027.1', dataInicio: 'lixo' })).toBe(
			'Período sem aulas'
		);
	});
	it('em aulas e fases de matrícula', () => {
		expect(rotuloFase({ fase: 'em_aulas', periodo: '2026.2' })).toBe(
			'Período letivo 2026.2 em andamento'
		);
		expect(rotuloFase({ fase: 'matricula', periodo: '2027.1' })).toBe('Matrícula em andamento');
		expect(rotuloFase({ fase: 'rematricula', periodo: '2027.1' })).toBe(
			'Rematrícula em andamento'
		);
		expect(rotuloFase({ fase: 'matricula_extraordinaria', periodo: '2027.1' })).toBe(
			'Matrícula extraordinária em andamento'
		);
	});
	it('data pura não desloca o dia (sem passar por fuso)', () => {
		expect(rotuloFase({ fase: 'ferias', periodo: '2027.1', dataInicio: '2027-03-01' })).toContain(
			'começa em 01/03'
		);
		expect(rotuloFase({ fase: 'ferias', periodo: '2027.1', dataInicio: '2027-01-01' })).toContain(
			'01/01'
		);
	});
	it('data inválida (inclusive 31/02 e timestamp) não inventa', () => {
		for (const d of ['2027-02-31', '2027-03-15T00:00:00-03:00', '15/03/2027']) {
			expect(rotuloFase({ fase: 'ferias', periodo: '2027.1', dataInicio: d })).toBe(
				'Período sem aulas'
			);
		}
	});
});

describe('resumoJanelas', () => {
	it('janelas futuras viram intervalos dd/MM a dd/MM', () => {
		expect(resumoJanelas({ janelas: JANELAS }, AGORA)).toEqual([
			'Matrícula: 24/02 a 01/03',
			'Rematrícula: 05/03 a 08/03',
			'Matrícula extraordinária: 10/03 a 15/03'
		]);
	});
	it('sem dados: datas ainda não divulgadas', () => {
		expect(resumoJanelas({ janelas: SEM }, AGORA)).toEqual([
			'Matrícula: datas ainda não divulgadas',
			'Rematrícula: datas ainda não divulgadas',
			'Matrícula extraordinária: datas ainda não divulgadas'
		]);
	});
	it('janela em curso mostra prazo com hora de Brasília', () => {
		const dentro = new Date('2027-02-27T10:00:00-03:00');
		expect(resumoJanelas({ janelas: JANELAS }, dentro)[0]).toBe('Matrícula aberta até 01/03 23:59');
	});
	it('hora independe do fuso do navegador (offset UTC na entrada)', () => {
		const j: JanelasPeriodo = {
			...SEM,
			matricula: { inicio: '2027-02-24T11:00:00Z', fim: '2027-03-02T02:59:00Z' }
		};
		expect(resumoJanelas({ janelas: j }, new Date('2027-02-25T00:00:00Z'))[0]).toBe(
			'Matrícula aberta até 01/03 23:59'
		);
	});
	it('só um limite conhecido, e dia único', () => {
		const j: JanelasPeriodo = {
			matricula: { inicio: '2027-02-24T08:00:00-03:00', fim: null },
			rematricula: { inicio: null, fim: '2027-03-08T18:00:00-03:00' },
			matriculaExtraordinaria: { inicio: '2027-03-10T08:00:00-03:00', fim: '2027-03-10T18:00:00-03:00' }
		};
		expect(resumoJanelas({ janelas: j }, AGORA)).toEqual([
			'Matrícula: a partir de 24/02',
			'Rematrícula: até 08/03',
			'Matrícula extraordinária: 10/03'
		]);
	});
	it('origemFase proximo: cita o período e só as janelas conhecidas do próximo', () => {
		const jp: JanelasPeriodo = {
			...SEM,
			matricula: { inicio: '2026-06-24T08:00:00-03:00', fim: '2026-06-30T23:59:00-03:00' }
		};
		const base = { janelas: SEM, janelasProximo: jp, proximo: '2026.2', fase: 'matricula' as const };
		expect(
			resumoJanelas({ ...base, origemFase: 'proximo' }, new Date('2026-06-20T12:00:00-03:00'))
		).toEqual(['Matrícula 2026.2: 24/06 a 30/06']);
		expect(
			resumoJanelas({ ...base, origemFase: 'proximo' }, new Date('2026-06-27T12:00:00-03:00'))
		).toEqual(['Matrícula 2026.2 aberta até 30/06 23:59']);
	});
	it('em aulas: janelas futuras do próximo (máx. 3); nada se tudo null ou já encerrado', () => {
		const jp: JanelasPeriodo = {
			matricula: { inicio: '2027-02-24T08:00:00-03:00', fim: '2027-03-01T23:59:00-03:00' },
			rematricula: null,
			matriculaExtraordinaria: null
		};
		const base = { janelas: SEM, proximo: '2027.1', fase: 'em_aulas' as const, origemFase: null };
		expect(resumoJanelas({ ...base, janelasProximo: jp }, new Date('2026-11-01T12:00:00-03:00'))).toEqual([
			'Matrícula 2027.1: 24/02 a 01/03'
		]);
		expect(resumoJanelas({ ...base, janelasProximo: SEM }, AGORA)).toEqual([]);
		expect(resumoJanelas({ ...base, janelasProximo: jp }, new Date('2027-04-01T00:00:00-03:00'))).toEqual([]);
		expect(resumoJanelas({ ...base }, AGORA)).toEqual([]);
	});
	it('janela já encerrada volta ao formato de intervalo', () => {
		const depois = new Date('2027-04-01T00:00:00-03:00');
		expect(resumoJanelas({ janelas: JANELAS }, depois)[0]).toBe('Matrícula: 24/02 a 01/03');
	});
});

describe('normalização', () => {
	it('normalizarIso aceita só ISO com offset e data real', () => {
		expect(normalizarIso('2027-03-15T00:00:00-03:00')).toBe('2027-03-15T00:00:00-03:00');
		expect(normalizarIso('2027-03-15')).toBeNull();
		expect(normalizarIso('2027-13-45T00:00:00-03:00')).toBeNull();
		expect(normalizarIso(null)).toBeNull();
		expect(normalizarIso(123)).toBeNull();
	});
	it('normalizarDataPura aceita só AAAA-MM-DD real', () => {
		expect(normalizarDataPura('2027-03-15')).toBe('2027-03-15');
		expect(normalizarDataPura('2028-02-29')).toBe('2028-02-29');
		expect(normalizarDataPura('2027-02-29')).toBeNull();
		expect(normalizarDataPura('2027-13-01')).toBeNull();
		expect(normalizarDataPura('2027-03-15T00:00:00-03:00')).toBeNull();
		expect(normalizarDataPura(null)).toBeNull();
		expect(normalizarDataPura(20270315)).toBeNull();
	});
	it('normalizarOrigemFase: desconhecido vira null', () => {
		expect(normalizarOrigemFase('periodo')).toBe('periodo');
		expect(normalizarOrigemFase('proximo')).toBe('proximo');
		expect(normalizarOrigemFase('outro')).toBeNull();
		expect(normalizarOrigemFase(undefined)).toBeNull();
	});
	it('normalizarJanelas nunca lança', () => {
		expect(normalizarJanelas(undefined)).toEqual(SEM);
		expect(normalizarJanelas(null)).toEqual(SEM);
		expect(normalizarJanelas('x')).toEqual(SEM);
		expect(normalizarJanelas({ matricula: { inicio: null, fim: null } })).toEqual(SEM);
	});
});

describe('verão do calendário', () => {
	const VERAO = {
		periodo: '2026.4',
		dataInicio: '2027-01-11',
		dataFim: '2027-02-17',
		janelas: {
			...SEM,
			matricula: { inicio: '2026-12-22T00:00:00-03:00', fim: '2026-12-26T23:59:59-03:00' }
		},
		vigente: true
	};
	const BASE = { periodo: '2027.1', proximo: '2027.2', dataInicio: '2027-03-15', janelas: SEM };

	it('origemFase verao é aceita', () => {
		expect(normalizarOrigemFase('verao')).toBe('verao');
	});

	it('normalizarVerao aceita só .3/.4 e normaliza datas/janelas', () => {
		expect(normalizarVerao({ ...VERAO, dataInicio: 'x' })).toEqual({ ...VERAO, dataInicio: null });
		expect(normalizarVerao({ periodo: '2027.1' })).toBeNull();
		expect(normalizarVerao(null)).toBeNull();
	});

	it('rotuloFase fala do verão quando a fase vem dele', () => {
		expect(rotuloFase({ ...BASE, fase: 'matricula', origemFase: 'verao', verao: VERAO })).toBe(
			'Matrícula do verão 2026.4 em andamento'
		);
		expect(rotuloFase({ ...BASE, fase: 'ferias', origemFase: 'verao', verao: VERAO })).toBe(
			'Verão 2026.4 começa em 11/01'
		);
		expect(rotuloFase({ ...BASE, fase: 'em_aulas', origemFase: 'verao', verao: VERAO })).toBe(
			'Verão 2026.4 em andamento'
		);
	});

	it('resumoJanelas: matrícula do verão aberta mostra só as do verão', () => {
		const agora = new Date('2026-12-23T12:00:00-03:00');
		expect(resumoJanelas({ ...BASE, fase: 'matricula', origemFase: 'verao', verao: VERAO }, agora)).toEqual([
			'Matrícula 2026.4 aberta até 26/12 23:59'
		]);
	});

	it('resumoJanelas: em férias com o verão por abrir, ele aparece antes das do regular', () => {
		const agora = new Date('2026-12-21T12:00:00-03:00');
		const linhas = resumoJanelas({ ...BASE, fase: 'ferias', origemFase: null, verao: { ...VERAO, vigente: false } }, agora);
		expect(linhas[0]).toBe('Matrícula 2026.4: 22/12 a 26/12');
		expect(linhas.length).toBeLessThanOrEqual(3);
	});
});
