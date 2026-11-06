import 'dart:async';
import 'dart:convert';
import '../data/controller.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:html/dom.dart' as dom;
import 'package:html/parser.dart' as html;
import 'package:markdown/markdown.dart' as markdown;
import 'package:uuid/uuid.dart';
import 'package:webview_flutter/webview_flutter.dart';

final _texDelimiters = RegExp(
  r'\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|(?<!\\)\$[^\n$]+\$',
);
final _currency = RegExp(r'R\$(?=\s*[-+]?\d)');

bool needsStudyMath(String source) =>
    _texDelimiters.hasMatch(source.replaceAll(_currency, 'NFBRLCURRENCYEND'));

String safeMarkdown(String source) {
  final math = <String>[];
  // Currency markers are literal text; keep them outside the TeX delimiter scan.
  final protected = source
      .replaceAll(_currency, 'NFBRLCURRENCYEND')
      .replaceAllMapped(_texDelimiters, (m) {
        math.add(m.group(0)!);
        return 'NFMATHPLACEHOLDER${math.length - 1}END';
      });
  final doc = html.parseFragment(
    markdown.markdownToHtml(
      protected,
      extensionSet: markdown.ExtensionSet.gitHubFlavored,
    ),
  );
  const allowed = {
    'p',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'ul',
    'ol',
    'li',
    'strong',
    'em',
    'code',
    'pre',
    'blockquote',
    'table',
    'thead',
    'tbody',
    'tr',
    'td',
    'th',
    'hr',
    'br',
    'del',
  };
  String clean(dom.Node node) {
    if (node is dom.Text) return const HtmlEscape().convert(node.text);
    if (node is! dom.Element) return '';
    // Only bounded PNG data bundled with a reviewed question can load. Remote
    // requests, SVG, event handlers and arbitrary HTML attributes stay blocked.
    if (node.localName == 'img') {
      final src = node.attributes['src'] ?? '';
      final match = RegExp(
        r'^data:image/png;base64,([A-Za-z0-9+/]+={0,2})$',
      ).firstMatch(src);
      if (match == null || src.length > 1400000) return '';
      try {
        final bytes = base64Decode(match.group(1)!);
        const signature = [137, 80, 78, 71, 13, 10, 26, 10];
        if (bytes.length < 24 || !listEquals(bytes.sublist(0, 8), signature)) {
          return '';
        }
        final data = ByteData.sublistView(bytes);
        final width = data.getUint32(16), height = data.getUint32(20);
        if (width == 0 ||
            height == 0 ||
            width > 4096 ||
            height > 4096 ||
            width * height > 8000000) {
          return '';
        }
        final alt = const HtmlEscape().convert(
          node.attributes['alt'] ?? 'Figura original da prova',
        );
        return '<img src="$src" alt="$alt" width="$width" height="$height">';
      } on FormatException {
        return '';
      }
    }
    if ({
      'script',
      'style',
      'iframe',
      'object',
      'embed',
      'svg',
      'math',
      'img',
      'form',
      'input',
      'button',
    }.contains(node.localName)) {
      return '';
    }
    final inner = node.nodes.map(clean).join();
    return allowed.contains(node.localName)
        ? '<${node.localName}>$inner</${node.localName}>'
        : inner;
  }

  var result = doc.nodes.map(clean).join();
  for (var i = 0; i < math.length; i++) {
    result = result.replaceAll(
      'NFMATHPLACEHOLDER${i}END',
      const HtmlEscape().convert(math[i]),
    );
  }
  return result.replaceAll(
    'NFBRLCURRENCYEND',
    r'R<span class="tex2jax_ignore">$</span>',
  );
}

