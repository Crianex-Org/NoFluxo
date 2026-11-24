import 'package:flutter_test/flutter_test.dart';
import '../integration_test/support/public_question_answer.dart';

Map<String, dynamic> question(String format) => {
  'format': format,
  'stem': 'Synthetic public question',
  if (format != 'CE')
    'options': [
      for (final id in format.split(''))
        <String, dynamic>{'id': id, 'text': 'Public choice $id'},
    ],
};

void main() {
  test(
    'flat public CE exam slot chooses a boolean without a nested question',
    () {
      final examSlot = {
        'id': 'exam-slot',
        'position': 0,
        'item_id': 'item',
        'revision_id': 'revision',
        'answer': null,
        ...question('CE'),
      };
      expect(firstPublicAnswer(examSlot), true);
    },
  );

  for (final format in ['ABCD', 'ABCDE']) {
    test('flat public $format exam slot chooses its first actual option', () {
      final public = question(format);
      final options = public['options'] as List;
      public['options'] = options.reversed.toList();
      expect(
        firstPublicAnswer({'id': 'exam-slot', ...public}),
        format[format.length - 1],
      );
    });

    test('practice $format explicitly unwraps its public question', () {
      final public = question(format);
      final practiceSlot = <String, dynamic>{
        'id': 'practice-slot',
        'question': public,
      };
      expect(
        firstPublicAnswer(practiceSlot['question'] as Map<String, dynamic>),
        'A',
      );
      expect(() => firstPublicAnswer(practiceSlot), throwsFormatException);
    });
  }

  test('practice CE explicitly unwraps its public question', () {
    final slot = <String, dynamic>{
      'id': 'practice-slot',
      'question': question('CE'),
    };
    expect(firstPublicAnswer(slot['question'] as Map<String, dynamic>), true);
    expect(() => firstPublicAnswer(slot), throwsFormatException);
  });

  test('missing and unknown formats fail with a fixed non-content error', () {
    for (final public in <Map<String, dynamic>>[
      {},
      {'stem': 'Synthetic'},
      {'stem': 'Synthetic', 'format': null},
      {'stem': 'Synthetic', 'format': 'ABCDEF'},
      {'stem': 'Synthetic', 'format': 5},
      {'format': 'CE'},
      {'format': 'CE', 'stem': ''},
    ]) {
      expect(
        () => firstPublicAnswer(public),
        throwsA(
          isA<FormatException>().having(
            (e) => e.message,
            'message',
            'INVALID_PUBLIC_QUESTION',
          ),
        ),
      );
    }
  });

  test('missing, empty, wrong-count and malformed options are rejected', () {
    for (final value in <Object?>[
      null,
      true,
      'not-options',
      [],
      [null],
      [1],
      [
        {'id': 'A', 'text': 'Only one'},
      ],
    ]) {
      expect(
        () => firstPublicAnswer({...question('ABCD'), 'options': value}),
        throwsFormatException,
      );
    }
    for (final mutate in <void Function(List<Map<String, dynamic>>)>[
      (options) => options[0].remove('id'),
      (options) => options[0]['id'] = 'Z',
      (options) => options[0]['id'] = 'AA',
      (options) => options[0]['id'] = options[1]['id'],
      (options) => options[0].remove('text'),
      (options) => options[0]['text'] = true,
      (options) => options[0]['text'] = '',
    ]) {
      final public = question('ABCDE');
      mutate((public['options'] as List).cast<Map<String, dynamic>>());
      expect(() => firstPublicAnswer(public), throwsFormatException);
    }
  });

  test('grading keys and explanations are rejected instead of consulted', () {
    for (final field in [
      'correct',
      'correct_answer',
      'correct_option_id',
      'correct_boolean',
      'explanation',
      'distractor_explanations',
      'solution',
    ]) {
      expect(
        () => firstPublicAnswer({...question('ABCDE'), field: 'Never use'}),
        throwsFormatException,
      );
    }
  });

  test(
    'choosing a public answer does not mutate the question or its options',
    () {
      final public = question('ABCDE');
      final options = public['options'];
      expect(firstPublicAnswer(public), 'A');
      expect(public['options'], same(options));
      expect(public, question('ABCDE'));
    },
  );
}
