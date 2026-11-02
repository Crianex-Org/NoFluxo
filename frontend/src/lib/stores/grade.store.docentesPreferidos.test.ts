/**
 * Issue #336 — docentes preferidos no Montador.
 *
 * Diferente do professor obrigatório (`docentesObrigatorios`, filtro rígido por
 * matéria), o preferido é uma lista única de nomes que só serve de desempate:
 * entre turmas que cabem, a do preferido ganha.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { gradeStore, type MateriaGrade } from './grade.store.svelte';
import { slotMaskFromHorario } from '$lib/utils/horario-slots';
import type { SituacaoAcademica } from '$lib/services/situacao-academica.service';

const ctx = { idUser: null, periodo: '2026.2' };

/** Matéria com uma turma por par [horário, docente], na ordem dada. */
function materia(
	codigo: string,
	turmas: Array<[string, string | null]>,
	extra: Partial<MateriaGrade> = {}
): MateriaGrade {
	const base = Number(codigo.replace(/\D/g, '')) * 100;
	return {
		codigo,
		nome: codigo,
		creditos: 4,
		idMateria: base,
		turmas: turmas.map(([horario, docente], i) => ({
			mask: slotMaskFromHorario(horario),
			turma: { id_turmas: base + i, horario, docente, turma: String(i + 1) } as never
		})),
		...extra
	};
}

/** Carga optativa já cumprida: optativa cai no degrau mais baixo, `PESO_SATURADO`. */
function situacaoComOptativaCumprida(): SituacaoAcademica {
	return {
		faltam: { obrigatoria: 480, optativa: 0, modulo_livre: null },
		exigido: { obrigatoria: 2400, optativa: 360, modulo_livre: 120 },
		realizado: { obrigatoria: 1920, optativa: 360, modulo_livre: 0 },
		exigeModuloLivre: true,
		complementarConfiavel: true
	};
}

/** localStorage em memória — os testes unitários rodam em Node, sem um de verdade. */
function storageEmMemoria(): Storage {
	const dados = new Map<string, string>();
	return {
		get length() {
			return dados.size;
		},
		clear: () => dados.clear(),
		getItem: (k) => dados.get(k) ?? null,
		key: (i) => [...dados.keys()][i] ?? null,
		removeItem: (k) => void dados.delete(k),
		setItem: (k, v) => void dados.set(k, String(v))
	};
}

describe('gradeStore — lista de docentes preferidos', () => {
	beforeEach(() => {
		gradeStore.init([], { idUser: null, periodo: '2026.2' });
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('marca e desmarca um docente como preferido', () => {
		expect(gradeStore.isDocentePreferido('MARIA SOUZA')).toBe(false);

		gradeStore.toggleDocentePreferido('MARIA SOUZA');
		expect(gradeStore.isDocentePreferido('MARIA SOUZA')).toBe(true);

		gradeStore.toggleDocentePreferido('MARIA SOUZA');
		expect(gradeStore.isDocentePreferido('MARIA SOUZA')).toBe(false);
	});

	it('compara nomes sem diferenciar caixa nem espaços', () => {
		gradeStore.toggleDocentePreferido('  Maria   Souza ');

		expect(gradeStore.isDocentePreferido('MARIA SOUZA')).toBe(true);
		expect([...gradeStore.docentesPreferidos]).toEqual(['MARIA SOUZA']);
	});

	it('a lista sobrevive ao recarregar a página', () => {
		vi.stubGlobal('localStorage', storageEmMemoria());
		const ctx = { idUser: 7, periodo: '2026.2' };
		gradeStore.init([], ctx);
		gradeStore.toggleDocentePreferido('MARIA SOUZA');

		// Recarregar = um init novo lendo o mesmo storage.
		gradeStore.init([], ctx);

		expect(gradeStore.isDocentePreferido('MARIA SOUZA')).toBe(true);
	});

	it('"Voltar ao início" esquece os preferidos, como esquece o filtro de turno', () => {
		gradeStore.toggleDocentePreferido('MARIA SOUZA');

		gradeStore.resetarParaInicio([]);

		expect(gradeStore.docentesPreferidos.size).toBe(0);
	});
});

describe('gradeStore.montarAutomatico — docentes preferidos', () => {
	beforeEach(() => {
		gradeStore.init([], ctx);
		gradeStore.definirSituacao(null);
	});

	it('entre turmas que cabem, fica com a do docente preferido', () => {
		gradeStore.init(
			[
				materia('MAT0001', [
					['2M12', 'JOÃO LIMA'],
					['3M12', 'MARIA SOUZA']
				])
			],
			ctx
		);
		gradeStore.toggleDocentePreferido('Maria Souza');

		gradeStore.montarAutomatico();

		expect(gradeStore.turmaSelecionada('MAT0001')?.turma.docente).toBe('MARIA SOUZA');
	});

	it('turma com mais de um docente conta se qualquer um deles for preferido', () => {
		// O scraper junta os co-docentes com " / " (DBA/scraping/scraping_turmas.py).
		gradeStore.init(
			[
				materia('MAT0001', [
					['2M12', 'JOÃO LIMA'],
					['3M12', 'ANA COSTA / MARIA SOUZA']
				])
			],
			ctx
		);
		gradeStore.toggleDocentePreferido('MARIA SOUZA');

		gradeStore.montarAutomatico();

		expect(gradeStore.turmaSelecionada('MAT0001')?.turma.horario).toBe('3M12');
	});

	/**
	 * A invariante documentada em `horario-slots.ts`: preferência só desempata,
	 * nunca custa uma matéria. `atribuirBonusProfessores` soma +10 por turma, e a
	 * escada do store começa em `PESO_SATURADO` (1) — repassado cru, o bônus faria
	 * a turma preferida de OPT0001 valer mais que encaixar OPT0002 junto.
	 */
	it('a preferência desempata, mas nunca tira uma matéria da grade', () => {
		gradeStore.init(
			[
				materia(
					'OPT0001',
					[
						['2M12', 'MARIA SOUZA'],
						['3M12', 'JOÃO LIMA']
					],
					{ natureza: 'optativa' }
				),
				materia('OPT0002', [['2M12', 'ANA COSTA']], { natureza: 'optativa' })
			],
			ctx
		);
		gradeStore.definirSituacao(situacaoComOptativaCumprida());
		gradeStore.toggleDocentePreferido('MARIA SOUZA');

		const r = gradeStore.montarAutomatico();

		expect(r.naoAlocadas).toEqual([]);
		expect(gradeStore.turmaSelecionada('OPT0001')?.turma.docente).toBe('JOÃO LIMA');
	});
});
