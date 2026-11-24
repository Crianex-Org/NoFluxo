import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/data/store.dart';

class SessionCacheAuth extends AuthGateway {
  String? user = 'A';
  @override
  String? get account => user;
  @override
  String? get token => user == null ? null : 'controlled-token-$user';
  @override
  String? get email => user == null ? null : '$user@example.test';
  void change(String value) {
    user = value;
    notifyListeners();
  }

  @override
  Future<void> login(String email, String password) async => change('A');
  @override
  Future<void> logout() async {
    user = null;
    notifyListeners();
  }
}

class PausedSessionCacheStore extends StudyStore {
  PausedSessionCacheStore(super.db, this.pauseKey);
  final String pauseKey;
  final entered = Completer<void>();
  final resume = Completer<void>();
  @override
  Future<void> cache(String owner, String key, Json value) async {
    if (key == pauseKey) {
      entered.complete();
      await resume.future;
    }
    await super.cache(owner, key, value);
  }
}

Json session(String id, String release, {bool valid = true}) => {
  'id': id,
  'subject_id': 'subject',
  'release_id': release,
  'topic_revision_id': 'topic',
  'mode': 'practice',
  'slots': [
    for (var i = 0; i < 2; i++)
      {
        'id': '$id-slot-$i',
        'position': i,
        'item_id': 'item-$i',
        'revision_id': '$release-question-$i',
        'question': {'format': 'CE', 'stem': '$release question $i'},
        'ack': null,
        'current_evidence_valid': valid,
      },
  ],
};

