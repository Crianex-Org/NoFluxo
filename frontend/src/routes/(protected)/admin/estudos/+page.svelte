<script lang="ts">
	import { onMount } from 'svelte';
	import AdminNav from '$lib/components/admin/AdminNav.svelte';
	import StudyMathPreview from '$lib/components/admin/StudyMathPreview.svelte';
	import ModerationQueue from '$lib/components/admin/ModerationQueue.svelte';
	import {
		studyAdmin,
		moderationApi,
		moderationErrorMessage
	} from '$lib/services/studies-admin.service';
	import type { ModerationItem, ModerationSuspension } from '$lib/services/studies-admin.service';
	import { DraftStageIntent, appendAuthoredContent } from '$lib/services/studies-authoring';
	let subjects: any[] = $state([]),
		subject = $state(''),
		tab = $state('Moderação'),
		coverage: any[] = $state([]),
		inventory: any = $state(null),
		sources: any[] = $state([]),
		batches: any[] = $state([]),
		metrics: any = $state(null);
	let busy = $state(false),
		error = $state(''),
		message = $state(''),
		nodeId = $state(''),
		kind = $state('CE'),
		text = $state(''),
		explanation = $state(''),
		objective = $state(''),
		sourceId = $state(''),
		correct = $state('true'),
		options = $state(['', '', '', '', '']),
		distractors = $state(['', '', '', '', '']),
		difficulty = $state(2),
		rationale = $state(''),
		draft = $state(''),
		batch: any = $state(null),
		packet = $state(''),
		query = $state(''),
		metricUser = $state(''),
		modItems: ModerationItem[] = $state([]),
		modPending = $state(0),
		modHeld = $state(0),
		suspensions: ModerationSuspension[] = $state([]),
		editorial: 'unknown' | 'ok' | 'unavailable' = $state('unknown'),
		questionStats: any[] = $state([]),
		treeId = $state(''),
		treeParent = $state(''),
		treeTitle = $state(''),
		reuseTopic = $state(''),
		topics: any[] = $state([]),
		newSourceTitle = $state(''),
		newSourceUrl = $state(''),
		newSourceExcerpt = $state(''),
		newSourceLocator = $state(''),
		newSourceRights = $state(''),
		newSourceKind = $state('author_reference');
	async function run(action: () => Promise<void>) {
		busy = true;
		error = '';
		try {
			await action();
		} catch (e) {
			error = e instanceof Error ? e.message : 'Falha ao carregar';
		} finally {
			busy = false;
		}
	}
	async function runModeration(action: () => Promise<void>) {
		busy = true;
		error = '';
		try {
			await action();
		} catch (e) {
			error = moderationErrorMessage(e);
		} finally {
			busy = false;
		}
	}
	async function loadModeration() {
		const [queue, sus] = await Promise.all([moderationApi.queue('pending'), moderationApi.suspensions()]);
		modItems = queue.items ?? [];
		modPending = queue.pending ?? 0;
		modHeld = queue.held ?? 0;
		suspensions = sus.items ?? [];
	}
	const refreshModeration = () => runModeration(loadModeration);
	const decide = (id: string, status: 'visible' | 'hidden') =>
		runModeration(async () => {
			await moderationApi.decide(id, status);
			message = status === 'visible' ? 'Comentário mantido visível.' : 'Comentário ocultado.';
			await loadModeration();
		});
	const suspendAuthor = (id: string, reason: string) =>
		runModeration(async () => {
			await moderationApi.suspendAuthor(id, reason);
			message = 'Autor suspenso. Os comentários dele foram ocultados.';
			await loadModeration();
		});
	const liftSuspension = (id: string) =>
		runModeration(async () => {
			await moderationApi.lift(id);
			message = 'Suspensão encerrada. Comentários ocultados não voltam sozinhos.';
			await loadModeration();
		});
	async function loadEditorial() {
		try {
			subjects = await studyAdmin('/subjects');
			subject = subjects[0]?.id ?? '';
			editorial = 'ok';
		} catch (e) {
			if ((e as { status?: number }).status === 404) {
				editorial = 'unavailable';
				if (tab !== 'Moderação') tab = 'Moderação';
			} else {
				editorial = 'ok';
				throw e;
			}
		}
	}
	async function loadSubject() {
		if (!subject) return;
		await run(async () => {
			const data = await Promise.all([
				studyAdmin('/subjects/' + subject + '/coverage'),
				studyAdmin('/subjects/' + subject + '/inventory'),
				studyAdmin('/subjects/' + subject + '/sources'),
				studyAdmin('/batches'),
				studyAdmin('/metrics')
			]);
			coverage = data[0].nodes;
			inventory = data[1];
			sources = data[2];
			batches = data[3];
			metrics = data[4];
		});
	}
	async function editNode(add = false) {
		await run(async () => {
			const m = JSON.parse(draft);
			if (!treeTitle.trim()) throw new Error('TITLE_REQUIRED');
			if (add) {
				const ids = await studyAdmin('/ids', { count: 1 });
				m.nodes.push({
					id: ids.ids[0],
					parent_id: treeParent || null,
					title: treeTitle.trim(),
					position: m.nodes.length,
					topic_revision_id: reuseTopic || null
				});
			} else {
				const n = m.nodes.find((n: any) => n.id === treeId);
				if (!n) throw new Error('NODE_REQUIRED');
				n.title = treeTitle.trim();
				n.parent_id = treeParent || null;
			}
			draft = JSON.stringify(m, null, 2);
			message = 'Árvore atualizada no rascunho. O preview confere ciclos, contratos e remaps.';
		});
	}
	async function addSource() {
		await run(async () => {
			if (
				!newSourceTitle.trim() ||
				!newSourceExcerpt.trim() ||
				!newSourceLocator.trim() ||
				!newSourceRights.trim()
			)
				throw new Error('SOURCE_FIELDS_REQUIRED');
			const ids = await studyAdmin('/ids', { count: 2 });
			const source = {
				id: ids.ids[0],
				revision_id: ids.ids[1],
				key: 'web-source-' + ids.ids[0],
				title: newSourceTitle,
				kind: newSourceKind,
				excerpt: newSourceExcerpt,
				locator: newSourceLocator,
				rights_notes: newSourceRights,
				...(newSourceUrl.trim() ? { url: newSourceUrl.trim() } : {})
			};
			const m = JSON.parse(draft);
			m.sources.push(source);
			draft = JSON.stringify(m, null, 2);
			sources = [...sources, source];
			sourceId = source.revision_id;
			message = 'Referência adicionada ao rascunho. O excerpt será vinculado por checksum.';
		});
	}
	async function prepare() {
		await run(async () => {
			const manifest = await studyAdmin('/batches/prepare', {
				subject_id: subject,
				title: 'Autoria web',
				rationale: 'Nova contribuição preparada para revisão independente.'
			});
			topics = await studyAdmin('/topics');
			draft = JSON.stringify(manifest, null, 2);
			batch = null;
			packet = '';
			message = 'Rascunho preparado. Nenhuma publicação realizada.';
		});
	}
	async function addContent() {
		await run(async () => {
			const n = coverage.find((n) => n.id === nodeId);
			const s = sources.find((s) => s.revision_id === sourceId);
			const ids = await studyAdmin('/ids', { count: 3 });
			draft = JSON.stringify(
				appendAuthoredContent(
					JSON.parse(draft),
					{
						kind,
						node_id: nodeId,
						topic_revision_id: n?.topic_revision_id,
						objective,
						stem: text,
						distractors,
						options: options.slice(0, kind === 'ABCD' ? 4 : 5),
						correct,
						explanation,
						difficulty,
						rationale,
						source: s
					},
					ids.ids
				),
				null,
				2
			);
			message =
				'Conteúdo adicionado ao rascunho. Revise justificativas e vínculos antes de salvar.';
		});
	}
	const stageIntent = new DraftStageIntent();
	async function save() {
		await run(async () => {
			const manifest = JSON.parse(draft);
			batch = batch
				? await studyAdmin('/batches/' + batch.id + '/replace', {
						manifest,
						expected_version: batch.version
					})
				: await studyAdmin('/batches', { manifest, idempotency_key: stageIntent.forManifest(manifest, () => crypto.randomUUID()) });
			message = 'Lote staged, versão ' + batch.version + '. A cabeça publicada não mudou.';
		});
	}
	async function preview() {
		await run(async () => {
			packet = JSON.stringify(await studyAdmin('/batches/' + batch.id + '/preview', {}), null, 2);
			message = 'Preview estrutural pronto. Validação independente ainda é necessária.';
		});
	}
	async function recover(id: string) {
		await run(async () => {
			batch = await studyAdmin('/batches/' + id);
			draft = JSON.stringify(batch.manifest, null, 2);
			tab = 'Autoria';
		});
	}
	async function action(name: string) {
		await run(async () => {
			const result = await studyAdmin(
				'/batches/' + batch.id + '/' + name,
				name === 'publish' ? { expected_version: batch.version } : {}
			);
			message = JSON.stringify(result);
			batch = await studyAdmin('/batches/' + batch.id);
		});
	}
	onMount(() => {
		void (async () => {
			await runModeration(loadModeration);
			await run(loadEditorial);
		})();
	});
