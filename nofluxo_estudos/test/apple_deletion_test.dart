import 'dart:convert';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:nofluxo_estudos/data/account_deletion.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/ui/account_deletion.dart';
import 'package:nofluxo_estudos/ui/theme.dart';
import 'review_test.dart' show RouterMemoryStore;

const owner = '11111111-2222-4333-8444-555555555555';

class DeleteAuth extends AuthGateway {
  String? current = owner, protocol;
  bool cancel = false, changeAccount = false;
  @override
  String? get account => current;
  @override
  String? get token => current == null ? null : 'synthetic-token';
  @override
  String? get email => 'apple-member@example.test';
  @override
  bool get usesApple => true;
  @override
  String? get deletionProtocol => protocol;
  @override
  String? get deletionAccount => owner;
  @override
  Future<void> rememberDeletion(String value) async {
    protocol = value;
  }

  @override
  Future<void> clearDeletionProtocol() async {
    protocol = null;
  }

  @override
  Future<void> login(String e, String p) async {}
  @override
  Future<void> logout() async {
    current = null;
    notifyListeners();
  }

  @override
  Future<String?> reauthenticateApple(String expected) async {
    if (changeAccount) {
      current = 'different-owner';
      notifyListeners();
    }
    return cancel ? null : 'synthetic-authorization-code';
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  sqfliteFfiInit();
  late Database db;
  setUp(() async {
    db = await databaseFactoryFfi.openDatabase(inMemoryDatabasePath);
  });
  tearDown(() async {
    await db.close();
  });
  test(
    'deletion HTTP requests bind the owner and send status protocol only in a POST body',
    () async {
      final auth = DeleteAuth();
      final calls = <http.Request>[];
      final api = AccountDeletionApi(
        Uri.parse('https://api.example.test'),
        auth,
        MockClient((r) async {
          calls.add(r);
          return http.Response('{}', 200);
        }),
      );
      await api.summary(owner);
      await api.delete(owner, 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee');
      await api.status('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee');
      expect(calls[0].headers['Authorization'], 'Bearer synthetic-token');
      expect(calls[1].url.path, '/conta/excluir');
      final body = jsonDecode(calls[1].body);
      expect(body['user_id_esperado'], owner);
      expect(body['confirmacao'], 'EXCLUIR');
      expect(body.containsKey('authorization_code'), false);
      expect(calls[2].headers.containsKey('Authorization'), false);
      expect(calls[2].method, 'POST');
      expect(calls[2].url.hasQuery, false);
      auth.current = 'different-owner';
      await expectLater(
        api.delete(owner, 'unused'),
        throwsA(isA<AccountDeletionFailure>()),
      );
      expect(calls.length, 3);
      auth.dispose();
    },
  );
  for (final outcome in ['cancel', 'changed', 'success']) {
    testWidgets(
      'Apple deletion $outcome preserves confirmation and protocol boundaries',
      (tester) async {
        tester.view.physicalSize = const Size(390, 1000);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        final auth = DeleteAuth()
          ..cancel = outcome == 'cancel'
          ..changeAccount = outcome == 'changed';
        var deletes = 0;
        final client = MockClient((r) async {
          Map<String, dynamic> value = {};
          if (r.url.path == '/conta/exclusao-resumo') {
            value = {'bloqueio': null, 'contagens': {}};
          }
          if (r.url.path == '/conta/excluir') {
            deletes++;
            expect(jsonDecode(r.body)['user_id_esperado'], owner);
            value = {'status': 'em_andamento', 'protocolo': auth.protocol};
          }
          if (r.url.path == '/conta/exclusao-status') {
            value = {'status': 'concluida'};
          }
          return http.Response(
            jsonEncode(value),
            200,
            headers: {'content-type': 'application/json'},
          );
        });
        final store = RouterMemoryStore(db);
        final c = StudyController(
          auth,
          StudyApi(Uri.parse('https://api.example.test'), auth, client: client),
          store,
        );
        final router = GoRouter(
          initialLocation: '/account/delete',
          routes: [
            GoRoute(
              path: '/account/delete',
              builder: (_, _) => AppleAccountDeletionScreen(c: c),
            ),
            GoRoute(
              path: '/deletion-status',
              builder: (_, _) => DeletionStatusScreen(c: c),
            ),
            GoRoute(
              path: '/login',
              builder: (_, _) =>
                  const Scaffold(body: Text('Login destination')),
            ),
          ],
        );
        await tester.pumpWidget(
          MaterialApp.router(
            theme: studyTheme(
              Brightness.dark,
            ).copyWith(platform: TargetPlatform.iOS),
            routerConfig: router,
            builder: (context, child) => MediaQuery(
              data: MediaQuery.of(
                context,
              ).copyWith(textScaler: const TextScaler.linear(2)),
              child: child!,
            ),
          ),
        );
        await tester.pumpAndSettle();
        Future<void> visible(String key) async {
          await tester.scrollUntilVisible(
            find.byKey(Key(key)),
            200,
            scrollable: find.byType(Scrollable).first,
          );
          await tester.pumpAndSettle();
        }

        await visible('delete-understood');
        await tester.tap(find.byKey(const Key('delete-understood')));
        await tester.pumpAndSettle();
        await visible('delete-confirmation');
        await tester.enterText(
          find.byKey(const Key('delete-confirmation')),
          'EXCLUIR',
        );
        await tester.pumpAndSettle();
        await visible('delete-account-submit');
        await tester.tap(find.byKey(const Key('delete-account-submit')));
        await tester.pumpAndSettle();
        expect(deletes, outcome == 'success' ? 1 : 0);
        if (outcome == 'success') {
          expect(auth.current, isNull);
          expect(auth.protocol, isNotNull);
          expect(find.text('Sua conta foi excluída'), findsOneWidget);
        } else {
          expect(auth.protocol, isNull);
        }
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());
        router.dispose();
        c.dispose();

        auth.dispose();
      },
    );
  }
}
