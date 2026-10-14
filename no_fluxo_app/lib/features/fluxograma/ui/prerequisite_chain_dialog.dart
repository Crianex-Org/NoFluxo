import 'package:flutter/material.dart';

import '../../../core/models/curso_model.dart';
import '../../../core/models/materia_model.dart';
import '../../../core/theme/app_theme.dart';
import '../domain/cadeia_pre_requisitos.dart';
import '../domain/ordem_topologica.dart';
import '../domain/status_resolver.dart';

// Cores do PrerequisiteChainDialog.svelte do site (Tailwind v4 em sRGB).
const _purple400 = Color(0xFFC27AFF);
const _teal400 = Color(0xFF00D5BE);
const _amber400 = Color(0xFFFFBA00);

/// Conteúdo da aba "Cadeia" do sheet de matéria — porte mobile do
/// `PrerequisiteChainDialog.svelte` atual do site: banner "pode cursar",
/// roadmap topológico horizontal, dependentes diretos e chips transitivos.
///
/// Sem co-requisitos (o CursoModel ainda não os expõe), a trilha nunca forma
/// cluster ↔ — cada camada do site vira um passo da sequência.
class CadeiaMateriaView extends StatelessWidget {
  final MateriaModel materia;
  final CursoModel curso;
  final ResultadoStatus resultado;

  const CadeiaMateriaView({
    super.key,
    required this.materia,
    required this.curso,
    required this.resultado,
  });

  StatusMateria _statusDe(String codigo) =>
      resultado.statusComHistorico(codigo);

