import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nofluxo_estudos/ui/theme.dart';
import 'package:nofluxo_estudos/ui/web_tokens.g.dart';
import 'package:nofluxo_estudos/ui/reader.dart';

void main() {
  test(
    'both mobile themes consume the generated authoritative brand roles',
    () {
      for (final brightness in Brightness.values) {
        final theme = studyTheme(brightness);
        expect(
          theme.colorScheme.primary,
          NoFluxoWebTokens.color('primary', brightness),
        );
        expect(
          theme.scaffoldBackgroundColor,
          NoFluxoWebTokens.color('background', brightness),
        );
        expect(
          theme.colorScheme.surface,
          NoFluxoWebTokens.color('card', brightness),
        );
        expect(
          theme.colorScheme.onSurface,
          NoFluxoWebTokens.color('foreground', brightness),
        );
      }
    },
  );
  test(
    'embedded equation document retains security and removes page padding',
    () {
      final compact = readerHtml(
        r'\(x+1\)',
        '',
        background: '#fff',
        foreground: '#000',
        textScale: 1,
        embedded: true,
      );
      final page = readerHtml(
        r'\(x+1\)',
        '',
        background: '#fff',
        foreground: '#000',
        textScale: 1,
      );
      expect(compact, contains('padding:0px'));
      expect(page, contains('padding:24px'));
      expect(compact, contains('id="study-content"'));
      expect(compact, contains("connect-src 'none'"));
      expect(compact, isNot(contains('https://')));
    },
  );
}