// Reveal already sanitized, fully typeset DOM without changing its layout or TeX.
// Keeping the original text nodes also preserves selection and accessibility text.
const readerWritingScript = r"""
(function(){
  var generation = window.__studyGeneration;
  var frame = null;
  var atoms = [];
  var stopped = false;
  var startedWriting = false;
  function finish(){
    stopped = true;
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    atoms.forEach(function(atom){ atom.style.opacity = ''; });
    var main = document.getElementById('study-content');
    if (main) main.removeAttribute('data-writing');
  }
  window.__studyRevealWriting = function(){
    window.__studyWritingSkipped = true;
    if (startedWriting) finish();
  };
  window.addEventListener('pagehide', finish, {once:true});
  window.__studyStartWriting = function(){
    if (startedWriting) return;
    startedWriting = true;
    var main = document.getElementById('study-content');
    if (!main || !window.__studyAnimateWriting || window.__studyWritingSkipped ||
        (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
      finish(); return;
    }
    // Gather first: never descend into SVG glyphs, assistive MathML or MathJax internals.
    var walker = document.createTreeWalker(main, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode:function(node){
        if (node.nodeType === Node.ELEMENT_NODE) {
          if (node.tagName.toLowerCase() === 'mjx-container') return NodeFilter.FILTER_ACCEPT;
          if (/^(svg|math|script|style)$/i.test(node.tagName)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_SKIP;
        }
        if (node.parentElement.closest('mjx-container,svg,math,script,style')) return NodeFilter.FILTER_REJECT;
        return node.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });
    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    // Bounded DOM work: large explanations reveal whole text nodes instead of thousands of spans.
    var words = nodes.reduce(function(n,node){return n + (node.nodeType === Node.TEXT_NODE ? node.textContent.split(/\s+/).length : 1);},0);
    nodes.forEach(function(node){
      if (node.nodeType === Node.ELEMENT_NODE) { atoms.push(node); return; }
      if (words > 900) {
        var whole = document.createElement('span');
        node.parentNode.insertBefore(whole,node);
        whole.appendChild(node);
        atoms.push(whole);
        return;
      }
      var fragment = document.createDocumentFragment();
      node.textContent.split(/(\s+)/).forEach(function(part){
        if (!part) return;
        if (/^\s+$/.test(part)) { fragment.appendChild(document.createTextNode(part)); return; }
        var span = document.createElement('span');
        span.textContent = part;
        fragment.appendChild(span);
        atoms.push(span);
      });
      node.parentNode.replaceChild(fragment,node);
    });
    atoms.forEach(function(atom){ atom.style.opacity = '0'; });
    main.removeAttribute('data-writing');
    if (!atoms.length) { finish(); return; }
    var duration = Math.min(3600, Math.max(350, atoms.length * 34));
    var started = performance.now();
    var shown = 0;
    function tick(now){
      if (stopped || window.__studyGeneration !== generation || !main.isConnected) { finish(); return; }
      var count = Math.min(atoms.length, Math.ceil((now-started)/duration*atoms.length));
      while (shown < count) atoms[shown++].style.opacity = '';
      if (shown === atoms.length) { finish(); return; }
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  };
})();
""";

// Embedded readers belong to the Flutter scroll view. Re-measure after native
// viewport/width changes as well as MathJax startup, without re-typesetting.
const readerLayoutScript = r"""
window.__studyObserveLayout = function(){
  var main = document.getElementById('study-content');
  var generation = window.__studyGeneration;
  if (!main || !window.__studyEmbedded || window.__studyLayoutObserver) return;
  var scheduled = false;
  var lastHeight = -1;
  function measure(){
    scheduled = false;
    if (!main.isConnected || generation !== window.__studyGeneration) return;
    var height = Math.ceil(main.getBoundingClientRect().height) + 2;
    if (height === lastHeight) return;
    lastHeight = height;
    StudyRender.postMessage(JSON.stringify({generation:generation,state:'resize',height:height}));
  }
  window.__studyLayoutObserver = new ResizeObserver(function(){
    if (!scheduled) { scheduled = true; requestAnimationFrame(measure); }
  });
  window.__studyLayoutObserver.observe(main);
  window.addEventListener('pagehide',function(){window.__studyLayoutObserver.disconnect();},{once:true});
};
""";

