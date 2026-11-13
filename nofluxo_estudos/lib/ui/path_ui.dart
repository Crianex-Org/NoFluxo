import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import '../data/api.dart';
import 'common.dart';
import 'theme.dart';

enum NodeState { notStarted, inProgress, learned, mastered }

/// Topic state from the real progress projection (precedence: mastered >
/// learned > in progress > not started). Missing progress is neutral.
NodeState nodeState(Json? topic) {
  if (topic == null) return NodeState.notStarted;
  if (topic['mastered'] == true) return NodeState.mastered;
  if (topic['learned'] == true) return NodeState.learned;
  if (((topic['valid_attempts'] as num?) ?? 0) > 0) return NodeState.inProgress;
  return NodeState.notStarted;
}

String nodeStateLabel(NodeState s) => switch (s) {
  NodeState.mastered => 'Dominado',
  NodeState.learned => 'Aprendido',
  NodeState.inProgress => 'Em andamento',
  NodeState.notStarted => 'Não iniciado',
};

/// A "row" of the rendered path, built from one level of the arbitrary tree.
sealed class PathEntry {
  const PathEntry(this.node);
  final Json node;
}

/// A branch shown as a purple unit band. [inline] bands only head the topics
/// listed under them; other bands open the branch.
class UnitEntry extends PathEntry {
  const UnitEntry(super.node, {required this.inline, this.count = 0});
  final bool inline;
  final int count;
}

class TopicEntry extends PathEntry {
  const TopicEntry(super.node);
}

List<Json> childrenOf(List<Json> nodes, String? parent) =>
    nodes.where((n) => n['parent_id'] == parent).toList()
      ..sort((a, b) => (a['position'] as num).compareTo(b['position'] as num));

/// Flattens one level: topic leaves become path nodes; a branch whose
/// children are all topic leaves is inlined under its band (units holding a
/// few topics read as one continuous path); deeper branches stay links.
List<PathEntry> pathEntries(
  List<Json> nodes,
  String? parent, {
  int Function(Json, Json)? compare,
}) {
  final entries = <PathEntry>[];
  List<Json> ordered(String? id) {
    final result = childrenOf(nodes, id);
    if (compare != null) result.sort(compare);
    return result;
  }

  bool leaf(Json n) =>
      n['topic_revision_id'] != null && childrenOf(nodes, n['id']).isEmpty;
  for (final child in ordered(parent)) {
    final grand = ordered(child['id']);
    if (leaf(child)) {
      entries.add(TopicEntry(child));
    } else if (child['topic_revision_id'] == null &&
        grand.isNotEmpty &&
        grand.length <= 12 &&
        grand.every(leaf)) {
      entries.add(UnitEntry(child, inline: true, count: grand.length));
      entries.addAll(grand.map(TopicEntry.new));
    } else {
      entries.add(UnitEntry(child, inline: false, count: grand.length));
    }
  }
  return entries;
}

/// Suggested next topic: the first not-learned topic, in program order, whose
/// prerequisites are learned (a branch counts once all leaves under it are).
/// Guidance only; nothing is locked.
String? suggestedTopic(
  List<Json> nodes,
  List<PathEntry> entries,
  Map<String, Json> progress,
  List<Json> prerequisites,
) {
  bool learnedNode(String id) {
    final n = nodes.where((x) => x['id'] == id).firstOrNull;
    if (n == null) return true;
    final kids = childrenOf(nodes, id);
    if (kids.isEmpty) {
      final t = progress[n['topic_revision_id']];
      return n['topic_revision_id'] == null || t?['learned'] == true;
    }
    return kids.every((k) => learnedNode(k['id']));
  }

  final topics = entries.whereType<TopicEntry>().map((e) => e.node).toList();
  final open = topics.where(
    (t) => progress[t['topic_revision_id']]?['learned'] != true,
  );
  for (final t in open) {
    final needs = prerequisites
        .where((p) => p['node_id'] == t['id'])
        .map((p) => p['required_node_id'] as String);
    if (needs.every(learnedNode)) return t['id'];
  }
  return open.firstOrNull?['id'];
}

