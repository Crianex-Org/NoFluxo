import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/data/store.dart';
import 'package:nofluxo_estudos/ui/common.dart';
import 'package:nofluxo_estudos/ui/community.dart';
import 'package:nofluxo_estudos/ui/reader.dart';
import 'package:nofluxo_estudos/ui/theme.dart';

class ExamReviewAuth extends AuthGateway {
  String? user = 'A';
  @override
  String? get account => user;
  @override
  String? get token => user == null ? null : 'review-token-$user';
  @override
  String? get email => user == null ? null : '$user@example.test';
  void change(String? next) {
    user = next;
    notifyListeners();
  }

  @override
  Future<void> login(String email, String password) async => change('A');
  @override
  Future<void> logout() async => change(null);
}

Json copyJson(Json value) => jsonDecode(jsonEncode(value)) as Json;

class ExamReviewMemoryStore extends StudyStore {
  ExamReviewMemoryStore(super.db);
  // Preferences stay in memory like the rest of this fake.
  final prefsByOwner = <String, Json>{};
  @override
  Future<Json?> prefs(String owner) async => prefsByOwner[owner];
  @override
  Future<void> setPrefs(String owner, Json value) async {
    prefsByOwner[owner] = value;
  }

  final cacheValues = <String, Json>{};
  final operations = <Json>[];
  Completer<Json?>? delayedSlot;
  @override
  Future<void> cache(String owner, String key, Json value) async {
    cacheValues['$owner/$key'] = copyJson(value);
  }

  @override
  Future<Json?> cached(String owner, String key) async {
    final value = cacheValues['$owner/$key'];
    return value == null ? null : copyJson(value);
  }

  @override
  Future<Json?> forSlot(String owner, String slot) async {
    if (owner == 'A' && delayedSlot != null) return delayedSlot!.future;
    final rows = operations.where(
      (r) => r['owner'] == owner && r['slot_id'] == slot,
    );
    return rows.isEmpty ? null : copyJson(rows.last);
  }

  @override
  Future<Map<String, List<Json>>> examOperations(
    String owner,
    List<String> slots,
  ) async {
    if (owner == 'A' && delayedSlot != null) await delayedSlot!.future;
    return {
      for (final slot in slots)
        slot: operations
            .where((r) => r['owner'] == owner && r['slot_id'] == slot)
            .map(copyJson)
            .toList(),
    };
  }

  @override
  Future<Json?> forEvent(String owner, String event) async {
    final rows = operations.where(
      (r) => r['owner'] == owner && r['event_id'] == event,
    );
    return rows.isEmpty ? null : copyJson(rows.single);
  }

  @override
  Future<Json> enqueue(
    String owner,
    String kind,
    Json body, {
    String? slot,
  }) async {
    final row = <String, dynamic>{
      'owner': owner,
      'kind': kind,
      'event_id': body['event_id'],
      'slot_id': slot,
      'body': copyJson(body),
      'state': 'queued',
      'ack': null,
    };
    operations.add(row);
    return copyJson(row);
  }

  @override
  Future<List<Json>> pending(String owner) async => operations
      .where((r) => r['owner'] == owner && r['state'] == 'queued')
      .map(copyJson)
      .toList();
  @override
  Future<void> acknowledge(
    String owner,
    String event,
    Json ack, {
    String? expectedAckEventId,
  }) async {
    if (ack['event_id'] != (expectedAckEventId ?? event)) {
      throw StateError('ACK_MISMATCH');
    }
    final row = operations.singleWhere(
      (r) => r['owner'] == owner && r['event_id'] == event,
    );
    row['state'] = 'acked';
    row['ack'] = copyJson(ack);
  }

  @override
  Future<void> reject(String owner, String event, String code) async {
    final row = operations.singleWhere(
      (r) => r['owner'] == owner && r['event_id'] == event,
    );
    row['state'] = 'rejected';
    row['ack'] = {'code': code};
  }

  @override
  Future<void> record(
    String owner,
    String section,
    String code, {
    int durationMs = 0,
  }) async {}
  @override
  Future<void> freezeTelemetry(String owner, String platform) async {}
  @override
  Future<List<Json>> telemetry(String owner) async => [];
}

