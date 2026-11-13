<script lang="ts">
	/**
	 * Máquina de estados da exclusão de conta (plano 2026-10-18, §3.2/§3.3).
	 * NÃO registra listener de auth (regra global do deadlock do auth-js): lê a sessão com
	 * getSession() fora de qualquer callback e o authStore por assinatura de store.
	 */
	import { onMount, tick, untrack } from 'svelte';
	import { PUBLIC_API_URL } from '$env/static/public';
	import { authStore } from '$lib/stores/auth';
	import { createSupabaseBrowserClient } from '$lib/supabase/client';
	import {
		acompanharStatus,
		confirmacaoValida,
		consultarStatus,
		chaveReenviado,
		criarReenvioStore,
		gerarPedidoId,
		obterResumo,
		solicitarExclusao,
		type ContaExclusaoDeps,
		type ResultadoExclusao,
		type ResumoConta
	} from '$lib/services/conta-exclusao.service';
	import {
		CHAVE_PEDIDO_ID,
		codigoValido,
		enviarCodigoEmail,
		formatarContagem,
		gravarUserIdEsperado,
		lerUserIdEsperado,
		limparUserIdEsperado,
		reautenticacaoRecente,
		reautenticarComGoogle,
		reautenticarComSenha,
		segundosParaReenviar,
		verificarCodigoEmail
	} from '$lib/services/reautenticar';

	const CONTATO = 'contato@crianex.com';

	type Fase =
		| 'carregando'
		| 'deslogado'
		| 'resumo'
		| 'reauth'
		| 'confirmar'
		| 'processando'
		| 'resultado';
	type TipoResultado =
		| 'sucesso'
		| 'nada_apagado'
		| 'conta_mudou'
		| 'conta_diferente'
		| 'conta_bloqueada'
		| 'bloqueio'
		| 'rate_limit'
		| 'indisponivel'
		| 'falha'
		| 'pedido_nao_registrado'
		| 'tempo_esgotado';

	let fase = $state<Fase>('carregando');
	let resultado = $state<{ tipo: TipoResultado; protocolo?: string; bloqueio?: string } | null>(
		null
	);
	let aviso = $state('');
	let erro = $state('');
	let progresso = $state('');

	let email = $state('');
	let userId = $state('');
	let provedores = $state<string[]>([]);
	let accessToken = $state<string | null>(null);
	let resumo = $state<ResumoConta | null>(null);
	let resumoErro = $state(false);

	// reautenticação
	let senha = $state('');
	let ocupado = $state(false);
	let codigoEnviado = $state(false);
	let codigo = $state('');
	let reenvioInicio = $state<number | null>(null);
	let agora = $state(Date.now());
	let anuncioReenvio = $state('');

	// confirmação
	let pedidoId = $state('');
	let textoConfirmacao = $state('');
	let entendo = $state(false);
	let copiado = $state(false);

	let iniciou = false;
	let destruido = false;

	const temSenha = $derived(provedores.includes('email'));
	const temGoogle = $derived(provedores.includes('google'));
	const restanteReenvio = $derived(segundosParaReenviar(reenvioInicio, agora));
	const podeExcluir = $derived(confirmacaoValida(textoConfirmacao) && entendo && !ocupado);

	function cliente() {
		return createSupabaseBrowserClient();
	}

	function sessaoStorage(): Storage | null {
		try {
			return typeof sessionStorage === 'undefined' ? null : sessionStorage;
		} catch {
			return null;
		}
	}

	function depsApi(): ContaExclusaoDeps {
		return {
			fetch: (...args) => fetch(...args),
			baseUrl: PUBLIC_API_URL,
			getAccessToken: async () => {
				const { data } = await cliente().auth.getSession();
				return data.session?.access_token ?? null;
			},
			reenvio: criarReenvioStore(sessaoStorage())
		};
	}

	function guardarPedido(id: string) {
		pedidoId = id;
		try {
			sessaoStorage()?.setItem(CHAVE_PEDIDO_ID, id);
		} catch {
			/* sem sessionStorage: o protocolo continua na tela */
		}
	}

	/**
	 * Esquece o pedido desta aba (pedido_id, user_id_esperado e a marca de reenvio). Chamado em todo
	 * estado terminal: o protocolo continua na tela, mas a próxima visita não retoma um pedido
	 * encerrado (nem o de outra conta).
	 */
	function esquecerPedido(id?: string | null) {
		const antigo = id ?? sessaoStorage()?.getItem(CHAVE_PEDIDO_ID) ?? null;
		try {
			sessaoStorage()?.removeItem(CHAVE_PEDIDO_ID);
			if (antigo) sessaoStorage()?.removeItem(chaveReenviado(antigo));
		} catch {
			/* ignora */
		}
		limparUserIdEsperado();
	}

	function ir(f: Fase) {
		fase = f;
		erro = '';
	}

	// Foco no título de cada estado novo (WCAG 2.4.3).
	$effect(() => {
		void resultado;
		// O carregamento inicial não rouba o foco (a página abre no topo, com o h1 e os passos).
		if (fase === 'carregando') return;
		void tick().then(() => document.getElementById('estado-titulo')?.focus());
	});

	// Aviso de saída enquanto processa.
	$effect(() => {
		if (fase !== 'processando') return;
		const aoSair = (e: BeforeUnloadEvent) => {
			e.preventDefault();
			e.returnValue = '';
		};
		window.addEventListener('beforeunload', aoSair);
		return () => window.removeEventListener('beforeunload', aoSair);
	});

	// Contagem do reenvio (setInterval, não é listener de auth).
	$effect(() => {
		if (reenvioInicio === null) return;
		const t = setInterval(() => {
			agora = Date.now();
			if (segundosParaReenviar(reenvioInicio, agora) === 0) {
				anuncioReenvio = 'Você já pode reenviar o código.';
				clearInterval(t);
			}
		}, 1000);
		return () => clearInterval(t);
	});

	// Sai do fluxo se a sessão acabar (outra aba, SIGNED_OUT) antes de processar.
	$effect(() => {
		const logado = $authStore.isAuthenticated;
		if (!logado && (fase === 'resumo' || fase === 'reauth' || fase === 'confirmar')) {
			untrack(() => ir('deslogado'));
		}
	});

	// Bootstrap: espera o authStore resolver e só então decide o estado.
	$effect(() => {
		if (!$authStore.isLoading && !iniciou) {
			iniciou = true;
			untrack(() => void iniciar());
		}
	});

	onMount(() => {
		return () => {
			destruido = true;
		};
	});

	async function iniciar() {
		const params = new URLSearchParams(window.location.search);
		if (params.get('aviso') === 'outra_conta_google') {
			aviso =
				'Você escolheu outra conta Google. Por segurança, saímos da sua sessão. Entre de novo com a conta que quer excluir.';
		} else if (params.get('aviso') === 'reauth_falhou') {
			aviso = 'Não foi possível confirmar a sua identidade. Tente de novo.';
		}

		// Retomada: pedido desta aba ainda em andamento (antes do resumo e do login).
		let pedidoSalvo = sessaoStorage()?.getItem(CHAVE_PEDIDO_ID) ?? null;
		const esperadoSalvo = lerUserIdEsperado();
		if (pedidoSalvo && esperadoSalvo) {
			// A sessão vive em cookies: se já há outra conta logada nesta aba, o pedido salvo é de
			// outra pessoa. Descarta e segue como visita nova (sem sucesso, sem signOut).
			try {
				const { data } = await cliente().auth.getSession();
				if (data.session && data.session.user.id !== esperadoSalvo) {
					esquecerPedido(pedidoSalvo);
					pedidoSalvo = null;
				}
			} catch {
				/* sem leitura de sessão: segue com a retomada */
			}
		}
		if (pedidoSalvo && esperadoSalvo) {
			const r = await consultarStatus(pedidoSalvo, depsApi());
			if (r.tipo === 'status') {
				pedidoId = pedidoSalvo;
				if (r.status === 'em_andamento') {
					ir('processando');
					await acompanhar(pedidoSalvo);
					return;
				}
				if (r.status === 'concluida') {
					await finalizarSucesso(pedidoSalvo);
					return;
				}
				// falhou_sem_efeito
				await terminarSemEfeito(pedidoSalvo);
				return;
			}
		}

		if (!$authStore.isAuthenticated) {
			ir('deslogado');
			return;
		}
		await carregarResumo(params.get('etapa') === 'confirmar');
	}

	async function carregarResumo(pularParaConfirmar = false) {
		const { data } = await cliente().auth.getSession();
		const sessao = data.session;
		if (!sessao) {
			ir('deslogado');
			return;
		}
		email = sessao.user.email ?? '';
		userId = sessao.user.id;
		accessToken = sessao.access_token;
		const meta = (sessao.user.app_metadata ?? {}) as { providers?: string[]; provider?: string };
		provedores = meta.providers ?? (meta.provider ? [meta.provider] : []);

		const r = await obterResumo(depsApi());
		if (r.tipo === 'ok') {
			resumo = r.resumo;
			if (
				pularParaConfirmar &&
				!r.resumo.bloqueio &&
				lerUserIdEsperado() === userId &&
				reautenticacaoRecente(accessToken)
			) {
				entrarConfirmar();
				return;
			}
			ir('resumo');
		} else if (r.tipo === 'indisponivel') {
			resultado = { tipo: 'indisponivel' };
			ir('resultado');
		} else if (r.tipo === 'sessao') {
			ir('deslogado');
		} else {
			resumoErro = true;
			resultado = { tipo: r.tipo === 'rate_limit' ? 'rate_limit' : 'falha' };
			ir('resultado');
		}
	}

	function continuar() {
		if (resumo?.bloqueio) return;
		gravarUserIdEsperado(userId);
		if (reautenticacaoRecente(accessToken)) entrarConfirmar();
		else ir('reauth');
	}

	function entrarConfirmar() {
		const salvo = sessaoStorage()?.getItem(CHAVE_PEDIDO_ID) ?? null;
		guardarPedido(salvo ?? gerarPedidoId());
		textoConfirmacao = '';
		entendo = false;
		ir('confirmar');
	}

	// ---- reautenticação ----
	async function entrarComSenha(e: SubmitEvent) {
		e.preventDefault();
		if (ocupado || !senha) return;
		ocupado = true;
		erro = '';
		const r = await reautenticarComSenha({ email, senha, userIdEsperado: userId });
		ocupado = false;
		senha = '';
		if (r.ok) {
			await depoisDeReautenticar();
		} else if (r.motivo === 'outra_conta') {
			aviso =
				'Você entrou com outra conta. Por segurança, saímos da sessão. Entre de novo com a conta que quer excluir.';
			ir('deslogado');
		} else {
			erro = r.mensagem;
		}
	}

	async function depoisDeReautenticar() {
		// O token novo carrega o `amr` recente; relê a sessão (fora de qualquer callback de auth).
		const { data } = await cliente().auth.getSession();
		if (data.session) accessToken = data.session.access_token;
		entrarConfirmar();
	}

	async function pedirCodigo() {
		if (ocupado) return;
		ocupado = true;
		erro = '';
		anuncioReenvio = '';
		const r = await enviarCodigoEmail({ email, userIdEsperado: userId });
		ocupado = false;
		if (r.ok) {
			codigoEnviado = true;
		} else if (r.motivo === 'rate_limit') {
			// 429: a contagem recomeça.
			codigoEnviado = true;
			erro = r.mensagem;
		} else {
			erro = r.mensagem;
			return;
		}
		agora = Date.now();
		reenvioInicio = agora;
	}

	async function confirmarCodigo(e: SubmitEvent) {
		e.preventDefault();
		if (ocupado) return;
		if (!codigoValido(codigo)) {
			erro = 'Digite o código enviado para o seu email.';
			return;
		}
		ocupado = true;
		erro = '';
		const r = await verificarCodigoEmail({ email, codigo, userIdEsperado: userId });
		ocupado = false;
		if (r.ok) {
			codigo = '';
			await depoisDeReautenticar();
		} else if (r.motivo === 'outra_conta') {
			aviso =
				'Você entrou com outra conta. Por segurança, saímos da sessão. Entre de novo com a conta que quer excluir.';
			ir('deslogado');
		} else {
			erro = r.mensagem;
		}
	}

	async function entrarComGoogle() {
		if (ocupado) return;
		ocupado = true;
		erro = '';
		const r = await reautenticarComGoogle({ userIdEsperado: userId });
		if (!r.ok) {
			ocupado = false;
			erro = r.mensagem;
		}
	}

	// ---- confirmação e envio ----
	async function copiarProtocolo() {
		try {
			await navigator.clipboard.writeText(pedidoId);
			copiado = true;
		} catch {
			copiado = false;
			erro = 'Não foi possível copiar. Selecione o número e copie manualmente.';
		}
	}

	async function excluir() {
		if (!podeExcluir) return;
		ocupado = true;
		erro = '';
		const esperado = lerUserIdEsperado() ?? userId;

		// A sessão vive em cookies compartilhados entre as abas: relê antes do POST.
		const { data } = await cliente().auth.getSession();
		if (!data.session || data.session.user.id !== esperado) {
			ocupado = false;
			resultado = { tipo: 'conta_mudou' };
			ir('resultado');
			return;
		}

		ir('processando');
		progresso = 'Excluindo… não feche esta página.';
		const r = await solicitarExclusao(
			{ pedidoId, confirmacao: textoConfirmacao, userIdEsperado: esperado },
			depsApi()
		);
		await tratar(r);
	}

	async function tratar(r: ResultadoExclusao) {
		switch (r.tipo) {
			case 'concluida':
				await finalizarSucesso(r.protocolo);
				return;
			case 'em_andamento':
				await acompanhar(r.pedidoId);
				return;
			case 'pedido_ativo':
				// Outro protocolo já está ativo para esta conta: acompanha-o, sem novo POST.
				guardarPedido(r.pedidoId);
				aviso = 'Já existe um pedido de exclusão em andamento para esta conta.';
				await acompanhar(r.pedidoId);
				return;
			case 'reautenticar':
				ocupado = false;
				aviso = 'Confirme sua identidade de novo para continuar.';
				ir('reauth');
				return;
			case 'pedido_encerrado':
				ocupado = false;
				// O pedido encerrado sai do armazenamento; o fluxo continua com um protocolo novo
				// para a mesma conta.
				esquecerPedido(pedidoId);
				gravarUserIdEsperado(userId);
				guardarPedido(gerarPedidoId());
				aviso =
					'O pedido anterior terminou sem apagar nada. Confirme de novo para tentar outra vez.';
				ir('confirmar');
				return;
			case 'nada_apagado':
				await terminarSemEfeito(pedidoId);
				return;
			case 'bloqueio':
				resultado = { tipo: 'bloqueio', bloqueio: r.codigo };
				break;
			default:
				resultado = { tipo: r.tipo as TipoResultado };
		}
		ocupado = false;
		ir('resultado');
	}

	async function acompanhar(id: string) {
		ir('processando');
		progresso = `Seu pedido está sendo processado; ele termina automaticamente. Protocolo: ${id}`;
		const r = await acompanharStatus(id, depsApi(), {
			cancelado: () => destruido,
			aoConsultar: () => {
				progresso = `Seu pedido está sendo processado; ele termina automaticamente. Protocolo: ${id}`;
			}
		});
		if (r.tipo === 'concluida') await finalizarSucesso(id);
		else if (r.tipo === 'nada_apagado') await terminarSemEfeito(id);
		else if (r.tipo === 'desconhecido') {
			// 404: o servidor nunca recebeu este pedido (ex.: a consulta inicial falhou com 429).
			// Nada foi registrado nem apagado; a sessão continua valendo.
			esquecerPedido(id);
			ocupado = false;
			resultado = { tipo: 'pedido_nao_registrado', protocolo: id };
			ir('resultado');
		} else if (r.tipo === 'cancelado') return;
		else {
			ocupado = false;
			resultado = { tipo: 'tempo_esgotado', protocolo: id };
			ir('resultado');
		}
	}

	async function encerrarSessaoLocal() {
		try {
			await cliente().auth.signOut({ scope: 'local' });
		} catch {
			/* erro ignorado: a conta já foi tratada no servidor */
		}
		authStore.clear();
	}

	async function terminarSemEfeito(id?: string | null) {
		ocupado = false;
		esquecerPedido(id);
		await encerrarSessaoLocal();
		resultado = { tipo: 'nada_apagado' };
		ir('resultado');
	}

	function limparArmazenamentoLocal() {
		try {
			const preservar = new Set(['theme', 'nofluxo_a11y']);
			for (const k of Object.keys(localStorage)) {
				if (!preservar.has(k)) localStorage.removeItem(k);
			}
		} catch {
			/* ignora */
		}
	}

	async function finalizarSucesso(protocolo: string) {
		ocupado = false;
		esquecerPedido(protocolo);
		resultado = { tipo: 'sucesso', protocolo };
		ir('resultado');
		await encerrarSessaoLocal();
		limparArmazenamentoLocal();
	}

	function rotulo(chave: string): string {
		return chave.replace(/_/g, ' ');
	}

	const contagensVisiveis = $derived(
		Object.entries(resumo?.contagens ?? {}).filter(([, n]) => n > 0)
	);
