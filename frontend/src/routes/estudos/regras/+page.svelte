<script lang="ts">
	import PageMeta from '$lib/components/seo/PageMeta.svelte';
	import {
		COMMUNITY_TERMS_VERSION,
		formatCommunityTermsVersion
	} from '$lib/estudos/community-terms';

	const contato = 'contato@crianex.com';
	const assuntoDenuncia = 'Den%C3%BAncia%20%E2%80%94%20Project%20Agave';
	const versao = formatCommunityTermsVersion(COMMUNITY_TERMS_VERSION);
</script>

<PageMeta
	title="Regras da comunidade — Project Agave"
	description="Regras dos comentários do app Project Agave: conduta, denúncia, bloqueio, moderação e filtro automático."
/>

<div class="bg-background min-h-screen pb-16">
	<div class="mx-auto max-w-3xl px-4 pt-10 sm:px-6 lg:px-8">
		<article class="estudos-doc">
			<p class="eyebrow">Project Agave · app para iOS e Android</p>
			<h1>Regras da comunidade</h1>
			<p class="lead">
				Os comentários do <strong>Project Agave</strong> existem para tirar dúvidas e ajudar outros alunos
				a estudar. Para ver e escrever comentários, você concorda com estas regras.
			</p>
			<p class="meta">
				Versão <span data-testid="versao-regras">{versao}</span> (<code
					>{COMMUNITY_TERMS_VERSION}</code
				>).
			</p>

			<section id="conduta">
				<h2>1. Conduta</h2>
				<p>
					Comente sobre o conteúdo do item: a questão, a teoria, o raciocínio, uma dúvida ou um erro
					que você encontrou. Trate as outras pessoas com respeito. Comentários são discussões
					públicas sob cada item, não um chat entre pessoas.
				</p>
			</section>

			<section id="tolerancia-zero">
				<h2>2. Tolerância zero</h2>
				<p>Não aceitamos, em nenhuma medida:</p>
				<ul>
					<li>conteúdo ofensivo ou discriminatório;</li>
					<li>conteúdo sexual;</li>
					<li>conteúdo violento e ameaças;</li>
					<li>assédio e perseguição de outras pessoas;</li>
					<li>spam e propaganda;</li>
					<li>
						dados pessoais seus ou de outras pessoas (email, telefone, CPF, endereço e similares).
					</li>
				</ul>
			</section>

			<section id="consequencias">
				<h2>3. Consequências</h2>
				<p>
					Comentários que violam estas regras são removidos. Quem os escreve pode ser suspenso e
					perder o acesso aos comentários, sem aviso prévio nos casos graves ou repetidos. O
					restante do app continua funcionando.
				</p>
			</section>

			<section id="denuncia-e-bloqueio">
				<h2>4. Denunciar e bloquear</h2>
				<p>
					<strong>Denunciar:</strong> no comentário, toque em ⋯ → Denunciar e escolha o motivo
					(Spoiler, Erro de conteúdo, Abuso, Spam ou Outro motivo). O comentário some para você na
					hora, e a moderação analisa a denúncia em até 24 horas. Você também pode denunciar por
					email, para <a href="mailto:{contato}?subject={assuntoDenuncia}">{contato}</a>; denúncias
					por email também são analisadas em até 24 horas.
				</p>
				<p>
					<strong>Bloquear:</strong> no comentário, toque em ⋯ → Bloquear autor. Para desbloquear: Conta
					→ Comunidade → Autores bloqueados. Ao bloquear um autor, todos os comentários dele somem para
					você — por isso você pode perceber quais comentários são da mesma pessoa. O autor não é avisado.
					A moderação vê o comentário que motivou o bloqueio.
				</p>
			</section>

			<section id="ocultacao-automatica">
				<h2>5. Ocultação automática e revisão humana</h2>
				<p>
					Uma denúncia de abuso, ou três denúncias por outros motivos, oculta o comentário para as
					outras pessoas automaticamente, até a revisão humana, feita em até 24 horas. A moderação
					então devolve o comentário à visualização ou o remove.
				</p>
				<p>
					Essa ocultação é uma decisão automatizada. Se um comentário seu foi ocultado e você
					discorda, pode pedir a revisão por <a href="mailto:{contato}">{contato}</a> (LGPD, art. 20).
				</p>
			</section>

			<section id="filtro-automatico">
				<h2>6. Filtro automático</h2>
				<p>
					Antes da publicação, um filtro automático confere o texto. Ele é feito com listas de
					palavras e padrões, <strong>sem inteligência artificial</strong>, e recusa textos com
					ofensas, email, telefone, CPF ou links. Os únicos links aceitos são de sites oficiais:
					gov.br, jus.br, leg.br e cebraspe.org.br. O texto recusado
					<strong>não é guardado</strong>.
				</p>
				<p>
					O filtro pode errar. Se um comentário legítimo foi recusado, reescreva-o ou escreva para
					<a href="mailto:{contato}">{contato}</a>.
				</p>
			</section>

			<section id="apagar">
				<h2>7. Apagar o seu comentário</h2>
				<p>
					Você pode apagar um comentário seu a qualquer momento: no comentário, toque em ⋯ → Apagar
					comentário. O texto some para todos na hora e não pode ser recuperado; respostas de outras
					pessoas continuam visíveis. Fica só um registro mínimo (data e item). Mais detalhes na
					<a href="/estudos/privacidade">política de privacidade do app</a>.
				</p>
			</section>

			<section id="contato">
				<h2>8. Contato</h2>
				<p>
					Dúvidas, denúncias e pedidos de revisão:
					<a href="mailto:{contato}">{contato}</a>. Veja também a
					<a href="/estudos/suporte">página de suporte</a>.
				</p>
			</section>

			<p class="footer">
				Project Agave · desenvolvido por Otavio Oliveira de Maya Viana (Crianex).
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
		overflow-wrap: anywhere;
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
		margin-bottom: 0.5rem;
	}
	.meta {
		font-size: 0.9rem;
		color: hsl(var(--foreground) / 0.6);
		margin-bottom: 2rem;
	}
	section {
		margin-bottom: 2rem;
		scroll-margin-top: 5rem;
	}
	h2 {
		font-size: 1.4rem;
		font-weight: 700;
		color: hsl(var(--foreground));
		margin-bottom: 0.75rem;
	}
	p {
		margin-bottom: 0.9rem;
	}
	ul {
		list-style: disc;
		padding-left: 1.25rem;
		margin-bottom: 0.9rem;
	}
	li {
		margin-bottom: 0.45rem;
	}
	strong {
		color: hsl(var(--foreground));
		font-weight: 650;
	}
	.footer {
		font-size: 0.85rem;
		color: hsl(var(--foreground) / 0.6);
		margin-top: 2.5rem;
	}
</style>
