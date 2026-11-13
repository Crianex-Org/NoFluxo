import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:integration_test/integration_test.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/data/store.dart';
import 'package:nofluxo_estudos/main.dart';
import 'package:nofluxo_estudos/ui/screens.dart';

class ResumeAuth extends AuthGateway {
  String credential = 'old';
  int refreshes = 0;
  Future<String>? flight;
  @override
  String get account => 'synthetic-account';
  @override
  String get token => credential;
  @override
  String get email => 'loading-fixture@example.test';
  @override
  Future<String> accessToken({String? rejectedToken}) async {
    if (rejectedToken != null && rejectedToken == credential) {
      return flight ??= Future<String>.delayed(
        const Duration(milliseconds: 500),
        () {
          refreshes++;
          return credential = 'renewed';
        },
      );
    }
    return credential;
  }

  @override
  Future<void> login(String email, String password) async {}
  @override
  Future<void> logout() async {}
}

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets(
    'native loading, 401 recovery, tabs, and resume without losing route',
    (t) async {
      final auth = ResumeAuth();
      final store = await StudyStore.open(path: ':memory:');
      var unavailable = true;
      final calls = <String, int>{};
      const subject = {
        'id': 'calculo',
        'title': 'Cálculo 1',
        'kind': 'university',
      };
      final client = MockClient((r) async {
        final path = r.url.path.replaceFirst('/studies/', '');
        calls.update(path, (n) => n + 1, ifAbsent: () => 1);
        if (r.method == 'GET' && unavailable) {
          return http.Response('{"code":"UNAVAILABLE"}', 503);
        }
        if (r.headers['Authorization'] == 'Bearer old') {
          return http.Response('{"code":"EXPIRED"}', 401);
        }
        await Future<void>.delayed(const Duration(milliseconds: 120));
        final Json body;
        if (path == 'subjects') {
          body = {
            'subjects': [subject],
          };
        } else if (path.endsWith('/tree')) {
          body = {
            'subject': subject,
            'release_id': 'release',
            'prerequisites': [],
            'nodes': [
              {
                'id': 'root',
                'parent_id': null,
                'title': 'Cálculo 1',
                'position': 0,
                'topic_revision_id': null,
              },
              {
                'id': 'topic',
                'parent_id': 'root',
                'title': '1 Funções reais',
                'position': 1,
                'topic_revision_id': 'topic-1',
                'questions': 10,
                'theories': 0,
              },
            ],
          };
        } else if (path.endsWith('/download')) {
          body = {
            'topic': {'title': 'Funções reais'},
            'questions': [],
            'theories': [],
          };
        } else if (path.endsWith('/progress')) {
          body = {'topics': [], 'release_id': 'release'};
        } else if (path.endsWith('/reviews')) {
          body = {'items': []};
        } else if (path.endsWith('/history')) {
          body = {'attempts': []};
        } else if (path == 'telemetry/batches') {
          final batch = jsonDecode(r.body);
          body = {
            'accepted': true,
            'device_id': batch['device_id'],
            'sequence': batch['sequence'],
          };
        } else {
          body = {};
        }
        return http.Response(
          jsonEncode(body),
          200,
          headers: {'content-type': 'application/json; charset=utf-8'},
        );
      });
      final c = StudyController(
        auth,
        StudyApi(Uri.parse('http://127.0.0.1'), auth, client: client),
        store,
        platform: Platform.isIOS ? 'ios' : 'android',
      );
      var converted = false;
      Future<void> settle() async {
        for (var i = 0; i < 16; i++) {
          await t.pump(const Duration(milliseconds: 100));
        }
        expect(t.takeException(), isNull);
      }

      Future<void> shot(String name) async {
        if (Platform.isAndroid && !converted) {
          await binding.convertFlutterSurfaceToImage();
          converted = true;
          await t.pump();
        }
        await binding.takeScreenshot(name);
      }

      Future<void> resume() async {
        binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
        binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
        binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
        await Future<void>.delayed(const Duration(milliseconds: 100));
        binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
        binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
        binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
        await settle();
      }

      try {
        await t.pumpWidget(StudyApp(controller: c));
        await settle();
        expect(find.text('Vamos tentar de novo'), findsOneWidget);
        await shot('loading-01-before-recovery');
        unavailable = false;
        await resume();
        expect(auth.refreshes, 1);
        expect(find.text('Vamos tentar de novo'), findsNothing);
        await t.scrollUntilVisible(
          find.byKey(const Key('subject-calculo')),
          200,
          scrollable: find.byType(Scrollable).first,
        );
        await settle();
        expect(find.byKey(const Key('subject-calculo')), findsOneWidget);
        await shot('loading-02-recovered');
        final catalogCalls = calls['subjects'];
        await t.tap(find.text('Revisões').last);
        await settle();
        expect(
          calls['subjects'],
          catalogCalls,
          reason: 'Tabs share the catalog',
        );
        await shot('loading-03-reviews');
        await t.tap(find.text('Conta').last);
        await settle();
        await shot('loading-04-account');
        await t.tap(find.text('Estudar').last);
        await settle();
        final context = t.element(find.byType(SubjectsScreen));
        final router = GoRouter.of(context);
        unawaited(router.push('/subject/calculo'));
        await settle();
        final treeCalls = calls['subjects/calculo/tree'];
        unawaited(router.push('/topic/calculo/topic-1'));
        await settle();
        await shot('loading-05-topic');
        router.pop();
        await settle();
        unawaited(router.push('/subject/calculo/node/root'));
        await settle();
        expect(
          calls['subjects/calculo/tree'],
          treeCalls,
          reason: 'Deeper program uses the same tree',
        );
        router.pop();
        await settle();
        unawaited(router.push('/progress/calculo'));
        await settle();
        await shot('loading-06-progress');
        router.pop();
        await settle();
        unawaited(router.push('/stats/calculo'));
        await settle();
        await shot('loading-07-stats');
        router.pop();
        await settle();
        unawaited(router.push('/history/calculo'));
        await settle();
        final before = router.routeInformationProvider.value.uri.path;
        await resume();
        expect(router.routeInformationProvider.value.uri.path, before);
        expect(auth.refreshes, 1);
        expect(find.text('Sua sessão expirou. Entre novamente.'), findsNothing);
        await shot('loading-08-history-resumed');
        router.pop();
        await settle();
        binding.platformDispatcher.platformBrightnessTestValue =
            Brightness.dark;
        binding.platformDispatcher.textScaleFactorTestValue = 2;
        await settle();
        await shot('loading-09-dark-large-text');
        // ignore: avoid_print
        print('LOADING_REQUEST_COUNTS ${jsonEncode(calls)}');
      } finally {
        binding.platformDispatcher.clearPlatformBrightnessTestValue();
        binding.platformDispatcher.clearTextScaleFactorTestValue();
        await t.pumpWidget(const SizedBox.shrink());
        c.dispose();
        auth.dispose();
        client.close();
        await store.close();
      }
    },
  );
}
