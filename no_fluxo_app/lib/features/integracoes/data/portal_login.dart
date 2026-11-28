import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:html/dom.dart';
import 'package:html/parser.dart' as html;
import 'package:http/http.dart' as http;
import 'package:http/io_client.dart';

import 'academic_record.dart';
import 'portal_credentials.dart';

part 'portal_reader.dart';
part 'sigaa_attendance.dart';

enum PortalLoginResult {
  authenticated,
  rejected,
  needsInteraction,
  unexpectedPage,
  unavailable,
  timedOut,
  cancelled,
  localError,
}

final portalLoginProvider = Provider<PortalLogin Function()>(
  (_) => PortalLogin.new,
);

/// A single provider's in-memory session. Created separately for each app profile.
class PortalSession {
  PortalSession(this.portal);

  final AcademicPortal portal;
  _PortalCookies? _cookies;
  bool _inUse = false;
  int _revision = 0;

  void clear() {
    _cookies = null;
    _revision++;
  }
}

/// A bounded portal check that can reuse the profile's authenticated session.
class PortalLogin {
  PortalLogin({http.Client? client})
    : _client =
          client ??
          IOClient(
            HttpClient()..connectionTimeout = const Duration(seconds: 7),
          );

  final http.Client _client;
  bool _cancelled = false;
  bool _started = false;

  // SIGAA can take longer to render the student portal after the CAS return.
  static const _sigaaTimeout = Duration(seconds: 60);
  static const _aprenderTimeout = Duration(seconds: 18);
  static const _sigaaService = 'https://sig.unb.br/sigaa/login/cas';
  static const _sigaaStudentPortal = '/sigaa/portais/discente/discente.jsf';
  static const _maxBodyBytes = 3 * 1024 * 1024;
  static const _redirects = {301, 302, 303, 307, 308};

  void cancel() {
    _cancelled = true;
    _client.close();
  }

  Future<PortalLoginResult> run(
    AcademicPortal portal,
    PortalCredentials credentials, {
    PortalSession? session,
  }) => _execute(portal, () async => credentials, session: session);

  Future<PortalReadResult> read(
    AcademicPortal portal,
    Future<PortalCredentials?> Function() credentials, {
    required PortalSession session,
  }) async {
    final groups = <AcademicKind, List<AcademicRecord>>{};
    final partial = <AcademicKind>{};
    final result = await _execute(
      portal,
      credentials,
      session: session,
      read: (cookies, page) async {
        final reader = _PortalReader(this, cookies, portal);
        if (portal == AcademicPortal.aprender3) {
          await reader.aprender(page, groups);
        } else {
          await reader.sigaa(page, groups, partial);
        }
      },
    );
    return PortalReadResult(
      result,
      Map.unmodifiable(groups),
      partial: Set.unmodifiable(partial),
    );
  }

  Future<PortalLoginResult> _execute(
    AcademicPortal portal,
    Future<PortalCredentials?> Function() credentials, {
    PortalSession? session,
    Future<void> Function(_PortalCookies, _Page)? read,
  }) async {
    if (_started || _cancelled || session?._inUse == true) {
      return PortalLoginResult.cancelled;
    }
    if (session != null && session.portal != portal) {
      return PortalLoginResult.localError;
    }
    _started = true;
    final revision = session?._revision;
    if (session != null) session._inUse = true;
    final previous = session?._cookies;
    final cookies = previous?.copy() ?? _PortalCookies();
    try {
      final timeout = switch (portal) {
        AcademicPortal.sigaa => _sigaaTimeout,
        AcademicPortal.aprender3 => _aprenderTimeout,
      };
      _Page? authenticatedPage;
      final result = await _run(
        portal,
        credentials,
        cookies,
        reuse: previous != null,
        onAuthenticated: (page) => authenticatedPage = page,
        onExpired: () {
          if (session != null && session._revision == revision) {
            session._cookies = null;
          }
        },
      ).timeout(timeout);
      if (!_cancelled &&
          session?._revision == revision &&
          result == PortalLoginResult.authenticated) {
        session?._cookies = cookies.copy(portalOnly: true);
        if (read != null && authenticatedPage != null) {
          try {
            await read(cookies, authenticatedPage!).timeout(
              Duration(seconds: portal == AcademicPortal.sigaa ? 75 : 45),
              onTimeout: cancel,
            );
            if (!_cancelled && session?._revision == revision) {
              session?._cookies = cookies.copy(portalOnly: true);
            }
          } catch (_) {
            // Return the groups confirmed before the source failed.
          }
        }
      }
      return result;
    } on _PortalFailure catch (failure) {
      return _cancelled ? PortalLoginResult.cancelled : failure.result;
    } on TimeoutException {
      _cancelled = true;
      return PortalLoginResult.timedOut;
    } on Exception {
      // Do not send raw URLs, cookies or server errors to logs or diagnostics.
      return _cancelled
          ? PortalLoginResult.cancelled
          : PortalLoginResult.unavailable;
    } finally {
      if (session != null) session._inUse = false;
      _client.close();
    }
  }

