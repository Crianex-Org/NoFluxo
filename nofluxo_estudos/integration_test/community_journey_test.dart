import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:http/http.dart' as http;
import 'package:nofluxo_estudos/main.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/ui/community.dart';
import 'package:go_router/go_router.dart';

class OutageClient extends http.BaseClient {
  final inner = http.Client();
  bool offline = false;
  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) {
    if (offline) throw http.ClientException('controlled native outage');
    return inner.send(request);
  }

  @override
  void close() => inner.close();
}

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets('real local comments, durable timed exam and device journey', (
    tester,
  ) async {
    await tester.runAsync(() async {
      await const SecureAuthStorage().removePersistedSession();
      final client = OutageClient();
      final c = await bootstrap(client: client);
      var primaryFailed = false;
      try {
        await c.auth.logout();
        await tester.pumpWidget(StudyApp(controller: c));
        await tester.pumpAndSettle();
        await c.auth.login(
          const String.fromEnvironment('STUDY_TEST_A_EMAIL'),
          const String.fromEnvironment('STUDY_TEST_A_PASSWORD'),
        );
        await tester.pumpAndSettle();
        Future<void> tap(Finder finder) async {
          bool enabled() {
            if (finder.evaluate().isEmpty) return false;
            final widget = finder.first.evaluate().first.widget;
            if (widget is TextField) return !widget.readOnly;
            return widget is! ButtonStyleButton || widget.onPressed != null;
          }

          for (var i = 0; i < 120; i++) {
            await tester.pump(const Duration(milliseconds: 250));
            if (finder.evaluate().isNotEmpty) {
              await tester.ensureVisible(finder);
              await tester.pump(const Duration(milliseconds: 250));
              if (enabled() && finder.hitTestable().evaluate().isNotEmpty) {
                break;
              }
            } else if (i % 4 == 3 &&
                find.byType(Scrollable).evaluate().isNotEmpty) {
              await tester.drag(
                find.byType(Scrollable).first,
                const Offset(0, -180),
              );
            }
          }
          expect(
            enabled(),
            true,
            reason: 'Native community/exam action must be ready',
          );
          expect(
            finder.hitTestable(),
            findsWidgets,
            reason: 'Native community/exam action must receive the tap',
          );
          await tester.tap(finder.hitTestable());
          await tester.pumpAndSettle(
            const Duration(milliseconds: 100),
            EnginePhase.sendSemanticsUpdate,
            const Duration(seconds: 20),
          );
        }

        Future<void> capture(String name) async {
          if (!const bool.fromEnvironment('STUDY_NATIVE_CAPTURE')) return;
          await tester.pump(const Duration(milliseconds: 500));
          for (final phase in ['settings', 'capture']) {
            final response = await http
                .post(
                  Uri.parse('http://127.0.0.1:58431/$phase'),
                  headers: {'Content-Type': 'application/json'},
                  body: jsonEncode({
                    'platform': Platform.isIOS ? 'ios' : 'android',
                    'name': name,
                  }),
                )
                .timeout(const Duration(seconds: 40));
            expect(
              response.statusCode,
              200,
              reason: jsonDecode(response.body)['code']?.toString(),
            );
            expect(jsonDecode(response.body)['accepted'], true);
          }
        }

        const subject = '0794dbc3-08d1-54f7-9c0c-3bd18a56a519';
        await tap(find.byKey(const Key('subject-$subject')));
        await capture('tree');
        final tree = await c.get('subjects/$subject/tree', refresh: true);
        const expectedRelease = String.fromEnvironment(
          'STUDY_EXPECTED_RELEASE',
        );
        if (expectedRelease.isNotEmpty) {
          expect(tree['release_id'], expectedRelease);
        }
        final nodes = (tree['nodes'] as List).cast<Json>();
        final leaf = nodes.firstWhere(
          (n) =>
              (n['questions'] as num) >= 20 &&
              (n['theories'] as num) > 0 &&
              !nodes.any((x) => x['parent_id'] == n['id']),
        );
        final path = <String>[];
        Json? node = leaf;
        while (node != null) {
          path.insert(0, node['id']);
          node = node['parent_id'] == null
              ? null
              : nodes.firstWhere((n) => n['id'] == node!['parent_id']);
        }
        for (final id in path) {
          await tap(find.byKey(Key('node-$id')));
        }
        await tap(find.text('Estudar este conteúdo').last);
        await tap(find.byKey(const Key('start-practice')));
        final answerChoice = find.byWidgetPredicate((widget) {
          final key = widget.key;
          return key is ValueKey<String> && key.value.startsWith('answer-');
        });
        for (var i = 0; i < 200 && answerChoice.evaluate().isEmpty; i++) {
          await Future<void>.delayed(const Duration(milliseconds: 100));
          await tester.pump(const Duration(milliseconds: 100));
        }
        expect(
          answerChoice,
          findsWidgets,
          reason: 'Wait for asynchronous practice preparation before choosing',
        );
        await tap(answerChoice.first);
        await tap(find.byKey(const Key('confirm-answer')));
        await tap(find.byKey(const Key('question-comments')));
        expect(find.byType(CommentsScreen), findsOneWidget);
        await tap(find.text('Mostrar spoilers'));
        // Existing shared comments may move the editor below the initial viewport.
        await tap(find.byKey(const Key('comment-text')));
        await tester.enterText(
          find.byKey(const Key('comment-text')),
          'Verificação local do comentário e da explicação.',
        );
        await tap(find.byKey(const Key('comment-send')));
        for (
          var i = 0;
          i < 120 &&
              find
                  .text('Verificação local do comentário e da explicação.')
                  .evaluate()
                  .isEmpty;
          i++
        ) {
          await tester.pump(const Duration(milliseconds: 250));
        }
        expect(
          find.text('Verificação local do comentário e da explicação.'),
          findsWidgets,
        );
        await capture('comments');
        final router = GoRouter.of(tester.element(find.byType(CommentsScreen)));
        router.go('/subject/$subject');
        await tester.pumpAndSettle();
        await tap(find.byKey(const Key('start-exam')));
        for (
          var i = 0;
          i < 200 && find.byKey(const Key('exam-clock')).evaluate().isEmpty;
          i++
        ) {
          await Future<void>.delayed(const Duration(milliseconds: 100));
          await tester.pump(const Duration(milliseconds: 100));
        }
        expect(find.byType(ExamScreen), findsOneWidget);
        expect(find.byKey(const Key('exam-clock')), findsOneWidget);
        await capture('exam');
        final screen = tester.widget<ExamScreen>(find.byType(ExamScreen));
        final paper = await c.get('exams/${screen.id}', refresh: true);
        expect(paper['official_equivalence'], false);
        if (expectedRelease.isNotEmpty) {
          expect(paper['release_id'], expectedRelease);
        }
        expect(paper.containsKey('score'), false);
        const fixture = bool.fromEnvironment('STUDY_EXAM_FIXTURE');
        const expectedCount = fixture ? 20 : 170;
        final slots = (paper['slots'] as List).cast<Json>();
        expect(slots.length, expectedCount);
        if (!fixture) {
          expect(slots.where((s) => s['section'] == 'basic').length, 40);
          expect(
            slots.where((s) => s['section'] == 'complementary').length,
            40,
          );
          expect(slots.where((s) => s['section'] == 'specific').length, 90);
          expect(slots.every((s) => s['format'] == 'CE'), true);
        }
        final first = slots.first;
        client.offline = true;
        await tap(
          first['format'] == 'CE'
              ? find.byKey(const Key('exam-answer-true'))
              : find.byKey(const Key('exam-answer-A')),
        );
        await tap(find.byKey(const Key('exam-confirm')));
        final pending = await c.store.forSlot(c.owner!, first['id']);
        expect(pending!['state'], 'queued');
        await tap(find.byKey(const Key('exam-index')));
        await tap(find.byKey(const Key('exam-jump-0')));
        await tap(
          first['format'] == 'CE'
              ? find.byKey(const Key('exam-answer-false'))
              : find.byKey(const Key('exam-answer-B')),
        );
        await tap(find.byKey(const Key('exam-confirm')));
        final revised = await c.store.forSlot(c.owner!, first['id']);
        expect(revised!['body']['expected_event_id'], pending['event_id']);
        await tap(find.byKey(const Key('exam-index')));
        await tap(find.byKey(const Key('exam-jump-0')));
        await tap(find.byKey(const Key('exam-clear')));
        final cleared = await c.store.forSlot(c.owner!, first['id']);
        expect(cleared!['body']['answer'], isNull);
        expect(cleared['body']['expected_event_id'], revised['event_id']);
        client.offline = false;
        await c.sync();
        expect(
          (await c.store.forSlot(c.owner!, first['id']))!['state'],
          'acked',
        );
        await tap(find.byKey(const Key('exam-finish')));
        await tap(find.text('Encerrar').last);
        for (
          var i = 0;
          i < 100 &&
              find.textContaining('/$expectedCount acertos').evaluate().isEmpty;
          i++
        ) {
          await Future<void>.delayed(const Duration(milliseconds: 100));
          await tester.pump(const Duration(milliseconds: 100));
        }
        expect(find.textContaining('/$expectedCount acertos'), findsOneWidget);
        expect(
          (await c.store.cached(c.owner!, 'exams/${screen.id}'))!['score'],
          isNotNull,
        );
        final finished = await c.get('exams/${screen.id}', refresh: true);
        if (expectedRelease.isNotEmpty) {
          expect(finished['release_id'], expectedRelease);
        }
        binding.reportData = {
          'scope': 'current-release-community-and-exam',
          'release_id': tree['release_id'],
          'exam_id': screen.id,
          'exam_release_id': paper['release_id'],
          'slot_count': slots.length,
          'question_revision_ids': slots.map((s) => s['revision_id']).toList(),
          'offline_change_and_clear_acked': true,
          'finished_score_present': finished['score'] != null,
        };
        await capture('exam-result');
        router.go('/devices');
        await tester.pumpAndSettle();
        expect(find.byType(DevicesScreen), findsOneWidget);
        await capture('devices');
        await capture('account-restored');
        await c.auth.logout();
        await tester.pumpAndSettle();
      } catch (error) {
        primaryFailed = true;
        debugPrint('Native journey primary failure: $error');
        rethrow;
      } finally {
        if (const bool.fromEnvironment('STUDY_NATIVE_CAPTURE')) {
          final response = await http
              .post(
                Uri.parse('http://127.0.0.1:58431/stop'),
                headers: {'Content-Type': 'application/json'},
                body: jsonEncode({
                  'platform': Platform.isIOS ? 'ios' : 'android',
                  'name': 'account-restored',
                }),
              )
              .timeout(const Duration(seconds: 20));
          if (!primaryFailed) {
            expect(
              response.statusCode,
              200,
              reason: jsonDecode(response.body)['code']?.toString(),
            );
          } else if (response.statusCode != 200) {
            debugPrint(
              'Capture cleanup after primary failure: '
              '${jsonDecode(response.body)['code']}',
            );
          }
        }
        await tester.pumpWidget(const SizedBox());
        await c.auth.logout();
        c.dispose();
        await c.store.close();
        client.close();
      }
    });
  });
}
