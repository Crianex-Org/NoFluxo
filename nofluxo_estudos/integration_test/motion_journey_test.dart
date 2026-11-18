import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:nofluxo_estudos/main.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/ui/screens.dart';
import 'package:nofluxo_estudos/ui/common.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets(
    'native push, cancelled back gesture, return, tabs, keyboard and auth boundary',
    (tester) async {
      await tester.runAsync(() async {
        await const SecureAuthStorage().removePersistedSession();
        final c = await bootstrap();
        var recordingMayBeActive = false;
        Future<void> stopRecording() async {
          if (!recordingMayBeActive) return;
          final stopped = await http
              .post(
                Uri.parse('http://127.0.0.1:58431/stop'),
                headers: {'Content-Type': 'application/json'},
                body: jsonEncode({
                  'platform': Platform.isIOS ? 'ios' : 'android',
                  'name': 'account-restored',
                }),
              )
              .timeout(const Duration(seconds: 20));
          expect(stopped.statusCode, 200);
          expect(jsonDecode(stopped.body)['accepted'], true);
          recordingMayBeActive = false;
        }

        try {
          await c.auth.logout();
          await tester.pumpWidget(StudyApp(controller: c));
          await tester.pumpAndSettle();
          Future<void> wait(Finder f) async {
            for (var i = 0; i < 120 && f.evaluate().isEmpty; i++) {
              await tester.pump(const Duration(milliseconds: 250));
            }
            expect(f, findsWidgets);
          }

          Future<void> capture(String name) async {
            // The recorder may start before an HTTP response reaches the test.
            // Cleanup must stop it even if this first capture request fails.
            if (name == 'subjects') recordingMayBeActive = true;
            final settings = await http
                .post(
                  Uri.parse('http://127.0.0.1:58431/settings'),
                  headers: {'Content-Type': 'application/json'},
                  body: jsonEncode({
                    'platform': Platform.isIOS ? 'ios' : 'android',
                    'name': name,
                  }),
                )
                .timeout(const Duration(seconds: 40));
            expect(settings.statusCode, 200);
            final settingsAck =
                jsonDecode(settings.body) as Map<String, dynamic>;
            expect(settingsAck['accepted'], true);
            for (var i = 0; i < 4; i++) {
              await tester.pump(const Duration(milliseconds: 250));
            }
            await tester.pumpAndSettle();
            if (name == 'large-text') {
              await tester.scrollUntilVisible(
                find.byKey(const Key('manual-sync')),
                180,
                maxScrolls: 100,
              );
              await tester.ensureVisible(find.byKey(const Key('manual-sync')));
              await tester.pumpAndSettle();
            }
            if (name == 'restore') {
              tester
                  .state<ScrollableState>(find.byType(Scrollable).first)
                  .position
                  .jumpTo(0);
              await tester.pumpAndSettle();
            }
            Map<String, dynamic>? rendered;
            if (['dark', 'large-text', 'restore'].contains(name)) {
              final context = tester.element(find.byType(AccountScreen));
              final brightness = Theme.of(context).brightness;
              final scale = MediaQuery.textScalerOf(context).scale(1);
              if (name == 'dark') expect(brightness, Brightness.dark);
              if (name == 'large-text') expect(scale, greaterThan(1.4));
              if (name == 'restore') expect(brightness, Brightness.light);
              rendered = {
                'brightness': brightness == Brightness.dark ? 'dark' : 'light',
                'text_scale': scale,
              };
            }
            final result = await http
                .post(
                  Uri.parse('http://127.0.0.1:58431/capture'),
                  headers: {'Content-Type': 'application/json'},
                  body: jsonEncode({
                    'platform': Platform.isIOS ? 'ios' : 'android',
                    'name': name,
                    'settings_id': settingsAck['settings_id'],
                    'rendered': ?rendered,
                  }),
                )
                .timeout(const Duration(seconds: 40));
            expect(result.statusCode, 200);
            expect(jsonDecode(result.body)['accepted'], true);
          }

          Future<void> waitForStudyReady() async {
            final button = find.byKey(const Key('home-study-next'));
            await wait(button);
            for (
              var i = 0;
              i < 120 && tester.widget<FilledButton>(button).onPressed == null;
              i++
            ) {
              await tester.pump(const Duration(milliseconds: 250));
            }
            expect(tester.widget<FilledButton>(button).onPressed, isNotNull);
            await tester.pumpAndSettle();
          }

          Future<void> tap(Finder f) async {
            if (f.evaluate().isEmpty) {
              await tester.scrollUntilVisible(f, 180, maxScrolls: 60);
            }
            await wait(f);
            await Scrollable.ensureVisible(
              tester.element(f.first),
              alignment: .5,
            );
            await tester.pumpAndSettle();
            await tester.tap(f.first);
            await tester.pumpAndSettle();
          }

          await tester.enterText(
            find.byKey(const Key('login-email')),
            const String.fromEnvironment('STUDY_TEST_A_EMAIL'),
          );
          await tester.enterText(
            find.byKey(const Key('login-password')),
            const String.fromEnvironment('STUDY_TEST_A_PASSWORD'),
          );
          await tap(find.byKey(const Key('login-submit')));
          await wait(find.byType(CourseCard));
          await waitForStudyReady();
          await capture('subjects');
          const subject = '0794dbc3-08d1-54f7-9c0c-3bd18a56a519';
          await tap(find.byKey(const Key('subject-$subject')));
          await wait(find.text('Programa de estudos'));
          await capture('tree');
          if (Platform.isIOS) {
            final gesture = await tester.startGesture(const Offset(2, 240));
            await gesture.moveBy(const Offset(65, 0));
            await tester.pump(const Duration(milliseconds: 80));
            await gesture.moveBy(const Offset(-65, 0));
            await gesture.up();
            await tester.pumpAndSettle();
            expect(
              find.byType(TreeScreen),
              findsOneWidget,
              reason: 'A cancelled swipe must retain the current page',
            );
            final width =
                tester.view.physicalSize.width / tester.view.devicePixelRatio;
            await tester.timedDragFrom(
              const Offset(2, 240),
              Offset(width * .9, 0),
              const Duration(milliseconds: 200),
            );
            await tester.pumpAndSettle();
          } else {
            final response = await http
                .post(Uri.parse('http://127.0.0.1:58432/back'), body: '{}')
                .timeout(const Duration(seconds: 20));
            expect(response.statusCode, 200);
            for (var i = 0; i < 8; i++) {
              await tester.pump(const Duration(milliseconds: 250));
            }
          }
          expect(find.byType(TreeScreen), findsNothing);
          await wait(find.byType(CourseCard));
          await waitForStudyReady();
          await capture('navigation-back');
          await tap(find.text('Revisões').last);
          await wait(find.byType(ReviewsScreen));
          await wait(find.text('Tudo em dia'));
          await capture('review');
          await tap(find.text('Conta').last);
          await wait(find.byType(AccountScreen));
          await tester.scrollUntilVisible(
            find.byKey(const Key('logout')),
            300,
            scrollable: find.byType(Scrollable).first,
          );
          await wait(find.byKey(const Key('logout')));
          await capture('account');
          await capture('dark');
          await capture('large-text');
          await capture('restore');
          // Authentication boundary assertions continue after recording stops.
          await stopRecording();
          await tap(find.byKey(const Key('logout')));
          await wait(find.byType(LoginScreen));
          final router = GoRouter.of(tester.element(find.byType(LoginScreen)));
          expect(router.canPop(), false);
          router.go('/account');
          await tester.pumpAndSettle();
          expect(
            find.byType(LoginScreen),
            findsOneWidget,
            reason:
                'Logout must guard private pages and discard the old tab stacks',
          );
          expect(find.byType(AccountScreen), findsNothing);
        } finally {
          // Fail closed: never navigate to sign-out while capture may continue.
          await stopRecording();
          await tester.pumpWidget(const SizedBox());
          await c.auth.logout();
          c.dispose();
          await c.store.close();
        }
      });
    },
  );
}
