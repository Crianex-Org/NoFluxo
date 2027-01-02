<!--
	Botão "Conectar SIGAA" (EPIC #394, F5; DEC-UFRN-002). Só aparece quando o backend diz que está
	disponível: conta da UFRN e integração configurada. Para quem é da UnB, ou se o status falhar,
	não renderiza nada.

	O aluno autoriza o acesso na página da própria UFRN; o NoFluxo não vê a senha. Se a UFRN trouxer o
	aluno de volta a esta página (?code=&state=), a conexão termina sozinha. Enquanto a credencial da
	UFRN devolver para outro endereço, o aluno cola aqui o endereço em que parou.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { PUBLIC_API_URL } from '$env/static/public';
	import { replaceState } from '$app/navigation';
	import { createSupabaseBrowserClient } from '$lib/supabase/client';
	import {
		concluirConexao,
		conectarSigaaScrape,
		desconectarSigaa,
		importarHistoricoSigaa,
		iniciarConexao,
		lerRetorno,
		mensagemErroSigaa,
		obterStatus,
		obterVinculosSigaa,
		selecionarVinculoSigaa,
		retornoVemParaCa,
		type CodigoErroSigaa,
		type Retorno,
		type SigaaDeps,
		type StatusSigaa,
		type VinculoSigaa
	} from '$lib/services/sigaa-conexao.service';
	import { uploadStore } from '$lib/stores/uploadStore';
	import type { UploadPdfResponse } from '$lib/services/upload.service';

	type Fase = 'carregando' | 'oculto' | 'desconectado' | 'aguardando' | 'conectado';

	let fase = $state<Fase>('carregando');
	let ocupado = $state(false);
	let status = $state<StatusSigaa | null>(null);
	let erro = $state<string | null>(null);
	let urlUfrn = $state<string | null>(null);
	let colado = $state('');
	let username = $state('');
	let password = $state('');
	let statePendente: string | null = null;
	let vinculos = $state<VinculoSigaa[]>([]);
	let vinculoEscolhido = $state<string>('');
	let trocandoVinculo = $state(false);
	let carregandoVinculos = $state(false);

	function deps(): SigaaDeps {
		return {
			fetch: (...args) => fetch(...args),
			baseUrl: PUBLIC_API_URL,
			getAccessToken: async () => {
				const { data } = await createSupabaseBrowserClient().auth.getSession();
				return data.session?.access_token ?? null;
			}
		};
	}

	function aplicar(s: StatusSigaa) {
		status = s;
		fase = !s.disponivel ? 'oculto' : s.conectado ? 'conectado' : 'desconectado';
		if (s.vinculos && s.vinculos.length > 0) {
			vinculos = s.vinculos;
		}
		if (s.id_discente_externo) {
			vinculoEscolhido = s.id_discente_externo;
			trocandoVinculo = false;
		} else if (s.conectado) {
			trocandoVinculo = true;
			if (vinculos.length === 0) {
				carregarVinculos();
			}
		}
	}

	async function carregarVinculos() {
		carregandoVinculos = true;
		erro = null;
		const r = await obterVinculosSigaa(deps());
		carregandoVinculos = false;
		if (r.tipo === 'ok') {
			vinculos = r.valor.vinculos;
			if (r.valor.selecionado) {
				vinculoEscolhido = r.valor.selecionado;
			} else if (vinculos.length > 0 && !vinculoEscolhido) {
				const primeiroAtivo = vinculos.find((v) => v.ativo);
				vinculoEscolhido = primeiroAtivo ? primeiroAtivo.id : vinculos[0].id;
			}
		} else {
			falhar(r.codigo, 'conectado');
		}
	}

	async function iniciarTrocaVinculo() {
		trocandoVinculo = true;
		if (vinculos.length === 0) {
			await carregarVinculos();
		}
	}

	async function confirmarVinculo() {
		if (!vinculoEscolhido) return;
		erro = null;
		ocupado = true;
		const r = await selecionarVinculoSigaa(deps(), vinculoEscolhido);
		ocupado = false;
		if (r.tipo === 'ok') {
			if (status) {
				status = {
					...status,
					id_discente_externo: r.valor.id_discente_externo,
					matricula: r.valor.matricula
				};
			}
			trocandoVinculo = false;
		} else {
			falhar(r.codigo, 'conectado');
		}
	}

	let importando = $state(false);

	async function importarHistorico() {
		erro = null;
		ocupado = true;
		importando = true;
		const r = await importarHistoricoSigaa(deps());
		ocupado = false;
		importando = false;
		if (r.tipo !== 'ok') return falhar(r.codigo, 'conectado');
		// Segue o fluxo do upload (casar, revisar, salvar); o card some quando o estado sai de 'initial'.
		await uploadStore.processarHistoricoSigaa(r.valor.dados as unknown as UploadPdfResponse);
	}

	function falhar(codigo: CodigoErroSigaa, volta: Fase) {
		erro = mensagemErroSigaa(codigo);
		fase = volta;
	}

	async function conectar() {
		erro = null;
		ocupado = true;
		const r = await iniciarConexao(deps());
		ocupado = false;
		if (r.tipo !== 'ok') return falhar(r.codigo, 'desconectado');
		statePendente = r.valor.state;
		if (retornoVemParaCa(r.valor.url, window.location.href)) {
			window.location.assign(r.valor.url);
			return;
		}
		urlUfrn = r.valor.url;
		colado = '';
		fase = 'aguardando';
		window.open(r.valor.url, '_blank', 'noopener');
	}

	async function concluir(retorno: Retorno) {
		erro = null;
		if (retorno.tipo === 'negado') {
			erro = 'Você não autorizou o acesso no SIGAA, então nada foi conectado.';
			fase = 'desconectado';
			return;
		}
		if (retorno.tipo === 'invalido') {
			erro = mensagemErroSigaa('PEDIDO_INVALIDO');
			return;
		}
		const state = retorno.state ?? statePendente;
		if (!state) return falhar('STATE_INVALIDO', 'desconectado');
		ocupado = true;
		const r = await concluirConexao(deps(), { code: retorno.code, state });
		ocupado = false;
		if (r.tipo === 'ok') {
			statePendente = null;
			urlUfrn = null;
			colado = '';
			aplicar(r.valor);
			return;
		}
		// O backend só descarta o state depois de validar o pedido; nos outros erros é preciso recomeçar.
		falhar(r.codigo, r.codigo === 'PEDIDO_INVALIDO' ? 'aguardando' : 'desconectado');
	}

	function cancelar() {
		statePendente = null;
		urlUfrn = null;
		colado = '';
		erro = null;
		fase = 'desconectado';
	}

	async function desconectar() {
		erro = null;
		ocupado = true;
		const r = await desconectarSigaa(deps());
		ocupado = false;
		if (r.tipo === 'ok') aplicar(r.valor);
		else falhar(r.codigo, 'conectado');
	}

	async function conectarComCredenciais() {
		if (!username.trim() || !password) return;
		erro = null;
		ocupado = true;
		const r = await conectarSigaaScrape(deps(), { username: username.trim(), password });
		password = '';
		ocupado = false;
		if (r.tipo === 'ok') {
			username = '';
			aplicar(r.valor);
		} else {
			falhar(r.codigo, 'desconectado');
		}
	}

	async function handleSubmit() {
		if (username.trim() && password) {
			await conectarComCredenciais();
		} else {
			await conectar();
		}
	}

	onMount(async () => {
		const r = await obterStatus(deps());
		if (r.tipo !== 'ok') {
			fase = 'oculto';
			return;
		}
		aplicar(r.valor);
		const aqui = new URL(window.location.href);
		if (!r.valor.disponivel || !(aqui.searchParams.has('code') || aqui.searchParams.has('error')))
			return;
		// Retorno direto da UFRN: tira o código do endereço antes de qualquer outra coisa.
		const retorno = lerRetorno(aqui.href);
		for (const k of ['code', 'state', 'error', 'error_description']) aqui.searchParams.delete(k);
		replaceState(aqui.pathname + aqui.search + aqui.hash, {});
		await concluir(retorno);
	});

	function dataCurta(iso: string | null): string {
		if (!iso) return '';
		const d = new Date(iso);
		return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR');
	}
</script>

{#if fase !== 'carregando' && fase !== 'oculto'}
	<section
		class="bg-card border-border mb-6 rounded-2xl border p-5 text-left shadow-sm sm:p-6"
		aria-labelledby="sigaa-titulo"
		aria-busy={ocupado}
	>
		<h2 id="sigaa-titulo" class="text-foreground text-base font-semibold">SIGAA da UFRN</h2>

		{#if fase === 'conectado'}
			<p class="text-muted-foreground mt-1 text-sm">
				Conectado como <strong class="text-foreground"
					>{status?.login ?? 'sua conta da UFRN'}</strong
				>{#if status?.matricula}&nbsp;(Matrícula: {status.matricula}){/if}{#if status?.conectadoEm}&nbsp;desde {dataCurta(status.conectadoEm)}{/if}.
			</p>

			{#if trocandoVinculo || !status?.id_discente_externo}
				<div class="mt-4">
					{#if carregandoVinculos}
						<p class="text-muted-foreground text-sm">Carregando vínculos acadêmicos...</p>
					{:else}
						<fieldset class="border-border rounded-xl border p-4">
							<legend class="text-foreground text-sm font-semibold">
								Selecione seu vínculo / curso
							</legend>

							{#if vinculos.length === 0}
								<p class="text-muted-foreground mt-2 text-xs">
									Nenhum vínculo encontrado para esta conta.
								</p>
							{:else}
								{#if vinculos.every((v) => !v.ativo)}
									<p class="text-muted-foreground mt-1 mb-2 text-xs">
										Nenhum vínculo ativo encontrado no SIGAA. Mostrando vínculos anteriores / concluídos:
									</p>
								{/if}
								<div class="mt-2 space-y-2">
									{#each vinculos as v (v.id)}
										<label
											class="hover:bg-muted/30 border-border flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm transition"
										>
											<input
												type="radio"
												name="sigaa-vinculo"
												value={v.id}
												bind:group={vinculoEscolhido}
												class="mt-1"
												disabled={ocupado}
											/>
											<div>
												<p class="text-foreground font-medium">
													{v.curso || 'Curso não identificado'}
												</p>
												<p class="text-muted-foreground text-xs">
													Matrícula: {v.matricula || 'N/A'} • {v.tipo || 'Aluno'}
													<span
														class={v.ativo
															? 'text-emerald-700 dark:text-emerald-400 font-medium'
															: 'text-amber-700 dark:text-amber-400 font-medium'}
													>
														• {v.ativo ? 'Ativo' : 'Inativo'}
													</span>
												</p>
											</div>
										</label>
									{/each}
								</div>
							{/if}

							<div class="mt-4 flex flex-wrap items-center gap-3">
								<button
									type="button"
									class="sigaa-primario"
									onclick={confirmarVinculo}
									disabled={ocupado || !vinculoEscolhido}
								>
									Confirmar vínculo
								</button>
								{#if status?.id_discente_externo}
									<button
										type="button"
										class="sigaa-secundario"
										onclick={() => (trocandoVinculo = false)}
										disabled={ocupado}
									>
										Cancelar
									</button>
								{/if}
								<button
									type="button"
									class="sigaa-secundario ml-auto"
									onclick={desconectar}
									disabled={ocupado}
								>
									Desconectar
								</button>
							</div>
						</fieldset>
					{/if}
				</div>
			{:else}
				<div class="mt-4 flex flex-wrap items-center gap-3">
					<button type="button" class="sigaa-primario" onclick={importarHistorico} disabled={ocupado}>
						{importando ? 'Importando histórico...' : 'Importar histórico do SIGAA'}
					</button>
					<button type="button" class="sigaa-secundario" onclick={desconectar} disabled={ocupado}>
						Desconectar
					</button>
					<button
						type="button"
						class="text-muted-foreground hover:text-foreground text-xs underline"
						onclick={iniciarTrocaVinculo}
						disabled={ocupado}
					>
						Trocar vínculo / curso
					</button>
				</div>
			{/if}
		{:else if fase === 'aguardando'}
			<ol class="text-muted-foreground mt-2 list-decimal space-y-1 pl-5 text-sm">
				<li>
					Entre com seu usuário da UFRN na aba que abriu.
					{#if urlUfrn}
						Não abriu?
						<a
							href={urlUfrn}
							target="_blank"
							rel="noopener noreferrer"
							class="text-foreground font-medium underline">Abrir o login da UFRN</a
						>.
					{/if}
				</li>
				<li>
					No fim, a UFRN leva você para uma página com um endereço longo. Copie o endereço inteiro
					da barra do navegador.
				</li>
				<li>Cole abaixo e conclua.</li>
			</ol>
			<form
				class="mt-4 flex flex-col gap-2 sm:flex-row"
				onsubmit={(e) => {
					e.preventDefault();
					concluir(lerRetorno(colado));
				}}
			>
				<label for="sigaa-retorno" class="sr-only">Endereço da página de retorno da UFRN</label>
				<input
					id="sigaa-retorno"
					class="bg-background text-foreground border-border min-w-0 flex-1 rounded-xl border px-3 py-2.5 text-sm"
					bind:value={colado}
					autocomplete="off"
					spellcheck="false"
					placeholder="https://..."
				/>
				<button type="submit" class="sigaa-primario" disabled={ocupado || !colado.trim()}>
					Concluir conexão
				</button>
			</form>
			<button type="button" class="text-muted-foreground mt-3 text-sm underline" onclick={cancelar}>
				Cancelar
			</button>
		{:else}
			<p class="text-muted-foreground mt-1 text-sm">
				Conecte sua conta do SIGAA para importar seu histórico acadêmico diretamente da UFRN, sem necessidade de PDF.
			</p>

			<form
				class="mt-4 flex flex-col gap-3"
				onsubmit={(e) => {
					e.preventDefault();
					handleSubmit();
				}}
			>
				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<div>
						<label for="sigaa-usuario" class="text-foreground block text-xs font-medium">Usuário do SIGAA</label>
						<input
							id="sigaa-usuario"
							class="bg-background text-foreground border-border mt-1 w-full rounded-xl border px-3 py-2 text-sm"
							bind:value={username}
							autocomplete="username"
							placeholder="Login ou matrícula"
							disabled={ocupado}
						/>
					</div>
					<div>
						<label for="sigaa-senha" class="text-foreground block text-xs font-medium">Senha do SIGAA</label>
						<input
							id="sigaa-senha"
							type="password"
							class="bg-background text-foreground border-border mt-1 w-full rounded-xl border px-3 py-2 text-sm"
							bind:value={password}
							autocomplete="current-password"
							placeholder="Sua senha do SIGAA"
							disabled={ocupado}
						/>
					</div>
				</div>

				<div class="flex flex-wrap items-center gap-3 pt-1">
					<button type="submit" class="sigaa-primario" disabled={ocupado}>
						Conectar SIGAA
					</button>

					{#if username.trim() || password}
						<button
							type="button"
							class="text-muted-foreground hover:text-foreground text-xs underline"
							onclick={conectar}
							disabled={ocupado}
						>
							Ou autorizar pelo navegador externo
						</button>
					{/if}
				</div>
			</form>
		{/if}

		{#if erro}
			<p role="alert" class="text-foreground border-border mt-4 border-l-2 pl-3 text-sm">{erro}</p>
		{/if}
	</section>
{/if}

<style>
	.sigaa-primario {
		border-radius: 0.75rem;
		padding: 0.625rem 1.25rem;
		font-size: 0.875rem;
		font-weight: 600;
		background: hsl(var(--primary));
		color: hsl(var(--primary-foreground));
		transition: box-shadow 150ms;
	}
	.sigaa-primario:hover:not(:disabled) {
		box-shadow: 0 0 0 3px hsl(var(--primary) / 0.25);
	}
	.sigaa-secundario {
		border-radius: 0.75rem;
		padding: 0.625rem 1.25rem;
		font-size: 0.875rem;
		font-weight: 500;
		border: 1px solid hsl(var(--border));
		color: hsl(var(--foreground));
		transition: background 150ms;
	}
	.sigaa-secundario:hover:not(:disabled) {
		background: hsl(var(--secondary) / 0.55);
	}
	.sigaa-primario:disabled,
	.sigaa-secundario:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}
	.sigaa-primario:focus-visible,
	.sigaa-secundario:focus-visible {
		outline: 2px solid hsl(var(--ring));
		outline-offset: 2px;
	}
</style>
