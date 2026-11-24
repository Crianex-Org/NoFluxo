import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:integration_test/integration_test.dart';
import 'package:nofluxo_estudos/main.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/data/store.dart';
import 'package:nofluxo_estudos/ui/common.dart';
import 'package:nofluxo_estudos/ui/reader.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

/// Explicitly opt-in LIVE production verification with temporary synthetic Auth.
/// Pass only synthetic STUDY_TEST_A_EMAIL/PASSWORD via a private defines file.
/// Uses a separate in-memory SQLite store and does not restore personal sessions.
void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets(
    'Cálculo 1 production theory, question and explanation',
    (tester) async {
      await tester.runAsync(() async {
        await dotenv.load(fileName: '.env');
        final config = AppConfig.from(dotenv.env);
        expect(config.supabaseUrl.host, 'lijmhbstgdinsukovyfl.supabase.co');
        expect(
          config.apiUrl.toString(),
          'https://no-fluxo-api-estudos.crianex.com',
        );
        final client = SupabaseClient(
          config.supabaseUrl.toString(),
          config.anonKey,
          authOptions: const AuthClientOptions(autoRefreshToken: false),
        );
        final auth = SupabaseAuthGateway(client);
        final store = await StudyStore.open(path: ':memory:');
        final c = StudyController(
          auth,
          StudyApi(config.apiUrl, auth),
          store,
          platform: 'ios',
        );
        Future<void> settle([int ms = 800]) async {
          for (var i = 0; i < ms ~/ 100; i++) {
            await tester.pump(const Duration(milliseconds: 100));
          }
        }

        Future<void> wait(Finder f) async {
          for (var i = 0; i < 120 && f.evaluate().isEmpty; i++) {
            await tester.pump(const Duration(milliseconds: 250));
          }
          expect(f, findsWidgets);
        }

        Future<void> tap(Finder f) async {
          await wait(f);
          await Scrollable.ensureVisible(
            tester.element(f.first),
            alignment: .4,
          );
          await settle(350);
          await tester.tap(f.first, warnIfMissed: false);
          await settle();
        }

        Future<void> shot(String name) async {
          if (!const bool.fromEnvironment('CALCULO_CAPTURE')) return;
          final r = await http
              .post(
                Uri.parse('http://127.0.0.1:58435/shot'),
                headers: {'Content-Type': 'application/json'},
                body: jsonEncode({'name': name}),
              )
              .timeout(const Duration(seconds: 15));
          expect(r.statusCode, 200);
        }

        void go(String route) =>
            GoRouter.of(tester.element(find.byType(Navigator).first)).go(route);
        try {
          await tester.pumpWidget(StudyApp(controller: c));
          await wait(find.byKey(const Key('login-email')));
          await tester.enterText(
            find.byKey(const Key('login-email')),
            const String.fromEnvironment('STUDY_TEST_A_EMAIL'),
          );
          await tester.enterText(
            find.byKey(const Key('login-password')),
            const String.fromEnvironment('STUDY_TEST_A_PASSWORD'),
          );
          await tap(find.byKey(const Key('login-submit')));
          await wait(find.text('Seus percursos'));
          const subject = '44815c19-4568-5fee-93fb-29c85b9129d7';
          await tap(find.byKey(const Key('course-filter-university')));
          await wait(find.byKey(const Key('subject-$subject')));
          await shot('ios-production-course');
          await tap(find.byKey(const Key('subject-$subject')));
          final tree = await c.get('subjects/$subject/tree');
          final topics = (tree['nodes'] as List)
              .where((n) => n['topic_revision_id'] != null)
              .toList();
          expect(topics.length, 6);
          expect(
            topics.every((n) => n['questions'] == 30 && n['theories'] == 1),
            true,
          );
          final topic = topics.first['topic_revision_id'];
          final download = await c.get(
            'subjects/$subject/topics/$topic/download',
          );
          expect((download['questions'] as List).length, 30);
          expect((download['theories'] as List).length, 1);
          expect(
            jsonEncode(download['questions']),
            isNot(contains('correct_option_id')),
          );
          final theory = (download['theories'] as List).single;
          go('/theory/$subject/$topic/${theory['item_id']}');
          await wait(find.byKey(const Key('theory-reader')));
          final reader = tester.state<TheoryReaderState>(
            find.byKey(const Key('theory-reader')),
          );
          for (var i = 0; i < 120 && reader.loading; i++) {
            await tester.pump(const Duration(milliseconds: 250));
          }
          expect(reader.loading, false);
          expect(reader.failed, false);
          await settle(1800);
          await shot('ios-production-theory');
          go('/topic/$subject/$topic');
          await tap(find.byKey(const Key('start-practice')));
          await wait(find.byType(AnswerChoice));
          final first = find.byWidgetPredicate(
            (w) =>
                w is AnswerChoice &&
                w.onTap != null &&
                w.key is ValueKey &&
                (w.key as ValueKey).value.toString().startsWith('answer-'),
          );
          await tap(first);
          await tap(find.byKey(const Key('confirm-answer')));
          await wait(find.byKey(const Key('next-question')));
          await wait(find.text('Explicação'));
          await Scrollable.ensureVisible(
            tester.element(find.text('Explicação')),
            alignment: .15,
          );
          await settle(2200);
          final history = await c.get('subjects/$subject/history');
          final last = (history['items'] as List).first;
          expect((last['explanation'] as String).length, greaterThan(30));
          expect(
            find.byWidgetPredicate(
              (w) => w is RichStudyText && w.source == last['explanation'],
            ),
            findsOneWidget,
          );
          await shot('ios-production-explanation');
          expect(tester.takeException(), isNull);
        } finally {
          await tester.pumpWidget(const SizedBox());
          c.dispose();
          c.api.close();
          auth.dispose();
          await client.auth.signOut(scope: SignOutScope.local);
          await client.dispose();
          await store.close();
        }
      });
    },
    skip:
        const String.fromEnvironment('CALCULO_PRODUCTION_TEST') != 'authorized',
  );
}
