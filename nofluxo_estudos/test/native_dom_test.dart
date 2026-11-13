import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import '../integration_test/support/native_dom.dart';

void main() {
  test(
    'native JSON normalizes direct, iOS and extra-quoted Android objects',
    () {
      const object = {'svg': 2};
      for (final value in <Object>[
        object,
        jsonEncode(object),
        jsonEncode(jsonEncode(object)),
      ]) {
        expect(nativeDomCount(nativeDomObject(value)['svg']), 2);
      }
    },
  );
  test('native JSON rejects malformed, excessive quoting and nonobjects', () {
    for (final value in <Object?>[
      null,
      true,
      'bad-json',
      '[]',
      {1: 2},
      jsonEncode(jsonEncode(jsonEncode({'svg': 2}))),
    ]) {
      expect(() => nativeDomObject(value), throwsFormatException);
    }
  });
  test(
    'native DOM counts normalize WebKit doubles, integers and numeric strings',
    () {
      for (final value in <Object>[2, 2.0, '2', '2.0']) {
        expect(nativeDomCount(value), 2);
      }
      expect(nativeDomCount(0.0), 0);
    },
  );
  test(
    'native DOM counts reject malformed, fractional and nonfinite evidence',
    () {
      for (final value in <Object?>[
        null,
        true,
        'not-a-count',
        double.nan,
        double.infinity,
        'Infinity',
        1.5,
        '1.5',
        -1,
      ]) {
        expect(() => nativeDomCount(value), throwsFormatException);
      }
    },
  );
}
