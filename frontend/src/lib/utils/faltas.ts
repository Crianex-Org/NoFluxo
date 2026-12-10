/**
 * Controle de Faltas — cálculo puro (sem store, sem rede).
 *
 * Regra da UnB: o aluno precisa de 75% de presença; passou de 25% da carga
 * horária em faltas, reprova por falta (SR). A falta é contada por AULA (módulo
 * do horário SIGAA), não por dia: faltar num encontro "24M12" (2 módulos) são
 * 2 faltas. Por isso o limite é `floor(25% × CH)` e cada registro guarda quantas
 * aulas daquele dia o aluno perdeu.
 *
 * Datas são strings ISO locais (YYYY-MM-DD) do começo ao fim: nada de `Date` em
 * UTC, que empurra a data um dia para trás no fuso de Brasília.
 */

/** Dia da semana no código SIGAA: '2' (seg) … '7' (sáb). */
export type DiaSigaa = '2' | '3' | '4' | '5' | '6' | '7';

/** Aulas (módulos) por dia da semana, a partir do horário SIGAA. */
export type AulasPorDia = Partial<Record<DiaSigaa, number>>;

export interface RegistroFalta {
	id: string;
	/** ISO local YYYY-MM-DD. */
	data: string;
	/** Quantas aulas daquele dia o aluno perdeu (≥ 1). */
	aulas: number;
	/** Observação livre do aluno (ex.: "consulta médica"). */
	obs?: string;
}

export type NivelFaltas = 'ok' | 'atencao' | 'limite' | 'reprovado';

/** Fração do limite a partir da qual a disciplina pede atenção. */
export const LIMIAR_ATENCAO = 0.75;

/** Percentual máximo de faltas sobre a carga horária (Regimento Geral da UnB). */
export const PERCENTUAL_LIMITE = 0.25;

const HORARIO_REGEX = /([2-7]+)\s*([MTN])\s*([1-7]+)/g;
const MAX_MODULO: Record<'M' | 'T' | 'N', number> = { M: 5, T: 7, N: 4 };
const HORA_INICIO: Record<'M' | 'T' | 'N', Record<number, string>> = {
	M: { 1: '08:00', 2: '08:55', 3: '10:00', 4: '10:55', 5: '12:00' },
	T: { 1: '12:55', 2: '14:00', 3: '14:55', 4: '16:00', 5: '16:55', 6: '18:00', 7: '18:55' },
	N: { 1: '19:00', 2: '19:50', 3: '20:50', 4: '21:40' }
};

export const NOME_DIA: Record<DiaSigaa, string> = {
	'2': 'segunda',
	'3': 'terça',
	'4': 'quarta',
	'5': 'quinta',
	'6': 'sexta',
	'7': 'sábado'
};

const NOME_DIA_JS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/** Validação leve de código de horário digitado pelo aluno ("24M12 6T23"). */
export function horarioValido(raw: string | null | undefined): boolean {
	return Object.keys(aulasPorDiaDoHorario(raw)).length > 0;
}

/**
 * Aulas por dia da semana. Módulos repetidos no mesmo dia (dois blocos que se
 * sobrepõem) contam uma vez; módulo fora da faixa do turno é ignorado.
 */
export function aulasPorDiaDoHorario(raw: string | null | undefined): AulasPorDia {
	const texto = String(raw ?? '').toUpperCase();
	const slots = new Map<DiaSigaa, Set<string>>();
	const re = new RegExp(HORARIO_REGEX.source, 'g');
	let m: RegExpExecArray | null;
	while ((m = re.exec(texto))) {
		const turno = m[2] as 'M' | 'T' | 'N';
		for (const d of m[1]) {
			const dia = d as DiaSigaa;
			for (const mod of m[3]) {
				if (Number(mod) < 1 || Number(mod) > MAX_MODULO[turno]) continue;
				if (!slots.has(dia)) slots.set(dia, new Set());
				slots.get(dia)!.add(turno + mod);
			}
		}
	}
	const out: AulasPorDia = {};
	for (const [dia, s] of slots) if (s.size > 0) out[dia] = s.size;
	return out;
}