  @override
  Widget build(BuildContext context) {
    final status = _statusDe(materia.codigoMateria);

    final roadmap = ordemTopologicaAte(curso, materia.codigoMateria);
    final dependentes = materiasDependentes(curso, materia.codigoMateria);
    final ancestrais = ancestraisTransitivos(curso, materia.codigoMateria);
    final desbloqueia = dependentesTransitivos(curso, materia.codigoMateria);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _BannerSituacao(
          status: status,
          temPreRequisitos: ancestrais.isNotEmpty,
        ),
        const SizedBox(height: 20),
        const _TituloSecao(
          icone: Icons.map_outlined,
          cor: _purple400,
          texto: 'ROADMAP ATÉ ESTA MATÉRIA (ORDEM TOPOLÓGICA)',
        ),
        const SizedBox(height: 6),
        Text(
          'Siga as setas da esquerda para a direita: o que vem antes deve '
          'ser cumprido (ou equivalência) antes do próximo passo.',
          style: TextStyle(
            fontSize: 10,
            height: 1.5,
            color: Colors.white.withValues(alpha: 0.40),
          ),
        ),
        const SizedBox(height: 12),
        _trilhaRoadmap(roadmap),
        if (dependentes.isNotEmpty) ...[
          const SizedBox(height: 24),
          const _TituloSecao(
            icone: Icons.account_tree_outlined,
            cor: _teal400,
            texto: 'DEPOIS DESTA MATÉRIA (DEPENDENTES DIRETOS)',
          ),
          const SizedBox(height: 6),
          Text(
            'Fluxo na grade: esta disciplina é pré-requisito das abaixo '
            '(cor teal, como no diagrama).',
            style: TextStyle(
              fontSize: 10,
              height: 1.5,
              color: Colors.white.withValues(alpha: 0.40),
            ),
          ),
          const SizedBox(height: 12),
          _trilhaDependentes(dependentes),
        ],
        if (ancestrais.isNotEmpty || desbloqueia.isNotEmpty) ...[
          const SizedBox(height: 24),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.only(top: 20),
            decoration: BoxDecoration(
              border: Border(
                top: BorderSide(color: Colors.white.withValues(alpha: 0.10)),
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (ancestrais.isNotEmpty)
                  _blocoTransitivo(
                    titulo: 'PRECISA CURSAR ANTES (TRANSITIVO NA GRADE)',
                    corTitulo: _purple400.withValues(alpha: 0.80),
                    materias: ancestrais,
                    corBorda: _purple400.withValues(alpha: 0.35),
                    corFundo: const Color(0xFFAD46FF).withValues(alpha: 0.10),
                    corTexto: const Color(0xFFF3E8FF).withValues(alpha: 0.95),
                    corCodigo: const Color(0xFFE9D4FF).withValues(alpha: 0.75),
                  ),
                if (ancestrais.isNotEmpty && desbloqueia.isNotEmpty)
                  const SizedBox(height: 16),
                if (desbloqueia.isNotEmpty)
                  _blocoTransitivo(
                    titulo: 'DESBLOQUEIA DEPOIS (TRANSITIVO NA GRADE)',
                    corTitulo: _teal400.withValues(alpha: 0.85),
                    materias: desbloqueia,
                    corBorda: _teal400.withValues(alpha: 0.35),
                    corFundo: const Color(0xFF00BBA7).withValues(alpha: 0.10),
                    corTexto: const Color(0xFFCBFBF1).withValues(alpha: 0.95),
                    corCodigo: const Color(0xFF96F7E4).withValues(alpha: 0.75),
                  ),
              ],
            ),
          ),
        ],
      ],
    );
  }

  /// Trilha horizontal do roadmap; null = ciclo, vazia = fora da grade,
  /// só o alvo = sem pré-requisitos (mesmos estados vazios do site).
  Widget _trilhaRoadmap(List<MateriaModel>? roadmap) {
    final vazio = switch (roadmap) {
      null => 'Não foi possível ordenar a cadeia (grafo condensado inválido).',
      [] => 'Matéria fora da grade carregada.',
      [_] => 'Nenhum pré-requisito na grade deste curso para montar o roadmap.',
      _ => null,
    };
    if (vazio != null) {
      return Text(
        vazio,
        style: TextStyle(
          fontSize: 14,
          color: Colors.white.withValues(alpha: 0.45),
        ),
      );
    }

    return Container(
      width: double.infinity,
      constraints: const BoxConstraints(minHeight: 72),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 16),
      decoration: BoxDecoration(
        color: Colors.black.withValues(alpha: 0.25),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: const Color(0xFFAD46FF).withValues(alpha: 0.20),
        ),
      ),
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Row(
          children: [
            for (var i = 0; i < roadmap!.length; i++) ...[
              if (i > 0)
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 4),
                  child: Icon(
                    Icons.arrow_forward,
                    size: 20,
                    color: _purple400.withValues(alpha: 0.90),
                  ),
                ),
              _PillRoadmap(
                materia: roadmap[i],
                status: _statusDe(roadmap[i].codigoMateria),
                objetivo: i == roadmap.length - 1,
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _trilhaDependentes(List<MateriaModel> dependentes) {
    return Container(
      width: double.infinity,
      constraints: const BoxConstraints(minHeight: 64),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 16),
      decoration: BoxDecoration(
        color: Colors.black.withValues(alpha: 0.20),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: const Color(0xFF00BBA7).withValues(alpha: 0.25),
        ),
      ),
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Row(
          children: [
            _CardVoceEstaAqui(materia: materia),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 4),
              child: Icon(
                Icons.arrow_forward,
                size: 20,
                color: _teal400.withValues(alpha: 0.90),
              ),
            ),
            for (var i = 0; i < dependentes.length; i++) ...[
              if (i > 0)
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 4),
                  child: Icon(
                    Icons.arrow_forward,
                    size: 16,
                    color: _teal400.withValues(alpha: 0.75),
                  ),
                ),
              _CardDependente(
                materia: dependentes[i],
                status: _statusDe(dependentes[i].codigoMateria),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _blocoTransitivo({
    required String titulo,
    required Color corTitulo,
    required List<MateriaModel> materias,
    required Color corBorda,
    required Color corFundo,
    required Color corTexto,
    required Color corCodigo,
  }) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          titulo,
          style: TextStyle(
            fontSize: 10,
            fontWeight: FontWeight.w600,
            letterSpacing: 1.1,
            color: corTitulo,
          ),
        ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 6,
          runSpacing: 6,
          children: [
            for (final transitiva in materias)
              _ChipTransitivo(
                materia: transitiva,
                corBorda: corBorda,
                corFundo: corFundo,
                corTexto: corTexto,
                corCodigo: corCodigo,
              ),
          ],
        ),
      ],
    );
  }
}

