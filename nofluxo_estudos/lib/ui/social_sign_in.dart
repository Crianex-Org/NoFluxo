import 'package:flutter/material.dart';
import '../data/auth.dart';
import '../data/links.dart';
import 'common.dart';
import 'theme.dart';

/// The same provider entry points create a new account or open an existing one.
class SocialSignIn extends StatelessWidget {
  const SocialSignIn({super.key, required this.auth, this.disabled = false});
  final AuthGateway auth;
  final bool disabled;

  Future<void> _start(BuildContext context, bool apple) async {
    var accepted = false;
    final consent = await showDialog<bool>(
      context: context,
      builder: (dialog) => StatefulBuilder(
        builder: (context, setState) => AlertDialog.adaptive(
          title: const Text('Continuar no Project Agave'),
          content: Material(
            type: MaterialType.transparency,
            child: ConstrainedBox(
              constraints: BoxConstraints(
                maxHeight: MediaQuery.sizeOf(context).height * .5,
              ),
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Text(
                      'Para manter seu progresso, use o mesmo método e a mesma conta dos acessos anteriores. No primeiro acesso, criaremos seu cadastro.',
                    ),
                    CheckboxListTile.adaptive(
                      key: const Key('social-consent'),
                      value: accepted,
                      onChanged: (v) => setState(() => accepted = v ?? false),
                      contentPadding: EdgeInsets.zero,
                      title: const Text(
                        'Li e aceito os Termos de Uso e as Políticas de Privacidade da conta compartilhada e do Project Agave.',
                      ),
                    ),
                    Wrap(
                      spacing: 8,
                      children: [
                        for (final link in [
                          (StudyLinks.terms, 'Termos de Uso'),
                          (StudyLinks.accountPrivacy, 'Privacidade da conta'),
                          (StudyLinks.privacy, 'Privacidade do app'),
                        ])
                          TextButton(
                            onPressed: () async {
                              try {
                                if (await openExternal(link.$1)) return;
                              } catch (_) {
                                /* Show the address if no browser is available. */
                              }
                              if (context.mounted) {
                                ScaffoldMessenger.of(context).showSnackBar(
                                  SnackBar(
                                    content: Text(
                                      'Abra ${link.$1} no navegador.',
                                    ),
                                  ),
                                );
                              }
                            },
                            child: Text(link.$2),
                          ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialog, false),
              child: const Text('Cancelar'),
            ),
            TextButton(
              key: const Key('social-continue'),
              onPressed: accepted ? () => Navigator.pop(dialog, true) : null,
              child: const Text('Continuar'),
            ),
          ],
        ),
      ),
    );
    if (consent != true || !context.mounted || auth.socialBusy) return;
    FocusManager.instance.primaryFocus?.unfocus();
    if (apple) {
      await auth.signInWithApple();
    } else {
      await auth.signInWithGoogle();
    }
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: auth,
    builder: (context, _) {
      final busy = disabled || auth.socialBusy;
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 12,
        children: [
          OutlinedButton.icon(
            key: const Key('google-sign-in'),
            onPressed: busy ? null : () => _start(context, false),
            style: OutlinedButton.styleFrom(
              minimumSize: const Size(0, 52),
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            ),
            icon: ExcludeSemantics(
              child: Image.asset(
                'assets/auth/google-g.png',
                width: 20,
                height: 20,
                fit: BoxFit.contain,
              ),
            ),
            label: const Text(
              'Continuar com o Google',
              textAlign: TextAlign.center,
            ),
          ),
          if (ios(context))
            FilledButton.icon(
              key: const Key('apple-sign-in'),
              onPressed: busy ? null : () => _start(context, true),
              style: appleIdentityButtonStyle(context),
              icon: const Icon(Icons.apple, size: 22),
              label: const Text(
                'Continuar com a Apple',
                textAlign: TextAlign.center,
              ),
            ),
          if (auth.socialBusy)
            const Center(child: CircularProgressIndicator.adaptive()),
          if (auth.socialError != null) Notice(auth.socialError!, error: true),
          Row(
            children: [
              const Expanded(child: Divider()),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16),
                child: Text(
                  'ou com email',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ),
              const Expanded(child: Divider()),
            ],
          ),
        ],
      );
    },
  );
}
