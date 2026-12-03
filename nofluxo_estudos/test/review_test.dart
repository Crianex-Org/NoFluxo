import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/cupertino.dart';
import 'package:flutter/services.dart';
import 'package:nofluxo_estudos/ui/common.dart';
import 'package:nofluxo_estudos/ui/theme.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:nofluxo_estudos/ui/screens.dart';
import 'package:nofluxo_estudos/ui/reader.dart';
// The app plugin uses this platform interface; tests stub native rendering only.
// ignore: depend_on_referenced_packages
import 'package:webview_flutter_platform_interface/webview_flutter_platform_interface.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/data/links.dart';
import 'package:nofluxo_estudos/data/store.dart';
import 'package:nofluxo_estudos/main.dart';

class ReviewAuth extends AuthGateway {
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
  Future<void> login(String email, String password) async => change('A');
  @override
  Future<void> logout() async => change(null);
}

class DelayedSessionsStore extends StudyStore {
  DelayedSessionsStore(super.db);
  final waiting = Completer<List<String>>();
  @override
  Future<List<String>> sessionKeys(
    String owner,
    String subject,
    String? topic,
    String mode,
  ) => waiting.future;
}

class RouterMemoryStore extends StudyStore {
  RouterMemoryStore(super.db);
  @override
  Future<void> removeAccount(String owner) async {
    prefsByOwner.remove(owner);
    values.removeWhere((key, value) => key.startsWith('$owner/'));
  }

  // Preferences stay in memory like the rest of this fake.
  final prefsByOwner = <String, Json>{};
  @override
  Future<Json?> prefs(String owner) async => prefsByOwner[owner];
  @override
  Future<void> setPrefs(String owner, Json value) async {
    prefsByOwner[owner] = value;
  }

  final values = <String, Json>{};
  @override
  Future<void> cache(String owner, String key, Json value) async {
    values['$owner/$key'] = value;
  }

  @override
  Future<Json?> cached(String owner, String key) async => values['$owner/$key'];
  @override
  Future<List<Json>> sessions(String owner) async => [];
  @override
  Future<List<Json>> studySummaries(
    String owner, {
    required bool exams,
  }) async => [];
  @override
  Future<int> pendingCount(String owner) async => 0;
  @override
  Future<List<Json>> pending(String owner) async => [];
  @override
  Future<List<Json>> exams(String owner) async => [];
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

class ReadingMemoryStore extends RouterMemoryStore {
  ReadingMemoryStore(super.db);
  final operations = <Json>[];
  @override
  Future<Json> enqueue(
    String owner,
    String kind,
    Json body, {
    String? slot,
  }) async {
    final op = <String, dynamic>{
      'owner': owner,
      'kind': kind,
      'event_id': body['event_id'],
      'slot_id': slot,
      'body': body,
      'state': 'queued',
      'ack': null,
    };
    operations.add(op);
    return {...op};
  }

  @override
  Future<Json?> forSlot(String owner, String slot) async => operations
      .where((op) => op['owner'] == owner && op['slot_id'] == slot)
      .lastOrNull;

  @override
  Future<List<Json>> pending(String owner) async => operations
      .where((op) => op['owner'] == owner && op['state'] == 'queued')
      .toList();
  @override
  Future<void> acknowledge(
    String owner,
    String event,
    Json ack, {
    String? expectedAckEventId,
  }) async {
    final op = operations.singleWhere(
      (op) => op['owner'] == owner && op['event_id'] == event,
    );
    op['state'] = 'acked';
    op['ack'] = ack;
  }
}

class SessionAnswerStore extends RouterMemoryStore {
  SessionAnswerStore(super.db);
  Json? answer;
  @override
  Future<Json?> forSlot(String owner, String slot) async => answer;
}

class RendererTelemetryStore extends SessionAnswerStore {
  RendererTelemetryStore(super.db);
  final events = <Json>[];
  final writes = <Future<void>>[];
  @override
  Future<void> record(
    String owner,
    String section,
    String code, {
    int durationMs = 0,
  }) async {
    events.add({'section': section, 'code': code});
    if (code == 'render' || code == 'unexpected') {
      // Renderer bridge signals in these tests run outside the fake widget clock.
      final write = StudyStore(
        db,
      ).record(owner, section, code, durationMs: durationMs);
      writes.add(write);
      await write;
    }
  }
}

class DelayedSlotStore extends RouterMemoryStore {
  DelayedSlotStore(super.db);
  int firstReads = 0;
  final firstAnswer = <String, dynamic>{
    'event_id': 'event-first',
    'state': 'acked',
    'ack': {
      'event_id': 'event-first',
      'correct': true,
      'explanation': 'First explanation',
    },
  };
  @override
  Future<Json?> forSlot(String owner, String slot) async {
    if (slot != 'first-slot') return null;
    firstReads++;
    return firstReads == 1 ? null : firstAnswer;
  }
}

class ReaderTestPlatform extends WebViewPlatform {
  @override
  PlatformWebViewController createPlatformWebViewController(
    PlatformWebViewControllerCreationParams params,
  ) => ReaderTestController(params);
  @override
  PlatformNavigationDelegate createPlatformNavigationDelegate(
    PlatformNavigationDelegateCreationParams params,
  ) => ReaderTestNavigation(params);
  @override
  PlatformWebViewWidget createPlatformWebViewWidget(
    PlatformWebViewWidgetCreationParams params,
  ) => ReaderTestWidget(params);
}

class ReaderTestNavigation extends PlatformNavigationDelegate {
  ReaderTestNavigation(super.params) : super.implementation();
  PageEventCallback? finished;
  @override
  Future<void> setOnNavigationRequest(
    NavigationRequestCallback callback,
  ) async {}
  @override
  Future<void> setOnPageFinished(PageEventCallback callback) async {
    finished = callback;
  }