Json copy(Json value) => jsonDecode(jsonEncode(value)) as Json;
http.Response ok(Json value) => http.Response(jsonEncode(value), 200);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  sqfliteFfiInit();
  late Directory directory;
  late StudyStore store;
  late SessionCacheAuth auth;
  StudyController? controller;
  setUp(() async {
    directory = await Directory.systemTemp.createTemp('study-session-release-');
    store = await StudyStore.open(
      factory: databaseFactoryFfi,
      path: '${directory.path}/study.db',
    );
    auth = SessionCacheAuth();
  });
  tearDown(() async {
    controller?.dispose();
    controller = null;
    auth.dispose();
    await store.close();
    await directory.delete(recursive: true);
  });

  StudyController makeController(http.Client client) =>
      controller = StudyController(
        auth,
        StudyApi(Uri.parse('http://localhost:58430'), auth, client: client),
        store,
      );

  Future<void> seedOperations() async {
    await store.enqueue('A', 'attempt', {
      'event_id': 'queued-event',
      'session_id': 'old-session',
      'slot_id': 'old-session-slot-0',
      'answer': true,
      'client_answered_at': '2026-10-15T00:00:00Z',
    }, slot: 'old-session-slot-0');
    await store.enqueue('A', 'attempt', {
      'event_id': 'historical-event',
      'session_id': 'historical-session',
      'slot_id': 'historical-slot',
      'answer': false,
      'client_answered_at': '2026-10-14T00:00:00Z',
    }, slot: 'historical-slot');
    await store.acknowledge('A', 'historical-event', {
      'event_id': 'historical-event',
      'correct': true,
      'explanation': 'Original immutable explanation',
    });
  }

  test(
    'online preparation replaces stale outstanding evidence without deleting queued answers or receipts',
    () async {
      final cached = session('old-session', 'release-old');
      await store.cache('A', 'session/old-session', cached);
      await seedOperations();
      final operationsBefore = await store.db.query(
        'operations',
        orderBy: 'seq',
      );
      final freshOld = copy(cached);
      (freshOld['slots'] as List)[1]['current_evidence_valid'] = false;
      final current = session('new-session', 'release-current');
      final requests = <String>[];
      final c = makeController(
        MockClient((request) async {
          requests.add('${request.method} ${request.url.path}');
          if (request.method == 'GET' &&
              request.url.path.endsWith('/sessions/old-session')) {
            return ok(freshOld);
          }
          if (request.method == 'POST' &&
              request.url.path.endsWith('/sessions')) {
            expect(jsonDecode(request.body), {
              'subject_id': 'subject',
              'topic_revision_id': 'topic',
              'mode': 'practice',
            });
            return ok(current);
          }
          fail(
            'Unexpected controlled request: ${request.method} ${request.url.path}',
          );
        }),
      );
      final prepared = await c.prepare('subject', 'topic', 'practice');
      expect(prepared['id'], 'new-session');
      expect(prepared['release_id'], 'release-current');
      expect(requests, [
        'GET /studies/sessions/old-session',
        'POST /studies/sessions',
      ]);
      expect(
        await store.db.query('operations', orderBy: 'seq'),
        operationsBefore,
      );
      expect(await store.cached('A', 'session/old-session'), isNotNull);
      expect(
        (await store.cached('A', 'session/new-session'))!['release_id'],
        'release-current',
      );
    },
  );

  test(
    'compatible old release resumes with fresh ACKs even when acknowledged evidence is stale',
    () async {
      final cached = session('old-session', 'release-old');
      await store.cache('A', 'session/old-session', cached);
      final fresh = copy(cached);
      final ack = {
        'event_id': 'server-event',
        'correct': true,
        'explanation': 'Received server correction',
      };
      (fresh['slots'] as List)[0]['ack'] = ack;
      (fresh['slots'] as List)[0]['current_evidence_valid'] = false;
      var requests = 0;
      final c = makeController(
        MockClient((request) async {
          requests++;
          expect(request.method, 'GET');
          expect(request.url.path, '/studies/sessions/old-session');
          return ok(fresh);
        }),
      );
      final prepared = await c.prepare('subject', 'topic', 'practice');
      expect(prepared['id'], 'old-session');
      expect(prepared['release_id'], 'release-old');
      expect((prepared['slots'] as List)[0]['ack'], ack);
      expect(
        ((await store.cached('A', 'session/old-session'))!['slots']
            as List)[0]['ack'],
        ack,
      );
      expect(c.cachedOffline, isFalse);
      expect(requests, 1);
    },
  );

  test(
    'unknown outstanding evidence never authorizes online cache reuse',
    () async {
      final cached = session('old-session', 'release-old');
      await store.cache('A', 'session/old-session', cached);
      final fresh = copy(cached);
      (fresh['slots'] as List)[1].remove('current_evidence_valid');
      final c = makeController(
        MockClient(
          (request) async => request.method == 'GET'
              ? ok(fresh)
              : ok(session('new-session', 'release-current')),
        ),
      );
      expect(
        (await c.prepare('subject', 'topic', 'practice'))['id'],
        'new-session',
      );
    },
  );

  test(
    'offline cold reopen resumes prepared slots and preserves exact pending and ACK rows',
    () async {
      final cached = session('old-session', 'release-old', valid: false);
      await store.cache('A', 'session/old-session', cached);
      await seedOperations();
      final before = await store.db.query('operations', orderBy: 'seq');
      await store.close();
      store = await StudyStore.open(
        factory: databaseFactoryFfi,
        path: '${directory.path}/study.db',
      );
      var requests = 0;
      final c = makeController(
        MockClient((request) async {
          requests++;
          throw http.ClientException(
            'Controlled offline, no network performed',
          );
        }),
      );
      final prepared = await c.prepare('subject', 'topic', 'practice');
      expect(prepared, cached);
      expect(c.cachedOffline, isTrue);
      expect(requests, 1);
      expect(await store.db.query('operations', orderBy: 'seq'), before);
      expect((await store.pending('A')).single['event_id'], 'queued-event');
    },
  );

  for (final status in [401, 403]) {
    test(
      'session freshness HTTP$status cannot fall through to stale cached content',
      () async {
        await store.cache(
          'A',
          'session/old-session',
          session('old-session', 'release-old'),
        );
        var requests = 0;
        final c = makeController(
          MockClient((request) async {
            requests++;
            return http.Response('{"code":"AUTH_DENIED"}', status);
          }),
        );
        await expectLater(
          c.prepare('subject', 'topic', 'practice'),
          throwsA(isA<ApiFailure>().having((e) => e.status, 'status', status)),
        );
        expect(requests, status == 401 ? 2 : 1);
        expect(c.cachedOffline, isFalse);
      },
    );
  }

  test(
    'account change while refreshed session cache writes cannot return previous account data',
    () async {
      final cached = session('old-session', 'release-old');
      await store.cache('A', 'session/old-session', cached);
      final delayed = PausedSessionCacheStore(store.db, 'session/old-session');
      store = delayed;
      final c = makeController(MockClient((_) async => ok(cached)));
      final prepared = c.prepare('subject', 'topic', 'practice');
      await delayed.entered.future;
      c.syncing = true;
      auth.change('B');
      delayed.resume.complete();
      await expectLater(prepared, throwsA(isA<AccountChanged>()));
      expect(await store.cached('B', 'session/old-session'), isNull);
    },
  );

  test(
    'account change while new session cache writes cannot return previous account data',
    () async {
      final cached = session('old-session', 'release-old', valid: false);
      await store.cache('A', 'session/old-session', cached);
      final delayed = PausedSessionCacheStore(store.db, 'session/new-session');
      store = delayed;
      final c = makeController(
        MockClient(
          (request) async => request.method == 'GET'
              ? ok(cached)
              : ok(session('new-session', 'release-current')),
        ),
      );
      final prepared = c.prepare('subject', 'topic', 'practice');
      await delayed.entered.future;
      c.syncing = true;
      auth.change('B');
      delayed.resume.complete();
      await expectLater(prepared, throwsA(isA<AccountChanged>()));
      expect(await store.cached('B', 'session/new-session'), isNull);
    },
  );

  test(
    'malformed online session response does not become an offline cache success',
    () async {
      await store.cache(
        'A',
        'session/old-session',
        session('old-session', 'release-old'),
      );
      var requests = 0;
      final c = makeController(
        MockClient((_) async {
          requests++;
          return ok({});
        }),
      );
      await expectLater(
        c.prepare('subject', 'topic', 'practice'),
        throwsA(
          isA<ApiFailure>().having((e) => e.code, 'code', 'INVALID_RESPONSE'),
        ),
      );
      expect(requests, 1);
    },
  );

  test(
    'fresh server completion is cached and a new practice starts instead of replaying already answered slots',
    () async {
      final cached = session('old-session', 'release-old');
      await store.cache('A', 'session/old-session', cached);
      final fresh = copy(cached);
      for (final slot in (fresh['slots'] as List)) {
        slot['ack'] = {
          'event_id': '${slot['id']}-event',
          'correct': true,
          'explanation': 'Server ACK',
        };
      }
      final c = makeController(
        MockClient(
          (request) async => request.method == 'GET'
              ? ok(fresh)
              : ok(session('new-session', 'release-current')),
        ),
      );
      expect(
        (await c.prepare('subject', 'topic', 'practice'))['id'],
        'new-session',
      );
      final stored = await store.cached('A', 'session/old-session');
      expect(
        (stored!['slots'] as List).every((slot) => slot['ack'] != null),
        isTrue,
      );
    },
  );
  test(
    'independent: malformed JSON cannot authorize offline cache reuse',
    () async {
      final cached = session('old-session', 'release-old');
      await store.cache('A', 'session/old-session', cached);
      var requests = 0;
      final c = makeController(
        MockClient((_) async {
          requests++;
          return http.Response('not-json', 200);
        }),
      );
      await expectLater(
        c.prepare('subject', 'topic', 'practice'),
        throwsA(
          isA<ApiFailure>().having((e) => e.code, 'code', 'INVALID_RESPONSE'),
        ),
      );
      expect(c.cachedOffline, isFalse);
      expect(requests, 1);
      expect(await store.cached('A', 'session/old-session'), cached);
    },
  );

  test(
    'independent: malformed slot list cannot poison previously usable cache',
    () async {
      final cached = session('old-session', 'release-old');
      await store.cache('A', 'session/old-session', cached);
      final fresh = copy(cached);
      fresh['slots'] = [1];
      final c = makeController(MockClient((_) async => ok(fresh)));
      Object? failure;
      try {
        await c.prepare('subject', 'topic', 'practice');
      } catch (error) {
        failure = error;
      }
      expect(
        await store.cached('A', 'session/old-session'),
        cached,
        reason:
            'An invalid fresh response must not overwrite a usable cached session',
      );
      expect(
        failure,
        isA<ApiFailure>().having((e) => e.code, 'code', 'INVALID_RESPONSE'),
      );
    },
  );
}
