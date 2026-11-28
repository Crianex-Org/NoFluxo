import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:no_fluxo_app/app/router.dart';
import 'package:no_fluxo_app/core/models/user_model.dart';
import 'package:no_fluxo_app/core/services/auth_service.dart';
import 'package:no_fluxo_app/features/home/data/home_controller.dart';
import 'package:no_fluxo_app/features/importar_historico/ui/importar_historico_screen.dart';
import 'package:no_fluxo_app/features/integracoes/data/academic_record.dart';
import 'package:no_fluxo_app/features/integracoes/data/portal_credentials.dart';
import 'package:no_fluxo_app/features/integracoes/data/portal_login.dart';
import 'package:no_fluxo_app/features/integracoes/data/portal_onboarding.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'integracoes_screen_test.dart' show MemoryHomeStorage, MemoryVault;

const _student = (key: 'account:student', subject: 'student');
const _otherStudent = (key: 'account:other', subject: 'other');
const _guest = (key: 'guest', subject: null);
const _fixture = PortalCredentials(
  username: '12345678901',
  password: 'fixture',
);

class _Login extends AuthNotifier {
  @override
  Future<AuthState> build() async => const AuthState.loggedOut();

  @override
  Future<String?> loginComEmail(String email, String senha) async {
    state = AsyncData(
      AuthState.loggedIn(
        UserModel(idUser: 1, nomeCompleto: 'Aluno de teste', email: email),
      ),
    );
    return null;
  }
}

class _Vault extends MemoryVault {
  final snapshots = <(String, AcademicPortal), String>{};

  @override
  Future<String?> readSnapshot(String scope, AcademicPortal portal) async =>
      snapshots[(scope, portal)];

  @override
  Future<void> writeSnapshot(
    String scope,
    AcademicPortal portal,
    String payload,
  ) async {
    snapshots[(scope, portal)] = payload;
  }
}

class _Portal extends PortalLogin {
  _Portal(this.reads, this.pause);
  final List<AcademicPortal> reads;
  final Future<void>? pause;

  @override
  Future<PortalReadResult> read(
    AcademicPortal portal,
    Future<PortalCredentials?> Function() credentials, {
    required PortalSession session,
  }) async {
    expect((await credentials())?.username, _fixture.username);
    reads.add(portal);
    await pause;
    return PortalReadResult(PortalLoginResult.authenticated, {
      AcademicKind.announcement: [
        AcademicRecord(
          id: 'aula1',
          kind: AcademicKind.announcement,
          source: portal.name,
          title: 'Aviso de teste',
        ),
      ],
    });
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => SharedPreferences.setMockInitialValues({}));

  ProviderContainer containerFor(HomeScope scope, PortalVault vault) {
    final container = ProviderContainer(
      overrides: [
        homeScopeProvider.overrideWithValue(scope),
        portalVaultProvider.overrideWithValue(vault),
      ],
    );
    addTearDown(container.dispose);
    return container;
  }

  test(
    'finishing persists across sessions for just the current profile',
    () async {
      final vault = _Vault();
      final first = containerFor(_student, vault);
      expect(await first.read(portalOnboardingProvider.future), isTrue);
      await first.read(portalOnboardingProvider.notifier).finish(_student);
      expect(await first.read(portalOnboardingProvider.future), isFalse);
      expect(
        await containerFor(
          _student,
          vault,
        ).read(portalOnboardingProvider.future),
        isFalse,
      );
      expect(
        await containerFor(
          _otherStudent,
          vault,
        ).read(portalOnboardingProvider.future),
        isTrue,
      );
    },
  );

  test(
    'guests and profiles with both portals saved bypass onboarding',
    () async {
      final vault = _Vault();
      await vault.save(_student.key, AcademicPortal.sigaa, _fixture);
      expect(
        await containerFor(
          _student,
          vault,
        ).read(portalOnboardingProvider.future),
        isTrue,
      );
      await vault.save(_student.key, AcademicPortal.aprender3, _fixture);
      expect(
        await containerFor(
          _student,
          vault,
        ).read(portalOnboardingProvider.future),
        isFalse,
      );
      expect(
        await containerFor(_guest, vault).read(portalOnboardingProvider.future),
        isFalse,
      );
    },
  );

