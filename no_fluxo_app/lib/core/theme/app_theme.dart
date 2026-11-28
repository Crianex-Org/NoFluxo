import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'app_colors.dart';

extension PlannerThemeContext on BuildContext {
  ColorScheme get plannerColors => Theme.of(this).colorScheme;
}

class AppTheme {
  AppTheme._();

  static const radius = 16.0;
  static const panelRadius = 24.0;

  static RoundedSuperellipseBorder shape([double radius = AppTheme.radius]) {
    return RoundedSuperellipseBorder(
      borderRadius: BorderRadius.circular(radius),
    );
  }

  static TextStyle codigoMateriaStyle({
    double fontSize = 13,
    Color? color,
    FontWeight fontWeight = FontWeight.w500,
  }) => TextStyle(
    fontFamily: 'PlannerMono',
    fontSize: fontSize,
    color: color,
    fontWeight: fontWeight,
    letterSpacing: 0.1,
    fontFeatures: const [FontFeature.tabularFigures()],
  );

  static ThemeData dark() => _build(AppColors.dark);
  static ThemeData light() => _build(AppColors.light);

  static ThemeData _build(ColorScheme colors) {
    final dark = colors.brightness == Brightness.dark;
    final base = ThemeData(
      useMaterial3: true,
      colorScheme: colors,
      fontFamily: 'Inter',
      scaffoldBackgroundColor: colors.surface,
    );

    TextStyle title(double size, double tracking) => TextStyle(
      fontFamily: 'Inter',
      fontSize: size,
      fontWeight: FontWeight.w700,
      letterSpacing: tracking,
      height: 1.12,
      color: colors.onSurface,
    );

    final text = base.textTheme.copyWith(
      displaySmall: title(38, -2.1),
      headlineLarge: title(34, -1.6),
      headlineMedium: title(29, -1.2),
      headlineSmall: title(23, -0.75),
      titleLarge: title(20, -0.5),
      titleMedium: title(16, -0.28),
      titleSmall: title(14, -0.1),
      bodyLarge: base.textTheme.bodyLarge?.copyWith(height: 1.45),
      bodyMedium: base.textTheme.bodyMedium?.copyWith(height: 1.4),
      bodySmall: base.textTheme.bodySmall?.copyWith(
        color: colors.onSurfaceVariant,
        height: 1.4,
      ),
      labelLarge: base.textTheme.labelLarge?.copyWith(
        fontWeight: FontWeight.w600,
        letterSpacing: 0,
      ),
    );
    OutlineInputBorder inputBorder(Color color, [double width = 1]) =>
        OutlineInputBorder(
          borderRadius: BorderRadius.circular(radius),
          borderSide: BorderSide(color: color, width: width),
        );

    final primaryButton = ElevatedButton.styleFrom(
      backgroundColor: colors.primary,
      foregroundColor: colors.onPrimary,
      elevation: 0,
      minimumSize: const Size(48, 52),
      padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 14),
      shape: shape(),
      textStyle: text.labelLarge,
      animationDuration: const Duration(milliseconds: 120),
    );

