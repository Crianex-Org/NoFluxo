/**
 * Linha "Vigente para o aluno" do card de período do admin (svelte/server) e a
 * fiação dela no dashboard.
 */
import { readFileSync } from 'node:fs';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import PeriodoVigenteCalendario from './PeriodoVigenteCalendario.svelte';
import type { PeriodoLetivo } from '$lib/utils/periodo-letivo';

const texto = (html: string) =>
	html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

const JANELAS_NULAS = { matricula: null, rematricula: null, matriculaExtraordinaria: null };
const BASE: PeriodoLetivo = {
	periodo: '2027.1',
	proximo: '2027.2',
	emAulas: false,
	periodoOferta: '2026.2',
	ofertaEstimada: true,
	fase: 'ferias',
	janelas: JANELAS_NULAS,
	dataInicio: '2027-03-15',
	dataFim: '2027-07-17'
};
const VERAO = {
	periodo: '2026.4',
	dataInicio: '2027-01-11',
	dataFim: '2027-02-17',
	janelas: {
		...JANELAS_NULAS,
		matricula: { inicio: '2026-12-22T00:00:00-03:00', fim: '2026-12-26T23:59:59-03:00' }
	}
};

describe('PeriodoVigenteCalendario', () => {
	it('matrícula do verão aberta: vigente 2026.4 e avisa que a RPC diverge', () => {
		const letivo: PeriodoLetivo = {
			...BASE,
			fase: 'matricula',
			origemFase: 'verao',
			periodoVigente: '2026.4',
			verao: { ...VERAO, vigente: true }
		};
		const { body } = render(PeriodoVigenteCalendario, {
			props: { letivo, periodoRpc: '2027.1', agora: new Date('2026-12-22T12:00:00-03:00') }
		});
		const t = texto(body);
		expect(t).toContain('Vigente para o aluno: 2026.4');
		expect(t).toContain('Matrícula do verão 2026.4 em andamento');
		expect(t).toContain('a RPC do banco diz 2027.1');
		expect(t).toContain('Verão 2026.4: aulas 11/01 a 17/02');
		expect(t).toContain('Matrícula 2026.4 aberta até 26/12');
	});

	it('verão ainda não aberto: vigente é o regular, verão listado como futuro', () => {
		const letivo: PeriodoLetivo = { ...BASE, periodoVigente: '2027.1', verao: { ...VERAO, vigente: false } };
		const { body } = render(PeriodoVigenteCalendario, {
			props: { letivo, periodoRpc: '2027.1', agora: new Date('2026-12-21T12:00:00-03:00') }
		});
		const t = texto(body);
		expect(t).toContain('Vigente para o aluno: 2027.1');
		expect(t).not.toContain('RPC do banco');
		expect(t).toContain('ainda não aberto');
		expect(t).toContain('Matrícula 2026.4: 22/12 a 26/12');
	});

	it('sem verão no calendário: diz isso', () => {
		const { body } = render(PeriodoVigenteCalendario, { props: { letivo: { ...BASE, verao: null } } });
		expect(texto(body)).toContain('Nenhum verão cadastrado no calendário.');
	});

	it('sem resposta do backend: não renderiza', () => {
		const { body } = render(PeriodoVigenteCalendario, { props: { letivo: null } });
		expect(texto(body).trim()).toBe('');
	});
});

describe('dashboard do admin', () => {
	const pagina = readFileSync(
		new URL('../../../../routes/(protected)/admin/dashboard/+page.svelte', import.meta.url),
		'utf8'
	);

	it('mostra o vigente do backend no card de período, ao lado do da RPC', () => {
		expect(pagina).toContain('getPeriodoLetivo()');
		expect(pagina).toMatch(/<PeriodoVigenteCalendario letivo=\{letivoAluno\} periodoRpc=\{periodo\.periodo\} \/>/);
	});
});