/// Ícone e cor por status nas pills/cards. Cores do site; o ícone acompanha
/// o status (antes era check para tudo, o que mostrava "✓ Bloqueada").
(IconData, Color) _iconeStatus(StatusMateria status) => switch (status) {
  StatusMateria.concluida => (Icons.check, const Color(0xFF05DF72)),
  StatusMateria.emCurso => (Icons.schedule, _purple400),
  StatusMateria.disponivel => (Icons.lock_open, _amber400),
  StatusMateria.reprovada => (
    Icons.warning_amber_rounded,
    const Color(0xFFFF6467),
  ),
  StatusMateria.bloqueada => (Icons.lock_outline, const Color(0xFF99A1AF)),
  StatusMateria.naoIniciada => (
    Icons.radio_button_unchecked,
    const Color(0xFF99A1AF),
  ),
};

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
        const SizedBox(width: 6),
        Expanded(
          child: Text(
            texto,
            style: TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w600,
              letterSpacing: 1.1,
              color: Colors.white.withValues(alpha: 0.70),
            ),
          ),
        ),
      ],
    );
  }
}

/// Situação da matéria no topo da aba "Cadeia".
///
/// Antes era um booleano "pode cursar" derivado só do status, o que gerava
/// duas contradições: matéria sem pré-requisito aparecia como "Pré-requisitos
/// pendentes" no fluxograma genérico (status [StatusMateria.naoIniciada]) e
/// matéria já em curso aparecia como "Pode cursar esta matéria".
class _BannerSituacao extends StatelessWidget {
  final StatusMateria status;
  final bool temPreRequisitos;

  const _BannerSituacao({required this.status, required this.temPreRequisitos});

