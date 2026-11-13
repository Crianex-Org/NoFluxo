import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nofluxo_estudos/ui/reader.dart';

String _page({bool animate = false, bool reveal = false, String? panel}) =>
    readerHtml(
      r'Uma palavra com acentuação e $\frac{1}{2}$. <img src=x onerror=bad()>',
      '// bundled MathJax',
      background: '#ffffff',
      foreground: '#111111',
      textScale: 1,
      generation: 19,
      panelBackground: panel,
      animateWriting: animate,
      revealWritingImmediately: reveal,
    );

void main() {
  test('writing is opt-in and original reader stays immediately visible', () {
    final page = _page();
    expect(page, contains('window.__studyAnimateWriting=false'));
    expect(page, contains('<main id="study-content"><p>'));
    expect(const TheoryReader(source: 'text').animateWriting, isFalse);
    expect(const RichStudyText('text').animateWriting, isFalse);
  });
  test('animated page reserves complete sanitized mathematical layout', () {
    final page = _page(animate: true);
    expect(page, contains('<main id="study-content" data-writing="pending">'));
    expect(page, contains(r'$\frac{1}{2}$'));
    expect(page, isNot(contains('<img')));
    expect(page, isNot(contains('onerror')));
    expect(page, contains("connect-src 'none'"));
    expect(page, contains('window.__studyGeneration=19'));
    expect(
      readerWritingScript,
      contains("node.tagName.toLowerCase() === 'mjx-container'"),
    );
    expect(
      readerWritingScript,
      contains("closest('mjx-container,svg,math,script,style')"),
    );
    expect(readerWritingScript, contains('span.textContent = part'));
    expect(readerWritingScript, isNot(contains('innerHTML')));
    expect(readerWritingScript, isNot(contains('typesetPromise')));
  });
  test('skip survives pending typesetting and long text has bounded work', () {
    expect(
      _page(animate: true, reveal: true),
      contains('window.__studyWritingSkipped=true'),
    );
    expect(readerWritingScript, contains('window.__studyWritingSkipped'));
    expect(readerWritingScript, contains('if (startedWriting) finish()'));
    expect(readerWritingScript, contains('if (startedWriting) return'));
    expect(readerWritingScript, contains('words > 900'));
    expect(readerWritingScript, contains('Math.min(3600'));
    expect(readerWritingScript, contains('cancelAnimationFrame(frame)'));
    expect(
      readerWritingScript,
      contains("window.addEventListener('pagehide', finish"),
    );
    expect(
      readerWritingScript,
      contains('window.__studyGeneration !== generation'),
    );
    expect(readerWritingScript, contains('!main.isConnected'));
  });
  test(
    'concept panel background and padding are rendered in the HTML layer',
    () {
      final panel = _page(panel: '#dce5ff', animate: true);
      expect(panel, contains('body{margin:0;padding:24px;background:#ffffff;'));
      expect(
        panel,
        contains(
          '#study-content{display:flow-root;background:#dce5ff;'
          'border-radius:16px;padding:20px;box-sizing:border-box;}',
        ),
      );
      expect(panel, contains('#study-content>h3:first-child{margin-top:0}'));
      expect(_page(), isNot(contains('border-radius:16px')));
      expect(_page(), isNot(contains('h3:first-child')));
      expect(
        _page(panel: '#ffffff;}body{display:none'),
        isNot(contains('body{display:none')),
      );
      expect(
        _page(panel: 'url(https://example.invalid/x)'),
        isNot(contains('url(https://')),
      );
      const color = Color(0xffdce5ff);
      expect(
        const TheoryReader(
          source: 'text',
          panelBackgroundColor: color,
        ).panelBackgroundColor,
        color,
      );
      expect(
        const RichStudyText(
          'text',
          panelBackgroundColor: color,
        ).panelBackgroundColor,
        color,
      );
    },
  );

  test('reduced motion is honored and readers share a reveal notifier', () {
    final reveal = ValueNotifier<int>(0);
    addTearDown(reveal.dispose);
    final reader = TheoryReader(
      source: 'text',
      animateWriting: true,
      revealSignal: reveal,
    );
    final text = RichStudyText(
      'text',
      animateWriting: true,
      revealSignal: reveal,
    );
    expect(reader.animateWriting, isTrue);
    expect(reader.revealSignal, same(reveal));
    expect(text.animateWriting, isTrue);
    expect(text.revealSignal, same(reveal));
    expect(readerWritingScript, contains('prefers-reduced-motion: reduce'));
  });
}
