import 'dart:async';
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
import 'package:nofluxo_estudos/data/rewards.dart';
import 'package:nofluxo_estudos/ui/stats_ui.dart';
import 'package:nofluxo_estudos/ui/common.dart';

class RecoveryAuth extends AuthGateway {
  String? id = 'A';
  String credential = 'expired';
  int refreshes = 0;
  Completer<void>? barrier;
  @override
  String? get account => id;
  @override
  String? get token => id == null ? null : credential;
  @override
  String? get email => 'fixture@example.test';
  @override
  Future<String> accessToken({String? rejectedToken}) async {
    if (rejectedToken != null && credential == rejectedToken) {
      refreshes++;
      if (barrier != null) await barrier!.future;
      credential = 'renewed';
    }
    return credential;
  }

  void change(String? value) {
    id = value;
    notifyListeners();
  }

  @override
  Future<void> login(String email, String password) async => change('A');
  @override
  Future<void> logout() async => change(null);
}

class PartialStatsController extends StudyController {
  PartialStatsController(super.auth, super.api, super.store, this.slowHistory);
  final Future<Json> slowHistory;
  @override
  Future<void> entered(String section) async {}
  @override
  Future<Json> get(
    String path, {
    bool refresh = false,
    bool persist = true,
  }) async => {'topics': [], 'nodes': []};
  @override
  Future<Json> accuracy(String subject) => slowHistory;
  @override
  Future<Activity?> activity() async => const Activity(
    today: '2026-11-02',
    xpTotal: 100,
    xpToday: 10,
    streak: 1,
    longest: 1,
    todayActive: true,
    days: [ActivityDay('2026-11-02', 10, true)],
    theoryReads: 1,
  );
}

