import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:no_fluxo_app/core/theme/acessibilidade.dart';
import 'package:no_fluxo_app/features/perfil/ui/acessibilidade_screen.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  // Sem rede no teste: a Lexend cai no fallback em vez de baixar.
  GoogleFonts.config.allowRuntimeFetching = false;

  setUp(() => SharedPreferences.setMockInitialValues({}));

  test('texto ampliado e reduzir movimento mexem no MediaQuery', () {
    const base = MediaQueryData();
    final media = aplicarAcessibilidadeMedia(base, {
      OpcaoAcessibilidade.textoAmpliado,
      OpcaoAcessibilidade.reduzirMovimento,
    });
    expect(media.textScaler.scale(10), closeTo(11.25, 0.001));
    expect(media.disableAnimations, isTrue);
    expect(media.highContrast, isFalse);

    final semNada = aplicarAcessibilidadeMedia(base, const {});
    expect(semNada.textScaler.scale(10), 10);
    expect(semNada.disableAnimations, isFalse);
  });

  test(
    'alto contraste reforça contornos e reduzir movimento tira transição',
    () {
      final tema = aplicarAcessibilidade(ThemeData.dark(), {
        OpcaoAcessibilidade.altoContraste,
        OpcaoAcessibilidade.reduzirMovimento,
      });
      expect(tema.colorScheme.outline, Colors.white70);
      expect(
        tema.pageTransitionsTheme.builders[TargetPlatform.iOS].runtimeType
            .toString(),
        '_SemTransicao',
      );
    },
  );

  test('opções ficam salvas no aparelho', () async {
    final container = ProviderContainer();
    addTearDown(container.dispose);
    await container
        .read(acessibilidadeProvider.notifier)
        .definir(OpcaoAcessibilidade.focoReforcado, true);

    expect(await carregarAcessibilidadeSalva(), {
      OpcaoAcessibilidade.focoReforcado,
    });
  });

  testWidgets('tela lista as cinco opções e liga uma', (tester) async {
    await tester.pumpWidget(
      const ProviderScope(child: MaterialApp(home: AcessibilidadeScreen())),
    );
    expect(find.byType(SwitchListTile), findsNWidgets(5));

    await tester.tap(find.text('Texto ampliado'));
    await tester.pumpAndSettle();

    final container = ProviderScope.containerOf(
      tester.element(find.byType(AcessibilidadeScreen)),
    );
    expect(
      container.read(acessibilidadeProvider),
      contains(OpcaoAcessibilidade.textoAmpliado),
    );
  });
}
