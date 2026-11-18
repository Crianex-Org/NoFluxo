import 'dart:convert';
import 'dart:io';
import 'support/native_dom.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:http/http.dart' as http;
import 'package:go_router/go_router.dart';
import 'package:nofluxo_estudos/main.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/ui/reader.dart';
import 'package:nofluxo_estudos/ui/common.dart';
import 'package:nofluxo_estudos/ui/screens.dart';
import 'package:nofluxo_estudos/ui/session_ui.dart';

class SwitchableClient extends http.BaseClient {
  final http.Client inner = http.Client();
  bool offline = false;
  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) {
    if (offline) throw http.ClientException('simulated connection outage');
    return inner.send(request);
  }

  @override
  void close() => inner.close();
}

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets('real local study journey, offline evidence and account boundaries', (
    tester,
  ) async {
    await tester.runAsync(() async {
      await const SecureAuthStorage().removePersistedSession();
      final client = SwitchableClient();
      final c = await bootstrap(client: client);
      debugPrint("Journey bootstrap ready");
      await c.auth.logout();
      debugPrint("Journey local signout ready");
      debugPrint(
        'Journey before first pump owner=${c.owner == null ? 'signed-out' : 'restored'}',
      );
      await tester
          .pumpWidget(StudyApp(controller: c))
          .timeout(const Duration(seconds: 20));
      debugPrint('Journey first pump complete');
      await tester.pumpAndSettle(
        const Duration(milliseconds: 100),
        EnginePhase.sendSemanticsUpdate,
        const Duration(seconds: 20),
      );
      const captureEnabled = bool.fromEnvironment('STUDY_NATIVE_CAPTURE');
      final settingsIds = <String, String>{};
      Future<void> coordinate(
        String phase,
        String name, {
        Json? rendered,
      }) async {
        if (!captureEnabled) return;
        final response = await http
            .post(
              Uri.parse('http://127.0.0.1:58431/$phase'),
              headers: {'Content-Type': 'application/json'},
              body: jsonEncode({
                'platform': Platform.isIOS ? 'ios' : 'android',
                'name': name,
                if (phase == 'capture' && settingsIds.containsKey(name))
                  'settings_id': settingsIds[name],
                'rendered': ?rendered,
              }),
            )
            .timeout(const Duration(seconds: 40));
        expect(
          response.statusCode,
          200,
          reason: 'Native capture coordinator must acknowledge $phase/$name',
        );
        final ack = jsonDecode(response.body) as Json;
        expect(ack['accepted'], true);
        if (phase == 'settings' && ack['settings_id'] is String) {
          settingsIds[name] = ack['settings_id'];
        }
      }

      Future<void> checkpoint(String name, {Finder? reveal}) async {
        await coordinate('settings', name);
        for (var frame = 0; frame < 4; frame++) {
          await tester.pump(const Duration(milliseconds: 250));
        }
        if (reveal != null) {
          if (reveal.evaluate().isEmpty) {
            await tester.scrollUntilVisible(
              reveal,
              180,
              scrollable: find.byType(Scrollable).first,
              maxScrolls: 100,
            );
          }
          await tester.ensureVisible(reveal.first);
          await tester.pumpAndSettle(
            const Duration(milliseconds: 100),
            EnginePhase.sendSemanticsUpdate,
            const Duration(seconds: 20),
          );
        }
        Json? rendered;
        if (captureEnabled &&
            (name == 'dark' || name == 'large-text' || name == 'restore')) {
          final context = tester.element(find.byType(ProgressScreen));
          final brightness = Theme.of(context).brightness;
          final scale = MediaQuery.textScalerOf(context).scale(1);
          debugPrint(
            'RENDER_METRICS $name brightness=$brightness scale=$scale',
          );
          if (name == 'dark') expect(brightness, Brightness.dark);
          if (name == 'large-text') expect(scale, greaterThan(1.4));
          if (name == 'restore') expect(brightness, Brightness.light);
          rendered = {
            'brightness': brightness == Brightness.dark ? 'dark' : 'light',
            'text_scale': scale,
          };
        }
        await coordinate('capture', name, rendered: rendered);
        debugPrint('CHECKPOINT $name');
      }

      Future<void> waitFor(Finder finder, {bool scroll = false}) async {
        for (var i = 0; i < 120 && finder.evaluate().isEmpty; i++) {
          await tester.pump(const Duration(milliseconds: 250));
          if (scroll &&
              i % 4 == 3 &&
              find.byType(Scrollable).evaluate().isNotEmpty) {
            await tester.drag(
              find.byType(Scrollable).first,
              const Offset(0, -180),
            );
            await tester.pump(const Duration(milliseconds: 250));
          }
        }
        if (finder.evaluate().isEmpty) {
          debugPrint(
            'Journey wait failed: signedIn=${c.owner != null}, loginVisible=${find.byType(LoginScreen).evaluate().isNotEmpty}, notices=${tester.widgetList<Notice>(find.byType(Notice)).map((n) => n.text).join('; ')}',
          );
        }
        expect(finder, findsWidgets);
      }

      Future<void> tap(Finder finder) async {
        if (finder.evaluate().isEmpty &&
            find.byType(Scrollable).evaluate().isNotEmpty) {
          final scrollable = tester.state<ScrollableState>(
            find.byType(Scrollable).first,
          );
          scrollable.position.jumpTo(scrollable.position.minScrollExtent);
          await tester.pump(const Duration(milliseconds: 250));
        }
        for (var i = 0; i < 100 && finder.evaluate().isEmpty; i++) {
          await tester.pump(const Duration(milliseconds: 250));
          if (i % 4 == 3 && find.byType(Scrollable).evaluate().isNotEmpty) {
            await tester.drag(
              find.byType(Scrollable).first,
              const Offset(0, -250),
            );
            await tester.pump(const Duration(milliseconds: 250));
          }
        }
        await waitFor(finder);
        bool enabled() {
          final widget = finder.first.evaluate().first.widget;
          if (widget is ButtonStyleButton) return widget.onPressed != null;
          if (widget is AnswerChoice) return widget.onTap != null;
          if (widget is IconButton) return widget.onPressed != null;
          return true;
        }

        for (var i = 0; i < 120 && !enabled(); i++) {
          await tester.pump(const Duration(milliseconds: 250));
        }
        expect(
          enabled(),
          true,
          reason: 'Native action must be enabled before tapping',
        );
        await Scrollable.ensureVisible(
          tester.element(finder.first),
          alignment: .5,
        );
        await tester.pumpAndSettle(
          const Duration(milliseconds: 100),
          EnginePhase.sendSemanticsUpdate,
          const Duration(seconds: 20),
        );
        // Android IME/route metrics can settle after the first scroll/pump.
        // Require a real hit target rather than accepting a missed test tap.
        for (
          var i = 0;
          i < 120 && finder.hitTestable().evaluate().isEmpty;
          i++
        ) {
          await tester.pump(const Duration(milliseconds: 250));
          await Scrollable.ensureVisible(
            tester.element(finder.first),
            alignment: .5,
          );
        }
        expect(
          finder.hitTestable(),
          findsWidgets,
          reason: 'Native tap must hit the current visible control',
        );
        await tester.tap(finder.hitTestable().first);
        await tester.pumpAndSettle(
          const Duration(milliseconds: 100),
          EnginePhase.sendSemanticsUpdate,
          const Duration(seconds: 20),
        );
      }

      Future<void> login(String email, String password) async {
        await waitFor(find.byKey(const Key('login-email')));
        await waitFor(find.byKey(const Key('login-password')));
        await tester.ensureVisible(find.byKey(const Key('login-email')));
        await tester.enterText(find.byKey(const Key('login-email')), email);
        await tester.enterText(
          find.byKey(const Key('login-password')),
          password,
        );
        await tap(find.byKey(const Key('login-submit')));
        await waitFor(find.byType(CourseCard));
      }

      await login(
        const String.fromEnvironment('STUDY_TEST_A_EMAIL'),
        const String.fromEnvironment('STUDY_TEST_A_PASSWORD'),
      );
      await checkpoint('subjects');
      final ownerA = c.owner!;
      final subjects = await c.get('subjects');
      const requestedSubject = String.fromEnvironment('STUDY_TEST_SUBJECT');
      final subject = requestedSubject.isEmpty
          ? (subjects['subjects'] as List).first['id'] as String
          : requestedSubject;
      expect(
        (subjects['subjects'] as List).any((s) => s['id'] == subject),
        true,
      );
      final selectedSubject = (subjects['subjects'] as List)
          .cast<Json>()
          .firstWhere((entry) => entry['id'] == subject);
      const expectedRelease = String.fromEnvironment('STUDY_EXPECTED_RELEASE');
      const acceptanceMode = bool.fromEnvironment('STUDY_ACCEPTANCE_MODE');
      void assertRelease(Json response, String surface) {
        if (expectedRelease.isNotEmpty) {
          expect(
            response['release_id'],
            expectedRelease,
            reason: '$surface must use the activated acceptance release',
          );
        }
      }

      final tree = await c.get('subjects/$subject/tree', refresh: true);
      assertRelease(tree, 'tree');
      final sessionRevisionPins = <Json>[];
      Future<Json> recordSessionPins() async {
        final screen = tester.widget<SessionScreen>(find.byType(SessionScreen));
        final session = await c.get('sessions/${screen.id}', refresh: true);
        assertRelease(session, 'session/${session['mode']}');
        expect(session['subject_id'], subject);
        final slots = (session['slots'] as List).cast<Json>();
        for (final slot in slots) {
          expect(slot['revision_id'], isA<String>());
          expect(slot['question']['revision_id'], slot['revision_id']);
        }
        sessionRevisionPins.add({
          'session_id': session['id'],
          'mode': session['mode'],
          'release_id': session['release_id'],
          'questions': [
            for (final slot in slots)
              {'item_id': slot['item_id'], 'revision_id': slot['revision_id']},
          ],
        });
        return session;
      }

      final nodes = (tree['nodes'] as List).cast<Json>();
      // A true leaf: refined parents keep their theory but not their questions.
      final leaf = nodes.firstWhere(
        (n) =>
            (n['questions'] as int) >= 20 &&
            (n['theories'] as int) >= 1 &&
            !nodes.any((x) => x['parent_id'] == n['id']),
      );
      await tap(find.byKey(Key('subject-$subject')));
      await checkpoint('tree');
      final path = <Json>[];
      Json? n = leaf;
      while (n != null) {
        path.insert(0, n);
        final parent = n['parent_id'];
        n = parent == null ? null : nodes.firstWhere((x) => x['id'] == parent);
      }
      for (final node in path) {
        await tap(find.byKey(Key('node-${node['id']}')));
      }
      // Leaf cards open a detail sheet; its button is the topmost match.
      await tap(find.text('Estudar este conteúdo').last);
      await checkpoint('topic');
      final topic = leaf['topic_revision_id'];
      final content = await c.get(
        'subjects/$subject/topics/$topic/download',
        refresh: true,
      );
      assertRelease(content, 'topic download');
      final theory = (content['theories'] as List).first;
      expect(theory['revision_id'], isA<String>());
      await tap(find.byKey(Key('theory-${theory['item_id']}')));
      await waitFor(find.byKey(const Key('theory-reader')));
      final state = tester.state<TheoryReaderState>(
        find.byKey(const Key('theory-reader')),
      );
      Future<void> readyReader(TheoryReaderState reader) async {
        final deadline = Stopwatch()..start();
        while (reader.loading &&
            deadline.elapsed < const Duration(seconds: 20)) {
          await Future<void>.delayed(const Duration(milliseconds: 100));
          await tester.pump(const Duration(milliseconds: 100));
        }
        expect(
          reader.loading,
          false,
          reason: 'Reader must acknowledge startup readiness',
        );
        expect(
          reader.failed,
          false,
          reason: 'Reader must not hide a startup failure',
        );
      }

      await readyReader(state);
      await checkpoint('theory');
      await tap(find.byKey(const Key('finish-theory')));
      debugPrint('Journey reading queued/synced status=${c.syncError ?? 'ok'}');
      await checkpoint('after-read');
      await tap(find.byKey(const Key('start-practice')));
      await waitFor(find.byType(AnswerChoice));
      await recordSessionPins();
      await checkpoint('question');
      for (
        var i = 0;
        i < 10 && find.byKey(const Key('session-done')).evaluate().isEmpty;
        i++
      ) {
        final options = find.byWidgetPredicate(
          (w) =>
              w is AnswerChoice &&
              w.key is ValueKey &&
              (w.key as ValueKey).value.toString().startsWith('answer-'),
        );
        await tap(options);
        await tap(find.byKey(const Key('confirm-answer')));
        await waitFor(find.byKey(const Key('next-question')));
        // The correct answer is spelled out only after a wrong answer.
        final verdict = tester
            .widget<FeedbackPanel>(find.byType(FeedbackPanel))
            .kind;
        expect(verdict, anyOf(FeedbackKind.correct, FeedbackKind.incorrect));
        if (verdict == FeedbackKind.incorrect) {
          await waitFor(find.byKey(const Key('correct-answer-label')));
        }
        if (i == 0) await checkpoint('result');
        await tap(find.byKey(const Key('next-question')));
      }
      await tap(find.byKey(const Key('session-done')));
      await checkpoint('progress');
      await checkpoint('dark');
      await checkpoint(
        'large-text',
        reveal: find.byKey(Key('progress-$topic')),
      );
      await checkpoint('restore');
      final progress = await c.get('subjects/$subject/progress');
      expect(
        (progress['topics'] as List).firstWhere(
          (t) => t['topic_revision_id'] == topic,
        )['practice_completed'],
        true,
      );
      // Returning to a completed flow must not reopen its final question.
      expect(find.byKey(const Key('confirm-answer')), findsNothing);
      int? rendered;
      int? optionSvg;
      // Component math evidence is separate from real-content acceptance.
      // The default journey retains the historical bundled-renderer probe.
      if (!acceptanceMode) {
        final activeContext = tester.element(find.byType(ProgressScreen));
        var equationOptionTapped = false;
        Navigator.of(activeContext).push(
          MaterialPageRoute<void>(
            builder: (_) => Scaffold(
              body: SafeArea(
                child: Column(
                  children: [
                    const Expanded(
                      child: TheoryReader(
                        key: Key('math-probe'),
                        source: r'''## Equações offline
\(x^2 + 2x = 0\)
\[\ce{2H2 + O2 -> 2H2O}\]''',
                      ),
                    ),
                    AnswerChoice(
                      key: const Key('equation-option'),
                      text: r'A. \(\ce{H2O}\)',
                      selected: false,
                      onTap: () => equationOptionTapped = true,
                    ),
                  ],
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle(
          const Duration(milliseconds: 100),
          EnginePhase.sendSemanticsUpdate,
          const Duration(seconds: 20),
        );
        final probe = tester.state<TheoryReaderState>(
          find.byKey(const Key('math-probe')),
        );
        client.offline = true;
        await readyReader(probe);
        final svgCount = await probe.controller
            .runJavaScriptReturningResult(
              'document.querySelectorAll("mjx-container svg").length',
            )
            .timeout(const Duration(seconds: 5));
        debugPrint('MATH_RESULT svg=$svgCount type=${svgCount.runtimeType}');
        rendered = nativeDomCount(svgCount);
        expect(rendered, greaterThanOrEqualTo(2));
        final errors = await probe.controller.runJavaScriptReturningResult(
          'document.querySelectorAll("[data-mjx-error],merror").length',
        );
        final errorCount = nativeDomCount(errors);
        expect(errorCount, 0);
        final optionReader = tester.state<TheoryReaderState>(
          find.descendant(
            of: find.byKey(const Key('equation-option')),
            matching: find.byType(TheoryReader),
          ),
        );
        await readyReader(optionReader);
        optionSvg = nativeDomCount(
          await optionReader.controller
              .runJavaScriptReturningResult(
                'document.querySelectorAll("mjx-container svg").length',
              )
              .timeout(const Duration(seconds: 5)),
        );
        expect(optionSvg, greaterThanOrEqualTo(1));
        await tap(find.byKey(const Key('equation-option')));
        expect(equationOptionTapped, true);
        await checkpoint('math-offline');
        Navigator.of(activeContext).pop();
        await tester.pumpAndSettle(
          const Duration(milliseconds: 100),
          EnginePhase.sendSemanticsUpdate,
          const Duration(seconds: 20),
        );
        client.offline = false;
      }
      await tap(find.byKey(Key('progress-$topic')));
      await tap(find.byKey(const Key('download-topic')));
      await waitFor(
        find.text(
          'Teoria e prática salvas. Você pode responder offline; a correção chega ao sincronizar.',
        ),
      );
      client.offline = true;
      await tap(find.byKey(const Key('start-practice')));
      await waitFor(find.byType(AnswerChoice));
      final options = find.byWidgetPredicate(
        (w) =>
            w is AnswerChoice &&
            w.key is ValueKey &&
            (w.key as ValueKey).value.toString().startsWith('answer-'),
      );
      await tap(options);
      await tap(find.byKey(const Key('confirm-answer')));
      expect(
        find.text(
          'Resposta salva. A correção ficará disponível ao sincronizar.',
        ),
        findsOneWidget,
      );
      expect(
        (await c.store.pending(
          ownerA,
        )).where((o) => o['kind'] == 'attempt').length,
        1,
      );
      final queued = (await c.store.pending(
        ownerA,
      )).singleWhere((o) => o['kind'] == 'attempt');
      final queuedEventId = queued['event_id'];
      await checkpoint('offline-pending');
      // The coordinator normally stops at progress. Require a stop ACK here
      // too, before account credentials are entered, so future capture changes
      // cannot extend a recording across signout. Later captures are study stills.
      await coordinate('stop', 'offline-pending');
      // Account switch resets route stacks and never sends A's queued answer with B's token.
      await c.auth.logout();
      client.offline = false;
      debugPrint("Journey local signout ready");
      await tester.pumpAndSettle(
        const Duration(milliseconds: 100),
        EnginePhase.sendSemanticsUpdate,
        const Duration(seconds: 20),
      );
      await login(
        const String.fromEnvironment('STUDY_TEST_B_EMAIL'),
        const String.fromEnvironment('STUDY_TEST_B_PASSWORD'),
      );
      expect(c.owner, isNot(ownerA));
      expect(await c.store.pending(c.owner!), isEmpty);
      expect(
        (await c.store.pending(
          ownerA,
        )).where((o) => o['kind'] == 'attempt').length,
        1,
      );
      await c.auth.logout();
      debugPrint("Journey local signout ready");
      await tester.pumpAndSettle(
        const Duration(milliseconds: 100),
        EnginePhase.sendSemanticsUpdate,
        const Duration(seconds: 20),
      );
      await login(
        const String.fromEnvironment('STUDY_TEST_A_EMAIL'),
        const String.fromEnvironment('STUDY_TEST_A_PASSWORD'),
      );
      for (var i = 0; i < 200 && c.syncing; i++) {
        await Future<void>.delayed(const Duration(milliseconds: 50));
        await tester.pump();
      }
      await c.sync();
      expect(await c.store.pending(ownerA), isEmpty);
      final history = await c.get('subjects/$subject/history');
      expect((history['items'] as List).length, greaterThanOrEqualTo(11));
      expect(
        (history['items'] as List)
            .where((a) => a['event_id'] == queuedEventId)
            .length,
        1,
      );
      await checkpoint('account-restored');

      Future<void> gradeOne(String mode, String capture) async {
        await waitFor(find.byType(SessionScreen));
        await waitFor(find.byType(AnswerChoice));
        final session = await recordSessionPins();
        expect(session['mode'], mode);
        final slots = session['slots'] as List;
        expect(slots.length, session['question_count']);
        if (mode == 'diagnostic') {
          expect(slots.length, 10);
          expect(slots.map((slot) => slot['item_id']).toSet().length, 10);
        }
        if (mode == 'review') {
          expect(slots.length, inInclusiveRange(1, 10));
          expect(
            slots.map((slot) => slot['item_id']).toSet().length,
            slots.length,
          );
        }
        await tap(
          find.byWidgetPredicate((w) => w is AnswerChoice && w.onTap != null),
        );
        await tap(find.byKey(const Key('confirm-answer')));
        await waitFor(find.byKey(const Key('next-question')));
        if (tester.widget<FeedbackPanel>(find.byType(FeedbackPanel)).kind ==
            FeedbackKind.incorrect) {
          await waitFor(find.byKey(const Key('correct-answer-label')));
        }
        await checkpoint(capture);
        await tap(find.byTooltip('Fechar'));
      }

      await tap(find.byKey(Key('subject-$subject')));
      await tap(find.byKey(const Key('general-practice')));
      await gradeOne('general', 'general');
      for (final node in path) {
        await tap(find.byKey(Key('node-${node['id']}')));
      }
      await tap(find.text('Estudar este conteúdo').last);
      await tap(find.byKey(const Key('start-diagnostic')));
      await gradeOne('diagnostic', 'diagnostic');
      GoRouter.of(tester.element(find.byType(TopicScreen))).go('/reviews');
      await waitFor(find.byType(ReviewsScreen));
      final due = await c.get('subjects/$subject/reviews');
      expect(
        (due['items'] as List),
        isNotEmpty,
        reason: 'Existing attempts must produce naturally due review cards',
      );
      await tap(
        find.byWidgetPredicate(
          (w) =>
              w is StudyTile &&
              w.title == selectedSubject['title'] &&
              w.onTap != null,
        ),
      );
      await gradeOne('review', 'review');
      binding.reportData = {
        'subject_id': subject,
        'release_id': tree['release_id'],
        'expected_release_id': expectedRelease.isEmpty ? null : expectedRelease,
        'acceptance_mode': acceptanceMode,
        'theory_revision_pin': {
          'item_id': theory['item_id'],
          'revision_id': theory['revision_id'],
          'release_id': content['release_id'],
        },
        'session_revision_pins': sessionRevisionPins,
        'synthetic_math_probe_executed': !acceptanceMode,
        'topic_revision_id': topic,
        'practice_completed': true,
        'math_svg_count': rendered,
        'math_option_svg_count': optionSvg,
        'offline_queue_account_isolation': true,
        'offline_event_once': true,
        'diagnostic_general_review_smoke': true,
        'history_attempts': (history['items'] as List).length,
      };
      await tester.pumpWidget(const SizedBox());
      c.dispose();
      await c.store.close();
      c.api.close();
      c.auth.dispose();
    });
  });
}