String readerHtml(
  String source,
  String script, {
  required String background,
  required String foreground,
  required double textScale,
  int generation = 0,
  bool embedded = false,
  String? panelBackground,
  bool animateWriting = false,
  bool revealWritingImmediately = false,
}) {
  final nonce = const Uuid().v4();
  final body = safeMarkdown(source);
  // Widget callers derive this from a Color. Reject arbitrary CSS at this public
  // HTML boundary as well; authored Markdown never controls panel styling.
  final panel =
      panelBackground != null &&
          RegExp(r'^#[0-9a-fA-F]{6}$').hasMatch(panelBackground)
      ? panelBackground
      : null;
  final panelStyle = panel == null
      ? ''
      : 'background:$panel;border-radius:16px;padding:20px;box-sizing:border-box;';
  final panelHeadingStyle = panel == null
      ? ''
      : '#study-content>h3:first-child{margin-top:0}';
  final embeddedStyle = embedded
      ? 'html,body{overflow-y:hidden;overscroll-behavior-y:none}'
      : '';
  final js = script.replaceAll('</script', '<\\/script');
  final config = jsonEncode({
    'tex': {
      'packages': ['base', 'ams', 'newcommand', 'mhchem', 'noundefined'],
      'inlineMath': [
        [r'$ ', r'$ '],
        [r'\(', r'\)'],
        [r'$', r'$'],
      ],
      'displayMath': [
        [r'$$', r'$$'],
        [r'\[', r'\]'],
      ],
      'maxMacros': 1000,
      'maxBuffer': 50000,
    },
    'options': {'enableMenu': false},
    'svg': {'fontCache': 'none'},
  });
  return '<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'nonce-$nonce\'; style-src \'unsafe-inline\'; connect-src \'none\'; img-src data:; frame-src \'none\'; object-src \'none\'; base-uri \'none\'; form-action \'none\'"><style>body{margin:0;padding:${embedded ? 0 : 24}px;background:$background;color:$foreground;font-family:-apple-system,Roboto,sans-serif;font-size:${16 * textScale}px;line-height:1.65;overflow-wrap:anywhere}${embedded ? "p{margin:0 0 12px}p:last-child{margin-bottom:0}" : ""}#study-content{display:flow-root;$panelStyle}$panelHeadingStyle#study-content[data-writing="pending"]{visibility:hidden}h1{font-size:1.6em}h2{font-size:1.25em}h3{font-size:1.1em}pre,table{overflow-x:auto;display:block}code{font-size:.9em}mjx-container{display:inline-block;vertical-align:middle;max-width:100%;overflow-x:auto}${embeddedStyle}img{display:block;max-width:100%;height:auto;object-fit:contain;background:white;margin:12px 0}blockquote{margin-left:0;padding-left:16px;border-left:2px solid currentColor}</style><script nonce="$nonce">window.__studyEmbedded=$embedded;window.__studyGeneration=$generation;window.__studyAnimateWriting=$animateWriting;window.__studyWritingSkipped=$revealWritingImmediately;window.__studyNeedsMath=${script.isNotEmpty};window.MathJax=$config;</script><script nonce="$nonce">$js</script><script nonce="$nonce">$readerWritingScript</script><script nonce="$nonce">$readerLayoutScript</script></head><body><main id="study-content"${animateWriting ? ' data-writing="pending"' : ''}>$body</main></body></html>';
}

class TheoryReader extends StatefulWidget {
  const TheoryReader({
    super.key,
    required this.source,
    this.onHeight,
    this.onReadinessChanged,
    this.backgroundColor,
    this.panelBackgroundColor,
    this.animateWriting = false,
    this.revealSignal,
    this.section = 'theory',
  });
  final String source;
  final String section;
  final ValueChanged<double>? onHeight;
  final ValueChanged<bool>? onReadinessChanged;
  final Color? backgroundColor;
  final Color? panelBackgroundColor;
  final bool animateWriting;
  final ValueListenable<int>? revealSignal;
  @override
  State<TheoryReader> createState() => TheoryReaderState();
}

