import 'dart:async';
import 'dart:convert';
import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/data/comment_filter.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/data/links.dart';
import 'package:nofluxo_estudos/data/store.dart';
import 'package:nofluxo_estudos/main.dart';
import 'package:nofluxo_estudos/ui/common.dart';
import 'package:nofluxo_estudos/ui/community.dart';
import 'package:nofluxo_estudos/ui/theme.dart';

// Plan 2026-10-18 (comments: block, filter, delete, report) 8.3 "Flutter" and
// the production addendum (GET community/status). The vector tests of the filter
// live in comment_filter_test.dart.

class _Auth extends AuthGateway {
  String? user = 'A';
  @override
  String? get account => user;
  @override
  String? get token => user == null ? null : 'token-$user';
  @override
  String? get email => user == null ? null : '$user@example.test';
  @override
  Future<void> login(String email, String password) async {}
  @override
  Future<void> logout() async {}
}

/// Memory store with the same eviction rule as [StudyStore.evictComments].
class _MemStore extends StudyStore {
  _MemStore(super.db);
  final values = <String, Json>{};
  final records = <String>[];
  final prefsByOwner = <String, Json>{};
  int evictions = 0;
  @override
  Future<Json?> prefs(String owner) async => prefsByOwner[owner];
  @override
  Future<void> setPrefs(String owner, Json value) async {
    prefsByOwner[owner] = value;
  }

  @override
  Future<void> cache(String owner, String key, Json value) async {
    values['$owner/$key'] = value;
  }

  @override
  Future<Json?> cached(String owner, String key) async => values['$owner/$key'];
  @override
  Future<void> evictComments(String owner) async {
    evictions++;
    values.removeWhere(
      (key, _) =>
          key.startsWith('$owner/subjects/') && key.contains('/comments'),
    );
  }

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
  }) async {
    records.add('$section/$code');
  }

  @override
  Future<void> freezeTelemetry(String owner, String platform) async {}
  @override
  Future<List<Json>> telemetry(String owner) async => [];
}

const cp = 'subjects/s/content/i/comments';

class _Backend {
  final calls = <String>[];
  final bodies = <String, List<Json>>{};
  final routes = <String, FutureOr<http.Response> Function(http.Request)>{};
  Json status = {'comments': true, 'rules_version': 'v1'};
  int statusCode = 200;
  Json page = {'terms_required': false, 'terms_version': 'v1'};
  List<Json> items = [
    {
      'id': 'c1',
      'parent_id': null,
      'body': 'Texto do outro',
      'own': false,
      'likes': 2,
      'liked': false,
    },
    {
      'id': 'c2',
      'parent_id': null,
      'body': 'Meu comentário',
      'own': true,
      'status': 'visible',
      'likes': 0,
      'liked': false,
    },
  ];

  http.Response json(Object body, [int code = 200]) => http.Response(
    jsonEncode(body),
    code,
    headers: {'content-type': 'application/json; charset=utf-8'},
  );
  http.Response fail(int code, String error) => json({'error': error}, code);
  int count(String prefix) => calls.where((c) => c.startsWith(prefix)).length;

  Future<http.Response> handle(http.Request r) async {
    final path = r.url.path.replaceFirst('/studies/', '');
    final key = '${r.method} $path';
    calls.add(r.url.hasQuery ? '$key?${r.url.query}' : key);
    if (r.method == 'POST') (bodies[key] ??= []).add(jsonDecode(r.body));
    final route = routes[key];
    if (route != null) return route(r);
    if (key == 'GET community/status') return json(status, statusCode);
    if (key == 'GET $cp') {
      return json({...page, 'items': items, 'next_before': null});
    }
    if (r.method == 'POST') return json({'accepted': true});
    return fail(404, 'NOT_FOUND');
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  sqfliteFfiInit();
  late StudyStore real;
  late _MemStore store;
  late _Auth auth;
  late _Backend b;
  late List<Uri> opened;
  late Future<bool> Function(Uri) originalOpen;
  late List<String> announcements;
  StudyController? c;

  setUp(() async {
    real = await StudyStore.open(
      factory: databaseFactoryFfi,
      path: inMemoryDatabasePath,
    );
    store = _MemStore(real.db);
    auth = _Auth();
    b = _Backend();
    opened = [];
    announcements = [];
    originalOpen = openExternal;
    openExternal = (uri) async {
      opened.add(uri);
      return true;
    };
  });
  tearDown(() async {
    openExternal = originalOpen;
    c?.dispose();
    c = null;
    auth.dispose();
    await real.close();
  });

  StudyController controller() => c ??= StudyController(
    auth,
    StudyApi(
      Uri.parse('http://127.0.0.1:58430'),
      auth,
      client: MockClient(b.handle),
    ),
    store,
  );

  /// Opens the comments screen pushed over a launcher (so "close" is visible).
  Future<void> launch(
    WidgetTester tester, {
    TargetPlatform platform = TargetPlatform.android,
    Brightness brightness = Brightness.light,
    double scale = 1,
    bool still = true,
    Size size = const Size(400, 1400),
  }) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = size;
    addTearDown(tester.view.reset);
    tester.binding.defaultBinaryMessenger.setMockDecodedMessageHandler<dynamic>(
      SystemChannels.accessibility,
      (message) async {
        if (message is Map && message['type'] == 'announce') {
          announcements.add((message['data'] as Map)['message'] as String);
        }
        return null;
      },
    );
    final c = controller();
    await tester.pumpWidget(
      MaterialApp(
        theme: studyTheme(brightness).copyWith(platform: platform),
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(context).copyWith(
            textScaler: TextScaler.linear(scale),
            disableAnimations: still,
          ),
          child: child!,
        ),
        home: Builder(
          builder: (context) => Scaffold(
            body: Center(
              child: TextButton(
                onPressed: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) =>
                        CommentsScreen(c: c, subject: 's', item: 'i'),
                  ),
                ),
                child: const Text('abrir'),
              ),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('abrir'));
    await tester.pumpAndSettle();
  }

