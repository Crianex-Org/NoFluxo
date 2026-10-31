<script lang="ts">
	import PageMeta from '$lib/components/seo/PageMeta.svelte';

	const contato = 'contato@crianex.com';
	const versao = '30 de outubro de 2026';
</script>

<PageMeta
	title="Política de privacidade — NoFluxo dos Estudos"
	description="Como o app NoFluxo dos Estudos trata seus dados: conta, estudo, comentários e métricas de uso."
/>

<div class="bg-background min-h-screen pb-16">
	<div class="mx-auto max-w-3xl px-4 pt-10 sm:px-6 lg:px-8">
		<article class="estudos-doc">
			<p class="eyebrow">NoFluxo dos Estudos · app para iOS e Android</p>
			<h1>Política de privacidade</h1>
			<p class="lead">
				Esta política explica quais dados o aplicativo <strong>NoFluxo dos Estudos</strong> trata,
				para quê, com quem são compartilhados, por quanto tempo ficam guardados e como você exerce
				seus direitos. Ela vale para o app. O site NoFluxo tem
				<a href="/privacidade">política própria</a>.
			</p>
			<p class="meta">Versão de {versao}.</p>

			<section>
				<h2>1. Quem é o responsável</h2>
				<p>
					O NoFluxo dos Estudos é desenvolvido e publicado por
					<strong>Otavio Oliveira de Maya Viana</strong>, nome que aparece como desenvolvedor na App
					Store e no Google Play, sob a marca <strong>Crianex</strong> (NoFluxo, by Crianex). Ele é
					o controlador dos seus dados, nos termos da Lei Geral de Proteção de Dados (LGPD, Lei nº
					13.709/2018). Como agente de tratamento de pequeno porte, não indicamos encarregado
					(Resolução CD/ANPD nº 2/2022); o canal para qualquer assunto de privacidade é
					<a href="mailto:{contato}">{contato}</a>.
				</p>
			</section>

			<section>
				<h2>2. Dados que tratamos</h2>
				<h3>Conta e acessos</h3>
				<p>
					Você pode criar uma conta no app com email e senha, sem ter usado o site antes. A partir
					da versão 1.0.2, também pode entrar ou se cadastrar com Google e, no iPhone, com Apple.
					A mesma conta vale no app e no site NoFluxo. Guardamos seu <strong>email</strong>, um
					<strong>identificador da conta</strong> e, quando fornecido pelo provedor, seu
					<strong>nome</strong> para compor o perfil. Se escolher ocultar seu email na Apple,
					usamos o endereço de retransmissão fornecido por ela. Contas com emails diferentes não
					são unidas automaticamente.
				</p>
				<p>
					A senha NoFluxo é enviada apenas ao serviço de autenticação e não é guardada pelo app.
					Ao escolher Google ou Apple, você se autentica com o próprio provedor; não recebemos sua
					senha dele. Recebemos a identificação necessária para validar o acesso. Para o login Apple,
					guardamos no servidor, de forma cifrada e com acesso restrito, a credencial necessária
					para revogar o acesso ao excluir a conta. Ao entrar e usar o app, a autenticação e nossos
					servidores registram IP, data e hora dos acessos. Não pedimos telefone, data de nascimento
					nem documentos.
				</p>

				<h3>Atividade de estudo</h3>
				<p>
					Para mostrar seu progresso e montar revisões, registramos o que você faz no app: as
					questões apresentadas em cada sessão, a resposta que você deu, se acertou e o horário; as
					teorias que você marcou como lidas; o agendamento de revisões (repetição espaçada); os
					simulados, cada resposta que você marcou, alterou ou limpou (guardamos o histórico dessas
					alterações) e a nota; e, quando você usa “O que eu errei?”, a classificação do erro. XP,
					nível, ofensiva e estatísticas são calculados a partir desses registros e mostrados só a
					você.
				</p>

				<h3>Comentários</h3>
				<p>
					Se você comentar uma questão ou teoria, guardamos o texto, as curtidas e as denúncias que
					você fizer. Comentários são vistos por outros alunos que já responderam ou leram o mesmo
					conteúdo e pela moderação. Seu nome e seu email não aparecem para outros alunos: o autor é
					exibido como “Participante”. Ainda assim, o texto em si é visível, então evite escrever
					dados pessoais. Todo comentário é publicado como spoiler (fica oculto até o leitor escolher
					mostrá-lo).
				</p>
				<p>
					Para ver e escrever comentários, você aceita as
					<a href="/estudos/regras">Regras da comunidade</a>; guardamos a versão aceita e a data. Antes
					da publicação, um filtro automático — feito com listas de palavras e padrões, sem
					inteligência artificial — recusa textos com ofensas, email, telefone, CPF ou links fora de
					sites oficiais. O texto recusado não é guardado.
				</p>
				<p>
					Você pode apagar um comentário seu pelo app: o texto é removido na hora, e fica só um
					registro mínimo (data e item). Você também pode denunciar comentários e bloquear autores. Ao
					bloquear um autor, todos os comentários dele somem para você — por isso você pode perceber
					quais comentários são da mesma pessoa. O autor não é avisado. A moderação vê o comentário
					que motivou o bloqueio.
				</p>
				<p>
					Uma denúncia de abuso, ou três denúncias por outros motivos, oculta o comentário
					automaticamente até a revisão humana, feita em até 24 horas. Essa ocultação é uma decisão
					automatizada: se um comentário seu foi ocultado, você pode pedir a revisão pelo contato
					abaixo (LGPD, art. 20). A moderação pode ocultar comentários e suspender quem viola as
					regras.
				</p>
				<p>
					Ao excluir a conta, seus comentários (inclusive os denunciados ou ocultados) e as denúncias
					que você fez são apagados. Respostas de outras pessoas a seus comentários continuam visíveis,
					sem o comentário original.
				</p>

				<h3>Métricas de uso e de falhas</h3>
				<p>
					O app envia periodicamente contagens diárias: quais seções foram abertas e quantas vezes,
					quanto tempo telas e conteúdos levaram para carregar e quais tipos de falha ocorreram (por
					exemplo, falta de conexão ou tempo esgotado). Junto vão a plataforma (iOS ou Android), a
					versão do app e um identificador aleatório gerado pelo app neste aparelho (o mesmo para
					todas as contas usadas nesta instalação), que não deriva do hardware nem é usado para
					publicidade. Essas contagens ficam vinculadas à sua conta e não incluem o texto das
					questões, o que você escreveu, sua senha ou seu token de acesso. O envio é automático e
					não há opção no app para desativá-lo, porque ele é necessário para operar o serviço; se
					quiser se opor a esse tratamento, escreva para <a href="mailto:{contato}">{contato}</a> e avaliaremos
					o pedido nos termos do art. 18, §2º, da LGPD. Em Conta → Aparelhos de métricas você vê e retira
					aparelhos antigos.
				</p>

				<h3>No seu aparelho</h3>
				<p>
					Para funcionar sem conexão, o app guarda no aparelho, separada por conta, uma cópia do que
					você abriu (teorias, questões, progresso, histórico, simulados e comentários exibidos),
					todas as respostas e leituras feitas neste aparelho — enviadas ou não — e suas
					preferências (como meta diária e recompensas). A sessão de login fica no armazenamento
					seguro do sistema (Keychain no iOS, Keystore no Android) e é apagada ao sair da conta. A
					cópia local permanece até você desinstalar o app ou limpar os dados do app nas configurações
					do sistema. As cópias locais de comentários são apagadas
					do aparelho quando você bloqueia ou desbloqueia um autor, denuncia ou apaga um comentário ou
					aceita as regras. A lista de autores bloqueados não é guardada no aparelho.
				</p>

				<h3>O que não coletamos</h3>
				<p>
					Localização, contatos, fotos, câmera, microfone, identificador de publicidade e dados de
					pagamento. O app não exibe anúncios e não usa ferramentas de terceiros de análise,
					rastreamento ou publicidade.
				</p>
			</section>

			<section>
				<h2>3. Para que usamos e com qual base legal</h2>
				<ul>
					<li>
						<strong>Prestar o serviço</strong> — autenticar você, guardar e mostrar seu progresso, corrigir
						questões, agendar revisões e manter simulados: execução do contrato com você (LGPD, art. 7º,
						V).
					</li>
					<li>
						<strong>Comentários e moderação</strong> — exibir a discussão e tratar denúncias: execução
						do contrato e legítimo interesse em manter um ambiente seguro (art. 7º, V e IX).
					</li>
					<li>
						<strong>Métricas de uso e falhas</strong> — entender o uso, encontrar erros e melhorar o app:
						legítimo interesse (art. 7º, IX), com dados mínimos, contados por dia.
					</li>
					<li>
						<strong>Obrigações legais</strong> — guardar registros de acesso e atender ordens de autoridades
						competentes (art. 7º, II).
					</li>
				</ul>
				<p>
					O conteúdo de estudo (questões e teorias) foi produzido com apoio de inteligência
					artificial. Seus dados, respostas e comentários <strong>não</strong> são enviados a serviços
					de inteligência artificial pelo app.
				</p>
			</section>

			<section>
				<h2>4. Compartilhamento</h2>
				<p>
					Não vendemos nem alugamos seus dados. Eles são tratados por fornecedores que operam a
					infraestrutura em nosso nome — hospedagem do servidor e o Supabase, usado para
					autenticação e banco de dados —, que só podem usá-los para prestar esse serviço e devem
					oferecer proteção compatível com esta política. Alguns desses fornecedores podem tratar
					dados fora do Brasil (por exemplo, nos Estados Unidos); nesses casos, a transferência
					segue o art. 33 da LGPD, com garantias contratuais de proteção. Comentários são visíveis a
					outros alunos, como descrito acima. Podemos fornecer dados a autoridades quando houver
					obrigação legal ou ordem judicial.
				</p>
				<p>
					Se você escolher entrar com Google ou Apple, o provedor escolhido participa da
					autenticação e trata os dados desse acesso segundo sua própria política de privacidade.
					Essa opção é voluntária: email e senha continuam disponíveis. Não enviamos sua atividade
					de estudo nem seus comentários a esses provedores para autenticar você.
				</p>
				<p>
					A Darcy, assistente de inteligência artificial, é um recurso do site NoFluxo, e não do app.
					O que você pergunta a ela no site segue a
					<a href="/privacidade">política do site</a>, que lista os provedores de IA. O app não envia
					seus dados a serviços de inteligência artificial.
				</p>
			</section>

			<section>
				<h2>5. Por quanto tempo guardamos</h2>
				<ul>
					<li>Credenciais Apple para revogação: enquanto a conta existir; são revogadas e removidas durante a exclusão da conta.</li>
					<li>Registros de falhas nas métricas: até 30 dias.</li>
					<li>Bloqueios de autores: até você desbloquear ou excluir a conta.</li>
					<li>Contador diário de bloqueios (usado no limite de 20 por dia): até 2 dias.</li>
					<li>Aceite das Regras da comunidade: enquanto a conta existir.</li>
					<li>Suspensões, incluindo o motivo escrito pela moderação: enquanto a conta existir.</li>
					<li>
						Denúncias e registros de moderação: enquanto o comentário existir. As denúncias que você
						fez são apagadas ao excluir a conta.
					</li>
					<li>
						Comentário apagado por você: o texto sai na hora; fica um registro mínimo (data e item) até
						a exclusão da conta.
					</li>
					<li>Contagens diárias de uso e de envios perdidos: até 180 dias.</li>
					<li>
						Registros de acesso (IP, data e hora) e eventos de login (incluindo email e IP): 6 meses,
						como exige o Marco Civil da Internet (Lei nº 12.965/2014, art. 15).
					</li>
					<li>
						Ao excluir a conta em
						<a href="https://no-fluxo.crianex.com/excluir-conta">no-fluxo.crianex.com/excluir-conta</a>,
						os dados da conta, do estudo, os comentários e as métricas são apagados na hora. Dados
						gravados por um aparelho ainda conectado no momento da exclusão são apagados em até cerca
						de 1 h 10 min.
					</li>
					<li>
						Registro do pedido de exclusão (protocolo, datas, situação, contagens e um código derivado
						do identificador da conta, sem email nem nome): 5 anos após a conclusão, como prova do
						atendimento (LGPD, art. 7º, II e VI, e art. 16, I; Código de Defesa do Consumidor, art.
						27). Pedidos que não tiveram efeito: 6 meses.
					</li>
					<li>
						Cópias de segurança (backups) diárias do banco, mantidas pelo provedor (Supabase) por até 7 dias; dados apagados podem permanecer nelas até esse prazo.
					</li>
					<li>
						Registro de cada aparelho de métricas (identificador aleatório e data do último envio):
						enquanto a conta existir, para evitar contagens duplicadas.
					</li>
					<li>
						Conta, atividade de estudo, simulados e comentários: enquanto sua conta existir. Ao excluir
						a conta, são apagados na hora, ressalvadas as hipóteses de guarda previstas em lei.
					</li>
				</ul>
			</section>

			<section>
				<h2>6. Segurança</h2>
				<p>
					A comunicação entre o app e nossos servidores é criptografada (HTTPS). O acesso aos dados
					no servidor é restrito ao serviço do app e a pessoas autorizadas. No aparelho, a sessão de
					login fica no armazenamento seguro do sistema; a cópia local de conteúdo e respostas é
					protegida pelos mecanismos de segurança do próprio aparelho. Nenhum sistema é totalmente
					imune a incidentes; se ocorrer incidente de segurança que possa acarretar risco ou dano
					relevante, comunicaremos você e a ANPD nos prazos da LGPD e da regulamentação da ANPD.
				</p>
			</section>

			<section id="direitos">
				<h2>7. Seus direitos e como exercê-los</h2>
				<p>
					Pela LGPD (art. 18), você pode pedir: confirmação de que tratamos seus dados; acesso a
					eles; correção; anonimização, bloqueio ou eliminação de dados desnecessários ou tratados
					em desconformidade; portabilidade; informação sobre com quem compartilhamos; e eliminação
					dos dados da sua conta. Você também pode se opor a tratamentos baseados em legítimo
					interesse.
				</p>
				<p>
					Para <strong>excluir sua conta</strong>, acesse Conta → Excluir conta no app. Na versão
					1.0.2, quem entrou com Apple conclui a reautenticação e a exclusão dentro do app, com
					revogação do acesso Apple. Para os demais métodos, o app abre a página
					<a href="https://no-fluxo.crianex.com/excluir-conta">no-fluxo.crianex.com/excluir-conta</a>:
					entre com a conta, confirme sua identidade e confirme a exclusão. Ela vale para o site e
					para o app, que usam a mesma conta. Para exercer outros direitos, para excluir só os dados
					do app, ou se a página não funcionar (por exemplo, se você nunca confirmou o email),
					escreva para <a href="mailto:{contato}">{contato}</a> a partir do email da sua conta, com o
					assunto “Privacidade — NoFluxo dos Estudos”. Podemos pedir uma confirmação para ter certeza
					de que o pedido é seu. Respondemos em até 15 dias, informando o que foi feito ou o motivo
					legal que impeça o atendimento. O passo a passo está na
					<a href="/estudos/suporte#excluir-conta">página de suporte</a>.
				</p>
				<p>
					Se não ficar satisfeito com a resposta, você pode reclamar à Autoridade Nacional de
					Proteção de Dados (ANPD).
				</p>
			</section>

			<section>
				<h2>8. Crianças e adolescentes</h2>
				<p>
					O app é voltado a estudantes de concursos e de graduação e não é direcionado a crianças
					(menores de 12 anos); não coletamos intencionalmente seus dados. Adolescentes devem usá-lo
					com conhecimento dos pais ou responsáveis, e seus dados são tratados no seu melhor
					interesse (LGPD, art. 14). Se souber de uma conta de criança, escreva para
					<a href="mailto:{contato}">{contato}</a> para que possamos tratar o caso.
				</p>
			</section>

			<section>
				<h2>9. Alterações</h2>
				<p>
					Podemos atualizar esta política para refletir mudanças no app ou na lei. A data no topo
					indica a versão atual. Mudanças relevantes serão informadas nesta página e, quando
					possível, também no app, no site ou por email.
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
	h3 {
		font-size: 1.05rem;
		font-weight: 650;
		color: hsl(var(--foreground));
		margin: 1.25rem 0 0.4rem;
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
</style>
