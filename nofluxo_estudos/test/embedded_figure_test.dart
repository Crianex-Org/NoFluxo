import 'dart:convert';
import 'dart:typed_data';
import 'package:flutter_test/flutter_test.dart';
import 'package:nofluxo_estudos/ui/reader.dart';

void main() {
  String png({int width = 32, int height = 24}) {
    final bytes = Uint8List(24);
    bytes.setAll(0, [137, 80, 78, 71, 13, 10, 26, 10]);
    ByteData.sublistView(bytes)
      ..setUint32(16, width)
      ..setUint32(20, height);
    return 'data:image/png;base64,${base64Encode(bytes)}';
  }

  test(
    'bounded PNG retains accessible description and intrinsic dimensions',
    () {
      final result = safeMarkdown('![Circuito original](${png()})');
      expect(result, contains('<img '));
      expect(result, contains('alt="Circuito original"'));
      expect(result, contains('width="32" height="24"'));
    },
  );
  test('remote, SVG, malformed, zero and oversized images remain blocked', () {
    for (final source in [
      'https://example.com/a.png',
      'file:///tmp/a.png',
      'data:image/svg+xml;base64,PHN2Zz4=',
      'data:image/png;base64,YmFk',
      png(width: 0),
      png(width: 5000),
      png(width: 4000, height: 4000),
    ]) {
      expect(safeMarkdown('![Figura]($source)'), isNot(contains('<img')));
    }
  });
  test('raw event handlers and styles are discarded from accepted image', () {
    final result = safeMarkdown(
      '<img src="${png()}" alt="original" onerror="alert(1)" style="position:fixed">',
    );
    expect(result, contains('<img '));
    expect(result, isNot(contains('onerror')));
    expect(result, isNot(contains('position:fixed')));
  });
}