  Future<PortalLoginResult> _run(
    AcademicPortal portal,
    Future<PortalCredentials?> Function() credentials,
    _PortalCookies cookies, {
    required bool reuse,
    required void Function(_Page) onAuthenticated,
    required void Function() onExpired,
  }) async {
    if (reuse) {
      final check = await _checkSession(portal, cookies, onAuthenticated);
      if (check != null) return check;
      onExpired();
      cookies.clear();
    }
    final saved = await credentials();
    if (saved == null) return PortalLoginResult.localError;
    return _login(portal, saved, cookies, onAuthenticated);
  }

  /// Null means that the portal explicitly asked the student to sign in again.
  Future<PortalLoginResult?> _checkSession(
    AcademicPortal portal,
    _PortalCookies cookies,
    void Function(_Page) onAuthenticated,
  ) async {
    final dashboard = switch (portal) {
      AcademicPortal.sigaa => Uri.https('sigaa.unb.br', _sigaaStudentPortal),
      AcademicPortal.aprender3 => Uri.https(portal.signInHost, '/my/'),
    };
    if (cookies.header(dashboard) == null) return null;
    final _Page page;
    try {
      page = await _page(portal, cookies, dashboard, checkingSession: true);
    } on _SessionExpired {
      return null;
    }
    if (_challenge(page)) return PortalLoginResult.needsInteraction;
    if (_authenticated(portal, page)) {
      onAuthenticated(page);
      return PortalLoginResult.authenticated;
    }
    if (portal == AcademicPortal.aprender3 &&
        page.uri.path == '/' &&
        page.document.body?.classes.contains('notloggedin') == true) {
      return null;
    }
    return PortalLoginResult.unexpectedPage;
  }

