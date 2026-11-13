import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:http/http.dart' as http;
import 'package:nofluxo_estudos/ui/reader.dart';
import 'package:nofluxo_estudos/ui/theme.dart';
import 'package:nofluxo_estudos/ui/common.dart';
import 'support/native_dom.dart';

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets('bundled MathJax and mhchem native offline rendering', (
    tester,
  ) async {
    await tester.runAsync(() async {
      await tester.pumpWidget(
        MaterialApp(
          theme: studyTheme(Brightness.light),
          home: const Scaffold(
            body: SafeArea(
              child: TheoryReader(
                key: Key('probe'),
                source: r'''## Equações offline
\(x^2 + 2x = 0\)
\[\ce{2H2 + O2 -> 2H2O}\]
Custos: R$ 30 mil e R$ 2 mil/mês. Fórmula: \(c=30+2m\).''',
              ),
            ),
          ),
        ),
      );
      final state = tester.state<TheoryReaderState>(
        find.byKey(const Key('probe')),
      );
      var count = 0;
      for (var i = 0; i < 80; i++) {
        await tester.pump(const Duration(milliseconds: 250));
        final result = await state.controller
            .runJavaScriptReturningResult(
              'JSON.stringify({ready:document.readyState,mathjax:typeof MathJax,svg:document.querySelectorAll("mjx-container svg").length,text:document.body.innerText,html:document.body.innerHTML.slice(0,1000),startup:!!(window.MathJax&&MathJax.startup),document:!!(window.MathJax&&MathJax.startup&&MathJax.startup.document),math:window.MathJax&&MathJax.startup&&MathJax.startup.document?Array.from(MathJax.startup.document.math).length:null})',
            )
            .timeout(const Duration(seconds: 5));
        if (i % 10 == 0) debugPrint('MATH_PROBE $result');
        final decoded = nativeDomObject(result);
        count = nativeDomCount(decoded['svg']);
        if (count == 3) {
          expect(decoded['text'], contains(r'R$ 30 mil e R$ 2 mil'));
          break;
        }
      }
      final response = await http
          .post(
            Uri.parse('http://127.0.0.1:58431/capture'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'platform': Platform.isIOS ? 'ios' : 'android',
              'name': 'math-offline',
            }),
          )
          .timeout(const Duration(seconds: 40));
      expect(response.statusCode, 200);
      expect(count, 3);
      var selected = false;
      await tester.pumpWidget(
        MaterialApp(
          theme: studyTheme(Brightness.light),
          home: Scaffold(
            body: SafeArea(
              child: Center(
                child: SizedBox(
                  width: 320,
                  child: AnswerChoice(
                    text: r'\(\ce{H2O}\)',
                    selected: false,
                    onTap: () => selected = true,
                  ),
                ),
              ),
            ),
          ),
        ),
      );
      final compact = tester.state<TheoryReaderState>(
        find.byType(TheoryReader),
      );
      for (var i = 0; i < 80 && compact.loading; i++) {
        await tester.pump(const Duration(milliseconds: 250));
      }
      expect(compact.loading, false);
      expect(compact.failed, false);
      await tester.pump();
      final actualHeight = tester.getSize(find.byType(TheoryReader)).height;
      expect(
        actualHeight,
        inInclusiveRange(32, 100),
        reason:
            'A short inline formula must not inherit the WebView viewport minimum',
      );
      await tester.tap(find.byType(AnswerChoice));
      await tester.pump();
      expect(selected, true);
      final compactCapture = await http
          .post(
            Uri.parse('http://127.0.0.1:58431/capture'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'platform': Platform.isIOS ? 'ios' : 'android',
              'name': 'question',
            }),
          )
          .timeout(const Duration(seconds: 40));
      expect(compactCapture.statusCode, 200);
      binding.reportData = {
        'math_svg_count': count,
        'compact_option_height': actualHeight,
        'option_tap_passed': selected,
      };
    });
  });
}
