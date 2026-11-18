import 'package:url_launcher/url_launcher.dart';

/// Public pages of the app on the NoFluxo site, linked from Conta (store
/// requirement: privacy policy, support and account deletion in the app).
abstract final class StudyLinks {
  static const _site = 'https://no-fluxo.crianex.com/estudos';
  static final terms = Uri.parse('https://no-fluxo.crianex.com/termos');
  static final accountPrivacy = Uri.parse(
    'https://no-fluxo.crianex.com/privacidade',
  );
  static final recovery = Uri.parse(
    'https://no-fluxo.crianex.com/password-recovery',
  );
  static final privacy = Uri.parse('$_site/privacidade');
  static final support = Uri.parse('$_site/suporte');

  /// Absolute, outside [_site] (which ends in /estudos): the deletion page is
  /// the site's own public /excluir-conta page (accounts are shared with the site).
  static final deletion = Uri.parse(
    'https://no-fluxo.crianex.com/excluir-conta',
  );
  static final rules = Uri.parse('$_site/regras');

  /// Contact published inside the app (store requirement: reachable moderation).
  static const contactAddress = 'contato@crianex.com';
  static final contact = Uri(scheme: 'mailto', path: contactAddress);

  /// Mail to the moderation about one comment. Built by hand: [Uri] would write
  /// spaces as `+`, which mail apps show literally.
  static Uri reportMail(String commentId) => Uri.parse(
    'mailto:$contactAddress?subject=${Uri.encodeComponent('Denúncia de comentário')}'
    '&body=${Uri.encodeComponent('Comentário: $commentId')}',
  );
}

/// Opens [uri] in the browser, outside the app. Replaced in tests.
Future<bool> Function(Uri uri) openExternal = (uri) =>
    launchUrl(uri, mode: LaunchMode.externalApplication);