  Future<PortalLoginResult> _login(
    AcademicPortal portal,
    PortalCredentials credentials,
    _PortalCookies cookies,
    void Function(_Page) onAuthenticated,
  ) async {
    final entry = switch (portal) {
      AcademicPortal.sigaa => Uri.https(
        portal.signInHost,
        '/sso-server/login',
        {'service': _sigaaService},
      ),
      AcademicPortal.aprender3 => Uri.https(
        portal.signInHost,
        '/login/index.php',
      ),
    };
    final login = await _page(portal, cookies, entry);
    if (_challenge(login)) return PortalLoginResult.needsInteraction;
    final cas = portal == AcademicPortal.sigaa;
    final form = login.document.querySelector(
      cas ? 'form#login-form' : 'form#login',
    );
    final action = form?.attributes['action'];
    if (form == null ||
        action == null ||
        form.attributes['method']?.toLowerCase() != 'post' ||
        form.querySelector('input[name="username"]') == null ||
        form.querySelector('input[name="password"][type="password"]') == null) {
      return PortalLoginResult.unexpectedPage;
    }

    final target = login.uri.resolve(action);
    if (!_validFormTarget(portal, login.uri) ||
        !_validFormTarget(portal, target)) {
      return PortalLoginResult.unexpectedPage;
    }
    final fields = <String, String>{};
    for (final name in cas ? ['lt', 'execution', '_eventId'] : ['logintoken']) {
      final value = form
          .querySelector('input[type="hidden"][name="$name"]')
          ?.attributes['value'];
      if (value == null || value.isEmpty || value.length > 32768) {
        return PortalLoginResult.unexpectedPage;
      }
      fields[name] = value;
    }
    fields['username'] = credentials.username;
    fields['password'] = credentials.password;
    final result = await _page(
      portal,
      cookies,
      target,
      fields: fields,
      from: login.uri,
    );
    if (_challenge(result)) return PortalLoginResult.needsInteraction;
    if (_authenticated(portal, result)) {
      onAuthenticated(result);
      return PortalLoginResult.authenticated;
    }

    if (result.document.querySelector(cas ? 'form#login-form' : 'form#login') !=
        null) {
      if (_rejected(portal, result.document)) return PortalLoginResult.rejected;
      return PortalLoginResult.unexpectedPage;
    }

    final protectedPage = switch (portal) {
      AcademicPortal.sigaa when _isSigaaHost(result.uri) => result.uri.resolve(
        '/sigaa/portais/discente/discente.jsf',
      ),
      AcademicPortal.aprender3 when result.uri.path != '/my/' => Uri.https(
        portal.signInHost,
        '/my/',
      ),
      _ => null,
    };
    if (protectedPage != null && protectedPage != result.uri) {
      // Both portals can redirect to an intermediate page after sign-in.
      // Verify the same cookies at the protected student dashboard.
      final protected = await _page(portal, cookies, protectedPage);
      if (_challenge(protected)) return PortalLoginResult.needsInteraction;
      if (_authenticated(portal, protected)) {
        onAuthenticated(protected);
        return PortalLoginResult.authenticated;
      }
    }
    return PortalLoginResult.unexpectedPage;
  }

  Future<_Page> _page(
    AcademicPortal portal,
    _PortalCookies cookies,
    Uri uri, {
    Map<String, String>? fields,
    Uri? from,
    bool checkingSession = false,
  }) async {
    for (var hop = 0; hop < 8; hop++) {
      if (_cancelled) throw const _PortalFailure(PortalLoginResult.cancelled);
      if (!_allowed(portal, uri)) {
        throw const _PortalFailure(PortalLoginResult.unexpectedPage);
      }
      if (checkingSession &&
          ((portal == AcademicPortal.sigaa && _validFormTarget(portal, uri)) ||
              (portal == AcademicPortal.aprender3 &&
                  uri.path == '/login/index.php'))) {
        throw const _SessionExpired();
      }
      final request = http.Request(fields == null ? 'GET' : 'POST', uri)
        ..followRedirects = false;
      request.headers['accept'] = 'text/html,application/xhtml+xml';
      final cookie = cookies.header(uri);
      if (cookie != null) request.headers['cookie'] = cookie;
      if (fields != null) {
        request.headers['origin'] = from!.origin;
        request.headers['referer'] = from.toString();
        request.bodyFields = fields;
      }
      final response = await _client.send(request);
      cookies.accept(
        uri,
        response.headersSplitValues['set-cookie'] ?? const [],
      );
      final status = response.statusCode;
      if (_redirects.contains(status)) {
        final location = response.headers['location'];
        // Never forward a password on 307/308. Normal CAS and Moodle returns
        // switch to GET, so subsequent hops carry only their own cookies.
        if (location == null ||
            (fields != null && (status == 307 || status == 308))) {
          throw const _PortalFailure(PortalLoginResult.unexpectedPage);
        }
        await _body(response);
        uri = uri.resolve(location);
        fields = null;
        continue;
      }
      if (status == 401 || status == 403) {
        throw const _PortalFailure(PortalLoginResult.needsInteraction);
      }
      if (status != 200) {
        throw const _PortalFailure(PortalLoginResult.unavailable);
      }
      final contentType = response.headers['content-type']?.toLowerCase();
      if (contentType == null || !contentType.startsWith('text/html')) {
        throw const _PortalFailure(PortalLoginResult.unexpectedPage);
      }
      final bytes = await _body(response);
      final text =
          contentType.contains('iso-8859-1') ||
              contentType.contains('windows-1252')
          ? latin1.decode(bytes)
          : utf8.decode(bytes, allowMalformed: true);
      return _Page(uri, html.parse(text));
    }
    throw const _PortalFailure(PortalLoginResult.unexpectedPage);
  }

