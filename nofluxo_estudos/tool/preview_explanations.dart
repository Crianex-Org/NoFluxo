import 'package:flutter/widgets.dart';
import 'package:nofluxo_estudos/data/store.dart';
import '../integration_test/support/explanation_fixture.dart';

/// Local preview only: no login, network requests or production writes.
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final fixture = await ExplanationFixture.create(
    await StudyStore.open(path: ':memory:'),
  );
  runApp(fixture.app());
}
