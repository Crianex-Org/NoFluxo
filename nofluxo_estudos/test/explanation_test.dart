import 'package:flutter_test/flutter_test.dart';
import 'package:nofluxo_estudos/data/explanation.dart';

void main() {
  test('blank input has no artificial steps', () {
    for (final source in ['', ' \n\t\n', '\n---\n---\n']) {
      final document = ExplanationDocument.parse(source);
      expect(document.isEmpty, isTrue);
      expect(document.isStructured, isFalse);
    }
  });

  test('legacy explanation remains one complete Markdown and TeX body', () {
    const source = r'''## Resolução

Para $x>0$, temos $\log(x^2)=2\log x$.
A conclusão mantém o domínio.''';
    final document = ExplanationDocument.parse(source);
    expect(document.steps, hasLength(1));
    expect(document.steps.single.blocks, hasLength(1));
    expect(document.steps.single.blocks.single.body, source);
    expect(
      document.steps.single.blocks.single.kind,
      ExplanationBlockKind.prose,
    );
    expect(document.steps.single.blocks.single.title, isNull);
    expect(document.isStructured, isFalse);
  });

  test('standalone separators form nonempty ordered steps with CRLF', () {
    final document = ExplanationDocument.parse(
      '\r\n---\r\n# Dados\r\n$x\r\n  --- \r\n\r\n---\r\nConclusão: ç ≥ 0.\r\n---',
    );
    expect(document.steps, hasLength(2));
    expect(document.steps[0].blocks.single.body, '# Dados\n$x');
    expect(document.steps[1].blocks.single.body, 'Conclusão: ç ≥ 0.');
    expect(document.isStructured, isTrue);
  });

  test('concept cards preserve title, Markdown and TeX amid prose', () {
    const source = r'''Antes.

:::concept Regra da cadeia
Se $g$ e $f$ são diferenciáveis,
$$
(f\circ g)'(x)=f'(g(x))\,g'(x).
$$
:::

Depois.
---
:::concept
Domínio: $x>0$.
:::''';
    final document = ExplanationDocument.parse(source);
    expect(document.steps, hasLength(2));
    final first = document.steps.first.blocks;
    expect(first, hasLength(3));
    expect(first.first.body, 'Antes.');
    expect(first[1].kind, ExplanationBlockKind.concept);
    expect(first[1].title, 'Regra da cadeia');
    expect(first[1].body, contains(r"(f\circ g)'(x)=f'(g(x))\,g'(x)."));
    expect(first.last.body, 'Depois.');
    expect(document.steps.last.blocks.single.title, 'Conceito-chave');
    expect(document.isStructured, isTrue);
  });

  test('separators inside a concept stay in its body', () {
    const source = ':::concept Comparação\nAntes\n---\nDepois\n:::\n---\nFim';
    final document = ExplanationDocument.parse(source);
    expect(document.steps, hasLength(2));
    expect(document.steps.first.blocks.single.body, 'Antes\n---\nDepois');
  });

  test('fenced code is literal, including delimiters and concept markers', () {
    for (final fence in ['```', '~~~~']) {
      final literal = '$fence text\n---\n:::concept Exemplo\n::: \n$fence';
      final document = ExplanationDocument.parse('$literal\n---\nFim');
      expect(document.steps, hasLength(2));
      expect(document.steps.first.blocks.single.body, literal);
      expect(document.steps.first.blocks.single.isConcept, isFalse);
    }
  });

  test('a shorter or wrong fence does not close a code block', () {
    const source = '````text\n```\n~~~\n---\n````\n---\nFim';
    final document = ExplanationDocument.parse(source);
    expect(document.steps, hasLength(2));
    expect(document.steps.first.blocks.single.body, contains('~~~\n---'));
  });

  test(
    'display mathematics protects literal separators and concept markers',
    () {
      for (final pair in [
        [r'$$', r'$$'],
        [r'\[', r'\]'],
        [r'\begin{align*}', r'\end{align*}'],
        [r'\begin{equation}', r'\end{equation}'],
      ]) {
        final math = '${pair[0]}\n---\n:::concept literal\n::: \n${pair[1]}';
        final document = ExplanationDocument.parse('$math\n---\nFim');
        expect(document.steps, hasLength(2));
        expect(document.steps.first.blocks.single.body, math);
      }
    },
  );

  test('single line display math does not swallow later steps', () {
    final document = ExplanationDocument.parse(
      r'$$x^2$$'
      '\n---\nFim',
    );
    expect(document.steps, hasLength(2));
    final bracket = ExplanationDocument.parse(
      r'\[x^2\]'
      '\n---\nFim',
    );
    expect(bracket.steps, hasLength(2));
  });

  test('escaped and inline markers remain ordinary body text', () {
    const source = r'''Uma linha --- continua.
\---
\:::concept Literal
:::conceptual não é marcador
***
___
----
> ---
:::''';
    final document = ExplanationDocument.parse(source);
    expect(document.steps, hasLength(1));
    expect(document.steps.single.blocks.single.body, source);
    expect(document.isStructured, isFalse);
  });

  test('unclosed or empty concept remains complete literal prose', () {
    for (final source in [
      'Antes\n:::concept Domínio\n$x>0\n---\nNão descartar.',
      ':::concept Título\n\n:::',
      ':::concept\n',
    ]) {
      final document = ExplanationDocument.parse(source);
      expect(document.steps, hasLength(1));
      expect(document.steps.single.blocks.single.body, source.trimRight());
      expect(document.isStructured, isFalse);
    }
  });

  test('nested concepts are literal instead of dropping source text', () {
    const source =
        ':::concept Exterior\nA\n:::concept Interior\nB\n:::\nC\n:::';
    final document = ExplanationDocument.parse(source);
    expect(document.steps.single.blocks.single.body, source);
    expect(document.isStructured, isFalse);
  });

  test('concept terminators inside code and math are literal', () {
    const source =
        ':::concept Título\n```\n:::\n```\n'
        r'$$'
        '\n:::\n'
        r'$$'
        '\nFim\n:::';
    final block = ExplanationDocument.parse(source).steps.single.blocks.single;
    expect(block.isConcept, isTrue);
    expect(
      block.body,
      '```\n:::\n```\n'
      r'$$'
      '\n:::\n'
      r'$$'
      '\nFim',
    );
  });

  test('indentation and unicode remain intact and lists are immutable', () {
    const source =
        '  Identidade: α ∈ ℝ.\n\n    detalhe\n---\n:::concept Hipótese\n  x ≠ 0\n:::';
    final document = ExplanationDocument.parse(source);
    expect(
      document.steps.first.blocks.single.body,
      '  Identidade: α ∈ ℝ.\n\n    detalhe',
    );
    expect(document.steps.last.blocks.single.body, '  x ≠ 0');
    expect(() => document.steps.clear(), throwsUnsupportedError);
    expect(() => document.steps.first.blocks.clear(), throwsUnsupportedError);
  });
}

const x = r'$x';
