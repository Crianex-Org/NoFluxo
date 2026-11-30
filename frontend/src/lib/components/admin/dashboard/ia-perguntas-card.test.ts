/** Card "Perguntas mais feitas à IA" renderizado no servidor (svelte/server). */
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import IaPerguntasCard from './IaPerguntasCard.svelte';
import type { AiPerguntasMetrics } from '$lib/types/dashboard';

const texto = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

const BASE: AiPerguntasMetrics = {
	dias: 30,
	total: 1400,
	digitadas: 900,
	automaticas: 380,
	continuacoes: 120,
	fora_de_escopo: 12,
	sensiveis_removidas: 3,
	ultima_classificacao: new Date(Date.now() - 2 * 3_600_000).toISOString(),
	pendentes: 0,
	por_tema: [
		{ tema: 'optativas', perguntas: 600, automaticas: 380, exemplos: ['quais optativas de IA tem à noite?'] },
		{ tema: 'pre_requisitos', perguntas: 200, automaticas: 0, exemplos: [] }
	],
	fora_de_escopo_exemplos: [
		{ texto: 'me conta uma piada', created_at: new Date(Date.now() - 3 * 3_600_000).toISOString(), endpoint: 'assistente-chat' }
	]
};

describe('IaPerguntasCard', () => {
	it('mostra o ranking com rótulo, contagem, parte de botão e exemplo', () => {
		const t = texto(render(IaPerguntasCard, { props: { metricas: BASE } }).body);
		expect(t).toContain('Perguntas mais feitas à IA (30 dias)');
		expect(t).toContain('Escolher optativas');
		expect(t).toMatch(/600\s*· 75%/);
		expect(t).toContain('380 de botão');
		expect(t).toContain('“quais optativas de IA tem à noite?”');
		expect(t).toContain('Sem exemplo digitado neste período.');
	});

	it('lista as perguntas fora de escopo e os textos apagados', () => {
		const t = texto(render(IaPerguntasCard, { props: { metricas: BASE } }).body);
		expect(t).toContain('Fora de escopo (mais recentes)');
		expect(t).toContain('“me conta uma piada”');
		expect(t).toContain('há 3 h');
		expect(t).toMatch(/Texto apagado\s+3\s+traziam dado pessoal/);
		expect(t).toContain('Última classificação há 2 h.');
	});

	it('antes da primeira classificação explica o job e mostra a fila', () => {
		const t = texto(
			render(IaPerguntasCard, {
				props: { metricas: { ...BASE, total: 0, por_tema: [], fora_de_escopo_exemplos: [], pendentes: 200 } }
			}).body
		);
		expect(t).toContain('Nenhuma pergunta classificada ainda.');
		expect(t).toContain('Há 200 ou mais na fila.');
		expect(t).not.toContain('Por tema');
	});
});
