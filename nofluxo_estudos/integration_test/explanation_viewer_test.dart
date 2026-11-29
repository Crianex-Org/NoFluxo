import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:http/http.dart' as http;
import 'package:nofluxo_estudos/data/store.dart';
import 'package:nofluxo_estudos/ui/explanation_viewer.dart';
import 'package:nofluxo_estudos/ui/reader.dart';
import 'support/explanation_fixture.dart';
import 'support/native_dom.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets('explanation drawer native reading and quiz continuity', (
    tester,
  ) async {
    await tester.runAsync(() async {
      final fixture = await ExplanationFixture.create(
        await StudyStore.open(path: ':memory:'),
      );
      final platform = Platform.isIOS ? 'ios' : 'android';
      var recording = false;
      Future<void> host(String action, [String name = '']) async {
        if (!const bool.fromEnvironment('EXPLANATION_CAPTURE')) return;
        final response = await http.post(
          Uri.parse(
            'http://${Platform.isAndroid ? '10.0.2.2' : '127.0.0.1'}:58438/$action',
          ),
          headers: {'content-type': 'application/json'},
          body: jsonEncode({'platform': platform, 'name': name}),
        );
        expect(response.statusCode, 200, reason: response.body);
      }

      Future<void> settle([int ms = 650]) async {
        for (var i = 0; i < ms ~/ 100; i++) {
          await tester.pump(const Duration(milliseconds: 100));
        }
        expect(tester.takeException(), isNull);
      }

      Future<void> tap(Finder finder) async {
        for (var i = 0; i < 80 && finder.evaluate().isEmpty; i++) {
          await tester.pump(const Duration(milliseconds: 100));
        }
        expect(finder, findsWidgets);
        await Scrollable.ensureVisible(
          tester.element(finder.first),
          alignment: .4,
        );
        await settle(200);
        await tester.tap(finder.hitTestable().first);
        await settle();
      }

      List<TheoryReaderState> readers() => find
          .descendant(
            of: find.byType(ExplanationDrawer),
            matching: find.byType(TheoryReader),
          )
          .evaluate()
          .map((e) => (e as StatefulElement).state as TheoryReaderState)
          .toList();
      Future<List<Map<String, dynamic>>> ready() async {
        for (var i = 0; i < 160; i++) {
          await tester.pump(const Duration(milliseconds: 200));
          final list = readers();
          expect(list.any((r) => r.failed), false);
          if (list.isNotEmpty && list.every((r) => !r.loading)) {
            final result = <Map<String, dynamic>>[];
            for (final r in list) {
              result.add(
                nativeDomObject(
                  await r.controller.runJavaScriptReturningResult(
                    r'''JSON.stringify({
                math:document.querySelectorAll('mjx-container svg').length,
                errors:document.querySelectorAll('[data-mjx-error],mjx-merror').length,
                hidden:Array.from(document.querySelectorAll('#study-content *')).filter(e=>e.style.opacity==='0').length,
                writing:window.__studyAnimateWriting,
                skipped:window.__studyWritingSkipped,
                text:document.getElementById('study-content').innerText
              })''',
                  ),
                ),
              );
            }
            expect(result.every((r) => nativeDomCount(r['errors']) == 0), true);
            return result;
          }
        }
        fail('Explanation reader did not render in time.');
      }

      final checks = <String, dynamic>{};
      try {
        await tester.pumpWidget(fixture.app());
        await settle();
        await tap(find.byKey(const Key('preview-start')));
        expect(find.byKey(const Key('open-explanation')), findsNothing);
        for (var i = 0; i < 150; i++) {
          await tester.pump(const Duration(milliseconds: 200));
          final rs = find
              .byType(TheoryReader)
              .evaluate()
              .map((e) => (e as StatefulElement).state as TheoryReaderState);
          if (rs.isNotEmpty && rs.every((r) => !r.loading && !r.failed)) break;
        }
        await settle(300);
        await host('record-start');
        recording = true;
        await host('shot', '01-question-before-answer');
        await tap(find.byKey(const Key('answer-C')));
        final gate = Completer<void>();
        fixture.answerGate = gate.future;
        try {
          await tap(find.byKey(const Key('confirm-answer')));
          expect(find.byKey(const Key('open-explanation')), findsNothing);
          final advance = find.byKey(const Key('next-question'));
          expect(advance, findsOneWidget);
          expect(tester.widget<FilledButton>(advance).onPressed, isNotNull);
          expect(
            (await fixture.store.pending(
              fixture.controller.owner!,
            )).single['state'],
            'queued',
          );
          expect(fixture.lastAck, isNull);
        } finally {
          gate.complete();
          fixture.answerGate = null;
        }
        for (
          var i = 0;
          i < 80 &&
              find.byKey(const Key('open-explanation')).evaluate().isEmpty;
          i++
        ) {
          await tester.pump(const Duration(milliseconds: 100));
        }
        expect(fixture.answers, 1);
        expect(find.byType(ExplanationDrawer), findsNothing);
        await host('shot', '02-feedback-compact');
        await tap(find.byKey(const Key('open-explanation')));
        expect(find.text('Passo 1 de 3'), findsOneWidget);
        final first = await ready();
        checks['first_step_math'] = first.fold<int>(
          0,
          (n, r) => n + nativeDomCount(r['math']),
        );
        expect(checks['first_step_math'], greaterThan(0));
        checks['writing_enabled'] = first.every((r) => r['writing'] == true);
        expect(checks['writing_enabled'], true);
        checks['initial_hidden_atoms'] = first.fold<int>(
          0,
          (n, r) => n + nativeDomCount(r['hidden']),
        );
        await host('shot', '03-drawer-writing');
        await tap(find.byKey(const Key('reveal-explanation')));
        expect(
          (await ready()).every((r) => nativeDomCount(r['hidden']) == 0),
          true,
        );
        await settle(400);
        await host('shot', '04-solution-concept');
        await tap(find.byKey(const Key('explanation-next')));
        expect(find.text('Passo 2 de 3'), findsOneWidget);
        await ready();
        await tap(find.byKey(const Key('reveal-explanation')));
        await host('shot', '05-next-step');
        await tap(find.byKey(const Key('explanation-previous')));
        expect(find.text('Passo 1 de 3'), findsOneWidget);
        await tap(find.text('Alternativas'));
        expect(
          find.text('Alternativa C · Incorreta · Sua resposta'),
          findsOneWidget,
        );
        expect(find.text('Passo 1 de 2'), findsOneWidget);
        await ready();
        await tap(find.byKey(const Key('reveal-explanation')));
        await host('shot', '06-wrong-option');
        await tap(find.byKey(const Key('explanation-next')));
        expect(find.text('Passo 2 de 2'), findsOneWidget);
        await ready();
        await tap(find.byKey(const Key('reveal-explanation')));
        await host('shot', '07-option-counterexample');
        await tap(find.byKey(const Key('explain-option-B')));
        expect(find.text('Alternativa B · Correta'), findsOneWidget);
        for (final id in ['A', 'D', 'E']) {
          await tap(find.byKey(Key('explain-option-$id')));
          await ready();
          expect(find.text('Alternativa $id · Incorreta'), findsOneWidget);
        }
        checks['all_five_options'] = true;
        fixture.brightness.value = Brightness.dark;
        fixture.reduceMotion.value = true;
        await settle();
        final dark = await ready();
        expect(
          dark.every(
            (r) => r['writing'] == false && nativeDomCount(r['hidden']) == 0,
          ),
          true,
        );
        await host('shot', '08-dark-reduced-motion');
        fixture.scale.value = 2;
        await settle();
        await ready();
        await host('shot', '09-large-text');
        fixture.scale.value = 1;
        fixture.brightness.value = Brightness.light;
        await settle();
        await tap(find.byKey(const Key('close-explanation')));
        expect(find.byType(ExplanationDrawer), findsNothing);
        expect(find.byKey(const Key('question-0')), findsOneWidget);
        expect(fixture.answers, 1);
        await tap(find.byKey(const Key('open-explanation')));
        await ready();
        await tester.drag(
          find.byKey(const Key('explanation-drawer')),
          const Offset(0, 500),
        );
        await settle();
        if (find.byType(ExplanationDrawer).evaluate().isNotEmpty) {
          await tap(find.byKey(const Key('close-explanation')));
        }
        expect(find.byKey(const Key('question-0')), findsOneWidget);
        fixture.router.push('/history');
        await settle(1200);
        await tap(find.byKey(const Key('history-explanation-preview-slot-1')));
        await ready();
        await host('shot', '10-history-reader');
        await tap(find.byKey(const Key('close-explanation')));
        fixture.router.pop();
        await settle();
        await tap(find.byKey(const Key('next-question')));
        expect(find.byKey(const Key('question-1')), findsOneWidget);
        fixture.offline = true;
        await tap(find.byKey(const Key('answer-C')));
        await tap(find.byKey(const Key('confirm-answer')));
        expect(find.byKey(const Key('open-explanation')), findsNothing);
        expect(fixture.answers, 1);
        checks.addAll({
          'status': 'passed',
          'platform': platform,
          'production': false,
          'answer_submissions': fixture.answers,
          'question_advanced_only_by_continue': true,
          'offline_no_spoilers': true,
          'can_advance_before_ack': true,
          'history_reader': true,
          'native_math_errors': 0,
          'reduced_motion': true,
          'large_text_scale': 2,
          'dismiss_returns_same_question': true,
        });
        if (const bool.fromEnvironment('EXPLANATION_CAPTURE')) {
          final response = await http.post(
            Uri.parse(
              'http://${Platform.isAndroid ? '10.0.2.2' : '127.0.0.1'}:58438/report',
            ),
            headers: {'content-type': 'application/json'},
            body: jsonEncode(checks),
          );
          expect(response.statusCode, 200);
        }
      } finally {
        if (recording) await host('record-stop');
        await tester.pumpWidget(const SizedBox());
        await fixture.dispose();
      }
    });
  });
}
