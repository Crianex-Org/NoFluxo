import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/data/store.dart';
import 'package:nofluxo_estudos/ui/screens.dart';
import '../integration_test/support/reveal_account_sync.dart';

class _Auth extends AuthGateway {
  @override
  String get account => 'A';
  @override
  String get token => 'offline-test-token';
  @override
  String get email => 'A@example.test';
  @override
  Future<void> login(String email, String password) async {}
  @override
  Future<void> logout() async {}
}

class _SavedStudies extends StudyStore {
  _SavedStudies(super.db);
  final queued = <String, dynamic>{
    'owner': 'A',
    'event_id': 'preserved-event',
    'state': 'queued',
    'ack': null,
    'body': {'event_id': 'preserved-event', 'answer': true},
  };
  @override
  Future<List<Json>> studySummaries(
    String owner, {
    required bool exams,
  }) async => exams
      ? []
      : [
          for (var i = 0; i < 30; i++) {'id': 'saved-$i', 'mode': 'practice'},
        ];
  @override
  Future<int> pendingCount(String owner) async => 1;
  @override
  Future<List<Json>> pending(String owner) async => [queued];
  @override
  Future<void> record(
    String owner,
    String section,
    String code, {
    int durationMs = 0,
  }) async {}
}

void main() {
  sqfliteFfiInit();
  testWidgets(
    'cold resume reveals pending count below many cached studies without sending or grading',
    (tester) async {
      await tester.runAsync(() async {
        final db = await databaseFactoryFfi.openDatabase(inMemoryDatabasePath);
        final store = _SavedStudies(db);
        final auth = _Auth();
        var writes = 0;
        final client = MockClient((request) async {
          if (request.method != 'GET') writes++;
          throw http.ClientException('offline before bootstrap');
        });
        final c = StudyController(
          auth,
          StudyApi(Uri.parse('http://localhost:58430'), auth, client: client),
          store,
        );
        final before = jsonEncode(store.queued);
        try {
          await tester.pumpWidget(MaterialApp(home: AccountScreen(c: c)));
          await tester.pump();
          await tester.pump(const Duration(seconds: 1));
          await tester.scrollUntilVisible(
            find.byKey(const Key('saved-session-saved-0')),
            200,
          );
          expect(find.text('Prática salva'), findsWidgets);
          // Pumping the old finder cannot materialize the lazy sync tile.
          expect(find.text('1 atividade aguardando envio'), findsNothing);
          await revealAccountSync(tester);
          expect(
            find.text('1 atividade aguardando envio').hitTestable(),
            findsOneWidget,
          );
          expect(find.byKey(const Key('correct-answer-label')), findsNothing);
          expect(writes, 0);
          expect(jsonEncode(store.queued), before);
          expect(store.queued['ack'], isNull);
          expect(store.queued['state'], 'queued');
        } finally {
          await tester.pumpWidget(const SizedBox.shrink());
          c.dispose();
          auth.dispose();
          client.close();
          await store.close();
        }
      });
    },
  );
}
