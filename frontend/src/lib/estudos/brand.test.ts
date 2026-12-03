import { describe, it, expect } from 'vitest';
import { STUDY_APP_NAME, isStudyPublicPage } from './brand';
describe('study app brand boundary', () => {
	it('uses Project Agave on study pages and keeps academic/shared routes separate', () => {
		expect(STUDY_APP_NAME).toBe('Project Agave');
		for (const path of ['/estudos', '/estudos/privacidade', '/estudos/suporte', '/estudos/regras'])
			expect(isStudyPublicPage(path)).toBe(true);
		for (const path of ['/', '/fluxogramas', '/estudos-outro', '/excluir-conta', '/admin/estudos'])
			expect(isStudyPublicPage(path)).toBe(false);
	});
});
