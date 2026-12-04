/**
 * #322 — onde o botão "Montar grade" fica na tela do Montador.
 *
 * A view inteira depende de rota, auth e oferta; aqui se confere a estrutura do
 * componente: um único botão (alvo do tour), fora da barra de ações e dentro da
 * visão semanal, nas duas posições (quadro vazio e acima das aulas).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const fonte = readFileSync(new URL('./MontadorGradeView.svelte', import.meta.url), 'utf8');

function trecho(inicio: string, fim: string): string {
	const i = fonte.indexOf(inicio);
	expect(i, `não achei "${inicio}"`).toBeGreaterThan(-1);
	return fonte.slice(i, fonte.indexOf(fim, i));
}

describe('MontadorGradeView — botão "Montar grade" no centro da semana', () => {
	it('existe um único alvo data-tour="montar" (o tour não pode achar dois)', () => {
		expect(fonte.match(/data-tour="montar"/g)).toHaveLength(1);
	});

	it('o botão é um snippet que abre o painel de montagem', () => {
		const botao = trecho('{#snippet botaoMontar()}', '{/snippet}');
		expect(botao).toContain('data-tour="montar"');
		expect(botao).toContain("painel = 'gerar'");
		expect(botao).toContain('Montar grade');
	});

	it('a barra de ações não tem mais o botão', () => {
		const barra = trecho('aria-label="Ações da grade"', '</section>');
		expect(barra).not.toContain('Montar grade');
		expect(barra).not.toContain('botaoMontar');
		// "Montar manualmente" continua lá.
		expect(barra).toContain('data-tour="manual"');
	});

	it('a visão semanal o mostra centralizado acima das aulas e no quadro vazio', () => {
		const semana = trecho('{#snippet semana()}', '{/snippet}');
		expect(semana).toMatch(
			/\{#if !semanaVazia\}\s*<div class="[^"]*justify-center[^"]*">\{@render botaoMontar\(\)\}<\/div>/
		);
		expect(semana).toContain('acaoVazia={botaoMontar}');
	});

	it('o tour continua apontando para o botão', () => {
		expect(fonte).toContain("target: 'montar'");
	});
});