  @override
  Future<void> setOnWebResourceError(WebResourceErrorCallback callback) async {}
}

class ReaderTestController extends PlatformWebViewController {
  ReaderTestController(super.params) : super.implementation();
  ReaderTestNavigation? navigation;
  JavaScriptChannelParams? renderChannel;
  int documentGeneration = 0;
  Color? background;
  WebViewOverScrollMode? overScroll;
  @override
  Future<void> setJavaScriptMode(JavaScriptMode mode) async {}
  @override
  Future<void> addJavaScriptChannel(JavaScriptChannelParams params) async {
    if (params.name == 'StudyRender') renderChannel = params;
  }

  @override
  Future<void> setPlatformNavigationDelegate(
    PlatformNavigationDelegate delegate,
  ) async {
    navigation = delegate as ReaderTestNavigation;
  }

  @override
  Future<void> setBackgroundColor(Color color) async {
    background = color;
  }

  @override
  Future<void> setOverScrollMode(WebViewOverScrollMode mode) async {
    overScroll = mode;
  }

  @override
  Future<void> loadHtmlString(String html, {String? baseUrl}) async {
    documentGeneration++;
    navigation?.finished?.call('about:blank');
  }

  @override
  Future<void> runJavaScript(String script) async {
    renderChannel?.onMessageReceived(
      JavaScriptMessage(
        message: jsonEncode({
          'generation': documentGeneration,
          'state': 'ready',
          'height': 240,
        }),
      ),
    );
  }
}

class ControlledReaderPlatform extends ReaderTestPlatform {
  late ControlledReaderController reader;
  @override
  PlatformWebViewController createPlatformWebViewController(
    PlatformWebViewControllerCreationParams params,
  ) => reader = ControlledReaderController(params);
}

class ControlledReaderController extends ReaderTestController {
  ControlledReaderController(super.params);
  final channels = <String, JavaScriptChannelParams>{};
  final documents = <String>[];
  bool throwBridge = false;
  @override
  Future<void> addJavaScriptChannel(JavaScriptChannelParams params) async {
    channels[params.name] = params;
  }

  @override
  Future<void> loadHtmlString(String html, {String? baseUrl}) async {
    documents.add(html);
  }

  @override
  Future<void> runJavaScript(String script) async {
    if (throwBridge) throw StateError('Startup bridge unavailable');
  }

  void signal(int generation, String state, {double height = 240}) {
    channels['StudyRender']!.onMessageReceived(
      JavaScriptMessage(
        message: jsonEncode({
          'generation': generation,
          'state': state,
          'height': height,
        }),
      ),
    );
  }
}

class ReaderTestWidget extends PlatformWebViewWidget {
  ReaderTestWidget(super.params) : super.implementation();
  @override
  Widget build(BuildContext context) => const Text('Reader test surface');
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  sqfliteFfiInit();
  late Directory directory;
  late StudyStore store;
  late ReviewAuth auth;
  StudyController? controller;
  setUp(() async {
    // Native JS execution is covered by the real native probe. These widgets
    // control the bridge protocol and avoid decoding a large asset in fake time.
    rootBundle.evict('assets/mathjax/tex-svg-full.js');
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMessageHandler('flutter/assets', (message) async {
          final asset = utf8.decode(
            message!.buffer.asUint8List(
              message.offsetInBytes,
              message.lengthInBytes,
            ),
          );
          if (asset.startsWith('assets/mathjax/')) {
            return ByteData.sublistView(
              Uint8List.fromList(utf8.encode('// trusted protocol fixture')),
            );
          }
          final file = File('build/unit_test_assets/$asset');
          return file.existsSync()
              ? ByteData.sublistView(file.readAsBytesSync())
              : null;
        });
    directory = await Directory.systemTemp.createTemp('nofluxo-review-');
    store = await StudyStore.open(
      factory: databaseFactoryFfi,
      path: '${directory.path}/test.db',
    );
    auth = ReviewAuth();
  });
  tearDown(() async {
    rootBundle.evict('assets/mathjax/tex-svg-full.js');
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMessageHandler('flutter/assets', null);
    controller?.dispose();
    controller = null;
    auth.dispose();
    await store.close();
    await directory.delete(recursive: true);
  });
  Json attempt(String event, String slot) => {
    'event_id': event,
    'session_id': 's',
    'slot_id': slot,
    'answer': 'A',
    'client_answered_at': '2026-10-13T00:00:00Z',
  };

  testWidgets(
    'embedded math is transparent and resizes without acknowledging a new read',
    (tester) async {
      final platform = ControlledReaderPlatform();
      WebViewPlatform.instance = platform;
      await tester.pumpWidget(
        MaterialApp(
          theme: studyTheme(Brightness.dark),
          home: const Scaffold(body: RichStudyText(r'$\frac{1}{x}$')),
        ),
      );
      await tester.pump();
      expect(platform.reader.background, Colors.transparent);
      expect(platform.reader.overScroll, WebViewOverScrollMode.never);
      expect(
        platform.reader.documents.single,
        contains('background:transparent'),
      );
      platform.reader.signal(1, 'resize', height: 999);
      await tester.pump();
      expect(tester.getSize(find.byType(RichStudyText)).height, 64);
      platform.reader.signal(1, 'ready', height: 80);
      await tester.pump();
      expect(tester.getSize(find.byType(RichStudyText)).height, 80);
      platform.reader.signal(1, 'resize', height: 144);
      await tester.pump();
      expect(tester.getSize(find.byType(RichStudyText)).height, 144);
      platform.reader.signal(0, 'resize', height: 400);
      await tester.pump();
      expect(tester.getSize(find.byType(RichStudyText)).height, 144);
      await tester.pumpWidget(const SizedBox.shrink());
    },
  );

