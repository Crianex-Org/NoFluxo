import { describe, expect, it } from 'vitest';
import { AGORA, statusSaldo } from './ia-saldo.fixture';
import {
	alertasSaldo,
	notaRecusaSecundaria,
	semCreditosNoPrincipal,
	fmtDataHora,
	fmtDiasRestantes,
	fmtMoeda,
	parseValorReais,
	simboloMoeda,
	TEXTO_ESTIMATIVA,
	textoPrevisao,
	textoUltimoRegistro,
	TOM_DO_NIVEL,
	provedorDoModelo,
	URL_PAINEL_IA,
	URL_PAINEL_MARITACA
} from './ia-saldo';

describe('alertasSaldo', () => {
	it('sem status (RPC ausente) ou tudo ok: nenhum alerta', () => {
		expect(alertasSaldo(null, AGORA)).toEqual([]);
		expect(alertasSaldo(statusSaldo(), AGORA)).toEqual([]);
	});

	it('mantém a ordem de prioridade do banco e o tom de cada nível', () => {
		const a = alertasSaldo(
			statusSaldo({
				alertas: ['sem_creditos', 'urgente', 'desatualizado'],
				saldo_estimado: 3,
				sem_creditos: { janela_horas: 24, eventos: 2, ultimo_evento: '2026-09-30T17:30:00Z' }
			}),
			AGORA
		);
		expect(a.map((x) => [x.nivel, x.tom])).toEqual([
			['sem_creditos', 'danger'],
			['urgente', 'danger'],
			['desatualizado', 'neutral']
		]);
		expect(TOM_DO_NIVEL.atencao).toBe('warning');
	});

	const semCreditos = (por_modelo?: Record<string, { eventos: number; ultimo_evento: string }>) => ({
		janela_horas: 24,
		eventos: Object.values(por_modelo ?? { x: { eventos: 3 } }).reduce((n, r) => n + r.eventos, 0),
		ultimo_evento: '2026-09-30T17:30:00Z',
		...(por_modelo ? { por_modelo } : {})
	});
	const hrefs = (a: { links: { href: string }[] }) => a.links.map((l) => l.href);

	it('créditos acabaram sem por_modelo (migration 20261116 não aplicada): não afirma o provedor', () => {
		const [a] = alertasSaldo(statusSaldo({ alertas: ['sem_creditos'], sem_creditos: semCreditos() }), AGORA);
		expect(a.titulo).toBe('Créditos acabaram');
		expect(a.texto).toContain(
			'Um provedor de IA recusou 3 chamadas por falta de créditos nas últimas 24 h (a última há 30 min)'
		);
		expect(a.texto).toContain('Confira no painel da Claude e no da Maritaca');
		expect(a.texto).not.toContain('Darcy');
		expect(hrefs(a)).toEqual([URL_PAINEL_IA, URL_PAINEL_MARITACA]);
	});

	it('créditos da Claude: o Darcy cai e não promete que registrar a recarga apaga o aviso', () => {
		const [a] = alertasSaldo(
			statusSaldo({
				alertas: ['sem_creditos'],
				sem_creditos: semCreditos({ 'claude-haiku-5-5': { eventos: 1, ultimo_evento: '2026-09-30T17:30:00Z' } })
			}),
			AGORA
		);
		expect(a.titulo).toBe('Créditos da Claude acabaram');
		expect(a.texto).toContain('A Claude recusou 1 chamada por falta de créditos nas últimas 24 h (a última há 30 min)');
		expect(a.texto).toContain('O Darcy fica fora do ar até a recarga em platform.claude.com');
		expect(a.texto).toContain('registre a recarga aqui para o saldo estimado ficar certo');
		expect(a.texto).toContain('só some quando passarem 24 h sem novas recusas');
		expect(hrefs(a)).toEqual([URL_PAINEL_IA]);
	});

	it('créditos da Claude com recarga já registrada depois da recusa: explica por que o aviso segue', () => {
		const base = statusSaldo();
		const [a] = alertasSaldo(
			statusSaldo({
				alertas: ['sem_creditos'],
				sem_creditos: semCreditos({ 'claude-haiku-5-5': { eventos: 1, ultimo_evento: '2026-09-30T17:30:00Z' } }),
				ultimo_registro: { ...base.ultimo_registro!, tipo: 'recarga', registrado_em: '2026-09-30T17:45:00Z' }
			}),
			AGORA
		);
		expect(a.texto).toContain('Já há registro de saldo depois da última recusa da Claude');
		expect(a.texto).toContain('só some quando passarem 24 h sem novas recusas');
		expect(a.texto).not.toContain('registre a recarga');
	});

	it('Maritaca como provedor acompanhado: a recusa dela é alerta de topo, com o link dela', () => {
		const [a] = alertasSaldo(
			statusSaldo({
				modelos_maritaca: ['sabia-4', 'sabiazinho-4'],
				alertas: ['sem_creditos'],
				sem_creditos: semCreditos({ 'sabiazinho-4': { eventos: 1, ultimo_evento: '2026-09-30T17:00:00Z' } })
			}),
			AGORA
		);
		expect(a.titulo).toBe('Créditos da Maritaca acabaram');
		expect(a.texto).toContain('A Maritaca recusou 1 chamada por falta de créditos nas últimas 24 h (a última há 1 h)');
		expect(a.texto).toContain('O Darcy na Claude segue respondendo');
		expect(a.texto).toContain('recarga em plataforma.maritaca.ai');
		expect(a.texto).not.toContain('fica fora do ar');
		expect(a.texto).not.toContain('platform.claude.com');
		expect(hrefs(a)).toEqual([URL_PAINEL_MARITACA]);
	});

	const CLAUDE_PRINCIPAL = { modelos_maritaca: ['claude-haiku-5-5', 'claude-sonnet-5-5'] };

	it('recusa só de provedor secundário: sem alerta no topo, vira nota discreta', () => {
		const st = statusSaldo({
			...CLAUDE_PRINCIPAL,
			alertas: ['sem_creditos'], // banco ainda sem a migration 20261117
			sem_creditos: semCreditos({ 'sabiazinho-4': { eventos: 1, ultimo_evento: '2026-09-30T01:00:00Z' } })
		});
		expect(semCreditosNoPrincipal(st)).toBe(false);
		expect(alertasSaldo(st, AGORA)).toEqual([]);
		const nota = notaRecusaSecundaria(st, AGORA)!;
		expect(nota.texto).toBe(
			'A Maritaca recusou 1 chamada por falta de créditos nas últimas 24 h (a última há 17 h). Não é o provedor do chat da Darcy: só as funções que ainda usam essa conta falham.'
		);
		expect(nota.links.map((l) => l.href)).toEqual([URL_PAINEL_MARITACA]);
	});

	it('recusa do provedor principal: alerta no topo e nenhuma nota', () => {
		const st = statusSaldo({
			...CLAUDE_PRINCIPAL,
			alertas: ['sem_creditos'],
			sem_creditos: semCreditos({
				'claude-haiku-5-5': { eventos: 2, ultimo_evento: '2026-09-30T17:30:00Z' },
				'sabiazinho-4': { eventos: 1, ultimo_evento: '2026-09-30T01:00:00Z' }
			})
		});
		expect(semCreditosNoPrincipal(st)).toBe(true);
		expect(alertasSaldo(st, AGORA).map((a) => a.nivel)).toEqual(['sem_creditos']);
		expect(notaRecusaSecundaria(st, AGORA)).toBeNull();
	});

	it('sem recusa, sem status ou sem por_modelo: nenhuma nota', () => {
		expect(notaRecusaSecundaria(null, AGORA)).toBeNull();
		expect(notaRecusaSecundaria(statusSaldo(CLAUDE_PRINCIPAL), AGORA)).toBeNull();
		const semDetalhe = statusSaldo({ ...CLAUDE_PRINCIPAL, alertas: ['sem_creditos'], sem_creditos: semCreditos() });
		expect(notaRecusaSecundaria(semDetalhe, AGORA)).toBeNull();
		expect(alertasSaldo(semDetalhe, AGORA)).toHaveLength(1);
	});

	it('Claude e Maritaca juntas: soma os modelos de cada conta, Claude primeiro', () => {
		const [a] = alertasSaldo(
			statusSaldo({
				alertas: ['sem_creditos'],
				sem_creditos: semCreditos({
					'sabia-4': { eventos: 2, ultimo_evento: '2026-09-30T16:00:00Z' },
					'sabiazinho-4': { eventos: 1, ultimo_evento: '2026-09-30T17:00:00Z' },
					'claude-sonnet-5-5': { eventos: 1, ultimo_evento: '2026-09-30T17:30:00Z' }
				})
			}),
			AGORA
		);
		expect(a.titulo).toBe('Créditos da Claude e da Maritaca acabaram');
		expect(a.texto.indexOf('A Claude recusou 1 chamada')).toBeLessThan(
			a.texto.indexOf('A Maritaca recusou 3 chamadas por falta de créditos nas últimas 24 h (a última há 1 h)')
		);
		expect(a.texto).toContain('O Darcy fica fora do ar');
		expect(a.texto).toContain('A Maritaca também precisa de recarga');
		expect(hrefs(a)).toEqual([URL_PAINEL_IA, URL_PAINEL_MARITACA]);
	});

	it('modelo de outra conta: nota cita o modelo, sem link de painel', () => {
		const st = statusSaldo({
			alertas: ['sem_creditos'],
			sem_creditos: semCreditos({ 'gemini-embedding-001': { eventos: 1, ultimo_evento: '2026-09-30T17:30:00Z' } })
		});
		expect(alertasSaldo(st, AGORA)).toEqual([]);
		const nota = notaRecusaSecundaria(st, AGORA)!;
		expect(nota.texto).toContain('O modelo gemini-embedding-001 recusou 1 chamada');
		expect(nota.links).toEqual([]);
	});

	it('provedorDoModelo: pelo prefixo do modelo', () => {
		expect(provedorDoModelo('claude-haiku-5-5')).toBe('Claude');
		expect(provedorDoModelo('sabia-4')).toBe('Maritaca');
		expect(provedorDoModelo('sabiazinho-4')).toBe('Maritaca');
		expect(provedorDoModelo('gemini-embedding-001')).toBeNull();
	});

	it('urgente por reais: mostra o saldo e o limiar que disparou', () => {
		const [a] = alertasSaldo(
			statusSaldo({
				alertas: ['urgente'],
				saldo_estimado: 9.5,
				previsao: { ...statusSaldo().previsao, dias_restantes: 4.75 }
			}),
			AGORA
		);
		expect(a.titulo).toBe('Urgente: saldo da IA acabando');
		expect(a.texto.replace(/\s/g, ' ')).toContain(
			'Saldo estimado: R$ 9,50 — dá para ~4 dias (abaixo de R$ 10,00 e menos de 5 dias de uso)'
		);
	});

	it('atenção por dias com saldo acima do limiar em reais', () => {
		const [a] = alertasSaldo(
			statusSaldo({
				alertas: ['atencao'],
				saldo_estimado: 100,
				previsao: { ...statusSaldo().previsao, media_diaria: 10, dias_restantes: 10 }
			}),
			AGORA
		);
		expect(a.titulo).toBe('Atenção: saldo da IA baixo');
		expect(a.texto).toContain('(menos de 14 dias de uso)');
		expect(a.texto).not.toContain('abaixo de');
	});

	it('limiares vêm do banco (config do admin), não de constante do front', () => {
		const [a] = alertasSaldo(
			statusSaldo({
				alertas: ['atencao'],
				saldo_estimado: 100,
				previsao: { ...statusSaldo().previsao, dias_restantes: null, media_diaria: 0 },
				limiares: { ...statusSaldo().limiares, atencao_reais: 200 }
			}),
			AGORA
		);
		expect(a.texto.replace(/\s/g, ' ')).toContain('(abaixo de R$ 200,00)');
	});

	it('desatualizado: nunca informado vs. registro antigo', () => {
		const [nunca] = alertasSaldo(
			statusSaldo({ alertas: ['desatualizado'], configurado: false, ultimo_registro: null }),
			AGORA
		);
		expect(nunca.titulo).toBe('Saldo desatualizado — confira em platform.claude.com');
		expect(nunca.texto).toContain('nunca foi informado');

		const [velho] = alertasSaldo(
			statusSaldo({
				alertas: ['desatualizado'],
				ultimo_registro: { ...statusSaldo().ultimo_registro!, registrado_em: '2026-09-10T13:00:00Z' }
			}),
			AGORA
		);
		expect(velho.texto).toContain('O último registro foi há 20 dias (mais de 15 dias)');
	});
});

