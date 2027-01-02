import { formatarIra } from '$lib/utils/ira';
import { describe, it, expect } from 'vitest';
import { calcularIra, type RegistroIra } from './ira-simulador';
import { gerarIraPdf, montarModeloIraPdf, nomeArquivoIraPdf } from './ira-pdf';

const reg = (
	codigo: string,
	anoPeriodo: string,
	mencao: string,
	creditos = 4,
	nome: string | null = null
): RegistroIra => ({ codigo, anoPeriodo, mencao, creditos, nome });

const resultado = () =>
	calcularIra([reg('MAT0025', '2023.1', 'SS', 6, 'CÁLCULO 1'), reg('CIC0004', '2023.2', 'mm')], {
		primeiroPeriodo: '2023.1'
	})!;

describe('montarModeloIraPdf', () => {
	it('uma linha por termo, com nome legível e menção em maiúsculas', () => {
		const m = montarModeloIraPdf(resultado());
		expect(m.linhas).toHaveLength(2);
		expect(m.linhas[0]).toMatchObject({ i: '1', disciplina: 'MAT0025 - Cálculo 1', mencao: 'SS' });
		expect(m.linhas[1]).toMatchObject({ disciplina: 'CIC0004', mencao: 'MM', periodo: '2023.2' });
	});

	it('totais e IRA batem com o resultado, em formato pt-BR', () => {
		const r = resultado();
		const m = montarModeloIraPdf(r);
		expect(m.ira).toBe(formatarIra(r.ira));
		expect(m.ira).toMatch(/^\d,\d{4}$/);
		expect(m.somaNumerador).toBe(String(r.somaNumerador).replace('.', ','));
		expect(m.somaDenominador).toBe(String(r.somaDenominador).replace('.', ','));
	});

	it('marca simulação só quando pedido', () => {
		expect(montarModeloIraPdf(resultado()).simulado).toBe(false);
		expect(montarModeloIraPdf(resultado(), { simulado: true }).simulado).toBe(true);
	});
});

describe('nomeArquivoIraPdf', () => {
	it('usa a data ISO', () => {
		expect(nomeArquivoIraPdf(new Date('2026-11-17T12:00:00Z'))).toBe('calculo-ira-2026-11-17.pdf');
	});
});

describe('gerarIraPdf', () => {
	it('gera um PDF válido, também com histórico longo (várias páginas)', async () => {
		const muitos = Array.from({ length: 80 }, (_, i) =>
			reg(`DIS${String(i).padStart(4, '0')}`, '2023.1', 'MS', 4, 'Disciplina Com Nome Bem Comprido Para Testar')
		);
		const r = calcularIra(muitos, { primeiroPeriodo: '2023.1' })!;
		const arquivo = await gerarIraPdf(montarModeloIraPdf(r, { simulado: true }));
		expect(arquivo.type).toBe('application/pdf');
		expect(arquivo.name).toMatch(/^calculo-ira-\d{4}-\d{2}-\d{2}\.pdf$/);
		const bytes = new Uint8Array(await arquivo.arrayBuffer());
		expect(String.fromCharCode(...bytes.slice(0, 5))).toBe('%PDF-');
		expect(arquivo.size).toBeGreaterThan(2000);
	});
});
