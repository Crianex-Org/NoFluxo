import 'package:flutter/material.dart';
import 'web_tokens.g.dart';

Color hsl(double h, double s, double l) =>
    HSLColor.fromAHSL(1, h, s / 100, l / 100).toColor();

/// Mobile-only roles around the website primary. Purple stays the one accent;
/// orange, gold, green and red are currencies/states, never decoration.
/// Text pairs are checked in design_palette_test (AA 4.5:1, graphics 3:1).
@immutable
class StudyPalette extends ThemeExtension<StudyPalette> {
  const StudyPalette({
    required this.brand,
    required this.brandDeep,
    required this.brandHeroStart,
    required this.brandHeroEnd,
    required this.brandInk,
    required this.onBrand,
    required this.onBrandMuted,
    required this.brandSoft,
    required this.lipNeutral,
    required this.streak,
    required this.streakInk,
    required this.streakOnBrand,
    required this.xp,
    required this.xpInk,
    required this.xpOnBrand,
    required this.success,
    required this.successSoft,
    required this.danger,
    required this.dangerSoft,
  });

  /// Primary actions, progress, selection.
  final Color brand;

  /// 3D lip under brand faces; hero/celebration ground in dark mode.
  final Color brandDeep;

  /// The two stops of the single same-hue hero gradient.
  final Color brandHeroStart, brandHeroEnd;

  /// Purple text/icons on surfaces (lighter in dark mode for contrast).
  final Color brandInk;
  final Color onBrand, onBrandMuted, brandSoft, lipNeutral;

  /// Ofensiva: icon on surfaces, text on surfaces, mark on purple.
  final Color streak, streakInk, streakOnBrand;

  /// XP/stars: icon on surfaces, text on surfaces, icon on purple.
  final Color xp, xpInk, xpOnBrand;
  final Color success, successSoft, danger, dangerSoft;

  factory StudyPalette.forBrightness(
    Brightness brightness,
    ColorScheme scheme,
  ) {
    final dark = brightness == Brightness.dark;
    Color token(String role) => NoFluxoWebTokens.color(role, brightness);
    final onBrand = token('primary-foreground');
    return StudyPalette(
      brand: scheme.primary,
      brandDeep: dark ? hsl(266, 70, 36) : hsl(258, 72, 40),
      brandHeroStart: dark ? hsl(268, 72, 46) : scheme.primary,
      brandHeroEnd: dark ? hsl(266, 70, 36) : hsl(262, 80, 50),
      brandInk: dark ? hsl(267, 92, 80) : scheme.primary,
      onBrand: onBrand,
      onBrandMuted: onBrand.withValues(alpha: .9),
      brandSoft: scheme.primaryContainer,
      lipNeutral: token(dark ? 'border-strong' : 'border'),
      streak: dark ? hsl(30, 100, 56) : hsl(26, 100, 47),
      streakInk: dark ? hsl(28, 95, 62) : hsl(22, 90, 38),
      streakOnBrand: hsl(32, 100, 60),
      xp: dark ? hsl(45, 100, 58) : hsl(38, 95, 38),
      xpInk: dark ? hsl(45, 95, 66) : hsl(36, 95, 32),
      xpOnBrand: hsl(45, 100, 50),
      success: token('status-success'),
      successSoft: dark ? hsl(142, 40, 14) : hsl(142, 60, 94),
      danger: dark ? token('status-danger') : token('destructive'),
      dangerSoft: dark ? hsl(0, 45, 16) : hsl(0, 80, 96),
    );
  }

  /// Tests and isolated screens may mount without studyTheme.
  static StudyPalette of(BuildContext context) {
    final theme = Theme.of(context);
    return theme.extension<StudyPalette>() ??
        StudyPalette.forBrightness(theme.brightness, theme.colorScheme);
  }

  @override
  StudyPalette copyWith() => this;

  @override
  StudyPalette lerp(StudyPalette? other, double t) {
    if (other == null) return this;
    Color c(Color a, Color b) => Color.lerp(a, b, t)!;
    return StudyPalette(
      brand: c(brand, other.brand),
      brandDeep: c(brandDeep, other.brandDeep),
      brandHeroStart: c(brandHeroStart, other.brandHeroStart),
      brandHeroEnd: c(brandHeroEnd, other.brandHeroEnd),
      brandInk: c(brandInk, other.brandInk),
      onBrand: c(onBrand, other.onBrand),
      onBrandMuted: c(onBrandMuted, other.onBrandMuted),
      brandSoft: c(brandSoft, other.brandSoft),
      lipNeutral: c(lipNeutral, other.lipNeutral),
      streak: c(streak, other.streak),
      streakInk: c(streakInk, other.streakInk),
      streakOnBrand: c(streakOnBrand, other.streakOnBrand),
      xp: c(xp, other.xp),
      xpInk: c(xpInk, other.xpInk),
      xpOnBrand: c(xpOnBrand, other.xpOnBrand),
      success: c(success, other.success),
      successSoft: c(successSoft, other.successSoft),
      danger: c(danger, other.danger),
      dangerSoft: c(dangerSoft, other.dangerSoft),
    );
  }

  /// The one gradient in the app: two stops of the brand hue.
  LinearGradient get hero => LinearGradient(
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
    colors: [brandHeroStart, brandHeroEnd],
  );
}