  Future<List<int>> _body(http.StreamedResponse response) async {
    final bytes = <int>[];
    await for (final chunk in response.stream) {
      if (bytes.length + chunk.length > _maxBodyBytes) {
        throw const _PortalFailure(PortalLoginResult.unexpectedPage);
      }
      bytes.addAll(chunk);
    }
    return bytes;
  }

  bool _allowed(AcademicPortal portal, Uri uri) {
    if (uri.scheme != 'https' || uri.port != 443 || uri.userInfo.isNotEmpty) {
      return false;
    }
    return switch (portal) {
      AcademicPortal.aprender3 => uri.host == 'aprender3.unb.br',
      AcademicPortal.sigaa => switch (uri.host) {
        'sigaa.unb.br' || 'sig.unb.br' => uri.path.startsWith('/sigaa/'),
        'autenticacao.unb.br' => uri.path.startsWith('/sso-server/'),
        _ => false,
      },
    };
  }

  bool _validFormTarget(AcademicPortal portal, Uri uri) {
    if (!_allowed(portal, uri) ||
        uri.host != portal.signInHost ||
        uri.hasFragment) {
      return false;
    }
    if (portal == AcademicPortal.aprender3) {
      return uri.path == '/login/index.php' && !uri.hasQuery;
    }
    final service = uri.queryParametersAll['service'];
    return RegExp(
          r'^/sso-server/login(?:;jsessionid=[A-Za-z0-9.-]+)?$',
        ).hasMatch(uri.path) &&
        service?.length == 1 &&
        service!.single == _sigaaService;
  }

  bool _rejected(AcademicPortal portal, Document document) {
    if (portal == AcademicPortal.sigaa) {
      return RegExp(
        r'credenciais inv|invalid credentials|usuário ou senha inv|senha incorreta',
      ).hasMatch((document.body?.text ?? '').toLowerCase());
    }
    final error =
        document.querySelector('#loginerrormessage, .loginerrors')?.text ??
        document.body?.text ??
        '';
    return RegExp(
      r'login inv|invalid login|(?:usuário|senha).{0,50}(?:inválid|incorret|errad)',
    ).hasMatch(error.toLowerCase().replaceAll(RegExp(r'\s+'), ' '));
  }

  bool _challenge(_Page page) {
    final path = page.uri.path.toLowerCase();
    return path.contains('mfa') ||
        path.contains('changepassword') ||
        path.contains('change_password') ||
        path.contains('selecionarvinculo') ||
        page.document.querySelector(
              'input[autocomplete="one-time-code"], input[name="otp"], '
              'input[name="totp"], input[name="g-recaptcha-response"], '
              'input[name="cf-turnstile-response"], .g-recaptcha, '
              '.cf-turnstile, #challenge-form, form[action*="change_password"]',
            ) !=
            null;
  }

  bool _isSigaaHost(Uri uri) =>
      uri.host == 'sig.unb.br' || uri.host == 'sigaa.unb.br';

