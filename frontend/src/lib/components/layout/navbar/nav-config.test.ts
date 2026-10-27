import { describe, it, expect } from 'vitest';
import { ROUTES } from '$lib/config/routes';
import { buildNavEntries, isEntryActive } from './nav-config';

describe('buildNavEntries', () => {
	it.each([
		{ isAnonymous: true, hasHistorico: false },
		{ isAnonymous: false, hasHistorico: false },
		{ isAnonymous: false, hasHistorico: true }
	])('não leva para Disciplinas (#368): %o', (args) => {
		const entries = buildNavEntries(args);
		expect(entries.some((e) => isEntryActive(e, ROUTES.DISCIPLINAS))).toBe(false);
	});
});
