/**
 * Mascote do Darcy AI: como cada versão se comporta e onde cada tela a usa. O `Bot`
 * genérico do lucide não pode voltar a representar o assistente.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import DarcyIcon from './DarcyIcon.svelte';
import DarcyMascote from './DarcyMascote.svelte';

const src = join(__dirname, '..', '..', '..');
const ler = (rel: string) => readFileSync(join(src, rel), 'utf8').replace(/\r\n/g, '\n');
const importaBot = (codigo: string) =>
	/import\s*\{[^}]*\bBot\b[^}]*\}\s*from\s*'lucide-svelte'/.test(codigo);

describe('DarcyMascote', () => {
	it('é decorativo por padrão e só ganha nome acessível com `titulo`', () => {
		const decorativo = render(DarcyMascote).body;
		expect(decorativo).toContain('aria-hidden="true"');
		expect(decorativo).not.toContain('role="img"');

		const nomeado = render(DarcyMascote, { props: { titulo: 'Darcy AI' } }).body;
		expect(nomeado).toContain('role="img"');
		expect(nomeado).toContain('aria-label="Darcy AI"');
		expect(nomeado).not.toContain('aria-hidden');
	});

	it('`pequeno` engrossa o traço', () => {
		const traco = (html: string) => Number(/stroke-width="([\d.]+)"/.exec(html)?.[1]);
		expect(traco(render(DarcyMascote, { props: { pequeno: true } }).body)).toBeGreaterThan(
			traco(render(DarcyMascote).body)
		);
	});
});

describe('DarcyIcon', () => {
	it('acompanha a cor do texto, aceita classes e é decorativo', () => {
		const html = render(DarcyIcon, { props: { class: 'h-4 w-4' } }).body;
		expect(html).toContain('fill="currentColor"');
		expect(html).toContain('h-4 w-4');
		expect(html).toContain('aria-hidden="true"');
	});
});

describe('onde o mascote aparece', () => {
	it.each([
		'lib/components/chat/ChatPanel.svelte',
		'lib/components/chat/DarcyLoginModal.svelte',
		'lib/components/planejamento/AssistenteChatFab.svelte',
		'lib/components/plano-formatura/PlannerChatPanel.svelte',
		'lib/components/plano-formatura/PlanoFormaturaView.svelte',
		'routes/(protected)/assistente/+page.svelte'
	])('%s usa a versão em cores', (arq) => {
		const codigo = ler(arq);
		expect(codigo).toContain('<DarcyMascote');
		expect(importaBot(codigo)).toBe(false);
	});

	it.each([
		['lib/components/fluxograma/controls/FluxogramaLegendControls.svelte', '<DarcyIcon'],
		['lib/components/planejamento/TrocarTurmaDialog.svelte', '<DarcyIcon'],
		['lib/components/tickets/DarcyPedidoAdminPanel.svelte', '<DarcyIcon'],
		['lib/components/home/ComoFuncionaSection.svelte', 'icon: DarcyIcon'],
		['lib/components/layout/ReleaseNotesModal.svelte', 'darcy: DarcyIcon'],
		['lib/components/layout/navbar/nav-config.ts', "label: 'Assistente IA', icon: DarcyIcon"],
		['routes/conheca/+page.svelte', 'icon: DarcyIcon']
	])('%s usa a versão de uma cor', (arq, uso) => {
		const codigo = ler(arq);
		expect(codigo).toContain(uso);
		expect(importaBot(codigo)).toBe(false);
	});

	it('no dashboard admin, o Bot fica só no card de custos dos provedores', () => {
		const codigo = ler('routes/(protected)/admin/dashboard/+page.svelte');
		expect(codigo.match(/<Bot\b.*/g)).toEqual([expect.stringContaining('Custos de IA')]);
		expect(codigo).toMatch(/<DarcyIcon[^>]*\/> Darcy hoje/);
	});
});

describe('FeatureCard', () => {
	it('desenha um ícone que é componente Svelte 5, como o DarcyIcon', async () => {
		const { default: FeatureCard } = await import('$lib/components/home/FeatureCard.svelte');
		const html = render(FeatureCard, {
			props: { icon: DarcyIcon, title: 'Assistente de IA', description: 'Tira dúvidas' }
		}).body;
		expect(html).toContain('viewBox="24 24 464 464"');
		expect(html).toContain('feature-card-icon-svg');
	});
});

describe('animações nas telas', () => {
	it.each([
		'lib/components/planejamento/AssistenteChatFab.svelte',
		'lib/components/plano-formatura/PlanoFormaturaView.svelte'
	])('%s abre e fecha o chat pela animação', (arq) => {
		const codigo = ler(arq);
		expect(codigo).toContain('animacao?.abrir(() => (isChatOpen = true))');
		expect(codigo).toContain('animacao?.fechar(() => (isChatOpen = false))');
	});

	it('no Montador, visitante vai ao login antes de qualquer animação', () => {
		const abrir = /function abrirChat\(\) \{[\s\S]*?\n\t\}/.exec(
			ler('lib/components/planejamento/AssistenteChatFab.svelte')
		)![0];
		expect(abrir.indexOf('abrirLogin()')).toBeGreaterThan(-1);
		expect(abrir.indexOf('abrirLogin()')).toBeLessThan(abrir.indexOf('animacao?.abrir'));
	});

	it('a grade mostra o mascote na semana e na agenda', () => {
		const grade = ler('lib/components/planejamento/ScheduleGrid.svelte');
		expect(grade.match(/<DarcyTrabalhando ativo=\{pensando\} \/>/g)).toHaveLength(2);
		expect(grade.match(/class:bloco-pensando=\{pensando\}/g)).toHaveLength(2);
	});

	it('o plano só reage a mudanças, não a qualquer resposta do Darcy', () => {
		const plano = ler('lib/components/plano-formatura/PlannerSvelteFlow.svelte');
		expect(plano).toContain('<DarcyTrabalhando ativo={embaralhoStore.ativo} />');
		expect(plano).not.toContain('darcyStore');
	});
});
