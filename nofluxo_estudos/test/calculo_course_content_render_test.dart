import 'dart:convert';
import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:nofluxo_estudos/ui/reader.dart';

// This exercises the production sanitizer/reader. It does not approximate the
// Flutter renderer in JavaScript or certify an authenticated native journey.
void main() {
  // O conteúdo de estudos (supabase/study-content) fica fora do repositório público;
  // sem ele estes testes são pulados.
  if (!Directory(
    '../supabase/study-content/calculo1-curso-20261019',
  ).existsSync()) {
    test(
      'calculo_course_content_render (conteúdo de estudos ausente)',
      () {},
      skip: 'conteúdo de estudos ausente',
    );
    return;
  }
  final root = Directory(
    Platform.environment['CALCULO_COURSE_PACKET'] ??
        '../supabase/study-content/calculo1-curso-20261019',
  );
  final blueprint = jsonDecode(
    File('${root.path}/course-blueprint.json').readAsStringSync(),
  );
  for (final unit in blueprint['units']) {
    for (final topic in unit['topics']) {
      final key = topic['key'] as String;
      test('Production reader preserves $key and all worked feedback', () {
        final raw = jsonDecode(
          File('${root.path}/topics/$key.json').readAsStringSync(),
        );
        expect(raw['topic_key'], key);
        expect(raw['questions'], hasLength(30));
        final parts = <String>[raw['theory']['body_markdown'] as String];
        for (final question in raw['questions']) {
          final payload = question['payload'];
          parts.add('## ${question['key']}\n\n${payload['stem']}');
          for (final option in payload['options']) {
            parts.add('${option['id']}. ${option['text']}');
          }
          parts.add('**Resolução:** ${payload['explanation']}');
          expect((payload['explanation'] as String).length, greaterThan(40));
          expect(payload['distractor_explanations'] as Map, hasLength(4));
          for (final entry
              in (payload['distractor_explanations'] as Map).entries) {
            parts.add('**Alternativa ${entry.key}:** ${entry.value}');
          }
        }
        final source = parts.join('\n\n');
        final cleaned = safeMarkdown(source);
        expect(cleaned, isNot(contains('NFMATHPLACEHOLDER')));
        expect(cleaned, isNot(contains('<script')));
        expect(cleaned, isNot(contains('<iframe')));
        final formulas = RegExp(
          r'\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|(?<!\\)\$[^\n$]+\$',
        ).allMatches(source);
        for (final formula in formulas) {
          expect(
            cleaned,
            contains(const HtmlEscape().convert(formula.group(0)!)),
          );
        }
        expect(formulas.length, greaterThan(30));
        final output = Platform.environment['CALCULO_COURSE_PREVIEW_DIR'];
        if (output != null) {
          Directory(output).createSync(recursive: true);
          final rendered = readerHtml(
            source,
            File('assets/mathjax/tex-svg-full.js').readAsStringSync(),
            background: '#ffffff',
            foreground: '#17202b',
            textScale: 1,
          ).replaceFirst('<head>', '<head><meta charset="utf-8">');
          File('$output/$key.html').writeAsStringSync(rendered);
        }
      });
    }
  }
}
