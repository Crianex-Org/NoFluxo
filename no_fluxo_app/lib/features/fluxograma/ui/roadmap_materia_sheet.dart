import 'package:flutter/material.dart';

import '../../../core/models/curso_model.dart';
import '../../../core/models/materia_model.dart';
import '../../../core/models/user_model.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_theme.dart';
import '../domain/prerequisito_chain.dart';
import '../domain/status_resolver.dart';
import 'materia_details_sheet.dart';

/// Largura fixa de cada card do roadmap. O card cresce em ALTURA conforme o
/// conteúdo (nome em até 2 linhas + etiquetas) — nada é cortado no mobile.
const double _larguraCard = 150;

/// Chave do card de [codigo] na seção [secao] (`libera` ou `ate`).
///
/// O mesmo código aparece nas duas faixas (e no cabeçalho), então a chave é o
/// que permite mirar um card específico — em teste e em acessibilidade.
Key chaveCardRoadmap(String secao, String codigo) =>
    ValueKey('roadmap-$secao-${codigo.trim().toUpperCase()}');

/// Abre o "roadmap da matéria": os cards ligados por setas mostrando a cadeia.
///
/// É o gesto de SEGURAR (long-press) um card do fluxograma; o toque simples
/// continua abrindo [mostrarDetalhesMateria], sem mudança.
Future<void> mostrarRoadmapMateria(
  BuildContext context, {
  required MateriaModel materia,
  required CursoModel curso,
  required ResultadoStatus resultado,
  DadosFluxogramaUser? dados,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (_) => RoadmapMateriaSheet(
      materia: materia,
      curso: curso,
      resultado: resultado,
      dados: dados,
    ),
  );
}

/// Folha do roadmap: **o que esta matéria libera direto** e, depois, a cadeia
/// completa até chegar nela.
///
/// A seção "libera" mostra só o primeiro nível de propósito — a transitiva
/// enchia a tela de cards e parava de comunicar. Para seguir a corrente, o
/// toque num card abre o roadmap dele.
///
/// Espelha os dois roadmaps horizontais do site
/// (`PrerequisiteChainDialog.svelte`): uma faixa rolável na horizontal por
/// seção, camadas separadas por setas e matérias da mesma camada empilhadas
/// na vertical dentro da coluna.
///
/// Gestos: a faixa é um [SingleChildScrollView] horizontal dentro do
/// [ListView] vertical do sheet. Como os eixos são diferentes, cada scroll
/// tem seu próprio reconhecedor e nenhum trava o outro — arrastar de lado
/// percorre o roadmap, arrastar para cima/baixo rola (ou fecha) a folha.
class RoadmapMateriaSheet extends StatefulWidget {
  final MateriaModel materia;
  final CursoModel curso;
  final ResultadoStatus resultado;

  /// Histórico do aluno, repassado ao modal de detalhes aberto por um card.
  final DadosFluxogramaUser? dados;

  const RoadmapMateriaSheet({
    super.key,
    required this.materia,
    required this.curso,
    required this.resultado,
    this.dados,
  });

  @override
  State<RoadmapMateriaSheet> createState() => _RoadmapMateriaSheetState();
}

class _RoadmapMateriaSheetState extends State<RoadmapMateriaSheet> {
  late final CadeiaLiberacoes _libera = montarCadeiaLiberacoes(
    curso: widget.curso,
    codigoMateria: widget.materia.codigoMateria,
  );

  late final CadeiaPreRequisitos _ate = montarCadeiaPreRequisitos(
    curso: widget.curso,
    codigoMateria: widget.materia.codigoMateria,
  );

  void _abrirDetalhes(MateriaModel materia) {
    mostrarDetalhesMateria(
      context,
      materia: materia,
      curso: widget.curso,
      resultado: widget.resultado,
      dadosUsuario: encontrarDadosDaMateria(
        widget.dados,
        materia.codigoMateria,
      ),
      dados: widget.dados,
    );
  }

  /// Toque num card do roadmap.
  ///
  /// Na matéria de origem ("Você está aqui") abre os detalhes; em qualquer
  /// outra abre o roadmap DELA. Como a seção "libera" mostra só o nível
  /// direto, é assim que se percorre a corrente (APC → OO → MD2): um passo
  /// por vez, sem a parede de cards da versão transitiva.
  void _aoTocarCard(MateriaModel materia) {
    if (materia.codigoMateria.trim().toUpperCase() ==
        widget.materia.codigoMateria.trim().toUpperCase()) {
      _abrirDetalhes(materia);
      return;
    }
    mostrarRoadmapMateria(
      context,
      materia: materia,
      curso: widget.curso,
      resultado: widget.resultado,
      dados: widget.dados,
    );
  }