/** Horário de início da primeira aula de cada dia ("08:00"). */
export function inicioPorDiaDoHorario(raw: string | null | undefined): Partial<Record<DiaSigaa, string>> {
	const texto = String(raw ?? '').toUpperCase();
	const out: Partial<Record<DiaSigaa, string>> = {};
	const re = new RegExp(HORARIO_REGEX.source, 'g');
	let m: RegExpExecArray | null;
	while ((m = re.exec(texto))) {
		const turno = m[2] as 'M' | 'T' | 'N';
		const mods = [...m[3]].map(Number).filter((n) => n >= 1 && n <= MAX_MODULO[turno]);
		if (mods.length === 0) continue;
		const ini = HORA_INICIO[turno][Math.min(...mods)];
		for (const d of m[1]) {
			const dia = d as DiaSigaa;
			if (!out[dia] || ini < out[dia]!) out[dia] = ini;
		}
	}
	return out;
}

/** Limite de faltas em aulas: 25% da carga horária, arredondado para baixo. */
export function limiteDeFaltas(cargaHoraria: number): number {
	if (!Number.isFinite(cargaHoraria) || cargaHoraria <= 0) return 0;
	return Math.floor(cargaHoraria * PERCENTUAL_LIMITE + 1e-9);
}

export function totalFaltas(registros: readonly RegistroFalta[]): number {
	return registros.reduce((s, r) => s + Math.max(0, r.aulas), 0);
}

export function nivelDeFaltas(faltas: number, limite: number): NivelFaltas {
	if (limite <= 0) return faltas > 0 ? 'atencao' : 'ok';
	if (faltas > limite) return 'reprovado';
	if (faltas === limite) return 'limite';
	if (faltas / limite >= LIMIAR_ATENCAO) return 'atencao';
	return 'ok';
}

// ─── Datas ISO locais ────────────────────────────────────────────────────────

export function hojeISO(agora: Date = new Date()): string {
	return toISO(agora);
}