ThemeData studyTheme(Brightness brightness) {
  final dark = brightness == Brightness.dark;
  Color token(String role) => NoFluxoWebTokens.color(role, brightness);
  final bg = token('background');
  final surface = token('card');
  final foreground = token('foreground');
  final primary = token('primary');
  final scheme =
      ColorScheme.fromSeed(seedColor: primary, brightness: brightness).copyWith(
        primary: primary,
        onPrimary: token('primary-foreground'),
        primaryContainer: token('accent'),
        onPrimaryContainer: token('accent-foreground'),
        outlineVariant: token('border'),
        surface: surface,
        onSurface: foreground,
        // Mobile accessibility override: higher dark secondary-text contrast.
        onSurfaceVariant: dark ? hsl(240, 5, 72) : token('muted-foreground'),
        surfaceContainerLow: token('secondary'),
        surfaceContainerHighest: token('border'),
        // Mobile accessibility override: visible control outlines in dark mode.
        outline: dark ? hsl(240, 8, 42) : token('border-strong'),
        error: token(dark ? 'status-danger' : 'destructive'),
      );
  const shape = RoundedSuperellipseBorder(
    borderRadius: BorderRadius.all(Radius.circular(16)),
  );
  return ThemeData(
    useMaterial3: true,
    extensions: [StudyPalette.forBrightness(brightness, scheme)],
    pageTransitionsTheme: const PageTransitionsTheme(
      builders: {
        TargetPlatform.iOS: CupertinoPageTransitionsBuilder(),
        TargetPlatform.android: PredictiveBackPageTransitionsBuilder(),
      },
    ),
    navigationBarTheme: NavigationBarThemeData(
      height: 72,
      backgroundColor: surface,
      indicatorColor: scheme.primaryContainer,
      labelTextStyle: WidgetStatePropertyAll(
        TextStyle(
          fontSize: 12,
          fontWeight: FontWeight.w600,
          color: scheme.onSurface,
        ),
      ),
    ),
    brightness: brightness,
    colorScheme: scheme,
    scaffoldBackgroundColor: bg,
    textTheme: const TextTheme(
      headlineLarge: TextStyle(
        fontSize: 32,
        fontWeight: FontWeight.w700,
        letterSpacing: -.8,
        height: 1.15,
      ),
      headlineMedium: TextStyle(
        fontSize: 28,
        fontWeight: FontWeight.w700,
        letterSpacing: -.5,
        height: 1.2,
      ),
      headlineSmall: TextStyle(
        fontSize: 24,
        fontWeight: FontWeight.w600,
        letterSpacing: -.4,
        height: 1.25,
      ),
      titleLarge: TextStyle(
        fontSize: 20,
        fontWeight: FontWeight.w600,
        letterSpacing: -.2,
        height: 1.3,
      ),
      titleMedium: TextStyle(
        fontSize: 16,
        fontWeight: FontWeight.w600,
        height: 1.35,
      ),
      bodyLarge: TextStyle(fontSize: 16, height: 1.55),
      bodyMedium: TextStyle(fontSize: 14, height: 1.5),
      labelLarge: TextStyle(fontSize: 15, fontWeight: FontWeight.w600),
    ),
    dividerTheme: DividerThemeData(color: scheme.outlineVariant, thickness: 1),
    progressIndicatorTheme: ProgressIndicatorThemeData(
      color: primary,
      linearTrackColor: scheme.surfaceContainerLow,
      linearMinHeight: 4,
      borderRadius: BorderRadius.circular(8),
    ),
    listTileTheme: ListTileThemeData(iconColor: scheme.onSurfaceVariant),
    cardTheme: CardThemeData(
      color: scheme.surface,
      elevation: 0,
      shape: shape,
      margin: EdgeInsets.zero,
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size(48, 52),
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
        // Pills, like the NoFluxo site.
        shape: const StadiumBorder(),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: foreground,
        side: BorderSide(color: scheme.outlineVariant),
        minimumSize: const Size(48, 52),
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
        // Pills, like the NoFluxo site.
        shape: const StadiumBorder(),
      ),
    ),
    // Inputs share the cards' radius and hairline; focus uses the brand.
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: scheme.surface,
      contentPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 18),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(16),
        borderSide: BorderSide(color: scheme.outlineVariant),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(16),
        borderSide: BorderSide(color: scheme.outlineVariant),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(16),
        borderSide: BorderSide(color: primary, width: 2),
      ),
      errorBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(16),
        borderSide: BorderSide(color: scheme.error),
      ),
      focusedErrorBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(16),
        borderSide: BorderSide(color: scheme.error, width: 2),
      ),
    ),
    appBarTheme: AppBarTheme(
      backgroundColor: bg,
      foregroundColor: foreground,
      surfaceTintColor: Colors.transparent,
    ),
  );
}

/// Provider-mandated monochrome branding; label height remains adaptive to large text.
ButtonStyle appleIdentityButtonStyle(BuildContext context) {
  final dark = Theme.of(context).brightness == Brightness.dark;
  return FilledButton.styleFrom(
    backgroundColor: dark ? const Color(0xFFFFFFFF) : const Color(0xFF000000),
    foregroundColor: dark ? const Color(0xFF000000) : const Color(0xFFFFFFFF),
    minimumSize: const Size(0, 52),
    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
    shape: const RoundedSuperellipseBorder(
      borderRadius: BorderRadius.all(Radius.circular(8)),
    ),
  );
}
