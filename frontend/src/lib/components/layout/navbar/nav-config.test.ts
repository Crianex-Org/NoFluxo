import { describe, it, expect } from 'vitest';
import { buildNavEntries, type NavEntry } from './nav-config';

const hrefs = (entries: NavEntry[]) =>
	entries.flatMap((e) => (e.kind === 'link' ? [e.href] : e.children.map((c) => c.href)));

describe('buildNavEntries', () => {
	it.each([
		{ isAnonymous: true, hasHistorico: false },
		{ isAnonymous: false, hasHistorico: false },
		{ isAnonymous: false, hasHistorico: true, isAdmin: true }
	])('não leva para /disciplinas (#368): %o', (args) => {
		expect(hrefs(buildNavEntries(args))).not.toContain('/disciplinas');
	});
});