function toISO(d: Date): string {
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function fromISO(iso: string): Date {
	const [y, m, d] = iso.split('-').map(Number);
	return new Date(y, m - 1, d, 12);
}

export function somarDias(iso: string, dias: number): string {
	const d = fromISO(iso);
	d.setDate(d.getDate() + dias);
	return toISO(d);
}

/** Código SIGAA do dia da semana, ou null para domingo. */
export function diaSigaaDe(iso: string): DiaSigaa | null {
	const js = fromISO(iso).getDay();
	return js === 0 ? null : (String(js + 1) as DiaSigaa);
}

/** "07/12/2026". */
export function formatarData(iso: string): string {
	const [y, m, d] = iso.split('-');
	return `${d}/${m}/${y}`;
}

/** "07/12". */
export function formatarDataCurta(iso: string): string {
	const [, m, d] = iso.split('-');
	return `${d}/${m}`;
}

export function nomeDiaSemana(iso: string): string {
	return NOME_DIA_JS[fromISO(iso).getDay()];
}

/** Aulas que a disciplina tem nessa data (0 se não é dia de aula). */
export function aulasNoDia(aulasPorDia: AulasPorDia, iso: string): number {
	const dia = diaSigaaDe(iso);
	return dia ? (aulasPorDia[dia] ?? 0) : 0;
}

/**
 * Dias de aula entre `de` e `ate` (inclusive), em ordem. Teto de 400 dias para
 * um calendário malformado não travar a tela.
 */
export function diasDeAula(aulasPorDia: AulasPorDia, de: string, ate: string): string[] {
	const out: string[] = [];
	if (de > ate) return out;
	let atual = de;
	for (let i = 0; i < 400 && atual <= ate; i++) {
		if (aulasNoDia(aulasPorDia, atual) > 0) out.push(atual);
		atual = somarDias(atual, 1);
	}
	return out;
}

/** Aulas totais entre duas datas (inclusive). */
export function aulasEntre(aulasPorDia: AulasPorDia, de: string, ate: string): number {
	return diasDeAula(aulasPorDia, de, ate).reduce((s, d) => s + aulasNoDia(aulasPorDia, d), 0);
}

/** Período letivo (datas ISO) segundo o calendário acadêmico. */
export interface PeriodoLetivo {
	inicio: string;
	fim: string;
}

/** Próximo dia de aula a partir de amanhã (até o fim do semestre, se conhecido). */
export function proximaAula(
	aulasPorDia: AulasPorDia,
	hoje: string,
	periodo?: PeriodoLetivo | null
): string | null {
	const de = somarDias(hoje, 1);
	const ate = periodo?.fim ?? somarDias(hoje, 14);
	return diasDeAula(aulasPorDia, periodo && periodo.inicio > de ? periodo.inicio : de, ate)[0] ?? null;
}

/**
 * Dias de aula recentes (mais novo primeiro) ainda sem registro de falta — os
 * atalhos do diálogo "Registrar falta". Hoje entra se for dia de aula.
 */
export function sugestoesDeDatas(
	aulasPorDia: AulasPorDia,
	registros: readonly RegistroFalta[],
	hoje: string,
	periodo?: PeriodoLetivo | null,
	quantidade = 4
): string[] {
	const ocupadas = new Set(registros.map((r) => r.data));
	const inicio = periodo?.inicio ?? somarDias(hoje, -60);
	const ate = periodo && periodo.fim < hoje ? periodo.fim : hoje;
	return diasDeAula(aulasPorDia, inicio, ate)
		.reverse()
		.filter((d) => !ocupadas.has(d))
		.slice(0, quantidade);
}

// ─── Validação de um registro ────────────────────────────────────────────────

export type ErroRegistro =
	| 'sem-data'
	| 'futuro'
	| 'antes-do-semestre'
	| 'depois-do-semestre'
	| 'duplicado'
	| 'aulas-invalidas';

export function validarRegistro(
	entrada: { data: string; aulas: number },
	registros: readonly RegistroFalta[],
	hoje: string,
	periodo?: PeriodoLetivo | null,
	ignorarId?: string
): ErroRegistro | null {
	if (!entrada.data || !/^\d{4}-\d{2}-\d{2}$/.test(entrada.data)) return 'sem-data';
	if (entrada.data > hoje) return 'futuro';
	if (periodo && entrada.data < periodo.inicio) return 'antes-do-semestre';
	if (periodo && entrada.data > periodo.fim) return 'depois-do-semestre';
	if (!Number.isInteger(entrada.aulas) || entrada.aulas < 1 || entrada.aulas > 16) return 'aulas-invalidas';
	if (registros.some((r) => r.data === entrada.data && r.id !== ignorarId)) return 'duplicado';
	return null;
}

export const MENSAGEM_ERRO: Record<ErroRegistro, string> = {
	'sem-data': 'Escolha a data em que você faltou.',
	futuro: 'Escolha hoje ou uma data anterior.',
	'antes-do-semestre': 'Essa data é antes do início do semestre.',
	'depois-do-semestre': 'Essa data é depois do fim do semestre.',
	duplicado: 'Já existe uma falta nessa data. Edite o registro no histórico.',
	'aulas-invalidas': 'Informe quantas aulas você perdeu nesse dia.'
};

// ─── Situação e projeção ─────────────────────────────────────────────────────

export interface SituacaoFaltas {
	faltas: number;
	limite: number;
	/** Aulas que ainda podem ser perdidas sem reprovar (negativo = passou). */
	restantes: number;
	nivel: NivelFaltas;
	/** 0–1+: fração do limite já usada. */
	usoDoLimite: number;
	/**
	 * Encontros inteiros que ainda podem ser perdidos, percorrendo as próximas
	 * aulas do calendário. `null` sem horário conhecido.
	 */
	encontrosRestantes: number | null;
	/** Encontros que ainda vão acontecer no semestre (com calendário). */
	encontrosFuturos: number | null;
	/** Aulas já dadas até hoje (com calendário + horário). */
	aulasDadas: number | null;
	/** 0–1: presença até hoje. */
	presenca: number | null;
	/** Aulas no semestre inteiro (aprox.: o calendário não traz feriados). */
	aulasNoSemestre: number | null;
	/** Faltas estimadas no fim do semestre mantendo o ritmo atual. */
	projecaoFinal: number | null;
}

export function calcularSituacao(args: {
	registros: readonly RegistroFalta[];
	cargaHoraria: number;
	aulasPorDia: AulasPorDia;
	hoje: string;
	periodo?: PeriodoLetivo | null;
}): SituacaoFaltas {
	const { registros, cargaHoraria, aulasPorDia, hoje, periodo } = args;
	const faltas = totalFaltas(registros);
	const limite = limiteDeFaltas(cargaHoraria);
	const restantes = limite - faltas;
	const temHorario = Object.keys(aulasPorDia).length > 0;

	let encontrosRestantes: number | null = null;
	let encontrosFuturos: number | null = null;
	const semestreAcabou = !!periodo && periodo.fim <= hoje;
	if (temHorario && !semestreAcabou) {
		if (restantes <= 0) encontrosRestantes = 0;
		else {
			// Percorre os encontros futuros, só dentro do semestre; sem calendário,
			// repete a semana por ~4 meses.
			const amanha = somarDias(hoje, 1);
			const de = periodo && periodo.inicio > amanha ? periodo.inicio : amanha;
			const ate = periodo?.fim ?? somarDias(hoje, 120);
			let saldo = restantes;
			let n = 0;
			const futuros = diasDeAula(aulasPorDia, de, ate);
			if (periodo) encontrosFuturos = futuros.length;
			for (const d of futuros) {
				const custo = aulasNoDia(aulasPorDia, d);
				if (custo > saldo) break;
				saldo -= custo;
				n++;
			}
			encontrosRestantes = n;
		}
	}

	let aulasDadas: number | null = null;
	let presenca: number | null = null;
	let aulasNoSemestre: number | null = null;
	let projecaoFinal: number | null = null;
	if (temHorario && periodo) {
		const ateHoje = hoje < periodo.fim ? hoje : periodo.fim;
		aulasDadas = hoje >= periodo.inicio ? aulasEntre(aulasPorDia, periodo.inicio, ateHoje) : 0;
		aulasNoSemestre = aulasEntre(aulasPorDia, periodo.inicio, periodo.fim);
		if (aulasDadas > 0) {
			presenca = Math.max(0, 1 - faltas / aulasDadas);
			// Ritmo só significa algo depois de algumas semanas de aula.
			// A base é a CH (é dela que sai o limite); o calendário só a reduz quando
			// tem menos aulas que a carga.
			if (aulasDadas >= 8 && hoje < periodo.fim) {
				const base = cargaHoraria > 0 ? Math.min(aulasNoSemestre, cargaHoraria) : aulasNoSemestre;
				projecaoFinal = Math.round((faltas / aulasDadas) * base);
			}
		}
	}

	return {
		faltas,
		limite,
		restantes,
		nivel: nivelDeFaltas(faltas, limite),
		usoDoLimite: limite > 0 ? faltas / limite : faltas > 0 ? 1 : 0,
		encontrosRestantes,
		encontrosFuturos,
		aulasDadas,
		presenca,
		aulasNoSemestre,
		projecaoFinal
	};
}

/** Frase principal do estado da disciplina, no tom do produto. */
export function mensagemSituacao(s: SituacaoFaltas): { titulo: string; detalhe: string } {
	const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
	if (s.limite <= 0) {
		return {
			titulo: 'Carga horária desconhecida',
			detalhe: 'Sem a carga horária não dá para calcular o limite de faltas.'
		};
	}
	if (s.restantes < 0) {
		return {
			titulo: `Você passou do limite em ${plural(-s.restantes, 'aula', 'aulas')}`,
			detalhe: 'Com mais de 25% de faltas a menção é SR. Converse com o professor ou a coordenação.'
		};
	}
	if (s.restantes === 0) {
		return {
			titulo: 'Você atingiu o limite de faltas',
			detalhe: 'Mais uma falta e a menção vira SR (reprovação por falta).'
		};
	}
	const aulas = plural(s.restantes, 'aula', 'aulas');
	if (s.encontrosRestantes === null) {
		return {
			titulo: `Você ainda pode faltar ${aulas}`,
			detalhe: `De ${s.limite} permitidas (25% da carga horária).`
		};
	}
	if (s.encontrosRestantes === 0) {
		return {
			titulo: `Restam ${aulas}: menos que um encontro inteiro`,
			detalhe: 'Faltar um dia inteiro de aula já passa do limite.'
		};
	}
	// Fim do semestre: o que limita é o calendário, não o limite de faltas.
	if (s.encontrosFuturos != null && s.encontrosRestantes >= s.encontrosFuturos) {
		return {
			titulo: `Faltam ${plural(s.encontrosFuturos, 'dia', 'dias')} de aula e ${s.encontrosFuturos === 1 ? 'ele cabe' : 'todos cabem'} no limite`,
			detalhe: `Restam ${aulas} de ${s.limite} permitidas (25% da carga horária).`
		};
	}
	return {
		titulo: `Você pode faltar mais ${plural(s.encontrosRestantes, 'dia', 'dias')} de aula`,
		detalhe: `Restam ${aulas} de ${s.limite} permitidas (25% da carga horária).`
	};
}

/** Série acumulada por data para o gráfico (uma entrada por data). */
export function serieAcumulada(registros: readonly RegistroFalta[]): Array<{ data: string; total: number }> {
	const porData = new Map<string, number>();
	for (const r of registros) porData.set(r.data, (porData.get(r.data) ?? 0) + r.aulas);
	let acc = 0;
	return [...porData.keys()].sort().map((data) => {
		acc += porData.get(data)!;
		return { data, total: acc };
	});
}

export function novoIdRegistro(): string {
	try {
		if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
	} catch {
		/* ambiente sem crypto */
	}
	return `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
