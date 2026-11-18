import 'package:flutter_test/flutter_test.dart';
import 'package:nofluxo_estudos/ui/reader.dart';

void main() {
  test('Brazilian currency remains plain text beside TeX and chemistry', () {
    final value = safeMarkdown(
      r'X custa R$30 mil e R$2 mil/mês. Fórmula $30+2m$ e \(\ce{H2O}\).',
    );
    expect(value, contains(r'R<span class="tex2jax_ignore">$</span>30 mil'));
    expect(value, contains(r'R<span class="tex2jax_ignore">$</span>2 mil'));
    expect(value, contains(r'$30+2m$'));
    expect(value, contains(r'\(\ce{H2O}\)'));
    expect(value, isNot(contains('NFBRLCURRENCYEND')));
  });
  test('author HTML around currency still cannot execute', () {
    final value = safeMarkdown(
      r'<script>bad()</script> R$10 <img src=x onerror=bad()>',
    );
    expect(value, isNot(contains('<script>')));
    expect(value, isNot(contains('<img')));
  });
}
