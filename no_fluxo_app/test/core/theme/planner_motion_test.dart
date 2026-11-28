import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:no_fluxo_app/core/theme/app_colors.dart';
import 'package:no_fluxo_app/core/theme/app_theme.dart';
import 'package:no_fluxo_app/core/widgets/planner_presentation.dart';

Widget _progress({required double value, bool reduceMotion = false}) {
  return MaterialApp(
    theme: AppTheme.dark(),
    home: MediaQuery(
      data: MediaQueryData(disableAnimations: reduceMotion),
      child: Scaffold(body: PlannerProgress(value: value)),
    ),
  );
}

void main() {
  test('the new theme uses the existing planner surfaces and brand tones', () {
    final dark = AppTheme.dark();
    final light = AppTheme.light();
    expect(dark.colorScheme.surface, AppColors.background);
    expect(dark.colorScheme.primary, AppColors.primary);
    expect(dark.colorScheme.tertiary, AppColors.accent);
    expect(light.colorScheme.surface, AppColorsLight.background);
    expect(light.colorScheme.tertiary, AppColorsLight.accent);
  });

  testWidgets('progress animates to the new value without resetting', (
    tester,
  ) async {
    double visible() => tester
        .widget<LinearProgressIndicator>(find.byType(LinearProgressIndicator))
        .value!;
    await tester.pumpWidget(_progress(value: 0.4));
    await tester.pumpAndSettle();
    expect(visible(), closeTo(0.4, 0.001));
    await tester.pumpWidget(_progress(value: 0.8));
    await tester.pump(const Duration(milliseconds: 65));
    expect(visible(), inExclusiveRange(0.4, 0.8));
    await tester.pumpAndSettle();
    expect(visible(), closeTo(0.8, 0.001));
  });

  testWidgets('reduce motion sets progress immediately', (tester) async {
    await tester.pumpWidget(_progress(value: 0.6, reduceMotion: true));
    final indicator = tester.widget<LinearProgressIndicator>(
      find.byType(LinearProgressIndicator),
    );
    expect(indicator.value, closeTo(0.6, 0.001));
  });
}