  Future<void> signIn(
    WidgetTester tester,
    _Vault vault,
    List<AcademicPortal> reads, {
    Future<void>? pause,
  }) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(430, 900);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authProvider.overrideWith(_Login.new),
          homeScopeProvider.overrideWithValue(_student),
          homeStorageProvider.overrideWithValue(MemoryHomeStorage()),
          portalVaultProvider.overrideWithValue(vault),
          portalLoginProvider.overrideWithValue(() => _Portal(reads, pause)),
        ],
        child: Consumer(
          builder: (_, ref, _) =>
              MaterialApp.router(routerConfig: ref.watch(routerProvider)),
        ),
      ),
    );
    await tester.pumpAndSettle();
    final loginFields = find.byType(TextFormField);
    await tester.enterText(loginFields.first, 'aluno@example.test');
    await tester.enterText(loginFields.last, 'demo');
    await tester.ensureVisible(find.text('Entrar'));
    await tester.tap(find.text('Entrar'));
    await tester.pumpAndSettle();
    expect(find.text('Conecte seus portais da UnB'), findsOneWidget);
  }

  testWidgets(
    'the first sign-in can skip portals and continue to history import',
    (tester) async {
      final vault = _Vault();
      final reads = <AcademicPortal>[];
      await signIn(tester, vault, reads);
      await tester.tap(find.text('Configurar depois'));
      await tester.pumpAndSettle();
      expect(find.byType(ImportarHistoricoScreen), findsOneWidget);
      expect(vault.values, isEmpty);
      expect(reads, isEmpty);
    },
  );

  Future<void> saveAprender3(WidgetTester tester) async {
    final connect = find.widgetWithText(OutlinedButton, 'Conectar').last;
    await tester.ensureVisible(connect);
    await tester.pumpAndSettle();
    await tester.tap(connect);
    await tester.pumpAndSettle();
    expect(find.text('Acesso ao Aprender3'), findsOneWidget);
    await tester.enterText(find.byType(TextFormField).first, _fixture.username);
    await tester.enterText(find.byType(TextFormField).last, _fixture.password);
    await tester.ensureVisible(find.text('Salvar e sincronizar'));
    await tester.tap(find.text('Salvar e sincronizar'));
  }

  testWidgets(
    'connecting Aprender3 imports that portal and leaves SIGAA optional',
    (tester) async {
      final vault = _Vault();
      final reads = <AcademicPortal>[];
      await signIn(tester, vault, reads);
      await saveAprender3(tester);
      await tester.pumpAndSettle();
      expect(reads, [AcademicPortal.aprender3]);
      expect(
        vault.snapshots[(_student.key, AcademicPortal.aprender3)],
        contains('Aviso de teste'),
      );
      expect(
        vault.values.containsKey((_student.key, AcademicPortal.sigaa)),
        isFalse,
      );
      expect(find.text('Login confirmado pelo portal.'), findsOneWidget);
      await tester.tap(find.text('Continuar'));
      await tester.pumpAndSettle();
      expect(find.byType(ImportarHistoricoScreen), findsOneWidget);
    },
  );

  testWidgets(
    'continuing while a portal is loading lets its first import finish',
    (tester) async {
      final vault = _Vault();
      final reads = <AcademicPortal>[];
      final response = Completer<void>();
      await signIn(tester, vault, reads, pause: response.future);
      await saveAprender3(tester);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 450));
      expect(reads, [AcademicPortal.aprender3]);
      expect(find.text('Buscando dados…'), findsOneWidget);
      await tester.tap(find.text('Continuar'));
      await tester.pumpAndSettle();
      expect(find.byType(ImportarHistoricoScreen), findsOneWidget);

      response.complete();
      await tester.pumpAndSettle();
      expect(
        vault.snapshots[(_student.key, AcademicPortal.aprender3)],
        contains('Aviso de teste'),
      );
    },
  );
}
