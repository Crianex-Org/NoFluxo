import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:nofluxo_estudos/ui/reader.dart';
import 'package:nofluxo_estudos/ui/theme.dart';
import 'support/native_dom.dart';

/// Content fixture only: no credentials, auth or production writes. Large banks
/// are read from an explicitly loopback-only test server, avoiding OS argv caps.
void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets('reviewed perito lessons render and scroll to their sources', (
    tester,
  ) async {
    await tester.runAsync(() async {
      const inline = String.fromEnvironment('PERITO_THEORY_FIXTURE');
      var raw = inline;
      if (raw.isEmpty) {
        final uri = Uri.parse(
          const String.fromEnvironment('PERITO_THEORY_FIXTURE_URL'),
        );
        expect(uri.scheme, 'http');
        expect(uri.host, '127.0.0.1');
        expect(uri.port, 58443);
        final client = HttpClient();
        try {
          final response = await (await client.getUrl(uri)).close();
          expect(response.statusCode, 200);
          raw = await utf8.decoder.bind(response).join();
        } finally {
          client.close(force: true);
        }
      }
      final fixture = jsonDecode(raw) as List;
      expect(fixture, isNotEmpty);
      const expected = int.fromEnvironment('PERITO_EXPECTED_LESSONS');
      if (expected > 0) expect(fixture.length, expected);
      debugPrint('PERITO_READER_FIXTURE_LESSONS=${fixture.length}');
      var converted = false;
      final receipts = <Map<String, dynamic>>[];
      final formulaErrors = <Map<String, dynamic>>[];
      for (var index = 0; index < fixture.length; index++) {
        final lesson = (fixture[index] as Map).cast<String, dynamic>();
        for (final brightness in [
          Brightness.dark,
          if (index == 0) Brightness.light,
        ]) {
          await tester.pumpWidget(
            MaterialApp(
              theme: studyTheme(brightness),
              home: Scaffold(
                appBar: AppBar(title: const Text('Perito · Teoria')),
                body: SafeArea(
                  child: TheoryReader(
                    key: ValueKey('$index-${brightness.name}'),
                    source: lesson['body_markdown'] as String,
                  ),
                ),
              ),
            ),
          );
          await tester.pump();
          final state = tester.state<TheoryReaderState>(
            find.byType(TheoryReader),
          );
          for (var i = 0; i < 200 && state.loading; i++) {
            await tester.pump(const Duration(milliseconds: 100));
          }
          expect(state.failed, isFalse, reason: lesson['title'] as String);
          expect(state.loading, isFalse, reason: lesson['title'] as String);
          final dom = nativeDomObject(
            await state.controller.runJavaScriptReturningResult(
              'JSON.stringify({errors:document.querySelectorAll("mjx-merror,merror,[data-mjx-error]").length,errorMessages:Array.from(document.querySelectorAll("mjx-merror,merror,[data-mjx-error]")).map(e=>e.textContent).slice(0,8),math:document.querySelectorAll("mjx-container").length,overflow:document.documentElement.scrollWidth>innerWidth+1,hasSources:document.body.innerText.includes("Fontes e leitura complementar"),hasFooter:document.body.innerText.includes("Material didático original em português"),height:document.documentElement.scrollHeight})',
            ),
          );
          if (nativeDomCount(dom['errors']) > 0) {
            debugPrint(
              'PERITO_MATH_ERROR ${lesson['title']}: ${dom['errorMessages']}',
            );
            final badMath = await state.controller.runJavaScriptReturningResult(
              'JSON.stringify(Array.from(MathJax.startup.document.math).filter(m=>m.typesetRoot&&m.typesetRoot.querySelector("mjx-merror,merror,[data-mjx-error]")).map(m=>m.math))',
            );
            debugPrint('PERITO_BAD_TEX $badMath');
            formulaErrors.add({'title': lesson['title'], 'badTex': badMath});
          }
          expect(dom['overflow'], isFalse, reason: lesson['title'] as String);
          expect(dom['hasSources'], isTrue);
          expect(dom['hasFooter'], isTrue);
          if ((lesson['body_markdown'] as String).contains(r'\(')) {
            expect(nativeDomCount(dom['math']), greaterThan(0));
          }
          if (index == 0) {
            await state.controller.runJavaScript('window.scrollTo(0,1)');
            await Future<void>.delayed(const Duration(milliseconds: 150));
            await state.controller.runJavaScript('window.scrollTo(0,0)');
            await tester.pump(const Duration(milliseconds: 1500));
            await Future<void>.delayed(const Duration(milliseconds: 500));
            if (Platform.isAndroid && !converted) {
              await binding.convertFlutterSurfaceToImage();
              converted = true;
              await tester.pump();
            }
            await binding.takeScreenshot(
              'perito-theory-${brightness.name}-top',
            );
          }
          await state.controller.runJavaScript(
            'window.scrollTo(0,document.documentElement.scrollHeight)',
          );
          await tester.pump(const Duration(milliseconds: 350));
          final bottom = nativeDomObject(
            await state.controller.runJavaScriptReturningResult(
              'JSON.stringify({bottom:scrollY+innerHeight>=document.documentElement.scrollHeight-4,footerVisible:Array.from(document.querySelectorAll("p")).some(p=>p.innerText.includes("Material didático original em português")&&p.getBoundingClientRect().bottom<=innerHeight+2&&p.getBoundingClientRect().top>=0)})',
            ),
          );
          expect(bottom['bottom'], isTrue, reason: lesson['title'] as String);
          expect(bottom['footerVisible'], isTrue);
          if (index == 0) {
            await binding.takeScreenshot(
              'perito-theory-${brightness.name}-bottom',
            );
          }
          receipts.add({
            'title': lesson['title'],
            'brightness': brightness.name,
            ...dom,
            ...bottom,
          });
          expect(tester.takeException(), isNull);
        }
      }
      binding.reportData = {
        ...?binding.reportData,
        'passed': formulaErrors.isEmpty,
        'lessons': receipts,
        'formulaErrors': formulaErrors,
      };
      expect(formulaErrors, isEmpty);
    });
  });
}
