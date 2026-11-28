import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

/// One visual hierarchy for the first meaningful block of a planner screen.
class PlannerIntro extends StatelessWidget {
  const PlannerIntro({
    super.key,
    required this.title,
    required this.description,
    this.icon,
  });

  final String title;
  final String description;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final color = theme.colorScheme;
    return Column(
      spacing: 10,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (icon != null)
          DecoratedBox(
            decoration: ShapeDecoration(
              color: color.primaryContainer,
              shape: AppTheme.shape(15),
            ),
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Icon(icon, color: color.onPrimaryContainer, size: 22),
            ),
          ),
        Text(title, style: theme.textTheme.headlineLarge),
        Text(
          description,
          style: theme.textTheme.bodyMedium?.copyWith(
            color: color.onSurfaceVariant,
          ),
        ),
      ],
    );
  }
}

/// Makes progress changes visible. Keep the numerical value in the adjacent
/// text and honor the platform motion setting for the visual indicator.
class PlannerProgress extends StatelessWidget {
  const PlannerProgress({super.key, required this.value, this.color});

  final double value;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final scheme = context.plannerColors;
    return TweenAnimationBuilder<double>(
      duration: MediaQuery.disableAnimationsOf(context)
          ? Duration.zero
          : const Duration(milliseconds: 250),
      curve: Curves.easeOutQuint,
      tween: Tween(begin: 0, end: value.clamp(0.0, 1.0)),
      builder: (_, progress, _) => LinearProgressIndicator(
        value: progress,
        minHeight: 7,
        borderRadius: BorderRadius.circular(20),
        backgroundColor: scheme.surfaceContainerHighest,
        color: color ?? scheme.primary,
      ),
    );
  }
}

Widget plannerStateTransition(Widget child, Animation<double> animation) {
  return FadeTransition(opacity: animation, child: child);
}

Duration plannerStateDuration(BuildContext context) =>
    MediaQuery.disableAnimationsOf(context)
    ? Duration.zero
    : const Duration(milliseconds: 180);

const plannerFigures = [FontFeature.tabularFigures()];
