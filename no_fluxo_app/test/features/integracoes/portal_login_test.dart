import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'package:no_fluxo_app/features/integracoes/data/portal_credentials.dart';
import 'package:no_fluxo_app/features/integracoes/data/portal_login.dart';

const credentials = PortalCredentials(
  username: 'demo student',
  password: 'p+ a&=ss%/ç ',
);
const aprenderUrl = 'https://aprender3.unb.br/login/index.php';
const sigaaService = 'https://sig.unb.br/sigaa/login/cas';
final casUrl = Uri.https('autenticacao.unb.br', '/sso-server/login', {
  'service': sigaaService,
}).toString();

String aprenderForm({String action = aprenderUrl, String after = ''}) =>
    '''
<form id="login" method="post" action="$action">
  <input type="hidden" name="logintoken" value="one-use-token">
  <input name="username">
  <input name="password" type="password">
</form>$after
''';

http.Response page(String html, {String? cookie, int status = 200}) =>
    http.Response(
      html,
      status,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'set-cookie': ?cookie,
      },
    );

http.Response redirect(String location, {String? cookie, int status = 302}) =>
    http.Response(
      '',
      status,
      headers: {'location': location, 'set-cookie': ?cookie},
    );

void main() {
  test(
    'Aprender3 submits the login token and checks the signed-in page',
    () async {
      final requests = <http.Request>[];
      final probe = PortalLogin(
        client: MockClient((request) async {
          requests.add(request);
          if (requests.length == 1) {
            return page(
              aprenderForm(),
              cookie: 'MoodleSession=one; Path=/; Secure',
            );
          }
          if (requests.length == 2) {
            expect(request.headers['cookie'], 'MoodleSession=one');
            expect(request.bodyFields, {
              'logintoken': 'one-use-token',
              'username': credentials.username,
              'password': credentials.password,
            });
            return redirect(
              '/my/',
              cookie: 'MoodleSession=two; Path=/; Secure',
            );
          }
          expect(request.url.path, '/my/');
          expect(request.headers['cookie'], 'MoodleSession=two');
          return page(
            '<body class="loggedin"><a href="/login/logout.php?sesskey=example">Sair</a></body>',
          );
        }),
      );

      expect(
        await probe.run(AcademicPortal.aprender3, credentials),
        PortalLoginResult.authenticated,
      );
      expect(requests.map((r) => r.method), ['GET', 'POST', 'GET']);
      expect(requests.last.body, '');
    },
  );

  testWidgets('SIGAA waits for a slow CAS return and scopes its cookies', (
    tester,
  ) async {
    final seen = <http.Request>[];
    final probe = PortalLogin(
      client: MockClient((request) async {
        seen.add(request);
        switch (seen.length) {
          case 1:
            expectSync(request.url.toString(), casUrl);
            return page(
              '<form id="login-form" method="post" action="/sso-server/login;jsessionid=TEST?service=${Uri.encodeComponent(sigaaService)}">'
              '<input name="username"><input name="password" type="password">'
              '<input type="hidden" name="lt" value="LT-demo">'
              '<input type="hidden" name="execution" value="e1s1">'
              '<input type="hidden" name="_eventId" value="submit"></form>',
              cookie: 'JSESSIONID=cas; Path=/sso-server; Secure',
            );
          case 2:
            expectSync(request.url.host, 'autenticacao.unb.br');
            expectSync(request.headers['cookie'], 'JSESSIONID=cas');
            expectSync(request.bodyFields, {
              'lt': 'LT-demo',
              'execution': 'e1s1',
              '_eventId': 'submit',
              'username': credentials.username,
              'password': credentials.password,
            });
            return redirect('$sigaaService?ticket=ST-demo', status: 303);
          case 3:
            expectSync(request.url.host, 'sig.unb.br');
            expectSync(request.headers['cookie'], isNull);
            await Future<void>.delayed(const Duration(seconds: 35));
            return redirect(
              '/sigaa/menu.jsf',
              cookie: 'JSESSIONID=sigaa; Path=/sigaa; Secure',
            );
          case 4:
            expectSync(request.url.path, '/sigaa/menu.jsf');
            return page('<main>Menu <a href="#">SAIR</a></main>');
          default:
            expectSync(
              request.url.path,
              '/sigaa/portais/discente/discente.jsf',
            );
            expectSync(request.headers['cookie'], 'JSESSIONID=sigaa');
            return page('<button type="button">SAIR</button>');
        }
      }),
    );

    PortalLoginResult? result;
    unawaited(
      probe
          .run(AcademicPortal.sigaa, credentials)
          .then((value) => result = value),
    );
    await tester.pump();
    expect(seen.map((r) => r.method), ['GET', 'POST', 'GET']);
    await tester.pump(const Duration(seconds: 20));
    expect(result, isNull);
    await tester.pump(const Duration(seconds: 15));
    expect(result, PortalLoginResult.authenticated);
    expect(seen.map((r) => r.method), ['GET', 'POST', 'GET', 'GET', 'GET']);
  });

  testWidgets('slow responses only get the budget for their portal', (
    tester,
  ) async {
    for (final (portal, seconds) in [
      (AcademicPortal.sigaa, 60),
      (AcademicPortal.aprender3, 18),
    ]) {
      final response = Completer<http.Response>();
      final methods = <String>[];
      final probe = PortalLogin(
        client: MockClient((request) {
          methods.add(request.method);
          return response.future;
        }),
      );
      PortalLoginResult? result;
      unawaited(probe.run(portal, credentials).then((value) => result = value));
      await tester.pump(const Duration(seconds: 1));
      await tester.pump(Duration(seconds: seconds - 2));
      expect(result, isNull);
      await tester.pump(const Duration(seconds: 1));
      expect(result, PortalLoginResult.timedOut);
      response.complete(page(aprenderForm()));
      await tester.pump();
      expect(methods, ['GET']);
    }
  });

  test(
    'reuses the SIGAA service session without consulting CAS again',
    () async {
      final session = PortalSession(AcademicPortal.sigaa);
      const student = '/sigaa/portais/discente/discente.jsf';
      final initial = PortalLogin(
        client: MockClient((request) async {
          if (request.method == 'POST') {
            return redirect('$sigaaService?ticket=ST-fixture');
          }
          if (request.url.host == 'autenticacao.unb.br') {
            return page(
              '<form id="login-form" method="post" action="$casUrl">'
              '<input name="username"><input name="password" type="password">'
              '<input type="hidden" name="lt" value="LT-demo">'
              '<input type="hidden" name="execution" value="e1s1">'
              '<input type="hidden" name="_eventId" value="submit"></form>',
              cookie: 'JSESSIONID=sso; Domain=.unb.br; Path=/; Secure',
            );
          }
          return request.url.path == student
              ? page(
                  '<button>SAIR</button>',
                  cookie: 'JSESSIONID=portal; Path=/sigaa; Secure',
                )
              : redirect('https://sigaa.unb.br$student');
        }),
      );
      expect(
        await initial.run(AcademicPortal.sigaa, credentials, session: session),
        PortalLoginResult.authenticated,
      );

      final followUp = <http.Request>[];
      final repeat = PortalLogin(
        client: MockClient((request) async {
          followUp.add(request);
          return page('<button>SAIR</button>');
        }),
      );
      expect(
        await repeat.run(AcademicPortal.sigaa, credentials, session: session),
        PortalLoginResult.authenticated,
      );
      expect(followUp, hasLength(1));
      expect(followUp.single.method, 'GET');
      expect(followUp.single.url.path, student);
      expect(followUp.single.headers['cookie'], 'JSESSIONID=portal');
    },
  );

  test(
    'retains Aprender3 cookies, signs in once after expiry and clears on disconnect',
    () async {
      final session = PortalSession(AcademicPortal.aprender3);
      var signIns = 0;
      Future<PortalLoginResult> check({
        bool expired = false,
        bool unavailable = false,
      }) {
        var portalCalls = 0;
        final probe = PortalLogin(
          client: MockClient((request) async {
            if (request.method == 'POST') {
              signIns++;
              return redirect(
                '/my/',
                cookie: 'MoodleSession=valid; Path=/; Secure',
              );
            }
            if (request.url.path == '/login/index.php') {
              return page(aprenderForm());
            }
            expect(request.url.path, '/my/');
            expect(request.headers['cookie'], 'MoodleSession=valid');
            if (unavailable) return http.Response('', 503);
            if (expired && portalCalls++ == 0) {
              return redirect('/login/index.php');
            }
            return page('<a href="/login/logout.php">Sair</a>');
          }),
        );
        return probe.run(
          AcademicPortal.aprender3,
          credentials,
          session: session,
        );
      }

      expect(await check(), PortalLoginResult.authenticated);
      expect(await check(), PortalLoginResult.authenticated);
      expect(await check(unavailable: true), PortalLoginResult.unavailable);
      expect(await check(), PortalLoginResult.authenticated);
      expect(signIns, 1);

      expect(await check(expired: true), PortalLoginResult.authenticated);
      expect(signIns, 2);
      session.clear();
      expect(await check(), PortalLoginResult.authenticated);
      expect(signIns, 3);
    },
  );

  test('untrusted form actions never receive a password', () async {
    for (final action in [
      'https://aprender3.unb.br.example.invalid/login/index.php',
      'https://aprender3.unb.br:9443/login/index.php',
      'http://aprender3.unb.br/login/index.php',
      'https://aprender3.unb.br/other.php',
    ]) {
      final seen = <String>[];
      final probe = PortalLogin(
        client: MockClient((request) async {
          seen.add(request.method);
          return page(aprenderForm(action: action));
        }),
      );
      expect(
        await probe.run(AcademicPortal.aprender3, credentials),
        PortalLoginResult.unexpectedPage,
      );
      expect(seen, ['GET']);
    }
  });

  test('a password POST is never forwarded through a 307 redirect', () async {
    final seen = <String>[];
    final probe = PortalLogin(
      client: MockClient((request) async {
        seen.add(request.method);
        return seen.length == 1
            ? page(aprenderForm())
            : redirect('https://aprender3.unb.br/my/', status: 307);
      }),
    );
    expect(
      await probe.run(AcademicPortal.aprender3, credentials),
      PortalLoginResult.unexpectedPage,
    );
    expect(seen, ['GET', 'POST']);
  });

  test('login rejection and challenge are distinct outcomes', () async {
    final rejected = PortalLogin(
      client: MockClient((request) async {
        return page(
          aprenderForm(
            after: request.method == 'POST'
                ? '<div>Login inválido, por favor tente novamente.</div>'
                : '',
          ),
        );
      }),
    );
    expect(
      await rejected.run(AcademicPortal.aprender3, credentials),
      PortalLoginResult.rejected,
    );
    var posts = 0;
    final challenge = PortalLogin(
      client: MockClient((request) async {
        if (request.method == 'POST') posts++;
        return page(aprenderForm(after: '<div class="g-recaptcha"></div>'));
      }),
    );
    expect(
      await challenge.run(AcademicPortal.aprender3, credentials),
      PortalLoginResult.needsInteraction,
    );
    expect(posts, 0);
  });

  test('Aprender3 verifies the dashboard after a nonstandard landing', () async {
    final visited = <String>[];
    final probe = PortalLogin(
      client: MockClient((request) async {
        visited.add(request.url.path);
        if (request.method == 'POST') {
          return redirect(
            '/course/index.php',
            cookie: 'MoodleSession=two; Path=/; Secure',
          );
        }
        if (request.url.path == '/login/index.php') return page(aprenderForm());
        if (request.url.path == '/my/') {
          expect(request.headers['cookie'], 'MoodleSession=two');
          return page(
            '<body class="loggedin"><a href="/login/logout.php">Sair</a></body>',
          );
        }
        return page('<main>Cursos</main>');
      }),
    );
    expect(
      await probe.run(AcademicPortal.aprender3, credentials),
      PortalLoginResult.authenticated,
    );
    expect(visited, [
      '/login/index.php',
      '/login/index.php',
      '/course/index.php',
      '/my/',
    ]);
  });

  test('Aprender3 recognizes the localized login error', () async {
    final probe = PortalLogin(
      client: MockClient((request) async {
        return page(
          aprenderForm(
            after: request.method == 'POST'
                ? '<a id="loginerrormessage">Nome de usuário ou senha errados. Tente outra vez.</a>'
                : '',
          ),
        );
      }),
    );
    expect(
      await probe.run(AcademicPortal.aprender3, credentials),
      PortalLoginResult.rejected,
    );
  });

  test('an anonymous landing page does not count as a login', () async {
    final probe = PortalLogin(
      client: MockClient((request) async {
        return switch (request.url.path) {
          '/login/index.php' =>
            request.method == 'GET' ? page(aprenderForm()) : redirect('/'),
          '/my/' => redirect('/'),
          _ => page(
            '<body class="notloggedin"><a href="/login/index.php">Entrar</a></body>',
          ),
        };
      }),
    );
    expect(
      await probe.run(AcademicPortal.aprender3, credentials),
      PortalLoginResult.unexpectedPage,
    );
  });
}
