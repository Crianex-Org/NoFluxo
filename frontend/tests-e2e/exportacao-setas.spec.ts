import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Exportações com setas de dependência (plano
 * plans/2026-12-02_setas-exportacao-fluxograma.md, §4): PNG "Com todas as conexões" do
 * fluxograma e PDF do Plano de Formatura.
 *
 * Determinístico, sem Supabase ao vivo: as leituras do curso Engenharia de Software
 * 6360/2 vêm de uma HAR sanitizada (só GET de dados públicos de currículo, sem headers,
 * cookies nem tokens — fixtures/supabase-es-6360-2.har). Qualquer outra chamada ao
 * Supabase é abortada. O Motor 2 é mockado (plano = obrigatórias por nível).
 *
 * Sem gancho novo no código: a cópia usada na captura (`[data-exportacao]`) é espiada por um
 * MutationObserver e comparada, depois do download, com `arestasDiretas` importado do módulo
 * via Vite (como o harness de captura).
 */

const HAR = fileURLToPath(new URL('./fixtures/supabase-es-6360-2.har', import.meta.url));
const SUPABASE = /supabase\.co\//;

test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ context }) => {
	await context.routeFromHAR(HAR, { url: SUPABASE, notFound: 'abort' });
});

async function fecharAvisos(page: Page) {
	for (let i = 0; i < 3; i++) {
		const b = page.getByRole('button', { name: /^Agora não$/ });
		if (await b.count()) {
			await b.first().click({ timeout: 3_000 }).catch(() => {});
			await page.waitForTimeout(300);
		} else break;
	}
}

async function abrirFluxograma(page: Page) {
	await page.goto('/fluxogramas', { waitUntil: 'commit' });
	const busca = page.getByRole('textbox').first();
	await busca.waitFor({ timeout: 90_000 });
	await busca.fill('ENGENHARIA DE SOFTWARE');
	await page.waitForTimeout(900);
	await page.locator('main button').filter({ hasText: /\d{4}\.\d/ }).first().click();
	await page.waitForSelector('.semester-column', { timeout: 90_000 });
	await page.waitForTimeout(1_500);
	await fecharAvisos(page);
}

/** Guarda a cópia de exportação (fora da tela) assim que ela entra no DOM. */
async function espiarCopia(page: Page) {
	await page.evaluate(() => {
		const w = window as unknown as { __expEl?: HTMLElement };
		new MutationObserver((muts) => {
			for (const m of muts)
				for (const n of m.addedNodes)
					if (n instanceof HTMLElement && n.hasAttribute('data-exportacao')) w.__expEl = n;
		}).observe(document.body, { childList: true });
	});
}

/** Compara o SVG da cópia com as arestas diretas do curso nos cards da própria cópia. */
async function conferirCopia(page: Page) {
	return page.evaluate(async () => {
		const w = window as unknown as { __expEl?: HTMLElement };
		const el = w.__expEl;
		if (!el) return null;
		const url =
			performance
				.getEntriesByType('resource')
				.map((r) => r.name)
				.find((n) => /fluxograma\.store\.svelte\.ts/.test(n)) ??
			'/src/lib/stores/fluxograma.store.svelte.ts';
		const { fluxogramaStore } = await import(/* @vite-ignore */ url);
		const { arestasDiretas } = await import(/* @vite-ignore */ '/src/lib/utils/export-arestas.ts');
		const curso = fluxogramaStore.state.courseData;
		const norm = (c: string) => c.trim().toUpperCase();
		const colunas = [...el.querySelectorAll<HTMLElement>('[data-semester]')].sort(
			(a, b) => Number(a.dataset.semester) - Number(b.dataset.semester)
		);
		const colunaDe = new Map<string, number>();
		colunas.forEach((col, ci) => {
			for (const c of col.querySelectorAll<HTMLElement>('[data-subject-code]')) {
				const k = norm(c.dataset.subjectCode ?? '');
				if (k && !colunaDe.has(k)) colunaDe.set(k, ci);
			}
		});
		const arestas = arestasDiretas(curso, [...colunaDe.keys()]) as {
			de: string;
			para: string;
			tipo: 'pre' | 'co';
		}[];
		let preVizinhas = 0;
		let coViz = 0;
		const colchetes = new Set<string>();
		let preLongas = 0;
		for (const a of arestas) {
			const cd = colunaDe.get(a.de)!;
			const cp = colunaDe.get(a.para)!;
			if (a.tipo === 'pre') {
				if (cp - cd === 1) preVizinhas++;
				else if (cp > cd) preLongas++;
			} else if (cd === cp) colchetes.add([a.de, a.para].sort().join('|'));
			else if (cp - cd === 1) coViz++;
		}
		const svg = el.querySelector('svg')!;
		const caminhos = [...svg.querySelectorAll('path')];
		return {
			esperado: { pre: preVizinhas, co: colchetes.size + coViz, preLongas },
			real: {
				pre: caminhos.filter((p) => !p.getAttribute('stroke-dasharray')).length,
				co: caminhos.filter((p) => !!p.getAttribute('stroke-dasharray')).length,
				pontasCheias: svg.querySelectorAll('polygon').length,
				pontasAbertas: svg.querySelectorAll('polyline').length,
				temVar: svg.outerHTML.includes('var('),
				temTexto: svg.querySelector('text') !== null,
				rodapes: el.querySelectorAll('[data-subject-code] > div[style*="border-top"]').length
			}
		};
	});
}

