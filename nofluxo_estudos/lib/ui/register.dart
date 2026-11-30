import 'package:flutter/material.dart';
import 'package:flutter/cupertino.dart';
import 'package:go_router/go_router.dart';
import '../data/auth.dart';
import '../data/links.dart';
import 'common.dart';
import 'social_sign_in.dart';

class RegisterScreen extends StatefulWidget {
  const RegisterScreen({super.key, required this.auth});
  final AuthGateway auth;
  @override
  State<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends State<RegisterScreen> {
  final form = GlobalKey<FormState>();
  final email = TextEditingController();
  final password = TextEditingController();
  final confirmation = TextEditingController();
  bool accepted = false, busy = false, visible = false, sent = false;
  String? error;

  @override
  void dispose() {
    email.dispose();
    password.dispose();
    confirmation.dispose();
    super.dispose();
  }

  Future<void> submit() async {
    if (busy || !form.currentState!.validate()) return;
    if (!accepted) {
      setState(
        () => error = 'Leia e aceite os termos e as políticas para continuar.',
      );
      return;
    }
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final result = await widget.auth.register(email.text, password.text);
      if (mounted && result == RegistrationResult.confirmationRequired) {
        setState(() => sent = true);
      }
    } catch (e) {
      if (mounted) setState(() => error = registrationErrorMessage(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> open(Uri uri) async {
    try {
      if (await openExternal(uri)) return;
    } catch (_) {
      /* Keep the form and offer the address when no browser opens. */
    }
    if (mounted) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text('Abra $uri no navegador.')));
    }
  }

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: !busy,
    child: Scaffold(
      appBar: ios(context)
          ? const CupertinoNavigationBar(middle: Text('Criar conta'))
          : AppBar(title: const Text('Criar conta')),
      body: SafeArea(
        top: false,
        child: ListView(
          padding: const EdgeInsets.all(24),
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          children: sent
              ? [
                  Text(
                    'Confira seu email',
                    style: Theme.of(context).textTheme.headlineSmall,
                  ),
                  const SizedBox(height: 12),
                  const Text(
                    'Se este email ainda não tem uma conta, enviaremos as instruções de confirmação. Depois, entre com seu email e senha. Se já tiver cadastro, use Entrar ou Esqueci minha senha.',
                  ),
                  const SizedBox(height: 24),
                  ChunkyButton(
                    onPressed: () => context.go('/login'),
                    child: const Text('Voltar para entrar'),
                  ),
                ]
              : [
                  Text(
                    'Seu próximo passo começa aqui.',
                    style: Theme.of(context).textTheme.headlineSmall,
                  ),
                  const SizedBox(height: 12),
                  const Text(
                    'Crie sua conta e comece a estudar. Se já tem cadastro, entre com o mesmo email ou com a mesma conta Google.',
                  ),
                  const SizedBox(height: 24),
                  SocialSignIn(auth: widget.auth, disabled: busy),
                  const SizedBox(height: 20),
                  AutofillGroup(
                    child: Form(
                      key: form,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        spacing: 16,
                        children: [
                          TextFormField(
                            key: const Key('register-email'),
                            controller: email,
                            enabled: !busy,
                            autocorrect: false,
                            keyboardType: TextInputType.emailAddress,
                            autofillHints: const [AutofillHints.email],
                            textInputAction: TextInputAction.next,
                            decoration: const InputDecoration(
                              labelText: 'Email',
                            ),
                            validator: (v) =>
                                RegExp(
                                  r'^[^\s@]+@[^\s@]+\.[^\s@]+$',
                                ).hasMatch(v?.trim() ?? '')
                                ? null
                                : 'Informe um email válido.',
                          ),
                          TextFormField(
                            key: const Key('register-password'),
                            controller: password,
                            enabled: !busy,
                            obscureText: !visible,
                            autocorrect: false,
                            enableSuggestions: false,
                            autofillHints: const [AutofillHints.newPassword],
                            textInputAction: TextInputAction.next,
                            decoration: InputDecoration(
                              labelText: 'Senha',
                              helperText: 'Use pelo menos 8 caracteres.',
                              suffixIcon: IconButton(
                                onPressed: () =>
                                    setState(() => visible = !visible),
                                tooltip: visible
                                    ? 'Ocultar senha'
                                    : 'Mostrar senha',
                                icon: Icon(
                                  visible
                                      ? symbol(
                                          context,
                                          CupertinoIcons.eye_slash,
                                          Icons.visibility_off_outlined,
                                        )
                                      : symbol(
                                          context,
                                          CupertinoIcons.eye,
                                          Icons.visibility_outlined,
                                        ),
                                ),
                              ),
                            ),
                            validator: (v) => (v?.length ?? 0) >= 8
                                ? null
                                : 'Use pelo menos 8 caracteres.',
                          ),
                          TextFormField(
                            key: const Key('register-confirmation'),
                            controller: confirmation,
                            enabled: !busy,
                            obscureText: true,
                            autocorrect: false,
                            enableSuggestions: false,
                            textInputAction: TextInputAction.done,
                            decoration: const InputDecoration(
                              labelText: 'Confirmar senha',
                            ),
                            validator: (v) =>
                                v == password.text && (v?.isNotEmpty ?? false)
                                ? null
                                : 'As senhas precisam ser iguais.',
                            onFieldSubmitted: (_) => submit(),
                          ),
                          CheckboxListTile.adaptive(
                            key: const Key('register-terms'),
                            value: accepted,
                            onChanged: busy
                                ? null
                                : (v) => setState(() => accepted = v ?? false),
                            controlAffinity: ListTileControlAffinity.leading,
                            contentPadding: EdgeInsets.zero,
                            title: const Text(
                              'Li e aceito os Termos de Uso e as Políticas de Privacidade da conta compartilhada e do Project Agave.',
                            ),
                          ),
                          Wrap(
                            spacing: 8,
                            children: [
                              TextButton(
                                onPressed: () => open(StudyLinks.terms),
                                child: const Text('Termos de Uso'),
                              ),
                              TextButton(
                                onPressed: () =>
                                    open(StudyLinks.accountPrivacy),
                                child: const Text('Privacidade da conta'),
                              ),
                              TextButton(
                                onPressed: () => open(StudyLinks.privacy),
                                child: const Text('Privacidade do app'),
                              ),
                            ],
                          ),
                          if (error != null) Notice(error!, error: true),
                          ChunkyButton(
                            buttonKey: const Key('register-submit'),
                            onPressed: busy ? null : submit,
                            child: busy
                                ? const SizedBox(
                                    width: 24,
                                    height: 24,
                                    child: CircularProgressIndicator.adaptive(),
                                  )
                                : const Text('Criar conta'),
                          ),
                          TextButton(
                            onPressed: busy ? null : () => context.go('/login'),
                            child: const Text('Já tenho conta. Entrar'),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
        ),
      ),
    ),
  );
}
