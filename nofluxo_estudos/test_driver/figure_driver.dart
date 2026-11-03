import 'dart:io';
import 'package:integration_test/integration_test_driver_extended.dart';

Future<void> main() => integrationDriver(
  onScreenshot: (name, bytes, [args]) async {
    final dir = Directory(
      Platform.environment['FIGURE_EVIDENCE_DIR'] ??
          '../output/perito-publication-20261103/native',
    );
    dir.createSync(recursive: true);
    await File('${dir.path}/$name.png').writeAsBytes(bytes);
    return true;
  },
);