test('PNG "Com todas as conexões": rotas por tipo = arestasDiretas, pontas presentes, SVG sem var(), download', async ({
	page
}) => {
	test.setTimeout(180_000);
	await abrirFluxograma(page);
	await espiarCopia(page);
	await page.getByRole('button', { name: 'Capturar screenshot do fluxograma' }).first().click();
	const download = page.waitForEvent('download', { timeout: 120_000 });
	await page.getByRole('button', { name: /Com todas as conexões/ }).click();
	const d = await download;
	expect(d.suggestedFilename()).toMatch(/\.png$/);
	const arquivo = await d.path();
	expect(fs.statSync(arquivo).size).toBeGreaterThan(50_000);

	const c = await conferirCopia(page);
	expect(c, 'a cópia de exportação apareceu no DOM').not.toBeNull();
	// cada aresta entre semestres vizinhos vira uma rota; co-requisitos (colchete ou vizinho) também
	expect(c!.esperado.pre).toBeGreaterThan(0);
	expect(c!.real.pre).toBe(c!.esperado.pre);
	expect(c!.real.co).toBe(c!.esperado.co);
	// pontas: cheia por pré (e por toco de rodapé), aberta por co-requisito
	expect(c!.real.pontasCheias).toBeGreaterThanOrEqual(c!.esperado.pre);
	expect(c!.real.pontasAbertas).toBeGreaterThanOrEqual(c!.esperado.co);
	// pulos de semestre viram rodapé dentro do card
	expect(c!.real.rodapes).toBeGreaterThan(0);
	expect(c!.real.temVar).toBe(false);
	expect(c!.real.temTexto).toBe(false);
});

function planoDe(curso: {
	materias: { nivel: number; codigoMateria: string; nomeMateria: string; creditos?: number }[];
}) {
	const niveis = new Map<number, typeof curso.materias>();
	for (const m of curso.materias) {
		if (!(m.nivel > 0)) continue;
		niveis.set(m.nivel, [...(niveis.get(m.nivel) ?? []), m]);
	}
	const plano = [...niveis.keys()]
		.sort((a, b) => a - b)
		.map((n, i) => {
			const materias = niveis.get(n)!.map((m) => ({
				codigo: m.codigoMateria,
				nome: m.nomeMateria,
				creditos: m.creditos || 4,
				critica: false,
				desbloqueia_direto: 0,
				desbloqueia_indireto: 0,
				motivo: 'Plano de teste (e2e de exportação)'
			}));
			return {
				indice: i,
				semestre: `${2027 + Math.floor(i / 2)}.${(i % 2) + 1}`,
				tipo: i < 2 ? 'recomendado' : 'estimado',
				creditos: materias.reduce((s, m) => s + m.creditos, 0),
				materias
			};
		});
	return {
		semestresRestantes: plano.length,
		formaturaEstimada: plano[plano.length - 1]?.semestre ?? '',
		materiasNaoAlocadas: [],
		chObrigatoriaFaltante: 0,
		chOptativaFaltante: 0,
		chComplementarFaltante: 0,
		plano
	};
}

