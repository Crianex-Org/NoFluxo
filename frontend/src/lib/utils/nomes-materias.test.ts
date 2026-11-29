/**
 * Mapa código → nome dos chips do chat (nomes-materias.ts). Caso real (29/11/2026):
 * nas telas /assistente e Montador de Grade os chips mostravam só o código.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { juntarNomesMaterias, lerNomes, semNomes } from './nomes-materias';

describe('juntarNomesMaterias', () => {
	it('junta os nomes de todas as mensagens', () => {
		const mapa = juntarNomesMaterias(undefined, [
			{ nomes: { CIC0287: 'REDES NEURAIS' } },
			{},
			{ nomes: { mat0025: 'CÁLCULO 1' } }
		]);
		expect(mapa.get('CIC0287')).toBe('REDES NEURAIS');
		expect(mapa.get('MAT0025')).toBe('CÁLCULO 1');
	});

	it('o mapa da tela vence o das mensagens', () => {
		const base = new Map([['CIC0287', 'NOME DA MATRIZ']]);
		const mapa = juntarNomesMaterias(base, [{ nomes: { CIC0287: 'OUTRO' } }]);
		expect(mapa.get('CIC0287')).toBe('NOME DA MATRIZ');
	});
});

describe('lerNomes', () => {
	it('aceita só código → texto não vazio', () => {
		expect(lerNomes({ cic0287: 'REDES NEURAIS', MAT0025: '', X: 3 })).toEqual({ CIC0287: 'REDES NEURAIS' });
	});

	it('descarta o que não é objeto ou fica vazio', () => {
		expect(lerNomes(undefined)).toBeUndefined();
		expect(lerNomes(['CIC0287'])).toBeUndefined();
		expect(lerNomes('CIC0287')).toBeUndefined();
		expect(lerNomes({})).toBeUndefined();
	});
});

describe('semNomes', () => {
	it('tira os nomes do histórico enviado ao backend e mantém o resto', () => {
		const historico = [
			{ role: 'user' as const, content: 'optativas de IA' },
			{ role: 'assistant' as const, content: 'CIC0287', fatos: [], nomes: { CIC0287: 'REDES NEURAIS' } }
		];
		expect(semNomes(historico)).toEqual([
			{ role: 'user', content: 'optativas de IA' },
			{ role: 'assistant', content: 'CIC0287', fatos: [] }
		]);
	});
});

describe('ligação nas telas', () => {
	const ler = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), 'utf8');

	it('o chip do ChatPanel usa o mapa com os nomes das mensagens', () => {
		const painel = ler('../components/chat/ChatPanel.svelte');
		expect(painel).toContain('juntarNomesMaterias(nomesMaterias, messages)');
		expect(painel).toContain('nomesChips.get(segment.value)');
	});

	it('as duas stores guardam os nomes na mensagem da Darcy', () => {
		expect(ler('../stores/assistente-chat.store.svelte.ts')).toMatch(/lerNomes\(resposta\.nomes\)[\s\S]*lerNomes\(resposta\.nomes\)/);
		expect(ler('../stores/plano-formatura.store.svelte.ts')).toContain('lerNomes(resposta.nomes)');
	});

	it('os serviços não reenviam os nomes ao backend', () => {
		expect(ler('../services/assistente.service.ts')).toContain('messages: semNomes(messages)');
		expect(ler('../services/plano-formatura.service.ts')).toContain('messages: semNomes(messages)');
	});
});
