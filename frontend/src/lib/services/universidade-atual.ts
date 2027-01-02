/**
 * Universidade cujo catálogo (cursos, matrizes, matérias) o frontend mostra: a do aluno logado
 * (`users.universidade`, gravada no primeiro acesso). Visitante, modo anônimo e quem ainda não
 * escolheu veem a UnB. Os ids internos são globais, então só as consultas de entrada (listar,
 * buscar por nome, buscar por código) precisam deste filtro.
 */
import { get } from 'svelte/store';
import { browser } from '$app/environment';
import { authStore } from '$lib/stores/auth';
import { authService } from '$lib/services/auth.service';
import { ehUniversidade, type Universidade } from '$lib/config/universidades';

export const UNIVERSIDADE_PADRAO: Universidade = 'unb';

/** Leitura imediata do authStore; antes da sessão carregar, devolve a UnB. */
export function universidadeAtual(): Universidade {
	const u = get(authStore).user?.universidade;
	return ehUniversidade(u) ? u : UNIVERSIDADE_PADRAO;
}

/**
 * Como `universidadeAtual`, mas espera a sessão inicial carregar o usuário. As páginas buscam o
 * catálogo no onMount, que roda antes do onMount do layout que dispara a sessão: sem esperar, um
 * aluno da UFRN sem usuário no localStorage veria a lista da UnB.
 */
export async function universidadeDoCatalogo(): Promise<Universidade> {
	if (browser && get(authStore).isLoading) {
		try {
			await authService.ensureSessionBootstrapped();
		} catch {
			// Sem sessão legível: segue com o padrão.
		}
	}
	return universidadeAtual();
}
