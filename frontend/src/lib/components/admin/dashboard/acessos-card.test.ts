/**
 * Card "Uso do app" (#353) renderizado no servidor (svelte/server).
 */
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import AcessosCard from './AcessosCard.svelte';
import type { AnalyticsAcessos } from '$lib/types/dashboard';

const texto = (html: string) =>
	html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

const noop = () => {};

const DADOS: AnalyticsAcessos = {
	inicio: '2026-11-15',
	fim: '2026-11-17',
	dias: [
		{ dia: '2026-11-15', usuarios: 2, acessos: 10 },
		{ dia: '2026-11-16', usuarios: 5, acessos: 20 },
		{ dia: '2026-11-17', usuarios: 1, acessos: 3 }
	],
	rotas: [
		{ rota: '/meu-fluxograma/:courseName', acessos: 18 },
		{ rota: '/termos', acessos: 2 }
	]
};

describe('AcessosCard', () => {
	it('período que cruza anos mostra o ano', () => {
		const virada = { ...DADOS, inicio: '2026-12-31', fim: '2027-01-01', dias: [
			{ dia: '2026-12-31', usuarios: 1, acessos: 1 },
			{ dia: '2027-01-01', usuarios: 2, acessos: 2 }
		] };
		const t = texto(render(AcessosCard, { props: { dados: virada, onAtalho: noop, onDatas: noop } }).body);
		expect(t).toContain('2026');
		expect(t).toContain('2027');
	});

	it('mostra resumo, gráfico com descrição, ranking e tabela', () => {
		const { body } = render(AcessosCard, { props: { dados: DADOS, onAtalho: noop, onDatas: noop } });
		const t = texto(body);
		expect(t).toContain('Média de ativos/dia 2,7');
		expect(t).toContain('Pico 5');
		expect(t).toContain('Telas abertas 33');
		expect(body).toContain('role="slider"');
		expect(body).toMatch(/aria-valuetext="[^"]+: 1 ativos, 3 telas"/); // começa no dia mais recente
		expect(body).toMatch(/aria-label="Usuários ativos por dia de [^"]+: média 2.7, pico 5/);
		expect(t).toContain('Meu fluxograma (curso) 18');
		expect(t).toContain('/termos 2');
		expect(t).toContain('Ver dados por dia em tabela');
		expect(body).toContain('aria-pressed="true"'); // atalho de 30 dias ativo
	});

	it('período sem uso não desenha linha', () => {
		const vazio = { ...DADOS, dias: DADOS.dias.map((d) => ({ ...d, usuarios: 0, acessos: 0 })), rotas: [] };
		const t = texto(render(AcessosCard, { props: { dados: vazio, onAtalho: noop, onDatas: noop } }).body);
		expect(t).toContain('Nenhum acesso registrado no período.');
		expect(t).toContain('Sem acessos no período.');
	});

	it('sem migration explica o que falta; com erro mostra a causa', () => {
		const erroPostgrest = 'Could not find the function public.get_analytics_acessos(p_fim, p_inicio)';
		const sem = texto(
			render(AcessosCard, { props: { dados: null, erro: erroPostgrest, onAtalho: noop, onDatas: noop } }).body
		);
		expect(sem).toContain('20261117000000_analytics_acessos.sql');
		const forbidden = texto(
			render(AcessosCard, { props: { dados: null, erro: 'forbidden: dashboard scope required', onAtalho: noop, onDatas: noop } }).body
		);
		expect(forbidden).not.toContain('migration');
		expect(forbidden).toContain('forbidden');
		const comErro = texto(
			render(AcessosCard, { props: { dados: DADOS, erro: 'timeout', onAtalho: noop, onDatas: noop } }).body
		);
		expect(comErro).toContain('Não foi possível carregar o uso do app: timeout');
	});
});
