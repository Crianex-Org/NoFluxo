import 'dart:convert';
import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:nofluxo_estudos/data/explanation.dart';
import 'package:nofluxo_estudos/ui/reader.dart';

void main() {
  // O conteúdo de estudos (supabase/study-content) fica fora do repositório público;
  // sem ele estes testes são pulados.
  if (!Directory(
    '../supabase/study-content/calculo1-step-solutions-pilot-20261019',
  ).existsSync()) {
    test(
      'calculo_steps_pilot (conteúdo de estudos ausente)',
      () {},
      skip: 'conteúdo de estudos ausente',
    );
    return;
  }
  final packet =
      jsonDecode(
            File(
              '../supabase/study-content/calculo1-step-solutions-pilot-20261019/pilot.json',
            ).readAsStringSync(),
          )
          as Map<String, dynamic>;
  final items = packet['items'] as List;
  final source = <String, dynamic>{};
  for (final path in (packet['source_manifest_sha256'] as Map).keys) {
    for (final item in jsonDecode(
      File('../$path').readAsStringSync(),
    )['contents']) {
      source[item['revision_id']] = item;
    }
  }
  final output = Platform.environment['CALCULO_STEPS_RENDER_DIR'];
  final exported = <Map<String, dynamic>>[];
  test(
    'pilot contains exactly30 distinct revisions and one frozen explanation per question',
    () {
      expect(items, hasLength(30));
      expect(items.map((x) => x['revision_id']).toSet(), hasLength(30));
      expect(packet['status'], 'local-pilot-not-published');
    },
  );
  for (final raw in items) {
    final item = raw as Map<String, dynamic>;
    test(
      '${item['key']}: preserve question and wrong options; parse complete solution',
      () {
        final original = item['original_payload'] as Map<String, dynamic>;
        expect(original, equals(source[item['revision_id']]['payload']));
        final proposed = {
          ...original,
          'explanation': item['proposed_explanation'],
        };
        final changed = original.keys
            .where((key) => original[key] != proposed[key])
            .toList();
        expect(changed, ['explanation']);
        expect(
          proposed['distractor_explanations'],
          same(original['distractor_explanations']),
        );
        expect((original['distractor_explanations'] as Map), hasLength(4));
        final doc = ExplanationDocument.parse(
          item['proposed_explanation'] as String,
        );
        expect(doc.steps.length, inInclusiveRange(2, 4));
        expect(
          doc.steps
              .expand((step) => step.blocks)
              .where((block) => block.isConcept),
          hasLength(1),
        );
        for (var i = 0; i < doc.steps.length; i++) {
          final step = doc.steps[i];
          expect(step.blocks.first.isConcept, isFalse);
          expect(step.blocks.first.body, startsWith('### '));
          for (var j = 0; j < step.blocks.length; j++) {
            final block = step.blocks[j];
            expect(block.body.trim(), isNotEmpty);
            expect(block.body, isNot(contains(':::')));
            expect(block.body, isNot(contains('\n---\n')));
            final text = block.isConcept
                ? '### ${block.title}\n\n${block.body}'
                : block.body;
            final sanitized = safeMarkdown(text);
            expect(sanitized, isNot(contains('NFMATHPLACEHOLDER')));
            expect(sanitized, isNot(contains('<script')));
            // TeX spans must survive the real sanitizer, not a separate parser.
            for (final match in RegExp(
              r'\$\$[\s\S]*?\$\$|(?<!\\)\$[^\n$]+\$',
            ).allMatches(text)) {
              expect(
                sanitized,
                contains(const HtmlEscape().convert(match.group(0)!)),
              );
            }
            if (output != null) {
              Directory(output).createSync(recursive: true);
              for (final dark in [false, true]) {
                final name =
                    '${item['key']}-s${i + 1}-b$j-${dark ? 'dark' : 'light'}.html';
                File('$output/$name').writeAsStringSync(
                  readerHtml(
                    text,
                    '/* CALCULO_STEPS_BUNDLED_MATHJAX */',
                    background: dark ? '#18171c' : '#ffffff',
                    foreground: dark ? '#f5f1fa' : '#201c29',
                    textScale: dark ? 2 : 1,
                    panelBackground: block.isConcept
                        ? (dark ? '#302345' : '#f0eaff')
                        : null,
                    animateWriting: true,
                    revealWritingImmediately: true,
                  ).replaceFirst('<head>', '<head><meta charset="utf-8">'),
                );
                exported.add({
                  'question': item['key'],
                  'step': i + 1,
                  'block': j,
                  'concept': block.isConcept,
                  'dark': dark,
                  'file': name,
                  'source': text,
                });
              }
            }
          }
        }
      },
    );
  }
  tearDownAll(() {
    if (output != null) {
      File('$output/index.json').writeAsStringSync(jsonEncode(exported));
    }
  });
}