describe('previsão', () => {
	it('7 dias completos', () => {
		expect(textoPrevisao(statusSaldo()).replace(/\s/g, ' ')).toBe(
			'Dá para ~50 dias (média de R$ 2,00/dia nos últimos 7 dias).'
		);
	});

	it('menos de 7 dias de dados: indica quantos', () => {
		const s = statusSaldo({
			previsao: { ...statusSaldo().previsao, dias_considerados: 1, parcial: true, media_diaria: 3, dias_restantes: 33.3 }
		});
		expect(textoPrevisao(s).replace(/\s/g, ' ')).toBe(
			'Dá para ~33 dias (média de R$ 3,00/dia em 1 dia de dados (menos de 7)).'
		);
	});

	it('só hoje no log: diz de quantas horas veio a projeção', () => {
		const s = statusSaldo({
			previsao: {
				...statusSaldo().previsao,
				dias_considerados: 0,
				horas_hoje: 15,
				parcial: true,
				media_diaria: 4.8,
				dias_restantes: 10
			}
		});
		expect(textoPrevisao(s).replace(/\s/g, ' ')).toBe(
			'Dá para ~10 dias (média de R$ 4,80/dia projetada de 15 horas de uso hoje — menos de 1 dia de dados, estimativa instável).'
		);
	});

	it('sem gasto: sem previsão absurda', () => {
		const s = statusSaldo({ previsao: { ...statusSaldo().previsao, media_diaria: 0, dias_restantes: null } });
		expect(textoPrevisao(s)).toBe('Sem gasto na Claude nos últimos 7 dias — sem previsão.');
		expect(textoPrevisao(s)).not.toMatch(/Infinity|NaN/);
	});

	it('sem log nenhum', () => {
		const s = statusSaldo({
			previsao: { ...statusSaldo().previsao, dias_considerados: 0, media_diaria: null, dias_restantes: null }
		});
		expect(textoPrevisao(s)).toBe('Sem uso da Claude registrado ainda — sem previsão.');
	});

	it('gasto sem saldo informado: só a média', () => {
		const s = statusSaldo({ configurado: false, previsao: { ...statusSaldo().previsao, dias_restantes: null } });
		expect(textoPrevisao(s).replace(/\s/g, ' ')).toBe('Gasto: média de R$ 2,00/dia nos últimos 7 dias.');
	});

	it.each([
		[null, null],
		[0, 'menos de 1 dia'],
		[0.4, 'menos de 1 dia'],
		[1.9, '~1 dia'],
		[12.7, '~12 dias'],
		[5000, 'mais de um ano']
	])('fmtDiasRestantes(%s) → %s', (dias, esperado) => {
		expect(fmtDiasRestantes(dias)).toBe(esperado);
	});
});

