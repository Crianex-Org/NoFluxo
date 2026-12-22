import test from 'node:test';
import assert from 'node:assert/strict';
import { lerStatus, montarEnv } from './dev.mjs';

const status = lerStatus('API_URL="http://127.0.0.1:54321"\nANON_KEY="a"\nSERVICE_ROLE_KEY="s"\nruido\n');

test('local aponta os três serviços para o Supabase local', () => {
	const env = montarEnv('local', status, {}, { back: 3333, front: 5173, mcp: 8000 });
	assert.equal(env.SUPABASE_URL, 'http://127.0.0.1:54321');
	assert.equal(env.PUBLIC_SUPABASE_URL, 'http://127.0.0.1:54321');
	assert.equal(env.SUPABASE_SERVICE_ROLE_KEY, 's');
	assert.equal(env.PUBLIC_SUPABASE_ANON_KEY, 'a');
	assert.equal(env.PUBLIC_API_URL, 'http://localhost:3333');
	assert.equal(env.SABIA_API_URL, 'http://127.0.0.1:8000');
});

test('prod descarta variáveis de banco herdadas do terminal', () => {
	const herdado = { PATH: 'x', SUPABASE_URL: 'local', PUBLIC_SUPABASE_URL: 'local' };
	const env = montarEnv('prod', null, herdado, { back: 3333, front: 5173, mcp: 8000 });
	assert.equal(env.SUPABASE_URL, undefined);
	assert.equal(env.PUBLIC_SUPABASE_URL, undefined);
	assert.equal(env.PATH, 'x');
	assert.equal(env.PUBLIC_API_URL, 'http://localhost:3333');
});
