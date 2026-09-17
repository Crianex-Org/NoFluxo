import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import 'app_colors.dart';

/// Temas claro e escuro do NoFluxo mobile (Material 3).
///
/// Tipografia: Inter no corpo, Poppins (semibold, tracking apertado) nos
/// títulos e JetBrains Mono para códigos de matéria ([codigoMateriaStyle]).
/// Os dois temas saem do mesmo construtor privado, mudando só a paleta de
/// superfícies — componentes novos ganham suporte aos dois de graça.
class AppTheme {
  AppTheme._();

  /// Raio padrão de cards e inputs.
  static const double radius = 12;

  /// Estilo mono para códigos de matéria (ex.: "FGA0158").
  static TextStyle codigoMateriaStyle({
    double fontSize = 13,
    Color color = AppColors.mutedForeground,
    FontWeight fontWeight = FontWeight.w500,
  }) {
    return GoogleFonts.jetBrainsMono(
      fontSize: fontSize,
      color: color,
      fontWeight: fontWeight,
      letterSpacing: 0.2,
    );
  }

  static ThemeData dark() => _construir(
    brightness: Brightness.dark,
    background: AppColors.background,
    surface: AppColors.surface,
    secondary: AppColors.secondary,
    foreground: AppColors.foreground,
    muted: AppColors.mutedForeground,
    border: AppColors.border,
    accent: AppColors.accent,
    onAccent: const Color(0xFF1A0B2E),
  );

  static ThemeData light() => _construir(
    brightness: Brightness.light,
    background: AppColorsLight.background,
    surface: AppColorsLight.surface,
    secondary: AppColorsLight.secondary,
    foreground: AppColorsLight.foreground,
    muted: AppColorsLight.mutedForeground,
    border: AppColorsLight.border,
    accent: AppColorsLight.accent,
    onAccent: Colors.white,
  );

