/**
 * Linha do tempo das animações do botão flutuante do Darcy AI, em funções puras.
 * Ida (abrir): a estrela dá uma volta em torno de si no botão e o chat abre.
 * Volta (fechar): o mascote cai do painel como gota, quica respingando e vira estrela no botão.
 * Quem desenha é `components/chat/DarcyAnimacao.svelte`. Posições em px a partir do
 * centro do botão (y cresce para baixo).
 */
export interface Ponto {
	x: number;
	y: number;
}

const trecho = (ms: number, de: number, ate: number) =>
	Math.max(0, Math.min(1, (ms - de) / (ate - de)));
const suave = (p: number) => p * p * (3 - 2 * p);
const limitar = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

// ─── Gota ────────────────────────────────────────────────────────────────────

/** Centro do viewBox do mascote. */
const CENTRO = 256;
const RAIO_GOTA = 125;
const PONTA_GOTA = 235;

/** Raio da gota (círculo com as duas tangentes até a ponta) num ângulo a partir do topo. */
export function raioDaGota(angulo: number): number {
	const abertura = Math.acos(RAIO_GOTA / PONTA_GOTA);
	const a = Math.abs(angulo);
	return a >= abertura ? RAIO_GOTA : RAIO_GOTA / Math.cos(abertura - a);
}

/** Contorno entre a estrela (`gota` = 0) e a gota (`gota` = 1). */
export function contorno(estrela: Ponto[], gota: number): string {
	const pontos = estrela.map(({ x, y }) => {
		const angulo = Math.atan2(x - CENTRO, CENTRO - y);
		const r = raioDaGota(angulo);
		const px = x + (CENTRO + r * Math.sin(angulo) - x) * gota;
		const py = y + (CENTRO - r * Math.cos(angulo) - y) * gota;
		return `${px.toFixed(1)} ${py.toFixed(1)}`;
	});
	return `M${pontos.join('L')}Z`;
}

// ─── Ida: giro ───────────────────────────────────────────────────────────────

export const DURACAO_IDA_MS = 440;

export interface QuadroIda {
	/** Graus; termina numa volta completa, igual ao ícone parado. */
	giro: number;
	escala: number;
}

export function quadroIda(ms: number): QuadroIda {
	const p = trecho(ms, 0, DURACAO_IDA_MS);
	return { giro: 360 * suave(p), escala: 1 + 0.3 * Math.sin(Math.PI * p) };
}

// ─── Volta: gota quicando ────────────────────────────────────────────────────

export const DURACAO_VOLTA_MS = 900;
const INICIO_QUEDA_MS = 50;

/** Contatos com o chão; o último já é no botão. `x` é a fração do caminho percorrida. */
export const PINGOS = [
	{ ms: 300, x: 0.5, achatar: 0.32 },
	{ ms: 574, x: 0.86, achatar: 0.22 },
	{ ms: 732, x: 1, achatar: 0.14 }
];
/** Altura de cada quique, em frações da queda. As durações seguem a mesma gravidade. */
export const QUIQUES = [0.3, 0.1];
const CONTATO_MS = 70;

export interface QuadroVolta {
	/** Deslocamento até o centro do botão, em frações do ponto de partida (1 = lá, 0 = botão). */
	x: number;
	y: number;
	/** 0 = estrela, 1 = gota. */
	gota: number;
	escala: number;
	/** 0 = normal; positivo = mais largo e mais baixo; negativo = esticado pela velocidade. */
	achatar: number;
	/** Opacidade dos óculos e do sorriso. */
	rosto: number;
}

export function quadroVolta(ms: number): QuadroVolta {
	const [p1, p2, p3] = PINGOS;
	const queda = trecho(ms, INICIO_QUEDA_MS, p1.ms);
	const q1 = trecho(ms, p1.ms, p2.ms);
	const q2 = trecho(ms, p2.ms, p3.ms);
	const gota = 1 - suave(trecho(ms, p3.ms, DURACAO_VOLTA_MS));

	// Velocidade vertical (1 = fim da queda): estica a gota no ar e cede ao achatado no contato.
	const velocidade =
		ms <= p1.ms
			? queda
			: ms <= p2.ms
				? Math.sqrt(QUIQUES[0]) * Math.abs(1 - 2 * q1)
				: Math.sqrt(QUIQUES[1]) * Math.abs(1 - 2 * q2) * gota;
	let contato = 0;
	let achatado = 0;
	for (const p of PINGOS) {
		const forca = suave(Math.max(0, 1 - Math.abs(ms - p.ms) / CONTATO_MS));
		contato += forca;
		achatado += forca * p.achatar;
	}

	return {
		x: 1 - p1.x * queda - (p2.x - p1.x) * q1 - (p3.x - p2.x) * q2,
		y: 1 - queda ** 2 + QUIQUES[0] * 4 * q1 * (1 - q1) + QUIQUES[1] * 4 * q2 * (1 - q2),
		gota,
		// Um pouco maior em voo: a gota ocupa só o miolo do ícone.
		escala: suave(trecho(ms, 0, 100)) * (1 + 0.35 * gota),
		achatar: achatado - (1 - contato) * 0.25 * velocidade,
		rosto: Math.max(0, 1 - gota * 2)
	};
}

// ─── Respingos ───────────────────────────────────────────────────────────────

export const RESPINGO_MS = 300;
/** Direção de cada gotinha: para os lados e para cima, em frações do ícone. */
const JATOS = [
	{ x: -0.85, y: -0.5, raio: 0.06 },
	{ x: -0.45, y: -0.95, raio: 0.085 },
	{ x: 0.4, y: -1.05, raio: 0.07 },
	{ x: 0.9, y: -0.55, raio: 0.05 }
];

export interface Gotinha extends Ponto {
	/** Fração do caminho (como em `QuadroVolta.x`) onde o pingo caiu. */
	pingo: number;
	raio: number;
}

/** Gotinhas no ar em `ms`, a partir do ponto de contato, em frações do ícone. */
export function respingos(ms: number): Gotinha[] {
	return PINGOS.flatMap((p) => {
		const t = (ms - p.ms) / RESPINGO_MS;
		if (t <= 0 || t >= 1) return [];
		// Pingo mais fraco, respingo menor.
		const forca = p.achatar / PINGOS[0].achatar;
		return JATOS.map((j) => ({
			pingo: 1 - p.x,
			x: j.x * forca * t,
			y: j.y * forca * 4 * t * (1 - t) * 0.6,
			raio: j.raio * (0.6 + 0.4 * forca) * (1 - t * t)
		}));
	});
}

interface Caixa {
	left: number;
	top: number;
	width: number;
	height: number;
}

/**
 * De onde a gota parte, em px a partir do centro do botão: o meio do painel, sempre
 * dentro da janela e acima do botão. No celular (folha quase da altura da tela) o
 * caminho é encurtado.
 */
export function partidaDaVolta(painel: Caixa, botao: Ponto, larguraJanela: number): Ponto {
	const celular = larguraJanela < 768;
	const x = limitar(painel.left + painel.width / 2, 32, larguraJanela - 32) - botao.x;
	const y = Math.max(painel.top + painel.height / 2, 32) - botao.y;
	return {
		x: celular ? limitar(x, -130, 130) : x,
		y: limitar(y, celular ? -180 : -Infinity, -120)
	};
}
