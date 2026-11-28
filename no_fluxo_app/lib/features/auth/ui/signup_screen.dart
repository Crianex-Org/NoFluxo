import '../../../core/widgets/planner_presentation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/config/app_config.dart';
import '../../../core/services/auth_service.dart';
import '../../../core/theme/app_theme.dart';

/// Requisito de força de senha exibido no checklist do cadastro.
///
/// Regras portadas do site (src/lib/schemas/auth.ts → passwordRequirements).
class _RequisitoSenha {
  final String label;
  final bool Function(String) atende;
  const _RequisitoSenha(this.label, this.atende);
}

final List<_RequisitoSenha> _requisitosSenha = [
  _RequisitoSenha('Pelo menos 8 caracteres', (s) => s.length >= 8),
  _RequisitoSenha('Letra maiúscula', (s) => RegExp(r'[A-Z]').hasMatch(s)),
  _RequisitoSenha('Letra minúscula', (s) => RegExp(r'[a-z]').hasMatch(s)),
  _RequisitoSenha('Número', (s) => RegExp(r'[0-9]').hasMatch(s)),
  _RequisitoSenha(
    'Caractere especial (!@#\$&*~)',
    (s) => RegExp(r'[!@#$&*~]').hasMatch(s),
  ),
];

/// Tela de criação de conta (nome, email, senha + confirmação, termos).
class SignupScreen extends ConsumerStatefulWidget {
  const SignupScreen({super.key});

  @override
  ConsumerState<SignupScreen> createState() => _SignupScreenState();
}

class _SignupScreenState extends ConsumerState<SignupScreen> {
  final _formKey = GlobalKey<FormState>();
  final _nomeController = TextEditingController();
  final _emailController = TextEditingController();
  final _senhaController = TextEditingController();
  final _confirmarSenhaController = TextEditingController();
  late final TapGestureRecognizer _tapTermos;
  late final TapGestureRecognizer _tapPrivacidade;
  bool _carregando = false;
  bool _senhaVisivel = false;
  bool _confirmacaoVisivel = false;
  bool _aceitouTermos = false;

  /// Vira true quando o usuário tenta cadastrar sem marcar os termos.
  bool _erroTermos = false;

  @override
  void initState() {
    super.initState();
    _tapTermos = TapGestureRecognizer()
      ..onTap = () => _abrirLinkDoSite('/termos');
    _tapPrivacidade = TapGestureRecognizer()
      ..onTap = () => _abrirLinkDoSite('/privacidade');
  }

  @override
  void dispose() {
    _nomeController.dispose();
    _emailController.dispose();
    _senhaController.dispose();
    _confirmarSenhaController.dispose();
    _tapTermos.dispose();
    _tapPrivacidade.dispose();
    super.dispose();
  }