  test(
    'feedback ACK identifies its attempt and cannot block later answers',
    () async {
      final sent = <String>[];
      controller = StudyController(
        auth,
        StudyApi(
          Uri.parse('http://127.0.0.1:58430'),
          auth,
          client: MockClient((request) async {
            sent.add(request.url.path);
            final body = jsonDecode(request.body) as Json;
            if (request.url.path.endsWith('/feedback')) {
              return http.Response(
                jsonEncode({
                  'event_id': 'mistake',
                  'classification': body['classification'],
                }),
                200,
              );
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
      await store.enqueue('A', 'feedback', {
        'event_id': 'feedback-operation',
        'attempt_event_id': 'mistake',
        'classification': 'memory',
      });
      await store.enqueue(
        'A',
        'attempt',
        attempt('later', 'slot-later'),
        slot: 'slot-later',
      );
      await controller!.sync();
      expect(
        await store.pending('A'),
        isEmpty,
        reason:
            'A valid server feedback ACK must drain its local operation so later answers are sent.',
      );
      expect(sent, contains('/studies/attempts'));
    },
  );

  test(
    'successful HTTP response without attempt ACK cannot dequeue evidence',
    () async {
      controller = StudyController(
        auth,
        StudyApi(
          Uri.parse('http://127.0.0.1:58430'),
          auth,
          client: MockClient((_) async => http.Response('{}', 200)),
        ),
        store,
      );
      await store.enqueue(
        'A',
        'attempt',
        attempt('missing-ack', 'slot'),
        slot: 'slot',
      );
      await controller!.sync();
      expect(
        (await store.pending('A')).length,
        1,
        reason: 'Transport success alone does not confirm an attempt.',
      );
      expect((await store.forSlot('A', 'slot'))!['ack'], isNull);
    },
  );

  test('attempt ACK requires matching identity and typed correction', () async {
    var response = <String, dynamic>{
      'correct': true,
      'explanation': 'Confirmed',
    };
    controller = StudyController(
      auth,
      StudyApi(
        Uri.parse('http://127.0.0.1:58430'),
        auth,
        client: MockClient(
          (_) async => http.Response(jsonEncode(response), 200),
        ),
      ),
      store,
    );
    await store.enqueue(
      'A',
      'attempt',
      attempt('ack-id', 'slot'),
      slot: 'slot',
    );
    for (final malformed in [
      {'correct': true, 'explanation': 'Confirmed'},
      {'event_id': 'ack-id', 'correct': 'true', 'explanation': 'Confirmed'},
      {'event_id': 'ack-id', 'correct': true, 'explanation': null},
    ]) {
      response = malformed;
      await controller!.sync();
      expect((await store.pending('A')).length, 1);
      expect((await store.forSlot('A', 'slot'))!['ack'], isNull);
    }
    response = {
      'event_id': 'ack-id',
      'correct': true,
      'explanation': 'Confirmed',
    };
    await controller!.sync();
    expect(await store.pending('A'), isEmpty);
  });

  test('local configuration pins dedicated Auth/API ports and root paths', () {
    final valid = {
      'SUPABASE_URL': 'http://127.0.0.1:58421',
      'API_BASE_URL': 'http://127.0.0.1:58430',
      'SUPABASE_ANON_KEY': 'public',
    };
    expect(AppConfig.from(valid).supabaseUrl.port, 58421);
    expect(
      AppConfig.from({
        ...valid,
        'SUPABASE_URL': 'http://10.0.2.2:58421',
        'API_BASE_URL': 'http://10.0.2.2:58430/',
      }).apiUrl.port,
      58430,
    );
    for (final changed in [
      {'SUPABASE_URL': 'http://127.0.0.1:80'},
      {'API_BASE_URL': 'http://127.0.0.1:3325'},
      {'SUPABASE_URL': 'http://127.0.0.1:58421/unrelated'},
      {'API_BASE_URL': 'http://127.0.0.1:58430/unrelated'},
    ]) {
      expect(
        () => AppConfig.from({...valid, ...changed}),
        throwsFormatException,
      );
    }
  });

  test(
    'cached session retrieval rejects account change while SQLite is awaited',
    () async {
      final delayed = DelayedSessionsStore(store.db);
      controller = StudyController(
        auth,
        StudyApi(
          Uri.parse('http://127.0.0.1:58430'),
          auth,
          client: MockClient((_) async => http.Response('{}', 200)),
        ),
        delayed,
      );
      final prepared = controller!.prepare('subject', 'topic', 'practice');
      final expectation = expectLater(prepared, throwsA(isA<AccountChanged>()));
      auth.change('B');
      delayed.waiting.complete(['session/session-A']);
      await expectation;
      await controller!.sync();
    },
  );

  for (final kind in ['theory', 'feedback']) {
    test(
      '$kind semantic ACK must match before dequeuing durable operation',
      () async {
        var valid = false;
        controller = StudyController(
          auth,
          StudyApi(
            Uri.parse('http://127.0.0.1:58430'),
            auth,
            client: MockClient((request) async {
              final b = jsonDecode(request.body) as Json;
              return http.Response(
                jsonEncode(
                  kind == 'theory'
                      ? {'event_id': b['event_id'], 'accepted': valid}
                      : {
                          'event_id': 'mistake',
                          'classification': valid ? 'memory' : 'misread',
                        },
                ),
                200,
              );
            }),
          ),
          store,
        );
        await store.enqueue(
          'A',
          kind,
          kind == 'theory'
              ? {
                  'event_id': 'read',
                  'subject_id': 'subject',
                  'item_id': 'theory',
                  'revision_id': 'revision',
                  'client_read_at': '2026-10-13T00:00:00Z',
                }
              : {
                  'event_id': 'feedback-operation',
                  'attempt_event_id': 'mistake',
                  'classification': 'memory',
                },
        );
        await controller!.sync();
        expect((await store.pending('A')).length, 1);
        expect((await store.pending('A')).single['ack'], isNull);
        valid = true;
        await controller!.sync();
        expect(await store.pending('A'), isEmpty);
      },
    );
  }

  testWidgets('complete reading returns to topic before the server ACK', (
    tester,
  ) async {
    final previousPlatform = WebViewPlatform.instance;
    WebViewPlatform.instance = ReaderTestPlatform();
    addTearDown(() {
      if (previousPlatform != null) {
        WebViewPlatform.instance = previousPlatform;
      }
    });
    final memory = ReadingMemoryStore(store.db);
    final ack = Completer<http.Response>();
    Json? submitted;
    final content = <String, dynamic>{
      'topic': {'title': 'Topic full title'},
      'theories': [
        {
          'item_id': 'theory',
          'revision_id': 'revision',
          'summary': 'Read scope',
          'body_markdown': 'Plain text',
        },
      ],
    };
    controller = StudyController(
      auth,
      StudyApi(
        Uri.parse('http://127.0.0.1:58430'),
        auth,
        client: MockClient((request) async {
          if (request.url.path.endsWith('/theory-reads')) {
            submitted = jsonDecode(request.body) as Json;
            return ack.future;
          }
          if (request.url.path.endsWith('/download')) {
            return http.Response(jsonEncode(content), 200);
          }
          return http.Response('{"subjects":[]}', 200);
        }),
      ),
      memory,
    );
    await tester.pumpWidget(StudyApp(controller: controller!));
    await tester.pumpAndSettle();
    final router = GoRouter.of(tester.element(find.byType(StudyShell)));
    unawaited(router.push('/topic/subject/topic'));
    await tester.pumpAndSettle();
    final topicState = tester.state(find.byType(TopicScreen));
    unawaited(router.push('/theory/subject/topic/theory'));
    for (
      var i = 0;
      i < 20 && find.byKey(const Key('finish-theory')).evaluate().isEmpty;
      i++
    ) {
      await tester.pump(const Duration(milliseconds: 100));
    }
    final finish = find.byKey(const Key('finish-theory'));
    expect(finish, findsOneWidget);
    for (
      var i = 0;
      i < 20 && tester.widget<FilledButton>(finish).onPressed == null;
      i++
    ) {
      await tester.pump(const Duration(milliseconds: 100));
    }
    expect(tester.widget<FilledButton>(finish).onPressed, isNotNull);
    await tester.tap(finish);
    await tester.pumpAndSettle();
    expect(submitted, isNotNull);
    expect(controller!.syncing, isTrue);
    expect(find.byType(TheoryScreen), findsNothing);
    expect(tester.state(find.byType(TopicScreen)), same(topicState));
    expect(memory.operations.single['state'], 'queued');
    ack.complete(
      http.Response(
        jsonEncode({'event_id': submitted!['event_id'], 'accepted': true}),
        200,
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byType(TheoryScreen), findsNothing);
    expect(tester.state(find.byType(TopicScreen)), same(topicState));
    expect(memory.operations.single['state'], 'acked');
    expect(memory.operations.single['ack']['accepted'], isTrue);
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox());
    controller!.dispose();
    controller = null;
  });

  testWidgets('theory completion requires the current reader to be ready', (
    tester,
  ) async {
    final platform = ControlledReaderPlatform();
    WebViewPlatform.instance = platform;
    final memory = ReadingMemoryStore(store.db);
    controller = StudyController(
      auth,
      StudyApi(
        Uri.parse('http://127.0.0.1:58430'),
        auth,
        client: MockClient((request) async {
          if (request.url.path.endsWith('/download')) {
            return http.Response(
              jsonEncode({
                'theories': [
                  {
                    'item_id': 'theory',
                    'revision_id': 'revision',
                    'body_markdown': r'\(x^2\)',
                  },
                ],
              }),
              200,
            );
          }
          if (request.url.path.endsWith('/theory-reads')) {
            return http.Response(
              jsonEncode({
                'event_id': (jsonDecode(request.body) as Json)['event_id'],
                'accepted': true,
              }),
              200,
            );
          }
          return http.Response('{"subjects":[]}', 200);
        }),
      ),
      memory,
    );
    await tester.pumpWidget(StudyApp(controller: controller!));
    await tester.pumpAndSettle();
    final router = GoRouter.of(tester.element(find.byType(StudyShell)));
    unawaited(router.push('/theory/subject/topic/theory'));
    for (
      var i = 0;
      i < 20 && find.byType(TheoryReader).evaluate().isEmpty;
      i++
    ) {
      await tester.pump(const Duration(milliseconds: 100));
    }
    await tester.pump();
    final finish = find.byKey(const Key('finish-theory'));
    expect(tester.widget<FilledButton>(finish).onPressed, isNull);
    await tester.tap(finish);
    await tester.pump();
    expect(memory.operations, isEmpty);
    platform.reader.signal(1, 'error');
    await tester.pump();
    expect(find.text('Não foi possível abrir o conteúdo.'), findsOneWidget);
    expect(tester.widget<FilledButton>(finish).onPressed, isNull);
    await tester.tap(finish);
    await tester.pump();
    expect(memory.operations, isEmpty);
    platform.reader.signal(1, 'ready');
    await tester.pump();
    expect(tester.widget<FilledButton>(finish).onPressed, isNotNull);
    await tester.tap(finish);
    await tester.pumpAndSettle();
    expect(memory.operations.single['state'], 'acked');
    expect(find.byType(TheoryScreen), findsNothing);
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox());
    controller!.dispose();
    controller = null;
  });

  testWidgets('late previous-slot ACK cannot grade the next question', (
    tester,
  ) async {
    final memory = DelayedSlotStore(store.db);
    await memory.cache('A', 'session/session', {
      'id': 'session',
      'subject_id': 'subject',
      'mode': 'practice',
      'slots': [
        {
          'id': 'first-slot',
          'ack': null,
          'question': {'stem': 'First question', 'format': 'CE'},
        },
        {
          'id': 'second-slot',
          'ack': null,
          'question': {'stem': 'Second question', 'format': 'CE'},
        },
      ],
    });
    controller = StudyController(
      auth,
      StudyApi(
        Uri.parse('http://127.0.0.1:58430'),
        auth,
        client: MockClient((_) async => http.Response('{"subjects":[]}', 200)),
      ),
      memory,
    );
    await tester.pumpWidget(StudyApp(controller: controller!));
    await tester.pumpAndSettle();
    final router = GoRouter.of(tester.element(find.byType(StudyShell)));
    unawaited(router.push('/session/session'));
    await tester.pumpAndSettle();
    // Acknowledged feedback is read in its drawer, never inline in the quiz.
    final firstExplanation = find.byWidgetPredicate(
      (w) => w is RichStudyText && w.source == 'First explanation',
    );
    expect(firstExplanation, findsNothing);
    await tester.tap(find.byKey(const Key('open-explanation')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('explanation-drawer')), findsOneWidget);
    expect(firstExplanation, findsOneWidget);
    await tester.tap(find.byKey(const Key('close-explanation')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('explanation-drawer')), findsNothing);
    expect(find.text('First question'), findsOneWidget);
    await tester.tap(find.byKey(const Key('next-question')));
    await tester.pumpAndSettle();
    expect(find.text('Second question'), findsOneWidget);
    controller!.operationResult.value = {
      ...memory.firstAnswer,
      'kind': 'attempt',
      'slot_id': 'first-slot',
      'body': {'session_id': 'session'},
    };
    await tester.pumpAndSettle();
    expect(find.text('First explanation'), findsNothing);
    expect(find.text('Resposta correta'), findsNothing);
    expect(firstExplanation, findsNothing);
    expect(find.byKey(const Key('open-explanation')), findsNothing);
    expect(find.byKey(const Key('confirm-answer')), findsOneWidget);
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox());
    controller!.dispose();
    controller = null;
  });

  testWidgets('rapid repeated Continue cannot skip the unanswered next slot', (
    tester,
  ) async {
    final memory = DelayedSlotStore(store.db);
    await memory.cache('A', 'session/session', {
      'id': 'session',
      'subject_id': 'subject',
      'mode': 'practice',
      'slots': [
        {
          'id': 'first-slot',
          'ack': null,
          'question': {'stem': 'First question', 'format': 'CE'},
        },
        {
          'id': 'second-slot',
          'ack': null,
          'question': {'stem': 'Second question', 'format': 'CE'},
        },
      ],
    });
    controller = StudyController(
      auth,
      StudyApi(
        Uri.parse('http://127.0.0.1:58430'),
        auth,
        client: MockClient((_) async => http.Response('{"subjects":[]}', 200)),
      ),
      memory,
    );
    await tester.pumpWidget(StudyApp(controller: controller!));
    await tester.pumpAndSettle();
    final router = GoRouter.of(tester.element(find.byType(StudyShell)));
    unawaited(router.push('/session/session'));
    await tester.pumpAndSettle();
    // Acknowledged feedback is read in its drawer, never inline in the quiz.
    final firstExplanation = find.byWidgetPredicate(
      (w) => w is RichStudyText && w.source == 'First explanation',
    );
    expect(firstExplanation, findsNothing);
    await tester.tap(find.byKey(const Key('open-explanation')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('explanation-drawer')), findsOneWidget);
    expect(firstExplanation, findsOneWidget);
    await tester.tap(find.byKey(const Key('close-explanation')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('explanation-drawer')), findsNothing);
    expect(find.text('First question'), findsOneWidget);
    // Two input callbacks arrive before the scheduled repaint disables the old button.
    final continueAction = tester
        .widget<FilledButton>(find.byKey(const Key('next-question')))
        .onPressed!;
    continueAction();
    continueAction();
    await tester.pumpAndSettle();
    expect(find.text('Second question'), findsOneWidget);
    expect(find.byKey(const Key('session-done')), findsNothing);
    expect(firstExplanation, findsNothing);
    expect(find.byKey(const Key('open-explanation')), findsNothing);
    expect(find.byKey(const Key('confirm-answer')), findsOneWidget);
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox());
    controller!.dispose();
    controller = null;
  });

  for (final fixture in [
    {'format': 'CE', 'correct_answer': false, 'label': 'Errado'},
    {'format': 'ABCDE', 'correct_answer': 'B', 'label': 'B'},
  ]) {
    testWidgets(
      '${fixture['format']} correct answer appears only after acknowledged grading',
      (tester) async {
        final memory = ReadingMemoryStore(store.db);
        final correction = Completer<http.Response>();
        Json? submitted;
        await memory.cache('A', 'session/session', {
          'id': 'session',
          'subject_id': 'subject',
          'mode': 'practice',
          'slots': [
            {
              'id': 'slot',
              'ack': null,
              'question': {
                'stem': 'Question to review',
                'format': fixture['format'],
                'options': [
                  {'id': 'A', 'text': 'First option'},
                  {'id': 'B', 'text': 'Second option'},
                ],
              },
            },
          ],
        });
        controller = StudyController(
          auth,
          StudyApi(
            Uri.parse('http://127.0.0.1:58430'),
            auth,
            client: MockClient((request) async {
              if (request.url.path.endsWith('/attempts')) {
                submitted = jsonDecode(request.body) as Json;
                return correction.future;
              }
              return http.Response('{"subjects":[]}', 200);
            }),
          ),
          memory,
        );
        await tester.pumpWidget(StudyApp(controller: controller!));
        await tester.pumpAndSettle();
        final router = GoRouter.of(tester.element(find.byType(StudyShell)));
        unawaited(router.push('/session/session'));
        await tester.pumpAndSettle();
        Finder correctLabel() => find.byWidgetPredicate(
          (w) => w is Text && (w.data ?? '').startsWith('Resposta correta:'),
        );
        expect(correctLabel(), findsNothing);
        final option = fixture['format'] == 'CE' ? 'true' : 'A';
        await tester.tap(find.byKey(Key('answer-$option')));
        await tester.pump();
        await tester.tap(find.byKey(const Key('confirm-answer')));
        await tester.pumpAndSettle();
        expect(correctLabel(), findsNothing);
        expect(
          find.text(
            'Resposta salva. A correção ficará disponível ao sincronizar.',
          ),
          findsOneWidget,
        );
        expect(submitted, isNotNull);
        expect(memory.operations.single['state'], 'queued');
        expect(
          tester
              .widget<FilledButton>(find.byKey(const Key('next-question')))
              .onPressed,
          isNotNull,
        );
        correction.complete(
          http.Response(
            jsonEncode({
              'event_id': submitted!['event_id'],
              'correct': false,
              'correct_answer': fixture['correct_answer'],
              'explanation': 'Explanation',
            }),
            200,
          ),
        );
        await tester.pumpAndSettle();
        expect(
          find.byWidgetPredicate(
            (w) =>
                w is Text &&
                (w.data ?? '').startsWith(
                  'Resposta correta: ${fixture['label']}',
                ),
          ),
          findsOneWidget,
        );
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());
        controller!.dispose();
        controller = null;
      },
    );
  }

  for (final mode in ['practice', 'general', 'diagnostic', 'review']) {
    testWidgets(
      'question renderer counters belong to $mode while offstage theory keeps its scope',
      (tester) async {
        WebViewPlatform.instance = ControlledReaderPlatform();
        final memory = RendererTelemetryStore(store.db);
        await memory.cache('A', 'session/session', {
          'id': 'session',
          'subject_id': 'subject',
          'topic_revision_id': 'topic',
          'mode': mode,
          'question_count': 1,
          'slots': [
            {
              'id': 'slot',
              'ack': null,
              'question': {
                'stem': r'\(x^2\)',
                'format': 'ABCDE',
                'options': [
                  {'id': 'A', 'text': r'\(\ce{H2O}\)'},
                  {'id': 'B', 'text': 'Other answer'},
                ],
              },
            },
          ],
        });
        controller = StudyController(
          auth,
          StudyApi(
            Uri.parse('http://127.0.0.1:58430'),
            auth,
            client: MockClient(
              (request) async => http.Response(
                jsonEncode(
                  request.url.path.endsWith('/download')
                      ? {
                          'theories': [
                            {
                              'item_id': 'theory',
                              'revision_id': 'revision',
                              'body_markdown': r'\(z^2\)',
                            },
                          ],
                        }
                      : {'subjects': []},
                ),
                200,
              ),
            ),
          ),
          memory,
        );
        await tester.pumpWidget(StudyApp(controller: controller!));
        await tester.pumpAndSettle();
        final router = GoRouter.of(tester.element(find.byType(StudyShell)));
        unawaited(router.push('/theory/subject/topic/theory'));
        for (
          var i = 0;
          i < 20 && find.byType(TheoryReader).evaluate().isEmpty;
          i++
        ) {
          await tester.pump(const Duration(milliseconds: 100));
        }
        await tester.pump();
        final theoryState = tester.state<TheoryReaderState>(
          find.byType(TheoryReader),
        );
        final theoryBridge =
            theoryState.controller.platform as ControlledReaderController;
        unawaited(router.push('/session/session'));
        for (
          var i = 0;
          i < 20 && find.byType(TheoryReader).evaluate().length != 2;
          i++
        ) {
          await tester.pump(const Duration(milliseconds: 100));
        }
        await tester.pump();
        expect(find.byType(TheoryReader), findsNWidgets(2));
        expect(theoryState.mounted, isTrue);
        expect(controller!.currentSection, mode);
        expect(
          memory.events.any(
            (event) => event['section'] == mode && event['code'] == 'open',
          ),
          isTrue,
        );
        final stem =
            tester
                    .state<TheoryReaderState>(find.byType(TheoryReader).at(0))
                    .controller
                    .platform
                as ControlledReaderController;
        final option =
            tester
                    .state<TheoryReaderState>(find.byType(TheoryReader).at(1))
                    .controller
                    .platform
                as ControlledReaderController;
        await tester.runAsync(() async {
          theoryBridge.signal(1, 'error');
          stem.signal(1, 'ready');
          option.signal(1, 'error');
          await Future.wait(memory.writes);
        });
        await tester.pump();
        final rows = await tester.runAsync(
          () => store.db.query('counters', where: 'owner=?', whereArgs: ['A']),
        );
        expect(
          rows!
              .map((row) => '${row['section']}/${row['code']}/${row['count']}')
              .toSet(),
          {'theory/unexpected/1', '$mode/render/1', '$mode/unexpected/1'},
        );
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());
        controller!.dispose();
        controller = null;
      },
    );
  }

