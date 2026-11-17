import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/ui/common.dart';

void main() {
  testWidgets('resume replaces a read suspended in the background', (t) async {
    final signal = ValueNotifier(0);
    final suspended = Completer<Json>();
    var future = suspended.future;
    var retries = 0;
    await t.pumpWidget(
      MaterialApp(
        home: StudyRecovery(
          notifier: signal,
          child: StatefulBuilder(
            builder: (context, setState) => LoadView(
              future: future,
              retry: () => setState(() {
                retries++;
                future = Future.value({'ok': true});
              }),
              builder: (_) => const Text('Resumed content'),
            ),
          ),
        ),
      ),
    );
    await t.pump();
    signal.value++;
    await t.pumpAndSettle();
    expect(retries, 1);
    expect(find.text('Resumed content'), findsOneWidget);
    // The old request cannot replace the fresh page when it eventually fails.
    suspended.completeError(const ApiFailure(0, 'TIMEOUT'));
    await t.pumpAndSettle();
    expect(find.text('Resumed content'), findsOneWidget);
    expect(find.text('Vamos tentar de novo'), findsNothing);
    await t.pumpWidget(const SizedBox.shrink());
    signal.dispose();
  });
  testWidgets('failed page retries on resume; loaded page stays visible', (
    t,
  ) async {
    final signal = ValueNotifier(0);
    var retries = 0;
    late StateSetter update;
    final initial = Completer<Json>();
    var future = initial.future;
    await t.pumpWidget(
      MaterialApp(
        home: StudyRecovery(
          notifier: signal,
          child: StatefulBuilder(
            builder: (context, setState) {
              update = setState;
              return LoadView(
                future: future,
                retry: () => update(() {
                  retries++;
                  future = Future.value({'ok': true});
                }),
                builder: (_) => const Text('Recovered page'),
              );
            },
          ),
        ),
      ),
    );
    initial.completeError(const ApiFailure(401, 'EXPIRED'));
    await t.pumpAndSettle();
    expect(find.text('Sua sessão expirou. Entre novamente.'), findsOneWidget);
    signal.value++;
    await t.pumpAndSettle();
    expect(retries, 1);
    expect(find.text('Recovered page'), findsOneWidget);
    signal.value++;
    await t.pumpAndSettle();
    expect(retries, 1);
    expect(find.text('Recovered page'), findsOneWidget);
    await t.pumpWidget(const SizedBox.shrink());
    signal.dispose();
  });
}
