/**
 * Issue #336 — docentes preferidos no Montador.
 *
 * Diferente do professor obrigatório (`docentesObrigatorios`, filtro rígido por
 * matéria), o preferido é uma lista única de nomes que só serve de desempate:
 * entre turmas que cabem, a do preferido ganha.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { gradeStore } from './grade.store.svelte';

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
