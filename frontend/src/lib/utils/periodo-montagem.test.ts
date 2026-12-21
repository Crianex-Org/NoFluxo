import { describe, expect, it } from 'vitest';
import { periodoDaMontagem } from './periodo-montagem';

const proximoComOferta = { periodo: '2027.1', temOferta: true };
const proximoSemOferta = { periodo: '2027.1', temOferta: false };

describe('periodoDaMontagem', () => {
	it('"Este semestre" monta para o período vigente', () => {
		expect(
			periodoDaMontagem({
				incluirCursando: true,
				temCursando: true,
				periodoAtual: '2026.2',
				ofertaProximo: proximoComOferta
			})
		).toBe('2026.2');
	});

	it('"Próximo semestre" monta para o seguinte, com ou sem oferta publicada', () => {
		for (const ofertaProximo of [proximoComOferta, proximoSemOferta]) {
			expect(
				periodoDaMontagem({
					incluirCursando: false,
					temCursando: true,
					periodoAtual: '2026.2',
					ofertaProximo
				})
			).toBe('2027.1');
		}
	});

	it('sem matrícula e sem oferta nova, a montagem é do vigente', () => {
		expect(
			periodoDaMontagem({
				incluirCursando: false,
				temCursando: false,
				periodoAtual: '2026.2',
				ofertaProximo: proximoSemOferta
			})
		).toBe('2026.2');
	});

	it('sem o próximo período conhecido, cai no vigente', () => {
		expect(
			periodoDaMontagem({
				incluirCursando: false,
				temCursando: true,
				periodoAtual: '2026.2',
				ofertaProximo: null
			})
		).toBe('2026.2');
	});

	it('férias (dez/2026): "Este semestre" = 2027.1 do serviço e "Próximo" = 2027.2', () => {
		const letivo = { periodo: '2027.1', proximo: '2027.2' };
		const ofertaProximo = { periodo: letivo.proximo, temOferta: false };
		const base = { temCursando: false, periodoAtual: letivo.periodo, ofertaProximo };
		// Sem matrícula e sem oferta nova a pergunta nem aparece: monta o vigente.
		expect(periodoDaMontagem({ ...base, incluirCursando: false })).toBe('2027.1');
		expect(
			periodoDaMontagem({
				...base,
				incluirCursando: false,
				ofertaProximo: { ...ofertaProximo, temOferta: true }
			})
		).toBe('2027.2');
		expect(periodoDaMontagem({ ...base, incluirCursando: true })).toBe('2027.1');
	});
});