void main() {
  testWidgets('saved study content renders while its refresh is pending', (
    tester,
  ) async {
    final fresh = Completer<Json>();
    await tester.pumpWidget(
      MaterialApp(
        home: LoadView(
          future: fresh.future,
          cached: () async => {'title': 'Versão salva'},
          retry: () {},
          builder: (value) =>
              Text(value['title'], textDirection: TextDirection.ltr),
        ),
      ),
    );
    await tester.pump();
    await tester.pump();
    expect(find.text('Versão salva'), findsOneWidget);
    expect(fresh.isCompleted, isFalse);
    fresh.complete({'title': 'Versão atualizada'});
    await tester.pumpAndSettle();
    expect(find.text('Versão atualizada'), findsOneWidget);
  });

  TestWidgetsFlutterBinding.ensureInitialized();
  sqfliteFfiInit();
  late StudyStore store;
  late RecoveryAuth auth;
  StudyController? c;
  setUp(() async {
    store = await StudyStore.open(
      factory: databaseFactoryFfi,
      path: ':memory:',
    );
    auth = RecoveryAuth();
  });
  tearDown(() async {
    c?.dispose();
    c?.api.close();
    c = null;
    auth.dispose();
    await store.close();
  });
  StudyApi api(Future<http.Response> Function(http.Request) send) => StudyApi(
    Uri.parse('http://localhost:58430'),
    auth,
    client: MockClient(send),
  );
  test(
    '401 refreshes and retries once, including non-JSON auth responses',
    () async {
      final headers = <String?>[];
      final a = api((r) async {
        headers.add(r.headers['Authorization']);
        return headers.length == 1
            ? http.Response('expired', 401)
            : http.Response('{"subjects":[]}', 200);
      });
      expect(await a.request('A', 'subjects'), {'subjects': []});
      expect(headers, ['Bearer expired', 'Bearer renewed']);
      expect(auth.refreshes, 1);
      a.close();
    },
  );
  test('a second 401 stops, and 403 never refreshes', () async {
    for (final status in [401, 403]) {
      auth.credential = 'expired';
      auth.refreshes = 0;
      var calls = 0;
      final a = api((r) async {
        calls++;
        return http.Response('{"code":"DENIED"}', status);
      });
      await expectLater(a.request('A', 'subjects'), throwsA(isA<ApiFailure>()));
      expect(calls, status == 401 ? 2 : 1);
      expect(auth.refreshes, status == 401 ? 1 : 0);
      a.close();
    }
  });
  test('account switch during refresh cannot send the retry', () async {
    auth.barrier = Completer<void>();
    var calls = 0;
    final a = api((r) async {
      calls++;
      return http.Response('{"code":"EXPIRED"}', 401);
    });
    final request = a.request('A', 'subjects');
    final checked = expectLater(request, throwsA(isA<AccountChanged>()));
    await Future<void>.delayed(Duration.zero);
    auth.change('B');
    auth.barrier!.complete();
    await checked;
    expect(calls, 1);
    a.close();
  });
  test(
    '401 retries the identical mutation; server failures never replay it',
    () async {
      for (final status in [401, 500]) {
        auth.credential = 'expired';
        final sent = <String>[];
        final a = api((r) async {
          sent.add(r.body);
          return http.Response('{}', sent.length == 1 ? status : 200);
        });
        const body = {'event_id': 'fixed-id', 'answer': true};
        if (status == 401) {
          await a.request('A', 'attempts', body: body);
          expect(sent, [jsonEncode(body), jsonEncode(body)]);
        } else {
          await expectLater(
            a.request('A', 'attempts', body: body),
            throwsA(isA<ApiFailure>()),
          );
          expect(sent, hasLength(1));
        }
        a.close();
      }
    },
  );
  test('offline fallback is not promoted to a fresh memory response', () async {
    await store.cache('A', 'subjects', {'subjects': []});
    var calls = 0;
    c = StudyController(
      auth,
      api((r) async {
        calls++;
        if (calls == 1) throw http.ClientException('offline fixture');
        return http.Response('{"subjects":[{"title":"New"}]}', 200);
      }),
      store,
    );
    expect((await c!.get('subjects'))['subjects'], isEmpty);
    expect(c!.cachedOffline, isTrue);
    expect((await c!.get('subjects'))['subjects'], hasLength(1));
    expect(calls, 2);
  });
  test(
    'resume retains fresh published content and invalidates progress',
    () async {
      final reads = <String, int>{};
      c = StudyController(
        auth,
        api((r) async {
          if (r.method == 'GET') {
            reads.update(r.url.path, (n) => n + 1, ifAbsent: () => 1);
            return http.Response('{}', 200);
          }
          final batch = jsonDecode(r.body);
          return http.Response(
            jsonEncode({
              'accepted': true,
              'device_id': batch['device_id'],
              'sequence': batch['sequence'],
            }),
            200,
          );
        }),
        store,
      );
      await c!.get('subjects');
      await c!.get('subjects/s/progress');
      await Future.wait([c!.resume(), c!.resume()]);
      expect(c!.resumeSignal.value, 1);
      await c!.get('subjects');
      await c!.get('subjects/s/progress');
      expect(reads, {
        '/studies/subjects': 1,
        '/studies/subjects/s/progress': 2,
      });
    },
  );
  test(
    'concurrent and repeated study reads share a request; refresh bypasses it',
    () async {
      final gate = Completer<void>();
      var calls = 0;
      c = StudyController(
        auth,
        api((r) async {
          calls++;
          await gate.future;
          return http.Response(
            jsonEncode({'subjects': [], 'generation': calls}),
            200,
          );
        }),
        store,
      );
      final one = c!.get('subjects');
      final two = c!.get('subjects');
      gate.complete();
      expect(await one, await two);
      expect(calls, 1);
      await c!.get('subjects');
      expect(calls, 1);
      await c!.get('subjects', refresh: true);
      expect(calls, 2);
    },
  );
  test('cached responses cannot be mutated by another page', () async {
    c = StudyController(
      auth,
      api(
        (r) async => http.Response('{"subjects":[{"title":"Original"}]}', 200),
      ),
      store,
    );
    final first = await c!.get('subjects');
    (first['subjects'] as List).clear();
    expect((await c!.get('subjects'))['subjects'], hasLength(1));
  });
  test(
    'moderation, exams, devices and persist:false always consult server',
    () async {
      var calls = 0;
      c = StudyController(
        auth,
        api((r) async {
          calls++;
          return http.Response('{}', 200);
        }),
        store,
      );
      for (final path in [
        'community/blocks',
        'subjects/s/comments',
        'exams/e',
        'telemetry/devices',
      ]) {
        final before = calls;
        await c!.get(path);
        await c!.get(path);
        expect(calls - before, 2, reason: path);
      }
      final before = calls;
      await c!.get('subjects', persist: false);
      await c!.get('subjects', persist: false);
      expect(calls - before, 2);
    },
  );
  test('writes and account changes invalidate reusable study reads', () async {
    var calls = 0;
    c = StudyController(
      auth,
      api((r) async {
        if (r.method == 'GET') calls++;
        return http.Response('{}', 200);
      }),
      store,
    );
    await c!.get('subjects/s/progress');
    await c!.post('theory-reads', {});
    await c!.get('subjects/s/progress');
    expect(calls, 2);
    auth.change('B');
    await c!.get('subjects/s/progress');
    expect(calls, 3);
    // Let the auth-change sync finish before closing the database.
    while (c!.syncing) {
      await Future<void>.delayed(const Duration(milliseconds: 1));
    }
  });
  testWidgets(
    'statistics shows completed sections before a slow history request',
    (t) async {
      final history = Completer<Json>();
      c = PartialStatsController(
        auth,
        api((_) async => http.Response('{}', 200)),
        store,
        history.future,
      );
      await t.pumpWidget(
        MaterialApp(
          home: StatsScreen(c: c!, subject: 's'),
        ),
      );
      await t.pump();
      expect(history.isCompleted, isFalse);
      expect(find.text('XP total'), findsOneWidget);
      history.complete({'attempts': []});
      await t.pump();
      expect(t.takeException(), isNull);
      await t.pumpWidget(const SizedBox.shrink());
      c!.dispose();
      c!.api.close();
      c = null;
    },
  );
}
