<script lang="ts">
	import PageMeta from '$lib/components/seo/PageMeta.svelte';
	import { page } from '$app/state';

	const contato = 'contato@crianex.com';
	const assuntoSuporte = 'Suporte%20%E2%80%94%20NoFluxo%20dos%20Estudos';
	const assuntoPrivacidade = 'Privacidade%20%E2%80%94%20NoFluxo%20dos%20Estudos';

	type Pergunta = { id: string; q: string; a: string; link?: { href: string; label: string } };

	const perguntas: Pergunta[] = [
		{
			id: 'entrar',
			q: 'Como entro no app?',
			a: 'Você pode criar sua conta diretamente no app com email e senha, mesmo sem ter usado o NoFluxo antes. Na versão 1.0.2, também pode usar Google e, no iPhone, Apple. Se já tem conta, entre pelo mesmo método e email. A mesma conta vale no app e no site; emails diferentes não são unidos automaticamente. Atualize o app se essas opções ainda não aparecerem.',
			link: { href: '/signup', label: 'Criar conta no site' }
		},
		{
			id: 'senha',
			q: 'Esqueci minha senha.',
			a: 'Redefina a senha no site e depois entre no app com a nova senha.',
			link: { href: '/password-recovery', label: 'Redefinir senha' }
		},
		{
			id: 'offline',
			q: 'Posso estudar sem internet?',
			a: 'Sim. Abra um tópico e toque em “Baixar para estudar offline”. O app guarda a teoria e uma sessão de 10 questões; você lê e responde sem conexão, e a correção aparece quando o app sincronizar.'
		},
		{
			id: 'sincronizar',
			q: 'Minhas respostas não aparecem no progresso.',
			a: 'Respostas feitas sem conexão ficam salvas no aparelho até sincronizar. Conecte-se e toque em Conta → Sincronizar agora. O cartão de Sincronização mostra quantas atividades ainda aguardam envio.'
		},
		{
			id: 'aparelhos',
			q: 'Apareceu um aviso de limite de aparelhos.',
			a: 'Cada conta pode ter até 8 aparelhos enviando métricas. Suas respostas continuam sendo enviadas normalmente. Para liberar o aparelho atual, vá em Conta → Aparelhos de métricas e retire um aparelho antigo. Aparelhos retirados não voltam a enviar métricas. Se o aviso continuar, escreva para o suporte.'
		},
		{
			id: 'simulado',
			q: 'O tempo do simulado pausa se eu sair do app?',
			a: 'Não. O prazo de 5 horas é contínuo e medido pelo servidor. Você pode sair e voltar e, até encerrar ou o prazo acabar, alterar ou limpar respostas. Só contam as respostas que chegarem ao servidor antes do fim do prazo; mantenha a conexão perto do final.'
		},
		{
			id: 'denunciar',
			q: 'Como denuncio um comentário?',
			a: 'No comentário, toque em ⋯ → Denunciar… e escolha o motivo (Spoiler, Erro de conteúdo, Abuso, Spam ou Outro motivo). O comentário some para você na hora, e a moderação analisa a denúncia em até 24 horas. Uma denúncia de abuso oculta o comentário para todos até a análise. Você também pode escrever para o email acima; denúncias por email também são analisadas em até 24 horas.'
		},
		{
			id: 'questao',
			q: 'Encontrei um erro em uma questão.',
			a: 'Escreva para o email acima informando a matéria, o tópico e o início do enunciado. Denunciar um comentário sinaliza apenas o comentário, não a questão.'
		},
		{
			id: 'comentario',
			q: 'Como apago um comentário meu?',
			a: 'No seu comentário, toque em ⋯ → Apagar comentário. O texto some para todos na hora e não pode ser recuperado; respostas de outras pessoas continuam visíveis.'
		},
		{
			id: 'bloquear',
			q: 'Como bloqueio ou desbloqueio um autor?',
			a: 'No comentário, toque em ⋯ → Bloquear autor. Você deixa de ver tudo o que ele escreve, e ele não é avisado. Para desbloquear: Conta → Comunidade → Autores bloqueados.'
		},
		{
			id: 'regras',
			q: 'Onde estão as regras dos comentários?',
			a: 'Em',
			link: { href: '/estudos/regras', label: 'Regras da comunidade' }
		},
		{
			id: 'em-analise',
			q: 'Meu comentário aparece como “Em análise pela moderação”.',
			a: 'Ele recebeu uma denúncia e está oculto para as outras pessoas até a revisão humana, em até 24 horas. Se discordar, escreva para o email acima.'
		}
	];

	const aberto = $derived(page.url.hash.slice(1));
</script>

<PageMeta
	title="Suporte — NoFluxo dos Estudos"
	description="Ajuda para usar o app NoFluxo dos Estudos: conta, estudo offline, simulados, comentários e privacidade."
/>

