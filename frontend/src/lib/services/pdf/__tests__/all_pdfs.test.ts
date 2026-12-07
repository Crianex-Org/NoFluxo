import { vi, test, expect, describe, beforeAll } from 'vitest';
import path from 'node:path';
import { historicoSintetico, pdfFile } from './genpdf';
import { fileFromPath, listarHistoricosReais, silenciarLogsDoParser, HISTORICOS_REAIS_DIR } from './harness';

vi.mock('pdfjs-dist', async () => (await import('./harness')).pdfjsNode());

import { parsePdf } from '../pdfParser';

/**
 * Invariantes do parse (pré-mortem 27/09/2026) num histórico SINTÉTICO, que roda
 * sempre, e nos históricos REAIS do SIGAA que existirem na máquina de quem testa.
 *
 * PDF de aluno NUNCA é versionado (LGPD): fica em test_historicos/ na raiz do
 * repo (ou em HISTORICOS_REAIS_DIR), e esse describe é pulado quando a pasta
 * não existe ou está vazia.
 */

const PDFS_REAIS = listarHistoricosReais();

beforeAll(silenciarLogsDoParser);

type Parsed = Awaited<ReturnType<typeof parsePdf>>;

function conferirInvariantes(r: Parsed) {
	const regs = r.extracted_data.filter((d) => d.tipo_dado === 'Disciplina Regular');
	const pend = r.extracted_data.filter((d) => d.tipo_dado === 'Disciplina Pendente');

	expect(regs.length + pend.length).toBeGreaterThan(0);
	for (const d of regs) {
		expect(d.codigo).toMatch(/^[A-Z]{2,}\d{3,}$/);
		expect(d.nome).not.toBe('');
		// sobra da lista de professores não pode virar nome (R36)
		expect(d.nome).not.toMatch(/\(\d+\s*h\)/);
		expect(d.status).toMatch(/^(APR|REP|REPF|REPMF|CANC|DISP|TRANC|MATR|CUMP)$/);
		// período fabricado (R37)
		expect(d.ano_periodo).not.toMatch(/\.0$/);
	}

	// "Pendencias" = contagem dos status das regulares, sem a legenda (R41)
	const contagem: Record<string, number> = {};
	for (const d of regs) contagem[d.status] = (contagem[d.status] || 0) + 1;
	expect(r.extracted_data.find((d) => d.tipo_dado === 'Pendencias')?.valores ?? {}).toEqual(contagem);

	// CH integralizada: ou null, ou a soma fecha com o total (R18)
	const ch = r.carga_horaria_integralizada;
	if (ch) expect(Math.abs(ch.obrigatoria + ch.optativa + ch.complementar - ch.total)).toBeLessThanOrEqual(10);

	// matriz nunca é uma data dd/mm (R12)
	if (r.matriz_curricular) expect(r.matriz_curricular).toMatch(/^\d{3,}\/-?\d+/);
}

test('histórico sintético: dados extraídos e invariantes do parse', async () => {
	const r = await parsePdf(pdfFile(historicoSintetico()));
	conferirInvariantes(r);

	const porTipo = (tipo: string) =>
		r.extracted_data.filter((d) => d.tipo_dado === tipo).map((d) => `${d.codigo}:${d.status}:${d.carga_horaria}`);
	expect(r.matricula).toBe('200000000');
	expect(r.matriz_curricular).toMatch(/^6360\/1/);
	expect(porTipo('Disciplina Regular')).toEqual(['MAT0025:APR:90', 'FGA0161:REP:60', 'MAT0026:MATR:90']);
	expect(porTipo('Disciplina Pendente')).toEqual(['FGA0168:PENDENTE:90', 'FGA0172:PENDENTE:60']);
	expect(r.equivalencias_pdf).toMatchObject([{ cumpriu: 'FGA0138', atraves_de: 'FGA0999' }]);
	expect(r.carga_horaria_integralizada).toEqual({ obrigatoria: 90, optativa: 0, complementar: 0, total: 90 });
});

describe.skipIf(PDFS_REAIS.length === 0)(`históricos reais (${HISTORICOS_REAIS_DIR})`, () => {
	test.each(PDFS_REAIS.map((p) => [path.basename(p), p]))('%s: invariantes do parse', async (_nome, p) => {
		conferirInvariantes(await parsePdf(fileFromPath(p)));
	});
});
