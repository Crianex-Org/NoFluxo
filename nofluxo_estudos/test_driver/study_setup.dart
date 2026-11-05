import 'dart:io';
import 'package:integration_test/integration_test_driver_extended.dart';

Future<void> main() async {
  final root = Directory(
    Platform.environment['ONBOARDING_EVIDENCE_DIR'] ??
        '/private/tmp/nofluxo-first-login-native',
  );
  await root.create(recursive: true);
  await integrationDriver(
    onScreenshot: (name, bytes, [args]) async {
      if (!RegExp(r'^[a-z0-9-]+$').hasMatch(name)) return false;
      await File('${root.path}/$name.png').writeAsBytes(bytes);
      return true;
    },
  );
}
