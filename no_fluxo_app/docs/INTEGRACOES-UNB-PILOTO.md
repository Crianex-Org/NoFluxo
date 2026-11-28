# Piloto local de SIGAA e Aprender3

Abra **Perfil → Integrações → Configurar**, preencha os dados da conta do
portal e toque em **Salvar neste aparelho**. **Testar acesso** abre a página de
login por HTTPS no próprio app, submete o formulário oficial e procura sinais de
sessão autenticada. Teste cada conta separadamente. Para fazer o primeiro teste
com o app em segundo plano, inicie o teste, vá para a tela inicial do aparelho e
volte para conferir o resultado.

O piloto aparece em builds de debug. Em um build de distribuição de teste, use
`--dart-define=ENABLE_PORTAL_INTEGRATIONS=true`. Use uma conta de teste da qual
você é titular ou para a qual tem autorização. Digite a senha diretamente no
aparelho.

## Armazenamento e execução

- As credenciais ficam em arquivos privados, por perfil NoFluxo e portal. O
  visitante usa um perfil local separado. **Remover** apaga a entrada selecionada.
- No Android, a chave AES-GCM fica no Android Keystore e o arquivo criptografado
  fica em `noBackupFilesDir`. No iOS, o arquivo em Application Support usa Data
  Protection até o primeiro desbloqueio e a pasta é excluída de backup. As senhas
  ficam fora do Keychain nas duas plataformas.
- As sessões HTTP são separadas por perfil NoFluxo e portal. O app guarda em
  memória só os cookies da sessão e verifica o painel protegido antes de enviar
  a senha novamente. Quando o portal pede nova autenticação, faz uma tentativa
  de login. Uma falha transitória deixa a sessão disponível para outra tentativa.
  Alterar ou remover credenciais, trocar de perfil ou encerrar o processo limpa
  a sessão. O cliente valida origens HTTPS, formulários e redirecionamentos.
- O teste iniciado pelo estudante tem limite total de 60 segundos no SIGAA e
  18 segundos no Aprender3. Isso inclui o formulário, os redirecionamentos e a
  verificação da sessão. O iOS pede uma janela curta para terminar se o app for
  para segundo plano. No Android, o teste segue enquanto o sistema mantém o
  processo disponível. A janela em segundo plano depende do sistema.
- A importação pode ocorrer ao abrir ou retomar o app e no botão **Sincronizar
  portais**. A entrega de lembretes configurados usa o agendador local. O
  disparo silencioso em background segue como uma etapa de implantação.

## Verificação do piloto

1. Salve cada portal e reabra o app. Cada card deve manter seu próprio estado.
2. Teste o acesso. Confirme separadamente o resultado de cada portal.
3. Repita alternando para a tela inicial do aparelho logo após tocar em
   **Testar acesso**. Ao retornar, registre o estado observado e se o aparelho
   estava bloqueado. Esse teste exercita a conclusão de uma tarefa já iniciada.
4. Remova uma conta. O outro portal deve continuar com seus dados locais.
5. Registre somente o estado, a plataforma e o contexto do teste.

```sh
flutter test test/features/integracoes
flutter analyze
```

## Inventário da conta de teste no Galaxy S10

O teste autenticado foi repetido após sair da tela de Integrações e voltar.
SIGAA e Aprender3 confirmaram a sessão existente sem nova submissão de senha.

- **Aprender3.** O painel e as consultas de inscrição e linha do tempo
  responderam com a sessão do app. A amostra confirmou título completo, nome
  curto, categoria, datas do curso, indicador de progresso e link. A sala
  virtual expôs seis atividades e links de avisos, fóruns e materiais. A
  consulta de prazos futuros respondeu vazia para a conta. O relatório de
  notas por disciplina e os campos de entrega e feedback ainda precisam de
  verificação com atividades e notas visíveis.
