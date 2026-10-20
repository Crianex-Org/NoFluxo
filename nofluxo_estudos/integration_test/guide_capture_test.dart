import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:nofluxo_estudos/main.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/ui/common.dart';

/// Guide-only captures for screens the journeys do not reach (unit path, node
/// card, completion, streak, reviews, history, login appearances). Needs a
/// local host helper on 127.0.0.1:58432; not part of the regular suite.
const subject = '0794dbc3-08d1-54f7-9c0c-3bd18a56a519';
const basics = '723fd9c7-9c62-52c8-9070-c908234f0038';
const estado = '55446df4-0edb-527d-823d-067ee291e576';
const estado11 = 'c5f6b1e0-2dd6-51ab-bd19-fcc3c74577d0';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets('guide captures for the current design', (tester) async {
    await tester.runAsync(() async {
      await const SecureAuthStorage().removePersistedSession();
      final c = await bootstrap();
      await c.auth.logout();
      await tester.pumpWidget(StudyApp(controller: c));
      await tester.pumpAndSettle();
      final platform = Platform.isIOS ? 'ios' : 'android';

      Future<void> host(String path, Map<String, String> body) async {
        final r = await http
            .post(
              Uri.parse('http://127.0.0.1:58432/$path'),
              headers: {'Content-Type': 'application/json'},
              body: jsonEncode({'platform': platform, ...body}),
            )
            .timeout(const Duration(seconds: 40));
        expect(r.statusCode, 200);
      }

      Future<void> settle([int ms = 900]) async {
        for (var i = 0; i < ms ~/ 100; i++) {
          await tester.pump(const Duration(milliseconds: 100));
        }
      }

      Future<void> shot(String name) async {
        await settle();
        await host('shot', {'name': name});
      }

      Future<void> wait(Finder f) async {
        for (var i = 0; i < 120 && f.evaluate().isEmpty; i++) {
          await tester.pump(const Duration(milliseconds: 250));
        }
        expect(f, findsWidgets);
      }

      Future<void> tap(Finder f) async {
        await wait(f);
        await Scrollable.ensureVisible(tester.element(f.first), alignment: .4);
        await settle(400);
        await tester.tap(f.first, warnIfMissed: false);
        await settle(600);
      }

      void go(String route) =>
          GoRouter.of(tester.element(find.byType(Navigator).first)).go(route);

      // Login appearances.
      await wait(find.byKey(const Key('login-email')));
      await host('appearance', {'mode': 'light'});
      await shot('login-light');
      await host('appearance', {'mode': 'dark'});
      await shot('login-dark');
      await host('appearance', {'mode': 'light'});
      await host('appearance', {'mode': 'large'});
      await shot('login-large');
      await host('appearance', {'mode': 'normal'});
      await settle();

      await tester.enterText(
        find.byKey(const Key('login-email')),
        const String.fromEnvironment('STUDY_TEST_A_EMAIL'),
      );
      await tester.enterText(
        find.byKey(const Key('login-password')),
        const String.fromEnvironment('STUDY_TEST_A_PASSWORD'),
      );
      await tap(find.byKey(const Key('login-submit')));
      // Courses are grouped below the fold; the catalog heading is on screen.
      await wait(find.text('Seus percursos'));
      await shot('home');

      // Tree levels and the unit path with the edital's unit headings.
      go('/subject/$subject/node/$basics');
      await wait(find.byKey(const Key('node-$estado')));
      await shot('tree-branches');
      go('/subject/$subject/node/$estado');
      await wait(find.byKey(const Key('node-$estado11')));
      await shot('unit-path');
      await host('appearance', {'mode': 'dark'});
      await shot('unit-path-dark');
      await host('appearance', {'mode': 'light'});
      await tester.drag(find.byType(Scrollable).first, const Offset(0, -1500));
      await shot('unit-path-2');
      await tester.drag(find.byType(Scrollable).first, const Offset(0, 1500));
      await settle();
      await tap(find.byKey(const Key('node-$estado11')));
      await shot('node-card');

      // A full practice run up to the completion screen.
      await tap(find.text('Estudar este conteúdo').last);
      await tap(find.byKey(const Key('start-practice')));
      await wait(find.byType(AnswerChoice));
      // A resumed session may already have answered slots: continue them.
      for (
        var i = 0;
        i < 12 && find.byKey(const Key('session-done')).evaluate().isEmpty;
        i++
      ) {
        await settle(400);
        if (find.byKey(const Key('next-question')).evaluate().isEmpty) {
          await tap(
            find.byWidgetPredicate(
              (w) =>
                  w is AnswerChoice &&
                  w.onTap != null &&
                  w.key is ValueKey &&
                  (w.key as ValueKey).value.toString().startsWith('answer-'),
            ),
          );
          await tap(find.byKey(const Key('confirm-answer')));
          await wait(find.byKey(const Key('next-question')));
          if (i == 0) await shot('practice-feedback');
        }
        await tap(find.byKey(const Key('next-question')));
      }
      await wait(find.byKey(const Key('session-done')));
      await shot('completion');
      await tap(find.byKey(const Key('session-done')));

      go('/streak');
      await settle(2500);
      await shot('streak');
      go('/reviews');
      await settle(2000);
      await shot('reviews');
      go('/history/$subject');
      await settle(2000);
      await shot('history');

      // Statistics: charts animate in; tap a bar; contents; dark.
      await host('record', {'action': 'start', 'name': 'stats'});
      go('/stats/$subject');
      await settle(2600);
      await shot('stats-top');
      final bars = find.byType(CustomPaint).evaluate().where((e) {
        final size = (e.renderObject as RenderBox?)?.size;
        return size != null && size.height == 150;
      });
      if (bars.isNotEmpty) {
        final rect = tester.getRect(find.byWidget(bars.first.widget));
        await tester.tapAt(Offset(rect.right - 4, rect.bottom - 20));
        await settle(600);
        await shot('stats-bar');
      }
      await tester.drag(find.byType(Scrollable).first, const Offset(0, -700));
      await settle(2200);
      await shot('stats-mid');
      await tester.drag(find.byType(Scrollable).first, const Offset(0, -900));
      await settle(2200);
      await shot('stats-bottom');
      await host('record', {'action': 'stop'});
      await tester.drag(find.byType(Scrollable).first, const Offset(0, 3000));
      await host('appearance', {'mode': 'dark'});
      await settle(1500);
      await shot('stats-dark');
      await host('appearance', {'mode': 'light'});

      // Conta: top, scrolled and dark.
      go('/account');
      await settle(2000);
      await shot('account-top');
      // Daily goal picker: still frames and a recording of a change.
      await Scrollable.ensureVisible(
        tester.element(find.byKey(const Key('goal-50'))),
        alignment: .45,
      );
      await shot('goal-before');
      await host('record', {'action': 'start', 'name': 'goal-change'});
      await tap(find.byKey(const Key('goal-120')));
      await settle(1200);
      await tap(find.byKey(const Key('goal-20')));
      await settle(1200);
      await shot('goal-after');
      await tap(find.byKey(const Key('goal-50')));
      await settle(1200);
      await host('record', {'action': 'stop'});
      await tester.drag(find.byType(Scrollable).first, const Offset(0, 3000));
      await settle();
      await tester.drag(find.byType(Scrollable).first, const Offset(0, -700));
      await shot('account-mid');
      await tester.drag(find.byType(Scrollable).first, const Offset(0, -1400));
      await shot('account-bottom');
      await tester.drag(find.byType(Scrollable).first, const Offset(0, 3000));
      await host('appearance', {'mode': 'dark'});
      await shot('account-dark');
      await host('appearance', {'mode': 'light'});

      // Simulado: expanded header, auto-fold on answer, index and jump.
      go('/subject/$subject');
      await tap(find.byKey(const Key('start-exam')));
      await wait(find.byKey(const Key('exam-clock')));
      await settle(1500);
      await shot('exam-expanded');
      await host('record', {'action': 'start', 'name': 'exam-flow'});
      await settle(600);
      final answer = find.byWidgetPredicate(
        (w) =>
            w is AnswerChoice &&
            w.onTap != null &&
            w.key is ValueKey &&
            (w.key as ValueKey).value.toString().startsWith('exam-answer-'),
      );
      await tap(answer);
      await tap(find.byKey(const Key('exam-confirm')));
      await settle(1400);
      await shot('exam-folded');
      await tester.tap(find.byKey(const Key('exam-index')));
      await settle(1400);
      await shot('exam-index');
      await tester.tap(find.byKey(const Key('exam-jump-0')));
      await settle(1400);
      await shot('exam-back');
      await tester.drag(find.byType(Scrollable).first, const Offset(0, 400));
      await settle(1200);
      await shot('exam-unfolded');
      await host('record', {'action': 'stop'});
      await host('appearance', {'mode': 'dark'});
      await settle(800);
      await shot('exam-dark');
      await host('appearance', {'mode': 'light'});
      // The finish button sits below the question: build it by scrolling.
      await tester.scrollUntilVisible(
        find.byKey(const Key('exam-finish')),
        300,
        scrollable: find.byType(Scrollable).first,
      );
      await tap(find.byKey(const Key('exam-finish')));
      await tap(find.text('Encerrar').last);
      await settle(3000);
      await wait(find.textContaining(' acertos'));
      await settle(1500);
      await shot('exam-result');
      await tester.scrollUntilVisible(
        find.byKey(const Key('exam-filter-wrong')),
        250,
        scrollable: find.byType(Scrollable).first,
      );
      await settle(800);
      await shot('exam-result-sections');
      await tap(find.byKey(const Key('exam-filter-wrong')));
      await settle(900);
      await shot('exam-result-wrong');
      await tester.drag(find.byType(Scrollable).first, const Offset(0, 3000));
      await host('appearance', {'mode': 'dark'});
      await settle(800);
      await shot('exam-result-dark');
      await host('appearance', {'mode': 'light'});
    });
  });
}
