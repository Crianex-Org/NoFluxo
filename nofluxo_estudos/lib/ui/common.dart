import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import '../data/api.dart';
import 'reader.dart';
import 'theme.dart';

bool ios(BuildContext context) =>
    Theme.of(context).platform == TargetPlatform.iOS;
IconData symbol(BuildContext c, IconData apple, IconData material) =>
    ios(c) ? apple : material;

Widget? _modalClose(BuildContext context) {
  final route = ModalRoute.of(context);
  if (route is! PageRoute ||
      !route.fullscreenDialog ||
      !Navigator.canPop(context)) {
    return null;
  }
  return CupertinoButton(
    padding: EdgeInsets.zero,
    onPressed: () => Navigator.maybePop(context),
    child: const Text('Fechar'),
  );
}

class StudyPage extends StatelessWidget {
  const StudyPage({
    super.key,
    required this.title,
    required this.children,
    this.actions = const [],
    this.compact = false,
  });
  final String title;
  final bool compact;
  final List<Widget> children;
  final List<Widget> actions;
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: compact
        ? ios(context)
              ? CupertinoNavigationBar(
                  leading: _modalClose(context),
                  backgroundColor: Theme.of(context).scaffoldBackgroundColor,
                  middle: Text(title),
                  trailing: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: actions,
                  ),
                )
              : AppBar(title: Text(title), actions: actions)
        : null,
    body: CustomScrollView(
      slivers: [
        if (!compact && ios(context))
          CupertinoSliverNavigationBar(
            leading: _modalClose(context),
            alwaysShowMiddle: false,
            backgroundColor: Theme.of(context).scaffoldBackgroundColor,
            brightness: Theme.of(context).brightness,
            largeTitle: Text(title),
            trailing: Row(mainAxisSize: MainAxisSize.min, children: actions),
          )
        else if (!compact)
          SliverAppBar.large(title: Text(title), actions: actions),
        SliverPadding(
          padding: EdgeInsets.fromLTRB(
            MediaQuery.sizeOf(context).width < 360 ? 16 : 24,
            16,
            MediaQuery.sizeOf(context).width < 360 ? 16 : 24,
            32 + MediaQuery.paddingOf(context).bottom,
          ),
          sliver: SliverList.list(children: children),
        ),
      ],
    ),
  );
}

class SectionLabel extends StatelessWidget {
  const SectionLabel(this.text, {super.key});
  final String text;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 28, bottom: 14),
    child: Text(text, style: Theme.of(context).textTheme.titleMedium),
  );
}

