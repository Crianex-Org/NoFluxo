<script lang="ts">
	import EscolhaUniversidade from '$lib/components/auth/EscolhaUniversidade.svelte';
	import PageBackground from '$lib/components/effects/PageBackground.svelte';
	import PageMeta from '$lib/components/seo/PageMeta.svelte';
</script>

<PageMeta title="Primeiro acesso" description="Escolha a sua universidade no NoFluxo." noIndex={true} />

<PageBackground />

<div class="flex min-h-screen items-center justify-center px-4">
	<div class="flex w-full max-w-md flex-col items-center gap-4">
		<!-- Sem o qualificador da universidade: é aqui que o aluno escolhe a dele. -->
		<span class="nf-wordmark nf-wordmark--hero drop-shadow-sm" aria-label="NoFluxo">
			<span class="nf-wordmark-noflx">NOFLX</span>
		</span>
		<div class="auth-card w-full">
			<EscolhaUniversidade />
		</div>
	</div>
</div>