  /// Card da própria matéria: abre a primeira coluna dos dois roadmaps.
  _DadosCard get _cardOrigem => _DadosCard(
    codigo: widget.materia.codigoMateria,
    nome: widget.materia.nomeMateria,
    status: widget.resultado.statusDe(widget.materia.codigoMateria),
    destaque: true,
    materia: widget.materia,
  );

  /// Colunas da seção "libera": origem → o que ela destrava DIRETO.
  ///
  /// Só a primeira camada de propósito. A cadeia transitiva existe na lógica
  /// (e é testada), mas na tela vira ruído: uma matéria com 4 dependentes
  /// diretos gera uma segunda camada com dez e o desenho deixa de comunicar.
  /// Para seguir a corrente, o aluno toca num card e abre o roadmap dele.
  List<_ColunaRoadmap> get _colunasLibera {
    final diretas = _libera.camadas.isEmpty
        ? const <NoLiberacao>[]
        : _libera.camadas.first.materias;
    return [
      _ColunaRoadmap(cards: [_cardOrigem], setaPontilhada: false),
      if (diretas.isNotEmpty)
        _ColunaRoadmap(
          setaPontilhada: _libera.camadas.first.somenteOpcoes,
          cards: [
            for (final no in diretas)
              _DadosCard(
                codigo: no.codigo,
                nome: no.nome,
                status: widget.resultado.statusDe(no.codigo),
                opcao: no.apenasOpcao,
                emCiclo: no.emCiclo,
                materia: no.materia,
              ),
          ],
        ),
    ];
  }

  /// Colunas da seção "até esta matéria": camada mais profunda → … → origem.
  ///
  /// As camadas vêm numeradas a partir do alvo (1 = pré-requisito direto),
  /// então a leitura da esquerda para a direita percorre em ordem inversa e
  /// termina no card da própria matéria.
  List<_ColunaRoadmap> get _colunasAte {
    final camadas = [..._ate.camadas]
      ..sort((a, b) => b.nivel.compareTo(a.nivel));
    return [
      for (final camada in camadas)
        _ColunaRoadmap(
          setaPontilhada: camada.materias.every((no) => !no.obrigatorio),
          cards: [
            for (final no in camada.materias)
              _DadosCard(
                codigo: no.codigo,
                nome: no.nome,
                status: widget.resultado.statusDe(no.codigo),
                opcao: !no.obrigatorio,
                emCiclo: no.emCiclo,
                materia: no.materia,
              ),
          ],
        ),
      _ColunaRoadmap(cards: [_cardOrigem], setaPontilhada: false),
    ];
  }

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;

    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.7,
      minChildSize: 0.4,
      maxChildSize: 0.95,
      builder: (context, scrollController) => ListView(
        controller: scrollController,
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
        children: [
          const _Puxador(),
          _Cabecalho(
            materia: widget.materia,
            status: widget.resultado.statusDe(widget.materia.codigoMateria),
          ),
          const SizedBox(height: 18),

          // ── O que esta matéria libera (a seção principal) ────────────────
          _TituloSecao(
            icone: Icons.rocket_launch_outlined,
            cor: AppColors.destaqueModuloLivre,
            texto: 'O que esta matéria libera',
          ),
          const SizedBox(height: 6),
          if (_libera.vazia)
            _Vazio(texto: 'Esta matéria não é pré-requisito de nenhuma outra.')
          else ...[
            Text(
              'Siga as setas: cada camada só destrava depois da anterior.',
              style: tema.labelSmall?.copyWith(
                color: AppColors.mutedForeground,
              ),
            ),
            const SizedBox(height: 8),
            _Roadmap(
              secao: 'libera',
              cor: AppColors.destaqueModuloLivre,
              colunas: _colunasLibera,
              onAbrir: _aoTocarCard,
            ),
            if (_libera.temOpcoes) ...[
              const SizedBox(height: 6),
              _Rodape(
                texto:
                    'Seta pontilhada: esta matéria é só UMA DAS OPÇÕES de '
                    'pré-requisito — cumprir só ela pode não liberar a '
                    'próxima.',
              ),
            ],
            if (_libera.temCiclo) ...[
              const SizedBox(height: 6),
              _Rodape(
                texto:
                    'A matriz registra um ciclo de pré-requisitos nesta '
                    'cadeia — confira no SIGAA antes de se planejar.',
                cor: AppColors.materiaAvailable,
              ),
            ],
          ],
          const SizedBox(height: 22),

          // ── Até esta matéria (a cadeia para trás) ────────────────────────
          _TituloSecao(
            icone: Icons.account_tree_outlined,
            cor: AppColors.accent,
            texto: 'Até esta matéria',
          ),
          const SizedBox(height: 6),
          if (_ate.vazia)
            _Vazio(texto: 'Esta matéria não tem pré-requisitos.')
          else ...[
            Text(
              'O caminho que leva até ela, na ordem de quem vem antes.',
              style: tema.labelSmall?.copyWith(
                color: AppColors.mutedForeground,
              ),
            ),
            const SizedBox(height: 8),
            _Roadmap(
              secao: 'ate',
              cor: AppColors.accent,
              colunas: _colunasAte,
              onAbrir: _aoTocarCard,
            ),
          ],
          const SizedBox(height: 14),
          Text(
            'Toque num card para ver os detalhes da matéria.',
            style: tema.labelSmall?.copyWith(color: AppColors.mutedForeground),
          ),
        ],
      ),
    );
  }
}