  bool _authenticated(AcademicPortal portal, _Page page) {
    final doc = page.document;
    final path = page.uri.path;
    return switch (portal) {
      AcademicPortal.aprender3 =>
        (path.startsWith('/my/') || path == '/') &&
            doc.body?.classes.contains('notloggedin') == false &&
            doc.querySelector('a[href*="/login/logout.php"]') != null,
      AcademicPortal.sigaa =>
        _isSigaaHost(page.uri) &&
            (path.startsWith('/sigaa/portais/') ||
                path == '/sigaa/telaPrincipal.jsf' ||
                path == '/sigaa/verMenuPrincipal.do') &&
            _hasSigaaLogout(doc, path),
    };
  }

  bool _hasSigaaLogout(Document doc, String path) {
    final logout = doc.querySelector(
      'a[href*="logoff.do"], form[action*="logoff.do"], '
      'a[onclick*="logoff"], a[href*="/logout"]',
    );
    if (logout != null) return true;
    // The protected UnB student page can render Sair as a control whose
    // action is not an explicit logout URL. Anonymous visits redirect to CAS.
    return path == _sigaaStudentPortal &&
        doc.querySelector('form#login-form') == null &&
        doc
            .querySelectorAll('a, button')
            .any((control) => control.text.trim().toLowerCase() == 'sair');
  }
}

class _SessionExpired implements Exception {
  const _SessionExpired();
}

class _PortalFailure implements Exception {
  const _PortalFailure(this.result);
  final PortalLoginResult result;
}

class _Page {
  const _Page(this.uri, this.document);
  final Uri uri;
  final Document document;
}

/// Cookies follow RFC host/path boundaries within the portal's approved hosts.
/// No persistent or device-wide cookie manager is used.
class _PortalCookies {
  final _entries =
      <
        (String, String, String),
        ({Cookie cookie, bool hostOnly, String issuer, DateTime? expiresAt})
      >{};

  _PortalCookies copy({bool portalOnly = false}) {
    final result = _PortalCookies();
    for (final entry in _entries.entries) {
      if (!portalOnly || entry.value.issuer != 'autenticacao.unb.br') {
        result._entries[entry.key] = entry.value;
      }
    }
    return result;
  }

  void clear() => _entries.clear();

  void accept(Uri origin, List<String> values) {
    for (final value in values) {
      final cookie = Cookie.fromSetCookieValue(value);
      final hostOnly = cookie.domain == null || cookie.domain!.isEmpty;
      final domain = hostOnly
          ? origin.host
          : cookie.domain!.toLowerCase().replaceFirst(RegExp(r'^\.'), '');
      if (domain != origin.host &&
          !(domain == 'unb.br' && origin.host.endsWith('.unb.br'))) {
        continue;
      }
      final slash = origin.path.lastIndexOf('/');
      final path = cookie.path?.startsWith('/') == true
          ? cookie.path!
          : slash <= 0
          ? '/'
          : origin.path.substring(0, slash);
      final key = (domain, path, cookie.name);
      final now = DateTime.now();
      final seconds = cookie.maxAge;
      final expiry = seconds == null
          ? cookie.expires
          : now.add(Duration(seconds: seconds.clamp(0, 34560000)));
      if (expiry != null && !expiry.isAfter(now)) {
        _entries.remove(key);
      } else {
        _entries[key] = (
          cookie: cookie,
          hostOnly: hostOnly,
          issuer: origin.host,
          expiresAt: expiry,
        );
      }
    }
  }

  String? header(Uri uri) {
    final now = DateTime.now();
    final matches = _entries.entries.where((entry) {
      final (domain, path, _) = entry.key;
      return (entry.value.expiresAt?.isAfter(now) ?? true) &&
          (uri.host == domain ||
              (!entry.value.hostOnly && uri.host.endsWith('.$domain'))) &&
          (uri.path == path ||
              uri.path.startsWith(path.endsWith('/') ? path : '$path/'));
    }).toList()..sort((a, b) => b.key.$2.length.compareTo(a.key.$2.length));
    if (matches.isEmpty) return null;
    return matches
        .map((entry) {
          final cookie = entry.value.cookie;
          return '${cookie.name}=${cookie.value}';
        })
        .join('; ');
  }
}