  testWidgets(
    'history formula and explanation renderer counters stay in history',
    (tester) async {
      WebViewPlatform.instance = ControlledReaderPlatform();
      final memory = RendererTelemetryStore(store.db);
      controller = StudyController(
        auth,
        StudyApi(
          Uri.parse('http://127.0.0.1:58430'),
          auth,
          client: MockClient(
            (request) async => http.Response(
              jsonEncode(
                request.url.path.endsWith('/history')
                    ? {
                        'items': [
                          {
                            'correct': false,
                            'stem': r'\(x^2\)',
                            'explanation': r'\(\ce{H2O}\)',
                            'accepted_at': '2026-10-13T00:00:00Z',
                          },
                        ],
                      }
                    : {'subjects': []},
              ),
              200,
            ),
          ),
        ),
        memory,
      );
      await tester.pumpWidget(StudyApp(controller: controller!));
      await tester.pumpAndSettle();
      final router = GoRouter.of(tester.element(find.byType(StudyShell)));
      unawaited(router.push('/history/subject'));
      for (
        var i = 0;
        i < 20 && find.byType(TheoryReader).evaluate().length != 1;
        i++
      ) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      await tester.pump();
      expect(find.byType(HistoryScreen), findsOneWidget);
      expect(find.byType(TheoryReader), findsOneWidget);
      expect(
        find.byWidgetPredicate(
          (w) => w is RichStudyText && w.source == r'\(\ce{H2O}\)',
        ),
        findsNothing,
      );
      await tester.ensureVisible(find.text('Ver explicação'));
      await tester.tap(find.text('Ver explicação'));
      // Controlled readers intentionally stay loading until the explicit bridge
      // signals below, so use bounded pumps rather than pumpAndSettle.
      for (
        var i = 0;
        i < 20 && find.byType(TheoryReader).evaluate().length != 2;
        i++
      ) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      await tester.pump(const Duration(milliseconds: 400));
      expect(find.byKey(const Key('explanation-drawer')), findsOneWidget);
      expect(find.byType(TheoryReader), findsNWidgets(2));
      expect(controller!.currentSection, 'history');
      expect(
        memory.events.any(
          (event) => event['section'] == 'history' && event['code'] == 'open',
        ),
        isTrue,
      );
      final stem =
          tester
                  .state<TheoryReaderState>(find.byType(TheoryReader).at(0))
                  .controller
                  .platform
              as ControlledReaderController;
      final explanation =
          tester
                  .state<TheoryReaderState>(find.byType(TheoryReader).at(1))
                  .controller
                  .platform
              as ControlledReaderController;
      await tester.runAsync(() async {
        stem.signal(1, 'ready');
        explanation.signal(1, 'error');
        await Future.wait(memory.writes);
      });
      await tester.pump();
      final rows = await tester.runAsync(
        () => store.db.query('counters', where: 'owner=?', whereArgs: ['A']),
      );
      expect(
        rows!
            .map((row) => '${row['section']}/${row['code']}/${row['count']}')
            .toSet(),
        {'history/render/1', 'history/unexpected/1'},
      );
      expect(tester.takeException(), isNull);
      await tester.tap(find.byKey(const Key('close-explanation')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('explanation-drawer')), findsNothing);
      expect(find.byType(HistoryScreen), findsOneWidget);
      expect(controller!.currentSection, 'history');
      await tester.pumpWidget(const SizedBox());
      controller!.dispose();
      controller = null;
    },
  );

