import { describe, it, expect } from 'vitest';
import { ROUTES } from './routes';
import {
	RELEASE_ID,
	RELEASE_VERSAO,
	RELEASE_DESTAQUES,
	RELEASE_NOVIDADES,
	RELEASE_EVENTO,
	RELEASE_FUTURO,
	RELEASE_NOTA_EQUIPE,
	FLUXOGRAMA_SCHEMA_VERSION
} from './release';

/** Conteúdo do modal de novidades ('$lib/config/release'). */
describe('config do release V2.4.0', () => {
	it('tem id e selo da versão', () => {
		expect(RELEASE_ID).toBe('2026-12.1');
		expect(RELEASE_VERSAO).toBe('V2.4.0');
	});

	it('não mexe no schema do fluxograma (não pede reimportação a quem está em dia)', () => {
		expect(FLUXOGRAMA_SCHEMA_VERSION).toBe(2);
	});

	it('cada destaque tem título e texto; atalho só com href e rótulo juntos', () => {
		expect(RELEASE_DESTAQUES.length).toBeGreaterThan(0);
		const rotas = Object.values(ROUTES) as string[];
		for (const d of RELEASE_DESTAQUES) {
			expect(d.titulo.trim()).not.toBe('');
			expect(d.texto.trim()).not.toBe('');
			expect(Boolean(d.href)).toBe(Boolean(d.cta));
			if (d.href) expect(rotas).toContain(d.href);
		}
		expect(new Set(RELEASE_DESTAQUES.map((d) => d.titulo)).size).toBe(RELEASE_DESTAQUES.length);
	});

	it('não anuncia evento vencido', () => {
		expect(RELEASE_EVENTO).toBeNull();
	});

	it('fala do app e agradece aos estudantes, sem prometer prazo nem garantia', () => {
		expect(RELEASE_FUTURO?.titulo).toMatch(/app/i);
		expect(RELEASE_FUTURO?.texto).toMatch(/futuro da gestão e da organização acadêmica/);
		expect(RELEASE_NOTA_EQUIPE.agradecimento).toMatch(/sonho possível/);
		const tudo = [
			...RELEASE_DESTAQUES.flatMap((d) => [d.titulo, d.texto]),
			...RELEASE_NOVIDADES,
			RELEASE_FUTURO?.texto ?? '',
			...Object.values(RELEASE_NOTA_EQUIPE)
		].join(' ');
		expect(tudo).not.toMatch(/garantid|sem erro|100%/i);
	});
});
