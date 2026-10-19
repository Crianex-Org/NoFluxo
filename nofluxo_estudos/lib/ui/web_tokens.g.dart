// GENERATED: python3 scripts/design/generate_flutter_tokens.py
// Website tokens are authoritative; mobile overrides live in theme.dart.
// Token SHA256: cb995d2f50c47715fd6e1b2ea08c613ff6b9f07acecb5ad625973899e82e7233
import 'package:flutter/material.dart';

abstract final class NoFluxoWebTokens {
  static const light = <String, List<double>>{
    'background': [255.0, 71.0, 99.0],
    'foreground': [260.0, 24.0, 10.0],
    'card': [0.0, 0.0, 100.0],
    'primary': [258.0, 77.0, 56.0],
    'primary-foreground': [0.0, 0.0, 100.0],
    'secondary': [258.0, 33.0, 96.0],
    'muted-foreground': [258.0, 12.0, 41.0],
    'border': [258.0, 35.0, 91.0],
    'border-strong': [258.0, 15.0, 58.0],
    'destructive': [0.0, 72.0, 45.0],
    'status-success': [142.0, 72.0, 26.0],
    'status-warning': [26.0, 90.0, 32.0],
    'status-danger': [0.0, 74.0, 40.0],
    'status-info': [221.0, 83.0, 40.0],
    'ai': [258.0, 63.0, 50.0],
    'ai-soft': [258.0, 100.0, 96.0],
    'accent': [258.0, 100.0, 96.0],
    'accent-foreground': [258.0, 63.0, 50.0],
    'ring': [258.0, 77.0, 56.0],
    'input': [258.0, 35.0, 91.0],
  };
  static const dark = <String, List<double>>{
    'background': [240.0, 12.0, 2.4],
    'foreground': [240.0, 6.0, 97.0],
    'card': [240.0, 11.0, 6.8],
    'primary': [270.0, 91.0, 62.0],
    'primary-foreground': [0.0, 0.0, 100.0],
    'secondary': [240.0, 8.0, 12.0],
    'muted-foreground': [240.0, 5.0, 56.0],
    'border': [240.0, 8.0, 16.0],
    'border-strong': [240.0, 8.0, 26.0],
    'destructive': [0.0, 72.0, 51.0],
    'status-success': [142.0, 69.0, 58.0],
    'status-warning': [38.0, 92.0, 50.0],
    'status-danger': [0.0, 91.0, 71.0],
    'status-info': [213.0, 94.0, 68.0],
    'ai': [267.0, 92.0, 78.0],
    'ai-soft': [268.0, 45.0, 16.0],
    'accent': [267.0, 42.0, 16.0],
    'accent-foreground': [267.0, 92.0, 88.0],
    'ring': [270.0, 91.0, 62.0],
    'input': [240.0, 9.0, 15.0],
  };

  static Color color(String role, Brightness brightness) {
    final values = brightness == Brightness.dark ? dark : light;
    final hsl = values[role];
    if (hsl == null) throw ArgumentError.value(role, 'role');
    return HSLColor.fromAHSL(1, hsl[0], hsl[1] / 100, hsl[2] / 100)
        .toColor();
  }
}