  void _mostrarErro(String mensagem) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(mensagem),
        backgroundColor: context.plannerColors.error.withValues(alpha: 0.9),
      ),
    );
  }

  Future<void> _abrirLinkDoSite(String rota) async {
    final uri = Uri.parse('${AppConfig.siteUrl}$rota');
    final abriu = await launchUrl(uri, mode: LaunchMode.externalApplication);
    if (!abriu) _mostrarErro('Não foi possível abrir $uri');
  }

  Future<void> _criarConta() async {
    final formOk = _formKey.currentState?.validate() ?? false;
    if (!_aceitouTermos) {
      setState(() => _erroTermos = true);
      return;
    }
    if (!formOk) return;
    FocusScope.of(context).unfocus();

    setState(() => _carregando = true);
    final erro = await ref
        .read(authProvider.notifier)
        .signup(
          _nomeController.text,
          _emailController.text,
          _senhaController.text,
        );
    if (!mounted) return;
    setState(() => _carregando = false);
    if (erro != null) _mostrarErro(erro);
    // Sucesso: o redirect do router leva para o app.
  }

  Future<void> _cadastrarComGoogle() async {
    if (!_aceitouTermos) {
      setState(() => _erroTermos = true);
      return;
    }
    // Mesmo fluxo OAuth do login: abre o navegador e o retorno chega via
    // deep link (onAuthStateChange registra o usuário novo no banco).
    final erro = await ref.read(authProvider.notifier).loginComGoogle();
    if (erro != null) _mostrarErro(erro);
  }

  @override
  Widget build(BuildContext context) {
    final textTheme = Theme.of(context).textTheme;

    return Scaffold(
      appBar: AppBar(
        leading: BackButton(
          onPressed: () {
            if (context.canPop()) {
              context.pop();
            } else {
              context.go('/login');
            }
          },
        ),
      ),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 16),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Form(
                key: _formKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const PlannerIntro(
                      title: 'Criar conta',
                      description:
                          'Acompanhe seu fluxograma e receba alertas de vagas.',
                      icon: Icons.person_add_alt_outlined,
                    ),
                    const SizedBox(height: 28),
                    TextFormField(
                      controller: _nomeController,
                      textCapitalization: TextCapitalization.words,
                      autofillHints: const [AutofillHints.name],
                      decoration: const InputDecoration(
                        hintText: 'Nome completo',
                        prefixIcon: Icon(Icons.person_outline),
                      ),
                      validator: (v) {
                        final nome = v?.trim() ?? '';
                        if (nome.isEmpty) return 'Informe seu nome';
                        if (nome.length < 3) {
                          return 'Nome deve ter pelo menos 3 caracteres';
                        }
                        if (nome.split(RegExp(r'\s+')).length < 2) {
                          return 'Insira nome e sobrenome';
                        }
                        return null;
                      },
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _emailController,
                      keyboardType: TextInputType.emailAddress,
                      autofillHints: const [AutofillHints.email],
                      decoration: const InputDecoration(
                        hintText: 'Email',
                        prefixIcon: Icon(Icons.mail_outline),
                      ),
                      validator: (v) {
                        final email = v?.trim() ?? '';
                        if (email.isEmpty) return 'Informe seu email';
                        final partes = email.split('@');
                        if (partes.length != 2 ||
                            partes[0].isEmpty ||
                            partes[1].isEmpty ||
                            !partes[1].contains('.') ||
                            partes[1].startsWith('.') ||
                            partes[1].endsWith('.')) {
                          return 'Inclua um domínio válido após o "@" '
                              '(ex: gmail.com)';
                        }
                        return null;
                      },
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _senhaController,
                      obscureText: !_senhaVisivel,
                      autofillHints: const [AutofillHints.newPassword],
                      // setState para o checklist reagir a cada tecla.
                      onChanged: (_) => setState(() {}),
                      decoration: InputDecoration(
                        hintText: 'Senha',
                        prefixIcon: const Icon(Icons.lock_outline),
                        suffixIcon: IconButton(
                          icon: Icon(
                            _senhaVisivel
                                ? Icons.visibility_off_outlined
                                : Icons.visibility_outlined,
                          ),
                          onPressed: () =>
                              setState(() => _senhaVisivel = !_senhaVisivel),
                        ),
                      ),
                      validator: (v) => (v == null || v.length < 8)
                          ? 'A senha deve ter pelo menos 8 caracteres'
                          : null,
                    ),
                    const SizedBox(height: 12),
                    _ChecklistSenha(senha: _senhaController.text),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _confirmarSenhaController,
                      obscureText: !_confirmacaoVisivel,
                      autofillHints: const [AutofillHints.newPassword],
                      onFieldSubmitted: (_) => _criarConta(),
                      decoration: InputDecoration(
                        hintText: 'Confirmar senha',
                        prefixIcon: const Icon(Icons.lock_outline),
                        suffixIcon: IconButton(
                          icon: Icon(
                            _confirmacaoVisivel
                                ? Icons.visibility_off_outlined
                                : Icons.visibility_outlined,
                          ),
                          onPressed: () => setState(
                            () => _confirmacaoVisivel = !_confirmacaoVisivel,
                          ),
                        ),
                      ),
                      validator: (v) {
                        if (v == null || v.isEmpty) {
                          return 'Confirme sua senha';
                        }
                        if (v != _senhaController.text) {
                          return 'As senhas não coincidem';
                        }
                        return null;
                      },
                    ),
                    const SizedBox(height: 16),
                    _buildAceiteTermos(textTheme),
                    const SizedBox(height: 16),
                    ElevatedButton(
                      onPressed: _carregando ? null : _criarConta,
                      child: _carregando
                          ? const SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: Colors.white,
                              ),
                            )
                          : const Text('Criar conta'),
                    ),
                    const SizedBox(height: 12),
                    OutlinedButton.icon(
                      onPressed: _carregando ? null : _cadastrarComGoogle,
                      icon: Image.asset(
                        'assets/images/google_logo.png',
                        width: 20,
                        height: 20,
                      ),
                      label: const Text('Cadastrar com Google'),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildAceiteTermos(TextTheme textTheme) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(
              width: 32,
              height: 32,
              child: Checkbox(
                value: _aceitouTermos,
                isError: _erroTermos,
                onChanged: (v) => setState(() {
                  _aceitouTermos = v ?? false;
                  if (_aceitouTermos) _erroTermos = false;
                }),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: GestureDetector(
                onTap: () => setState(() {
                  _aceitouTermos = !_aceitouTermos;
                  if (_aceitouTermos) _erroTermos = false;
                }),
                child: Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text.rich(
                    TextSpan(
                      style: textTheme.bodySmall?.copyWith(
                        color: context.plannerColors.onSurfaceVariant,
                        height: 1.4,
                      ),
                      children: [
                        const TextSpan(text: 'Li e aceito os '),
                        TextSpan(
                          text: 'Termos de Uso',
                          style: TextStyle(
                            color: context.plannerColors.tertiary,
                            decoration: TextDecoration.underline,
                          ),
                          recognizer: _tapTermos,
                        ),
                        const TextSpan(text: ' e a '),
                        TextSpan(
                          text: 'Política de Privacidade',
                          style: TextStyle(
                            color: context.plannerColors.tertiary,
                            decoration: TextDecoration.underline,
                          ),
                          recognizer: _tapPrivacidade,
                        ),
                        const TextSpan(text: '.'),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
        if (_erroTermos)
          Padding(
            padding: const EdgeInsets.only(left: 40, top: 4),
            child: Text(
              'Você deve aceitar os Termos de Uso e a Política de Privacidade',
              style: textTheme.bodySmall?.copyWith(
                color: context.plannerColors.error,
              ),
            ),
          ),
      ],
    );
  }
}

/// Checklist em tempo real dos requisitos de força da senha.
class _ChecklistSenha extends StatelessWidget {
  final String senha;

  const _ChecklistSenha({required this.senha});

  @override
  Widget build(BuildContext context) {
    final textTheme = Theme.of(context).textTheme;

    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: context.plannerColors.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: context.plannerColors.outlineVariant),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (final requisito in _requisitosSenha)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 2),
              child: Row(
                children: [
                  Icon(
                    requisito.atende(senha)
                        ? Icons.check_circle
                        : Icons.radio_button_unchecked,
                    size: 16,
                    color: requisito.atende(senha)
                        ? Colors.green
                        : context.plannerColors.onSurfaceVariant,
                  ),
                  const SizedBox(width: 8),
                  Text(
                    requisito.label,
                    style: textTheme.bodySmall?.copyWith(
                      color: requisito.atende(senha)
                          ? context.plannerColors.onSurface
                          : context.plannerColors.onSurfaceVariant,
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}
