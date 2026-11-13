<script lang="ts">
	import PageMeta from '$lib/components/seo/PageMeta.svelte';
	import ExcluirContaFluxo from '$lib/components/conta/ExcluirContaFluxo.svelte';

	const contato = 'contato@crianex.com';
	const assuntoPrivacidade = 'Privacidade%20%E2%80%94%20NoFluxo%20dos%20Estudos';
</script>

<PageMeta
	title="Excluir sua conta — NoFluxo e NoFluxo dos Estudos"
	description="Como excluir sua conta NoFluxo e NoFluxo dos Estudos e os dados dela: entre, confirme sua identidade e digite EXCLUIR."
/>

<div class="bg-background min-h-screen pb-16">
	<div class="mx-auto max-w-3xl px-4 pt-10 sm:px-6 lg:px-8">
		<article class="estudos-doc">
			<h1>Excluir sua conta — NoFluxo e NoFluxo dos Estudos</h1>

			<h2 class="passos-titulo">Como excluir</h2>
			<ol class="passos">
				<li>Entre com a sua conta nesta página.</li>
				<li>Confirme sua identidade.</li>
				<li>Digite EXCLUIR e confirme.</li>
			</ol>
			<p class="lead">Vale para o site e para o app, que usam a mesma conta.</p>

			<ExcluirContaFluxo />

			<section id="apagado">
				<h2>O que é apagado</h2>
				<p><strong>No site NoFluxo:</strong> email e acesso à conta; dados do perfil; histórico escolar e fluxograma salvos; conversas com a Darcy; chamados de suporte e seus anexos; notificações e avisos de vagas; preferências de grade.</p>
				<p><strong>No app NoFluxo dos Estudos:</strong> atividade de estudo (respostas, teorias lidas, revisões, simulados e notas); seus comentários (inclusive os denunciados), curtidas e as denúncias que você fez; bloqueios e o aceite das regras; métricas de uso e registros de aparelhos.</p>
				<p>Respostas de outras pessoas a seus comentários continuam visíveis, sem o comentário original. Dados gravados por um aparelho ainda conectado no momento da exclusão são apagados em até cerca de 1 h 10 min.</p>
			</section>

			<section id="guardado">
				<h2>O que fica guardado</h2>
				<ul>
					<li>
						Registro do pedido de exclusão (protocolo, datas, situação, contagens e um código derivado do identificador da conta, sem email nem nome): 5 anos após a conclusão, como prova do atendimento (LGPD, art. 7º, II e VI, e art. 16, I; Código de Defesa do Consumidor, art. 27). Pedidos que não tiveram efeito: 6 meses.
					</li>
					<li>
						Registros de acesso (IP, data e hora) e eventos de login (incluindo email e IP): 6 meses, como exige o Marco Civil da Internet (Lei nº 12.965/2014, art. 15), e depois expurgados.
					</li>
					<li>Cópias de segurança (backups) diárias do banco, mantidas pelo provedor (Supabase) por até 7 dias; dados apagados podem permanecer nelas até esse prazo.</li>
					<li>Respostas de outras pessoas a seus comentários: ficam, sem o comentário original.</li>
					<li>
						Trechos antigos de perguntas à Darcy registrados antes de 29/09/2026: não têm vínculo com a conta e ficam até a política de retenção do registro.
					</li>
					<li>
						Mensagens de ex-administradores em chamados de outras pessoas e registros contábeis de administradores: enquanto durar o registro do outro titular ou o contábil.
					</li>
				</ul>
			</section>

			<section id="operadores">
				<h2>Operadores e uso compartilhado</h2>
				<ul>
					<li><strong>Supabase</strong> (hospedagem do banco, da autenticação e do armazenamento de arquivos): alcançado pela exclusão; restam só os backups diários, por até 7 dias.</li>
					<li>
						<strong>Google Gemini</strong> (plano pago da API; usado pela Darcy só no site): prompts e respostas não são usados para melhorar produtos do Google; ficam registrados por até 55 dias, só para monitoramento de abuso e obrigações legais (<a href="https://ai.google.dev/gemini-api/terms" rel="noopener noreferrer">termos da API Gemini</a>).
					</li>
					<li>
						<strong>Anthropic (Claude)</strong> (API comercial; usada pela Darcy só no site): perguntas e respostas não são usadas para treinar modelos; são apagadas em até 30 dias, salvo retenção maior para aplicar a política de uso da Anthropic (até 2 anos para conteúdo sinalizado) ou por obrigação legal; ficam armazenadas nos Estados Unidos (<a href="https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data" rel="noopener noreferrer">retenção</a>, <a href="https://privacy.claude.com/en/articles/7996868-is-my-data-used-for-model-training" rel="noopener noreferrer">treinamento</a>, <a href="https://privacy.claude.com/en/articles/7996890-where-are-your-servers-located-do-you-host-your-models-on-eu-servers" rel="noopener noreferrer">localização</a>).
					</li>
					<li>
						<strong>Maritaca (Sabiá)</strong> (API; usada só por rotas antigas da Darcy no site): o conteúdo é descartado logo após a resposta; registros de erro podem guardar dados da requisição por até 30 dias; sem treinamento de modelos, salvo acordo expresso; registros técnicos por 18 meses; dados de clientes da API ficam no Brasil (<a href="https://www.maritaca.ai/en/privacy" rel="noopener noreferrer">política da Maritaca</a>). A exclusão da conta não alcança esse tratamento nos provedores. O app não envia dados a serviços de IA.
					</li>
					<li>
						<strong>Google AdSense/DoubleClick</strong> (site): usa cookies do navegador, sem vínculo com a sua conta; não é alcançado pela exclusão. Limpe os cookies do site nas configurações do navegador.
					</li>
				</ul>
				<p>Veja também a <a href="/privacidade">política de privacidade do site</a> e a <a href="/estudos/privacidade">do app</a>.</p>
			</section>

			<section id="email">
				<h2>Pelo email</h2>
				<p>
					Se a página não funcionar, se você administra o NoFluxo, se nunca confirmou o email ou se quer excluir só os dados do app, escreva para
					<a href="mailto:{contato}?subject={assuntoPrivacidade}">{contato}</a> a partir do email da conta. Respondemos em até 15 dias.
				</p>
			</section>
		</article>
	</div>
</div>

<style>
	.estudos-doc {
		color: hsl(var(--foreground) / 0.82);
		line-height: 1.65;
	}
	.estudos-doc :global(a:not(.botao)) {
		color: hsl(var(--primary));
		text-decoration: underline;
		text-underline-offset: 2px;
	}
	h1 {
		font-size: 2.1rem;
		font-weight: 800;
		color: hsl(var(--foreground));
		margin-bottom: 1rem;
		line-height: 1.15;
	}
	.passos-titulo,
	section h2 {
		font-size: 1.4rem;
		font-weight: 700;
		color: hsl(var(--foreground));
		margin-bottom: 0.9rem;
	}
	.passos {
		list-style: decimal;
		padding-left: 1.4rem;
		margin-bottom: 0.9rem;
		font-size: 1.08rem;
	}
	.lead {
		font-size: 1.08rem;
		margin-bottom: 1.5rem;
	}
	section {
		margin-bottom: 2.25rem;
		scroll-margin-top: 5rem;
	}
	section ul {
		list-style: disc;
		padding-left: 1.4rem;
		margin-bottom: 0.9rem;
	}
	li,
	p {
		margin-bottom: 0.6rem;
	}
</style>
