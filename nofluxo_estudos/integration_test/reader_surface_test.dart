import 'dart:async';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:nofluxo_estudos/data/store.dart';
import 'package:nofluxo_estudos/ui/common.dart';
import 'package:nofluxo_estudos/ui/explanation_viewer.dart';
import 'package:nofluxo_estudos/ui/reader.dart';
import 'support/explanation_fixture.dart';
import 'support/native_dom.dart';

const fractionQuestion = <String, dynamic>{
  'item_id': 'fraction',
  'revision_id': 'fraction-v1',
  'format': 'ABCDE',
  'stem':
      r'Efetue $\frac{1}{x}+\frac{1}{x+2}$, com $x\neq 0$ e $x\neq -2$, e assinale o resultado escrito como uma única fração.',
  'options': [
    {'id': 'A', 'text': r'$\frac{2x+2}{x+2}$'},
    {'id': 'B', 'text': r'$\frac{2}{x(x+2)}$'},
    {'id': 'C', 'text': r'$\frac{2x+2}{x(x+2)}$'},
    {'id': 'D', 'text': r'$\frac{2x+2}{x^2+2}$'},
    {'id': 'E', 'text': r'$\frac{2}{x+2}$'},
  ],
};
const fractionSolution = r'''## Construir denominador comum
As condições dadas são $x\neq 0,-2$. Nesse domínio, podemos escrever $1/x=(x+2)/[x(x+2)]$ e $1/(x+2)=x/[x(x+2)]$.

:::concept Soma de frações
Frações de mesmo denominador não nulo são somadas pelos numeradores. Ao obter denominador comum, multiplica-se numerador e denominador pelo mesmo fator não nulo.

O denominador precisa ser mantido durante a soma. Confira cada fator antes de reunir os numeradores, respeitando as condições do domínio.
:::
---
## Somar e conferir
Assim, $\frac{1}{x}+\frac{1}{x+2}=\frac{2x+2}{x(x+2)}$.

A alternativa correta é **C**.''';

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets('native answer surfaces and complete drawer scrolling', (
    t,
  ) async {
    await t.runAsync(() async {
      if (Platform.isAndroid) {
        // This test measures reader layout, not provider cold startup. Let the
        // emulator initialize Chromium before starting production readers with
        // their unchanged 15 s readiness deadline.
        final started = Completer<void>();
        final warm = WebViewController();
        await warm.setJavaScriptMode(JavaScriptMode.unrestricted);
        await warm.setNavigationDelegate(
          NavigationDelegate(
            onPageFinished: (_) {
              if (!started.isCompleted) started.complete();
            },
          ),
        );
        await t.pumpWidget(
          MaterialApp(
            home: Scaffold(body: WebViewWidget(controller: warm)),
          ),
        );
        await warm.loadHtmlString(
          '<!doctype html><html><body>Local renderer preparation</body></html>',
        );
        await started.future.timeout(const Duration(seconds: 60));
        await t.pumpWidget(const SizedBox.shrink());
      }
      final f = await ExplanationFixture.create(
        await StudyStore.open(path: ':memory:'),
        question: fractionQuestion,
        solution: fractionSolution,
        correctAnswer: 'C',
        distractors: {'A': fractionSolution},
      );
      var converted = false;
      Future<void> settle([int ms = 700]) async {
        for (var i = 0; i < ms ~/ 100; i++) {
          await t.pump(const Duration(milliseconds: 100));
        }
        expect(t.takeException(), isNull);
      }

      List<TheoryReaderState> readers(Finder parent) => find
          .descendant(of: parent, matching: find.byType(TheoryReader))
          .evaluate()
          .map((e) => (e as StatefulElement).state as TheoryReaderState)
          .toList();
      Future<void> ready(Finder parent) async {
        for (var i = 0; i < 100; i++) {
          await t.pump(const Duration(milliseconds: 100));
          final list = readers(parent);
          expect(list.any((r) => r.failed), isFalse);
          if (list.isNotEmpty && list.every((r) => !r.loading)) {
            await settle(200);
            return;
          }
        }
        fail('Native math did not finish rendering');
      }

      Future<Map<String, dynamic>> dom(
        TheoryReaderState r,
        String code,
      ) async => nativeDomObject(
        await r.controller.runJavaScriptReturningResult(
          'JSON.stringify($code)',
        ),
      );
      Future<void> shot(String name) async {
        if (Platform.isAndroid && !converted) {
          await binding.convertFlutterSurfaceToImage();
          converted = true;
          await t.pump();
        }
        await binding.takeScreenshot(name);
      }

      Future<void> tap(Finder finder) async {
        await t.ensureVisible(finder.first);
        await settle(200);
        await t.tap(finder.hitTestable().first);
        await settle();
      }

      try {
        f.brightness.value = Brightness.dark;
        await t.pumpWidget(f.app());
        await settle();
        await tap(find.byKey(const Key('preview-start')));
        await ready(find.byType(AnswerChoice));
        await tap(find.byKey(const Key('answer-A')));
        await tap(find.byKey(const Key('confirm-answer')));
        await ready(find.byType(AnswerChoice));
        for (final r in readers(find.byType(AnswerChoice))) {
          final result = await dom(
            r,
            "{background:getComputedStyle(document.body).backgroundColor, errors:document.querySelectorAll('[data-mjx-error],mjx-merror').length}",
          );
          expect(result['background'], 'rgba(0, 0, 0, 0)');
          expect(nativeDomCount(result['errors']), 0);
        }
        await shot('reader-01-dark-answers');
        await tap(find.byKey(const Key('open-explanation')));
        for (final mode in [
          (Brightness.dark, 1.0),
          (Brightness.light, 1.0),
          (Brightness.dark, 2.0),
        ]) {
          f.brightness.value = mode.$1;
          f.scale.value = mode.$2;
          await settle();
          await ready(find.byType(ExplanationDrawer));
          final pane = find.byKey(const Key('explanation-scroll'));
          final scroller = t.widget<SingleChildScrollView>(pane).controller!;
          if (mode.$1 == Brightness.dark && mode.$2 == 1) {
            final first = readers(find.byType(ExplanationDrawer)).first;
            final oldHeight = t.getSize(find.byWidget(first.widget)).height;
            await first.controller.runJavaScript(
              "var probe=document.createElement('p');probe.id='resize-probe';probe.textContent='Última linha adicional de verificação. '.repeat(12);document.getElementById('study-content').appendChild(probe);",
            );
            await settle(800);
            expect(
              t.getSize(find.byWidget(first.widget)).height,
              greaterThan(oldHeight + 20),
            );
            await first.controller.runJavaScript(
              "document.getElementById('resize-probe').remove();",
            );
            await settle(400);
            expect(
              t.getSize(find.byWidget(first.widget)).height,
              closeTo(oldHeight, 1),
            );
          }
          await tap(find.byKey(const Key('reveal-explanation')));
          await t.dragFrom(t.getRect(pane).center, const Offset(0, -320));
          await settle();
          expect(scroller.offset, greaterThan(0));
          scroller.jumpTo(scroller.position.maxScrollExtent);
          await settle();
          await tap(find.text('Rever enunciado'));
          await ready(find.byType(ExplanationDrawer));
          scroller.jumpTo(scroller.position.maxScrollExtent);
          await settle();
          final last = readers(find.byType(ExplanationDrawer)).last;
          final bounds = t.getRect(find.byWidget(last.widget));
          final footer = t.getRect(find.byKey(const Key('explanation-footer')));
          expect(bounds.bottom, lessThanOrEqualTo(footer.top + 1));
          for (final r in readers(find.byType(ExplanationDrawer))) {
            final result = await dom(
              r,
              "{scroll:window.scrollY,height:window.innerHeight,bottom:document.getElementById('study-content').getBoundingClientRect().bottom}",
            );
            expect(nativeDomCount(result['scroll']), 0);
            expect(
              (result['bottom'] as num).toDouble(),
              lessThanOrEqualTo((result['height'] as num).toDouble() + 1),
            );
          }
          await shot(
            'reader-${mode.$1 == Brightness.light
                ? '03-light'
                : mode.$2 == 2
                ? '04-large'
                : '02-dark'}-drawer-bottom',
          );
          // Collapse context and return to the top before the next appearance.
          await tap(find.text('Rever enunciado'));
          scroller.jumpTo(0);
          await settle();
        }
        await tap(find.byKey(const Key('explanation-next')));
        expect(find.text('Passo 2 de 2'), findsOneWidget);
        await ready(find.byType(ExplanationDrawer));
        await tap(find.byKey(const Key('close-explanation')));
        expect(f.answers, 1);
        expect(find.byKey(const Key('question-0')), findsOneWidget);
        expect(find.byType(ExplanationDrawer), findsNothing);
      } finally {
        await t.pumpWidget(const SizedBox.shrink());
        await f.dispose();
      }
    });
  });
}
