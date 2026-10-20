import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:nofluxo_estudos/data/app_version.dart';

void main() {
  test('telemetry version matches the pubspec marketing version', () {
    final line = File(
      'pubspec.yaml',
    ).readAsLinesSync().firstWhere((l) => l.startsWith('version:'));
    expect(line.split(':').last.trim().split('+').first, appVersion);
  });
}
