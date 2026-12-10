import { describe, it, expect } from 'vitest';
import {
	aulasEntre,
	aulasNoDia,
	aulasPorDiaDoHorario,
	calcularSituacao,
	diaSigaaDe,
	diasDeAula,
	horarioValido,
	inicioPorDiaDoHorario,
	limiteDeFaltas,
	mensagemSituacao,
	nivelDeFaltas,
	proximaAula,
	serieAcumulada,
	sugestoesDeDatas,
	validarRegistro,
	type RegistroFalta
} from './faltas';

const reg = (data: string, aulas = 2, id = data): RegistroFalta => ({ id, data, aulas });

// 2026-08-31 é segunda-feira.
const PERIODO = { inicio: '2026-08-31', fim: '2026-12-19' };

describe('aulasPorDiaDoHorario', () => {
	it('conta módulos por dia (24M12 → seg e qua com 2 aulas)', () => {
		expect(aulasPorDiaDoHorario('24M12')).toEqual({ '2': 2, '4': 2 });
	});

	it('soma blocos diferentes e não conta duas vezes o mesmo módulo', () => {
		expect(aulasPorDiaDoHorario('35T23 5T3 6N12')).toEqual({ '3': 2, '5': 2, '6': 2 });
	});

	it('ignora módulo fora da faixa do turno e texto sem padrão', () => {
		expect(aulasPorDiaDoHorario('2N56')).toEqual({});
		expect(aulasPorDiaDoHorario('A DEFINIR')).toEqual({});
		expect(aulasPorDiaDoHorario(null)).toEqual({});
		expect(horarioValido('EAD')).toBe(false);
		expect(horarioValido('246t23')).toBe(true);
	});

	it('acha o início da primeira aula de cada dia', () => {
		expect(inicioPorDiaDoHorario('24M34 2T1')).toEqual({ '2': '10:00', '4': '10:00' });
	});
});

describe('limite e nível', () => {
	it('limite é 25% da CH arredondado para baixo', () => {
		expect(limiteDeFaltas(60)).toBe(15);
		expect(limiteDeFaltas(90)).toBe(22);
		expect(limiteDeFaltas(30)).toBe(7);
		expect(limiteDeFaltas(0)).toBe(0);
	});

	it('níveis: ok < 75% ≤ atenção < limite = limite < reprovado', () => {
		expect(nivelDeFaltas(10, 15)).toBe('ok');
		expect(nivelDeFaltas(12, 15)).toBe('atencao');
		expect(nivelDeFaltas(15, 15)).toBe('limite');
		expect(nivelDeFaltas(16, 15)).toBe('reprovado');
	});
});

describe('datas', () => {
	it('dia SIGAA a partir da data local (sem pular um dia pelo UTC)', () => {
		expect(diaSigaaDe('2026-08-31')).toBe('2');
		expect(diaSigaaDe('2026-09-05')).toBe('7');
		expect(diaSigaaDe('2026-09-06')).toBeNull();
	});

	it('lista dias de aula e soma as aulas no intervalo', () => {
		const apd = aulasPorDiaDoHorario('24M12');
		expect(diasDeAula(apd, '2026-08-31', '2026-09-06')).toEqual(['2026-08-31', '2026-09-02']);
		expect(aulasEntre(apd, '2026-08-31', '2026-09-13')).toBe(8);
		expect(aulasNoDia(apd, '2026-09-01')).toBe(0);
	});

	it('próxima aula começa amanhã e respeita o início do semestre', () => {
		const apd = aulasPorDiaDoHorario('24M12');
		expect(proximaAula(apd, '2026-09-02', PERIODO)).toBe('2026-09-07');
		expect(proximaAula(apd, '2026-08-01', PERIODO)).toBe('2026-08-31');
		expect(proximaAula(apd, '2026-12-19', PERIODO)).toBeNull();
	});

	it('sugere os últimos dias de aula sem registro, mais novo primeiro', () => {
		const apd = aulasPorDiaDoHorario('24M12');
		const s = sugestoesDeDatas(apd, [reg('2026-09-14')], '2026-09-16', PERIODO, 3);
		expect(s).toEqual(['2026-09-16', '2026-09-09', '2026-09-07']);
	});
});

describe('validarRegistro', () => {
	const hoje = '2026-09-16';
	it('aceita data válida e recusa futura, fora do semestre e repetida', () => {
		expect(validarRegistro({ data: '2026-09-14', aulas: 2 }, [], hoje, PERIODO)).toBeNull();
		expect(validarRegistro({ data: '2026-09-17', aulas: 2 }, [], hoje, PERIODO)).toBe('futuro');
		expect(validarRegistro({ data: '2026-08-20', aulas: 2 }, [], hoje, PERIODO)).toBe('antes-do-semestre');
		expect(validarRegistro({ data: '', aulas: 2 }, [], hoje, PERIODO)).toBe('sem-data');
		expect(validarRegistro({ data: '2026-09-14', aulas: 0 }, [], hoje, PERIODO)).toBe('aulas-invalidas');
		expect(validarRegistro({ data: '2026-09-14', aulas: 2 }, [reg('2026-09-14')], hoje, PERIODO)).toBe(
			'duplicado'
		);
	});

	it('na edição, a própria data não conta como repetida', () => {
		expect(
			validarRegistro({ data: '2026-09-14', aulas: 1 }, [reg('2026-09-14', 2, 'x')], hoje, PERIODO, 'x')
		).toBeNull();
	});
});

