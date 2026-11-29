/**
 * Mapa código → nome dos chips do chat (nomes-materias.ts). Caso real (29/11/2026):
 * nas telas /assistente e Montador de Grade os chips mostravam só o código.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { juntarNomesMaterias, lerNomes, semNomeRepetido, semNomes } from './nomes-materias';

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

describe('semNomeRepetido', () => {
	// Nomes como vêm do catálogo (maiúsculas, às vezes sem acento).
	const nomes = new Map([
		['CIC0287', 'REDES NEURAIS ARTIFICIAIS E APRENDIZAGEM PROFUNDA'],
		['ICE0006', 'FORMACAO EM INTELIGENCIA ARTIFICIAL'],
		['DPG0508', 'CIBERNÉTICA E APRENDIZAGEM DE MÁQUINAS'],
		['DAP0079', 'INTRODUÇÃO À FOTOGRAFIA'],
		['FAV0043', 'BIOTECNOLOGIA AGRÍCOLA'],
		['MAT0025', 'CÁLCULO 1']
	]);
	const limpar = (texto: string) => semNomeRepetido(texto, nomes);

	it('resposta real do Montador (29/11): "CÓDIGO - Nome" vira só o código', () => {
		expect(
			limpar(
				'**Módulo livre (matérias de fora do curso):** ICE0006 - Formação em Inteligência Artificial; DPG0508 - Cibernética e Aprendizagem de Máquinas.'
			)
		).toBe('**Módulo livre (matérias de fora do curso):** ICE0006; DPG0508.');
	});

	it('negrito em volta do código e do nome sai junto', () => {
		expect(limpar('não pode cursá-la: **CIC0287 - Redes Neurais Artificiais e Aprendizagem Profunda**, que exige')).toBe(
			'não pode cursá-la: CIC0287, que exige'
		);
		expect(limpar('1. **FAV0043 - Biotecnologia Agrícola**\n2. outra')).toBe('1. FAV0043\n2. outra');
	});

	it('"**CÓDIGO** – Nome" e "**CÓDIGO**" sozinho viram chip', () => {
		expect(limpar('- **DAP0079** – Introdução a Fotografia\n\nNão apareceram')).toBe('- DAP0079\n\nNão apareceram');
		expect(limpar('Faça **MAT0025** antes.')).toBe('Faça MAT0025 antes.');
	});

	it('"Nome (CÓDIGO)" também', () => {
		expect(limpar('Comece por Cálculo 1 (MAT0025) e depois **Introdução à Fotografia** (DAP0079).')).toBe(
			'Comece por MAT0025 e depois DAP0079.'
		);
	});

	it('resposta real do /assistente (29/11): nome entre parênteses, encurtado ou depois de ":"', () => {
		const catalogo = new Map([
			['CIC0136', 'ESTUDOS EM INTELIGENCIA ARTIFICIAL'],
			['CIC0195', 'PRINCÍPIOS DE VISÃO COMPUTACIONAL'],
			['CIC0286', 'FUNDAMENTOS DE APRENDIZAGEM DE MÁQUINA'],
			['CIC0287', 'REDES NEURAIS ARTIFICIAIS E APRENDIZAGEM PROFUNDA'],
			['EST0173', 'REDES NEURAIS ARTIFICIAIS'],
			['FGA0083', 'APRENDIZADO DE MÁQUINA'],
			['ICE0006', 'FORMACAO EM INTELIGENCIA ARTIFICIAL']
		]);
		const resposta =
			'Entre as optativas da sua matriz, a **CIC0286** (Fundamentos de Aprendizagem de Máquina) é a base para o restante da área, mas não tem turma neste período. ' +
			'A **CIC0287** (Redes Neurais e Aprendizagem Profunda) tem turma agora, porém exige a CIC0286 como pré-requisito.\n\n' +
			'Outras optativas da matriz na área:\n' +
			'- **CIC0195**: Princípios de Visão Computacional (sem turma neste período)\n' +
			'- **CIC0136**: Estudos em Inteligência Artificial (sem turma neste período)\n\n' +
			'De módulo livre: **ICE0006** (Formação em Inteligência Artificial, com turma neste período), **EST0173** (Redes Neurais Artificiais) e **FGA0083** (Aprendizado de Máquina).';
		expect(semNomeRepetido(resposta, catalogo)).toBe(
			'Entre as optativas da sua matriz, a CIC0286 é a base para o restante da área, mas não tem turma neste período. ' +
				'A CIC0287 tem turma agora, porém exige a CIC0286 como pré-requisito.\n\n' +
				'Outras optativas da matriz na área:\n' +
				'- CIC0195 (sem turma neste período)\n' +
				'- CIC0136 (sem turma neste período)\n\n' +
				'De módulo livre: ICE0006 (com turma neste período), EST0173 e FGA0083.'
		);
	});

	it('parêntese que não é o nome fica', () => {
		expect(limpar('**CIC0287** (sem turma neste período)')).toBe('CIC0287 (sem turma neste período)');
		expect(limpar('MAT0025 (Cálculo 10)')).toBe('MAT0025 (Cálculo 10)');
	});

	it('nome sendo digitado (animação) não pisca', () => {
		expect(limpar('ICE0006 - Formação em Int')).toBe('ICE0006');
	});

	it('mantém o que não é o nome', () => {
		expect(limpar('CIC0287 - exige CIC0286 antes.')).toBe('CIC0287 - exige CIC0286 antes.');
		expect(limpar('Cálculo 10 (MAT0025)')).toBe('Cálculo 10 (MAT0025)');
		expect(limpar('**CIC0287 - Redes Neurais Artificiais e Aprendizagem Profunda e outras**')).toBe(
			'**CIC0287 - Redes Neurais Artificiais e Aprendizagem Profunda e outras**'
		);
	});

	it('código sem nome conhecido fica como está', () => {
		expect(limpar('XYZ1234 - Matéria Desconhecida')).toBe('XYZ1234 - Matéria Desconhecida');
		expect(semNomeRepetido('ICE0006 - Formação em Inteligência Artificial', new Map())).toBe(
			'ICE0006 - Formação em Inteligência Artificial'
		);
	});

	it('não mexe nos blocos de botão, turma e montar grade', () => {
		const botao = '[BOTAO|Adicionar CIC0287 - Redes Neurais Artificiais e Aprendizagem Profunda|adicione CIC0287]';
		expect(limpar(`Quer? ${botao}`)).toBe(`Quer? ${botao}`);
		expect(limpar('[MONTAR_GRADE|CIC0287,MAT0025|M]')).toBe('[MONTAR_GRADE|CIC0287,MAT0025|M]');
	});
});

describe('ligação nas telas', () => {
	const ler = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), 'utf8');

	it('o chip do ChatPanel usa o mapa com os nomes das mensagens', () => {
		const painel = ler('../components/chat/ChatPanel.svelte');
		expect(painel).toContain('juntarNomesMaterias(nomesMaterias, messages)');
		expect(painel).toContain('nomesChips.get(segment.value)');
		// Nome com o código ao lado, e sem o nome repetido no texto.
		expect(painel).toContain('parseMessage(semNomeRepetido(conteudo, nomesChips))');
		expect(painel).toMatch(/\{#if nomeChip\}<span[\s\S]*?>\{segment\.value\}<\/span/);
		// Nome longo quebra linha em vez de rolar num marquee de 220px (parecia cortado).
		expect(painel).not.toContain('<MarqueeText text={rotulo}');
		expect(painel).toContain('whitespace-normal">{rotulo}</span>');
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
