import 'dart:convert';
import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:nofluxo_estudos/ui/reader.dart';

void main() {
  // O conteúdo de estudos (supabase/study-content) fica fora do repositório público;
  // sem ele estes testes são pulados.
  if (!Directory(
    '../supabase/study-content/calculo1-unidade1-20261017',
  ).existsSync()) {
    test(
      'calculo_content_render (conteúdo de estudos ausente)',
      () {},
      skip: 'conteúdo de estudos ausente',
    );
    return;
  }
  for (var number = 1; number <= 6; number++) {
    final suffix = number.toString().padLeft(2, '0');
    test(
      'Topic $suffix preserves all questions and worked feedback in the production reader',
      () {
        final root = Directory(
          '../supabase/study-content/calculo1-unidade1-20261017',
        );
        final unit = jsonDecode(
          File('${root.path}/unit-01.json').readAsStringSync(),
        );
        final bank = jsonDecode(
          File('${root.path}/topic-$suffix.questions.json').readAsStringSync(),
        );
        expect(bank['questions'], hasLength(30));
        final parts = <String>[
          '# Cálculo 1 — unidade 1\nPrévia local de questões e feedback.',
          unit['topics'][number - 1]['theory']['payload']['body_markdown']
              as String,
        ];
        for (final q in bank['questions']) {
          final p = q['payload'];
          parts.add('## ${q['key']}\n${p['stem']}');
          for (final option in p['options']) {
            parts.add('${option['id']}. ${option['text']}');
          }
          parts.add('**Resolução:** ${p['explanation']}');
          expect((p['explanation'] as String).length, greaterThan(40));
          expect(p['distractor_explanations'] as Map, hasLength(4));
          for (final entry in (p['distractor_explanations'] as Map).entries) {
            parts.add('${entry.key}: ${entry.value}');
          }
        }
        final source = parts.join('\n\n');
        final cleaned = safeMarkdown(source);
        expect(cleaned, isNot(contains('NFMATHPLACEHOLDER')));
        expect(cleaned, isNot(contains('<script')));
        final formulas = RegExp(
          r'\$\$[\s\S]*?\$\$|\$[^\n$]+\$',
        ).allMatches(source);
        for (final formula in formulas) {
          expect(
            cleaned,
            contains(const HtmlEscape().convert(formula.group(0)!)),
          );
        }
        expect(formulas.length, greaterThan(100));
        final preview = Platform.environment['CALCULO_PREVIEW_DIR'];
        if (preview != null) {
          Directory(preview).createSync(recursive: true);
          final standalone = readerHtml(
            source,
            File('assets/mathjax/tex-svg-full.js').readAsStringSync(),
            background: '#ffffff',
            foreground: '#17202b',
            textScale: 1,
          ).replaceFirst('<head>', '<head><meta charset="utf-8">');
          File('$preview/topic-$suffix.html').writeAsStringSync(standalone);
        }
      },
    );
  }
}
