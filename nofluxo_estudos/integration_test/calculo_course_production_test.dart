import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:integration_test/integration_test.dart';
import 'package:nofluxo_estudos/main.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/data/store.dart';
import 'package:nofluxo_estudos/ui/common.dart';
import 'package:nofluxo_estudos/ui/reader.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

/// Explicitly opt-in LIVE test. Only the task's synthetic user B is permitted.
/// Private defines come from /private/tmp/nofluxo-calculo-course-live-20261019/.
/// No service keys enter this app. In-memory SQLite prevents personal restoration.
void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets(
    'full Cálculo 1 optional preparation and live diagnostic explanation',
    (tester) async {
      await tester.runAsync(() async {
        const email = String.fromEnvironment('STUDY_TEST_B_EMAIL');
        const password = String.fromEnvironment('STUDY_TEST_B_PASSWORD');
        const userId = String.fromEnvironment('STUDY_TEST_B_ID');
        expect(email.startsWith('calculo-course-qa-'), true);
        expect(email.endsWith('-b@example.invalid'), true);
        expect(password.isNotEmpty && userId.isNotEmpty, true);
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
        final c = StudyController(auth, StudyApi(config.apiUrl, auth), store);
        Future<void> settle([int ms = 700]) async {
          for (var i = 0; i < ms ~/ 100; i++) {
            await tester.pump(const Duration(milliseconds: 100));
          }
        }

        Future<void> wait(Finder finder) async {
          for (var i = 0; i < 160 && finder.evaluate().isEmpty; i++) {
            await tester.pump(const Duration(milliseconds: 250));
          }
          expect(finder, findsWidgets);
        }

        Future<void> tap(Finder finder) async {
          await wait(finder);
          for (var i = 0; i < 100; i++) {
            await Scrollable.ensureVisible(
              tester.element(finder.first),
              alignment: .4,
            );
            await settle(200);
            final widget = tester.widget(finder.first);
            final enabled =
                widget is! ButtonStyleButton || widget.onPressed != null;
            final target = finder.hitTestable();
            if (enabled && target.evaluate().isNotEmpty) {
              await tester.tap(target.first);
              await settle();
              return;
            }
          }
          fail('The requested control never became enabled and hittable.');
        }

        Future<void> mathReady() async {
          for (var i = 0; i < 160; i++) {
            await tester.pump(const Duration(milliseconds: 250));
            final readers = find
                .byType(TheoryReader)
                .evaluate()
                .map(
                  (element) =>
                      (element as StatefulElement).state as TheoryReaderState,
                )
                .toList();
            expect(readers.any((reader) => reader.failed), false);
            if (readers.every((reader) => !reader.loading)) {
              await settle(2300);
              return;
            }
          }
          fail('Visible mathematical content never became ready.');
        }

        void go(String route) =>
            GoRouter.of(tester.element(find.byType(Navigator).first)).go(route);
        const subject = '44815c19-4568-5fee-93fb-29c85b9129d7';
        try {
          await tester.pumpWidget(StudyApp(controller: c));
          await wait(find.byKey(const Key('login-email')));
          await tester.enterText(find.byKey(const Key('login-email')), email);
          await tester.enterText(
            find.byKey(const Key('login-password')),
            password,
          );
          await tap(find.byKey(const Key('login-submit')));
          await wait(find.text('Seus percursos'));
          expect(c.owner, userId);
          final tree = await c.get('subjects/$subject/tree');
          final nodes = (tree['nodes'] as List).cast<Json>();
          expect(nodes.where((n) => n['topic_revision_id'] != null).length, 34);
          expect(
            nodes
                .where((n) => n['topic_revision_id'] != null)
                .every((n) => n['questions'] == 30 && n['theories'] == 1),
            true,
          );
          final prep = tree['optional_preparation'] as Json;
          final ids = (prep['topic_revision_ids'] as List).cast<String>();
          expect(ids.length, 4);
          var progress = await c.get('subjects/$subject/progress');
          expect(
            (progress['topics'] as List)
                .where((t) => ids.contains(t['topic_revision_id']))
                .every((t) => t['known'] == false),
            true,
          );
          final beforeSkip = {
            for (final dynamic t in progress['topics'] as List)
              t['topic_revision_id']: {
                'known': t['known'],
                'learned': t['learned'],
                'valid_attempts': t['valid_attempts'],
              },
          };
          go('/subject/$subject');
          await wait(find.byKey(const Key('optional-preparation')));
          expect(find.text('Simulado CGU'), findsNothing);
          await tap(find.byKey(const Key('skip-preparation')));
          await wait(find.byKey(const Key('start-practice')));
          expect(c.prefs.skippedPreparation.contains(subject), true);
          progress = await c.get('subjects/$subject/progress');
          final afterSkip = {
            for (final dynamic t in progress['topics'] as List)
              t['topic_revision_id']: {
                'known': t['known'],
                'learned': t['learned'],
                'valid_attempts': t['valid_attempts'],
              },
          };
          expect(afterSkip, beforeSkip);
          // Return through the same pop used by the visible back action.
          // The skip action stays busy until its pushed route completes.
          GoRouter.of(tester.element(find.byType(Navigator).first)).pop();
          await settle();
          await tap(find.byKey(const Key('restore-preparation')));
          expect(c.prefs.skippedPreparation.contains(subject), false);
          await tap(find.byKey(const Key('test-preparation')));
          final topic = ids.first;
          await tap(find.byKey(Key('diagnose-$topic')));
          await wait(find.byType(AnswerChoice));
          await mathReady();
          final sessions = await store.sessions(userId);
          final session = sessions.lastWhere(
            (s) => s['subject_id'] == subject && s['mode'] == 'diagnostic',
          );
          expect(session['topic_revision_id'], topic);
          expect((session['slots'] as List).length, 10);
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
          final history = await c.get('subjects/$subject/history');
          final last = (history['items'] as List).first as Json;
          expect(last['session_id'], session['id']);
          expect((last['explanation'] as String).length, greaterThan(30));
          expect(
            find.byWidgetPredicate(
              (w) => w is RichStudyText && w.source == last['explanation'],
            ),
            findsOneWidget,
          );
          final explanation = find.byWidgetPredicate(
            (w) => w is RichStudyText && w.source == last['explanation'],
          );
          await Scrollable.ensureVisible(
            tester.element(explanation),
            alignment: .15,
          );
          await mathReady();
          final download = await c.get(
            'subjects/$subject/topics/$topic/download',
          );
          expect(
            jsonEncode(download['questions']),
            isNot(contains('correct_option_id')),
          );
          final theory = (download['theories'] as List).single as Json;
          go('/theory/$subject/$topic/${theory['item_id']}');
          await wait(find.byKey(const Key('theory-reader')));
          final reader = tester.state<TheoryReaderState>(
            find.byKey(const Key('theory-reader')),
          );
          for (var i = 0; i < 160 && reader.loading; i++) {
            await tester.pump(const Duration(milliseconds: 250));
          }
          expect(reader.loading, false);
          expect(reader.failed, false);
          await mathReady();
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
        const String.fromEnvironment('CALCULO_COURSE_PRODUCTION_TEST') !=
        'authorized-after-publication',
  );
}
