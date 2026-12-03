/**
 * Páginas legais: quem processa as conversas da Darcy e a transferência
 * internacional. O texto precisa acompanhar o provedor de IA em uso — quando
 * ele muda e a política não, a página passa a afirmar algo falso.
 */
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';

// PageMeta lê a store de página do SvelteKit, que não existe fora do roteador.
vi.mock('$lib/components/seo/PageMeta.svelte', () => ({ default: () => {} }));

import Privacidade from './+page.svelte';
import ExcluirConta from '../excluir-conta/+page.svelte';

const texto = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('/privacidade', () => {
	const html = render(Privacidade).body;
	const t = texto(html);

	it('lista a Anthropic como operadora, com os prazos e sem treinamento', () => {
		expect(t).toContain('Anthropic (Claude)');
		expect(t).toContain('não são usadas para treinar modelos');
		expect(t).toContain('em até 30 dias');
		expect(t).toContain('armazenados nos Estados Unidos');
		expect(html).toContain('href="https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data"');
	});

	it('mantém a Maritaca só para as rotas antigas', () => {
		expect(t).toContain('Maritaca (Sabiá) (API; usada só por rotas antigas da Darcy no site)');
	});

	it('tem a seção de transferência internacional com base legal e escolha do titular', () => {
		expect(html).toContain('id="transferencia-internacional"');
		expect(t).toContain('7. Transferência internacional de dados');
		expect(t).toContain('LGPD, art. 33, IX, combinado com o art. 7º, V');
		expect(t).toContain('o uso da Darcy é opcional');
		expect(html).toContain('href="https://www.anthropic.com/legal/data-processing-addendum"');
	});

	it('explica o registro e a classificação das perguntas à Darcy', () => {
		expect(t).toContain('Guardamos o início de cada pergunta feita à Darcy (até 120 caracteres)');
		expect(t).toContain('classificados por assunto');
		expect(t).toContain('o texto é apagado');
	});

	it('informa a data da última atualização', () => {
		expect(t).toMatch(/Última atualização: \d{1,2} de \p{L}+ de \d{4}\./u);
	});
});

describe('/excluir-conta', () => {
	const t = texto(render(ExcluirConta).body);

	it('descreve o que a exclusão não alcança na Anthropic', () => {
		expect(t).toContain('Anthropic (Claude)');
		expect(t).toContain('apagadas em até 30 dias');
		expect(t).toContain('A exclusão da conta não alcança esse tratamento nos provedores.');
	});
});
