import 'package:flutter/material.dart';

/// Cores semânticas do planejador e estados acadêmicos compartilhados.
class AppColors {
  AppColors._();

  static const light = ColorScheme.light(
    primary: AppColorsLight.accent,
    onPrimary: Colors.white,
    primaryContainer: AppColorsLight.secondary,
    onPrimaryContainer: AppColorsLight.accent,
    secondary: AppColorsLight.secondary,
    onSecondary: AppColorsLight.foreground,
    tertiary: AppColorsLight.accent,
    onTertiary: Colors.white,
    surface: AppColorsLight.background,
    surfaceContainerLow: AppColorsLight.surface,
    surfaceContainer: AppColorsLight.background,
    surfaceContainerHighest: AppColorsLight.secondary,
    onSurface: AppColorsLight.foreground,
    onSurfaceVariant: AppColorsLight.mutedForeground,
    error: AppColors.destructive,
    outline: AppColorsLight.mutedForeground,
    outlineVariant: AppColorsLight.border,
    inverseSurface: AppColors.surface,
    onInverseSurface: AppColors.foreground,
    inversePrimary: AppColors.accent,
  );

  static const dark = ColorScheme.dark(
    primary: AppColors.primary,
    onPrimary: Colors.white,
    primaryContainer: AppColors.secondary,
    onPrimaryContainer: AppColors.accent,
    secondary: AppColors.secondary,
    onSecondary: AppColors.foreground,
    tertiary: AppColors.accent,
    onTertiary: AppColors.background,
    surface: AppColors.background,
    surfaceContainerLow: AppColors.surface,
    surfaceContainer: AppColors.surface,
    surfaceContainerHighest: AppColors.secondary,
    onSurface: AppColors.foreground,
    onSurfaceVariant: AppColors.mutedForeground,
    error: AppColors.destructive,
    onError: Colors.white,
    outline: AppColors.mutedForeground,
    outlineVariant: AppColors.border,
    inverseSurface: AppColors.foreground,
    onInverseSurface: AppColors.background,
    inversePrimary: AppColorsLight.accent,
  );

  // ── Base (dark) ────────────────────────────────────────────────────────────
  /// Fundo do app.
  static const Color background = Color(0xFF060608);

  /// Superfícies elevadas (cards, sheets, dialogs).
  static const Color surface = Color(0xFF101013);

  /// Roxo primário da marca.
  static const Color primary = Color(0xFF8B44F5);

  /// Superfície secundária (chips, inputs, botões neutros).
  static const Color secondary = Color(0xFF1C1C20);

  /// Texto principal.
  static const Color foreground = Color(0xFFF4F4F6);

  /// Texto secundário / apagado.
  static const Color mutedForeground = Color(0xFF8A8A93);

  /// Bordas e divisores.
  static const Color border = Color(0xFF26262B);

  /// Lilás de destaque das features de IA.
  static const Color accent = Color(0xFFC39DFA);

  /// Ações destrutivas / erro.
  static const Color destructive = Color(0xFFDC2626);

  // ── Status de matéria no fluxograma ────────────────────────────────────────
  /// Concluída (APR / CUMP / DISP).
  static const Color materiaCompleted = Color(0xFF1F7A43);

  /// Em curso (MATR).
  static const Color materiaInProgress = Color(0xFF6B2FCF);

  /// Disponível para cursar (pré-requisitos cumpridos).
  static const Color materiaAvailable = Color(0xFFA8671A);

  /// Reprovada (REP).
  static const Color materiaFailed = Color(0xFF991B1B);

  /// Bloqueada / não iniciada.
  static const Color materiaLocked = Color(0xFF161625);

  // ── Destaques ──────────────────────────────────────────────────────────────
  /// Matéria cumprida por equivalência.
  static const Color destaqueEquivalencia = Color(0xFF7F9CF5);

  /// Módulo livre / eletiva fora da matriz.
  static const Color destaqueModuloLivre = Color(0xFF4FD1C5);

  /// Optativa.
  static const Color destaqueOptativa = Color(0xFFF6AD55);

  // A cor por status de matéria vive em StatusMateriaX.cor
  // (features/fluxograma/domain/status_resolver.dart) — fonte única; um
  // mapeamento paralelo aqui já divergiu uma vez e foi removido.
}

/// Tons originais da variante clara, disponíveis nas preferências do app.
class AppColorsLight {
  AppColorsLight._();

  static const background = Color(0xFFF7F7FA);
  static const surface = Color(0xFFFFFFFF);
  static const secondary = Color(0xFFEFEFF4);
  static const foreground = Color(0xFF17171C);
  static const mutedForeground = Color(0xFF5F5F6B);
  static const border = Color(0xFFE3E3EA);
  static const accent = Color(0xFF6B2FCF);
}