<div class="bg-background min-h-screen pb-16">
	<div class="mx-auto max-w-3xl px-4 pt-10 sm:px-6 lg:px-8">
		<article class="estudos-doc">
			<p class="eyebrow">NoFluxo dos Estudos · suporte</p>
			<h1>Como podemos ajudar?</h1>
			<p class="lead">
				Respostas rápidas para as dúvidas mais comuns do app. Se não encontrar o que precisa, fale
				com a gente.
			</p>

			<div class="contact">
				<p class="contact-label">Fale com o suporte</p>
				<a class="contact-mail" href="mailto:{contato}?subject={assuntoSuporte}">{contato}</a>
				<p class="contact-hint">
					Conte o que aconteceu, o modelo do aparelho, o sistema (iOS ou Android) e a versão do app.
					Denúncias (pelo app ou por email): até 24 horas. Demais assuntos: dias úteis.
				</p>
			</div>

			<section>
				<h2>Perguntas frequentes</h2>
				{#each perguntas as item (item.id)}
					<details id={item.id} open={aberto === item.id}>
						<summary>{item.q}</summary>
						<p>
							{item.a}
							{#if item.link}<a href={item.link.href}>{item.link.label}</a>{/if}
						</p>
					</details>
				{/each}
			</section>

			<section id="excluir-conta">
				<h2>Excluir sua conta ou seus dados</h2>
				<p>
					Para excluir sua conta NoFluxo, use a página
					<a href="https://no-fluxo.crianex.com/excluir-conta">no-fluxo.crianex.com/excluir-conta</a
					>: entre com a sua conta, confirme sua identidade e digite EXCLUIR. A exclusão vale para o
					site e para o app, que usam a mesma conta. No app, Conta → Excluir conta abre essa
					página para email e Google. Na versão 1.0.2, quem entrou com Apple conclui a exclusão no
					próprio app, após reautenticar com a mesma identidade; o acesso Apple é revogado.
				</p>
				<p>
					São apagados: email e acesso à conta; atividade de estudo (respostas, teorias lidas,
					revisões, simulados e notas); seus comentários, curtidas e as denúncias que você fez;
					bloqueios e o aceite das regras; métricas de uso e registros de aparelhos; e os dados do
					site NoFluxo ligados à conta. Respostas de outras pessoas a seus comentários continuam
					visíveis, sem o comentário original.
				</p>
				<p>
					Ficam guardados: o registro do pedido (protocolo, datas e situação, sem email nem nome) por
					5 anos; registros de acesso e de login por 6 meses (Marco Civil da Internet); cópias de
					segurança (backups) do banco por até 7 dias, mantidas pelo provedor. Detalhes na
					<a href="/estudos/privacidade">política de privacidade do app</a>.
				</p>
				<p>
					Pelo email: se a página não funcionar, se você administra o NoFluxo, se nunca confirmou o
					email ou se quer excluir só os dados do app, escreva para
					<a href="mailto:{contato}?subject={assuntoPrivacidade}">{contato}</a> a partir do email da
					conta, com o assunto “Privacidade — NoFluxo dos Estudos”. Respondemos em até 15 dias.
				</p>
				<p>
					No aparelho: desinstale o app NoFluxo dos Estudos ou limpe os dados do app nas
					configurações do sistema para apagar a cópia local.
				</p>
			</section>

			<section>
				<h2>Regras da comunidade</h2>
				<p>
					Leia as <a href="/estudos/regras">Regras da comunidade</a> do NoFluxo dos Estudos: conduta
					nos comentários, denúncia, bloqueio e moderação.
				</p>
			</section>

			<section>
				<h2>Privacidade</h2>
				<p>
					Leia a <a href="/estudos/privacidade">política de privacidade do NoFluxo dos Estudos</a> para
					saber quais dados o app trata e como exercer seus direitos pela LGPD.
				</p>
			</section>

			<p class="footer">
				NoFluxo dos Estudos · desenvolvido por Otavio Oliveira de Maya Viana (Crianex).
			</p>
		</article>
	</div>
</div>

<style>
	.estudos-doc {
		color: hsl(var(--foreground) / 0.82);
		line-height: 1.65;
	}
	.estudos-doc :global(a) {
		color: hsl(var(--primary));
		text-decoration: underline;
		text-underline-offset: 2px;
	}
	.eyebrow {
		font-size: 0.78rem;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		font-weight: 700;
		color: hsl(var(--primary));
		margin-bottom: 0.5rem;
	}
	h1 {
		font-size: 2.1rem;
		font-weight: 800;
		color: hsl(var(--foreground));
		margin-bottom: 1rem;
		line-height: 1.15;
	}
	.lead {
		font-size: 1.08rem;
		margin-bottom: 1.5rem;
	}
	.contact {
		border: 1px solid hsl(var(--border));
		border-radius: 1rem;
		padding: 1.25rem 1.4rem;
		margin-bottom: 2.25rem;
		background: hsl(var(--primary) / 0.06);
	}
	.contact-label {
		font-size: 0.85rem;
		font-weight: 700;
		color: hsl(var(--foreground));
		margin-bottom: 0.2rem;
	}
	.contact-mail {
		font-size: 1.25rem;
		font-weight: 700;
	}
	.contact-hint {
		font-size: 0.92rem;
		margin-top: 0.5rem;
		margin-bottom: 0;
	}
	section {
		margin-bottom: 2.25rem;
		scroll-margin-top: 5rem;
	}
	h2 {
		font-size: 1.4rem;
		font-weight: 700;
		color: hsl(var(--foreground));
		margin-bottom: 0.9rem;
	}
	details {
		border: 1px solid hsl(var(--border));
		border-radius: 0.85rem;
		padding: 0.85rem 1.1rem;
		margin-bottom: 0.6rem;
		scroll-margin-top: 5rem;
	}
	summary {
		cursor: pointer;
		font-weight: 650;
		color: hsl(var(--foreground));
	}
	details p {
		margin: 0.6rem 0 0;
	}
	p {
		margin-bottom: 0.9rem;
	}
	.footer {
		font-size: 0.85rem;
		color: hsl(var(--foreground) / 0.6);
		margin-top: 2.5rem;
	}
</style>
