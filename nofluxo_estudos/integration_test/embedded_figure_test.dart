import 'dart:io';
import '../test/fixtures/perito_figure_fixture.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:nofluxo_estudos/ui/reader.dart';
import 'package:nofluxo_estudos/ui/theme.dart';
import 'support/native_dom.dart';

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets('original exam diagram renders offline in light and dark', (
    t,
  ) async {
    await t.runAsync(() async {
      var converted = false;
      final source = peritoFigureMarkdown;
      for (final brightness in [Brightness.light, Brightness.dark]) {
        await t.pumpWidget(
          MaterialApp(
            theme: studyTheme(brightness),
            home: Scaffold(
              appBar: AppBar(
                title: const Text('Questão da prova · figura original'),
              ),
              body: SafeArea(
                child: TheoryReader(key: ValueKey(brightness), source: source),
              ),
            ),
          ),
        );
        await t.pump();
        final state = t.state<TheoryReaderState>(find.byType(TheoryReader));
        var loaded = false;
        for (var i = 0; i < 100; i++) {
          await t.pump(const Duration(milliseconds: 100));
          if (state.loading) continue;
          final dom = nativeDomObject(
            await state.controller.runJavaScriptReturningResult(
              'JSON.stringify({images:document.images.length,loaded:Array.from(document.images).every(i=>i.complete&&i.naturalWidth>0),overflow:document.documentElement.scrollWidth>innerWidth,alt:document.images[0]?.alt,external:Array.from(document.images).some(i=>!i.src.startsWith("data:image/png;base64,"))})',
            ),
          );
          if (dom['loaded'] == true && nativeDomCount(dom['images']) > 0) {
            expect(dom['overflow'], isFalse);
            expect(dom['external'], isFalse);
            expect((dom['alt'] as String).isNotEmpty, isTrue);
            loaded = true;
            break;
          }
        }
        expect(loaded, isTrue);
        expect(state.failed, isFalse);
        await t.pump(const Duration(milliseconds: 300));
        if (Platform.isAndroid && !converted) {
          await binding.convertFlutterSurfaceToImage();
          converted = true;
          await t.pump();
        }
        await binding.takeScreenshot('perito-figure-${brightness.name}');
        await t.drag(find.byType(TheoryReader), const Offset(0, -250));
        await t.pump(const Duration(milliseconds: 500));
        expect(t.takeException(), isNull);
      }
    });
  });
}
