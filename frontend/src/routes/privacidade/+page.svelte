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
			<h1 class="text-3xl font-bold text-foreground mb-2">Política de Privacidade</h1>
			<p class="text-sm text-muted-foreground mb-8">Última atualização: 16 de novembro de 2026.</p>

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
				<p id="acessos" class="mt-4 text-foreground/80 leading-relaxed">
					<strong class="text-foreground">Métricas de uso.</strong> Para saber quantas pessoas usam o NoFluxo
					por dia e quais telas são mais abertas, registramos, a cada tela aberta, só o tipo da tela (por
					exemplo, "Meu fluxograma de um curso"), sem o endereço completo, sem o nome do curso, sem
					parâmetros e sem o que você digitou. Se você estiver logado, também guardamos um código gerado a
					partir da sua conta e do dia (um dado pseudonimizado), que serve apenas para contar pessoas
					diferentes naquele dia: sozinho ele não mostra quem você é, muda a cada dia e não permite
					acompanhar seu uso ao longo do tempo. A chave que gera esse código fica só no nosso servidor.
					Nesses registros não guardamos IP, navegador nem dispositivo. Os números aparecem somados no
					painel da equipe e são apagados automaticamente depois de cerca de 13 meses. A base é o legítimo interesse em manter e melhorar o serviço
					(LGPD, art. 7º, IX). Como o registro não fica ligado à sua conta, excluir a conta não muda esses
					totais.
				</p>
			</section>

			<section class="mb-8">
				<h2 class="text-2xl font-semibold text-foreground mt-6 mb-4">3. Assistente Darcy: conversas e memória</h2>
				<p class="text-foreground/80 leading-relaxed">
					As conversas com a Darcy ficam salvas na sua conta, para continuarem em qualquer tela. As
					mensagens são processadas pela Maritaca AI, que gera as respostas. Para a tela abrir mais
					rápido, as últimas mensagens também ficam guardadas no seu navegador, e são apagadas quando
					você sai da conta.
				</p>
				<p class="text-foreground/80 leading-relaxed mt-4">
					Para não esquecer você entre conversas, a Darcy mantém um <strong>resumo curto</strong> do que
					importa para o seu planejamento: objetivos, preferências de horário, carga e professores,
					restrições como trabalho ou estágio e decisões já combinadas. Esse resumo não guarda nome,
					e-mail, matrícula, telefone ou documentos, nem dados sensíveis (saúde, religião, orientação
					sexual, opinião política ou origem étnica). Seus dados acadêmicos continuam vindo direto do
					histórico que você enviou.
				</p>
				<p class="text-foreground/80 leading-relaxed mt-4">
					Em <strong>“Nova conversa”</strong>, a conversa atual é arquivada: você pode reabri-la,
					retomá-la ou apagá-la depois. Em <strong>“Esquecer tudo”</strong>, todas as conversas e o
					resumo são apagados.
				</p>
				<p class="text-foreground/80 leading-relaxed mt-4">
					<strong>Prazo de guarda:</strong> mesmo que você não apague nada, conversas sem atividade há
					<strong>12 meses</strong> são apagadas automaticamente. Se a sua conta ficar <strong>2 anos</strong>
					sem usar a Darcy, as conversas e o resumo também são apagados.
				</p>
			</section>

			<section class="mb-8">
				<h2 class="text-2xl font-semibold text-foreground mt-6 mb-4">4. Direitos do Usuário (LGPD)</h2>
				<p class="text-foreground/80 leading-relaxed">
                Em conformidade com a Lei Geral de Proteção de Dados (LGPD), você tem o direito de acessar, corrigir ou 
                solicitar a exclusão de seus dados, o que pode ser feito por conta própria em <a href="/excluir-conta">/excluir-conta</a>. Como o projeto é Open Source, nosso código-fonte está disponível 
                publicamente para auditoria, garantindo que o tratamento de dados seja transparente e auditável pela 
                comunidade da UnB.
				</p>
			</section>

			<section class="mb-8">
				<h2 class="text-2xl font-semibold text-foreground mt-6 mb-4">5. Cookies e Publicidade</h2>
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
				<p class="text-foreground/80 leading-relaxed mb-4" id="perguntas-darcy">
					Guardamos o início de cada pergunta feita à Darcy (até 120 caracteres), ligado à sua conta,
					para medir o uso e o custo da IA. Esses trechos também são classificados por assunto, de forma
					automática e pelo mesmo provedor que responde à Darcy, para sabermos quais dúvidas são mais
					comuns e melhorar o site e as respostas (LGPD, art. 7º, IX). Nessa análise aparece o trecho,
					não quem perguntou. Quando a classificação encontra dado pessoal no trecho (como CPF,
					telefone ou relato de saúde), o texto é apagado. A exclusão da conta desfaz o vínculo desses
					registros com você.
				</p>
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
						<strong>Anthropic (Claude)</strong> (API comercial; usada pela Darcy só no site): as
						perguntas e as respostas não são usadas para treinar modelos. A Anthropic apaga esse
						conteúdo dos seus sistemas em até 30 dias, salvo quando precisa guardá-lo por mais tempo
						para aplicar a sua política de uso (conteúdo sinalizado por violação pode ficar por até 2
						anos) ou por obrigação legal. Os dados ficam armazenados nos Estados Unidos e podem ser
						processados em outros países onde a Anthropic opera, o que é uma transferência
						internacional de dados
						(<a href="https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data" rel="noopener noreferrer">retenção</a>,
						<a href="https://privacy.claude.com/en/articles/7996868-is-my-data-used-for-model-training" rel="noopener noreferrer">treinamento</a>,
						<a href="https://privacy.claude.com/en/articles/7996890-where-are-your-servers-located-do-you-host-your-models-on-eu-servers" rel="noopener noreferrer">localização</a>).
					</li>
					<li>
						<strong>Maritaca (Sabiá)</strong> (API; usada só por rotas antigas da Darcy no site): o conteúdo é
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

			<section class="mb-8" id="transferencia-internacional">
				<h2 class="text-2xl font-semibold text-foreground mt-6 mb-4">
					7. Transferência internacional de dados
				</h2>
				<p class="text-foreground/80 leading-relaxed mb-4">
					Quando você usa a Darcy, o conteúdo da conversa é enviado à Anthropic, empresa sediada nos
					Estados Unidos que fornece o modelo de linguagem Claude. Isso é uma transferência
					internacional de dados nos termos da LGPD.
				</p>
				<ul class="list-disc pl-6 text-foreground/80 leading-relaxed">
					<li>
						<strong>O que é enviado:</strong> o texto das suas mensagens e das respostas da conversa e
						os dados acadêmicos usados como contexto para responder (curso, disciplinas cursadas e
						planejadas e carga horária).
					</li>
					<li>
						<strong>Para quê:</strong> apenas para gerar a resposta que você pediu.
					</li>
					<li>
						<strong>Base legal:</strong> a transferência é necessária para prestar o serviço que você
						solicita ao enviar uma pergunta à Darcy (LGPD, art. 33, IX, combinado com o art. 7º, V).
					</li>
					<li>
						<strong>Garantias:</strong> a Anthropic trata esses dados como operadora, segundo os seus
						termos comerciais e o seu
						<a href="https://www.anthropic.com/legal/data-processing-addendum" rel="noopener noreferrer"
							>adendo de tratamento de dados</a
						>: não usa o conteúdo para treinar modelos e o apaga nos prazos descritos na seção
						<a href="#operadores">6</a>.
					</li>
					<li>
						<strong>Sua escolha:</strong> o uso da Darcy é opcional. Se você não enviar perguntas a ela,
						nenhum dado seu é enviado à Anthropic, e o restante do NoFluxo continua funcionando.
					</li>
				</ul>
				<p class="text-foreground/80 leading-relaxed mt-4">
					Dúvidas ou pedidos sobre essa transferência podem ser enviados para
					<a href="mailto:contato@crianex.com">contato@crianex.com</a>.
				</p>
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