    return base.copyWith(
      textTheme: text,
      appBarTheme: AppBarTheme(
        backgroundColor: colors.surface,
        foregroundColor: colors.onSurface,
        surfaceTintColor: Colors.transparent,
        scrolledUnderElevation: 0,
        centerTitle: false,
        titleSpacing: 20,
        titleTextStyle: text.titleLarge,
        systemOverlayStyle: dark
            ? SystemUiOverlayStyle.light
            : SystemUiOverlayStyle.dark,
      ),
      floatingActionButtonTheme: FloatingActionButtonThemeData(
        elevation: 2,
        focusElevation: 2,
        hoverElevation: 3,
        highlightElevation: 2,
        backgroundColor: colors.primary,
        foregroundColor: colors.onPrimary,
        shape: shape(19),
      ),
      cardTheme: CardThemeData(
        color: colors.surfaceContainerLow,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: shape(
          panelRadius,
        ).copyWith(side: BorderSide(color: colors.outlineVariant)),
      ),
      dividerTheme: DividerThemeData(color: colors.outlineVariant, space: 1),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: colors.surfaceContainerLow,
        labelStyle: TextStyle(color: colors.onSurfaceVariant),
        hintStyle: TextStyle(color: colors.onSurfaceVariant),
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 16,
          vertical: 16,
        ),
        border: inputBorder(colors.outlineVariant),
        enabledBorder: inputBorder(colors.outlineVariant),
        focusedBorder: inputBorder(colors.primary, 1.5),
        errorBorder: inputBorder(colors.error),
        focusedErrorBorder: inputBorder(colors.error, 1.5),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(style: primaryButton),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          minimumSize: const Size(48, 52),
          shape: shape(),
          textStyle: text.labelLarge,
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          minimumSize: const Size(48, 48),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          foregroundColor: colors.onSurface,
          side: BorderSide(color: colors.outlineVariant),
          shape: shape(),
          textStyle: text.labelLarge,
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: colors.tertiary,
          minimumSize: const Size(48, 44),
          shape: shape(12),
        ),
      ),
      segmentedButtonTheme: SegmentedButtonThemeData(
        style: SegmentedButton.styleFrom(
          foregroundColor: colors.onSurfaceVariant,
          selectedForegroundColor: colors.onPrimaryContainer,
          selectedBackgroundColor: colors.primaryContainer,
          side: BorderSide(color: colors.outlineVariant),
          textStyle: text.labelMedium,
          shape: shape(12),
        ),
      ),
      navigationBarTheme: NavigationBarThemeData(
        height: 65,
        backgroundColor: colors.surfaceContainerLow,
        surfaceTintColor: Colors.transparent,
        indicatorColor: colors.primaryContainer,
        indicatorShape: shape(15),
        labelTextStyle: WidgetStateProperty.resolveWith(
          (states) => text.labelSmall?.copyWith(
            fontSize: 10,
            letterSpacing: 0,
            overflow: TextOverflow.ellipsis,
            fontWeight: FontWeight.w600,
            color: states.contains(WidgetState.selected)
                ? colors.tertiary
                : colors.onSurfaceVariant,
          ),
        ),
        iconTheme: WidgetStateProperty.resolveWith(
          (states) => IconThemeData(
            size: 22,
            color: states.contains(WidgetState.selected)
                ? colors.onPrimaryContainer
                : colors.onSurfaceVariant,
          ),
        ),
      ),
      tabBarTheme: TabBarThemeData(
        labelColor: colors.tertiary,
        unselectedLabelColor: colors.onSurfaceVariant,
        labelStyle: text.labelLarge,
        indicatorColor: colors.tertiary,
        dividerColor: colors.outlineVariant,
      ),
      snackBarTheme: SnackBarThemeData(
        backgroundColor: colors.inverseSurface,
        contentTextStyle: text.bodyMedium?.copyWith(
          color: colors.onInverseSurface,
        ),
        actionTextColor: colors.inversePrimary,
        behavior: SnackBarBehavior.floating,
        shape: shape(),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: colors.surfaceContainerLow,
        shape: shape(panelRadius),
      ),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: colors.surfaceContainerLow,
        surfaceTintColor: Colors.transparent,
        showDragHandle: true,
        clipBehavior: Clip.antiAlias,
        shape: const RoundedSuperellipseBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
        ),
      ),
      chipTheme: base.chipTheme.copyWith(
        backgroundColor: colors.surfaceContainerLow,
        selectedColor: colors.primaryContainer,
        side: BorderSide(color: colors.outlineVariant),
        labelStyle: text.labelMedium,
        shape: shape(12),
      ),
      progressIndicatorTheme: ProgressIndicatorThemeData(color: colors.primary),
      pageTransitionsTheme: const PageTransitionsTheme(
        builders: {
          TargetPlatform.android: PredictiveBackPageTransitionsBuilder(),
          TargetPlatform.iOS: CupertinoPageTransitionsBuilder(),
          TargetPlatform.macOS: CupertinoPageTransitionsBuilder(),
        },
      ),
    );
  }
}
