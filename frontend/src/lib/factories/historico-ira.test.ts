import { describe, it, expect } from 'vitest';
import type { DadosFluxogramaUser } from '$lib/types/user';
import {
	createDadosFluxogramaUserFromJson,
	dadosFluxogramaUserToJson,
	normalizeDadosFluxogramaFromStored
} from './index';

const historicoIra = {
	primeiroPeriodo: '2023.1',
	registros: [
		{ codigo: 'FGA0161', nome: 'Cálculo', mencao: 'MM', creditos: 4, anoPeriodo: '2023.1' },
		{ codigo: 'MAT0026', nome: null, mencao: 'SR', creditos: 6, anoPeriodo: '2024.2' }
	]
};

const dados: DadosFluxogramaUser = {
	nomeCurso: 'ENGENHARIA DE SOFTWARE',
	ira: 3.1,
	matricula: '1',
	horasIntegralizadas: 0,
	suspensoes: [],
	anoAtual: '2025.1',
	matrizCurricular: '1/1',
	semestreAtual: 4,
	dadosFluxograma: [[]],
	historicoIra
};

describe('historico_ira no JSON salvo (#315)', () => {
	it('sobrevive à ida e volta toJson → fromJson', () => {
		const json = dadosFluxogramaUserToJson(dados);
		expect(json.historico_ira).toBeDefined();
		const volta = createDadosFluxogramaUserFromJson(json);
		expect(volta.historicoIra).toEqual(historicoIra);
	});

	it('upload antigo (sem o campo) continua carregando', () => {
		const json = dadosFluxogramaUserToJson({ ...dados, historicoIra: undefined });
		expect('historico_ira' in json).toBe(false);
		expect(createDadosFluxogramaUserFromJson(json).historicoIra).toBeUndefined();
	});

	it('o cache em camelCase não perde o histórico', () => {
		const volta = normalizeDadosFluxogramaFromStored(dados);
		expect(volta?.historicoIra).toEqual(historicoIra);
	});
});
