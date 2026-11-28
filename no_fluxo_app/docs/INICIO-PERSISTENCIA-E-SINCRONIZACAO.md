# Persistência e sincronização do Início

## DEC-MOBILE-HOME-001 — Abrir pelo cache e sincronizar com a conta

**Decisão aceita.** Salvar o layout e os detalhes configurados pelo estudante no banco da conta e no armazenamento local. Abrir o Início com a cópia local e atualizar a interface quando os dados do banco chegarem. A implementação fica no planejador Flutter. A migração adiciona objetos próprios do Início e deve ser aplicada antes da publicação deste cliente.

Para contas autenticadas, o PostgreSQL do Supabase guarda a versão confirmada e o SQLite guarda a última versão recebida, as alterações locais pendentes e os dados necessários para abrir o Início offline. Para visitantes, o SQLite guarda as escolhas em um perfil local da instalação. O tema continua nas preferências do aparelho.

## O que persiste

| Dado | Banco da conta | SQLite no aparelho |
| --- | --- | --- |
| Layout | Ordem, ID de cada cartão, tipo estável, versão e configuração do cartão | Última versão confirmada e edição local pendente |
| Preferências de lembrete | Horário, dias, antecedência e demais escolhas compatíveis com o cartão | Preferência sincronizada, ativação neste aparelho e estado do agendamento |
| Prazos manuais | Registros tipados do estudante | Cópia e alterações pendentes, com edição offline |
| Aulas, avisos e progresso | Repositórios de origem existentes | Projeções necessárias ao Início, com horário da última atualização bem-sucedida |
| Dados importados de portais | O contrato atual dos conectores mantém os dados importados no aparelho | Projeções disponíveis conforme o escopo do conector |
| Permissões, IDs de notificações e credenciais | O banco recebe somente a preferência de lembrete compartilhada. | Estado de entrega e IDs pertencem ao agendador. Credenciais ficam no armazenamento próprio do conector. |

Uma configuração de lembrete pode aparecer em um segundo aparelho. A entrega nesse aparelho depende de uma ativação explícita e da permissão do sistema. A Grade e o Início editam a mesma regra de antecedência de aula. Um resumo exclusivo de um cartão pertence à instância desse cartão.

## Leitura e gravação

1. Restaurar o escopo da sessão antes de ler. Usar o ambiente e o identificador do Supabase Auth para contas, ou a chave local de visitante. Uma sessão restaurada cujo perfil ainda está carregando continua no escopo da conta.
2. Ler do SQLite a revisão confirmada e reaplicar as edições pendentes. Observar essa projeção no Riverpod e exibi-la assim que estiver disponível. Os cartões consultam os repositórios existentes e atualizam seus próprios dados em paralelo.
3. Buscar a revisão do servidor sem bloquear o Início. Gravar as novas revisões confirmadas e atualizar a projeção em uma transação local que preserve as alterações pendentes. Comparar revisões antes de aplicar respostas e validar o escopo e a geração da sessão antes de gravar qualquer resultado.
4. Ao editar, salvar a mudança e sua operação pendente na mesma transação local. Renderizar imediatamente. Processar a fila na ordem, reativando-a na abertura, no retorno do app e após recuperação de conexão. Confirmar e retirar uma operação da fila somente após o recibo do servidor.
5. Manter o layout e os dados disponíveis durante falhas de rede. Representar uma resposta completa vazia, dados ainda indisponíveis e uma falha sobre o último resultado válido como estados diferentes.

Se o Início ainda não foi configurado, usar os mesmos IDs estáveis para os cartões iniciais da conta nos dois armazenamentos. O primeiro aparelho pode abrir com essa prévia durante a leitura do servidor. Uma linha com lista vazia representa um Início configurado sem cartões. Uma prévia sem edição não grava o layout remoto.

## Contrato do banco