/// Learned/total topic leaves under a node, from the real projection.
(int, int) leafProgress(
  List<Json> nodes,
  String id,
  Map<String, Json> progress,
) {
  final kids = childrenOf(nodes, id);
  if (kids.isEmpty) {
    final n = nodes.where((x) => x['id'] == id).firstOrNull;
    if (n?['topic_revision_id'] == null) return (0, 0);
    return (progress[n!['topic_revision_id']]?['learned'] == true ? 1 : 0, 1);
  }
  var learned = 0, total = 0;
  for (final k in kids) {
    final (l, t) = leafProgress(nodes, k['id'], progress);
    learned += l;
    total += t;
  }
  return (learned, total);
}

/// Topic code and name from a curriculum title ("1.1 Estado…" →
/// ("1.1", "Estado…")). Up to four numeric levels; anything else has no code.
(String?, String) topicCode(String title) {
  final m = RegExp(
    r'^(\d{1,2}(?:\.\d{1,2}){0,3})\s+(\S.*)$',
  ).firstMatch(title.trim());
  return m == null ? (null, title.trim()) : (m.group(1), m.group(2)!);
}

/// "Unidade 4" style titles are labels, not names.
bool isUnitLabel(String title) =>
    RegExp(r'^unidade\s+\d+$', caseSensitive: false).hasMatch(title.trim());

/// Status colors of the study fluxo, from app tokens (see design_palette_test).
({Color soft, Color stripe, Color ink}) statusColors(
  BuildContext context,
  NodeState state,
) {
  final p = StudyPalette.of(context);
  final s = Theme.of(context).colorScheme;
  return switch (state) {
    NodeState.mastered || NodeState.learned => (
      soft: p.successSoft,
      stripe: p.success,
      ink: p.success,
    ),
    NodeState.inProgress => (
      soft: p.brandSoft,
      stripe: p.brand,
      ink: p.brandInk,
    ),
    NodeState.notStarted => (
      soft: s.surface,
      stripe: s.outline,
      ink: s.onSurfaceVariant,
    ),
  };
}

IconData statusIcon(BuildContext context, NodeState state) => switch (state) {
  NodeState.mastered => symbol(
    context,
    CupertinoIcons.checkmark_seal_fill,
    Icons.verified_rounded,
  ),
  NodeState.learned => symbol(
    context,
    CupertinoIcons.checkmark_circle_fill,
    Icons.check_circle_rounded,
  ),
  NodeState.inProgress => symbol(
    context,
    CupertinoIcons.clock_fill,
    Icons.timelapse_rounded,
  ),
  NodeState.notStarted => symbol(
    context,
    CupertinoIcons.circle,
    Icons.circle_outlined,
  ),
};

/// One row of the fluxo: the spine on the left (rounded elbow into the row
/// at a fixed height, like the fluxograma's orthogonal connectors) and the
/// row's content. Geometry depends only on this row's own size.
class FlowRow extends StatelessWidget {
  const FlowRow({
    super.key,
    required this.child,
    this.first = false,
    this.last = false,
    this.active = false,
    this.node = false,
  });
  final Widget child;
  final bool first, last, active, node;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final s = Theme.of(context).colorScheme;
    return Stack(
      children: [
        Positioned(
          left: 0,
          top: 0,
          bottom: 0,
          width: 28,
          child: ExcludeSemantics(
            child: CustomPaint(
              painter: _SpinePainter(
                color: active ? p.brand : s.outline,
                first: first,
                last: last,
                node: node,
                surface: Theme.of(context).scaffoldBackgroundColor,
              ),
            ),
          ),
        ),
        Padding(padding: const EdgeInsets.only(left: 28), child: child),
      ],
    );
  }
}

class _SpinePainter extends CustomPainter {
  const _SpinePainter({
    required this.color,
    required this.first,
    required this.last,
    required this.node,
    required this.surface,
  });
  final Color color, surface;
  final bool first, last, node;
  static const elbowY = 26.0, x = 10.0, r = 8.0;
  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2
      ..strokeCap = StrokeCap.round;
    // Trunk: through the whole row (from the elbow on the first row).
    canvas.drawLine(
      Offset(x, first ? elbowY : 0),
      Offset(x, last ? elbowY : size.height),
      paint,
    );
    if (node) {
      // Header: a hollow node on the trunk.
      canvas.drawCircle(Offset(x, elbowY), 5, Paint()..color = surface);
      canvas.drawCircle(Offset(x, elbowY), 5, paint);
    } else {
      // Card: rounded elbow from the trunk into the card's edge.
      canvas.drawPath(
        Path()
          ..moveTo(x, elbowY - r)
          ..quadraticBezierTo(x, elbowY, x + r, elbowY)
          ..lineTo(size.width, elbowY),
        paint,
      );
    }
  }

  @override
  bool shouldRepaint(_SpinePainter old) =>
      old.color != color ||
      old.first != first ||
      old.last != last ||
      old.node != node;
}

