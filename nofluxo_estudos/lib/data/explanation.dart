/// The small, backwards-compatible authoring format for answer explanations.
/// Bodies remain Markdown/TeX; this parser never interprets HTML or mathematics.
final class ExplanationDocument {
  ExplanationDocument._(Iterable<ExplanationStep> steps)
    : steps = List.unmodifiable(steps);

  factory ExplanationDocument.parse(String source) {
    final lines = source
        .replaceAll('\r\n', '\n')
        .replaceAll('\r', '\n')
        .split('\n');
    final steps = <ExplanationStep>[];
    var blocks = <ExplanationBlock>[];
    var prose = <String>[];
    final context = _ProtectedContext();
    List<String>? concept;
    String? title;
    var malformedConcept = false;

    void flushProse() {
      final body = _body(prose);
      if (body.isNotEmpty) blocks.add(ExplanationBlock._prose(body));
      prose = [];
    }

    void flushStep() {
      flushProse();
      if (blocks.isNotEmpty) steps.add(ExplanationStep._(blocks));
      blocks = [];
    }

    for (final line in lines) {
      final trimmed = line.trim();
      final protected = context.consume(line);
      if (concept != null) {
        if (!protected && trimmed == ':::') {
          final body = _body(concept.skip(1));
          if (malformedConcept || body.isEmpty) {
            prose.addAll([...concept, line]);
          } else {
            flushProse();
            blocks.add(ExplanationBlock._concept(body, title!));
          }
          concept = null;
          title = null;
          malformedConcept = false;
        } else {
          if (!protected && _conceptStart.hasMatch(trimmed)) {
            malformedConcept = true;
          }
          concept.add(line);
        }
        continue;
      }
      if (!protected && trimmed == '---') {
        flushStep();
        continue;
      }
      final match = protected ? null : _conceptStart.firstMatch(trimmed);
      if (match != null) {
        concept = [line];
        title = match.group(1)?.trim();
        if (title == null || title.isEmpty) title = 'Conceito-chave';
      } else {
        prose.add(line);
      }
    }
    // An unfinished block is literal prose, including its opening marker.
    if (concept != null) prose.addAll(concept);
    flushStep();
    return ExplanationDocument._(steps);
  }

  final List<ExplanationStep> steps;
  bool get isEmpty => steps.isEmpty;
  bool get isStructured =>
      steps.length > 1 || steps.any((s) => s.blocks.any((b) => b.isConcept));
}

final class ExplanationStep {
  ExplanationStep._(Iterable<ExplanationBlock> blocks)
    : blocks = List.unmodifiable(blocks);
  final List<ExplanationBlock> blocks;
}

enum ExplanationBlockKind { prose, concept }

final class ExplanationBlock {
  const ExplanationBlock._prose(this.body)
    : kind = ExplanationBlockKind.prose,
      title = null;
  const ExplanationBlock._concept(this.body, this.title)
    : kind = ExplanationBlockKind.concept;

  final ExplanationBlockKind kind;
  final String body;
  final String? title;
  bool get isConcept => kind == ExplanationBlockKind.concept;
}

final _conceptStart = RegExp(r'^:::concept(?:\s+(.*))?$');

String _body(Iterable<String> lines) {
  final list = lines.toList();
  var start = 0;
  var end = list.length;
  while (start < end && list[start].trim().isEmpty) {
    start++;
  }
  while (end > start && list[end - 1].trim().isEmpty) {
    end--;
  }
  return list.sublist(start, end).join('\n');
}

/// Prevent authoring delimiters from breaking literal code or display math.
final class _ProtectedContext {
  String? fence;
  int fenceLength = 0;
  String? mathCloser;

  bool consume(String line) {
    final trimmed = line.trim();
    if (fence != null) {
      if (RegExp(
        '^${RegExp.escape(fence!)}{$fenceLength,}\\s*\$',
      ).hasMatch(trimmed)) {
        fence = null;
      }
      return true;
    }
    if (mathCloser != null) {
      if (trimmed.contains(mathCloser!)) mathCloser = null;
      return true;
    }
    final opening = RegExp(r'^(`{3,}|~{3,})(.*)$').firstMatch(trimmed);
    if (opening != null) {
      fence = opening.group(1)![0];
      fenceLength = opening.group(1)!.length;
      return true;
    }
    // A display opener and closer on the same line do not carry state forward.
    final dollars = RegExp(r'(?<!\\)\$\$').allMatches(line).length;
    if (dollars.isOdd) {
      mathCloser = r'$$';
      return true;
    }
    if (line.contains(r'\[') && !line.contains(r'\]')) {
      mathCloser = r'\]';
      return true;
    }
    final environment = RegExp(
      r'\\begin\{((?:equation|align|gather|multline|displaymath)\*?)\}',
    ).firstMatch(line);
    if (environment != null) {
      final closer = '\\end{${environment.group(1)}}';
      if (!line.contains(closer)) mathCloser = closer;
      return true;
    }
    return false;
  }
}