Json paper({Object? answer, String? event, bool finished = false}) => {
  'id': 'paper',
  'subject_id': 'subject',
  'label': 'Controlled exam',
  'server_now': DateTime.now().toUtc().toIso8601String(),
  'deadline': DateTime.now()
      .toUtc()
      .add(const Duration(hours: 1))
      .toIso8601String(),
  'score': finished ? {'correct': 0, 'total': 1, 'unanswered': 1} : null,
  'slots': [
    <String, dynamic>{
      'id': 'slot',
      'item_id': 'item',
      'stem': 'Controlled question A',
      'format': 'CE',
      'answer': answer,
      'event_id': event,
      if (finished) ...{
        'correct': false,
        'correct_answer': true,
        'explanation': 'Server-only explanation',
      },
    },
  ],
};

http.Response response(Json value, [int status = 200]) =>
    http.Response(jsonEncode(value), status);
http.Response telemetryAck(http.Request request) {
  final body = jsonDecode(request.body);
  return response({
    'accepted': true,
    'device_id': body['device_id'],
    'sequence': body['sequence'],
  });
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  sqfliteFfiInit();
  late Directory directory;
  late StudyStore store;
  late ExamReviewAuth auth;
  StudyController? controller;
  setUp(() async {
    directory = await Directory.systemTemp.createTemp('nofluxo-exam-review-');
    store = await StudyStore.open(
      factory: databaseFactoryFfi,
      path: '${directory.path}/study.db',
    );
    auth = ExamReviewAuth();
  });
  tearDown(() async {
    controller?.dispose();
    controller = null;
    auth.dispose();
    await store.close();
    await directory.delete(recursive: true);
  });
  StudyController makeController(http.Client client, [StudyStore? useStore]) {
    return controller = StudyController(
      auth,
      StudyApi(Uri.parse('http://localhost:58430'), auth, client: client),
      useStore ?? store,
    );
  }

  Future<void> mount(WidgetTester tester, StudyController c) async {
    tester.view.physicalSize = const Size(1200, 2600);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(() async => tester.pumpWidget(const SizedBox.shrink()));
    await tester.pumpWidget(
      MaterialApp(
        home: ExamScreen(c: c, id: 'paper'),
      ),
    );
    await tester.pump();
    await tester.pump();
    await tester.pump();
  }

  Future<void> disposeWidget(WidgetTester tester) async {
    await tester.pumpWidget(const SizedBox.shrink());
    controller?.dispose();
    controller = null;
  }

  test('terminal R TeX survives beside literal Brazilian monetary amounts', () {
    final html = safeMarkdown(
      r'Custa R$30 mil ou R$ -2; circuito $V=IR$ e campo $R$.',
    );
    expect(html, contains(r'$V=IR$'));
    expect(html, contains(r'$R$'));
    expect(html, contains(r'R<span class="tex2jax_ignore">$</span>30 mil'));
    expect(html, contains(r'R<span class="tex2jax_ignore">$</span> -2'));
    expect(html, isNot(contains('NFBRLCURRENCYEND')));
  });

  test('SQLite upgrade preserves receipts and indexes existing saved sessions', () async {
    await store.close();
    final path = '${directory.path}/legacy.db';
    final old = await databaseFactoryFfi.openDatabase(
      path,
      options: OpenDatabaseOptions(
        version: 1,
        onCreate: (db, _) async {
          await db.execute(
            'CREATE TABLE cache(owner TEXT NOT NULL,key TEXT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(owner,key))',
          );
          await db.execute(
            'CREATE TABLE operations(seq INTEGER PRIMARY KEY AUTOINCREMENT,owner TEXT NOT NULL,event_id TEXT NOT NULL,kind TEXT NOT NULL,slot_id TEXT,body TEXT NOT NULL,state TEXT NOT NULL,ack TEXT,UNIQUE(owner,event_id),UNIQUE(owner,slot_id))',
          );
          await db.execute(
            'CREATE TABLE meta(key TEXT PRIMARY KEY,value TEXT NOT NULL)',
          );
          await db.execute(
            'CREATE TABLE counters(owner TEXT NOT NULL,day TEXT NOT NULL,section TEXT NOT NULL,code TEXT NOT NULL,count INTEGER NOT NULL,total INTEGER NOT NULL,max INTEGER NOT NULL,PRIMARY KEY(owner,day,section,code))',
          );
          await db.execute(
            'CREATE TABLE telemetry(owner TEXT NOT NULL,sequence INTEGER NOT NULL,body TEXT NOT NULL,PRIMARY KEY(owner,sequence))',
          );
        },
      ),
    );
    final previousAck = {
      'event_id': 'prior',
      'correct': true,
      'explanation': 'Immutable correction',
    };
    await old.insert('operations', {
      'seq': 7,
      'owner': 'A',
      'event_id': 'prior',
      'kind': 'attempt',
      'slot_id': 'practice',
      'body': jsonEncode({'event_id': 'prior', 'answer': true}),
      'state': 'acked',
      'ack': jsonEncode(previousAck),
    });
    await old.insert('operations', {
      'seq': 9,
      'owner': 'A',
      'event_id': 'pending',
      'kind': 'attempt',
      'slot_id': 'pending-practice',
      'body': jsonEncode({'event_id': 'pending', 'answer': false}),
      'state': 'queued',
      'ack': null,
    });
    await old.insert('cache', {
      'owner': 'A',
      'key': 'session/old',
      'body':
          '{"id":"old","subject_id":"subject","topic_revision_id":"topic","mode":"practice","slots":[{"id":"unanswered"}]}',
    });
    await old.insert('cache', {
      'owner': 'B',
      'key': 'session/old',
      'body': '{"id":"B-only"}',
    });
    await old.insert('meta', {'key': 'device', 'value': 'stable-device'});
    await old.insert('meta', {'key': 'sequence/A', 'value': '6'});
    await old.insert('meta', {'key': 'dropped/A', 'value': '3'});
    await old.insert('telemetry', {
      'owner': 'A',
      'sequence': 5,
      'body': '{"sequence":5,"device_id":"stable-device"}',
    });
    await old.insert('counters', {
      'owner': 'A',
      'day': '2026-10-14',
      'section': 'practice',
      'code': 'render',
      'count': 2,
      'total': 10,
      'max': 6,
    });
    final before = <String, List<Map<String, Object?>>>{};
    for (final table in [
      'operations',
      'cache',
      'meta',
      'telemetry',
      'counters',
    ]) {
      before[table] = await old.query(table);
    }
    await old.close();
    store = await StudyStore.open(factory: databaseFactoryFfi, path: path);
    for (final entry in before.entries) {
      expect(
        await store.db.query(entry.key),
        entry.value,
        reason: '${entry.key} must survive upgrade unchanged',
      );
    }
    expect((await store.forSlot('A', 'practice'))!['ack'], previousAck);
    expect(await store.device(), 'stable-device');
    expect((await store.cached('B', 'session/old'))!['id'], 'B-only');
    expect(await store.sessionKeys('A', 'subject', 'topic', 'practice'), [
      'session/old',
    ]);
    expect(
      await store.sessionKeys('B', 'subject', 'topic', 'practice'),
      isEmpty,
    );
    expect(await store.pendingCount('A'), 1);
    expect(await store.attemptedSlots('A', ['practice', 'unanswered']), {
      'practice',
    });
    expect((await store.studySummaries('A', exams: false)).single['id'], 'old');
    await store.enqueue('A', 'attempt', {
      'event_id': 'latest',
      'answer': true,
    }, slot: 'unanswered');
    expect(
      await store.sessionKeys('A', 'subject', 'topic', 'practice'),
      isEmpty,
    );

    await expectLater(
      store.enqueue('A', 'attempt', {
        'event_id': 'alternative',
        'answer': false,
      }, slot: 'practice'),
      throwsStateError,
    );
    final first = await store.enqueue('A', 'exam', {
      'event_id': 'exam-first',
      'answer': true,
    }, slot: 'exam-slot');
    final second = await store.enqueue('A', 'exam', {
      'event_id': 'exam-second',
      'answer': null,
      'expected_event_id': 'exam-first',
    }, slot: 'exam-slot');
    expect(first['seq'], greaterThan(9));
    expect(second['seq'], greaterThan(first['seq'] as int));
    expect((await store.forSlot('A', 'exam-slot'))!['body']['answer'], isNull);
    expect((await store.pending('A')).map((r) => r['event_id']), [
      'pending',
      'latest',
      'exam-first',
      'exam-second',
    ]);
  });

  test(
    'lost ACK followed by offline edit and clear survives reopen and replays CAS chain exactly once',
    () async {
      bool online = true, loseFirstAck = true;
      String? serverEvent;
      Object? serverAnswer;
      final accepted = <String, Json>{};
      final received = <Json>[];
      final client = MockClient((request) async {
        if (!request.url.path.endsWith('/answers')) {
          return telemetryAck(request);
        }
        final body = jsonDecode(request.body) as Json;
        received.add(copyJson(body));
        if (!online) throw http.ClientException('controlled outage');
        final replay = accepted[body['event_id']];
        if (replay != null) return response(replay);
        if (body['expected_event_id'] != serverEvent) {
          return response({'code': 'EXAM_ANSWER_CONFLICT'}, 409);
        }
        serverEvent = body['event_id'];
        serverAnswer = body['answer'];
        final ack = {
          'event_id': serverEvent,
          'accepted': true,
          'replayed': false,
        };
        accepted[serverEvent!] = ack;
        if (loseFirstAck) {
          loseFirstAck = false;
          online = false;
          throw http.ClientException('ACK lost after server acceptance');
        }
        return response(ack);
      });
      final c = makeController(client);
      final one = await c.answerExam({'id': 'paper'}, {'id': 'slot'}, true);
      await c.syncAnswers();
      final two = await c.answerExam({'id': 'paper'}, {'id': 'slot'}, false);
      final three = await c.answerExam({'id': 'paper'}, {'id': 'slot'}, null);
      await c.syncAnswers();
      expect(one['state'], 'queued');
      expect(two['body']['expected_event_id'], one['event_id']);
      expect(three['body']['expected_event_id'], two['event_id']);
      final pendingBodies = (await store.pending(
        'A',
      )).map((r) => jsonEncode(r['body'])).toList();
      c.dispose();
      controller = null;
      await store.close();
      store = await StudyStore.open(
        factory: databaseFactoryFfi,
        path: '${directory.path}/study.db',
      );
      expect(
        (await store.pending('A')).map((r) => jsonEncode(r['body'])),
        pendingBodies,
      );
      online = true;
      final resumed = makeController(client);
      await resumed.sync();
      expect(await store.pending('A'), isEmpty);
      expect(accepted.length, 3);
      expect(serverEvent, three['event_id']);
      expect(serverAnswer, isNull);
      expect(
        (await store.forSlot('A', 'slot'))!['event_id'],
        three['event_id'],
      );
      final after = (await store.db.query(
        'operations',
      )).map((r) => r['body']).toList();
      expect(after, pendingBodies);
      expect(received.takeLast(3).map((b) => b['event_id']), [
        one['event_id'],
        two['event_id'],
        three['event_id'],
      ]);
    },
  );

  test(
    'newer remote event wins CAS base over old locally ACKed equal choice',
    () async {
      final old = await store.enqueue('A', 'exam', {
        'event_id': 'old',
        'session_id': 'paper',
        'slot_id': 'slot',
        'answer': true,
      }, slot: 'slot');
      await store.acknowledge('A', old['event_id'], {
        'event_id': 'old',
        'accepted': true,
      });
      Json? sent;
      final c = makeController(
        MockClient((request) async {
          if (!request.url.path.endsWith('/answers')) {
            return telemetryAck(request);
          }
          sent = jsonDecode(request.body) as Json;
          return response({'event_id': sent!['event_id'], 'accepted': true});
        }),
      );
      final row = await c.answerExam(
        {'id': 'paper'},
        {'id': 'slot', 'event_id': 'remote-new'},
        true,
      );
      expect(row['state'], 'queued');
      await c.syncAnswers();
      expect(sent!['expected_event_id'], 'remote-new');
      expect((await store.forEvent('A', row['event_id']))!['state'], 'acked');
      expect(row['event_id'], isNot('old'));
    },
  );

  testWidgets('a freshly prepared exam opens without a duplicate GET', (
    tester,
  ) async {
    final memory = ExamReviewMemoryStore(store.db);
    var requests = 0;
    final c = makeController(
      MockClient((_) async {
        requests++;
        return response(paper());
      }),
      memory,
    );
    await tester.pumpWidget(
      MaterialApp(
        home: ExamScreen(c: c, id: 'paper', prepared: paper()),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Controlled question A'), findsOneWidget);
    expect(requests, 0);
    await disposeWidget(tester);
  });

  testWidgets('exam advances locally and finish waits for the answer receipt', (
    tester,
  ) async {
    final memory = ExamReviewMemoryStore(store.db);
    final held = Completer<http.Response>();
    Json? submitted;
    var finished = false;
    final c = makeController(
      MockClient((request) async {
        if (request.method == 'GET') return response(paper());
        if (request.url.path.endsWith('/answers')) {
          submitted = jsonDecode(request.body) as Json;
          return held.future;
        }
        if (request.url.path.endsWith('/finish')) {
          finished = true;
          return response(
            paper(answer: true, event: submitted!['event_id'], finished: true),
          );
        }
        return telemetryAck(request);
      }),
      memory,
    );
    await mount(tester, c);
    await tester.tap(find.byKey(const Key('exam-answer-true')));
    await tester.pump();
    await tester.tap(find.byKey(const Key('exam-confirm')));
    await tester.pumpAndSettle();
    expect(find.text('Você chegou ao fim'), findsOneWidget);
    expect(memory.operations.single['state'], 'queued');
    await tester.tap(find.byKey(const Key('exam-finish')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Encerrar').last);
    await tester.pump();
    expect(finished, isFalse);
    held.complete(
      response({'event_id': submitted!['event_id'], 'accepted': true}),
    );
    await tester.pumpAndSettle();
    expect(finished, isTrue);
    expect(memory.operations.single['state'], 'acked');
    expect(find.byKey(const ValueKey('exam-paper-true')), findsOneWidget);
    await disposeWidget(tester);
  });

  testWidgets(
    'rejected edit after offline reload restores server choice rather than cached optimistic choice',
    (tester) async {
      final memory = ExamReviewMemoryStore(store.db);
      await memory.cache(
        'A',
        'exams/paper',
        paper(answer: true, event: 'server'),
      );
      memory.operations.add({
        'owner': 'A',
        'kind': 'exam',
        'slot_id': 'slot',
        'event_id': 'edit',
        'state': 'queued',
        'body': {'event_id': 'edit', 'answer': false},
        'ack': null,
      });
      final c = makeController(
        MockClient(
          (_) async => throw http.ClientException('controlled outage'),
        ),
        memory,
      );
      await mount(tester, c);
      expect(
        tester
            .widget<AnswerChoice>(find.byKey(const Key('exam-answer-false')))
            .selected,
        isTrue,
      );
      memory.operations.single['state'] = 'rejected';
      memory.operations.single['ack'] = {'code': 'EXAM_ANSWER_CONFLICT'};
      final refresh = tester.widget<TextButton>(
        find.widgetWithText(TextButton, 'Atualizar prazo / retomar'),
      );
      refresh.onPressed!();
      await tester.pump();
      await tester.pump();
      await tester.pump();
      expect(
        tester
            .widget<AnswerChoice>(find.byKey(const Key('exam-answer-true')))
            .selected,
        isTrue,
        reason:
            'Rejected local edit must not replace previously confirmed server choice',
      );
      expect(
        tester
            .widget<AnswerChoice>(find.byKey(const Key('exam-answer-false')))
            .selected,
        isFalse,
      );
      await disposeWidget(tester);
    },
  );

  for (final (size, scale, still) in [
    (const Size(402, 874), 1.0, false),
    (const Size(320, 640), 2.0, true),
  ]) {
    testWidgets('exam header folds, index jumps and keeps the clock '
        '(${size.width}pt, ${scale}x, reduce motion $still)', (tester) async {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final sections = ['basic', 'complementary', 'specific'];
      final many = paper()
        ..['slots'] = [
          for (var i = 0; i < 30; i++)
            <String, dynamic>{
              'id': 'slot-$i',
              'item_id': 'item-$i',
              'section': sections[i ~/ 10],
              'stem': 'Questão controlada $i',
              'format': 'CE',
              'answer': i < 3 ? true : null,
              'event_id': i < 3 ? 'e$i' : null,
            },
        ];
      final c = makeController(
        MockClient((request) async {
          if (request.method == 'GET') return response(many);
          throw http.ClientException('controlled outage');
        }),
      );
      await tester.pumpWidget(
        MaterialApp(
          theme: studyTheme(Brightness.light),
          home: MediaQuery(
            data: MediaQueryData(
              size: size,
              textScaler: TextScaler.linear(scale),
              disableAnimations: still,
            ),
            child: ExamScreen(c: c, id: 'paper'),
          ),
        ),
      );
      // The load reads the real local store per slot: let real time pass.
      for (
        var i = 0;
        i < 40 && find.byKey(const Key('exam-clock')).evaluate().isEmpty;
        i++
      ) {
        await tester.runAsync(
          () => Future<void>.delayed(const Duration(milliseconds: 50)),
        );
        await tester.pump(const Duration(milliseconds: 50));
      }
      expect(tester.takeException(), isNull);
      expect(find.byKey(const Key('exam-clock')), findsOneWidget);
      expect(find.text('3 respondidas · 27 em branco'), findsOneWidget);
      double offset() => tester
          .state<ScrollableState>(find.byType(Scrollable).first)
          .position
          .pixels;
      expect(offset(), 0);
      await tester.tap(find.byKey(const Key('exam-index')));
      await tester.pump(const Duration(milliseconds: 600));
      expect(find.text('Conhecimentos básicos'), findsWidgets);
      await tester.scrollUntilVisible(
        find.byKey(const Key('exam-jump-12')),
        120,
        scrollable: find.byType(Scrollable).last,
      );
      await tester.pump(const Duration(milliseconds: 300));
      await tester.tap(find.byKey(const Key('exam-jump-12')));
      // Frame by frame: the fold starts on the frame after the jump.
      for (var k = 0; k < 10; k++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      expect(find.text('Questão 13 de 30'), findsOneWidget);
      // The index sheet may still be closing; the chip is among them.
      expect(find.text('Conhecimentos complementares'), findsWidgets);
      // Moving folds the header: the clock stays, pinned at the top.
      expect(offset(), greaterThan(0));
      expect(find.byKey(const Key('exam-clock')), findsOneWidget);
      expect(
        tester.getTopLeft(find.byKey(const Key('exam-clock'))).dy,
        lessThan(80),
      );
      expect(tester.takeException(), isNull);
      await disposeWidget(tester);
    });
  }

  for (final (size, scale) in [
    (const Size(402, 874), 1.0),
    (const Size(320, 640), 2.0),
  ]) {
    testWidgets('result shows hero, sections and filters the review '
        '(${size.width}pt, ${scale}x)', (tester) async {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final done = paper()
        ..['score'] = {
          'correct': 1,
          'total': 3,
          'unanswered': 1,
          'weighted_score': 2,
          'max_score': 6,
          'objective_minima_met': false,
          'sections': [
            {
              'id': 'basic',
              'correct': 1,
              'wrong': 1,
              'unanswered': 1,
              'score': 0,
              'max_score': 3,
              'minimum': 1,
              'minimum_met': false,
            },
          ],
        }
        ..['slots'] = [
          for (final (i, answer, correct) in [
            (0, true, true),
            (1, false, false),
            (2, null, false),
          ])
            <String, dynamic>{
              'id': 'slot-$i',
              'item_id': 'item-$i',
              'stem': 'Questão de resultado $i',
              'format': 'CE',
              'answer': answer,
              'correct': correct,
              'correct_answer': true,
              'explanation': 'Explicação $i',
            },
        ];
      final c = makeController(
        MockClient((request) async {
          if (request.method == 'GET') return response(done);
          throw http.ClientException('controlled outage');
        }),
      );
      await tester.pumpWidget(
        MaterialApp(
          theme: studyTheme(Brightness.light),
          home: MediaQuery(
            data: MediaQueryData(
              size: size,
              textScaler: TextScaler.linear(scale),
              disableAnimations: true,
            ),
            child: ExamScreen(c: c, id: 'paper'),
          ),
        ),
      );
      for (
        var i = 0;
        i < 40 && find.text('1/3 acertos').evaluate().isEmpty;
        i++
      ) {
        await tester.runAsync(
          () => Future<void>.delayed(const Duration(milliseconds: 50)),
        );
        await tester.pump(const Duration(milliseconds: 50));
      }
      expect(tester.takeException(), isNull);
      expect(find.text('1/3 acertos'), findsOneWidget);
      expect(find.text('1 erros'), findsOneWidget);
      expect(find.text('1 omissões'), findsOneWidget);
      expect(find.text('Mínimos ainda não atingidos'), findsOneWidget);
      // The three hero tiles share one height whatever their text wraps to.
      final heights = {
        for (final text in ['1/3 acertos', '1 erros', '1 omissões'])
          tester
              .getSize(
                find
                    .ancestor(
                      of: find.text(text),
                      matching: find.byType(DecoratedBox),
                    )
                    .first,
              )
              .height,
      };
      expect(heights, hasLength(1));
      await tester.scrollUntilVisible(
        find.text('0 / 3 pontos'),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.text('0 / 3 pontos'), findsOneWidget);
      Future<void> filter(String id) async {
        await tester.scrollUntilVisible(
          find.byKey(Key('exam-filter-$id')),
          200,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.pump();
        await tester.tap(find.byKey(Key('exam-filter-$id')));
        await tester.pump(const Duration(milliseconds: 300));
      }

      await filter('wrong');
      expect(find.text('Questão 2'), findsOneWidget);
      expect(find.text('Questão 1'), findsNothing);
      expect(find.text('Questão 3'), findsNothing);
      await filter('blank');
      expect(find.text('Questão 3'), findsOneWidget);
      expect(find.text('Questão 2'), findsNothing);
      expect(tester.takeException(), isNull);
      await disposeWidget(tester);
    });
  }

  testWidgets('offline clear is visibly blank when revisiting the question', (
    tester,
  ) async {
    final memory = ExamReviewMemoryStore(store.db);
    final c = makeController(
      MockClient((request) async {
        if (request.method == 'GET') {
          return response(paper(answer: true, event: 'server'));
        }
        throw http.ClientException('controlled outage');
      }),
      memory,
    );
    await mount(tester, c);
    await tester.tap(find.byKey(const Key('exam-clear')));
    await tester.pump();
    await tester.pump();
    await tester.pump();
    // Clearing moves on and folds the header; let that motion finish.
    await tester.pump(const Duration(milliseconds: 500));
    await tester.tap(find.text('Revisar respostas / omissões'));
    // Let the question transition finish (both copies exist mid-way).
    await tester.pump(const Duration(milliseconds: 400));
    for (final id in ['true', 'false']) {
      expect(
        tester
            .widget<AnswerChoice>(find.byKey(Key('exam-answer-$id')))
            .selected,
        isFalse,
      );
    }
    expect(find.byKey(const Key('exam-clear')), findsNothing);
    expect(memory.operations.single['body']['answer'], isNull);
    expect(memory.operations.single['state'], 'queued');
    await disposeWidget(tester);
  });

  testWidgets(
    'rejected exam feedback remains retryable instead of looking confirmed',
    (tester) async {
      final finished = paper(answer: false, event: 'server', finished: true);
      final memory = ExamReviewMemoryStore(store.db);
      final c = makeController(
        MockClient((request) async {
          if (request.method == 'GET') return response(copyJson(finished));
          return response({'code': 'EXAM_FEEDBACK_CONFLICT'}, 409);
        }),
        memory,
      );
      await mount(tester, c);
      await tester.tap(examFeedbackAction());
      await tester.pumpAndSettle();
      await tester.tap(find.text('Fiquei em dúvida'));
      await tester.pumpAndSettle();
      expect(memory.operations.single['state'], 'rejected');
      expect(
        examFeedbackAction(),
        findsOneWidget,
        reason:
            'A rejected operation cannot hide the only feedback retry action',
      );
      await disposeWidget(tester);
    },
  );

  testWidgets(
    'accepted exam feedback hides prompt only after matching persisted ACK',
    (tester) async {
      final memory = ExamReviewMemoryStore(store.db);
      final c = makeController(
        MockClient((request) async {
          if (request.method == 'GET') {
            return response(
              paper(answer: false, event: 'server', finished: true),
            );
          }
          return response({
            'event_id': 'server',
            'classification': 'uncertain',
          });
        }),
        memory,
      );
      await mount(tester, c);
      await tester.tap(examFeedbackAction());
      await tester.pumpAndSettle();
      await tester.tap(find.text('Fiquei em dúvida'));
      await tester.pumpAndSettle();
      expect(memory.operations.single['state'], 'acked');
      expect(memory.operations.single['ack']['event_id'], 'server');
      expect(examFeedbackAction(), findsNothing);
      await disposeWidget(tester);
    },
  );

  testWidgets(
    'account epoch change during slot overlay never renders prior account exam',
    (tester) async {
      final memory = ExamReviewMemoryStore(store.db)
        ..delayedSlot = Completer<Json?>();
      final c = makeController(
        MockClient((request) async {
          if (request.method == 'GET') return response(paper());
          return telemetryAck(request);
        }),
        memory,
      );
      await mount(tester, c);
      auth.change('B');
      memory.delayedSlot!.complete(null);
      await tester.pump();
      await tester.pump();
      await tester.pump();
      expect(find.text('Controlled question A'), findsNothing);
      expect(
        memory.cacheValues.keys.where((key) => key.startsWith('B/')),
        isEmpty,
      );
      await disposeWidget(tester);
    },
  );

  testWidgets(
    'finish uses server omissions score despite locally queued choice',
    (tester) async {
      final memory = ExamReviewMemoryStore(store.db);
      memory.operations.add({
        'owner': 'A',
        'kind': 'exam',
        'slot_id': 'slot',
        'event_id': 'late',
        'state': 'queued',
        'body': {'event_id': 'late', 'session_id': 'paper', 'answer': true},
        'ack': null,
      });
      bool finalResponse = false;
      final c = makeController(
        MockClient((request) async {
          if (request.method == 'GET') return response(paper());
          if (request.url.path.endsWith('/answers')) {
            return response({'code': 'EXAM_DEADLINE'}, 409);
          }
          if (request.url.path.endsWith('/finish')) {
            finalResponse = true;
            return response(paper(finished: true));
          }
          return telemetryAck(request);
        }),
        memory,
      );
      await mount(tester, c);
      tester.view.physicalSize = const Size(800, 800);
      await tester.pump();
      expect(find.text('Server-only explanation'), findsNothing);
      await tester.scrollUntilVisible(
        find.byKey(const Key('exam-finish')),
        350,
        scrollable: find.byType(Scrollable).first,
      );
      expect(
        tester
            .state<ScrollableState>(find.byType(Scrollable).first)
            .position
            .pixels,
        greaterThan(0),
        reason: 'Finish must begin from a genuinely scrolled exam page',
      );
      await tester.ensureVisible(find.byKey(const Key('exam-finish')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('exam-finish')));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(FilledButton, 'Encerrar'));
      await tester.pumpAndSettle();
      expect(finalResponse, isTrue);
      expect(find.text('0/1 acertos'), findsOneWidget);
      expect(find.text('1 omissões'), findsOneWidget);
      final persistedResult = memory.cacheValues['A/exams/paper'];
      expect(
        persistedResult?['score'],
        {'correct': 0, 'total': 1, 'unanswered': 1},
        reason: 'A finished result must reopen from the same owner cache',
      );
      expect(
        (persistedResult?['slots'] as List).single['answer'],
        isNull,
        reason: 'Only the server answer belongs in the finished cache',
      );
      final summary = tester.getRect(find.text('0/1 acertos'));
      expect(summary.top, greaterThanOrEqualTo(0));
      expect(
        summary.bottom,
        lessThanOrEqualTo(800),
        reason:
            'Server score must be visible after result replaces scrolled questions',
      );
      expect(find.text('Server-only explanation'), findsOneWidget);
      await disposeWidget(tester);
    },
  );
  testWidgets(
    'MCQ alternatives keep visible IDs and result maps key to correct option text',
    (tester) async {
      final active = paper(answer: 'A', event: 'server');
      final slot = (active['slots'] as List).single as Json;
      slot['format'] = 'ABCDE';
      slot['options'] = [
        {'id': 'A', 'text': 'Wrong choice A'},
        {'id': 'B', 'text': 'Correct choice B'},
        {'id': 'C', 'text': 'Wrong choice C'},
        {'id': 'D', 'text': 'Wrong choice D'},
        {'id': 'E', 'text': 'Wrong choice E'},
      ];
      final finished = copyJson(active);
      finished['score'] = {'correct': 0, 'total': 1, 'unanswered': 0};
      final resultSlot = (finished['slots'] as List).single as Json;
      resultSlot['correct'] = false;
      resultSlot['correct_answer'] = 'B';
      resultSlot['explanation'] = 'Original server explanation';
      final memory = ExamReviewMemoryStore(store.db);
      final c = makeController(
        MockClient((request) async {
          if (request.method == 'GET') return response(copyJson(active));
          if (request.url.path.endsWith('/finish')) {
            return response(copyJson(finished));
          }
          return telemetryAck(request);
        }),
        memory,
      );
      await mount(tester, c);
      expect(
        tester
            .widget<AnswerChoice>(find.byKey(const Key('exam-answer-A')))
            .text,
        'A. Wrong choice A',
      );
      expect(
        tester
            .widget<AnswerChoice>(find.byKey(const Key('exam-answer-B')))
            .text,
        'B. Correct choice B',
      );
      expect(find.textContaining('Gabarito:'), findsNothing);
      await tester.ensureVisible(find.byKey(const Key('exam-finish')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('exam-finish')));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(FilledButton, 'Encerrar'));
      await tester.pumpAndSettle();
      expect(find.textContaining('Gabarito: B'), findsOneWidget);
      expect(
        find.textContaining('Correct choice B'),
        findsWidgets,
        reason: 'A result letter alone cannot identify the correct alternative',
      );
      await disposeWidget(tester);
    },
  );
}

extension LastReview<T> on Iterable<T> {
  Iterable<T> takeLast(int count) {
    final items = toList();
    return items.skip(items.length - count);
  }
}

Finder examFeedbackAction() => find.byWidgetPredicate(
  (widget) =>
      widget is TextButton &&
      widget.key is ValueKey &&
      (widget.key as ValueKey).value.toString().startsWith('exam-feedback-'),
);
