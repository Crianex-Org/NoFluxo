import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:no_fluxo_app/features/home/data/home_controller.dart';
import 'package:no_fluxo_app/features/home/data/home_storage.dart';
import 'package:no_fluxo_app/features/home/domain/home_state.dart';
import 'package:no_fluxo_app/features/integracoes/data/portal_credentials.dart';
import 'package:no_fluxo_app/features/integracoes/data/portal_login.dart';
import 'package:no_fluxo_app/features/integracoes/ui/integracoes_screen.dart';

class MemoryHomeStorage implements HomeStorage {
  @override
  Future<Json?> read(String scope, String key) async => null;

  @override
  Future<void> write(String scope, String key, Json value) async {}
}

class MemoryVault extends PortalVault {
  final values = <(String, AcademicPortal), PortalCredentials>{};
  int leases = 0;

  @override
  Future<bool> has(String scope, AcademicPortal portal) async =>
      values.containsKey((scope, portal));

  @override
  Future<PortalCredentials?> read(String scope, AcademicPortal portal) async =>
      values[(scope, portal)];

  @override
  Future<void> save(
    String scope,
    AcademicPortal portal,
    PortalCredentials credentials,
  ) async {
    values[(scope, portal)] = credentials;
  }

  @override
  Future<void> remove(String scope, AcademicPortal portal) async {
    values.remove((scope, portal));
  }

  @override
  Future<void> removeSnapshot(String scope, AcademicPortal portal) async {}

  @override
  Future<int?> beginTest() async => ++leases;

  @override
  Future<void> endTest(int? token) async {
    if (token != null) leases--;
  }
}

void main() {
  testWidgets('configures, tests and removes Aprender3 separately from SIGAA', (
    tester,
  ) async {
    final vault = MemoryVault();
    final requests = <http.Request>[];
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          homeScopeProvider.overrideWithValue((
            key: 'fixture-profile',
            subject: null,
          )),
          portalVaultProvider.overrideWithValue(vault),
          homeStorageProvider.overrideWithValue(MemoryHomeStorage()),
          portalLoginProvider.overrideWithValue(
            () => PortalLogin(
              client: MockClient((request) async {
                requests.add(request);
                return switch (request.method) {
                  'POST' => http.Response(
                    '',
                    303,
                    headers: {'location': '/my/'},
                  ),
                  _ when request.url.path == '/my/' => http.Response(
                    '<a href="/login/logout.php">Sair</a>',
                    200,
                    headers: {'content-type': 'text/html; charset=utf-8'},
                  ),
                  _ => http.Response(
                    '<form id="login" method="post" action="/login/index.php">'
                    '<input name="username"><input name="password" type="password">'
                    '<input name="logintoken" type="hidden" value="fixture"></form>',
                    200,
                    headers: {'content-type': 'text/html; charset=utf-8'},
                  ),
                };
              }),
            ),
          ),
        ],
        child: const MaterialApp(home: IntegracoesScreen()),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Configurar').last);
    await tester.pumpAndSettle();
    expect(find.text('Acesso ao Aprender3'), findsOneWidget);
    expect(
      tester.widget<EditableText>(find.byType(EditableText).last).obscureText,
      true,
    );
    await tester.enterText(find.byType(TextFormField).first, '01234567890');
    await tester.enterText(find.byType(TextFormField).last, 'fixture-password');
    await tester.tap(find.text('Salvar neste aparelho'));
    await tester.pumpAndSettle();
    expect(find.text('Dados salvos'), findsOneWidget);
    expect(find.text('Sem dados salvos'), findsOneWidget);
    expect(find.text('fixture-password'), findsNothing);
    expect(requests, isEmpty);

    await tester.tap(find.text('Testar acesso'));
    await tester.pumpAndSettle();
    expect(find.text('Login confirmado pelo portal.'), findsOneWidget);
    expect(
      requests.where((r) => r.method == 'POST').single.url.host,
      'aprender3.unb.br',
    );
    expect(vault.leases, 0);

    await tester.tap(find.text('Remover'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(TextButton, 'Remover').last);
    await tester.pumpAndSettle();
    expect(vault.values, isEmpty);
    expect(find.text('Sem dados salvos'), findsNWidgets(2));
  });
}