/// Unit header inside the fluxo: never interactive, keyed by the caller.
class UnitHeader extends StatelessWidget {
  const UnitHeader({
    super.key,
    required this.title,
    required this.learned,
    required this.total,
  });
  final String title;
  final int learned, total;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final s = Theme.of(context).colorScheme;
    final t = Theme.of(context).textTheme;
    final (code, name) = topicCode(title);
    final label = isUnitLabel(title);
    return Semantics(
      header: true,
      label: '$title, $learned de $total aprendidos',
      excludeSemantics: true,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(4, 14, 0, 10),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: 2,
                children: [
                  Text(
                    label
                        ? title.toUpperCase()
                        : 'UNIDADE${code == null ? '' : ' $code'}',
                    style: t.labelMedium?.copyWith(
                      color: p.brandInk,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 1.2,
                    ),
                  ),
                  if (!label)
                    Text(
                      name,
                      style: t.titleSmall?.copyWith(color: s.onSurface),
                    ),
                ],
              ),
            ),
            if (total > 0)
              DecoratedBox(
                decoration: ShapeDecoration(
                  color: p.brandSoft,
                  shape: const StadiumBorder(),
                ),
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 4,
                  ),
                  child: Text(
                    '$learned/$total',
                    style: t.labelMedium?.copyWith(
                      color: p.brandInk,
                      fontWeight: FontWeight.w700,
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// A topic as a NoFluxo matéria card: status icon + code + question count,
/// name, status stripe/tint; the suggested topic gets a purple outline.
class StudyMateriaCard extends StatelessWidget {
  const StudyMateriaCard({
    super.key,
    required this.title,
    required this.state,
    required this.onTap,
    this.questions,
    this.current = false,
    this.recent,
  });
  final String title;
  final NodeState state;
  final int? questions;
  final bool current;

  /// "6/10" recent accuracy (in progress only).
  final String? recent;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final s = Theme.of(context).colorScheme;
    final t = Theme.of(context).textTheme;
    final c = statusColors(context, state);
    final (code, name) = topicCode(title);
    final scale = MediaQuery.textScalerOf(context).scale(1);
    final stateWord = switch (state) {
      NodeState.mastered => 'DOMINADO',
      NodeState.learned => 'APRENDIDO',
      NodeState.inProgress =>
        recent == null ? 'EM ANDAMENTO' : 'ACERTOS $recent',
      NodeState.notStarted => null,
    };
    Widget pill(String text, {Color? color, Color? ink}) => DecoratedBox(
      decoration: ShapeDecoration(
        color: color ?? s.onSurface.withValues(alpha: .07),
        shape: RoundedSuperellipseBorder(
          borderRadius: BorderRadius.circular(6),
        ),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
        child: Text(
          text,
          style: t.labelSmall?.copyWith(
            color: ink ?? s.onSurfaceVariant,
            fontWeight: FontWeight.w800,
            letterSpacing: .4,
          ),
        ),
      ),
    );
    return Semantics(
      button: true,
      label:
          '${code == null ? 'Tópico' : 'Tópico $code'}, $name, ${nodeStateLabel(state)}${current ? ', sugerido agora' : ''}',
      hint: 'Abre detalhes',
      excludeSemantics: true,
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: Material(
          color: c.soft,
          shape: RoundedSuperellipseBorder(
            borderRadius: BorderRadius.circular(14),
            side: BorderSide(
              color: current ? p.brand : s.outlineVariant,
              width: current ? 2 : 1,
            ),
          ),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: onTap,
            child: IntrinsicHeight(
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // The fluxograma's 4px status stripe.
                  Container(width: 4, color: c.stripe),
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(12, 10, 12, 12),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        spacing: 6,
                        children: [
                          if (current)
                            pill('SUGERIDO', color: p.brand, ink: p.onBrand),
                          Wrap(
                            spacing: 6,
                            runSpacing: 4,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: [
                              Icon(
                                statusIcon(context, state),
                                size: 16,
                                color: c.ink,
                              ),
                              if (code != null)
                                Text(
                                  code,
                                  style: t.labelLarge?.copyWith(
                                    color: c.ink,
                                    fontWeight: FontWeight.w800,
                                    letterSpacing: 1,
                                    fontFeatures: const [
                                      FontFeature.tabularFigures(),
                                    ],
                                  ),
                                ),
                              if (stateWord != null)
                                Text(
                                  stateWord,
                                  style: t.labelSmall?.copyWith(
                                    color: c.ink,
                                    fontWeight: FontWeight.w800,
                                    letterSpacing: .8,
                                  ),
                                ),
                              if (questions != null) pill('${questions}q'),
                            ],
                          ),
                          Text(
                            name,
                            maxLines: scale > 1.3 ? null : 2,
                            overflow: scale > 1.3
                                ? null
                                : TextOverflow.ellipsis,
                            style: t.titleSmall?.copyWith(
                              color: s.onSurface,
                              fontWeight: FontWeight.w700,
                              height: 1.3,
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

/// A deeper branch, in the site's course-card style: surface, purple glow
/// line on top, icon tile, "x/y" pill. [highlight] = the one purple hero.
class BranchCard extends StatelessWidget {
  const BranchCard({
    super.key,
    required this.title,
    required this.onTap,
    this.overline,
    this.learned,
    this.total,
    this.highlight = false,
  });
  final String title;
  final String? overline;
  final int? learned, total;
  final bool highlight;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final s = Theme.of(context).colorScheme;
    final t = Theme.of(context).textTheme;
    final (code, name) = topicCode(title);
    final ink = highlight ? p.onBrand : s.onSurface;
    final muted = highlight ? p.onBrandMuted : s.onSurfaceVariant;
    final showBar = learned != null && (total ?? 0) > 0;
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Semantics(
        button: true,
        label: '$title${showBar ? ', $learned de $total aprendidos' : ''}',
        excludeSemantics: true,
        onTap: onTap,
        child: Material(
          color: highlight ? p.brand : s.surface,
          shape: RoundedSuperellipseBorder(
            borderRadius: BorderRadius.circular(16),
            side: BorderSide(
              color: highlight ? p.brandDeep : p.brand.withValues(alpha: .28),
            ),
          ),
          clipBehavior: Clip.antiAlias,
          child: Ink(
            decoration: highlight ? BoxDecoration(gradient: p.hero) : null,
            child: InkWell(
              onTap: onTap,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // The site's glowing top edge.
                  Container(
                    height: 3,
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        colors: [
                          p.brand.withValues(alpha: 0),
                          highlight ? p.onBrand.withValues(alpha: .7) : p.brand,
                          p.brand.withValues(alpha: 0),
                        ],
                      ),
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(14, 12, 14, 14),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      spacing: 10,
                      children: [
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Container(
                              width: 36,
                              height: 36,
                              decoration: ShapeDecoration(
                                color: highlight
                                    ? p.brandDeep.withValues(alpha: .6)
                                    : p.brandSoft,
                                shape: RoundedSuperellipseBorder(
                                  borderRadius: BorderRadius.circular(10),
                                ),
                              ),
                              child: Icon(
                                symbol(
                                  context,
                                  CupertinoIcons.square_stack_3d_up_fill,
                                  Icons.account_tree_rounded,
                                ),
                                size: 20,
                                color: highlight ? p.onBrand : p.brandInk,
                              ),
                            ),
                            const Spacer(),
                            if (showBar)
                              DecoratedBox(
                                decoration: ShapeDecoration(
                                  color: highlight
                                      ? p.brandDeep.withValues(alpha: .6)
                                      : s.onSurface.withValues(alpha: .06),
                                  shape: const StadiumBorder(),
                                ),
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 10,
                                    vertical: 4,
                                  ),
                                  child: Text(
                                    '$learned/$total',
                                    style: t.labelMedium?.copyWith(
                                      color: muted,
                                      fontWeight: FontWeight.w700,
                                      fontFeatures: const [
                                        FontFeature.tabularFigures(),
                                      ],
                                    ),
                                  ),
                                ),
                              ),
                          ],
                        ),
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          spacing: 2,
                          children: [
                            if (overline != null || code != null)
                              Text(
                                [?code, ?overline?.toUpperCase()].join(' · '),
                                style: t.labelMedium?.copyWith(
                                  color: highlight
                                      ? p.onBrandMuted
                                      : p.brandInk,
                                  fontWeight: FontWeight.w800,
                                  letterSpacing: 1.1,
                                ),
                              ),
                            Text(
                              name,
                              style: t.titleMedium?.copyWith(
                                color: ink,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                          ],
                        ),
                        if (showBar)
                          ClipRRect(
                            borderRadius: BorderRadius.circular(4),
                            child: LinearProgressIndicator(
                              value: learned! / total!,
                              minHeight: 6,
                              color: highlight ? p.onBrand : p.brand,
                              backgroundColor: highlight
                                  ? p.onBrand.withValues(alpha: .25)
                                  : s.surfaceContainerHighest,
                            ),
                          ),
                      ],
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

/// Status legend, like the fluxograma's colored dots.
class StatusLegend extends StatelessWidget {
  const StatusLegend({super.key});
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final s = Theme.of(context).colorScheme;
    Widget item(NodeState st, String label) {
      final c = statusColors(context, st);
      // Text with an inline dot wraps inside the Wrap at any text scale.
      return Text.rich(
        TextSpan(
          children: [
            WidgetSpan(
              alignment: PlaceholderAlignment.middle,
              child: Container(
                width: 10,
                height: 10,
                margin: const EdgeInsets.only(right: 6),
                decoration: ShapeDecoration(
                  color: c.stripe,
                  shape: const CircleBorder(),
                ),
              ),
            ),
            TextSpan(text: label),
          ],
        ),
        style: t.labelMedium?.copyWith(color: s.onSurfaceVariant),
      );
    }

    return ExcludeSemantics(
      child: Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Wrap(
          spacing: 14,
          runSpacing: 6,
          children: [
            item(NodeState.learned, 'Aprendido/dominado'),
            item(NodeState.inProgress, 'Em andamento'),
            item(NodeState.notStarted, 'Não iniciado'),
          ],
        ),
      ),
    );
  }
}

/// Anchored details card for a node; a dialog route so back/outside closes it
/// and focus moves into it. Scale 0.95 → 1 with fade; Reduce Motion: fade.
Future<void> showNodeCard(
  BuildContext context, {
  required Rect anchor,
  required String title,
  required NodeState state,
  required String meta,
  required String? recent,
  required bool current,
  required VoidCallback onStudy,
}) => showGeneralDialog<void>(
  context: context,
  barrierDismissible: true,
  barrierLabel: 'Fechar detalhes',
  barrierColor: Theme.of(context).colorScheme.scrim.withValues(alpha: .18),
  transitionDuration: StudyMotion.state(context),
  pageBuilder: (context, _, _) => _NodeCard(
    anchor: anchor,
    title: title,
    state: state,
    meta: meta,
    recent: recent,
    current: current,
    onStudy: onStudy,
  ),
  transitionBuilder: (context, animation, _, child) {
    final curved = CurvedAnimation(
      parent: animation,
      curve: Curves.easeOutQuint,
    );
    return FadeTransition(
      opacity: curved,
      child: MediaQuery.disableAnimationsOf(context)
          ? child
          : ScaleTransition(
              scale: Tween(begin: .95, end: 1.0).animate(curved),
              alignment: Alignment(
                0,
                ((anchor.center.dy / MediaQuery.sizeOf(context).height) * 2 - 1)
                    .clamp(-1, 1),
              ),
              child: child,
            ),
    );
  },
);

class _NodeCard extends StatelessWidget {
  const _NodeCard({
    required this.anchor,
    required this.title,
    required this.state,
    required this.meta,
    required this.recent,
    required this.current,
    required this.onStudy,
  });
  final Rect anchor;
  final String title, meta;
  final String? recent;
  final NodeState state;
  final bool current;
  final VoidCallback onStudy;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final t = Theme.of(context).textTheme;
    final screen = MediaQuery.sizeOf(context);
    final padding = MediaQuery.paddingOf(context);
    final card = Material(
      color: p.brand,
      shape: RoundedSuperellipseBorder(borderRadius: BorderRadius.circular(20)),
      clipBehavior: Clip.antiAlias,
      child: Ink(
        decoration: BoxDecoration(gradient: p.hero),
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: 6,
            children: [
              Text(
                current
                    ? 'SUGERIDO PELA ORDEM DO PROGRAMA'
                    : nodeStateLabel(state).toUpperCase(),
                style: t.labelMedium?.copyWith(
                  color: p.onBrandMuted,
                  letterSpacing: 1.1,
                  fontWeight: FontWeight.w700,
                ),
              ),
              Text(
                title,
                style: t.titleLarge?.copyWith(
                  color: p.onBrand,
                  fontWeight: FontWeight.w800,
                ),
              ),
              Text(meta, style: t.bodyMedium?.copyWith(color: p.onBrandMuted)),
              if (recent != null)
                Text(
                  'Acertos recentes: $recent',
                  style: t.bodyMedium?.copyWith(
                    color: p.onBrandMuted,
                    fontFeatures: const [FontFeature.tabularFigures()],
                  ),
                ),
              const SizedBox(height: 10),
              ChunkyButton(
                tone: ChunkyTone.onBrand,
                onPressed: () {
                  Navigator.of(context).pop();
                  onStudy();
                },
                child: const Text('Estudar este conteúdo'),
              ),
            ],
          ),
        ),
      ),
    );
    const margin = 16.0;
    final width = math.min(screen.width - margin * 2, 420.0);
    return SafeArea(
      child: CustomSingleChildLayout(
        delegate: _AnchorLayout(
          anchor: anchor.shift(Offset(-padding.left, -padding.top)),
          width: width,
          margin: margin,
        ),
        child: card,
      ),
    );
  }
}

/// Places the card under its node, flipped above when there is no room, and
/// always inside the screen (320pt / 200% text included).
class _AnchorLayout extends SingleChildLayoutDelegate {
  const _AnchorLayout({
    required this.anchor,
    required this.width,
    required this.margin,
  });
  final Rect anchor;
  final double width, margin;
  @override
  BoxConstraints getConstraintsForChild(BoxConstraints constraints) =>
      BoxConstraints(
        minWidth: width,
        maxWidth: width,
        maxHeight: constraints.maxHeight - margin * 2,
      );
  @override
  Offset getPositionForChild(Size size, Size child) {
    final x = ((size.width - child.width) / 2).clamp(
      margin,
      math.max(margin, size.width - child.width - margin),
    );
    final below = anchor.bottom + 8;
    final y = below + child.height <= size.height - margin
        ? below
        : (anchor.top - 8 - child.height).clamp(
            margin,
            math.max(margin, size.height - child.height - margin),
          );
    return Offset(x.toDouble(), y.toDouble());
  }

  @override
  bool shouldRelayout(_AnchorLayout old) =>
      old.anchor != anchor || old.width != width;
}

/// Topic header on purple: what this content is and how much it holds.
class TopicHero extends StatelessWidget {
  const TopicHero({
    super.key,
    required this.title,
    required this.theories,
    this.questions,
  });
  final String title;
  final int theories;
  final int? questions;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final t = Theme.of(context).textTheme;
    Widget pill(IconData icon, String text) => DecoratedBox(
      decoration: ShapeDecoration(
        color: p.brandDeep.withValues(alpha: .55),
        shape: const StadiumBorder(),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          spacing: 6,
          children: [
            Icon(icon, size: 16, color: p.onBrand),
            Text(text, style: t.labelLarge?.copyWith(color: p.onBrand)),
          ],
        ),
      ),
    );
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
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
            spacing: 10,
            children: [
              Text(
                'CONTEÚDO',
                style: t.labelMedium?.copyWith(
                  color: p.onBrandMuted,
                  letterSpacing: 1.2,
                  fontWeight: FontWeight.w700,
                ),
              ),
              Semantics(
                header: true,
                child: Text(
                  title,
                  style: t.headlineSmall?.copyWith(
                    color: p.onBrand,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  if (questions != null)
                    pill(
                      symbol(
                        context,
                        CupertinoIcons.question_circle_fill,
                        Icons.quiz_rounded,
                      ),
                      '$questions ${questions == 1 ? 'questão' : 'questões'}',
                    ),
                  pill(
                    symbol(
                      context,
                      CupertinoIcons.doc_text_fill,
                      Icons.article_rounded,
                    ),
                    '$theories ${theories == 1 ? 'teoria' : 'teorias'}',
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
