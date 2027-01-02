import { vi, test, expect, describe, beforeAll } from 'vitest';
import { dataRow, header, pdfFile, type Item } from './genpdf';
import { silenciarLogsDoParser } from './harness';

vi.mock('pdfjs-dist', async () => (await import('./harness')).pdfjsNode());

import { parsePdf, garantirTamanhoDeTextoSeguro } from '../pdfParser';
import { extrairMatrizCurricular } from '../pdfDataExtractor';

/**
 * Achado de segurança A16: o parser de histórico roda no NAVEGADOR do aluno. Um PDF
 * preparado travava a aba — a regex de "Currículo:" em extrairMatrizCurricular era
 * quadrática no tamanho do texto (`[\s\S]*?` sobre o documento inteiro), e nada
 * limitava o tamanho do texto extraído antes das regex pesadas. Estes testes provam
 * que a regex virou linear e que a guarda de tamanho rejeita texto gigante.
 */

type Parsed = Awaited<ReturnType<typeof parsePdf>>;
const regs = (r: Parsed) => r.extracted_data.filter((d) => d.tipo_dado === 'Disciplina Regular');

beforeAll(silenciarLogsDoParser);

describe('A16: regex de "Currículo:" não é mais quadrática', () => {
	test('texto grande com milhares de "Currículo:" malformados é processado em tempo baixo', () => {
		// 20.000 linhas "Currículo: <lixo sem código>". Com a regex antiga (quadrática:
		// 1.600 linhas já levavam ~7,4 s medidos) isto levaria minutos; com a janela
		// ancorada é uma varredura linear de poucos ms.
		const texto = Array.from(
			{ length: 20_000 },
			() => 'Currículo: valor nao preenchido neste historico sintetico de teste'
		).join('\n');

		const t0 = performance.now();
		const res = extrairMatrizCurricular(texto);
		const dt = performance.now() - t0;

		// Sem nenhum código válido no texto, a matriz é nula — e não pode travar.
		expect(res).toBeNull();
		expect(dt).toBeLessThan(500);
	});

	test('layout de coluna (rótulo e código em linhas distantes) continua extraindo a matriz', () => {
		// Reconstrução "todos os rótulos, depois todos os valores": o código da matriz
		// aparece várias linhas depois do rótulo "Currículo:". Era o caso do antigo
		// `[\s\S]*?`; a janela ancorada precisa cobri-lo.
		const texto = [
			'Curso:',
			'Status:',
			'Ênfase:',
			'Currículo:',
			'Reconhecimento do Curso:',
			'ENGENHARIA AUTOMOTIVA/FCTE - BACHARELADO - DIURNO',
			'ATIVO',
			'-',
			'8184/1 - 2019.2',
			'Portaria SERES nº 123, 01/01/2020.'
		].join('\n');
		expect(extrairMatrizCurricular(texto)).toBe('8184/1 - 2019.2');
	});
});

describe('A16: guarda de tamanho do texto extraído', () => {
	// A guarda roda em parsePdf logo após a extração, ANTES das regex pesadas. O
	// pdf.js do harness de teste limita o texto reconstruído (~23 KB mesmo com
	// milhares de itens), então ela não dá para disparar por um PDF sintético;
	// exercitamos a função exportada direto.
	test('texto gigante (> 2 MB) é rejeitado com erro tratado em português', () => {
		const gigante = 'A'.repeat(2_000_001);
		expect(() => garantirTamanhoDeTextoSeguro(gigante)).toThrow(/texto demais/i);
	});

	test('texto de histórico de tamanho normal não é barrado (sem falso positivo)', () => {
		// ~200 KB cobre com folga até um histórico de ~150 disciplinas.
		const normal = 'linha de historico escolar do SIGAA\n'.repeat(5_000);
		expect(normal.length).toBeLessThan(2_000_000);
		expect(() => garantirTamanhoDeTextoSeguro(normal)).not.toThrow();
	});
});

describe('A16: histórico válido continua extraindo a matriz', () => {
	test('histórico sintético mínimo (header + dataRow) extrai matriz e disciplina', async () => {
		const items: Item[] = [
			...header(700),
			...dataRow(690, { per: '2024.1', code: 'FGA0138', name: 'MÉTODOS DE DESENVOLVIMENTO DE SOFTWARE', ch: '60', sit: 'APR' })
		];
		const r = await parsePdf(pdfFile([items]));
		expect(r.matriz_curricular).toBe('6360/1');
		expect(regs(r)).toHaveLength(1);
		expect(regs(r)[0].codigo).toBe('FGA0138');
	});
});
