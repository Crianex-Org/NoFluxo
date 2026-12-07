import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Na simulação de outro curso, a barra de resumo precisa saber que os números são do
// curso pretendido: ela mostra o selo e esconde semestre e IRA, que são do curso atual.
// O comportamento da barra está em ProgressSummaryBar.a11y.test.ts; aqui, a fiação.
const pagina = readFileSync(new URL('./+page.svelte', import.meta.url), 'utf8');

describe('barra de resumo na simulação', () => {
	it('recebe isSimulacao da própria detecção de outro curso', () => {
		const barra = pagina.match(/<ProgressSummaryBar[\s\S]*?\/>/)?.[0] ?? '';
		expect(barra).toContain('isSimulacao={eSimulacaoOutroCurso}');
	});
});
