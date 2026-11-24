import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:nofluxo_estudos/data/comment_filter.dart';
import 'package:nofluxo_estudos/data/comment_filter.g.dart';

void main() {
  final copy =
      jsonDecode(File('test/comment_filter_vectors.g.json').readAsStringSync())
          as Map<String, dynamic>;
  final vectors = (copy['vectors'] as List).cast<Map<String, dynamic>>();

  test('the generated tables and the vectors come from the same lexicon', () {
    expect(copy['lexicon_sha256'], kCommentFilterSha256);
    expect(copy['lexicon_version'], kCommentFilterVersion);
    expect(
      RegExp(
        r'^// Lexicon SHA256: ' + kCommentFilterSha256 + r'$',
        multiLine: true,
      ).hasMatch(File('lib/data/comment_filter.g.dart').readAsStringSync()),
      isTrue,
    );
    expect(vectors.length, greaterThan(150));
  });

  test('every golden vector gives the server verdict and tokens', () {
    final failures = <String>[];
    for (final v in vectors) {
      final got = checkComment(v['input'] as String);
      final tokens = (v['tokens'] as List).cast<String>();
      if (got.verdict.name != v['verdict'] ||
          got.tokens.join('\u0000') != tokens.join('\u0000')) {
        failures.add(
          '${jsonEncode(v['input'])}: expected ${v['verdict']} $tokens, '
          'got ${got.verdict.name} ${got.tokens}',
        );
      }
    }
    expect(failures, isEmpty, reason: failures.join('\n'));
  });

  test('normalization steps on the generated tables', () {
    expect(stageA('\uFF50\uFF55\uFF54\uFF41\u{1D429}'), 'putap');
    expect(stageA('p\u200Bu\u3164t\u00ADa'), 'puta');
    expect(stageA('pu\u0301ta'), 'p\u00fata');
    expect(plainText('P\u00daT\u0410'), 'puta');
    expect(plainText('p\u0443\u00e7'), 'pyc');
    expect(tokenize('p u t a'), ['puta']);
    expect(tokenize('a, b, c'), ['a', 'b', 'c']);
    expect(tokenForms('p0rr@!'), ['porai', 'pora', 'por']);
  });
}
