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
import 'package:nofluxo_estudos/ui/screens.dart';
import 'package:nofluxo_estudos/ui/theme.dart';
import '../test/fixtures/topic_statistics.dart';

class StatisticsNativeAuth extends AuthGateway {
  @override
  String get account => 'statistics-native';
  @override
  String get token => 'fixture';
  @override
  String get email => 'statistics@example.test';
  @override
  Future<void> login(String email, String password) async {}
  @override
  Future<void> logout() async {}
}

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets(
    'unit hold, sorting, tabs, paper filter, question action and large-text drawer',
    (t) async {
      final auth = StatisticsNativeAuth();
      final store = await StudyStore.open(path: ':memory:');
      var failOnce = false;
      final requests = <String>[];
      final client = MockClient((r) async {
        requests.add(r.url.path);
        if (r.url.path.endsWith('topic-statistics') && failOnce) {
          failOnce = false;
          return http.Response('{}', 503);
        }
        final Json value = r.url.path.endsWith('/tree')
            ? statisticsTree
            : r.url.path.endsWith('/topic-statistics')
            ? statisticsFixture
            : r.url.path.endsWith('/progress')
            ? {'topics': <Json>[]}
            : r.url.path.endsWith('/sessions/session')
            ? {
                'id': 'session',
                'subject_id': 'perito',
                'topic_revision_id': 'ta',
                'mode': 'practice',
                'question_count': 1,
                'slots': [
                  {
                    'id': 'slot',
                    'position': 0,
                    'item_id': 'q1',
                    'revision_id': 'qr1',
                    'question': {
                      'item_id': 'q1',
                      'revision_id': 'qr1',
                      'format': 'CE',
                      'stem':
                          'A incerteza de uma medida deve ser considerada na análise experimental.',
                    },
                  },
                ],
              }
            : {};
        return http.Response(
          jsonEncode(value),
          200,
          headers: {'content-type': 'application/json; charset=utf-8'},
        );
      });
      final c = StudyController(
        auth,
        StudyApi(Uri.parse('http://127.0.0.1'), auth, client: client),
        store,
      );
      final router = GoRouter(
        routes: [
          GoRoute(
            path: '/',
            builder: (_, _) =>
                TreeScreen(c: c, subject: 'perito', node: 'root'),
          ),
          GoRoute(
            path: '/session',
            builder: (_, _) => SessionScreen(c: c, id: 'session'),
          ),
        ],
      );
      var dark = true, large = false, converted = false;
      Future<void> settle() async {
        for (var i = 0; i < 12; i++) {
          await t.pump(const Duration(milliseconds: 100));
        }
        expect(t.takeException(), isNull);
      }

      Future<void> app() async {
        await t.pumpWidget(
          MaterialApp.router(
            theme: studyTheme(dark ? Brightness.dark : Brightness.light),
            routerConfig: router,
            builder: (context, child) => MediaQuery(
              data: MediaQuery.of(
                context,
              ).copyWith(textScaler: TextScaler.linear(large ? 1.8 : 1)),
              child: child!,
            ),
          ),
        );
        await settle();
      }

      Future<void> shot(String name) async {
        if (Platform.isAndroid && !converted) {
          await binding.convertFlutterSurfaceToImage();
          converted = true;
          await t.pump();
        }
        await binding.takeScreenshot(name);
      }

      await app();
      await shot('stats-units-dark');
      await t.tap(find.byType(DropdownButtonFormField<String>).first);
      await settle();
      await t.tap(find.text('Mais frequentes nas provas').last);
      await settle();
      expect(c.prefs.unitOrder['perito'], 'occurrence');
      expect(find.text('Setas: maior ocorrência nas provas'), findsOneWidget);
      await shot('stats-units-sorted');
      await t.ensureVisible(find.byKey(const Key('node-chemistry')));
      await t.longPress(find.byKey(const Key('node-chemistry')));
      await settle();
      expect(find.text('No app'), findsOneWidget);
      expect(find.text('Nas provas'), findsOneWidget);
      await shot('stats-app-dark');
      await t.tap(find.text('Nas provas'));
      await settle();
      await shot('stats-exams-dark');
      await t.tap(find.text('Todas as provas'));
      await settle();
      await t.tap(find.text('PCPE 2016 · Física').last);
      await settle();
      expect(find.textContaining('de 12 questões'), findsWidgets);
      await shot('stats-one-exam');
      await t.drag(find.byType(ListView).last, const Offset(0, -1000));
      await settle();
      await shot('stats-exams-bottom');
      await t.tap(find.byTooltip('Fechar estatísticas'));
      await settle();
      await store.cache(
        auth.account,
        'session/session',
        await c.get('sessions/session'),
      );
      router.push('/session');
      await settle();
      await t.tap(find.byKey(const Key('question-statistics')));
      await settle();
      expect(requests.any((p) => p.endsWith('topic-statistics')), isTrue);
      await shot('stats-question-action');
      await t.tap(find.byTooltip('Fechar estatísticas'));
      await settle();
      dark = false;
      large = true;
      await app();
      await t.tap(find.byKey(const Key('question-statistics')));
      await settle();
      await t.tap(find.text('Nas provas'));
      await settle();
      await shot('stats-exams-light-large');
      await t.drag(find.byType(ListView).last, const Offset(0, -1800));
      await settle();
      await shot('stats-exams-light-large-bottom');
      await t.tap(find.byTooltip('Fechar estatísticas'));
      await settle();
      failOnce = true;
      await t.tap(find.byKey(const Key('question-statistics')));
      await settle();
      expect(find.text('Tentar novamente'), findsOneWidget);
      await t.tap(find.text('Tentar novamente'));
      await settle();
      expect(find.text('No app'), findsOneWidget);
      await t.tap(find.byTooltip('Fechar estatísticas'));
      await settle();
      await t.pumpWidget(const SizedBox());
      router.dispose();
      c.dispose();
      await store.db.close();
      client.close();
    },
  );
}
