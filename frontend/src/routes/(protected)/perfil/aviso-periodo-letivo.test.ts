/**
 * O perfil consulta o período letivo ao backend (só para usuário logado) e repassa
 * `periodo` e `emAulas` aos leads, em vez de calcular o período no cliente.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const fonte = readFileSync(new URL('./+page.svelte', import.meta.url), 'utf8');

describe('/perfil — período letivo nos leads', () => {
	it('não chama getPeriodoLetivo para anônimo', () => {
		const i = fonte.indexOf('if (!isAnonymous) {');
		expect(i, 'guarda de anônimo ausente').toBeGreaterThan(-1);
		const bloco = fonte.slice(i, fonte.indexOf('if (isAnonymous || !dados) return;', i));
		expect(bloco).toContain('getPeriodoLetivo()');
		// a única chamada fica dentro da guarda
		expect(fonte.match(/getPeriodoLetivo\(\)/g)).toHaveLength(1);
	});

	it('repassa periodo e emAulas aos leads', () => {
		expect(fonte).toContain('periodoLetivoAtual = p.periodo;');
		expect(fonte).toContain('periodoLetivoEmAulas = p.emAulas;');
		expect(fonte).toContain('periodoCorrente: periodoLetivoAtual,');
		expect(fonte).toContain('emAulas: periodoLetivoEmAulas');
	});

	it('falha do backend só avisa no console (não derruba a página)', () => {
		expect(fonte).toContain("console.warn('[perfil] período letivo indisponível:', e)");
	});

	it('não usa mais o periodoCorrente() calculado no cliente', () => {
		expect(fonte).not.toContain('periodoCorrente()');
	});
});