class StudyTile extends StatelessWidget {
  const StudyTile({
    super.key,
    required this.title,
    this.subtitle,
    this.onTap,
    this.icon,
    this.trailing,
    this.subtitleMaxLines,
    this.number,
    this.footer,
  });
  final String title;
  final String? subtitle;
  final String? number;
  final VoidCallback? onTap;
  final IconData? icon;
  final Widget? trailing;
  final int? subtitleMaxLines;
  final Widget? footer;
  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final largeText = MediaQuery.textScalerOf(context).scale(1) > 1.3;
    final stackTrailing = trailing != null && largeText;
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Material(
        color: theme.colorScheme.surface,
        shape: RoundedSuperellipseBorder(
          borderRadius: BorderRadius.circular(16),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 76),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  if (number != null) ...[
                    SizedBox(
                      width: 36,
                      child: Text(
                        number!,
                        style: theme.textTheme.titleMedium?.copyWith(
                          color: theme.colorScheme.primary,
                        ),
                      ),
                    ),
                    const SizedBox(width: 12),
                  ] else if (icon != null && !largeText) ...[
                    Container(
                      width: 40,
                      height: 40,
                      decoration: BoxDecoration(
                        color: theme.colorScheme.surfaceContainerLow,
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Icon(
                        icon,
                        size: 21,
                        color: theme.colorScheme.onSurfaceVariant,
                      ),
                    ),
                    const SizedBox(width: 14),
                  ],
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(title, style: theme.textTheme.titleMedium),
                        if (subtitle != null) ...[
                          const SizedBox(height: 5),
                          Text(
                            subtitle!,
                            style: theme.textTheme.bodyMedium?.copyWith(
                              color: theme.colorScheme.onSurfaceVariant,
                            ),
                            maxLines: subtitleMaxLines,
                            overflow: subtitleMaxLines == null
                                ? TextOverflow.visible
                                : TextOverflow.ellipsis,
                          ),
                        ],
                        if (footer != null) ...[
                          const SizedBox(height: 12),
                          footer!,
                        ],
                        if (stackTrailing) ...[
                          const SizedBox(height: 8),
                          Align(
                            alignment: Alignment.centerLeft,
                            child: trailing!,
                          ),
                        ],
                      ],
                    ),
                  ),
                  if ((trailing != null && !stackTrailing) ||
                      onTap != null) ...[
                    const SizedBox(width: 12),
                    (stackTrailing ? null : trailing) ??
                        Icon(
                          symbol(
                            context,
                            CupertinoIcons.chevron_forward,
                            Icons.chevron_right,
                          ),
                          size: 18,
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// A reading surface, with the same radius and semantic tokens as navigation.
class StudyPanel extends StatelessWidget {
  const StudyPanel({super.key, required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 16),
    child: DecoratedBox(
      decoration: ShapeDecoration(
        color: Theme.of(context).colorScheme.surface,
        shape: RoundedSuperellipseBorder(
          borderRadius: BorderRadius.circular(16),
          side: BorderSide(color: Theme.of(context).colorScheme.outlineVariant),
        ),
      ),
      child: Padding(padding: const EdgeInsets.all(20), child: child),
    ),
  );
}

class StudyIntro extends StatelessWidget {
  const StudyIntro({
    super.key,
    required this.title,
    this.eyebrow,
    this.description,
  });
  final String title;
  final String? eyebrow, description;
  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (eyebrow != null) ...[
            Text(
              eyebrow!,
              style: theme.textTheme.labelMedium?.copyWith(
                letterSpacing: 1.2,
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
            const SizedBox(height: 10),
          ],
          Text(title, style: theme.textTheme.headlineSmall),
          if (description != null) ...[
            const SizedBox(height: 12),
            Text(
              description!,
              style: theme.textTheme.bodyLarge?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class Notice extends StatelessWidget {
  const Notice(this.text, {super.key, this.error = false});
  final String text;
  final bool error;
  @override
  Widget build(BuildContext context) {
    final label = Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Text(
        text,
        style: Theme.of(context).textTheme.bodyMedium?.copyWith(
          color: error
              ? Theme.of(context).colorScheme.error
              : Theme.of(context).colorScheme.onSurfaceVariant,
        ),
      ),
    );
    // An error can appear far from the focused control (the field sits at the
    // bottom of the list): a live region makes the screen reader say it.
    return error ? Semantics(liveRegion: true, child: label) : label;
  }
}

String friendlyError(Object? error) {
  if (error is ApiFailure) {
    if (error.status == 401) return 'Sua sessão expirou. Entre novamente.';
    if (error.code.contains('INSUFFICIENT_FULL_EXAM')) {
      return 'O simulado completo está em preparação. Os conteúdos básicos e complementares ainda precisam ser revisados e liberados.';
    }
    if (error.code == 'EXAM_ANSWER_CONFLICT') {
      return 'Esta resposta mudou em outro dispositivo. Atualize o simulado antes de alterá-la.';
    }
    if (error.code == 'EXAM_DEADLINE') {
      return 'O prazo do simulado terminou. Atualize para ver seu resultado.';
    }
    if (error.code.contains('INSUFFICIENT_DIAGNOSTIC')) {
      return 'Este tópico ainda não tem 10 questões diferentes para um diagnóstico.';
    }
    if (error.status == 409) {
      return 'Não há questões disponíveis para esta atividade agora.';
    }
    if (error.transient) {
      return 'Sem conexão. Tente novamente quando estiver online.';
    }
  }
  return 'Não foi possível carregar. Tente novamente.';
}

/// A resume signal retries failed loaders without replacing the current route
/// or hiding already loaded content while the app reconnects.
class StudyRecovery extends InheritedNotifier<ValueNotifier<int>> {
  const StudyRecovery({
    super.key,
    required super.notifier,
    required super.child,
  });
}

class LoadView extends StatefulWidget {
  const LoadView({
    super.key,
    required this.future,
    required this.builder,
    required this.retry,
    this.cached,
    this.revalidate,
    this.title = 'Estudar',
    this.compact = false,
  });
  final String title;
  final bool compact;
  final Future<Json> future;
  final Future<Json?> Function()? cached;
  final Widget Function(Json) builder;
  final VoidCallback retry;
  final VoidCallback? revalidate;
  @override
  State<LoadView> createState() => _LoadViewState();
}

class _LoadViewState extends State<LoadView> {
  int? seenResume;
  bool failed = false;
  bool waiting = true;
  Future<Json?>? cached;

  @override
  void didUpdateWidget(LoadView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.future != oldWidget.future) cached = null;
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final signal = context
        .dependOnInheritedWidgetOfExactType<StudyRecovery>()
        ?.notifier
        ?.value;
    final visible = TickerMode.valuesOf(context).enabled;
    if (seenResume != null && signal != seenResume && visible) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        if (failed || waiting) {
          widget.retry();
        } else {
          widget.revalidate?.call();
        }
      });
    }
    seenResume = signal;
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<Json>(
    future: widget.future,
    builder: (context, snapshot) {
      failed = snapshot.hasError;
      waiting = snapshot.connectionState != ConnectionState.done;
      if (waiting && !snapshot.hasData) cached ??= widget.cached?.call();
      return FutureBuilder<Json?>(
        future: cached,
        builder: (context, saved) {
          final data = snapshot.data ?? (waiting ? saved.data : null);
          if (data != null) return widget.builder(data);
          if (snapshot.hasError) {
            return StudyPage(
              title: widget.title,
              compact: widget.compact,
              children: [
                Text(
                  'Vamos tentar de novo',
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                Notice(friendlyError(snapshot.error), error: true),
                OutlinedButton(
                  onPressed: widget.retry,
                  child: const Text('Tentar novamente'),
                ),
              ],
            );
          }
          return loadingPage();
        },
      );
    },
  );

  Widget loadingPage() => StudyPage(
    title: widget.title,
    compact: widget.compact,
    children: [
      Semantics(liveRegion: true, child: const Notice('Carregando…')),
      const StudyLoadingShape(),
    ],
  );
}

/// Press feedback: a short scale on press-down (1.0 under Reduce Motion).
class PressScale extends StatelessWidget {
  const PressScale({super.key, required this.pressed, required this.child});
  final bool pressed;
  final Widget child;
  @override
  Widget build(BuildContext context) => AnimatedScale(
    scale: pressed && !MediaQuery.disableAnimationsOf(context) ? .97 : 1,
    duration: StudyMotion.press(context),
    curve: Curves.easeOutQuint,
    child: child,
  );
}

enum ChunkyTone { brand, onBrand, outline }

/// The learning CTA in the NoFluxo site's style: a pill with a soft purple
/// glow (`.nf-cta-glow`, light theme only). It is a real [FilledButton]
/// (focus, semantics, disabled state, test finders); [buttonKey] goes to it.
class ChunkyButton extends StatefulWidget {
  const ChunkyButton({
    super.key,
    this.buttonKey,
    required this.onPressed,
    required this.child,
    this.tone = ChunkyTone.brand,
  });
  final Key? buttonKey;
  final VoidCallback? onPressed;
  final Widget child;
  final ChunkyTone tone;
  @override
  State<ChunkyButton> createState() => _ChunkyButtonState();
}

class _ChunkyButtonState extends State<ChunkyButton> {
  final states = WidgetStatesController();
  bool pressed = false;
  @override
  void initState() {
    super.initState();
    states.addListener(() {
      final now = states.value.contains(WidgetState.pressed);
      if (now != pressed && mounted) setState(() => pressed = now);
    });
  }

  @override
  void dispose() {
    states.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final s = theme.colorScheme;
    final p = StudyPalette.of(context);
    final enabled = widget.onPressed != null;
    final (face, ink) = switch (widget.tone) {
      ChunkyTone.brand => (p.brand, p.onBrand),
      ChunkyTone.onBrand => (p.onBrand, p.brandDeep),
      ChunkyTone.outline => (s.surface, s.onSurface),
    };
    final glow =
        enabled &&
        widget.tone == ChunkyTone.brand &&
        theme.brightness == Brightness.light;
    return PressScale(
      pressed: pressed && enabled,
      child: DecoratedBox(
        decoration: ShapeDecoration(
          shape: const StadiumBorder(),
          shadows: glow
              ? [
                  BoxShadow(
                    color: p.brand.withValues(alpha: .32),
                    blurRadius: 18,
                    offset: const Offset(0, 6),
                  ),
                ]
              : null,
        ),
        child: FilledButton(
          key: widget.buttonKey,
          onPressed: widget.onPressed,
          statesController: states,
          style: FilledButton.styleFrom(
            backgroundColor: face,
            foregroundColor: ink,
            disabledBackgroundColor: s.surfaceContainerHighest,
            disabledForegroundColor: s.onSurfaceVariant,
            elevation: 0,
            textStyle: theme.textTheme.labelLarge?.copyWith(
              fontWeight: FontWeight.w800,
              letterSpacing: .3,
            ),
            side: widget.tone == ChunkyTone.outline
                ? BorderSide(color: p.brand.withValues(alpha: .4), width: 1.5)
                : null,
            shape: const StadiumBorder(),
          ),
          child: widget.child,
        ),
      ),
    );
  }
}

/// An answer option as a NoFluxo matéria card: neutral border, then a 4px
/// status stripe and tint (purple selected; green/red only after the ACK).
class AnswerChoice extends StatefulWidget {
  const AnswerChoice({
    super.key,
    required this.text,
    required this.selected,
    required this.onTap,
    this.section = 'practice',
    this.verdict,
    this.revealsVerdict = true,
    this.isCorrectAnswer = false,
  });
  final String text;
  final String section;
  final bool selected;

  /// Server-graded result of the answered slot; null before the ACK.
  final bool? verdict;

  /// The simulado never reveals results before it is finished.
  final bool revealsVerdict;

  /// After an ACK, marks the right option even when it was not chosen.
  final bool isCorrectAnswer;
  final VoidCallback? onTap;
  @override
  State<AnswerChoice> createState() => _AnswerChoiceState();
}

class _AnswerChoiceState extends State<AnswerChoice> {
  final states = WidgetStatesController();
  bool pressed = false;
  @override
  void initState() {
    super.initState();
    states.addListener(() {
      final now = states.value.contains(WidgetState.pressed);
      if (now != pressed && mounted) setState(() => pressed = now);
    });
  }

  @override
  void dispose() {
    states.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final p = StudyPalette.of(context);
    final graded = widget.revealsVerdict && widget.verdict != null;
    final wrong = graded && widget.selected && widget.verdict == false;
    final right =
        graded &&
        ((widget.selected && widget.verdict == true) || widget.isCorrectAnswer);
    final accent = wrong
        ? p.danger
        : right
        ? p.success
        : widget.selected
        ? p.brand
        : null;
    final IconData icon = wrong
        ? symbol(
            context,
            CupertinoIcons.xmark_circle_fill,
            Icons.cancel_rounded,
          )
        : right
        ? symbol(
            context,
            CupertinoIcons.checkmark_circle_fill,
            Icons.check_circle_rounded,
          )
        : widget.selected
        ? symbol(
            context,
            CupertinoIcons.largecircle_fill_circle,
            Icons.radio_button_checked_rounded,
          )
        : symbol(
            context,
            CupertinoIcons.circle,
            Icons.radio_button_unchecked_rounded,
          );
    const radius = 14.0;
    return Semantics(
      selected: widget.selected,
      value: widget.selected && graded
          ? (widget.verdict! ? 'Resposta correta' : 'Resposta incorreta')
          : null,
      child: Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: PressScale(
          pressed: pressed && widget.onTap != null,
          child: OutlinedButton(
            onPressed: widget.onTap,
            statesController: states,
            clipBehavior: Clip.antiAlias,
            style: OutlinedButton.styleFrom(
              alignment: Alignment.centerLeft,
              foregroundColor: scheme.onSurface,
              disabledForegroundColor: scheme.onSurface,
              backgroundColor: wrong
                  ? p.dangerSoft
                  : right
                  ? p.successSoft
                  : widget.selected
                  ? p.brandSoft
                  : scheme.surface,
              side: BorderSide(
                color: accent ?? scheme.outlineVariant,
                width: accent == null ? 1 : 1.5,
              ),
              shape: RoundedSuperellipseBorder(
                borderRadius: BorderRadius.circular(radius),
              ),
              padding: EdgeInsets.zero,
            ),
            child: IntrinsicHeight(
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // The matéria card's status stripe.
                  AnimatedContainer(
                    duration: StudyMotion.press(context),
                    width: 4,
                    color: accent ?? scheme.outlineVariant,
                  ),
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(12, 16, 16, 16),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.center,
                        children: [
                          AnimatedSwitcher(
                            duration: StudyMotion.press(context),
                            transitionBuilder: (child, animation) =>
                                ScaleTransition(
                                  scale: Tween(
                                    begin: .9,
                                    end: 1.0,
                                  ).animate(animation),
                                  child: FadeTransition(
                                    opacity: animation,
                                    child: child,
                                  ),
                                ),
                            child: Icon(
                              icon,
                              key: ValueKey(icon),
                              size: 22,
                              color: accent ?? scheme.onSurfaceVariant,
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: IgnorePointer(
                              child: RichStudyText(
                                widget.text,
                                section: widget.section,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Small state transitions; platform navigation keeps its own gesture grammar.
abstract final class StudyMotion {
  static Duration state(BuildContext context) =>
      MediaQuery.disableAnimationsOf(context)
      ? Duration.zero
      : const Duration(milliseconds: 220);
  static Duration press(BuildContext context) =>
      MediaQuery.disableAnimationsOf(context)
      ? Duration.zero
      : const Duration(milliseconds: 120);
}

class StudyFadeSwitch extends StatelessWidget {
  const StudyFadeSwitch({super.key, required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) => AnimatedSwitcher(
    duration: StudyMotion.state(context),
    reverseDuration: MediaQuery.disableAnimationsOf(context)
        ? Duration.zero
        : const Duration(milliseconds: 150),
    switchInCurve: Curves.easeOutQuint,
    switchOutCurve: Curves.easeInCubic,
    transitionBuilder: (child, animation) =>
        FadeTransition(opacity: animation, child: child),
    layoutBuilder: (current, previous) => Stack(
      alignment: Alignment.topCenter,
      children: [
        for (final child in previous)
          ExcludeSemantics(child: IgnorePointer(child: child)),
        ?current,
      ],
    ),
    child: child,
  );
}

/// Project Agave wordmark using the existing Permanent Marker brand style.
/// It is a brand graphic; body text still follows the user's text scale.
class ProjectAgaveWordmark extends StatelessWidget {
  const ProjectAgaveWordmark({super.key, this.size = 36, this.color});
  final double size;

  /// Defaults to onSurface; heroes pass the on-brand color.
  final Color? color;

  @override
  Widget build(BuildContext context) => Semantics(
    label: 'Project Agave',
    image: true,
    child: ExcludeSemantics(
      child: FittedBox(
        fit: BoxFit.scaleDown,
        alignment: Alignment.centerLeft,
        child: Text(
          'PROJECT AGAVE',
          textScaler: TextScaler.noScaling,
          style: TextStyle(
            fontFamily: 'PermanentMarker',
            fontWeight: FontWeight.w400,
            fontSize: size,
            letterSpacing: size * .015,
            height: 1.1,
            color: color ?? Theme.of(context).colorScheme.onSurface,
          ),
        ),
      ),
    ),
  );
}

/// Content path motif, decorative rather than a progress metric.
class CourseMark extends StatelessWidget {
  const CourseMark({super.key, this.size = 72});
  final double size;
  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: SizedBox.square(
      dimension: size,
      child: CustomPaint(
        painter: _CourseMarkPainter(Theme.of(context).colorScheme.primary),
      ),
    ),
  );
}

class _CourseMarkPainter extends CustomPainter {
  const _CourseMarkPainter(this.color);
  final Color color;
  @override
  void paint(Canvas canvas, Size size) {
    final points = [
      Offset(.2, .18),
      Offset(.7, .18),
      Offset(.7, .5),
      Offset(.3, .5),
      Offset(.3, .82),
      Offset(.82, .82),
    ].map((p) => Offset(p.dx * size.width, p.dy * size.height)).toList();
    final path = Path()..moveTo(points.first.dx, points.first.dy);
    for (final point in points.skip(1)) {
      path.lineTo(point.dx, point.dy);
    }
    canvas.drawPath(
      path,
      Paint()
        ..color = color.withValues(alpha: .28)
        ..style = PaintingStyle.stroke
        ..strokeWidth = 3
        ..strokeJoin = StrokeJoin.round,
    );
    for (var i = 0; i < points.length; i++) {
      canvas.drawCircle(
        points[i],
        i == 0 || i == points.length - 1 ? 6 : 4,
        Paint()
          ..color = color.withValues(
            alpha: i == 0 || i == points.length - 1 ? 1 : .5,
          ),
      );
    }
  }

  @override
  bool shouldRepaint(_CourseMarkPainter old) => old.color != color;
}

class CourseCard extends StatefulWidget {
  const CourseCard({
    super.key,
    required this.title,
    required this.onTap,
    this.kind,
    this.compact = false,
    this.studyTitle,
    this.onStudy,
    this.loading = false,
  });
  final String title;
  final String? kind;
  final bool compact;
  final String? studyTitle;
  final Future<void> Function()? onStudy;
  final bool loading;
  final Future<void> Function() onTap;
  @override
  State<CourseCard> createState() => _CourseCardState();
}

class _CourseCardState extends State<CourseCard> {
  bool pressed = false;
  bool opening = false;
  Future<void> open() async {
    if (opening) return;
    setState(() => opening = true);
    try {
      await widget.onTap();
    } finally {
      if (mounted) setState(() => opening = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final s = t.colorScheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: AnimatedScale(
        scale: !MediaQuery.disableAnimationsOf(context) && pressed ? 0.98 : 1,
        duration: StudyMotion.press(context),
        curve: Curves.easeOutQuint,
        child: Material(
          color: widget.compact ? s.surface : s.primaryContainer,
          shape: RoundedSuperellipseBorder(
            borderRadius: BorderRadius.circular(widget.compact ? 16 : 24),
            side: widget.compact
                ? BorderSide(color: s.outlineVariant)
                : BorderSide.none,
          ),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: opening ? null : open,
            onTapDown: (_) => setState(() => pressed = true),
            onTapCancel: () => setState(() => pressed = false),
            onTapUp: (_) => setState(() => pressed = false),
            child: Padding(
              padding: EdgeInsets.all(widget.compact ? 20 : 24),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  widget.compact
                      ? _CompactCourseContent(title: widget.title)
                      : Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    (widget.kind == 'university' ||
                                            widget.kind == 'university_course')
                                        ? 'UNIVERSIDADE'
                                        : (widget.kind == 'exam' ||
                                              widget.kind == 'concurso')
                                        ? 'CONCURSO'
                                        : 'SEU PERCURSO',
                                    style: t.textTheme.labelMedium?.copyWith(
                                      color: s.primary,
                                      letterSpacing: 1.2,
                                    ),
                                  ),
                                ),
                                const CourseMark(size: 56),
                              ],
                            ),
                            const SizedBox(height: 12),
                            Text(
                              widget.title,
                              style: t.textTheme.headlineSmall?.copyWith(
                                color: s.onPrimaryContainer,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            const SizedBox(height: 28),
                            Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    'Abrir percurso',
                                    style: t.textTheme.labelLarge?.copyWith(
                                      color: s.primary,
                                    ),
                                  ),
                                ),
                                Icon(
                                  symbol(
                                    context,
                                    CupertinoIcons.arrow_right,
                                    Icons.arrow_forward_rounded,
                                  ),
                                  color: s.primary,
                                ),
                              ],
                            ),
                          ],
                        ),
                  if (widget.studyTitle != null || widget.loading) ...[
                    const SizedBox(height: 16),
                    Text(
                      widget.loading
                          ? 'Carregando o primeiro conteúdo…'
                          : widget.studyTitle!,
                      style: t.textTheme.bodyMedium,
                    ),
                    const SizedBox(height: 12),
                    FilledButton(
                      key: const Key('home-study-next'),
                      onPressed:
                          opening || widget.loading || widget.onStudy == null
                          ? null
                          : () async {
                              setState(() => opening = true);
                              try {
                                await widget.onStudy!();
                              } finally {
                                if (mounted) setState(() => opening = false);
                              }
                            },
                      child: const Text('Estudar conteúdo'),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Give large accessibility type the full card width instead of squeezing a
/// course title between two fixed icons.
class _CompactCourseContent extends StatelessWidget {
  const _CompactCourseContent({required this.title});
  final String title;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final s = t.colorScheme;
    final heading = Text(
      title,
      style: t.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
    );
    final action = Text(
      'Abrir percurso',
      style: t.textTheme.labelLarge?.copyWith(
        color: StudyPalette.of(context).brandInk,
      ),
    );
    final chevron = Icon(
      symbol(
        context,
        CupertinoIcons.chevron_forward,
        Icons.chevron_right_rounded,
      ),
      size: 20,
      color: s.onSurfaceVariant,
    );
    const mark = ExcludeSemantics(child: CourseMark(size: 40));
    if (MediaQuery.textScalerOf(context).scale(16) >= 24) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 16,
        children: [
          Row(children: [mark, const Spacer(), chevron]),
          heading,
          action,
        ],
      );
    }
    return Row(
      children: [
        mark,
        const SizedBox(width: 16),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: 8,
            children: [heading, action],
          ),
        ),
        const SizedBox(width: 12),
        chevron,
      ],
    );
  }
}

class StudyLoadingShape extends StatelessWidget {
  const StudyLoadingShape({super.key});
  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 16,
      children: [
        for (final height in [112.0, 64.0, 64.0])
          DecoratedBox(
            decoration: ShapeDecoration(
              color: Theme.of(context).colorScheme.surfaceContainerLow,
              shape: RoundedSuperellipseBorder(
                borderRadius: BorderRadius.circular(16),
              ),
            ),
            child: SizedBox(height: height),
          ),
      ],
    ),
  );
}

class StatusPill extends StatelessWidget {
  const StatusPill(this.text, {super.key, this.active = false});
  final String text;
  final bool active;
  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    return DecoratedBox(
      decoration: ShapeDecoration(
        color: active ? s.primaryContainer : s.surfaceContainerLow,
        shape: RoundedSuperellipseBorder(
          borderRadius: BorderRadius.circular(8),
        ),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
        child: Text(
          text,
          style: Theme.of(context).textTheme.labelSmall?.copyWith(
            color: active ? s.onPrimaryContainer : s.onSurfaceVariant,
          ),
        ),
      ),
    );
  }
}

class MasteryOverview extends StatelessWidget {
  const MasteryOverview({super.key, required this.topics});
  final List<Json> topics;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final p = StudyPalette.of(context);
    final mastered = topics.where((x) => x['mastered'] == true).length;
    final learned = topics.where((x) => x['learned'] == true).length;
    final read = topics.where((x) => x['theory_read'] == true).length;
    Widget chip(String text) => DecoratedBox(
      decoration: ShapeDecoration(
        color: p.brandDeep.withValues(alpha: .55),
        shape: const StadiumBorder(),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        child: Text(
          text,
          style: t.textTheme.labelLarge?.copyWith(color: p.onBrand),
        ),
      ),
    );
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: DecoratedBox(
        decoration: ShapeDecoration(
          gradient: p.hero,
          shape: RoundedSuperellipseBorder(
            borderRadius: BorderRadius.circular(24),
          ),
        ),
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      'Seu percurso',
                      style: t.textTheme.titleMedium?.copyWith(
                        color: p.onBrand,
                      ),
                    ),
                  ),
                  IconButton(
                    tooltip: 'Como é calculado o domínio?',
                    color: p.onBrand,
                    icon: Icon(
                      symbol(
                        context,
                        CupertinoIcons.info_circle,
                        Icons.info_outline,
                      ),
                    ),
                    onPressed: () => showDialog<void>(
                      context: context,
                      builder: (context) => AlertDialog.adaptive(
                        title: const Text('Quando um conteúdo é dominado?'),
                        content: const Text(
                          'Pelo menos 8 acertos nas últimas 10 tentativas válidas. Questões repetidas contam; reenvios não. O domínio pode mudar com novas respostas. Leitura, conclusão de prática e revisão são acompanhadas separadamente.',
                        ),
                        actions: [
                          TextButton(
                            onPressed: () => Navigator.pop(context),
                            child: const Text('Entendi'),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
              Text(
                '$learned',
                style: t.textTheme.displaySmall?.copyWith(
                  color: p.onBrand,
                  fontWeight: FontWeight.w800,
                  fontFeatures: const [FontFeature.tabularFigures()],
                ),
              ),
              Text(
                'de ${topics.length} conteúdos aprendidos',
                style: t.textTheme.bodyMedium?.copyWith(color: p.onBrandMuted),
              ),
              const SizedBox(height: 16),
              ClipRRect(
                borderRadius: BorderRadius.circular(6),
                child: TweenAnimationBuilder<double>(
                  tween: Tween(
                    begin: 0,
                    end: topics.isEmpty ? 0 : learned / topics.length,
                  ),
                  duration: StudyMotion.state(context),
                  curve: Curves.easeOutQuint,
                  builder: (context, value, _) => LinearProgressIndicator(
                    value: value,
                    minHeight: 10,
                    color: p.onBrand,
                    backgroundColor: p.onBrand.withValues(alpha: .2),
                  ),
                ),
              ),
              const SizedBox(height: 16),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  chip('$mastered ${mastered == 1 ? 'dominado' : 'dominados'}'),
                  chip('$read ${read == 1 ? 'teoria lida' : 'teorias lidas'}'),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Recent accuracy as one continuous meter (no implied answer order):
/// correct share, then wrong share, then the unfilled window, with the 80%
/// mastery mark.
class RecentMeter extends StatelessWidget {
  const RecentMeter({super.key, required this.correct, required this.window});
  final int correct, window;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final s = Theme.of(context).colorScheme;
    return Semantics(
      label:
          '$correct acertos em $window tentativas recentes; domínio a partir de 8 em 10',
      child: ExcludeSemantics(
        child: SizedBox(
          height: 14,
          child: LayoutBuilder(
            builder: (context, box) => Stack(
              clipBehavior: Clip.none,
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(5),
                  child: Row(
                    children: [
                      if (correct > 0)
                        Expanded(
                          flex: correct,
                          child: Container(height: 10, color: p.brand),
                        ),
                      if (window - correct > 0)
                        Expanded(
                          flex: window - correct,
                          child: Container(
                            height: 10,
                            color: p.danger.withValues(alpha: .45),
                          ),
                        ),
                      if (10 - window > 0)
                        Expanded(
                          flex: 10 - window,
                          child: Container(
                            height: 10,
                            color: s.surfaceContainerHighest,
                          ),
                        ),
                    ],
                  ),
                ),
                Positioned(
                  left: box.maxWidth * .8 - 1,
                  top: -2,
                  bottom: 0,
                  child: Container(width: 2, color: s.onSurface),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class StudyEmptyState extends StatelessWidget {
  const StudyEmptyState({
    super.key,
    required this.title,
    required this.description,
    required this.icon,
    this.action,
  });
  final Widget? action;
  final String title, description;
  final IconData icon;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 32),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(icon, size: 40, color: Theme.of(context).colorScheme.primary),
        const SizedBox(height: 20),
        Text(title, style: Theme.of(context).textTheme.titleLarge),
        const SizedBox(height: 8),
        Notice(description),
        if (action != null) ...[const SizedBox(height: 16), action!],
      ],
    ),
  );
}
