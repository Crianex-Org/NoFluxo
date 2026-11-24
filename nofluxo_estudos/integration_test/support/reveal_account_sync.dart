import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nofluxo_estudos/ui/screens.dart';
import 'package:nofluxo_estudos/ui/common.dart';

/// Reveals the existing sync control even when saved studies fill the account
/// page. Waiting for text alone cannot build a lazy child below those studies.
Future<void> revealAccountSync(WidgetTester tester) async {
  final account = find.byType(AccountScreen);
  expect(account, findsOneWidget);
  final loading = find.descendant(
    of: account,
    matching: find.byType(StudyLoadingShape),
  );
  for (var i = 0; i < 120 && loading.evaluate().isNotEmpty; i++) {
    await tester.pump(const Duration(milliseconds: 100));
  }
  expect(
    loading,
    findsNothing,
    reason: 'Saved studies must finish loading locally',
  );
  final sync = find.byKey(const Key('manual-sync'));
  final scrollable = find.descendant(
    of: account,
    matching: find.byType(Scrollable),
  );
  expect(scrollable, findsOneWidget);
  await tester.scrollUntilVisible(
    sync,
    400,
    scrollable: scrollable,
    maxScrolls: 100,
  );
  await Scrollable.ensureVisible(tester.element(sync), alignment: .8);
  await tester.pump();
  expect(sync.hitTestable(), findsOneWidget);
}