// ── Peças ────────────────────────────────────────────────────────────────────

class _Puxador extends StatelessWidget {
  const _Puxador();

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Container(
        width: 36,
        height: 4,
        margin: const EdgeInsets.only(bottom: 14),
        decoration: BoxDecoration(
          color: AppColors.border,
          borderRadius: BorderRadius.circular(2),
        ),
      ),
    );
  }
}

class _Cabecalho extends StatelessWidget {
  final MateriaModel materia;
  final StatusMateria status;

  const _Cabecalho({required this.materia, required this.status});

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Text(
              materia.codigoMateria,
              style: AppTheme.codigoMateriaStyle(
                fontSize: 13,
                color: AppColors.accent,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(width: 10),
            _Bolinha(cor: status.cor),
            const SizedBox(width: 6),
            Flexible(
              child: Text(
                status.label,
                style: tema.labelSmall?.copyWith(
                  color: AppColors.mutedForeground,
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 4),
        Text(materia.nomeMateria, style: tema.titleMedium),
      ],
    );
  }
}

class _Bolinha extends StatelessWidget {
  final Color cor;

  const _Bolinha({required this.cor});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 9,
      height: 9,
      decoration: BoxDecoration(
        color: cor,
        shape: BoxShape.circle,
        border: Border.all(color: Colors.white.withValues(alpha: 0.18)),
      ),
    );
  }
}

class _TituloSecao extends StatelessWidget {
  final IconData icone;
  final Color cor;
  final String texto;

  const _TituloSecao({
    required this.icone,
    required this.cor,
    required this.texto,
  });

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Icon(icone, size: 16, color: cor),
        const SizedBox(width: 8),
        Expanded(
          child: Text(texto, style: Theme.of(context).textTheme.titleSmall),
        ),
      ],
    );
  }
}

class _Vazio extends StatelessWidget {
  final String texto;

  const _Vazio({required this.texto});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Text(
        texto,
        style: Theme.of(
          context,
        ).textTheme.bodySmall?.copyWith(color: AppColors.mutedForeground),
      ),
    );
  }
}

class _Rodape extends StatelessWidget {
  final String texto;
  final Color? cor;

  const _Rodape({required this.texto, this.cor});

  @override
  Widget build(BuildContext context) {
    return Text(
      texto,
      style: Theme.of(context).textTheme.labelSmall?.copyWith(
        color: cor ?? AppColors.mutedForeground,
        height: 1.4,
      ),
    );
  }
}

// ── Roadmap horizontal ───────────────────────────────────────────────────────

/// Uma coluna do roadmap: as matérias da mesma camada, empilhadas.
class _ColunaRoadmap {
  final List<_DadosCard> cards;

  /// A seta que CHEGA nesta coluna é pontilhada (camada só de opções).
  final bool setaPontilhada;

  const _ColunaRoadmap({required this.cards, required this.setaPontilhada});
}

class _DadosCard {
  final String codigo;
  final String nome;
  final StatusMateria status;
  final bool destaque;
  final bool opcao;
  final bool emCiclo;

  /// Null quando o código é citado numa expressão mas não está na matriz —
  /// nesse caso o card não abre detalhes.
  final MateriaModel? materia;

  const _DadosCard({
    required this.codigo,
    required this.nome,
    required this.status,
    required this.materia,
    this.destaque = false,
    this.opcao = false,
    this.emCiclo = false,
  });
}

/// Faixa horizontal rolável com as colunas separadas por setas.
///
/// A altura NÃO é fixa: o [Row] se dimensiona pelo conteúdo, então uma coluna
/// com várias matérias (ou nomes de duas linhas) cresce sem cortar nada.
class _Roadmap extends StatelessWidget {
  /// Identifica a faixa nas chaves dos cards (`libera` ou `ate`).
  final String secao;
  final Color cor;
  final List<_ColunaRoadmap> colunas;
  final void Function(MateriaModel materia) onAbrir;

