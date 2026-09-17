/// Configuração de ambiente do app.
///
/// Todos os valores podem ser sobrescritos em build/run com `--dart-define`:
/// ```
/// flutter run --dart-define=API_URL=http://localhost:3333
/// ```
/// Os defaults apontam para produção. A anon key do Supabase é pública por
/// definição (RLS protege os dados), então é seguro mantê-la hardcoded.
class AppConfig {
  AppConfig._();

  /// URL do projeto Supabase.
  static const String supabaseUrl = String.fromEnvironment(
    'SUPABASE_URL',
    defaultValue: 'https://lijmhbstgdinsukovyfl.supabase.co',
  );

  /// Chave pública (publishable) do Supabase.
  ///
  /// Formato novo `sb_publishable_...` — as legacy API keys (JWT `anon`/
  /// `service_role`) foram desabilitadas no projeto em 2026-09-04 e não
  /// funcionam mais.
  static const String supabaseAnonKey = String.fromEnvironment(
    'SUPABASE_ANON_KEY',
    defaultValue: 'sb_publishable_ACojo7j__XFR-PtxRwmBDQ_FsG7Jouy',
  );

  /// URL base da API Express (backend do assistente/planejamento).
  ///
  /// O domínio de produção é `api-nofluxo.crianex.com` — o mesmo que o site
  /// usa. Atenção: `no-fluxo.com` aparece em docs antigas do repo mas NÃO
  /// existe (o DNS não resolve); o frontend em produção é
  /// `no-fluxo.crianex.com`.
  ///
  /// Em dev local use `--dart-define=API_URL=http://localhost:3333`
  /// (no emulador Android, `http://10.0.2.2:3333`).
  static const String apiUrl = String.fromEnvironment(
    'API_URL',
    defaultValue: 'https://api-nofluxo.crianex.com',
  );

  /// Site (frontend Svelte) em produção — usado nos links que mandam o aluno
  /// para funcionalidades que ainda não existem no app.
  static const String siteUrl = String.fromEnvironment(
    'SITE_URL',
    defaultValue: 'https://no-fluxo.crianex.com',
  );

  /// Host do site sem esquema, para exibir em textos ("use o site X").
  static String get siteHost => Uri.parse(siteUrl).host;

  /// Contas de teste do modo dev (painel na tela de login, só em debug).
  ///
  /// As credenciais NÃO vivem no código (repo público): ficam no
  /// `dev.env.json` gitignorado, carregado com
  /// `flutter run --dart-define-from-file=dev.env.json`.
  /// Sem elas o painel ainda funciona com e-mail/senha digitados (lembrados).
  static const String devAlunoEmail = String.fromEnvironment('DEV_ALUNO_EMAIL');
  static const String devAlunoSenha = String.fromEnvironment('DEV_ALUNO_SENHA');
  static const String devAdminEmail = String.fromEnvironment('DEV_ADMIN_EMAIL');
  static const String devAdminSenha = String.fromEnvironment('DEV_ADMIN_SENHA');
}