class TheoryReaderState extends State<TheoryReader> {
  late final WebViewController controller;
  bool loading = true;
  bool failed = false;
  bool _allowInitialNavigation = false;
  String? _appearance;
  final _watch = Stopwatch();
  int _generation = 0;
  Timer? _readinessDeadline;
  int? _reportedGeneration;
  bool _revealRequested = false;
  bool _animateWriting = false;
  @override
  void initState() {
    super.initState();
    widget.revealSignal?.addListener(_revealAll);
    controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..addJavaScriptChannel(
        'StudyRender',
        onMessageReceived: (message) {
          try {
            final signal = jsonDecode(message.message);
            if (signal is! Map ||
                signal['generation'] != _generation ||
                !mounted) {
              return;
            }
            if (signal['state'] == 'error') {
              _fail(_generation);
            } else if (signal['state'] == 'ready' ||
                signal['state'] == 'resize') {
              final height = signal['height'];
              if (height is! num || !height.isFinite) return;
              if (signal['state'] == 'ready') {
                _readinessDeadline?.cancel();
                _allowInitialNavigation = false;
                setState(() {
                  loading = false;
                  failed = false;
                });
                widget.onReadinessChanged?.call(true);
                _report(_generation, 'render');
              } else if (loading || failed) {
                return;
              }
              widget.onHeight?.call(height.toDouble().clamp(32, 20000));
            }
          } on FormatException {
            // Unrecognized page signals cannot acknowledge readiness.
          }
        },
      )
      ..setNavigationDelegate(
        NavigationDelegate(
          onNavigationRequest: (request) {
            if (request.isMainFrame &&
                request.url == 'about:blank' &&
                _allowInitialNavigation) {
              return NavigationDecision.navigate;
            }
            return NavigationDecision.prevent;
          },
          onPageFinished: (_) {
            final generation = _generation;
            unawaited(
              controller
                  .runJavaScript("""
              (function(){
                var generation = $generation;
                if (window.__studyGeneration !== generation) return;
                if ($_revealRequested) window.__studyWritingSkipped = true;
                Promise.resolve().then(function(){
                  if (!window.__studyNeedsMath) return;
                  if (!window.MathJax || !MathJax.startup || !MathJax.startup.promise) throw new Error('startup');
                  return MathJax.startup.promise;
                }).then(function(){
                  if (window.__studyGeneration !== generation) return;
                  if (window.__studyStartWriting) window.__studyStartWriting();
                  if (window.__studyObserveLayout) window.__studyObserveLayout();
                  StudyRender.postMessage(JSON.stringify({generation:generation,state:'ready',height:Math.ceil(document.getElementById('study-content').getBoundingClientRect().height + 2 * parseFloat(getComputedStyle(document.body).paddingTop || '0')) + 2}));
                }).catch(function(){
                  StudyRender.postMessage(JSON.stringify({generation:generation,state:'error'}));
                });
              })();
            """)
                  .catchError((Object _) {
                    _fail(generation);
                  }),
            );
          },
          onWebResourceError: (error) {
            if (error.isForMainFrame == true && mounted) {
              _fail(_generation);
            }
          },
        ),
      );
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final theme = Theme.of(context);
    final scale = MediaQuery.textScalerOf(context).scale(1);
    final media = MediaQuery.of(context);
    _animateWriting =
        widget.animateWriting &&
        !media.disableAnimations &&
        !media.accessibleNavigation;
    final appearance =
        '${theme.brightness}/$scale/${theme.scaffoldBackgroundColor}/${theme.colorScheme.onSurface}/${widget.backgroundColor}/${widget.panelBackgroundColor}/$_animateWriting';
    if (appearance != _appearance) {
      _appearance = appearance;
      _load(theme, scale);
    }
  }