  Future<void> menu(WidgetTester tester, int index) async {
    await tester.tap(find.byTooltip('Mais ações do comentário').at(index));
    await tester.pumpAndSettle();
  }

  /// Closes the top sheet or dialog like the back button does.
  Future<void> dismiss(WidgetTester tester) async {
    tester.state<NavigatorState>(find.byType(Navigator).first).pop();
    await tester.pumpAndSettle();
  }

  Future<void> tapText(WidgetTester tester, String label) async {
    await tester.ensureVisible(find.text(label).last);
    await tester.pumpAndSettle();
    await tester.tap(find.text(label).last);
    await tester.pumpAndSettle();
  }

  Future<void> typeAndSend(WidgetTester tester, String value) async {
    await tester.scrollUntilVisible(
      find.byKey(const Key('comment-text')),
      300,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.enterText(find.byKey(const Key('comment-text')), value);
    await tester.pump();
    await tester.ensureVisible(find.byKey(const Key('comment-send')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('comment-send')));
    await tester.pumpAndSettle();
  }

  String? fieldError(WidgetTester tester) => tester
      .widget<TextField>(find.byKey(const Key('comment-text')))
      .decoration
      ?.errorText;

  final platforms = [TargetPlatform.iOS, TargetPlatform.android];

  /// A widget test that also stops the controller's 3-minute sync timer.
  void scenario(String name, Future<void> Function(WidgetTester) body) {
    testWidgets(name, (tester) async {
      await body(tester);
      await tester.pumpWidget(const SizedBox());
      c?.dispose();
      c = null;
    });
  }

  scenario(
    'likes render before the reply, reconcile and roll back without reloading',
    (tester) async {
      final response = Completer<http.Response>();
      b.routes['POST $cp/c1/like'] = (_) => response.future;
      await launch(tester);
      final initialReads = b.count('GET $cp');
      await tester.tap(find.text('Curtir · 2'));
      await tester.pump();
      expect(find.text('Curtido · 3'), findsOneWidget);
      expect(response.isCompleted, isFalse);
      response.complete(b.json({'accepted': true, 'liked': true, 'likes': 4}));
      await tester.pumpAndSettle();
      expect(find.text('Curtido · 4'), findsOneWidget);
      b.routes['POST $cp/c1/like'] = (_) => b.fail(503, 'UNAVAILABLE');
      await tester.tap(find.text('Curtido · 4'));
      await tester.pumpAndSettle();
      expect(find.text('Curtido · 4'), findsOneWidget);
      expect(b.count('GET $cp'), initialReads);
    },
  );

  group('menu', () {
    for (final platform in platforms) {
      scenario('own and other comments get different actions on $platform', (
        tester,
      ) async {
        await launch(tester, platform: platform);
        // Denunciar left the row of buttons: it only lives in the menu now.
        expect(find.widgetWithText(TextButton, 'Denunciar'), findsNothing);
        expect(find.byTooltip('Mais ações do comentário'), findsNWidgets(2));
        await menu(tester, 0);
        expect(find.text('Denunciar…'), findsOneWidget);
        expect(find.text('Bloquear autor'), findsOneWidget);
        expect(find.text('Apagar comentário'), findsNothing);
        expect(
          find.byType(CupertinoActionSheet),
          platform == TargetPlatform.iOS ? findsOneWidget : findsNothing,
        );
        if (platform == TargetPlatform.iOS) {
          expect(find.text('Cancelar'), findsOneWidget);
          await tapText(tester, 'Cancelar');
        } else {
          await dismiss(tester);
        }
        expect(find.text('Denunciar…'), findsNothing);
        await menu(tester, 1);
        expect(find.text('Apagar comentário'), findsOneWidget);
        expect(find.text('Denunciar…'), findsNothing);
        expect(find.text('Bloquear autor'), findsNothing);
        expect(b.calls.where((x) => x.startsWith('POST')), isEmpty);
      });
    }

    scenario('destructive styles: iOS action sheet and dialog', (tester) async {
      await launch(tester, platform: TargetPlatform.iOS);
      await menu(tester, 0);
      expect(
        tester
            .widget<CupertinoActionSheetAction>(
              find.widgetWithText(CupertinoActionSheetAction, 'Bloquear autor'),
            )
            .isDestructiveAction,
        isTrue,
      );
      expect(
        tester
            .widget<CupertinoActionSheetAction>(
              find.widgetWithText(CupertinoActionSheetAction, 'Denunciar…'),
            )
            .isDestructiveAction,
        isFalse,
      );
      await tapText(tester, 'Bloquear autor');
      expect(find.text('Bloquear este autor?'), findsOneWidget);
      expect(
        find.textContaining(
          'Ele não é avisado. Você pode desbloquear em Conta',
        ),
        findsOneWidget,
      );
      expect(
        tester
            .widget<CupertinoDialogAction>(
              find.widgetWithText(CupertinoDialogAction, 'Bloquear'),
            )
            .isDestructiveAction,
        isTrue,
      );
      await tapText(tester, 'Cancelar');
      expect(b.count('POST'), 0);
      await menu(tester, 1);
      expect(
        tester
            .widget<CupertinoActionSheetAction>(
              find.widgetWithText(
                CupertinoActionSheetAction,
                'Apagar comentário',
              ),
            )
            .isDestructiveAction,
        isTrue,
      );
      await tapText(tester, 'Apagar comentário');
      expect(find.text('Apagar comentário?'), findsOneWidget);
      expect(
        tester
            .widget<CupertinoDialogAction>(
              find.widgetWithText(CupertinoDialogAction, 'Apagar'),
            )
            .isDestructiveAction,
        isTrue,
      );
    });

    scenario('destructive styles: Android dialog uses the error colors', (
      tester,
    ) async {
      await launch(tester);
      await menu(tester, 0);
      await tapText(tester, 'Bloquear autor');
      final scheme = Theme.of(tester.element(find.byType(Dialog))).colorScheme;
      final confirm = tester.widget<FilledButton>(
        find.widgetWithText(FilledButton, 'Bloquear'),
      );
      expect(confirm.style?.backgroundColor?.resolve({}), scheme.error);
      expect(confirm.style?.foregroundColor?.resolve({}), scheme.onError);
      expect(find.widgetWithText(TextButton, 'Cancelar'), findsOneWidget);
    });
  });

  group('report', () {
    for (final platform in platforms) {
      scenario('abuse hides the card at once on $platform', (tester) async {
        b.routes['POST $cp/c1/report'] = (r) {
          b.items.removeWhere((x) => x['id'] == 'c1');
          return b.json({'accepted': true});
        };
        await launch(tester, platform: platform);
        await menu(tester, 0);
        await tapText(tester, 'Denunciar…');
        for (final reason in [
          'Spoiler',
          'Erro de conteúdo',
          'Abuso',
          'Spam',
          'Outro motivo',
          'Escrever para a moderação',
        ]) {
          expect(find.text(reason), findsOneWidget);
        }
        expect(
          find.byType(CupertinoActionSheet),
          platform == TargetPlatform.iOS ? findsOneWidget : findsNothing,
        );
        await tapText(tester, 'Abuso');
        expect(b.bodies['POST $cp/c1/report'], [
          {'reason': 'abuse'},
        ]);
        expect(find.text('Texto do outro'), findsNothing);
        expect(find.textContaining('24 horas'), findsOneWidget);
        expect(store.evictions, 1);
        expect(b.count('GET $cp'), 2);
      });
    }

    scenario('the card stays gone even if the reload fails', (tester) async {
      await launch(tester);
      b.routes['GET $cp'] = (r) => b.fail(503, 'COMMENT_BUSY');
      await menu(tester, 0);
      await tapText(tester, 'Denunciar…');
      await tapText(tester, 'Spam');
      expect(find.text('Texto do outro'), findsNothing);
      expect(find.textContaining('24 horas'), findsOneWidget);
    });

    scenario('spoiler and content error keep the card', (tester) async {
      await launch(tester);
      for (final (label, key) in [
        ('Spoiler', 'spoiler'),
        ('Erro de conteúdo', 'factual'),
      ]) {
        await menu(tester, 0);
        await tapText(tester, 'Denunciar…');
        await tapText(tester, label);
        expect(find.text('Texto do outro'), findsOneWidget);
        expect(find.text('Obrigado. A moderação vai revisar.'), findsOneWidget);
        expect(find.textContaining('24 horas'), findsNothing);
        expect(b.bodies['POST $cp/c1/report']!.last, {'reason': key});
      }
    });

    scenario('"Escrever para a moderação" opens the mail app', (tester) async {
      await launch(tester);
      await menu(tester, 0);
      await tapText(tester, 'Denunciar…');
      await tapText(tester, 'Escrever para a moderação');
      expect(opened, hasLength(1));
      expect(opened.single.scheme, 'mailto');
      expect(opened.single.path, 'contato@crianex.com');
      expect(
        opened.single.queryParameters['subject'],
        'Denúncia de comentário',
      );
      expect(opened.single.queryParameters['body'], contains('c1'));
      expect(opened.single.toString(), isNot(contains('+')));
      expect(b.count('POST'), 0);
    });
  });

  group('block and delete', () {
    scenario('block asks, posts, shows "Desfazer" and undoes it', (
      tester,
    ) async {
      b.routes['POST $cp/c1/block'] = (r) {
        b.items.removeWhere((x) => x['id'] == 'c1');
        return b.json({'blocked': true});
      };
      b.routes['GET community/blocks'] = (r) => b.json([
        {
          'id': 'old',
          'created_at': '2026-10-01T10:00:00Z',
          'has_excerpt': false,
        },
        {
          'id': 'new',
          'created_at': '2026-10-19T10:00:00Z',
          'has_excerpt': true,
        },
      ]);
      await launch(tester);
      await menu(tester, 0);
      await tapText(tester, 'Bloquear autor');
      expect(find.text('Bloquear este autor?'), findsOneWidget);
      await tapText(tester, 'Bloquear');
      expect(b.count('POST $cp/c1/block'), 1);
      expect(find.text('Texto do outro'), findsNothing);
      expect(find.text('Autor bloqueado.'), findsOneWidget);
      expect(find.text('Desfazer'), findsOneWidget);
      await tapText(tester, 'Desfazer');
      expect(b.count('GET community/blocks'), 1);
      expect(b.calls, isNot(contains('GET community/blocks?reveal=true')));
      expect(b.bodies['POST community/blocks/new/unblock'], hasLength(1));
      expect(
        b.bodies.containsKey('POST community/blocks/old/unblock'),
        isFalse,
      );
      expect(store.evictions, 2);
    });

    scenario('deleting asks, posts and confirms without "Desfazer"', (
      tester,
    ) async {
      await launch(tester);
      await menu(tester, 1);
      await tapText(tester, 'Apagar comentário');
      expect(find.text('Apagar comentário?'), findsOneWidget);
      expect(
        find.textContaining('Respostas de outras pessoas continuam visíveis.'),
        findsOneWidget,
      );
      await tapText(tester, 'Apagar');
      expect(b.bodies['POST comments/c2/delete'], hasLength(1));
      expect(find.text('Comentário apagado.'), findsOneWidget);
      expect(find.text('Desfazer'), findsNothing);
      expect(store.evictions, 1);
    });

    scenario('after a block, a failing reload never brings the author back', (
      tester,
    ) async {
      await launch(tester);
      // The first load was cached for offline use ...
      expect(
        store.values.keys.where((k) => k.contains('/comments')),
        isNotEmpty,
      );
      b.routes['POST $cp/c1/block'] = (r) => b.json({'blocked': true});
      b.routes['GET $cp'] = (r) => b.fail(503, 'SERVICE_UNAVAILABLE');
      await menu(tester, 0);
      await tapText(tester, 'Bloquear autor');
      await tapText(tester, 'Bloquear');
      // ... and was evicted before the reload, so there is no copy to fall back on.
      expect(store.values.keys.where((k) => k.contains('/comments')), isEmpty);
      expect(find.text('Texto do outro'), findsNothing);
      expect(find.text('Meu comentário'), findsNothing);
      expect(find.byKey(const Key('comment-text')), findsNothing);
      expect(
        find.text('Sem conexão. Tente novamente quando estiver online.'),
        findsOneWidget,
      );
    });
  });

  group('errors', () {
    final field = <(String, int, String, String)>[
      (
        'INVALID_COMMENT_TERMS',
        400,
        'Seu comentário tem palavras que não são permitidas nas Regras da comunidade. Reescreva sem ofensas.',
        'terms',
      ),
      (
        'INVALID_COMMENT_CONTACT',
        400,
        'Para proteger você, comentários não podem ter email, telefone, CPF ou links fora de sites oficiais (gov.br, jus.br, leg.br, cebraspe.org.br).',
        'contact',
      ),
      (
        'COMMENT_RATE_LIMIT',
        429,
        'Você atingiu o limite de 50 comentários por dia. Tente amanhã.',
        'rate',
      ),
      (
        'COMMENT_SUSPENDED',
        403,
        'Sua conta não pode comentar no momento. Fale com contato@crianex.com.',
        'suspended',
      ),
      (
        'INVALID_REPLY_PARENT',
        400,
        'Esse comentário não aceita mais respostas.',
        'parent',
      ),
    ];
    for (final (code, status, message, name) in field) {
      scenario('$code is shown on the field and announced', (tester) async {
        b.routes['POST $cp'] = (r) => b.fail(status, code);
        await launch(tester);
        await typeAndSend(tester, 'Uma dúvida sobre o gabarito');
        expect(fieldError(tester), message, reason: name);
        expect(announcements, contains(message));
        // The text stays so the person can fix it.
        expect(
          tester
              .widget<TextField>(find.byKey(const Key('comment-text')))
              .controller
              ?.text,
          'Uma dúvida sobre o gabarito',
        );
        expect(find.textContaining('Sem conexão'), findsNothing);
        expect(find.textContaining('Não foi possível carregar'), findsNothing);
        // Editing clears the error.
        await tester.enterText(find.byKey(const Key('comment-text')), 'outro');
        await tester.pump();
        expect(fieldError(tester), isNull);
      });
    }

    final snacks = <(String, int, String)>[
      (
        'INVALID_OWN_COMMENT_TARGET',
        400,
        'Não é possível denunciar ou bloquear o próprio comentário.',
      ),
      (
        'BLOCK_QUOTA_REACHED',
        409,
        'Você atingiu o limite de 20 bloqueios por dia. Tente amanhã.',
      ),
      (
        'BLOCK_LIMIT_REACHED',
        409,
        'Você já bloqueou 500 autores. Desbloqueie alguém em Conta → Autores bloqueados.',
      ),
      ('COMMENT_ALREADY_DELETED', 409, 'Este comentário já foi apagado.'),
      ('COMMENT_BUSY', 503, 'Tente de novo em instantes.'),
    ];
    for (final (code, status, message) in snacks) {
      scenario('$code on a block is a SnackBar, never a generic error', (
        tester,
      ) async {
        b.routes['POST $cp/c1/block'] = (r) => b.fail(status, code);
        await launch(tester);
        await menu(tester, 0);
        await tapText(tester, 'Bloquear autor');
        await tapText(tester, 'Bloquear');
        expect(find.text(message), findsOneWidget);
        expect(find.textContaining('Não há questões'), findsNothing);
        expect(find.textContaining('Sem conexão'), findsNothing);
        expect(find.text('Autor bloqueado.'), findsNothing);
      });
    }

    scenario('NOT_FOUND on a report says so and reloads the list', (
      tester,
    ) async {
      b.routes['POST $cp/c1/report'] = (r) => b.fail(404, 'NOT_FOUND');
      await launch(tester);
      final before = b.count('GET $cp');
      await menu(tester, 0);
      await tapText(tester, 'Denunciar…');
      await tapText(tester, 'Abuso');
      expect(
        find.text('Este comentário não está mais disponível.'),
        findsOneWidget,
      );
      expect(b.count('GET $cp'), before + 1);
      expect(store.evictions, 1);
    });

    scenario('a plain failure on load is the generic Notice', (tester) async {
      b.routes['GET $cp'] = (r) => b.fail(409, 'ANSWER_OR_READ_REQUIRED');
      await launch(tester);
      expect(
        find.textContaining('Responda esta versão da questão'),
        findsOneWidget,
      );
    });

    scenario('Notice(error) is a live region, the plain one is not', (
      tester,
    ) async {
      await tester.pumpWidget(
        const MaterialApp(
          home: Column(
            children: [Notice('falhou', error: true), Notice('info')],
          ),
        ),
      );
      Finder live(String text) => find.ancestor(
        of: find.text(text),
        matching: find.byWidgetPredicate(
          (w) => w is Semantics && w.properties.liveRegion == true,
        ),
      );
      expect(live('falhou'), findsOneWidget);
      expect(live('info'), findsNothing);
    });

    test('error table: every code of plan 6.4 is pre-mapped', () {
      const expected = {
        'INVALID_COMMENT_TERMS': CommentSpot.field,
        'INVALID_COMMENT_CONTACT': CommentSpot.field,
        'COMMENT_RATE_LIMIT': CommentSpot.field,
        'COMMENT_SUSPENDED': CommentSpot.field,
        'COMMENT_TERMS_REQUIRED': CommentSpot.terms,
        'INVALID_REPLY_PARENT': CommentSpot.field,
        'INVALID_OWN_COMMENT_TARGET': CommentSpot.snack,
        'BLOCK_QUOTA_REACHED': CommentSpot.snack,
        'BLOCK_LIMIT_REACHED': CommentSpot.snack,
        'COMMENT_ALREADY_DELETED': CommentSpot.snack,
        'NOT_FOUND': CommentSpot.snack,
        'COMMENT_BUSY': CommentSpot.snack,
      };
      for (final entry in expected.entries) {
        // The status must not matter: 429 and 503 are "transient" for friendlyError.
        for (final status in [400, 403, 404, 409, 429, 503]) {
          expect(
            commentFailure(ApiFailure(status, entry.key))?.spot,
            entry.value,
            reason: '${entry.key} $status',
          );
        }
      }
      expect(commentFailure(const ApiFailure(500, 'OTHER')), isNull);
    });
  });

  group('client filter', () {
    scenario('Enviar refuses contact data before any request', (tester) async {
      await launch(tester);
      await typeAndSend(tester, 'me chama em joao@example.com');
      expect(
        fieldError(tester),
        startsWith('Para proteger você, comentários não podem ter email'),
      );
      expect(announcements, isNotEmpty);
      expect(b.calls.where((x) => x == 'POST $cp'), isEmpty);
    });

    scenario('Enviar refuses offensive words without repeating them', (
      tester,
    ) async {
      expect(checkComment('seu idiota').verdict, CommentVerdict.terms);
      await launch(tester);
      await typeAndSend(tester, 'seu idiota');
      expect(
        fieldError(tester),
        startsWith('Seu comentário tem palavras que não são permitidas'),
      );
      expect(fieldError(tester), isNot(contains('idiota')));
      expect(b.calls.where((x) => x == 'POST $cp'), isEmpty);
    });

    scenario('a clean text is sent as a spoiler and clears the field', (
      tester,
    ) async {
      await launch(tester);
      await typeAndSend(tester, 'Boa explicação, obrigado');
      final sent = b.bodies['POST $cp']!.single;
      expect(sent['body'], 'Boa explicação, obrigado');
      expect(sent['spoiler'], true);
      expect(sent['event_id'], isNotEmpty);
      expect(fieldError(tester), isNull);
      expect(
        tester
            .widget<TextField>(find.byKey(const Key('comment-text')))
            .controller
            ?.text,
        isEmpty,
      );
    });
  });

  group('rules', () {
    for (final platform in platforms) {
      scenario(
        'the sheet opens first and Cancelar closes the screen on $platform',
        (tester) async {
          b.page = {'terms_required': true, 'terms_version': 'v1'};
          b.items = [];
          await launch(tester, platform: platform);
          expect(find.text('Regras dos comentários'), findsOneWidget);
          expect(find.textContaining('Não há tolerância'), findsOneWidget);
          expect(find.textContaining('em até 24 horas'), findsOneWidget);
          for (final label in ['Ler as regras', 'Cancelar', 'Concordo']) {
            expect(find.text(label), findsOneWidget);
          }
          expect(
            find.byType(CupertinoActionSheet),
            platform == TargetPlatform.iOS ? findsOneWidget : findsNothing,
          );
          // Nothing to read or write before agreeing.
          expect(find.byKey(const Key('comment-text')), findsNothing);
          await tapText(tester, 'Ler as regras');
          expect(opened, [StudyLinks.rules]);
          expect(find.text('Regras dos comentários'), findsOneWidget);
          await tapText(tester, 'Cancelar');
          expect(find.byType(CommentsScreen), findsNothing);
          expect(find.text('abrir'), findsOneWidget);
          expect(b.calls.where((x) => x.startsWith('POST')), isEmpty);
        },
      );
    }

    scenario('Concordo posts the version, evicts the cache and reloads', (
      tester,
    ) async {
      b.page = {'terms_required': true, 'terms_version': 'v7'};
      b.items = [];
      b.routes['POST community/terms'] = (r) {
        b.page = {'terms_required': false, 'terms_version': 'v7'};
        b.items = [
          {
            'id': 'c1',
            'body': 'Agora visível',
            'own': false,
            'likes': 0,
            'liked': false,
          },
        ];
        return b.json({'accepted': true});
      };
      await launch(tester);
      await tapText(tester, 'Concordo');
      expect(b.bodies['POST community/terms'], [
        {'version': 'v7'},
      ]);
      expect(store.evictions, 1);
      expect(b.count('GET $cp'), 2);
      expect(find.text('Agora visível'), findsOneWidget);
      expect(find.byKey(const Key('comment-text')), findsOneWidget);
      expect(find.text('Regras dos comentários'), findsNothing);
    });

    scenario('409 on the POST opens the sheet and resends the same event', (
      tester,
    ) async {
      var refused = true;
      b.routes['POST $cp'] = (r) => refused
          ? b.fail(409, 'COMMENT_TERMS_REQUIRED')
          : b.json({'accepted': true});
      b.routes['POST community/terms'] = (r) {
        refused = false;
        return b.json({'accepted': true});
      };
      await launch(tester);
      await typeAndSend(tester, 'Meu primeiro comentário');
      expect(find.text('Regras dos comentários'), findsOneWidget);
      expect(find.textContaining('Não há questões'), findsNothing);
      expect(fieldError(tester), isNull);
      await tapText(tester, 'Concordo');
      final sent = b.bodies['POST $cp']!;
      expect(sent, hasLength(2));
      expect(sent.first['event_id'], sent.last['event_id']);
      expect(sent.last['body'], 'Meu primeiro comentário');
      expect(b.bodies['POST community/terms'], [
        {'version': 'v1'},
      ]);
      expect(find.text('Regras dos comentários'), findsNothing);
      expect(
        tester
            .widget<TextField>(find.byKey(const Key('comment-text')))
            .controller
            ?.text,
        isEmpty,
      );
    });

    scenario('Cancelar on a 409 keeps the text and sends nothing more', (
      tester,
    ) async {
      b.routes['POST $cp'] = (r) => b.fail(409, 'COMMENT_TERMS_REQUIRED');
      await launch(tester);
      await typeAndSend(tester, 'Meu primeiro comentário');
      await tapText(tester, 'Cancelar');
      expect(b.bodies['POST $cp'], hasLength(1));
      expect(b.bodies.containsKey('POST community/terms'), isFalse);
    });
  });

  group('own comments, empty states, disabled', () {
    scenario('held and hidden show a badge and no like or reply', (
      tester,
    ) async {
      b.items = [
        {
          'id': 'h1',
          'body': 'Em análise',
          'own': true,
          'status': 'held',
          'likes': 0,
          'liked': false,
        },
        {
          'id': 'h2',
          'body': 'Oculto',
          'own': true,
          'status': 'hidden',
          'likes': 0,
          'liked': false,
        },
        {
          'id': 'h3',
          'body': 'Normal',
          'own': true,
          'status': 'visible',
          'likes': 1,
          'liked': false,
        },
      ];
      await launch(tester);
      expect(find.text('Em análise pela moderação'), findsOneWidget);
      expect(find.text('Ocultado pela moderação'), findsOneWidget);
      expect(find.text('Responder'), findsOneWidget);
      expect(find.textContaining('Curtir'), findsOneWidget);
    });

    scenario('empty list and hidden_by_you use their own texts', (
      tester,
    ) async {
      b.items = [];
      await launch(tester);
      expect(
        find.text('Ainda não há comentários aqui. Seja o primeiro a comentar.'),
        findsOneWidget,
      );
      b.page = {'terms_required': false, 'hidden_by_you': true};
      await tapText(tester, 'Atualizar');
      expect(
        find.text(
          'Alguns comentários estão ocultos porque você bloqueou o autor ou denunciou o comentário.',
        ),
        findsOneWidget,
      );
      expect(find.textContaining('Ainda não há comentários'), findsNothing);
    });

    scenario('404 COMMENTS_DISABLED shows a notice, no crash', (tester) async {
      b.routes['GET $cp'] = (r) => b.fail(404, 'COMMENTS_DISABLED');
      await launch(tester);
      expect(
        find.text('Os comentários estão indisponíveis no momento.'),
        findsOneWidget,
      );
      expect(find.byKey(const Key('comment-text')), findsNothing);
      expect(tester.takeException(), isNull);
      expect(await controller().commentsEnabled(), isFalse);
    });

    scenario('404 COMMENTS_DISABLED on send also ends in the notice', (
      tester,
    ) async {
      b.routes['POST $cp'] = (r) => b.fail(404, 'COMMENTS_DISABLED');
      await launch(tester);
      await typeAndSend(tester, 'Uma dúvida');
      expect(
        find.text('Os comentários estão indisponíveis no momento.'),
        findsOneWidget,
      );
      expect(tester.takeException(), isNull);
    });
  });

  group('status gate', () {
    Future<void> gate(WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: CommentsGate(
            c: controller(),
            builder: (_) => const Text('entrada'),
          ),
        ),
      );
      await tester.pumpAndSettle();
    }

    scenario('comments=true shows the entry point', (tester) async {
      await gate(tester);
      expect(find.text('entrada'), findsOneWidget);
      expect(b.count('GET community/status'), 1);
      // Not persisted on the device, no telemetry either.
      expect(store.values.keys.where((k) => k.contains('status')), isEmpty);
      expect(store.records, isEmpty);
    });

    scenario('comments=false hides it', (tester) async {
      b.status = {'comments': false, 'rules_version': 'v1'};
      await gate(tester);
      expect(find.text('entrada'), findsNothing);
    });

    scenario('an error hides it (404, 503, network, bad body)', (tester) async {
      b.statusCode = 503;
      b.status = {'error': 'SERVICE_UNAVAILABLE'};
      await gate(tester);
      expect(find.text('entrada'), findsNothing);
      expect(tester.takeException(), isNull);
    });

    scenario('a missing flag counts as off', (tester) async {
      b.status = {'rules_version': 'v1'};
      await gate(tester);
      expect(find.text('entrada'), findsNothing);
    });

    scenario('the answer is reused instead of asked again', (tester) async {
      await gate(tester);
      expect(await controller().commentsEnabled(), isTrue);
      expect(await controller().commentsEnabled(), isTrue);
      expect(b.count('GET community/status'), 1);
    });
  });

  group('account', () {
    Future<void> openAccount(WidgetTester tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(400, 1400);
      addTearDown(tester.view.reset);
      await tester.pumpWidget(StudyApp(controller: controller()));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Conta').last);
      await tester.pumpAndSettle();
    }

    Future<void> reach(WidgetTester tester, Finder f) async {
      await tester.scrollUntilVisible(
        f,
        300,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.ensureVisible(f);
      await tester.pumpAndSettle();
    }

    scenario('Comunidade lists blocked authors and the rules', (tester) async {
      b.routes['GET community/blocks'] = (r) => b.json([]);
      await openAccount(tester);
      await reach(tester, find.byKey(const Key('open-blocked')));
      expect(find.text('Comunidade'), findsOneWidget);
      expect(find.text('Autores bloqueados'), findsOneWidget);
      await reach(tester, find.byKey(const Key('open-rules')));
      await tester.tap(find.byKey(const Key('open-rules')));
      await tester.pumpAndSettle();
      expect(opened, [StudyLinks.rules]);
      expect(
        '${StudyLinks.rules}',
        'https://no-fluxo.crianex.com/estudos/regras',
      );
      await tester.tap(find.byKey(const Key('open-blocked')));
      await tester.pumpAndSettle();
      expect(find.byType(BlockedAuthorsScreen), findsOneWidget);
      expect(find.text('Você não bloqueou ninguém.'), findsOneWidget);
    });

    scenario('Fale conosco is a mailto in Ajuda e privacidade', (tester) async {
      await openAccount(tester);
      await reach(tester, find.byKey(const Key('open-contact')));
      expect(find.text('Fale conosco'), findsOneWidget);
      await tester.tap(find.byKey(const Key('open-contact')));
      await tester.pumpAndSettle();
      expect(opened.single.toString(), 'mailto:contato@crianex.com');
      // The deletion tile and link are untouched.
      expect(
        '${StudyLinks.deletion}',
        'https://no-fluxo.crianex.com/excluir-conta',
      );
    });

    for (final failing in [false, true]) {
      scenario(
        failing
            ? 'a status error hides Comunidade, Fale conosco stays'
            : 'comments=false hides Comunidade, Fale conosco stays',
        (tester) async {
          if (failing) {
            b.statusCode = 503;
            b.status = {'error': 'X'};
          } else {
            b.status = {'comments': false, 'rules_version': 'v1'};
          }
          await openAccount(tester);
          await reach(tester, find.byKey(const Key('open-contact')));
          expect(find.text('Comunidade'), findsNothing);
          expect(find.byKey(const Key('open-blocked')), findsNothing);
          expect(find.byKey(const Key('open-rules')), findsNothing);
          expect(find.byKey(const Key('open-contact')), findsOneWidget);
        },
      );
    }
  });

  group('blocked authors', () {
    Future<void> open(
      WidgetTester tester, {
      Size? size,
      double scale = 1,
    }) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = size ?? const Size(400, 1400);
      addTearDown(tester.view.reset);
      await tester.pumpWidget(
        MaterialApp(
          theme: studyTheme(Brightness.light),
          builder: (context, child) => MediaQuery(
            data: MediaQuery.of(context).copyWith(
              textScaler: TextScaler.linear(scale),
              disableAnimations: true,
            ),
            child: child!,
          ),
          home: BlockedAuthorsScreen(c: controller()),
        ),
      );
      await tester.pumpAndSettle();
    }

    void blocks() {
      b.routes['GET community/blocks'] = (r) => b.json([
        {
          'id': 'b1',
          'created_at': '2026-10-19T10:00:00Z',
          'kind': 'question',
          'has_excerpt': true,
          if (r.url.queryParameters['reveal'] == 'true')
            'excerpt': 'Trecho do comentário bloqueado',
        },
        {
          'id': 'b2',
          'created_at': '2026-10-18T10:00:00Z',
          'kind': 'theory',
          'has_excerpt': false,
        },
      ]);
    }

    scenario('the excerpt is fetched only on demand and never stored', (
      tester,
    ) async {
      blocks();
      await open(tester);
      expect(find.text('Autor bloqueado'), findsNWidgets(2));
      // Origin gone: a plain "unavailable", no button.
      expect(find.text('Comentário indisponível'), findsOneWidget);
      expect(find.text('Mostrar trecho'), findsOneWidget);
      expect(b.calls, isNot(contains('GET community/blocks?reveal=true')));
      expect(find.text('Trecho do comentário bloqueado'), findsNothing);
      await tapText(tester, 'Mostrar trecho');
      expect(b.calls, contains('GET community/blocks?reveal=true'));
      expect(find.text('Trecho do comentário bloqueado'), findsOneWidget);
      expect(find.text('Mostrar trecho'), findsNothing);
      // Offensive text must not reach the device cache.
      expect(store.values.keys.where((k) => k.contains('community')), isEmpty);
    });

    scenario('a revealed row without text says "indisponível"', (tester) async {
      b.routes['GET community/blocks'] = (r) => b.json([
        {
          'id': 'b1',
          'created_at': '2026-10-19T10:00:00Z',
          'kind': null,
          'has_excerpt': true,
          if (r.url.queryParameters['reveal'] == 'true') 'excerpt': null,
        },
      ]);
      await open(tester);
      await tapText(tester, 'Mostrar trecho');
      expect(find.text('Comentário indisponível'), findsOneWidget);
    });

    scenario('unblocking removes the row, evicts comments and ends empty', (
      tester,
    ) async {
      b.routes['GET community/blocks'] = (r) => b.json([
        {
          'id': 'b1',
          'created_at': '2026-10-19T10:00:00Z',
          'has_excerpt': false,
        },
      ]);
      await open(tester);
      await tapText(tester, 'Desbloquear');
      expect(b.bodies['POST community/blocks/b1/unblock'], hasLength(1));
      expect(store.evictions, 1);
      expect(find.text('Autor desbloqueado.'), findsOneWidget);
      expect(find.text('Você não bloqueou ninguém.'), findsOneWidget);
    });

    scenario('empty from the start', (tester) async {
      b.routes['GET community/blocks'] = (r) => b.json([]);
      await open(tester);
      expect(find.text('Você não bloqueou ninguém.'), findsOneWidget);
    });

    scenario('a load failure reads as an error, not as an empty list', (
      tester,
    ) async {
      b.routes['GET community/blocks'] = (r) => b.fail(503, 'X');
      await open(tester);
      expect(find.text('Você não bloqueou ninguém.'), findsNothing);
      expect(find.textContaining('Sem conexão'), findsOneWidget);
    });
  });

  group('store and controller', () {
    test('evictComments drops only comment pages of that owner', () async {
      for (final key in [
        'subjects/s/content/i/comments?reveal=false',
        'subjects/s/content/j/comments?reveal=true',
        'subjects/s/tree',
        'exams/e',
      ]) {
        await real.cache('A', key, {'k': key});
      }
      await real.cache('B', 'subjects/s/content/i/comments?reveal=false', {});
      await real.evictComments('A');
      expect(
        await real.cached('A', 'subjects/s/content/i/comments?reveal=false'),
        isNull,
      );
      expect(
        await real.cached('A', 'subjects/s/content/j/comments?reveal=true'),
        isNull,
      );
      expect(await real.cached('A', 'subjects/s/tree'), isNotNull);
      expect(await real.cached('A', 'exams/e'), isNotNull);
      expect(
        await real.cached('B', 'subjects/s/content/i/comments?reveal=false'),
        isNotNull,
      );
    });

    test('get(persist: false) never stores or replays a copy', () async {
      final c = controller();
      b.routes['GET community/blocks'] = (r) => b.json([]);
      await c.get('community/blocks', persist: false);
      expect(store.values, isEmpty);
      await c.get('community/blocks');
      expect(store.values, isNotEmpty);
      // Even with an older copy around, a failure is not served from it.
      b.routes['GET community/blocks'] = (r) => b.fail(503, 'X');
      await expectLater(
        c.get('community/blocks', persist: false),
        throwsA(isA<ApiFailure>()),
      );
      expect((await c.get('community/blocks'))['items'], isEmpty);
    });

    test(
      'community and comment routes count as the comments section',
      () async {
        final c = controller();
        b.routes['GET community/blocks'] = (r) => b.json([]);
        await c.get('community/blocks', persist: false);
        await c.post('comments/x/delete', {});
        await c.post('community/blocks/x/unblock', {});
        await c.post('$cp/x/block', {});
        expect(
          store.records.where((r) => r != 'comments/load'),
          isEmpty,
          reason: 'only comments/load expected, got ${store.records}',
        );
        expect(store.records, hasLength(4));
      },
    );
  });

  group('motion', () {
    scenario('Reduce Motion removes the size animation', (tester) async {
      await launch(tester);
      expect(find.byType(AnimatedSize), findsNothing);
      expect(find.text('Texto do outro'), findsOneWidget);
    });

    scenario('otherwise the size animation is short', (tester) async {
      await launch(tester, still: false);
      final d = tester.widget<AnimatedSize>(find.byType(AnimatedSize)).duration;
      expect(d, greaterThan(Duration.zero));
      expect(d, lessThanOrEqualTo(const Duration(milliseconds: 250)));
    });

    scenario('with motion on, a hidden card still leaves without errors', (
      tester,
    ) async {
      b.routes['POST $cp/c1/report'] = (r) {
        b.items.removeWhere((x) => x['id'] == 'c1');
        return b.json({'accepted': true});
      };
      await launch(tester, still: false);
      await menu(tester, 0);
      await tapText(tester, 'Denunciar…');
      await tapText(tester, 'Abuso');
      expect(find.text('Texto do outro'), findsNothing);
      expect(tester.takeException(), isNull);
    });
  });

  group('narrow width and large text', () {
    const narrow = Size(320, 900);
    for (final brightness in Brightness.values) {
      for (final platform in platforms) {
        final tag = '$platform ${brightness.name}';
        scenario('comments screen, menu and reasons fit at 320pt x 2.0 ($tag)', (
          tester,
        ) async {
          b.items = [
            ...b.items,
            {
              'id': 'h1',
              'body':
                  'Comentário seguro com um texto razoavelmente longo para quebrar linhas',
              'own': true,
              'status': 'held',
              'likes': 3,
              'liked': true,
            },
          ];
          b.page = {'terms_required': false, 'hidden_by_you': true};
          await launch(
            tester,
            platform: platform,
            brightness: brightness,
            scale: 2,
            size: narrow,
          );
          expect(tester.takeException(), isNull);
          await menu(tester, 0);
          expect(tester.takeException(), isNull);
          expect(find.text('Bloquear autor'), findsOneWidget);
          await tapText(tester, 'Denunciar…');
          expect(tester.takeException(), isNull);
          expect(find.text('Escrever para a moderação'), findsOneWidget);
          if (platform == TargetPlatform.iOS) {
            await tapText(tester, 'Cancelar');
          } else {
            await dismiss(tester);
          }
          // A field error with the longest message.
          b.routes['POST $cp'] = (r) => b.fail(400, 'INVALID_COMMENT_CONTACT');
          await typeAndSend(tester, 'Uma dúvida');
          expect(fieldError(tester), isNotNull);
          expect(tester.takeException(), isNull);
        });

        scenario('rules sheet fits at 320pt x 2.0 ($tag)', (tester) async {
          b.page = {'terms_required': true, 'terms_version': 'v1'};
          b.items = [];
          await launch(
            tester,
            platform: platform,
            brightness: brightness,
            scale: 2,
            size: narrow,
          );
          expect(find.text('Regras dos comentários'), findsOneWidget);
          expect(tester.takeException(), isNull);
          expect(find.text('Concordo').hitTestable(), findsOneWidget);
        });

        scenario('delete and block dialogs fit at 320pt x 2.0 ($tag)', (
          tester,
        ) async {
          await launch(
            tester,
            platform: platform,
            brightness: brightness,
            scale: 2,
            size: narrow,
          );
          await menu(tester, 0);
          await tapText(tester, 'Bloquear autor');
          expect(find.text('Bloquear este autor?'), findsOneWidget);
          expect(tester.takeException(), isNull);
          await tapText(tester, 'Cancelar');
          await menu(tester, 1);
          await tapText(tester, 'Apagar comentário');
          expect(find.text('Apagar comentário?'), findsOneWidget);
          expect(tester.takeException(), isNull);
        });
      }
    }

    scenario('blocked authors screen fits at 320pt x 2.0 in dark', (
      tester,
    ) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = narrow;
      addTearDown(tester.view.reset);
      b.routes['GET community/blocks'] = (r) => b.json([
        for (var i = 0; i < 3; i++)
          {
            'id': 'b$i',
            'created_at': '2026-10-19T10:00:00Z',
            'kind': 'question',
            'has_excerpt': true,
            if (r.url.queryParameters['reveal'] == 'true')
              'excerpt': 'Um trecho longo de comentário com várias palavras $i',
          },
      ]);
      await tester.pumpWidget(
        MaterialApp(
          theme: studyTheme(Brightness.dark),
          builder: (context, child) => MediaQuery(
            data: MediaQuery.of(context).copyWith(
              textScaler: const TextScaler.linear(2),
              disableAnimations: true,
            ),
            child: child!,
          ),
          home: BlockedAuthorsScreen(c: controller()),
        ),
      );
      await tester.pumpAndSettle();
      await tapText(tester, 'Mostrar trecho');
      expect(tester.takeException(), isNull);
      expect(find.text('Desbloquear'), findsWidgets);
    });
  });
}