  static ThemeData _construir({
    required Brightness brightness,
    required Color background,
    required Color surface,
    required Color secondary,
    required Color foreground,
    required Color muted,
    required Color border,
    required Color accent,
    required Color onAccent,
  }) {
    final escuro = brightness == Brightness.dark;
    final scheme = ColorScheme(
      brightness: brightness,
      primary: AppColors.primary,
      onPrimary: Colors.white,
      secondary: secondary,
      onSecondary: foreground,
      tertiary: accent,
      onTertiary: onAccent,
      surface: surface,
      onSurface: foreground,
      onSurfaceVariant: muted,
      surfaceContainerHighest: secondary,
      surfaceContainerLow: surface,
      error: AppColors.destructive,
      onError: Colors.white,
      outline: border,
      outlineVariant: border,
    );

    final base = ThemeData(
      useMaterial3: true,
      brightness: brightness,
      colorScheme: scheme,
      scaffoldBackgroundColor: background,
    );

    // Corpo em Inter; títulos em Poppins semibold com tracking apertado.
    final corpo = GoogleFonts.interTextTheme(base.textTheme);
    TextStyle? titulo(TextStyle? estilo, double tamanho) => estilo == null
        ? null
        : GoogleFonts.poppins(
            textStyle: estilo,
            fontSize: tamanho,
            fontWeight: FontWeight.w600,
            letterSpacing: -0.4,
            color: foreground,
          );

    final textTheme = corpo.copyWith(
      displayLarge: titulo(corpo.displayLarge, 44),
      displayMedium: titulo(corpo.displayMedium, 36),
      displaySmall: titulo(corpo.displaySmall, 30),
      headlineLarge: titulo(corpo.headlineLarge, 28),
      headlineMedium: titulo(corpo.headlineMedium, 24),
      headlineSmall: titulo(corpo.headlineSmall, 20),
      titleLarge: titulo(corpo.titleLarge, 18),
      titleMedium: titulo(corpo.titleMedium, 16),
      titleSmall: titulo(corpo.titleSmall, 14),
      bodyLarge: corpo.bodyLarge?.copyWith(color: foreground),
      bodyMedium: corpo.bodyMedium?.copyWith(color: foreground),
      bodySmall: corpo.bodySmall?.copyWith(color: muted),
      labelLarge: corpo.labelLarge?.copyWith(fontWeight: FontWeight.w600),
    );

    RoundedRectangleBorder borda([double r = radius]) =>
        RoundedRectangleBorder(borderRadius: BorderRadius.circular(r));

    return base.copyWith(
      textTheme: textTheme,
      appBarTheme: AppBarTheme(
        backgroundColor: background,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        centerTitle: false,
        titleTextStyle: titulo(corpo.titleLarge, 20),
        iconTheme: IconThemeData(color: foreground),
      ),
      cardTheme: CardThemeData(
        color: surface,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: BorderSide(color: border),
        ),
      ),
      dividerTheme: DividerThemeData(color: border, thickness: 1, space: 1),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: secondary,
        hintStyle: TextStyle(color: muted),
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 16,
          vertical: 14,
        ),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(radius),
          borderSide: BorderSide(color: border),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(radius),
          borderSide: BorderSide(color: border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(radius),
          borderSide: const BorderSide(color: AppColors.primary, width: 1.5),
        ),
        errorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(radius),
          borderSide: const BorderSide(color: AppColors.destructive),
        ),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: AppColors.primary,
          foregroundColor: Colors.white,
          minimumSize: const Size.fromHeight(48),
          shape: borda(),
          textStyle: textTheme.labelLarge,
          elevation: 0,
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: foreground,
          minimumSize: const Size.fromHeight(48),
          side: BorderSide(color: border),
          shape: borda(),
          textStyle: textTheme.labelLarge,
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(foregroundColor: accent, shape: borda(10)),
      ),
      segmentedButtonTheme: SegmentedButtonThemeData(
        style: SegmentedButton.styleFrom(
          foregroundColor: muted,
          selectedForegroundColor: foreground,
          selectedBackgroundColor: AppColors.primary.withValues(alpha: 0.18),
          side: BorderSide(color: border),
          textStyle: corpo.labelMedium,
        ),
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: surface,
        surfaceTintColor: Colors.transparent,
        indicatorColor: AppColors.primary.withValues(alpha: 0.18),
        height: 68,
        labelTextStyle: WidgetStateProperty.resolveWith((states) {
          final selecionado = states.contains(WidgetState.selected);
          // Sem letter-spacing e com ellipsis: "Notificações" precisa caber em
          // 1/5 da tela sem quebrar em duas linhas.
          return corpo.labelSmall!.copyWith(
            fontSize: 11,
            letterSpacing: 0,
            height: 1.2,
            overflow: TextOverflow.ellipsis,
            fontWeight: selecionado ? FontWeight.w600 : FontWeight.w500,
            color: selecionado ? foreground : muted,
          );
        }),
        iconTheme: WidgetStateProperty.resolveWith((states) {
          return IconThemeData(
            color: states.contains(WidgetState.selected) ? accent : muted,
          );
        }),
      ),
      snackBarTheme: SnackBarThemeData(
        // No claro, o snackbar inverte (fundo escuro) para não sumir sobre
        // superfícies brancas.
        backgroundColor: escuro ? secondary : const Color(0xFF232329),
        contentTextStyle: corpo.bodyMedium?.copyWith(
          color: escuro ? foreground : Colors.white,
        ),
        behavior: SnackBarBehavior.floating,
        shape: borda(10),
      ),
      dialogTheme: DialogThemeData(backgroundColor: surface, shape: borda(14)),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: surface,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(14)),
        ),
      ),
      chipTheme: base.chipTheme.copyWith(
        backgroundColor: secondary,
        side: BorderSide(color: border),
        labelStyle: corpo.labelMedium?.copyWith(color: foreground),
        shape: borda(10),
      ),
      progressIndicatorTheme: const ProgressIndicatorThemeData(
        color: AppColors.primary,
      ),
    );
  }
}