describe('calcularSituacao', () => {
	const apd = aulasPorDiaDoHorario('24M12'); // 4 aulas/semana, CH 60 → limite 15

	it('conta faltas por aula e quantos dias inteiros ainda cabem', () => {
		const s = calcularSituacao({
			registros: [reg('2026-09-07'), reg('2026-09-09'), reg('2026-09-14', 1)],
			cargaHoraria: 60,
			aulasPorDia: apd,
			hoje: '2026-09-16',
			periodo: PERIODO
		});
		expect(s.faltas).toBe(5);
		expect(s.limite).toBe(15);
		expect(s.restantes).toBe(10);
		expect(s.encontrosRestantes).toBe(5);
		expect(s.nivel).toBe('ok');
		// 31/08 a 16/09: seg/qua → 6 encontros × 2 = 12 aulas dadas.
		expect(s.aulasDadas).toBe(12);
		expect(s.presenca).toBeCloseTo(7 / 12);
		expect(s.projecaoFinal).not.toBeNull();
		expect(s.projecaoFinal!).toBeGreaterThan(s.limite);
	});

	it('restam menos aulas que um encontro: 0 dias', () => {
		const regs = Array.from({ length: 7 }, (_, i) => reg(`2026-09-${String(i + 1).padStart(2, '0')}`, 2));
		const s = calcularSituacao({ registros: regs, cargaHoraria: 60, aulasPorDia: apd, hoje: '2026-10-01', periodo: PERIODO });
		expect(s.restantes).toBe(1);
		expect(s.encontrosRestantes).toBe(0);
		expect(mensagemSituacao(s).titulo).toContain('menos que um encontro');
	});

	it('sem horário nem calendário ainda dá limite e restantes', () => {
		const s = calcularSituacao({ registros: [reg('2026-09-07', 3)], cargaHoraria: 90, aulasPorDia: {}, hoje: '2026-09-16' });
		expect(s.limite).toBe(22);
		expect(s.restantes).toBe(19);
		expect(s.encontrosRestantes).toBeNull();
		expect(s.presenca).toBeNull();
		expect(mensagemSituacao(s).titulo).toBe('Você ainda pode faltar 19 aulas');
	});

	it('mensagens no limite e acima dele', () => {
		const base = { cargaHoraria: 30, aulasPorDia: apd, hoje: '2026-10-01', periodo: PERIODO };
		const noLimite = calcularSituacao({ ...base, registros: [reg('2026-09-07', 7)] });
		expect(noLimite.nivel).toBe('limite');
		expect(mensagemSituacao(noLimite).titulo).toBe('Você atingiu o limite de faltas');
		const passou = calcularSituacao({ ...base, registros: [reg('2026-09-07', 8)] });
		expect(passou.nivel).toBe('reprovado');
		expect(mensagemSituacao(passou).titulo).toBe('Você passou do limite em 1 aula');
	});

	it('semestre encerrado: encontrosRestantes é null (não projeta aulas futuras)', () => {
		for (const hoje of ['2026-12-19', '2027-01-15']) {
			const s = calcularSituacao({ registros: [reg('2026-09-07')], cargaHoraria: 60, aulasPorDia: apd, hoje, periodo: PERIODO });
			expect(s.encontrosRestantes).toBeNull();
			expect(s.projecaoFinal).toBeNull();
			expect(s.restantes).toBe(13);
		}
	});

	it('semestre ainda não começou: conta encontros só a partir do início do período', () => {
		const s = calcularSituacao({ registros: [], cargaHoraria: 600, aulasPorDia: apd, hoje: '2026-08-20', periodo: PERIODO });
		expect(s.encontrosRestantes).toBe(diasDeAula(apd, PERIODO.inicio, PERIODO.fim).length);
		expect(s.aulasDadas).toBe(0);
		expect(s.presenca).toBeNull();
		expect(s.projecaoFinal).toBeNull();
	});

	it('projeção final usa min(aulas do calendário, carga horária) como base', () => {
		const hoje = '2026-10-14';
		const registros = [reg('2026-09-07'), reg('2026-09-14')]; // 4 faltas
		const noCalendario = aulasEntre(apd, PERIODO.inicio, PERIODO.fim);
		expect(noCalendario).toBeGreaterThan(60);
		const capada = calcularSituacao({ registros, cargaHoraria: 60, aulasPorDia: apd, hoje, periodo: PERIODO });
		expect(capada.aulasNoSemestre).toBe(noCalendario);
		expect(capada.projecaoFinal).toBe(Math.round((4 / capada.aulasDadas!) * 60));
		// CH maior que o calendário: o calendário é o teto.
		const folgada = calcularSituacao({ registros, cargaHoraria: 120, aulasPorDia: apd, hoje, periodo: PERIODO });
		expect(folgada.projecaoFinal).toBe(Math.round((4 / folgada.aulasDadas!) * noCalendario));
	});
});

describe('calcularSituacao — fim do semestre', () => {
	const apd = aulasPorDiaDoHorario('24M12');

	it('perto do fim, quando todas as aulas restantes cabem, diz isso', () => {
		const s = calcularSituacao({ registros: [], cargaHoraria: 60, aulasPorDia: apd, hoje: '2026-12-10', periodo: { inicio: '2026-08-31', fim: '2026-12-16' } });
		expect(s.encontrosFuturos).toBe(2);
		expect(s.encontrosRestantes).toBe(2);
		expect(mensagemSituacao(s).titulo).toBe('Faltam 2 dias de aula e todos cabem no limite');
	});
});

describe('serieAcumulada', () => {
	it('acumula por data, em ordem, juntando registros do mesmo dia', () => {
		expect(serieAcumulada([reg('2026-09-09', 2, 'a'), reg('2026-09-07', 1, 'b'), reg('2026-09-09', 1, 'c')])).toEqual([
			{ data: '2026-09-07', total: 1 },
			{ data: '2026-09-09', total: 4 }
		]);
	});
});