test('PDF do plano: download, < 5 MB, página 1; quadro com rotas = arestasDiretas e SVG sem var(', async ({
	page,
	context
}) => {
	test.setTimeout(240_000);
	// 1) carrega o curso (anônimo) só para montar o plano mockado
	await abrirFluxograma(page);
	const curso = await page.evaluate(async () => {
		const url =
			performance
				.getEntriesByType('resource')
				.map((r) => r.name)
				.find((n) => /fluxograma\.store\.svelte\.ts/.test(n)) ??
			'/src/lib/stores/fluxograma.store.svelte.ts';
		const { fluxogramaStore } = await import(/* @vite-ignore */ url);
		return JSON.parse(JSON.stringify(fluxogramaStore.state.courseData));
	});
	expect(curso.curriculoCompleto).toContain('6360/2');
	const plano = planoDe(curso);

	// 2) /plano-formatura impersonado (modo dev), Motor 2 mockado
	const user = {
		idUser: 987654321,
		email: 'e2e@dev.local',
		nomeCompleto: 'Teste Exportação',
		dadosFluxograma: {
			nomeCurso: curso.nomeCurso,
			ira: null,
			matricula: '000000000',
			horasIntegralizadas: 0,
			suspensoes: [],
			anoAtual: '2027.1',
			matrizCurricular: curso.curriculoCompleto,
			semestreAtual: 1,
			dadosFluxograma: []
		}
	};
	const p = await context.newPage();
	await p.addInitScript(
		([u]) => {
			localStorage.setItem('nofluxo_user', JSON.stringify(u));
			localStorage.setItem('nofluxo_dev_impersonate', 'true');
		},
		[user]
	);
	await p.route('**/planejamento/gerar-plano', (r) =>
		r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(plano) })
	);
	await p.route(/supabase\.co\/rest\/v1\/dados_users.*preferencias_plano/, (r) =>
		r.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				preferencias_plano: { limiteCreditos: 28, onboardingConcluido: true }
			})
		})
	);
	await p.goto('/plano-formatura', { waitUntil: 'commit' });
	await p.waitForSelector('.svelte-flow__node-materia', { timeout: 120_000 });
	await p.waitForTimeout(2_500);
	await fecharAvisos(p);
	await espiarCopia(p);

	// folha "Exportar plano": abre no formato Lista; escolhe o Quadro com conexões
	await p.getByRole('button', { name: /Exportar PDF|^PDF$/ }).first().click();
	await expect(p.getByRole('radio', { name: /Lista/ })).toHaveAttribute('aria-checked', 'true');
	const baixar = p.getByRole('button', { name: /Baixar PDF/ });
	// a Lista (PDF vetorial) continua sendo gerada e é o padrão
	await expect(baixar).toBeEnabled({ timeout: 60_000 });
	await expect(p.getByText(/^plano-formatura.*(?<!-conexoes)\.pdf$/)).toBeVisible();
	await p.getByRole('radio', { name: /Quadro com conexões/ }).click();
	await expect(baixar).toBeEnabled({ timeout: 180_000 });
	await expect(p.getByText(/-conexoes\.pdf$/)).toBeVisible();
	if (process.env.E2E_SHOT_DIR) {
		await p.screenshot({ path: `${process.env.E2E_SHOT_DIR}/dialogo-exportar-plano.png` });
	}
	const download = p.waitForEvent('download', { timeout: 60_000 });
	await baixar.click();
	const d = await download;
	expect(d.suggestedFilename()).toMatch(/^plano-formatura.*-conexoes\.pdf$/);
	const arquivo = await d.path();
	const bytes = fs.readFileSync(arquivo);
	expect(bytes.length).toBeLessThan(5 * 1024 * 1024);
	expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
	const paginas = bytes.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) ?? [];
	expect(paginas).toHaveLength(1);

	const c = await conferirCopia(p);
	expect(c, 'o quadro de exportação apareceu no DOM').not.toBeNull();
	expect(c!.esperado.pre).toBeGreaterThan(0);
	expect(c!.real.pre).toBe(c!.esperado.pre);
	expect(c!.real.co).toBe(c!.esperado.co);
	expect(c!.real.temVar).toBe(false);
	expect(c!.real.temTexto).toBe(false);
});