</script>

<svelte:head><title>Estudos · Administração NoFluxo</title></svelte:head>
<div class="workspace">
	<header>
		<p class="eyebrow">NOFLUXO DOS ESTUDOS</p>
		<h1>Banco de conteúdos</h1>
		<p>Árvore, autoria e acompanhamento do estudo.</p>
		<AdminNav />
	</header>
	{#if editorial === 'unavailable'}
		<p role="status" class="notice">
			As abas editoriais (conteúdos, autoria, releases e métricas) não estão disponíveis neste
			ambiente: o painel editorial da API de estudos está desligado. A moderação de comentários
			funciona normalmente.
		</p>
	{:else}
		<label
			>Disciplina / concurso<select bind:value={subject} onchange={loadSubject}
				>{#each subjects as s}<option value={s.id}>{s.title}</option>{/each}</select
			></label
		><button onclick={loadSubject} disabled={busy || !subject}>Carregar workspace</button>
	{/if}
	<nav aria-label="Seções do banco" class="tabs">
		{#each ['Moderação', 'Conteúdos', 'Autoria', 'Releases', 'Métricas'] as t}<button
				aria-current={tab === t ? 'page' : undefined}
				disabled={t !== 'Moderação' && editorial === 'unavailable'}
				title={t !== 'Moderação' && editorial === 'unavailable'
					? 'Indisponível neste ambiente'
					: undefined}
				onclick={() => (tab = t)}>{t}</button
			>{/each}
	</nav>
	{#if error}<p role="alert" class="error">{error}</p>{/if}{#if message}<p role="status">
			{message}
		</p>{/if}{#if busy}<p role="status">Carregando…</p>{/if}
	{#if tab === 'Conteúdos'}<section>
			<h2>Árvore e cobertura</h2>
			<p>
				Meta de 20 questões por conteúdo específico. Déficits orientam a autoria e não bloqueiam o
				aluno.
			</p>
			<div class="table-scroll">
				<table>
					<thead
						><tr><th>Conteúdo</th><th>Pai</th><th>Questões</th><th>Teorias</th><th>Faltam</th></tr
						></thead
					><tbody
						>{#each coverage as n}<tr
								><td>{n.title}</td><td
									>{coverage.find((p) => p.id === n.parent_id)?.title ?? 'Raiz'}</td
								><td>{n.questions}</td><td>{n.theories}</td><td>{n.deficit}</td></tr
							>{/each}</tbody
					>
				</table>
			</div>
		</section>
		<section>
			<h2>Estatísticas das questões</h2>
			<p>
				Acerto observado na revisão atual, histórico e classificações de erro. A dificuldade inicial
				continua sendo uma estimativa editorial.
			</p>
			<button
				onclick={() =>
					run(async () => {
						questionStats = (await studyAdmin('/subjects/' + subject + '/statistics')).items;
					})}>Carregar estatísticas</button
			>
			<div class="table-scroll">
				<table>
					<thead
						><tr
							><th>Questão</th><th>Dificuldade inicial</th><th>Tentativas atuais</th><th
								>Acerto observado</th
							><th>Histórico</th><th>Lacuna / cálculo / leitura</th></tr
						></thead
					><tbody
						>{#each questionStats.slice(0, 200) as q}<tr
								><td>{q.stem}</td><td>{q.initial_difficulty}</td><td
									>{q.current_revision_attempts}</td
								><td
									>{q.observed_accuracy === null
										? 'Sem dados'
										: (Number(q.observed_accuracy) * 100).toFixed(1) + '%'}</td
								><td>{q.historical_attempts}</td><td
									>{q.content_gaps} / {q.calculation_errors} / {q.misreads}</td
								></tr
							>{/each}</tbody
					>
				</table>
			</div>
			{#if questionStats.length > 200}<button
					onclick={() =>
						run(async () => {
							questionStats = (
								await studyAdmin(
									'/subjects/' + subject + '/statistics?after=' + questionStats[199].item_id
								)
							).items;
						})}>Próximas questões</button
				>{/if}
		</section>
		<section>
			<h2>Inventário adotado</h2>
			<label>Buscar texto<input bind:value={query} /></label><button
				onclick={() =>
					run(async () => {
						inventory = await studyAdmin(
							'/subjects/' + subject + '/inventory?query=' + encodeURIComponent(query)
						);
					})}>Buscar</button
			>{#if inventory}<pre>{JSON.stringify(inventory, null, 2)}</pre>
				{#if inventory.next_cursor}<button
						onclick={() =>
							run(async () => {
								inventory = await studyAdmin(
									'/subjects/' +
										subject +
										'/inventory?cursor=' +
										encodeURIComponent(inventory.next_cursor)
								);
							})}>Próxima página</button
					>{/if}{/if}
		</section>
	{:else if tab === 'Autoria'}<section>
			<h2>Autoria e revisão</h2>
			<button onclick={prepare} disabled={busy || !subject}>Novo rascunho da árvore atual</button>
			<p>
				O formulário cria teoria ou questão. O manifesto permite editar pais, criar nós, revisar
				alternativas e reassociar conteúdos; a validação do servidor rejeita ciclos e vínculos
				inválidos.
			</p>
			{#if draft}<fieldset disabled={busy} class="author-fields"><details>
					<summary>Editar árvore / adicionar nó</summary><label
						>Nó existente<select
							bind:value={treeId}
							onchange={() => {
								const n = JSON.parse(draft).nodes.find((n: any) => n.id === treeId);
								treeTitle = n?.title ?? '';
								treeParent = n?.parent_id ?? '';
							}}
							><option value="">Novo nó</option>{#each JSON.parse(draft).nodes as n}<option
									value={n.id}>{n.title}</option
								>{/each}</select
						></label
					><label>Título do nó<input bind:value={treeTitle} /></label><label
						>Pai<select bind:value={treeParent}
							><option value="">Raiz</option
							>{#each JSON.parse(draft).nodes.filter((n: any) => n.id !== treeId) as n}<option
									value={n.id}>{n.title}</option
								>{/each}</select
						></label
					><label
						>Reutilizar conteúdo canônico no novo nó<select bind:value={reuseTopic}
							><option value="">Nó organizador, sem conteúdo específico</option
							>{#each topics as t}<option value={t.revision_id}>{t.title}</option>{/each}</select
						></label
					>{#if reuseTopic}<p>{topics.find((t) => t.revision_id === reuseTopic)?.scope}</p>
						<p>
							Reutilize apenas quando escopo, objetivos e contexto forem os mesmos. Conteúdos
							diferentes precisam de contrato novo pelo manifesto/MCP.
						</p>{/if}<button onclick={() => editNode(treeId === '')} disabled={busy}
						>{treeId ? 'Alterar nó no rascunho' : 'Adicionar nó ao rascunho'}</button
					>
				</details>
				<details>
					<summary>Registrar referência</summary><label
						>Título da fonte<input bind:value={newSourceTitle} /></label
					><label>URL HTTPS (quando disponível)<input bind:value={newSourceUrl} /></label><label
						>Tipo<select bind:value={newSourceKind}
							>{#each ['author_reference', 'official_exam', 'law', 'textbook', 'syllabus'] as k}<option
									value={k}>{k}</option
								>{/each}</select
						></label
					><label
						>Trecho de apoio ou paráfrase<textarea rows="4" bind:value={newSourceExcerpt}
						></textarea></label
					><label>Localizador (seção / página)<input bind:value={newSourceLocator} /></label><label
						>Direitos e condições de uso<input bind:value={newSourceRights} /></label
					><button onclick={addSource} disabled={busy}>Adicionar referência</button>
				</details>
				<div class="author-grid">
					<div>
						<label
							>Conteúdo<select bind:value={nodeId}
								><option value="">Selecione</option
								>{#each coverage.filter((n) => n.topic_revision_id) as n}<option value={n.id}
										>{n.title}</option
									>{/each}</select
							></label
						><label
							>Tipo<select
								bind:value={kind}
								onchange={() => (correct = kind === 'CE' ? 'true' : 'A')}
								>{#each ['CE', 'ABCD', 'ABCDE', 'theory'] as k}<option value={k}
										>{k === 'theory' ? 'Teoria' : k}</option
									>{/each}</select
							></label
						><label
							>Objetivo avaliado / ensinado<select bind:value={objective}
								><option value="">Selecione</option
								>{#each coverage.find((n) => n.id === nodeId)?.objectives ?? [] as o}<option
										value={o.key}>{o.description}</option
									>{/each}</select
							></label
						><label
							>Fonte<select bind:value={sourceId}
								><option value="">Selecione referência</option>{#each sources as s}<option
										value={s.revision_id}>{s.title} · {s.locator}</option
									>{/each}</select
							></label
						><label
							>{kind === 'theory' ? 'Texto da teoria' : 'Enunciado'}<textarea
								rows="8"
								bind:value={text}
							></textarea></label
						><label
							>{kind === 'theory' ? 'Resumo' : 'Explicação'}<textarea
								rows="4"
								bind:value={explanation}
							></textarea></label
						>
						{#if kind !== 'theory'}{#if kind !== 'CE'}{#each options.slice(0, kind === 'ABCD' ? 4 : 5) as _, i}<label
										>Alternativa {'ABCDE'[i]}<input bind:value={options[i]} /></label
									><label
										>Justificativa da alternativa {'ABCDE'[i]}<input
											bind:value={distractors[i]}
										/></label
									>{/each}{/if}<label
								>Resposta<select bind:value={correct}
									>{#each kind === 'CE' ? ['true', 'false'] : 'ABCDE'
												.slice(0, kind === 'ABCD' ? 4 : 5)
												.split('') as c}<option value={c}
											>{c === 'true' ? 'Certo' : c === 'false' ? 'Errado' : c}</option
										>{/each}</select
								></label
							><label
								>Dificuldade inicial (1–5)<input
									type="number"
									min="1"
									max="5"
									bind:value={difficulty}
								/></label
							><label>Justificativa da dificuldade<input bind:value={rationale} /></label
							>{/if}<button onclick={addContent} disabled={busy}>Adicionar ao rascunho</button>
					</div>
					<div>
						<h3>Prévia MathJax / química</h3>
						<StudyMathPreview {text} />
						<p>
							Use delimitadores \( … \) ou \[ … \]. O texto é escapado e o renderer funciona com
							assets locais.
						</p>
					</div>
				</div>
				</fieldset>
				<label
					>Manifesto completo (fontes, nós, alternativas e vínculos)<textarea
						class="code"
						rows="20"
						bind:value={draft}
						readonly={busy}
					></textarea></label
				><button onclick={save} disabled={busy}>Salvar staged</button>{#if batch}<p>
						Lote {batch.id} · versão {batch.version} · {batch.status}
					</p>
					<button onclick={preview} disabled={busy}>Gerar preview</button><button
						onclick={() => action('validate')}
						disabled={busy}>Validar com revisão Sol registrada</button
					><button onclick={() => action('publish')} disabled={busy || batch.status !== 'validated'}
						>Publicar versão validada localmente</button
					>
					<p>
						Claude real está pendente. Conteúdo novo exige revisão Sol independente e vinculada ao
						hash; este painel não aprova o próprio conteúdo.
					</p>{/if}{#if packet}<label
						>Pacote para revisão independente<textarea readonly rows="12" value={packet}
						></textarea></label
					>{/if}{/if}
		</section>
	{:else if tab === 'Releases'}<section>
			<h2>Lotes editoriais</h2>
			{#each batches as b}<article>
					<strong>{b.id}</strong>
					<p>Versão {b.version} · {b.status}</p>
					<button onclick={() => recover(b.id)}>Abrir rascunho / recibos</button>
				</article>{/each}
		</section>
	{:else if tab === 'Moderação'}<ModerationQueue
			items={modItems}
			pending={modPending}
			held={modHeld}
			{suspensions}
			{busy}
			onRefresh={refreshModeration}
			onDecide={decide}
			onSuspend={suspendAuthor}
			onLift={liftSuspension}
		/>{:else}<section>
			<h2>Métricas locais</h2>
			<p>
				Tendências agregadas e histórico operacional por usuário autenticado. Downloads das lojas
				aguardam integração; rankings RPG pertencem à fase 2.
			</p>
			<label
				>Filtrar métricas por usuário<select bind:value={metricUser}
					><option value="">Todos</option>{#each metrics?.users ?? [] as u}<option value={u.user_id}
							>{u.user_id}</option
						>{/each}</select
				></label
			><button
				onclick={() =>
					run(async () => {
						metrics = await studyAdmin(
							'/metrics' + (metricUser ? '?user_id=' + encodeURIComponent(metricUser) : '')
						);
					})}>Atualizar métricas</button
			>{#if metrics}<p>
					{metrics.learner.attempts} tentativas · {metrics.learner.active_users} usuários ativos
				</p>
				<pre>{JSON.stringify(metrics, null, 2)}</pre>{/if}
		</section>{/if}
</div>

<style>
	.author-fields { border: 0; padding: 0; margin: 0; min-width: 0; }
	.workspace {
		max-width: 1200px;
		margin: 0 auto;
		padding: 32px 24px;
		color: hsl(var(--foreground));
	}
	header {
		margin-bottom: 28px;
	}
	.eyebrow {
		font-size: 12px;
		letter-spacing: 0.08em;
		color: hsl(var(--primary));
		font-weight: 700;
	}
	h1 {
		font-size: 32px;
		font-weight: 700;
	}
	h2 {
		font-size: 22px;
		font-weight: 650;
		margin-bottom: 12px;
	}
	h3 {
		font-size: 18px;
	}
	section {
		margin: 24px 0;
		padding: 24px;
		border: 1px solid hsl(var(--border));
		border-radius: 16px;
		background: hsl(var(--card));
	}
	label {
		display: block;
		font-size: 14px;
		margin: 12px 0;
		font-weight: 550;
	}
	input,
	textarea,
	select {
		display: block;
		width: 100%;
		margin-top: 6px;
		padding: 10px;
		border: 1px solid hsl(var(--border-strong));
		border-radius: 8px;
		background: hsl(var(--background));
		color: inherit;
	}
	.notice {
		padding: 12px;
		border: 1px solid hsl(var(--border));
		border-radius: 8px;
	}
	button {
		min-height: 44px;
		padding: 10px 16px;
		margin: 6px 8px 6px 0;
		border-radius: 8px;
		border: 1px solid hsl(var(--border));
		background: hsl(var(--secondary));
		color: inherit;
		cursor: pointer;
	}
	button:disabled {
		opacity: 0.5;
		cursor: default;
	}
	button[aria-current='page'] {
		background: hsl(var(--primary));
		color: hsl(var(--primary-foreground));
	}
	.tabs {
		display: flex;
		flex-wrap: wrap;
		margin-top: 20px;
	}
	.table-scroll {
		overflow-x: auto;
	}
	table {
		width: 100%;
		font-size: 14px;
		text-align: left;
	}
	th,
	td {
		padding: 10px;
		border-bottom: 1px solid hsl(var(--border));
	}
	pre {
		font-size: 12px;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		max-height: 500px;
		overflow: auto;
	}
	.author-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 24px;
	}
	.code {
		font:
			12px ui-monospace,
			monospace;
	}
	.error {
		color: hsl(var(--status-danger));
	}
	article {
		padding: 12px;
		border-bottom: 1px solid hsl(var(--border));
	}
	@media (max-width: 700px) {
		.author-grid {
			grid-template-columns: 1fr;
		}
		.workspace {
			padding: 20px 12px;
		}
		section {
			padding: 16px;
		}
	}
</style>
