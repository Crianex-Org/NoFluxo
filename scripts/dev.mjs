// Sobe frontend, backend e mcp_agent apontando para um banco só.
//   npm run dev:local  -> Supabase local (Docker), em supabase/local-dev
//   npm run dev:prod   -> o que está nos .env de cada pasta (PRODUÇÃO)
// Nenhum .env é alterado: no modo local as variáveis vão pelo ambiente do processo.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const WIN = process.platform === 'win32';
const DO_BANCO = [
	'SUPABASE_URL',
	'SUPABASE_KEY',
	'SUPABASE_SERVICE_ROLE_KEY',
	'PUBLIC_SUPABASE_URL',
	'PUBLIC_SUPABASE_ANON_KEY'
];

export function lerStatus(texto) {
	return Object.fromEntries(
		[...texto.matchAll(/^([A-Z_0-9]+)="?([^"\r\n]*)"?\r?$/gm)].map((m) => [m[1], m[2]])
	);
}

export function montarEnv(modo, status, herdado, portas) {
	const env = { ...herdado };
	for (const nome of DO_BANCO) delete env[nome];
	Object.assign(env, {
		PORT: String(portas.back),
		PUBLIC_API_URL: `http://localhost:${portas.back}`,
		PUBLIC_REDIRECT_URL: `http://localhost:${portas.front}`,
		SABIA_API_URL: `http://127.0.0.1:${portas.mcp}`
	});
	if (modo !== 'local') return env;
	return Object.assign(env, {
		SUPABASE_URL: status.API_URL,
		SUPABASE_KEY: status.SERVICE_ROLE_KEY,
		SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
		PUBLIC_SUPABASE_URL: status.API_URL,
		PUBLIC_SUPABASE_ANON_KEY: status.ANON_KEY,
		PUBLIC_ENVIRONMENT: 'development'
	});
}

function portaDoBackend() {
	const arquivo = join(RAIZ, 'backend', '.env');
	const achou = existsSync(arquivo) && readFileSync(arquivo, 'utf8').match(/^PORT=(\d+)/m);
	return achou ? Number(achou[1]) : 3000;
}

const ocupada = (porta) =>
	new Promise((resolver) => {
		const s = connect({ port: porta, host: 'localhost', autoSelectFamily: true });
		s.on('connect', () => {
			s.destroy();
			resolver(true);
		});
		s.on('error', () => resolver(false));
	});

function supabaseLocal() {
	const rodar = (args, stdio) =>
		spawnSync(`npx --yes supabase ${args} --workdir supabase/local-dev`, {
			cwd: RAIZ,
			shell: true,
			encoding: 'utf8',
			stdio
		});
	console.log('Subindo o Supabase local (o Docker precisa estar aberto)...');
	if (rodar('start', 'ignore').status !== 0) {
		throw new Error('"supabase start" falhou. O Docker Desktop está aberto?');
	}
	const status = lerStatus(rodar('status -o env', 'pipe').stdout ?? '');
	if (!status.API_URL?.includes('127.0.0.1') || !status.SERVICE_ROLE_KEY) {
		throw new Error('Não consegui ler o endereço e as chaves do Supabase local.');
	}
	return status;
}

async function main() {
	const modo = process.argv[2];
	if (modo !== 'local' && modo !== 'prod') {
		throw new Error('Use: node scripts/dev.mjs local | prod');
	}
	const portas = {
		back: Number(process.env.BACK_PORT ?? portaDoBackend()),
		front: Number(process.env.FRONT_PORT ?? 5173),
		mcp: Number(process.env.MCP_PORT ?? 8000)
	};
	for (const porta of Object.values(portas)) {
		if (await ocupada(porta)) {
			throw new Error(`A porta ${porta} já está em uso. Pare o que está rodando e tente de novo.`);
		}
	}
	const status = modo === 'local' ? supabaseLocal() : null;
	const env = montarEnv(modo, status, process.env, portas);

	console.log(
		modo === 'local'
			? `\n=== BANCO LOCAL (${status.API_URL}) ===\n`
			: '\n=== ATENÇÃO: BANCO DE PRODUÇÃO (.env) ===\n'
	);

	const python = join(RAIZ, 'mcp_agent', '.venv', WIN ? 'Scripts/python.exe' : 'bin/python');
	const servicos = [
		['back', 'npm run dev', 'backend'],
		['front', `npm run dev -- --port ${portas.front} --strictPort`, 'frontend']
	];
	if (existsSync(python)) {
		servicos.unshift([
			'mcp',
			`"${python}" -m uvicorn api_producao:app --host 127.0.0.1 --port ${portas.mcp} --reload`,
			'mcp_agent'
		]);
	} else {
		console.log('mcp_agent/.venv não existe: subindo só front e back (ver README do mcp_agent).');
	}

	const filhos = [];
	let encerrando = false;
	const encerrar = (codigo) => {
		if (encerrando) return;
		encerrando = true;
		for (const f of filhos) {
			if (f.exitCode !== null) continue;
			if (WIN) spawnSync('taskkill', ['/pid', String(f.pid), '/T', '/F']);
			else process.kill(-f.pid, 'SIGTERM');
		}
		process.exit(codigo);
	};
	process.on('SIGINT', () => encerrar(0));
	process.on('SIGTERM', () => encerrar(0));

	for (const [nome, comando, pasta] of servicos) {
		const f = spawn(comando, {
			cwd: join(RAIZ, pasta),
			env: { ...env, PYTHONIOENCODING: 'utf-8' },
			shell: true,
			detached: !WIN
		});
		filhos.push(f);
		for (const saida of [f.stdout, f.stderr]) {
			saida.on('data', (d) => {
				for (const linha of String(d).split(/\r?\n/)) {
					if (linha.trim()) console.log(`[${nome}] ${linha}`);
				}
			});
		}
		f.on('exit', (codigo) => {
			if (encerrando) return;
			console.log(`[${nome}] parou (código ${codigo}). Encerrando os outros.`);
			encerrar(codigo ?? 1);
		});
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	main().catch((e) => {
		console.error(e.message);
		process.exit(1);
	});
}
