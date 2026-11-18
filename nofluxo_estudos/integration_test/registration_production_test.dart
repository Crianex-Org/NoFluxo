import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:nofluxo_estudos/main.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/data/store.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

// Opt-in production smoke: exactly the owner's dedicated synthetic account.
// Credentials arrive only through an ignored, private --dart-define-from-file.
void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets('new account can register, study, sign out and sign in', (
    tester,
  ) async {
    final email = const String.fromEnvironment('NEW_USER_EMAIL');
    final password = const String.fromEnvironment('NEW_USER_PASSWORD');
    expect(email.startsWith('nofluxo-new-user-20261030-'), true);
    final client = SupabaseClient(
      const String.fromEnvironment('SUPABASE_URL'),
      const String.fromEnvironment('SUPABASE_ANON_KEY'),
      authOptions: const AuthClientOptions(
        autoRefreshToken: false,
        authFlowType: AuthFlowType.implicit,
      ),
    );
    final auth = SupabaseAuthGateway(client);
    final store = await StudyStore.open(path: ':memory:');
    final c = StudyController(
      auth,
      StudyApi(Uri.parse(const String.fromEnvironment('API_BASE_URL')), auth),
      store,
    );
    Future<void> pump([int n = 6]) async {
      for (var i = 0; i < n; i++) {
        await tester.pump(const Duration(milliseconds: 200));
      }
    }

    Future<void> wait(Finder f) async {
      for (var i = 0; i < 120 && f.evaluate().isEmpty; i++) {
        await tester.pump(const Duration(milliseconds: 250));
      }
      expect(f, findsWidgets);
    }

    Future<void> tap(String key) async {
      final f = find.byKey(Key(key));
      await wait(f);
      await Scrollable.ensureVisible(tester.element(f.first), alignment: .4);
      await pump(2);
      await tester.tap(f.first);
      await pump();
    }

    try {
      await tester.pumpWidget(StudyApp(controller: c));
      await tap('login-register');
      await wait(find.byKey(const Key('register-email')));
      // Native back returns to login; opening registration again retains no password.
      await tester.pageBack();
      await pump();
      await tap('login-register');
      if (const bool.fromEnvironment('NEW_USER_CREATE')) {
        await tester.enterText(find.byKey(const Key('register-email')), email);
        await tester.enterText(
          find.byKey(const Key('register-password')),
          password,
        );
        await tester.enterText(
          find.byKey(const Key('register-confirmation')),
          password,
        );
        await tap('register-terms');
        await tap('register-submit');
      } else {
        await tester.pageBack();
        await pump();
        await tester.enterText(find.byKey(const Key('login-email')), email);
        await tester.enterText(
          find.byKey(const Key('login-password')),
          password,
        );
        await tap('login-submit');
      }
      // This opt-in fixture may predate account-bound personalization. Never
      // skip it implicitly: select the real published Cálculo catalog entry.
      for (
        var i = 0;
        i < 120 &&
            find.text('Seus percursos').evaluate().isEmpty &&
            find.byKey(const Key('goal-university')).evaluate().isEmpty;
        i++
      ) {
        await tester.pump(const Duration(milliseconds: 250));
      }
      if (find.byKey(const Key('goal-university')).evaluate().isNotEmpty) {
        await tap('goal-university');
        await tap('setup-continue');
        await tap('subject-44815c19-4568-5fee-93fb-29c85b9129d7');
        await tap('setup-continue');
      }
      await wait(find.text('Seus percursos'));
      expect(find.byKey(const Key('register-email')), findsNothing);
      final subjects = await c.get('subjects');
      expect(
        (subjects['subjects'] as List).any((s) => s['slug'] == 'calculo-1'),
        true,
      );
      final subject = (subjects['subjects'] as List).firstWhere(
        (s) => s['slug'] == 'calculo-1',
      )['id'];
      final tree = await c.get('subjects/$subject/tree');
      final topic = (tree['nodes'] as List).firstWhere(
        (n) => (n['theories'] ?? 0) > 0,
      )['topic_revision_id'];
      final content = await c.get('subjects/$subject/topics/$topic/download');
      expect((content['theories'] as List).isNotEmpty, true);
      expect((content['questions'] as List).isNotEmpty, true);
      final profile = await client
          .from('users')
          .select('auth_id')
          .eq('auth_id', auth.account!)
          .single();
      expect(profile['auth_id'], auth.account);
      await auth.logout();
      await pump();
      await wait(find.byKey(const Key('login-email')));
      await tester.enterText(find.byKey(const Key('login-email')), email);
      await tester.enterText(find.byKey(const Key('login-password')), password);
      await tap('login-submit');
      await wait(find.text('Seus percursos'));
      expect(find.byKey(const Key('register-email')), findsNothing);
      await pump(
        30,
      ); // Leave a stable authenticated frame for external capture.
    } finally {
      await tester.pumpWidget(const SizedBox());
      c.dispose();
      auth.dispose();
      await store.close();
      await client.dispose();
    }
  });
}