describe('formatação', () => {
	it('moeda em pt-BR', () => {
		expect(fmtMoeda(1234.5).replace(/\s/g, ' ')).toBe('R$ 1.234,50');
		expect(fmtMoeda(-3).replace(/\s/g, ' ')).toBe('-R$ 3,00');
	});

	it('saldo em dólar (moeda do ai_pricing depois da troca para a Claude)', () => {
		expect(fmtMoeda(87.4, 'USD').replace(/\s/g, ' ')).toBe('US$ 87,40');
		expect(simboloMoeda('USD')).toBe('US$');
		expect(simboloMoeda()).toBe('R$');
	});

	it('data e hora de Brasília', () => {
		expect(fmtDataHora('2026-09-28T13:00:00Z')).toBe('28/09/2026, 10:00');
		expect(fmtDataHora(null)).toBe('—');
	});

	it('último registro: tipo, valor, quem e quando', () => {
		expect(textoUltimoRegistro(statusSaldo(), AGORA).replace(/\s/g, ' ')).toBe(
			'Saldo atual de R$ 100,00 · Ana Admin · há 2 dias'
		);
		expect(textoUltimoRegistro(statusSaldo({ ultimo_registro: null }), AGORA)).toBe(
			'Nenhum saldo informado ainda.'
		);
	});

	it('texto honesto sobre o preço cheio e link para o painel', () => {
		expect(TEXTO_ESTIMATIVA).toBe(
			'Estimativa. Calculada pelos tokens registrados × preço de tabela da Claude; o saldo real está no painel da Anthropic.'
		);
		expect(URL_PAINEL_IA).toBe('https://platform.claude.com');
	});
});

describe('parseValorReais', () => {
	it.each([
		['123,45', 123.45],
		['1.234,56', 1234.56],
		['R$ 50', 50],
		['US$ 100', 100],
		['1234.5', 1234.5],
		['0', 0],
		['  10,0 ', 10]
	])('%s → %s', (txt, v) => {
		expect(parseValorReais(txt)).toBe(v);
	});

	it.each(['', 'abc', '-5', '12,345', '1.234'])('%s é recusado', (txt) => {
		expect(parseValorReais(txt)).toBeNull();
	});

	it('recarga de zero é recusada; saldo zero não', () => {
		expect(parseValorReais('0', 'recarga')).toBeNull();
		expect(parseValorReais('0', 'saldo_atual')).toBe(0);
	});
});
