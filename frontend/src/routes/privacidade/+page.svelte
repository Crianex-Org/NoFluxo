<script lang="ts">
	import PageMeta from '$lib/components/seo/PageMeta.svelte';
</script>

<PageMeta
	title="Política de privacidade"
	description="Entenda como o NoFluxo UNB coleta, usa e protege seus dados."
/>

<main class="min-h-screen bg-background pb-12">
	<div class="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
		<div class="prose prose-sm sm:prose lg:prose-lg max-w-none">
			<h1 class="text-3xl font-bold text-foreground mb-8">Política de Privacidade</h1>

			<p class="text-foreground/80 leading-relaxed mb-8 text-lg">
				A sua privacidade é importante para nós. É política do NoFluxo UNB respeitar a sua privacidade em
				relação a qualquer informação sua que possamos coletar no site NoFluxo UNB e outros sites que
				possuímos e operamos.
			</p>

			<section class="mb-8">
				<h2 class="text-2xl font-semibold text-foreground mt-6 mb-4">1. Coleta de Informações</h2>
				<p class="text-foreground/80 leading-relaxed">
                Solicitamos informações pessoais e acadêmicas (como o histórico escolar via PDF) apenas quando 
                necessário para fornecer o serviço de recomendação de disciplinas. O processamento desses dados
                ocorre localmente ou via APIs de inteligência artificial de forma segura, com o seu conhecimento 
                e consentimento.
				</p>
			</section>

			<section class="mb-8">
				<h2 class="text-2xl font-semibold text-foreground mt-6 mb-4">2. Uso e Retenção</h2>
				<p class="text-foreground/80 leading-relaxed">
                Os dados coletados são retidos apenas pelo tempo necessário para a execução do serviço. Informações
                sensíveis extraídas de documentos acadêmicos são utilizadas exclusivamente para a análise do fluxo e
                não são compartilhadas com terceiros para fins comerciais. Empregamos medidas de segurança comercialmente
                aceitáveis para evitar perdas, roubos ou acessos não autorizados.
				</p>
			</section>

			<section class="mb-8">
				<h2 class="text-2xl font-semibold text-foreground mt-6 mb-4">3. Direitos do Usuário (LGPD)</h2>
				<p class="text-foreground/80 leading-relaxed">
                Em conformidade com a Lei Geral de Proteção de Dados (LGPD), você tem o direito de acessar, corrigir ou 
                solicitar a exclusão de seus dados, o que pode ser feito por conta própria em <a href="/excluir-conta">/excluir-conta</a>. Como o projeto é Open Source, nosso código-fonte está disponível 
                publicamente para auditoria, garantindo que o tratamento de dados seja transparente e auditável pela 
                comunidade da UnB.
				</p>
			</section>

			<section class="mb-8">
				<h2 class="text-2xl font-semibold text-foreground mt-6 mb-4">4. Cookies e Publicidade</h2>
				<p class="text-foreground/80 leading-relaxed">
					O serviço Google AdSense usa um cookie DoubleClick para veicular anúncios mais relevantes e limitar
					a frequência de exibição.
				</p>
				<p class="text-foreground/80 leading-relaxed mt-4">
					Utilizamos anúncios para compensar os custos de infraestrutura e desenvolvimento do projeto.
				</p>
				<p class="text-foreground/80 leading-relaxed mt-4">
					Você é livre para recusar a nossa solicitação de informações ou cookies, entendendo que talvez não
					possamos fornecer alguns dos serviços desejados.
				</p>
			</section>

			<section class="mb-8" id="exclusao">
				<h2 class="text-2xl font-semibold text-foreground mt-6 mb-4">5. Exclusão da conta e retenção</h2>
				<p class="text-foreground/80 leading-relaxed">
					Você pode excluir sua conta a qualquer momento em
					<a href="/excluir-conta">/excluir-conta</a>: entre com a conta, confirme sua identidade e
					confirme a exclusão. Ela vale para o site e para o app NoFluxo dos Estudos, que usam a
					mesma conta. Os dados da conta, do histórico e do fluxograma, das conversas com a Darcy, dos
					chamados de suporte, do estudo e dos comentários são apagados na hora; dados gravados por um
					aparelho ainda conectado no momento da exclusão são apagados em até cerca de 1 h 10 min.
					Se a página não funcionar, escreva para
					<a href="mailto:contato@crianex.com">contato@crianex.com</a>; respondemos em até 15 dias.
				</p>
				<p class="text-foreground/80 leading-relaxed mt-4">O que fica retido depois da exclusão:</p>
				<ul class="list-disc pl-6 text-foreground/80 leading-relaxed">
					<li>
						Registro do pedido de exclusão (protocolo, datas, situação, contagens e um código derivado
						do identificador da conta, sem email nem nome): 5 anos após a conclusão, como prova do
						atendimento (LGPD, art. 7º, II e VI, e art. 16, I; Código de Defesa do Consumidor, art.
						27). Pedidos que não tiveram efeito: 6 meses.
					</li>
					<li>
						Registros de acesso (IP, data e hora) e eventos de login (incluindo email e IP): 6 meses,
						como exige o Marco Civil da Internet (Lei nº 12.965/2014, art. 15), e depois expurgados.
					</li>
					<li>Cópias de segurança (backups) diárias do banco, mantidas pelo provedor (Supabase) por até 7 dias; dados apagados podem permanecer nelas até esse prazo.</li>
					<li>
						Respostas de outras pessoas a comentários seus no app NoFluxo dos Estudos: continuam
						visíveis, sem o comentário original.
					</li>
					<li>
						Trechos antigos de perguntas à Darcy registrados antes de 29/09/2026 não têm vínculo com a
						conta e ficam até a política de retenção do registro.
					</li>
					<li>
						Mensagens de ex-administradores em chamados de outras pessoas e registros contábeis de
						administradores: enquanto durar o registro do outro titular ou o contábil.
					</li>
				</ul>
			</section>

			<section class="mb-8" id="operadores">
				<h2 class="text-2xl font-semibold text-foreground mt-6 mb-4">6. Operadores e uso compartilhado</h2>
				<ul class="list-disc pl-6 text-foreground/80 leading-relaxed">
					<li>
						<strong>Supabase</strong> (hospedagem do banco, da autenticação e do armazenamento de
						arquivos): alcançado pela exclusão; restam apenas os backups diários, por até 7 dias.
					</li>
					<li>
						<strong>Google Gemini</strong> (Google, plano pago da API; usado pela Darcy só no site): os
						prompts e as respostas não são usados para melhorar produtos do Google; ficam registrados
						por até 55 dias, apenas para monitoramento de abuso e cumprimento de obrigações legais
						(<a href="https://ai.google.dev/gemini-api/terms" rel="noopener noreferrer">termos da API Gemini</a>).
					</li>
					<li>
						<strong>Maritaca (Sabiá)</strong> (API; usada pela Darcy só no site): o conteúdo é
						descartado logo após a geração da resposta; registros de erro podem guardar dados da
						requisição por até 30 dias; não é usado para treinar modelos, salvo acordo expresso;
						registros técnicos ficam por 18 meses; os dados de clientes da API ficam no Brasil
						(<a href="https://www.maritaca.ai/en/privacy" rel="noopener noreferrer">política da Maritaca</a>).
						A exclusão da conta não alcança esse tratamento nos provedores. O app NoFluxo dos Estudos
						não envia dados a serviços de IA.
					</li>
					<li>
						<strong>Google AdSense/DoubleClick</strong> (anúncios no site): usa cookies do navegador,
						sem vínculo com a sua conta NoFluxo; não é alcançado pela exclusão. Para removê-los, limpe
						os cookies do site nas configurações do navegador.
					</li>
				</ul>
			</section>
		</div>
	</div>
</main>

<style global>
	.prose {
		color: hsl(var(--foreground) / 0.8);
	}

	.prose h2 {
		color: hsl(var(--foreground));
	}

	.prose p {
		margin-bottom: 1rem;
		line-height: 1.6;
	}

	.prose strong {
		font-weight: 600;
		color: hsl(var(--foreground));
	}
</style>