- Uma linha de layout por conta, com revisão inteira, versão do documento e lista ordenada de instâncias em JSONB. O conteúdo de cada cartão tem versão independente. Preservar IDs estáveis e configurações desconhecidas durante reordenação e migrações.
- Prazos manuais em registros tipados por conta, com ID estável e revisão por registro. Preservar a diferença entre um prazo com hora e um prazo informado apenas como data. Um comando de edição exige um registro existente, inclusive após a exclusão por outro aparelho.
- O cliente envia a revisão esperada e um ID de operação. O servidor valida tamanho e formato, compara a revisão, grava a alteração e registra o recibo de operação na mesma transação. Uma repetição da mesma operação devolve a confirmação sem duplicar a escrita. O ID fica associado ao hash da intenção para rejeitar reutilização incompatível sem reter o conteúdo de prazos excluídos. Um conflito de revisão sem gravação deixa a tentativa disponível para reaplicação.
- O servidor deriva o dono de `auth.uid()`. Aplicar RLS nas tabelas por conta e restringir os caminhos de escrita que podem alterar revisões. As gravações passam por RPC PostgreSQL autenticada com privilégios e checagem de propriedade explícitos. Se a função precisar de `SECURITY DEFINER`, usar `search_path` vazio e qualificar as relações. Verificar grants, acesso anônimo e isolamento entre contas em banco local de teste. [RLS do Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security) · [Funções PostgreSQL no Supabase](https://supabase.com/docs/guides/database/functions)

## Conflitos e retomada

Registrar intenções pequenas, como mover um cartão em relação a outro ID, ocultar um cartão ou mudar um campo específico. Em conflito, buscar a revisão nova, preservar as mudanças independentes e reaplicar a intenção compatível. Movimentos usam o ID do próximo cartão como âncora e são reaplicados sobre a ordem recebida. Se dois aparelhos alterarem o mesmo campo ou se a operação depender de um cartão removido, preservar a edição local para resolução pelo estudante. Uma edição antiga de prazo não deve recriar um registro excluído. Uma resposta de leitura atrasada jamais substitui uma revisão confirmada mais recente nem retira operações da fila.

Se o app fechar após o servidor aceitar a alteração mas antes de gravar o recibo local, repetir o mesmo ID de operação na próxima execução. Depois de confirmar a revisão, atualizar a cópia local e retirar o item da fila na mesma transação. Separar o agendamento de notificações dessa confirmação para que lembretes com dados válidos possam ser atualizados offline. No logout ou troca de conta, suspender a fila desse escopo, invalidar respostas antigas e cancelar os agendamentos da conta anterior pelos IDs que ela possui. Ao voltar à mesma conta, retomar as edições locais pendentes.

## Migração e entrega de lembretes

A migração cria três tabelas com RLS, duas funções PostgreSQL e as permissões desses objetos. A chave estrangeira usa `auth.users` para remover os novos registros do Início ao excluir uma conta. O SQL dispensa preenchimento retroativo. Em 26 de novembro de 2026, a migração foi aplicada ao projeto NoFluxo em produção. A leitura posterior confirmou as três tabelas com RLS, as permissões das duas funções e o isolamento entre identidades sintéticas sem gravar dados de teste.

O cliente usa um agendador local comum para o Início e a Grade. O agendador cancela por ID. Na atualização do app, identifica alertas de aula agendados pela versão anterior e oferece a antecedência escolhida pelo estudante para nova ativação. Resumos genéricos podem repetir pelo calendário do aparelho. Prazos, aulas e resumos condicionais a avisos usam agendamentos calculados para uma janela limitada com os dados disponíveis. A próxima execução do app atualiza essa janela.

## DEC-MOBILE-HOME-002 — Incluir notas, faltas e avisos no primeiro pacote

**Decisão de escopo aceita.** O primeiro pacote de widgets da integração
inclui **Hoje**, **Próximos prazos**, **Calendário UnB**, **Notas e faltas**
e **Avisos da turma**. A implementação e o aceite dos dados dos portais
seguem os critérios do [piloto de integrações](INTEGRACOES-UNB-PILOTO.md#escopo-do-primeiro-pacote-de-widgets).

- **Notas e faltas.** Mostrar por disciplina e período a menção ou nota oficial
  publicada, o total de faltas publicado e a data da atualização. O SIGAA
  fornece os registros oficiais. Mostrar notas de atividades do Aprender3
  com a respectiva origem quando estiverem disponíveis. Uma nota ainda não
  publicada ou uma frequência indisponível aparece sem valor. Uma nota zero
  ou zero faltas retorna como registro somente quando a fonte publicar o zero.
  Permitir um resumo diário no horário escolhido se houver nova publicação
  ou alteração desde a última atualização válida.
- **Avisos da turma.** Começar pelos avisos oficiais das salas do Aprender3
  e acrescentar avisos do SIGAA quando a leitura da turma for validada.
  Mostrar título, turma, data e link original, com filtragem por disciplina.
  Guardar o estado de leitura no aparelho. Permitir um resumo diário no
  horário escolhido quando houver avisos novos ainda não lidos.

O layout e as preferências de lembrete seguem o contrato do Início. As
projeções com valores de notas, faltas e avisos importados ficam no aparelho,
por perfil e fonte. Carregar a última atualização válida do cache enquanto
a fonte é consultada e exibir sua data durante falhas. Os lembretes da tela
bloqueada usam texto genérico e abrem o cartão no app.

## Ordem de implementação

1. Criar o contrato de leitura, gravação com revisão e repetição idempotente em PostgreSQL. Exercitar com duas contas sintéticas em banco descartável.
2. Criar o repositório Flutter com SQLite, a projeção observada pelo Riverpod e a fila de gravações. Usar relógio, sessão e transporte injetáveis nos testes.
3. Conectar Início e o editor de cartões. Adicionar prazos manuais como um repositório de domínio próprio. Reutilizar os repositórios existentes de Grade e Avisos.
4. Integrar as regras de lembrete ao agendador único do aparelho. Validar o corte do agendador legado antes de habilitar lembretes novos.

## Critérios de aceite

- Em partida offline com sessão restaurada, o Início aparece com o layout e os dados já salvos. Uma conta diferente não lê esse conteúdo.
- Uma leitura remota nova atualiza a ordem e os detalhes na sessão atual. Uma leitura atrasada preserva a edição local feita durante a consulta.
- Reordenar, ocultar e editar um cartão offline sobrevive ao encerramento do app. Ao reconectar, as operações persistem no banco. Repetir a mesma operação não duplica registros.
- Edições independentes em dois aparelhos sobrevivem. Um conflito no mesmo campo preserva a edição pendente para revisão.
- Uma lista vazia persistida permanece vazia. Uma falha de fonte preserva a última projeção válida de aulas ou avisos.
- Uma configuração sincronizada não ativa a entrega em outro aparelho antes de sua ativação local. A troca de conta cancela os agendamentos, invalida respostas em trânsito e suspende as gravações pendentes da conta anterior.


## Tamanho dos widgets

Segurar um widget no Início abre o seletor de tamanho. Em **Editar início**,
toque ou segure o cartão para redimensionar, use a alça para reordenar e
abra o sino para configurar lembretes. O seletor também aparece ao adicionar
um widget. O formato pequeno usa meia largura quando o espaço e a escala
de texto permitem. Médio e grande ocupam a linha inteira e mostram mais
itens.

Gravar a escolha em `settings.size` (`small`, `medium` ou `large`) no
layout existente. O cliente usa o tamanho padrão quando o campo está ausente
ou contém um valor que esta versão desconhece. O tamanho usa a mesma fila
offline e a mesma revisão enviada ao banco. Um redimensionamento independe
da operação de edição de lembrete. A alteração dispensa migração SQL.

Nos layouts ainda sem configuração, o piloto já oferece Hoje, Próximos
prazos, Notas e faltas, Avisos da turma e Calendário UnB. Layouts salvos,
incluindo uma lista vazia, continuam seguindo a escolha do estudante.
As leituras em cache preenchem os widgets antes da atualização de rede.