  @override
  Widget build(BuildContext context) {
    const verde = (Color(0xFF00C951), Color(0xFF05DF72), Color(0xFF7BF1A8));
    const roxo = (Color(0xFFAD46FF), _purple400, Color(0xFFE9D4FF));
    const ambar = (Color(0xFFFE9A00), _amber400, Color(0xFFFFD230));
    const vermelho = (Color(0xFFFB2C36), Color(0xFFFF6467), Color(0xFFFFA2A2));
    const neutro = (Color(0xFFFFFFFF), Color(0xFFD1D5DC), Color(0xFFE5E7EB));

    final (
      IconData icone,
      String texto,
      (Color, Color, Color) cores,
    ) = switch (status) {
      StatusMateria.concluida => (
        Icons.check_circle_outline,
        'Você já concluiu esta matéria',
        verde,
      ),
      StatusMateria.emCurso => (
        Icons.schedule,
        'Você está cursando esta matéria',
        roxo,
      ),
      StatusMateria.reprovada => (
        Icons.replay,
        'Reprovada: precisa cursar de novo',
        vermelho,
      ),
      StatusMateria.disponivel => (
        Icons.check,
        'Pode cursar esta matéria',
        verde,
      ),
      StatusMateria.bloqueada => (
        Icons.lock_outline,
        'Pré-requisitos pendentes',
        ambar,
      ),
      StatusMateria.naoIniciada when !temPreRequisitos => (
        Icons.check,
        'Sem pré-requisitos',
        verde,
      ),
      StatusMateria.naoIniciada => (
        Icons.info_outline,
        'Tem pré-requisitos: veja o caminho abaixo',
        neutro,
      ),
    };
    final (fundo, corIcone, corTexto) = cores;

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: fundo.withValues(alpha: 0.10),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Row(
        children: [
          Icon(icone, size: 16, color: corIcone),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              texto,
              style: TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w500,
                color: corTexto,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Pill do roadmap: borda violeta para pré-requisito, dourada + badge
/// "OBJETIVO" para a matéria alvo.
class _PillRoadmap extends StatelessWidget {
  final MateriaModel materia;
  final StatusMateria status;
  final bool objetivo;

  const _PillRoadmap({
    required this.materia,
    required this.status,
    required this.objetivo,
  });

  @override
  Widget build(BuildContext context) {
    final (iconeStatus, corStatus) = _iconeStatus(status);
    final corCodigo = objetivo
        ? const Color(0xFFFEE685).withValues(alpha: 0.95)
        : const Color(0xFFE9D4FF).withValues(alpha: 0.90);
    final corNome = objetivo
        ? const Color(0xFFFFFBEB).withValues(alpha: 0.95)
        : Colors.white.withValues(alpha: 0.90);
    final corLinhaStatus = objetivo
        ? const Color(0xFFFEE685).withValues(alpha: 0.75)
        : const Color(0xFFE9D4FF).withValues(alpha: 0.65);

    return Container(
      constraints: const BoxConstraints(maxWidth: 176),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: objetivo
            ? const Color(0xFFFE9A00).withValues(alpha: 0.15)
            : const Color(0xFFAD46FF).withValues(alpha: 0.10),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: objetivo
              ? _amber400.withValues(alpha: 0.55)
              : _purple400.withValues(alpha: 0.45),
        ),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            materia.codigoMateria,
            style: AppTheme.codigoMateriaStyle(
              fontSize: 10,
              fontWeight: FontWeight.w600,
              color: corCodigo,
            ),
          ),
          const SizedBox(height: 2),
          Text(
            materia.nomeMateria,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w500,
              height: 1.3,
              color: corNome,
            ),
          ),
          const SizedBox(height: 2),
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(iconeStatus, size: 12, color: corStatus),
              const SizedBox(width: 4),
              Text(
                status.label,
                style: TextStyle(fontSize: 9, color: corLinhaStatus),
              ),
            ],
          ),
          if (objetivo)
            Container(
              margin: const EdgeInsets.only(top: 2),
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
              decoration: BoxDecoration(
                color: const Color(0xFFFE9A00).withValues(alpha: 0.25),
                borderRadius: BorderRadius.circular(4),
              ),
              child: Text(
                'OBJETIVO',
                style: TextStyle(
                  fontSize: 8,
                  fontWeight: FontWeight.w700,
                  letterSpacing: 0.8,
                  color: const Color(0xFFFEE685).withValues(alpha: 0.90),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Primeiro card da trilha de dependentes: a própria matéria, em dourado.
class _CardVoceEstaAqui extends StatelessWidget {
  final MateriaModel materia;

  const _CardVoceEstaAqui({required this.materia});

  @override
  Widget build(BuildContext context) {
    return Container(
      constraints: const BoxConstraints(maxWidth: 160),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: const Color(0xFFFE9A00).withValues(alpha: 0.10),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: _amber400.withValues(alpha: 0.40)),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            materia.codigoMateria,
            style: AppTheme.codigoMateriaStyle(
              fontSize: 10,
              fontWeight: FontWeight.w600,
              color: const Color(0xFFFEE685).withValues(alpha: 0.90),
            ),
          ),
          const SizedBox(height: 2),
          Text(
            materia.nomeMateria,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w500,
              height: 1.3,
              color: const Color(0xFFFFFBEB).withValues(alpha: 0.90),
            ),
          ),
          const SizedBox(height: 2),
          Text(
            'VOCÊ ESTÁ AQUI',
            style: TextStyle(
              fontSize: 8,
              fontWeight: FontWeight.w600,
              letterSpacing: 0.8,
              color: const Color(0xFFFFD230).withValues(alpha: 0.70),
            ),
          ),
        ],
      ),
    );
  }
}

class _CardDependente extends StatelessWidget {
  final MateriaModel materia;
  final StatusMateria status;

  const _CardDependente({required this.materia, required this.status});