</script>

<section class="fluxo" aria-labelledby="estado-titulo" aria-busy={fase === 'carregando'}>
	{#if aviso}
		<p class="aviso" role="status">{aviso}</p>
	{/if}

	{#if fase === 'carregando'}
		<div class="skeleton" aria-hidden="true"></div>
		<h2 id="estado-titulo" tabindex="-1" class="sr-only">Carregando</h2>
		<p class="sr-only">Carregando a sua sessão…</p>
	{:else if fase === 'deslogado'}
		<h2 id="estado-titulo" tabindex="-1">Entre para continuar</h2>
		<p>
			Para excluir sua conta, entre com ela nesta página. O mesmo login vale para o site e para o
			app.
		</p>
		<a class="botao" href="/login?redirect=%2Fexcluir-conta">Entrar para continuar</a>
		<div class="destaque">
			<p>
				<strong>Não consegue entrar?</strong> Se você nunca confirmou o email ou perdeu o acesso,
				peça a exclusão por email, com resposta em até 15 dias:
				<a href="mailto:{CONTATO}?subject=Privacidade%20%E2%80%94%20NoFluxo%20dos%20Estudos"
					>{CONTATO}</a
				>.
			</p>
		</div>
	{:else if fase === 'resumo'}
		<h2 id="estado-titulo" tabindex="-1">Confira o que será apagado</h2>
		<p>Você está conectado como <strong>{email}</strong>.</p>
		{#if contagensVisiveis.length > 0}
			<ul>
				{#each contagensVisiveis as [chave, n] (chave)}
					<li>{n} {rotulo(chave)}</li>
				{/each}
			</ul>
		{/if}
		<ul>
			<li>Um simulado em andamento será perdido.</li>
			<li>
				Comentários seus, inclusive os denunciados, serão apagados; respostas de outras pessoas
				ficam sem o comentário original.
			</li>
		</ul>
		{#if resumo?.bloqueio}
			<div class="erro" role="alert">
				{#if resumo.bloqueio === 'CONTA_ADMIN'}
					<p>
						Esta conta tem papel de administração e não pode ser excluída pela página. Outro
						superadmin precisa remover o papel antes.
					</p>
				{:else}
					<p>
						Esta conta tem autoria editorial ou de moderação, que precisa de um responsável. O
						mantenedor transfere a autoria e você recebe o link de volta.
					</p>
				{/if}
				<p>Escreva para <a href="mailto:{CONTATO}">{CONTATO}</a>.</p>
			</div>
		{:else}
			<button type="button" class="botao" onclick={continuar}>Continuar</button>
		{/if}
	{:else if fase === 'reauth'}
		<h2 id="estado-titulo" tabindex="-1">Passo 1 de 2: confirme sua identidade</h2>
		<p>Por segurança, entre de novo com a conta <strong>{email}</strong>.</p>
		{#if erro}<p class="erro" role="alert" id="erro-reauth">{erro}</p>{/if}

		{#if temSenha}
			<form onsubmit={entrarComSenha} class="bloco">
				<h3>Com a senha</h3>
				<label for="reauth-email">Email da conta</label>
				<input id="reauth-email" type="email" value={email} readonly autocomplete="username" />
				<label for="reauth-senha">Senha</label>
				<input
					id="reauth-senha"
					type="password"
					bind:value={senha}
					autocomplete="current-password"
					aria-invalid={erro ? 'true' : undefined}
					aria-describedby={erro ? 'erro-reauth' : undefined}
				/>
				<button type="submit" class="botao" disabled={ocupado || !senha}
					>Confirmar com a senha</button
				>
			</form>
		{/if}

		<div class="bloco">
			<h3>Com um código por email</h3>
			{#if !codigoEnviado}
				<p id="ajuda-codigo">Enviaremos um código para {email}.</p>
				<button type="button" class="botao secundario" onclick={pedirCodigo} disabled={ocupado}>
					Enviar código por email
				</button>
			{:else}
				<form onsubmit={confirmarCodigo}>
					<label for="reauth-codigo">Código enviado para o seu email</label>
					<input
						id="reauth-codigo"
						type="text"
						inputmode="numeric"
						autocomplete="one-time-code"
						bind:value={codigo}
						aria-describedby="ajuda-reenvio"
						aria-invalid={erro ? 'true' : undefined}
					/>
					<button type="submit" class="botao" disabled={ocupado || !codigoValido(codigo)}>
						Confirmar código
					</button>
				</form>
				<p id="ajuda-reenvio">
					<button
						type="button"
						class="botao secundario"
						onclick={pedirCodigo}
						disabled={ocupado || restanteReenvio > 0}
					>
						{restanteReenvio > 0
							? `Reenviar em ${formatarContagem(restanteReenvio)}`
							: 'Reenviar código'}
					</button>
				</p>
				<p class="sr-only" aria-live="polite">{anuncioReenvio}</p>
			{/if}
		</div>

		{#if temGoogle}
			<div class="bloco">
				<h3>Com o Google</h3>
				<p>Escolha a mesma conta Google que você usa no NoFluxo.</p>
				<button type="button" class="botao secundario" onclick={entrarComGoogle} disabled={ocupado}>
					Continuar com o Google
				</button>
			</div>
		{/if}
	{:else if fase === 'confirmar'}
		<h2 id="estado-titulo" tabindex="-1">Passo 2 de 2: confirme a exclusão</h2>
		<div class="protocolo">
			<p>
				Protocolo do pedido: <code id="protocolo-valor">{pedidoId}</code>
			</p>
			<button type="button" class="botao secundario" onclick={copiarProtocolo}
				>Copiar protocolo</button
			>
			{#if copiado}<span role="status">Protocolo copiado.</span>{/if}
			<p class="dica">
				Guarde este número. Se a página fechar, ele serve para consultar o pedido com o suporte.
			</p>
		</div>
		{#if erro}<p class="erro" role="alert">{erro}</p>{/if}
		<label for="confirmar-texto">Digite EXCLUIR para confirmar</label>
		<input
			id="confirmar-texto"
			type="text"
			bind:value={textoConfirmacao}
			autocomplete="off"
			autocapitalize="characters"
			spellcheck="false"
		/>
		<label class="checkbox">
			<input type="checkbox" bind:checked={entendo} />
			Entendo que a exclusão é permanente e vale para o site e o app
		</label>
		<button type="button" class="botao perigo" disabled={!podeExcluir} onclick={excluir}>
			Excluir minha conta
		</button>
	{:else if fase === 'processando'}
		<h2 id="estado-titulo" tabindex="-1">Excluindo…</h2>
		<p aria-live="polite" role="status">{progresso}</p>
		<button type="button" class="botao perigo" disabled>Excluindo…</button>
	{:else if fase === 'resultado' && resultado}
		{#if resultado.tipo === 'sucesso'}
			<h2 id="estado-titulo" tabindex="-1">Sua conta foi excluída</h2>
			<p>
				Protocolo: <code>{resultado.protocolo}</code>. Guarde este número: é a única chave para
				falar do pedido depois.
			</p>
			<p>
				O que ficou retido está descrito em “O que fica guardado” abaixo. Você foi desconectado em
				todos os aparelhos.
			</p>
			<p>
				No celular: desinstale o app NoFluxo dos Estudos ou limpe os dados do app para apagar a
				cópia local.
			</p>
		{:else if resultado.tipo === 'nada_apagado'}
			<h2 id="estado-titulo" tabindex="-1">Nada foi apagado</h2>
			<p role="alert">
				Nada foi apagado. Por segurança, você foi desconectado em todos os aparelhos, inclusive no
				app. Entre de novo para tentar outra vez ou use o email
				<a href="mailto:{CONTATO}">{CONTATO}</a>.
			</p>
			<a class="botao" href="/login?redirect=%2Fexcluir-conta">Entrar de novo</a>
		{:else if resultado.tipo === 'conta_mudou'}
			<h2 id="estado-titulo" tabindex="-1">A conta mudou</h2>
			<p role="alert">
				A conta conectada mudou em outra aba. Nada foi apagado. Recarregue a página.
			</p>
		{:else if resultado.tipo === 'conta_diferente'}
			<h2 id="estado-titulo" tabindex="-1">A conta mudou</h2>
			<p role="alert">
				A conta conectada mudou. Nada foi apagado. Recarregue a página e confira a conta.
			</p>
		{:else if resultado.tipo === 'conta_bloqueada'}
			<h2 id="estado-titulo" tabindex="-1">Conta bloqueada</h2>
			<p role="alert">
				Sua conta está bloqueada; a exclusão automática não está disponível. Escreva para
				<a href="mailto:{CONTATO}">{CONTATO}</a>.
			</p>
		{:else if resultado.tipo === 'bloqueio'}
			<h2 id="estado-titulo" tabindex="-1">Exclusão por email</h2>
			<p role="alert">
				{resultado.bloqueio === 'CONTA_ADMIN'
					? 'Esta conta tem papel de administração.'
					: 'Esta conta tem autoria editorial ou de moderação.'}
				O mantenedor transfere a autoria e você recebe o link de volta. Escreva para
				<a href="mailto:{CONTATO}">{CONTATO}</a>.
			</p>
		{:else if resultado.tipo === 'rate_limit'}
			<h2 id="estado-titulo" tabindex="-1">Muitas tentativas</h2>
			<p role="alert">Muitas tentativas; tente mais tarde.</p>
		{:else if resultado.tipo === 'indisponivel'}
			<h2 id="estado-titulo" tabindex="-1">Exclusão automática indisponível</h2>
			<p role="alert">
				Exclusão automática temporariamente desligada; nada foi apagado. Peça por email:
				<a href="mailto:{CONTATO}">{CONTATO}</a>.
			</p>
		{:else if resultado.tipo === 'pedido_nao_registrado'}
			<h2 id="estado-titulo" tabindex="-1">O pedido não foi registrado</h2>
			<p role="alert">
				Não encontramos o pedido <code>{resultado.protocolo}</code>: nada foi registrado nem
				apagado, e a sua conta continua como estava. Tente de novo ou use o email
				<a href="mailto:{CONTATO}">{CONTATO}</a>.
			</p>
			<a class="botao" href="/excluir-conta">Tentar de novo</a>
		{:else if resultado.tipo === 'tempo_esgotado'}
			<h2 id="estado-titulo" tabindex="-1">Vamos terminar automaticamente</h2>
			<p role="status">
				Vamos terminar automaticamente; guarde o protocolo <code>{resultado.protocolo}</code>. Se em
				24 h sua conta ainda existir, escreva para <a href="mailto:{CONTATO}">{CONTATO}</a>.
			</p>
		{:else}
			<h2 id="estado-titulo" tabindex="-1">Não conseguimos confirmar</h2>
			<p role="alert">
				Não foi possível concluir agora. Se precisar, peça a exclusão por email:
				<a href="mailto:{CONTATO}">{CONTATO}</a>, com resposta em até 15 dias.
			</p>
		{/if}
	{/if}
</section>

<style>
	.fluxo {
		border: 1px solid hsl(var(--border));
		border-radius: 1rem;
		padding: 1.25rem 1.4rem;
		margin: 1.5rem 0 2.25rem;
		background: hsl(var(--primary) / 0.05);
	}
	.fluxo :global(h2) {
		font-size: 1.25rem;
		font-weight: 700;
		color: hsl(var(--foreground));
		margin-bottom: 0.75rem;
	}
	.fluxo :global(h2:focus) {
		outline: 2px solid hsl(var(--primary));
		outline-offset: 3px;
	}
	h3 {
		font-weight: 650;
		color: hsl(var(--foreground));
		margin-bottom: 0.5rem;
	}
	.fluxo p,
	.fluxo ul {
		margin-bottom: 0.8rem;
	}
	.fluxo ul {
		list-style: disc;
		padding-left: 1.4rem;
	}
	.bloco {
		border-top: 1px solid hsl(var(--border));
		padding-top: 1rem;
		margin-top: 1rem;
	}
	label {
		display: block;
		font-weight: 600;
		margin: 0.6rem 0 0.25rem;
		color: hsl(var(--foreground));
	}
	label.checkbox {
		display: flex;
		gap: 0.6rem;
		align-items: flex-start;
		font-weight: 500;
		margin: 0.9rem 0;
	}
	label.checkbox input {
		width: 1.4rem;
		height: 1.4rem;
		min-height: 0;
		margin-top: 0.1rem;
	}
	input[type='text'],
	input[type='email'],
	input[type='password'] {
		width: 100%;
		min-height: 44px;
		padding: 0.5rem 0.75rem;
		border: 1px solid hsl(var(--border));
		border-radius: 0.6rem;
		background: hsl(var(--background));
		color: hsl(var(--foreground));
	}
	input[readonly] {
		opacity: 0.8;
	}
	.botao {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: 44px;
		padding: 0.55rem 1.2rem;
		margin-top: 0.8rem;
		border-radius: 0.7rem;
		border: 1px solid hsl(var(--primary));
		background: hsl(var(--primary));
		color: hsl(var(--primary-foreground));
		font-weight: 650;
		text-decoration: none;
		cursor: pointer;
	}
	.fluxo :global(a.botao) {
		color: hsl(var(--primary-foreground));
		text-decoration: none;
	}
	.botao.secundario {
		background: transparent;
		color: hsl(var(--primary));
	}
	.botao.perigo {
		background: hsl(var(--destructive));
		border-color: hsl(var(--destructive));
		color: hsl(var(--destructive-foreground));
	}
	.botao:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
	.erro {
		color: hsl(var(--destructive));
		font-weight: 600;
	}
	.aviso {
		border-left: 4px solid hsl(var(--primary));
		padding: 0.4rem 0.8rem;
		margin-bottom: 1rem;
	}
	.destaque {
		border: 1px solid hsl(var(--border));
		border-radius: 0.8rem;
		padding: 0.8rem 1rem;
		margin-top: 1.2rem;
		background: hsl(var(--background));
	}
	.protocolo code,
	code {
		user-select: all;
		word-break: break-all;
		font-weight: 700;
	}
	.dica {
		font-size: 0.9rem;
	}
	.skeleton {
		height: 4rem;
		border-radius: 0.6rem;
		background: hsl(var(--muted));
	}
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}
</style>
