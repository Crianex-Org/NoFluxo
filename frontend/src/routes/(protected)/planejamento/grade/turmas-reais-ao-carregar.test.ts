/**
 * #465 — ao carregar, a rota entrega as turmas reais ao store e para por aí.
 *
 * Antes ela também chamava `selecionarTurma` para cada matéria em curso sem
 * turma, sem olhar "Sem as cursando": a matrícula voltava para a grade e o total
 * passava do limite. Quem decide agora é `gradeStore.definirTurmasReais`
 * (coberto em `grade.store.recarregar.test.ts`).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const fonte = readFileSync(new URL('./+page.svelte', import.meta.url), 'utf8');

function corpoDe(nome: string): string {
	const i = fonte.indexOf(`function ${nome}(`);
	expect(i, `não achei ${nome}`).toBeGreaterThan(-1);
	return fonte.slice(i, fonte.indexOf('\n\t}\n', i));
}

describe('/planejamento/grade — turmas reais ao carregar', () => {
	it('entrega as turmas reais ao store', () => {
		expect(corpoDe('preencherTurmasReais')).toContain('gradeStore.definirTurmasReais(ids)');
	});

	it('não seleciona turma por conta própria (ignorava "Sem as cursando")', () => {
		expect(corpoDe('preencherTurmasReais')).not.toContain('selecionarTurma');
	});

	it('só pré-seleciona na oferta do semestre vigente', () => {
		expect(fonte).toContain('if (alvo === periodoAtual) preencherTurmasReais();');
	});
});
