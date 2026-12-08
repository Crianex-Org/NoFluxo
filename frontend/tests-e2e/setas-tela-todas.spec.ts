import { test, expect, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

/**
 * Modo "Todas" da tela com o mesmo desenho da exportação (export-conexoes):
 * TODAS as setas de pré-requisito (inclusive as que pulam semestres, pelo corredor
 * entre os cards), sem passar por cima de cards, foco no hover e volta ao normal fora do modo.
 *
 * Determinístico: leituras públicas do Supabase vêm da HAR de Engenharia de Software.
 * Com E2E_SHOT_DIR, salva capturas da tela (claro e escuro).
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

async function abrirNoModoTodas(page: Page) {
	await page.goto('/fluxogramas', { waitUntil: 'commit' });
	const busca = page.getByRole('textbox').first();
	await busca.waitFor({ timeout: 90_000 });
	await busca.fill('ENGENHARIA DE SOFTWARE');
	await page.waitForTimeout(900);
	await page.locator('main button').filter({ hasText: /\d{4}\.\d/ }).first().click();
	await page.waitForSelector('.semester-column', { timeout: 90_000 });
	await page.waitForTimeout(1_500);
	await fecharAvisos(page);
	await page.getByRole('button', { name: 'Todas', exact: true }).click();
	await page.waitForSelector('svg[data-conexoes-todas] g', { timeout: 30_000 });
	// reordenação + rodapés + margens convergem em poucos quadros; transições de gap 0,3 s
	await page.waitForTimeout(2_000);
}

async function coletar(page: Page) {
	return page.evaluate(() => {
		const svg = document.querySelector('svg[data-conexoes-todas]') as SVGSVGElement;
		const inner = svg.parentElement as HTMLElement;
		const base = inner.getBoundingClientRect();
		const zoom = Number(getComputedStyle(inner).zoom) || 1;
		const local = (r: DOMRect) => ({
			left: (r.left - base.left) / zoom,
			right: (r.right - base.left) / zoom,
			top: (r.top - base.top) / zoom,
			bottom: (r.bottom - base.top) / zoom
		});
		const semestreDe = new Map<string, number>();
		for (const col of inner.querySelectorAll<HTMLElement>('[data-semester]')) {
			for (const c of col.querySelectorAll<HTMLElement>('[data-subject-code]')) {
				const cod = (c.dataset.subjectCode ?? '').trim().toUpperCase();
				if (!semestreDe.has(cod)) semestreDe.set(cod, Number(col.dataset.semester));
			}
		}
		const cards = [...inner.querySelectorAll<HTMLElement>('[data-subject-code]')].map((el) => ({
			code: (el.dataset.subjectCode ?? '').trim().toUpperCase(),
			...local(el.getBoundingClientRect())
		}));
		const rotas = [...svg.querySelectorAll<SVGGElement>('g')].map((g) => {
			const p = g.querySelector('path') as SVGPathElement;
			const total = p.getTotalLength();
			const n = Math.max(24, Math.ceil(total / 4));
			const pts: { x: number; y: number }[] = [];
			for (let i = 0; i <= n; i++) {
				const pt = p.getPointAtLength((total * i) / n);
				pts.push({ x: pt.x, y: pt.y });
			}
			return {
				de: g.dataset.de ?? '',
				para: g.dataset.para ?? '',
				stroke: p.getAttribute('stroke') ?? '',
				opacity: Number(getComputedStyle(g).opacity),
				pts
			};
		});
		return {
			cards,
			rotas,
			semestre: Object.fromEntries(semestreDe),
			rodapes: [...inner.querySelectorAll('[data-rodape-todas]')].map((el) => el.textContent ?? '')
		};
	});
}

test('modo Todas na tela: desenho da exportação, sem cruzar cards, rodapé e foco no hover', async ({
	page
}) => {
	test.setTimeout(240_000);
	await abrirNoModoTodas(page);
	const shots = process.env.E2E_SHOT_DIR;
	if (shots) {
		await page.screenshot({ path: `${shots}/tela-todas-claro.png` });
	}

	const { cards, rotas, semestre, rodapes } = await coletar(page);
	expect(rotas.length).toBeGreaterThan(10);

	// cor concreta (sem var()) e sempre para frente (ou colchete do mesmo semestre)
	for (const r of rotas) {
		expect(r.stroke).not.toContain('var(');
		expect((semestre[r.para] ?? 0) - (semestre[r.de] ?? 0), `${r.de} → ${r.para}`).toBeGreaterThanOrEqual(0);
	}
	// setas que pulam semestres também aparecem (ex.: APC libera matérias além do 2º semestre)
	expect(rotas.some((r) => (semestre[r.para] ?? 0) - (semestre[r.de] ?? 0) >= 2)).toBe(true);
	const apc = rotas.filter((r) => r.de === 'CIC0004');
	expect(apc.length, 'APC (CIC0004) sem setas de saída').toBeGreaterThan(0);

	// nenhuma seta passa por cima de um card (as pontas encostam na borda)
	const INSET = 3;
	const violacoes: string[] = [];
	for (const r of rotas) {
		const dentro = new Set<string>();
		for (const pt of r.pts)
			for (const c of cards)
				if (
					pt.x > c.left + INSET &&
					pt.x < c.right - INSET &&
					pt.y > c.top + INSET &&
					pt.y < c.bottom - INSET
				)
					dentro.add(c.code);
		if (dentro.size) violacoes.push(`${r.de} → ${r.para} cruza ${[...dentro].join(', ')}`);
	}
	expect(violacoes, violacoes.slice(0, 10).join('\n')).toEqual([]);

	// pré-requisito nunca vira texto: só co-requisito não vizinho fica escrito no card
	expect(rodapes.join(' ')).not.toContain('Também requer');

	// hover: as setas do card ficam em destaque e as demais apagadas
	const foco = rotas[0].para;
	await page.locator(`[data-subject-code="${foco}"]`).first().hover();
	await page.waitForTimeout(500);
	const depois = await coletar(page);
	const ligadas = depois.rotas.filter((r) => r.de === foco || r.para === foco);
	const outras = depois.rotas.filter((r) => r.de !== foco && r.para !== foco);
	expect(ligadas.every((r) => r.opacity > 0.9)).toBe(true);
	expect(outras.length === 0 || outras.every((r) => r.opacity < 0.5)).toBe(true);
	await page.mouse.move(5, 5);

	if (shots) {
		await page.evaluate(() => document.documentElement.classList.toggle('dark'));
		await page.waitForTimeout(1_200);
		await page.screenshot({ path: `${shots}/tela-todas-escuro.png` });
		await page.evaluate(() => document.documentElement.classList.toggle('dark'));
		await page.waitForTimeout(600);
	}

	// fora do modo "Todas" a tela volta ao normal: sem rodapé nem SVG do modo
	await page.getByRole('button', { name: 'Off', exact: true }).click();
	await page.waitForTimeout(800);
	expect(await page.locator('[data-rodape-todas]').count()).toBe(0);
	expect(await page.locator('svg[data-conexoes-todas]').count()).toBe(0);
});