  @override
  void didUpdateWidget(TheoryReader oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.revealSignal != widget.revealSignal) {
      oldWidget.revealSignal?.removeListener(_revealAll);
      widget.revealSignal?.addListener(_revealAll);
    }
    final media = MediaQuery.of(context);
    _animateWriting =
        widget.animateWriting &&
        !media.disableAnimations &&
        !media.accessibleNavigation;
    if (oldWidget.source != widget.source ||
        oldWidget.section != widget.section ||
        oldWidget.backgroundColor != widget.backgroundColor ||
        oldWidget.panelBackgroundColor != widget.panelBackgroundColor ||
        oldWidget.animateWriting != widget.animateWriting) {
      _load(Theme.of(context), MediaQuery.textScalerOf(context).scale(1));
    }
  }

  void _revealAll() {
    _revealRequested = true;
    final generation = _generation;
    unawaited(
      controller
          .runJavaScript('''
      if (window.__studyGeneration === $generation) {
        window.__studyWritingSkipped = true;
        if (window.__studyRevealWriting) window.__studyRevealWriting();
      }
    ''')
          .catchError((Object _) {
            // A new page may still be loading; onPageFinished reapplies the request.
          }),
    );
  }

  void _report(int generation, String code) {
    if (!mounted ||
        generation != _generation ||
        _reportedGeneration == generation) {
      return;
    }
    _reportedGeneration = generation;
    unawaited(
      StudyTelemetry.maybeOf(
        context,
      )?.report(widget.section, code, durationMs: _watch.elapsedMilliseconds),
    );
  }

  void _fail(int generation) {
    if (!mounted || generation != _generation) return;
    _readinessDeadline?.cancel();
    _allowInitialNavigation = false;
    setState(() {
      loading = false;
      failed = true;
    });
    widget.onReadinessChanged?.call(false);
    _report(generation, 'unexpected');
  }

  String _hex(Color c) => '#${c.toARGB32().toRadixString(16).substring(2)}';
  Future<void> _load(ThemeData theme, double scale) async {
    _watch.reset();
    _watch.start();
    final generation = ++_generation;
    _revealRequested = false;
    loading = true;
    failed = false;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && generation == _generation && loading) {
        widget.onReadinessChanged?.call(false);
      }
    });
    _readinessDeadline?.cancel();
    _readinessDeadline = Timer(
      const Duration(seconds: 15),
      () => _fail(generation),
    );
    final source = widget.source;
    try {
      final script = needsStudyMath(source)
          ? await rootBundle.loadString('assets/mathjax/tex-svg-full.js')
          : '';
      if (!mounted || generation != _generation) return;
      final background =
          widget.backgroundColor ??
          (widget.onHeight != null
              ? Colors.transparent
              : theme.scaffoldBackgroundColor);
      await controller.setBackgroundColor(background);
      if (widget.onHeight != null) {
        await controller.setOverScrollMode(WebViewOverScrollMode.never);
      }
      if (!mounted || generation != _generation) return;
      _allowInitialNavigation = true;
      await controller.loadHtmlString(
        readerHtml(
          source,
          script,
          background: background.a == 0 ? 'transparent' : _hex(background),
          foreground: _hex(theme.colorScheme.onSurface),
          textScale: scale,
          generation: generation,
          embedded: widget.onHeight != null,
          panelBackground: widget.panelBackgroundColor == null
              ? null
              : _hex(widget.panelBackgroundColor!),
          animateWriting: _animateWriting,
          revealWritingImmediately: _revealRequested,
        ),
      );
    } catch (_) {
      _fail(generation);
    }
  }

  @override
  void dispose() {
    _readinessDeadline?.cancel();
    widget.revealSignal?.removeListener(_revealAll);
    if (_animateWriting) {
      unawaited(
        Future<void>.sync(
          () => controller.runJavaScript(
            'if (window.__studyRevealWriting) window.__studyRevealWriting();',
          ),
        ).catchError((Object _) {}),
      );
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Stack(
    children: [
      WebViewWidget(controller: controller),
      if (loading) const LinearProgressIndicator(),
      if (failed)
        Center(
          child: Text(
            'Não foi possível abrir o conteúdo.',
            style: TextStyle(color: Theme.of(context).colorScheme.error),
          ),
        ),
    ],
  );
}

class RichStudyText extends StatefulWidget {
  const RichStudyText(
    this.source, {
    super.key,
    this.style,
    this.section = 'theory',
    this.renderMarkdown = false,
    this.backgroundColor,
    this.panelBackgroundColor,
    this.animateWriting = false,
    this.revealSignal,
  });
  final String source;
  final String section;
  final TextStyle? style;
  final bool renderMarkdown;
  final Color? backgroundColor;
  final Color? panelBackgroundColor;
  final bool animateWriting;
  final ValueListenable<int>? revealSignal;
  @override
  State<RichStudyText> createState() => _RichStudyTextState();
}

class _RichStudyTextState extends State<RichStudyText> {
  double height = 64;
  @override
  Widget build(BuildContext context) {
    if (!widget.renderMarkdown &&
        widget.panelBackgroundColor == null &&
        !widget.animateWriting &&
        !RegExp(r'\\[([]|\$').hasMatch(widget.source)) {
      return SelectableText(widget.source, style: widget.style);
    }
    return SizedBox(
      height: height,
      child: TheoryReader(
        source: widget.source,
        section: widget.section,
        backgroundColor: widget.backgroundColor,
        panelBackgroundColor: widget.panelBackgroundColor,
        animateWriting: widget.animateWriting,
        revealSignal: widget.revealSignal,
        onHeight: (value) {
          if (mounted && value != height) setState(() => height = value);
        },
      ),
    );
  }
}

class StudyTelemetry extends InheritedWidget {
  const StudyTelemetry({
    super.key,
    required this.controller,
    required super.child,
  });
  final StudyController controller;
  static StudyController? maybeOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<StudyTelemetry>()?.controller;
  @override
  bool updateShouldNotify(StudyTelemetry oldWidget) =>
      oldWidget.controller != controller;
}
