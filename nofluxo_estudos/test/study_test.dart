import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/data/store.dart';
import 'package:nofluxo_estudos/main.dart';
import 'package:nofluxo_estudos/ui/reader.dart';
import 'package:nofluxo_estudos/ui/screens.dart';
import 'package:nofluxo_estudos/ui/community.dart';
import 'package:nofluxo_estudos/ui/theme.dart';

class FakeAuth extends AuthGateway {
  String? user = 'A';
  @override
  String? get account => user;
  @override
  String? get token => user == null ? null : 'token-$user';
  @override
  String? get email => user == null ? null : '$user@example.test';
  void change(String? value) {
    user = value;
    notifyListeners();
  }

  @override
  Future<void> login(String email, String password) async {
    change('A');
  }

  @override
  Future<void> logout() async {
    change(null);
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  sqfliteFfiInit();
  late StudyStore store;
  late Directory directory;
  late FakeAuth auth;
  StudyController? controller;
  setUp(() async {
    directory = await Directory.systemTemp.createTemp('nofluxo-tests-');
    store = await StudyStore.open(
      factory: databaseFactoryFfi,
      path: '${directory.path}/test.db',
    );
    auth = FakeAuth();
  });
  tearDown(() async {
    controller?.dispose();
    controller = null;
    auth.dispose();
    await store.close();
    await directory.delete(recursive: true);
  });
  Json body(String id, {String answer = 'A', String slot = 'slot'}) => {
    'event_id': id,
    'session_id': 'session',
    'slot_id': slot,
    'answer': answer,
    'client_answered_at': '2026-10-13T00:00:00Z',
  };
  test(
    'continuous exam clock accounts for server offset and never goes negative',
    () {
      final now = DateTime.utc(2026, 10, 13, 12);
      final exam = {
        'deadline': now.add(const Duration(minutes: 30)).toIso8601String(),
        'server_offset_ms': 60000,
      };
      expect(examRemaining(exam, now), const Duration(minutes: 29));
      expect(
        examRemaining(exam, now.add(const Duration(hours: 2))),
        Duration.zero,
      );
    },
  );
  test(
    'offline exam answers survive reopen and reconnect with stable event without exposing feedback',
    () async {
      bool offline = true;
      int calls = 0;
      final client = MockClient((request) async {
        if (request.url.path.endsWith('/answers')) {
          calls++;
          if (offline) throw http.ClientException('controlled offline');
          final payload = jsonDecode(request.body);
          expect(payload.keys.toSet(), {
            'event_id',
            'slot_id',
            'answer',
            'expected_event_id',
          });
          return http.Response(
            jsonEncode({
              'event_id': payload['event_id'],
              'accepted': true,
              'replayed': false,
            }),
            200,
          );
        }
        final body = jsonDecode(request.body);
        return http.Response(
          jsonEncode({
            'accepted': true,
            'device_id': body['device_id'],
            'sequence': body['sequence'],
          }),
          200,
        );
      });
      controller = StudyController(
        auth,
        StudyApi(Uri.parse('http://localhost:58430'), auth, client: client),
        store,
      );
      final operation = await controller!.answerExam(
        {'id': 'paper'},
        {'id': 'exam-slot'},
        true,
      );
      await controller!.syncAnswers();
      expect(operation['state'], 'queued');
      final event = operation['event_id'];
      expect((await store.pending('A')).single['kind'], 'exam');
      final revised = await controller!.answerExam(
        {'id': 'paper'},
        {'id': 'exam-slot'},
        false,
      );
      await controller!.syncAnswers();
      expect(revised['body']['expected_event_id'], event);
      expect((await store.pending('A')).length, 2);
      controller!.dispose();
      controller = null;
      await store.close();
      store = await StudyStore.open(
        factory: databaseFactoryFfi,
        path: '${directory.path}/test.db',
      );
      offline = false;
      controller = StudyController(
        auth,
        StudyApi(Uri.parse('http://localhost:58430'), auth, client: client),
        store,
      );
      await controller!.sync();
      expect(
        (await store.forSlot('A', 'exam-slot'))!['event_id'],
        revised['event_id'],
      );
      expect((await store.forSlot('A', 'exam-slot'))!['state'], 'acked');
      expect(
        (await store.forSlot('A', 'exam-slot'))!['ack'],
        isNot(contains('explanation')),
      );
      expect(calls, 4);
    },
  );
  test(
    'late queued exam answer stays archived as rejected rather than becoming a grade',
    () async {
      final client = MockClient((request) async {
        if (request.url.path.endsWith('/answers')) {
          return http.Response('{"error":"EXAM_DEADLINE"}', 409);
        }
        final b = jsonDecode(request.body);
        return http.Response(
          jsonEncode({
            'accepted': true,
            'device_id': b['device_id'],
            'sequence': b['sequence'],
          }),
          200,
        );
      });
      controller = StudyController(
        auth,
        StudyApi(Uri.parse('http://localhost:58430'), auth, client: client),
        store,
      );
      final row = await controller!.answerExam(
        {'id': 'expired'},
        {'id': 'late-slot'},
        true,
      );
      expect(row['state'], 'queued');
      await controller!.syncAnswers();
      final rejected = (await store.forEvent('A', row['event_id']))!;
      expect(rejected['state'], 'rejected');
      expect(rejected['body']['answer'], true);
      expect(rejected['ack']['code'], 'EXAM_DEADLINE');
      expect(await store.pending('A'), isEmpty);
    },
  );
  test('exam answer response cannot cross an account switch', () async {
    final waiting = Completer<http.Response>();
    final entered = Completer<void>();
    final client = MockClient((request) async {
      if (request.url.path.endsWith('/answers')) {
        entered.complete();
        return waiting.future;
      }
      return http.Response('{"accepted":true}', 200);
    });
    controller = StudyController(
      auth,
      StudyApi(Uri.parse('http://localhost:58430'), auth, client: client),
      store,
    );
    final local = await controller!.answerExam(
      {'id': 'owned-paper'},
      {'id': 'owned-slot'},
      true,
    );
    expect(local['state'], 'queued');
    await entered.future;
    final oldFlight = controller!.syncAnswers();
    auth.change('B');
    waiting.complete(
      http.Response('{"event_id":"ignored","accepted":true}', 200),
    );
    await oldFlight;
    await controller!.sync();
    expect((await store.forSlot('A', 'owned-slot'))!['state'], 'queued');
    expect(await store.pending('B'), isEmpty);
  });
  test('practice writes drain in order while telemetry is stalled', () async {
    final telemetryEntered = Completer<void>();
    final telemetry = Completer<http.Response>();
    final firstEntered = Completer<void>();
    final firstAck = Completer<http.Response>();
    final sent = <String>[];
    final reads = <String, int>{};
    final c = controller = StudyController(
      auth,
      StudyApi(
        Uri.parse('http://127.0.0.1'),
        auth,
        client: MockClient((request) async {
          final path = request.url.path;
          if (request.method == 'GET') {
            reads.update(path, (n) => n + 1, ifAbsent: () => 1);
            return http.Response('{}', 200);
          }
          final body = jsonDecode(request.body) as Json;
          if (path.endsWith('/telemetry/batches')) {
            telemetryEntered.complete();
            return telemetry.future;
          }
          sent.add(body['event_id'] as String);
          if (sent.length == 1) {
            firstEntered.complete();
            return firstAck.future;
          }
          return http.Response(
            jsonEncode({
              'event_id': body['event_id'],
              'correct': true,
              'explanation': 'Confirmed',
            }),
            200,
          );
        }),
      ),
      store,
    );
    await store.record('A', 'subjects', 'open');
    await c.get('subjects/s/tree');
    await c.get('subjects/s/topics/t/download');
    await c.get('subjects/s/topic-statistics?item_id=q');
    await c.get('subjects/s/progress');
    final full = c.sync();
    await telemetryEntered.future;
    final first = await c.answer({'id': 'session'}, {'id': 'first'}, 'A');
    expect(first['state'], 'queued');
    await firstEntered.future;
    final second = await c.answer({'id': 'session'}, {'id': 'second'}, 'B');
    expect(second['state'], 'queued');
    expect((await store.pending('A')).map((r) => r['event_id']), [
      first['event_id'],
      second['event_id'],
    ]);
    expect(sent, [first['event_id']]);
    final answers = c.syncAnswers();
    firstAck.complete(
      http.Response(
        jsonEncode({
          'event_id': first['event_id'],
          'correct': false,
          'explanation': 'Confirmed',
        }),
        200,
      ),
    );
    await answers;
    expect(await store.pending('A'), isEmpty);
    expect(sent, [first['event_id'], second['event_id']]);
    expect(telemetry.isCompleted, isFalse);

    await c.get('subjects/s/tree');
    await c.get('subjects/s/topics/t/download');
    await c.get('subjects/s/topic-statistics?item_id=q');
    await c.get('subjects/s/progress');
    expect(reads, {
      '/studies/subjects/s/tree': 1,
      '/studies/subjects/s/topics/t/download': 1,
      '/studies/subjects/s/topic-statistics': 1,
      '/studies/subjects/s/progress': 2,
    });
    telemetry.complete(http.Response('{"error":"DEVICE_LIMIT"}', 409));
    await full;
  });

  test(
    'attempt persisted before transport, survives SQLite reopen and retains ACK',
    () async {
      await store.enqueue('A', 'attempt', body('one'), slot: 'slot');
      expect((await store.pending('A')).length, 1);
      await store.close();
      store = await StudyStore.open(
        factory: databaseFactoryFfi,
        path: '${directory.path}/test.db',
      );
      expect((await store.pending('A')).single['body']['answer'], 'A');
      await store.acknowledge('A', 'one', {
        'event_id': 'one',
        'correct': true,
        'explanation': 'Proof',
      });
      expect(await store.pending('A'), isEmpty);
      expect(
        (await store.forSlot('A', 'slot'))!['ack']['explanation'],
        'Proof',
      );
    },
  );
  test(
    'slot deduplication counts one event and rejects changed answer',
    () async {
      await store.enqueue('A', 'attempt', body('one'), slot: 'slot');
      await store.enqueue('A', 'attempt', body('two'), slot: 'slot');
      expect((await store.pending('A')).length, 1);
      expect(
        () => store.enqueue(
          'A',
          'attempt',
          body('three', answer: 'B'),
          slot: 'slot',
        ),
        throwsStateError,
      );
    },
  );
  test(
    'account namespace isolates attempts, cached lessons, sessions and telemetry',
    () async {
      await store.cache('A', 'secret', {'title': 'old owner'});
      await store.enqueue('A', 'attempt', body('one'), slot: 'slot');
      await store.record('A', 'practice', 'open');
      await store.freezeTelemetry('A', 'ios');
      expect(await store.cached('B', 'secret'), isNull);
      expect(await store.pending('B'), isEmpty);
      expect(await store.telemetry('B'), isEmpty);
    },
  );
  test('ACK mismatch cannot dequeue evidence', () async {
    await store.enqueue('A', 'attempt', body('one'), slot: 'slot');
    expect(
      () => store.acknowledge('A', 'one', {'event_id': 'another'}),
      throwsStateError,
    );
    expect((await store.pending('A')).length, 1);
  });
  test(
    'offline sync preserves exact event and successful retry stores explanation',
    () async {
      var offline = true;
      var requests = 0;
      var telemetryRequests = 0;
      final api = StudyApi(
        Uri.parse('http://127.0.0.1:58430'),
        auth,
        client: MockClient((request) async {
          final b = jsonDecode(request.body);
          if (request.url.path.endsWith('/telemetry/batches')) {
            telemetryRequests++;
            return http.Response(
              jsonEncode({
                'device_id': b['device_id'],
                'sequence': b['sequence'],
                'accepted': true,
                'replayed': false,
                'expired': false,
              }),
              200,
            );
          }
          requests++;
          if (offline) throw http.ClientException('offline');
          return http.Response(
            jsonEncode({
              'event_id': b['event_id'],
              'correct': false,
              'explanation': 'Review',
            }),
            200,
          );
        }),
      );
      controller = StudyController(auth, api, store);
      await store.enqueue('A', 'attempt', body('one'), slot: 'slot');
      await controller!.sync();
      expect((await store.pending('A')).length, 1);
      offline = false;
      await controller!.sync();
      expect(await store.pending('A'), isEmpty);
      expect(
        (await store.forSlot('A', 'slot'))!['ack']['explanation'],
        'Review',
      );
      expect(requests, 2);
      expect(telemetryRequests, 1);
      expect(await store.telemetry('A'), isEmpty);
      expect(telemetryRequests, 1);
      expect(await store.telemetry('A'), isEmpty);
    },
  );
  test(
    'device limit on metrics is not reported as offline; answers still sent',
    () async {
      controller = StudyController(
        auth,
        StudyApi(
          Uri.parse('http://127.0.0.1'),
          auth,
          client: MockClient((request) async {
            final b = jsonDecode(request.body);
            if (request.url.path.endsWith('/telemetry/batches')) {
              return http.Response('{"error":"TELEMETRY_DEVICE_LIMIT"}', 409);
            }
            return http.Response(
              jsonEncode({
                'event_id': b['event_id'],
                'correct': true,
                'explanation': 'Ok',
              }),
              200,
            );
          }),
        ),
        store,
      );
      await store.enqueue('A', 'attempt', body('one'), slot: 'slot');
      await store.record('A', 'subjects', 'open');
      await controller!.sync();
      expect(await store.pending('A'), isEmpty);
      expect(controller!.syncError, isNull);
      expect(controller!.metricsError, contains('Limite de 8 aparelhos'));
    },
  );
  for (final (status, code, offline) in [
    (503, 'TELEMETRY_UNAVAILABLE', true),
    (409, 'TELEMETRY_DEVICE_RETIRED', false),
  ]) {
    test('metrics $status $code: offline only when transient', () async {
      controller = StudyController(
        auth,
        StudyApi(
          Uri.parse('http://127.0.0.1'),
          auth,
          client: MockClient(
            (_) async => http.Response('{"error":"$code"}', status),
          ),
        ),
        store,
      );
      await store.record('A', 'subjects', 'open');
      await controller!.sync();
      if (offline) {
        expect(controller!.syncError, contains('Sem conexão'));
        expect(controller!.metricsError, isNull);
      } else {
        expect(controller!.syncError, isNull);
        expect(controller!.metricsError, contains('métricas'));
      }
    });
  }
  test('401 preserves queue and requests login; no grading invented', () async {
    controller = StudyController(
      auth,
      StudyApi(
        Uri.parse('http://127.0.0.1'),
        auth,
        client: MockClient(
          (_) async => http.Response('{"code":"LOGIN_REQUIRED"}', 401),
        ),
      ),
      store,
    );
    await store.enqueue('A', 'attempt', body('one'), slot: 'slot');
    await controller!.sync();
    expect(controller!.syncError, contains('Entre'));
    expect((await store.pending('A')).single['ack'], isNull);
  });
  test(
    '409 quarantines conflicting evidence visibly and retains original body',
    () async {
      controller = StudyController(
        auth,
        StudyApi(
          Uri.parse('http://127.0.0.1'),
          auth,
          client: MockClient(
            (_) async => http.Response('{"code":"EVENT_CONFLICT"}', 409),
          ),
        ),
        store,
      );
      await store.enqueue('A', 'attempt', body('one'), slot: 'slot');
      await controller!.sync();
      expect((await store.forSlot('A', 'slot'))!['state'], 'rejected');
      expect((await store.forSlot('A', 'slot'))!['body']['answer'], 'A');
    },
  );
  test(
    'inflight old-owner ACK cannot mutate account B or remove A pending event',
    () async {
      final pending = Completer<http.Response>();
      final started = Completer<void>();
      controller = StudyController(
        auth,
        StudyApi(
          Uri.parse('http://127.0.0.1'),
          auth,
          client: MockClient((_) async {
            started.complete();
            return pending.future;
          }),
        ),
        store,
      );
      await store.enqueue('A', 'attempt', body('one'), slot: 'slot');
      final flush = controller!.sync();
      await started.future;
      auth.change('B');
      pending.complete(http.Response('{"event_id":"one","correct":true}', 200));
      await flush;
      expect((await store.pending('A')).length, 1);
      expect(await store.pending('B'), isEmpty);
    },
  );
  test(
    'telemetry exact retries and monotonic per-account sequence survive reopen',
    () async {
      await store.record('A', 'theory', 'load', durationMs: 120);
      await store.record('A', 'theory', 'load', durationMs: 80);
      await store.freezeTelemetry('A', 'ios');
      final batch = (await store.telemetry('A')).single;
      expect(batch['sequence'], 1);
      expect(batch['samples'][0]['count'], 2);
      expect(batch['samples'][0]['total_duration_ms'], 200);
      await store.close();
      store = await StudyStore.open(
        factory: databaseFactoryFfi,
        path: '${directory.path}/test.db',
      );
      expect((await store.telemetry('A')).single, batch);
      expect(
        () => store.ackTelemetry('A', batch, {
          'accepted': true,
          'sequence': 2,
          'device_id': batch['device_id'],
        }),
        throwsStateError,
      );
      await store.ackTelemetry('A', batch, {
        'accepted': true,
        'sequence': 1,
        'device_id': batch['device_id'],
      });
      await store.record('A', 'tree', 'open');
      await store.freezeTelemetry('A', 'ios');
      expect((await store.telemetry('A')).single['sequence'], 2);
      await store.record('B', 'tree', 'open');
      await store.freezeTelemetry('B', 'ios');
      expect((await store.telemetry('B')).single['sequence'], 1);
    },
  );
  test(
    'network fallback uses only current account cached public content',
    () async {
      await store.cache('A', 'subjects', {'subjects': []});
      controller = StudyController(
        auth,
        StudyApi(
          Uri.parse('http://127.0.0.1'),
          auth,
          client: MockClient(
            (_) async => throw http.ClientException('offline'),
          ),
        ),
        store,
      );
      expect((await controller!.get('subjects'))['subjects'], isEmpty);
      expect(controller!.cachedOffline, isTrue);
      auth.change('B');
      await expectLater(
        controller!.get('subjects'),
        throwsA(isA<ApiFailure>()),
      );
      await controller!.sync();
    },
  );
  test('HTML sanitizer rejects active content and remote images/attributes', () {
    final output = safeMarkdown(
      '<script>alert(1)</script><img src="https://bad" onerror="x"><p onclick="x">safe</p>[link](javascript:evil)',
    );
    expect(output, contains('safe'));
    for (final x in ['<script', '<img', 'onclick', '<a']) {
      expect(output, isNot(contains(x)));
    }
  });
  test(
    'math delimiters survive Markdown and chemistry remains offline restricted',
    () {
      final output = safeMarkdown(r'\(x^2\) and $\ce{H2O}$');
      expect(output, contains(r'\(x^2\)'));
      expect(output, contains(r'$\ce{H2O}$'));
      final document = readerHtml(
        r'$x$',
        'trusted',
        background: '#fff',
        foreground: '#000',
        textScale: 1.5,
      );
      expect(document, contains("connect-src 'none'"));
      expect(document, contains('mhchem'));
      expect(document, isNot(contains('autoload')));
      expect(document, contains('font-size:24.0px'));
    },
  );
  test(
    'configuration accepts local or https production, never mixed or credentialed',
    () {
      final valid = {
        'SUPABASE_URL': 'http://127.0.0.1:58421',
        'SUPABASE_ANON_KEY': 'public',
        'API_BASE_URL': 'http://127.0.0.1:58430',
      };
      expect(AppConfig.from(valid).apiUrl.port, 58430);
      expect(
        AppConfig.from({
          ...valid,
          'API_BASE_URL': 'http://127.0.0.1:58433',
        }).apiUrl.port,
        58433,
      );
      for (final wrong in [
        {'API_BASE_URL': 'http://127.0.0.1:58434'},
        {'SUPABASE_URL': 'http://127.0.0.1:58433'},
      ]) {
        expect(
          () => AppConfig.from({...valid, ...wrong}),
          throwsFormatException,
        );
      }
      // Production is https on both URLs; mixing with local is refused.
      expect(
        AppConfig.from({
          ...valid,
          'SUPABASE_URL': 'https://host.supabase.co',
          'API_BASE_URL': 'https://api.example.com/',
        }).apiUrl.host,
        'api.example.com',
      );
      for (final wrong in [
        {'SUPABASE_URL': 'https://host.supabase.co'},
        {
          'SUPABASE_URL': 'http://host.supabase.co',
          'API_BASE_URL': 'http://api.example.com',
        },
        {
          'SUPABASE_URL': 'https://host.supabase.co',
          'API_BASE_URL': 'https://api.example.com/studies',
        },
        {
          'SUPABASE_URL': 'https://host.supabase.co:8443',
          'API_BASE_URL': 'https://api.example.com',
        },
        {
          'SUPABASE_URL': 'https://localhost',
          'API_BASE_URL': 'https://api.example.com',
        },
      ]) {
        expect(
          () => AppConfig.from({...valid, ...wrong}),
          throwsFormatException,
          reason: '$wrong',
        );
      }
      expect(
        () => AppConfig.from({
          ...valid,
          'API_BASE_URL': 'http://user:pass@127.0.0.1',
        }),
        throwsFormatException,
      );
    },
  );
  test(
    'telemetry bounded counters count dropped samples without raw payloads',
    () async {
      await store.record('A', 'theory', 'load', durationMs: 100);
      await store.db.update(
        'counters',
        {'count': 10000, 'total': 1000000},
        where: 'owner=?',
        whereArgs: ['A'],
      );
      await store.record('A', 'theory', 'load', durationMs: 100);
      await store.freezeTelemetry('A', 'ios');
      final batch = (await store.telemetry('A')).single;
      expect(batch['dropped_count'], 1);
      expect(batch['samples'][0]['count'], 10000);
      expect(
        () => store.record('A', 'question-password', 'unexpected'),
        throwsArgumentError,
      );
    },
  );
  test(
    'received explanations can be reopened offline from durable account history',
    () async {
      await store.cache('A', 'session/s', {
        'id': 's',
        'subject_id': 'subject',
        'slots': [
          {
            'id': 'slot',
            'question': {'stem': r'Compute \(x^2\)'},
          },
        ],
      });
      await store.enqueue('A', 'attempt', {
        'event_id': 'one',
        'session_id': 's',
        'slot_id': 'slot',
        'answer': 'A',
        'client_answered_at': '2026-10-13T00:00:00Z',
      }, slot: 'slot');
      await store.acknowledge('A', 'one', {
        'event_id': 'one',
        'correct': true,
        'explanation': r'\(x=2\)',
      });
      controller = StudyController(
        auth,
        StudyApi(
          Uri.parse('http://127.0.0.1'),
          auth,
          client: MockClient(
            (_) async => throw http.ClientException('offline'),
          ),
        ),
        store,
      );
      final history = await controller!.history('subject');
      expect(history['attempts'].single['explanation'], r'\(x=2\)');
      expect((await controller!.history('other'))['attempts'], isEmpty);
    },
  );
  test(
    'real Supabase gateway clears secure session when offline revocation fails',
    () async {
      FlutterSecureStorage.setMockInitialValues({
        'nofluxo_studies_local_auth_v1': 'old-session',
      });
      final client = SupabaseClient(
        'http://127.0.0.1:58421',
        'public',
        httpClient: MockClient(
          (_) async => throw http.ClientException('offline'),
        ),
        authOptions: const AuthClientOptions(autoRefreshToken: false),
      );
      final expiration =
          DateTime.now().add(const Duration(hours: 1)).millisecondsSinceEpoch ~/
          1000;
      final payload = base64Url
          .encode(
            utf8.encode(
              jsonEncode({
                'exp': expiration,
                'sub': '12345678-1234-1234-1234-123456789abc',
              }),
            ),
          )
          .replaceAll('=', '');
      await client.auth.recoverSession(
        jsonEncode({
          'access_token': 'eyJhbGciOiJIUzI1NiJ9.$payload.signature',
          'refresh_token': 'local-only-refresh',
          'token_type': 'bearer',
          'expires_at': expiration,
          'user': {
            'id': '12345678-1234-1234-1234-123456789abc',
            'app_metadata': {},
            'user_metadata': {},
            'aud': 'authenticated',
            'created_at': '2026-10-13T00:00:00Z',
          },
        }),
      );
      final gateway = SupabaseAuthGateway(client);
      expect(gateway.account, isNotNull);
      await gateway.logout();
      expect(gateway.account, isNull);
      expect(gateway.token, isNull);
      expect(await const SecureAuthStorage().accessToken(), isNull);
      gateway.dispose();
      await client.dispose();
    },
  );
  test('configuration rejects privileged Supabase and provider keys', () {
    final base = {
      'SUPABASE_URL': 'http://127.0.0.1:58421',
      'API_BASE_URL': 'http://127.0.0.1:58430',
    };
    final role = base64Url
        .encode(utf8.encode('{"role":"service_role"}'))
        .replaceAll('=', '');
    for (final key in [
      'sb_secret_local',
      'sk-private-local',
      'header.$role.signature',
    ]) {
      expect(
        () => AppConfig.from({...base, 'SUPABASE_ANON_KEY': key}),
        throwsFormatException,
      );
    }
  });
  for (final platform in [TargetPlatform.iOS, TargetPlatform.android]) {
    for (final brightness in Brightness.values) {
      testWidgets(
        'login large type ${platform.name} ${brightness.name} has no overflow',
        (tester) async {
          tester.view.physicalSize = const Size(360, 640);
          tester.view.devicePixelRatio = 1;
          addTearDown(tester.view.resetPhysicalSize);
          addTearDown(tester.view.resetDevicePixelRatio);
          auth.user = null;
          controller = StudyController(
            auth,
            StudyApi(Uri.parse('http://127.0.0.1'), auth),
            store,
          );
          await tester.pumpWidget(
            MaterialApp(
              theme: studyTheme(brightness).copyWith(platform: platform),
              home: MediaQuery(
                data: const MediaQueryData(
                  size: Size(360, 640),
                  textScaler: TextScaler.linear(1.8),
                ),
                child: LoginScreen(c: controller!),
              ),
            ),
          );
          await tester.pump();
          expect(tester.takeException(), isNull);
          await tester.scrollUntilVisible(
            find.byKey(const Key('login-email')),
            200,
            scrollable: find.byType(Scrollable).first,
          );
          await tester.enterText(
            find.byKey(const Key('login-email')),
            'invalid',
          );
          await tester.scrollUntilVisible(
            find.byKey(const Key('login-password')),
            200,
            scrollable: find.byType(Scrollable).first,
          );
          await tester.enterText(find.byKey(const Key('login-password')), 'x');
          await tester.ensureVisible(find.byKey(const Key('login-submit')));
          await tester.pumpAndSettle();
          await tester.tap(find.byKey(const Key('login-submit')));
          await tester.pump();
          await tester.scrollUntilVisible(
            find.byKey(const Key('login-email')),
            -200,
            scrollable: find.byType(Scrollable).first,
          );
          await tester.pumpAndSettle();
          expect(find.text('Informe seu email.'), findsOneWidget);
          expect(tester.takeException(), isNull);
          await tester.pumpWidget(const SizedBox());
          controller!.dispose();
          controller = null;
        },
      );
    }
  }
}
