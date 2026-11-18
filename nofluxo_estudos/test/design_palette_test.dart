import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nofluxo_estudos/ui/theme.dart';

double contrast(Color a, Color b) {
  final la = a.computeLuminance(), lb = b.computeLuminance();
  return (la > lb ? la + .05 : lb + .05) / (la > lb ? lb + .05 : la + .05);
}

Color over(Color fg, Color bg) => Color.alphaBlend(fg, bg);

void main() {
  for (final brightness in Brightness.values) {
    group('StudyPalette $brightness', () {
      final theme = studyTheme(brightness);
      final p = theme.extension<StudyPalette>()!;
      final surface = theme.colorScheme.surface;
      final background = theme.scaffoldBackgroundColor;
      final onSurface = theme.colorScheme.onSurface;

      test('text on purple heroes passes AA on both gradient stops', () {
        for (final stop in [p.brandHeroStart, p.brandHeroEnd, p.brandDeep]) {
          expect(contrast(p.onBrand, stop), greaterThanOrEqualTo(4.5));
          expect(
            contrast(over(p.onBrandMuted, stop), stop),
            greaterThanOrEqualTo(4.5),
          );
        }
        expect(contrast(p.onBrand, p.brand), greaterThanOrEqualTo(4.5));
      });

      test('purple, streak and XP text on surfaces passes AA', () {
        for (final bg in [surface, background]) {
          expect(contrast(p.brandInk, bg), greaterThanOrEqualTo(4.5));
          expect(contrast(p.streakInk, bg), greaterThanOrEqualTo(4.5));
          expect(contrast(p.xpInk, bg), greaterThanOrEqualTo(4.5));
        }
      });

      test('currency icons are visible graphics (3:1)', () {
        for (final bg in [surface, background]) {
          expect(contrast(p.streak, bg), greaterThanOrEqualTo(3));
          expect(contrast(p.xp, bg), greaterThanOrEqualTo(3));
        }
        // Flame and bolt on purple sit on the deep stop or a deep badge.
        expect(contrast(p.streakOnBrand, p.brandDeep), greaterThanOrEqualTo(3));
        expect(contrast(p.xpOnBrand, p.brandDeep), greaterThanOrEqualTo(3));
      });

      test('fluxo status cards keep readable ink and visible stripes', () {
        // Mirrors statusColors() in path_ui.dart.
        expect(contrast(p.success, p.successSoft), greaterThanOrEqualTo(4.5));
        expect(contrast(p.brandInk, p.brandSoft), greaterThanOrEqualTo(4.5));
        // The trail unit header band must hide the arrow passing under it.
        expect(p.brandSoft.a, 1.0);
        expect(
          contrast(theme.colorScheme.onSurfaceVariant, surface),
          greaterThanOrEqualTo(4.5),
        );
        expect(contrast(onSurface, p.brandSoft), greaterThanOrEqualTo(4.5));
        // Spine and neutral stripe are graphics (3:1) on the page.
        expect(
          contrast(theme.colorScheme.outline, background),
          greaterThanOrEqualTo(3),
        );
      });

      test('feedback panels keep readable text and accents', () {
        expect(contrast(onSurface, p.successSoft), greaterThanOrEqualTo(4.5));
        expect(contrast(onSurface, p.dangerSoft), greaterThanOrEqualTo(4.5));
        expect(contrast(p.success, p.successSoft), greaterThanOrEqualTo(4.5));
        expect(contrast(p.danger, p.dangerSoft), greaterThanOrEqualTo(4.5));
        expect(contrast(onSurface, p.brandSoft), greaterThanOrEqualTo(4.5));
      });
    });
  }

  testWidgets('palette falls back when a screen mounts without studyTheme', (
    tester,
  ) async {
    late StudyPalette palette;
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) {
            palette = StudyPalette.of(context);
            return const SizedBox();
          },
        ),
      ),
    );
    expect(palette.brand, ThemeData().colorScheme.primary);
  });
}
