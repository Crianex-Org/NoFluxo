import { describe, it, expect } from 'vitest';
import { parseAuthError, AuthErrorCode } from './errors';

describe('parseAuthError — política de senha e e-mail (#441)', () => {
	it('senha vazada (HIBP) vira mensagem em português', () => {
		const e = parseAuthError(
			new Error('Password is known to be weak and easy to guess, please choose a different one.')
		);
		expect(e.code).toBe(AuthErrorCode.WEAK_PASSWORD);
		expect(e.message).toContain('vazamentos');
	});

	it('senha curta fala em 8 caracteres', () => {
		const e = parseAuthError(new Error('Password should be at least 8 characters.'));
		expect(e.code).toBe(AuthErrorCode.WEAK_PASSWORD);
		expect(e.message).toContain('8 caracteres');
	});

	it('limite de envio de e-mail', () => {
		expect(parseAuthError(new Error('email rate limit exceeded')).message).toContain('Tente de novo');
	});

	it('e-mail não confirmado continua com a mensagem própria', () => {
		expect(parseAuthError(new Error('Email not confirmed')).code).toBe(AuthErrorCode.EMAIL_NOT_CONFIRMED);
	});
});