  Future<void> mountReader(
    WidgetTester tester,
    ControlledReaderPlatform platform, {
    String source = r'\(x^2\)',
    int expectedDocuments = 1,
  }) async {
    WebViewPlatform.instance = platform;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: TheoryReader(source: source)),
      ),
    );
    await tester.pump();
    expect(platform.reader.documents.length, expectedDocuments);
  }

  testWidgets('reader waits for matching MathJax readiness after page finish', (
    tester,
  ) async {
    final platform = ControlledReaderPlatform();
    await mountReader(tester, platform);
    platform.reader.navigation!.finished!('about:blank');
    await tester.pump();
    expect(find.byType(LinearProgressIndicator), findsOneWidget);
    platform.reader.signal(1, 'ready');
    await tester.pump();
    expect(find.byType(LinearProgressIndicator), findsNothing);
    expect(find.text('Não foi possível abrir o conteúdo.'), findsNothing);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets(
    'reader rejects stale completion and resets errors on new source',
    (tester) async {
      final platform = ControlledReaderPlatform();
      await mountReader(tester, platform);
      platform.reader.signal(1, 'error');
      await tester.pump();
      expect(find.text('Não foi possível abrir o conteúdo.'), findsOneWidget);
      await mountReader(
        tester,
        platform,
        source: r'\(y^2\)',
        expectedDocuments: 2,
      );
      expect(platform.reader.documents.length, 2);
      expect(find.text('Não foi possível abrir o conteúdo.'), findsNothing);
      expect(find.byType(LinearProgressIndicator), findsOneWidget);
      platform.reader.signal(1, 'ready');
      platform.reader.signal(1, 'error');
      await tester.pump();
      expect(find.byType(LinearProgressIndicator), findsOneWidget);
      expect(find.text('Não foi possível abrir o conteúdo.'), findsNothing);
      platform.reader.signal(2, 'ready');
      await tester.pump();
      expect(find.byType(LinearProgressIndicator), findsNothing);
      await tester.pumpWidget(const SizedBox());
    },
  );

  testWidgets(
    'reader surfaces JavaScript bridge failure and bounded startup timeout',
    (tester) async {
      final platform = ControlledReaderPlatform();
      await mountReader(tester, platform);
      platform.reader.throwBridge = true;
      platform.reader.navigation!.finished!('about:blank');
      await tester.pump();
      expect(tester.takeException(), isNull);
      expect(find.text('Não foi possível abrir o conteúdo.'), findsOneWidget);
      platform.reader.throwBridge = false;
      await mountReader(
        tester,
        platform,
        source: r'\(z^2\)',
        expectedDocuments: 2,
      );
      expect(find.byType(LinearProgressIndicator), findsOneWidget);
      await tester.pump(const Duration(seconds: 16));
      expect(find.byType(LinearProgressIndicator), findsNothing);
      expect(find.text('Não foi possível abrir o conteúdo.'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    },
  );

  for (final brightness in Brightness.values) {
    testWidgets('iOS ${brightness.name} native header remains readable', (
      tester,
    ) async {
      final theme = studyTheme(
        brightness,
      ).copyWith(platform: TargetPlatform.iOS);
      await tester.pumpWidget(
        MaterialApp(
          theme: theme,
          home: MediaQuery(
            data: MediaQueryData(platformBrightness: brightness),
            child: const StudyPage(
              title: 'Meu progresso',
              children: [Text('Conteúdo')],
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      final navigation = tester.widget<CupertinoSliverNavigationBar>(
        find.byType(CupertinoSliverNavigationBar),
      );
      final context = tester.element(find.byType(CupertinoSliverNavigationBar));
      final background = CupertinoDynamicColor.resolve(
        navigation.backgroundColor ??
            CupertinoTheme.of(context).barBackgroundColor,
        context,
      );
      final titleContext = tester.element(find.text('Meu progresso').last);
      final titleColor = CupertinoDynamicColor.resolve(
        DefaultTextStyle.of(titleContext).style.color!,
        titleContext,
      );
      final blended = Color.alphaBlend(
        background,
        theme.scaffoldBackgroundColor,
      );
      final light = titleColor.computeLuminance();
      final dark = blended.computeLuminance();
      final contrast =
          ((light > dark ? light : dark) + .05) /
          ((light > dark ? dark : light) + .05);
      expect(
        contrast,
        greaterThanOrEqualTo(4.5),
        reason:
            'Native header title must remain readable in the selected theme.',
      );
      expect(
        navigation.brightness,
        brightness,
        reason: 'Status bar appearance must follow the rendered header theme.',
      );
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
    });
  }

  testWidgets(
    'logout from Account resets router without null-owner listener failure',
    (tester) async {
      controller = StudyController(
        auth,
        StudyApi(
          Uri.parse('http://127.0.0.1:58430'),
          auth,
          client: MockClient((request) async {
            if (request.url.path.endsWith('/telemetry/batches')) {
              final b = jsonDecode(request.body) as Json;
              return http.Response(
                jsonEncode({
                  'accepted': true,
                  'sequence': b['sequence'],
                  'device_id': b['device_id'],
                }),
                200,
              );
            }
            return http.Response('{"subjects":[]}', 200);
          }),
        ),
        RouterMemoryStore(store.db),
      );
      await tester.pumpWidget(StudyApp(controller: controller!));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Conta').last);
      await tester.pumpAndSettle();
      // Logout is the last item of the account page (design 15/10).
      await tester.scrollUntilVisible(
        find.byKey(const Key('logout')),
        300,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.byKey(const Key('logout')), findsOneWidget);
      await tester.tap(find.byKey(const Key('logout')));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.byKey(const Key('login-submit')), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      controller!.dispose();
      controller = null;
    },
  );

  testWidgets(
    'Account links to the public support, privacy and deletion pages',
    (tester) async {
      final opened = <Uri>[];
      final original = openExternal;
      var result = true;
      openExternal = (uri) async {
        opened.add(uri);
        return result;
      };
      addTearDown(() => openExternal = original);
      controller = StudyController(
        auth,
        StudyApi(
          Uri.parse('http://127.0.0.1:58430'),
          auth,
          client: MockClient((request) async {
            if (request.url.path.endsWith('/telemetry/batches')) {
              final b = jsonDecode(request.body) as Json;
              return http.Response(
                jsonEncode({
                  'accepted': true,
                  'sequence': b['sequence'],
                  'device_id': b['device_id'],
                }),
                200,
              );
            }
            return http.Response('{"subjects":[]}', 200);
          }),
        ),
        RouterMemoryStore(store.db),
      );
      await tester.pumpWidget(StudyApp(controller: controller!));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Conta').last);
      await tester.pumpAndSettle();
      for (final key in ['open-support', 'open-privacy', 'open-deletion']) {
        await tester.scrollUntilVisible(
          find.byKey(Key(key)),
          300,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.tap(find.byKey(Key(key)));
        await tester.pumpAndSettle();
      }
      expect(opened, [
        StudyLinks.support,
        StudyLinks.privacy,
        StudyLinks.deletion,
      ]);
      expect(
        opened.take(2).map((u) => '$u'),
        everyElement(startsWith('https://no-fluxo.crianex.com/estudos/')),
      );
      // The deletion tile opens the site's public deletion page (absolute URL).
      expect('${opened.last}', 'https://no-fluxo.crianex.com/excluir-conta');
      expect(find.text('Excluir conta'), findsOneWidget);
      // A device without a browser gets a readable fallback, not silence.
      result = false;
      await tester.tap(find.byKey(const Key('open-privacy')));
      await tester.pump();
      expect(find.textContaining('no-fluxo.crianex.com'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      controller!.dispose();
      controller = null;
    },
  );
}
