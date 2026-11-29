import { describe, it, expect } from 'vitest';
import { createUserModelFromJson } from './index';

describe('createUserModelFromJson — universidade', () => {
	it('traz users.universidade quando é um valor do enum', () => {
		const user = createUserModelFromJson({ id_user: 2, email: 'a@b.com', nome_completo: 'A B', universidade: 'ufrn' });
		expect(user.universidade).toBe('ufrn');
	});

	it('deixa de fora valor ausente ou desconhecido, em vez de supor uma universidade', () => {
		expect(createUserModelFromJson({ id_user: 2 }).universidade).toBeUndefined();
		expect(createUserModelFromJson({ id_user: 2, universidade: 'usp' }).universidade).toBeUndefined();
	});
});