  @override
  Widget build(BuildContext context) {
    final (iconeStatus, corStatus) = _iconeStatus(status);
    final subtexto = materia.nivel > 0
        ? '${status.label} · nív. ${materia.nivel}'
        : '${status.label} · Optativa';

    return Container(
      constraints: const BoxConstraints(maxWidth: 176),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: const Color(0xFF00BBA7).withValues(alpha: 0.10),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: _teal400.withValues(alpha: 0.45)),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            materia.codigoMateria,
            style: AppTheme.codigoMateriaStyle(
              fontSize: 10,
              fontWeight: FontWeight.w600,
              color: const Color(0xFF96F7E4).withValues(alpha: 0.90),
            ),
          ),
          const SizedBox(height: 2),
          Text(
            materia.nomeMateria,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w500,
              height: 1.3,
              color: Colors.white.withValues(alpha: 0.90),
            ),
          ),
          const SizedBox(height: 2),
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(iconeStatus, size: 12, color: corStatus),
              const SizedBox(width: 4),
              // Flexible: "Não iniciada · Optativa · nív. 2" não cabe nos
              // 150px do card e estourava a linha.
              Flexible(
                child: Text(
                  subtexto,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 9,
                    color: const Color(0xFF96F7E4).withValues(alpha: 0.70),
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

/// Chip transitivo com nome + código sempre visíveis, usando a largura
/// disponível da linha; quando nem assim cabe, o texto anda em marquee
/// (vai-e-vem) — pedido de UX do app, o site trunca com toggle no toque.
class _ChipTransitivo extends StatelessWidget {
  final MateriaModel materia;
  final Color corBorda;
  final Color corFundo;
  final Color corTexto;
  final Color corCodigo;

  const _ChipTransitivo({
    required this.materia,
    required this.corBorda,
    required this.corFundo,
    required this.corTexto,
    required this.corCodigo,
  });

  @override
  Widget build(BuildContext context) {
    final conteudo = TextSpan(
      children: [
        TextSpan(
          text: materia.nomeMateria,
          style: TextStyle(fontSize: 10, height: 1.2, color: corTexto),
        ),
        const TextSpan(text: '  '),
        TextSpan(
          text: materia.codigoMateria,
          style: AppTheme.codigoMateriaStyle(fontSize: 10, color: corCodigo),
        ),
      ],
    );

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: corFundo,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: corBorda),
      ),
      child: _TextoMarquee(conteudo: conteudo),
    );
  }
}

/// Texto de uma linha que, quando maior que a largura disponível, desliza em
/// vai-e-vem (com pausa nas pontas) para revelar o resto — senão, rende como
/// texto comum e o pai abraça o conteúdo.
class _TextoMarquee extends StatefulWidget {
  final TextSpan conteudo;

  const _TextoMarquee({required this.conteudo});

  @override
  State<_TextoMarquee> createState() => _TextoMarqueeState();
}

class _TextoMarqueeState extends State<_TextoMarquee>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controlador = AnimationController(
    vsync: this,
    duration: const Duration(seconds: 4),
  );

  @override
  void dispose() {
    _controlador.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        final medidor = TextPainter(
          text: widget.conteudo,
          maxLines: 1,
          textDirection: TextDirection.ltr,
        )..layout();
        final excedente = medidor.width - constraints.maxWidth;

        if (excedente <= 0) {
          if (_controlador.isAnimating) _controlador.stop();
          return Text.rich(widget.conteudo, maxLines: 1, softWrap: false);
        }

        // ~30 px/s, limitado para nomes muito longos não ficarem eternos.
        final duracao = Duration(
          milliseconds: (excedente / 30 * 1000).clamp(1500, 8000).round(),
        );
        if (_controlador.duration != duracao) {
          _controlador.duration = duracao;
        }
        if (!_controlador.isAnimating) {
          _controlador.repeat(reverse: true);
        }

        final curva = CurvedAnimation(
          parent: _controlador,
          // Pausa nas pontas para dar tempo de ler início e fim.
          curve: const Interval(0.15, 0.85, curve: Curves.easeInOut),
        );
        return ClipRect(
          child: SizedBox(
            width: constraints.maxWidth,
            height: medidor.height,
            child: AnimatedBuilder(
              animation: curva,
              builder: (context, child) => Transform.translate(
                offset: Offset(-excedente * curva.value, 0),
                child: child,
              ),
              child: OverflowBox(
                maxWidth: double.infinity,
                alignment: Alignment.centerLeft,
                child: Text.rich(widget.conteudo, maxLines: 1, softWrap: false),
              ),
            ),
          ),
        );
      },
    );
  }
}