- **SIGAA.** O Portal Discente autenticado expôs áreas de turmas, calendário,
  notas, índices, histórico e documentos, além de oportunidades acadêmicas.
  O cliente HTTP e o teste em WebView chegaram ao painel. As linhas das
  páginas internas de turmas, horários, notas e índices ficaram sem
  confirmação no piloto. Consulte os
  [manuais do Portal SIG da UnB](https://portalsig.unb.br/manuais-e-fluxos/)
  para a cobertura de consultas e documentos acadêmicos.

O inventário registrou tipos de dados e contagens, sem copiar credenciais,
cookies ou valores acadêmicos da conta.

## Escopo do primeiro pacote de widgets

| Widget | Fonte e recorte | Verificação pendente no piloto |
| --- | --- | --- |
| **Hoje** | Turmas matriculadas no SIGAA, com horários e locais do catálogo de ofertas quando houver correspondência por disciplina, turma e período. | Confirmar uma matrícula e seu vínculo com a oferta correta. |
| **Próximos prazos** | Atividades do Aprender3 com disciplina, prazo, estado de entrega e link. | Ler uma atividade futura e uma entrega já enviada. |
| **Calendário UnB** | Datas institucionais de matrícula e trancamento no [calendário público da SAA](https://saa.unb.br/calendario-academico-graduacao/). | Conferir a data e o período letivo contra a publicação vigente. |
| **Notas e faltas** | Nota ou menção oficial e faltas publicadas no SIGAA. Notas de atividades do Aprender3 levam a identificação da fonte. | Ler linhas da própria conta nas consultas do SIGAA, testar valor publicado, zero explícito e dado ausente. Validar uma nota de atividade antes de habilitar o complemento do Aprender3. |
| **Avisos da turma** | Avisos oficiais das salas do Aprender3 e da Turma Virtual do SIGAA quando validada. | Abrir uma publicação real da própria turma; confirmar título, data e link. Verificar que atualizar duas vezes não duplica o aviso nem restaura o estado de não lido. |

Para os dois novos widgets, a primeira sincronização estabelece a referência
dos lembretes de atualização. Sincronizações seguintes atualizam o cache
pelos identificadores da fonte. Validar que uma falha preserva os dados
anteriores e que o resumo opcional dispara no horário escolhido somente
quando houver mudanças elegíveis. As regras de armazenamento e horários ficam
no [contrato do Início](INICIO-PERSISTENCIA-E-SINCRONIZACAO.md).

## Implementação e verificação da coleta

Em **Início → Editar início**, adicione **Calendário UnB**, **Notas e faltas**
e **Avisos da turma**. **Hoje** aproveita a correspondência exata com as
turmas matriculadas quando o conector devolve disciplina, turma e período.
**Próximos prazos** reúne prazos manuais e a prévia dos itens do Aprender3.
As páginas acadêmicas também abrem pelos atalhos de **Perfil → Integrações**.

A importação usa os cookies já autenticados. O Aprender3 lê consultas de
inscrição, calendário e páginas da própria turma. O SIGAA reconhece a
consulta de notas do Portal Discente e os comandos de leitura das turmas
virtuais. O calendário público combina o catálogo com as linhas de
matrícula e trancamento do PDF da SAA. Resultados incompletos preservam
o cache do perfil quando a fonte falha.

As projeções privadas e a leitura dos avisos usam o armazenamento protegido
do conector. O Android usa AES-GCM e arquivos internos excluídos de backup.
O iOS usa Data Protection com exclusão de backup. O layout e as preferências
continuam no contrato do Início. As turmas encontradas em sessão são
visíveis no Início e na Grade a partir do horário e da sala em cache. O
catálogo, quando disponível, complementa os registros em memória. A grade
manual e a projeção do
fluxograma conservam seus próprios dados offline. Os títulos das
notificações são genéricos.

No Galaxy S10, duas atualizações autenticadas confirmaram a reutilização
das sessões dos dois portais. Foram recuperados um curso, dois itens da sala
virtual e 28 avisos do Aprender3 com título, data e link, além de sete datas
do calendário. A linha do tempo do Aprender3 respondeu sem prazos. Essa
conta não forneceu notas, faltas ou turmas do SIGAA que o piloto pudesse
validar, nem notas de atividade do Aprender3. Fixtures cobrem leitura de
dados do SIGAA, zero explícito, dados ausentes e preservação de avisos lidos.

## Frequência por turma do SIGAA

A leitura de faltas segue **Portal Discente → Turmas do Semestre → Turma
Virtual → Estudantes → Frequência**. O conector usa a sessão ativa e o
comando da própria turma, verifica o código, o período e a seção exibidos
no mapa e vincula o resultado ao cartão **Notas e faltas**.

Quando o mapa publica o número de presenças e de aulas com registro, o
total de faltas é a diferença entre esses valores. Quando só há linhas por
data, o conector soma as unidades declaradas na coluna Situação. Uma
leitura sem dados suficientes fica indisponível. Quando o mapa informa que
a frequência ainda não foi lançada, o cartão mostra o estado pendente. O
aviso do mapa prevalece sobre o resumo numérico. Um zero confirmado pelo
portal aparece como zero, inclusive quando a página só tem os totais.

A frequência tem uma projeção própria no cache protegido. O cartão a
combina com as notas oficiais da mesma disciplina, período e seção. Uma
consulta parcial mantém os registros anteriores e informa que alguns
dados ainda não foram confirmados. A leitura de dados do SIGAA tem uma
janela de até 75 segundos após a autenticação. O Aprender3 continua com
45 segundos.

O fluxo e os dois formatos de frequência foram observados no SIGAA
autenticado. Os testes do conector reproduzem o formulário de seleção,
a navegação para o mapa, a diferença entre zero e ausência de dados e a
preservação do cache parcial com dados de teste.
