import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Os painéis de requisitos (mudança de curso e dupla diplomação) nasceram só com
// cores escuras fixas e ficavam ilegíveis no tema claro (#434, #325). Eles devem
// usar os tokens do design system (app.css), que trocam com o tema.
const fontes = {
	RequisitosBanner: readFileSync(new URL('./RequisitosBanner.svelte', import.meta.url), 'utf8'),
	RequisitosDuplaDiplomacaoBanner: readFileSync(
		new URL('./RequisitosDuplaDiplomacaoBanner.svelte', import.meta.url),
		'utf8'
	),
	AnaliseRequisitosDica: readFileSync(
		new URL('./AnaliseRequisitosDica.svelte', import.meta.url),
		'utf8'
	)
};

const COR_FIXA =
	/\b(?:text|bg|border|divide|ring|outline|shadow|ring-offset)-(?:white|black|(?:zinc|slate|gray|purple|violet|emerald|green|rose|red|blue|sky|cyan|orange|amber)-\d{2,3})(?:\/\d+)?\b|-\[#[0-9a-fA-F]{3,8}\]/g;

describe('painéis de requisitos seguem o tema', () => {
	it.each(Object.entries(fontes))('%s não usa cor fixa de paleta nem hex', (_nome, fonte) => {
		expect(fonte.match(COR_FIXA) ?? []).toEqual([]);
	});

	it('o painel usa a superfície e o texto do tema', () => {
		expect(fontes.RequisitosBanner).toContain('bg-popover');
		expect(fontes.RequisitosBanner).toContain('text-popover-foreground');
	});

	it('os tons de status vêm dos tokens --status-*', () => {
		for (const tom of ['success', 'warning', 'danger', 'info']) {
			expect(fontes.RequisitosBanner).toContain(`text-status-${tom}`);
		}
	});
});