  const _Roadmap({
    required this.secao,
    required this.cor,
    required this.colunas,
    required this.onAbrir,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        color: Colors.black.withValues(alpha: 0.25),
        borderRadius: BorderRadius.circular(AppTheme.radius),
        border: Border.all(color: cor.withValues(alpha: 0.30)),
      ),
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 14),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            for (var i = 0; i < colunas.length; i++) ...[
              if (i > 0) _Seta(cor: cor, pontilhada: colunas[i].setaPontilhada),
              SizedBox(
                width: _larguraCard,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    for (final card in colunas[i].cards)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: _CardRoadmap(
                          key: chaveCardRoadmap(secao, card.codigo),
                          dados: card,
                          cor: cor,
                          onAbrir: onAbrir,
                        ),
                      ),
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// Seta entre camadas: sólida quando cumprir a camada anterior realmente
/// destrava a seguinte; pontilhada quando a matéria é só uma das opções.
class _Seta extends StatelessWidget {
  final Color cor;
  final bool pontilhada;

  const _Seta({required this.cor, required this.pontilhada});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 6),
      child: Semantics(
        label: pontilhada ? 'libera (uma das opções)' : 'libera',
        child: CustomPaint(
          size: const Size(30, 16),
          painter: _PinturaSeta(cor: cor, pontilhada: pontilhada),
        ),
      ),
    );
  }
}

class _PinturaSeta extends CustomPainter {
  final Color cor;
  final bool pontilhada;

  const _PinturaSeta({required this.cor, required this.pontilhada});

  @override
  void paint(Canvas canvas, Size size) {
    final traco = Paint()
      ..color = cor
      ..strokeWidth = 2
      ..strokeCap = StrokeCap.round;
    final y = size.height / 2;
    final fim = size.width - 7;

    if (pontilhada) {
      var x = 0.0;
      while (x < fim) {
        final ate = (x + 4) > fim ? fim : (x + 4);
        canvas.drawLine(Offset(x, y), Offset(ate, y), traco);
        x += 7;
      }
    } else {
      canvas.drawLine(Offset(0, y), Offset(fim, y), traco);
    }

    final cabeca = Path()
      ..moveTo(size.width, y)
      ..lineTo(fim - 1, y - 5)
      ..lineTo(fim - 1, y + 5)
      ..close();
    canvas.drawPath(cabeca, Paint()..color = cor);
  }

  @override
  bool shouldRepaint(_PinturaSeta anterior) =>
      anterior.cor != cor || anterior.pontilhada != pontilhada;
}

/// Card compacto do roadmap: código mono, nome em até 2 linhas e a cor do
/// status (mesma paleta dos cards do fluxograma).
class _CardRoadmap extends StatelessWidget {
  final _DadosCard dados;
  final Color cor;
  final void Function(MateriaModel materia) onAbrir;

  const _CardRoadmap({
    super.key,
    required this.dados,
    required this.cor,
    required this.onAbrir,
  });

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    final materia = dados.materia;
    final borda = dados.destaque
        ? AppColors.accent
        : cor.withValues(alpha: 0.5);

    return Material(
      color: dados.status.cor,
      borderRadius: BorderRadius.circular(AppTheme.radius),
      child: InkWell(
        borderRadius: BorderRadius.circular(AppTheme.radius),
        onTap: materia == null ? null : () => onAbrir(materia),
        child: Container(
          padding: const EdgeInsets.all(9),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(AppTheme.radius),
            border: Border.all(color: borda, width: dados.destaque ? 1.6 : 1),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                dados.codigo,
                style: AppTheme.codigoMateriaStyle(
                  fontSize: 10.5,
                  color: Colors.white.withValues(alpha: 0.78),
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 3),
              Text(
                dados.nome,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: tema.bodySmall?.copyWith(
                  fontSize: 11.5,
                  color: Colors.white,
                  fontWeight: FontWeight.w600,
                  height: 1.2,
                ),
              ),
              const SizedBox(height: 5),
              Text(
                dados.status.label,
                style: tema.labelSmall?.copyWith(
                  fontSize: 9.5,
                  color: Colors.white.withValues(alpha: 0.72),
                ),
              ),
              if (dados.destaque) const _Etiqueta(texto: 'Você está aqui'),
              if (dados.opcao) const _Etiqueta(texto: 'uma das opções'),
              if (dados.emCiclo) const _Etiqueta(texto: 'ciclo'),
            ],
          ),
        ),
      ),
    );
  }
}

class _Etiqueta extends StatelessWidget {
  final String texto;

  const _Etiqueta({required this.texto});

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(top: 5),
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      decoration: BoxDecoration(
        color: Colors.black.withValues(alpha: 0.30),
        borderRadius: BorderRadius.circular(6),
      ),
      child: Text(
        texto,
        style: Theme.of(context).textTheme.labelSmall?.copyWith(
          fontSize: 9,
          color: Colors.white.withValues(alpha: 0.85),
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}
