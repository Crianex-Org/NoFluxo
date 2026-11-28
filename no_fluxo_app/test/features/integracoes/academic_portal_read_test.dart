import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'package:no_fluxo_app/features/integracoes/data/academic_record.dart';
import 'package:no_fluxo_app/features/integracoes/data/portal_credentials.dart';
import 'package:no_fluxo_app/features/integracoes/data/portal_login.dart';
import 'package:no_fluxo_app/features/integracoes/data/unb_calendar.dart';

import 'portal_login_test.dart' show credentials, aprenderForm, page, redirect;

void main() {
  test(
    'Aprender3 imports timelines, modules, grades and class notices with one session',
    () async {
      const portal = AcademicPortal.aprender3;
      final session = PortalSession(portal);
      var passwordReads = 0;
      var submissions = 0;
      Future<PortalCredentials> load() async {
        passwordReads++;
        return credentials;
      }

      PortalLogin login() => PortalLogin(
        client: MockClient((request) async {
          final uri = request.url;
          final cookie = request.headers['cookie'];
          if (uri.path == '/login/index.php' && request.method == 'GET') {
            return page(aprenderForm());
          }
          if (uri.path == '/login/index.php') {
            submissions++;
            return redirect(
              '/my/',
              cookie: 'MoodleSession=student; Path=/; Secure',
            );
          }
          expect(cookie, 'MoodleSession=student');
          switch (uri.path) {
            case '/my/':
              return page(
                '<body class="loggedin"><script>M.cfg={"sesskey": "allowed"}</script>'
                '<a href="/login/logout.php">Sair</a></body>',
              );
            case '/lib/ajax/service.php':
              final input = (jsonDecode(request.body) as List).single as Map;
              expect(uri.queryParameters['sesskey'], 'allowed');
              final data = switch (input['methodname']) {
                'core_course_get_enrolled_courses_by_timeline_classification' =>
                  {
                    'courses': [
                      {'id': 3, 'fullname': 'Cálculo', 'shortname': 'CAL101'},
                    ],
                  },
                'core_calendar_get_action_events_by_timesort' => {
                  'events': [
                    {
                      'id': 4,
                      'name': 'Exercícios',
                      'timesort': 1795786200,
                      'course': {'fullname': 'Cálculo'},
                      'action': {
                        'url': '/mod/assign/view.php?id=7&sesskey=ignored',
                      },
                    },
                  ],
                },
                _ => throw StateError('unexpected Moodle action'),
              };
              return http.Response(
                jsonEncode([
                  {'error': false, 'data': data},
                ]),
                200,
                headers: {'content-type': 'application/json; charset=utf-8'},
              );
            case '/course/view.php':
              return page(
                '<li class="activity"><a class="aalink" href="/mod/forum/view.php?id=2">Avisos</a></li>'
                '<li class="activity"><a class="aalink" href="/mod/assign/view.php?id=7">Exercícios</a></li>',
              );
            case '/mod/forum/view.php':
              return page(
                '<table><tr data-region="discussion-list-item">'
                '<th class="topic"><a href="/mod/forum/discuss.php?d=9&amp;token=discard">Mudança de sala</a></th>'
                '<td class="author"><time data-timestamp="1795687200">26 nov.</time></td>'
                '<td><a href="/mod/forum/discuss.php?d=9#p99">27 nov.</a></td>'
                '</tr></table>',
              );
            case '/mod/assign/index.php':
              return page(
                '<table><tr><td>Seção</td>'
                '<td><a href="/mod/assign/view.php?id=7">Exercícios</a></td>'
                '<td><time datetime="2026-11-27T18:00:00Z">Prazo</time></td>'
                '<td>Enviado para avaliação</td></tr></table>',
              );
            case '/grade/report/user/index.php':
              return page(
                '<table class="user-grade"><tr id="grade1">'
                '<td class="column-itemname">Questão</td><td class="column-grade">0,00</td>'
                '</tr></table>',
              );
            default:
              throw StateError('unexpected Moodle page');
          }
        }),
      );

      final initial = await login().read(portal, load, session: session);
      expect(initial.login, PortalLoginResult.authenticated);
      expect(initial.groups[AcademicKind.deadline]!.single.complete, true);
      expect(initial.groups[AcademicKind.deadline]!.single.url!.query, 'id=7');
      expect(
        initial.groups[AcademicKind.announcement]!.single.title,
        'Mudança de sala',
      );
      expect(
        initial.groups[AcademicKind.announcement]!.single.url!.query,
        'd=9',
      );
      expect(
        initial.groups[AcademicKind.announcement]!.single.date,
        DateTime.fromMillisecondsSinceEpoch(1795687200000, isUtc: true),
      );
      expect(initial.groups[AcademicKind.grade]!.single.grade, '0,00');
      expect(initial.groups[AcademicKind.activity], hasLength(2));

      final next = await login().read(portal, load, session: session);
      expect(
        next.groups[AcademicKind.deadline]!.single.id,
        initial.groups[AcademicKind.deadline]!.single.id,
      );
      expect(passwordReads, 1);
      expect(submissions, 1);
    },
  );

  test('SIGAA parses only labelled personal rows and keeps published zero values', () async {
    const portal = AcademicPortal.sigaa;
    final session = PortalSession(portal);
    final reader = PortalLogin(
      client: MockClient((request) async {
        switch (request.url.path) {
          case '/sso-server/login':
            if (request.method == 'POST') {
              return redirect(
                'https://sigaa.unb.br/sigaa/login/cas?ticket=fixture',
              );
            }
            return page(
              '<form id="login-form" method="post" action="${request.url}">'
              '<input name="username"><input type="password" name="password">'
              '<input type="hidden" name="lt" value="fixture">'
              '<input type="hidden" name="execution" value="e1s1">'
              '<input type="hidden" name="_eventId" value="submit"></form>',
            );
          case '/sigaa/login/cas':
            return redirect(
              '/sigaa/portais/discente/discente.jsf',
              cookie: 'JSESSIONID=portal; Path=/sigaa; Secure',
            );
          case '/sigaa/portais/discente/discente.jsf':
            if (request.method == 'POST') {
              expect(request.bodyFields, {
                'javax.faces.ViewState': 'fixture-view',
                'jscook_action': 'menu_form_menu_discente_j_id22',
              });
              return page(
                '<table class="tabelaRelatorio"><caption>2026.2</caption>'
                '<thead><tr><th>Disciplina</th><th>Resultado</th><th>Faltas</th><th>Situação</th></tr></thead>'
                '<tbody><tr><td>MAT1001 Cálculo</td><td>0</td><td>0</td><td>CONCLUÍDO</td></tr>'
                '<tr><td>MAT1002 Álgebra</td><td>-</td><td>0</td><td>MATRICULADO</td></tr></tbody></table>',
              );
            }
            return page(
              '<a href="/sigaa/logoff.do">Sair</a>'
              '<form id="menu:form_menu_discente" method="post" action="/sigaa/portais/discente/discente.jsf">'
              '<input type="hidden" name="javax.faces.ViewState" value="fixture-view">'
              '</form><script>var items=[[null, "Consultar Minhas Notas", "menu_form_menu_discente_j_id22", "menu:form_menu_discente"]];</script>'
              '<table><thead><tr><th>Disciplina</th><th>Período</th><th>Turma</th><th>Local</th></tr></thead>'
              '<tbody><tr><td>MAT1001 Cálculo</td><td>2026.2</td><td>01</td><td>ICC</td></tr></tbody></table>',
            );
          case '/sigaa/consulta/minhasNotas.jsf':
            expect(request.headers['cookie'], 'JSESSIONID=portal');
            return page(
              '<table><thead><tr><th>Disciplina</th><th>Período</th><th>Menção</th><th>Faltas</th></tr></thead>'
              '<tbody><tr><td>MAT1001 Cálculo</td><td>2026.2</td><td>0</td><td>0</td></tr>'
              '<tr><td>MAT1002 Álgebra</td><td>2026.2</td><td>-</td><td></td></tr></tbody></table>',
            );
          default:
            throw StateError('unexpected SIGAA page');
        }
      }),
    );
    final data = await reader.read(
      portal,
      () async => credentials,
      session: session,
    );
    expect(data.groups[AcademicKind.enrolledClass]!.single.section, '01');
    expect(data.groups[AcademicKind.enrolledClass]!.single.room, 'ICC');
    expect(data.groups[AcademicKind.grade]!.map((row) => row.grade), [
      '0',
      null,
    ]);
    expect(data.groups[AcademicKind.grade]!.map((row) => row.absences), [
      0,
      null,
    ]);
  });

  test('SIGAA follows the class link and uses the published attendance map', () async {
    const portal = AcademicPortal.sigaa;
    const index = '/sigaa/portais/discente/discente.jsf';
    const room = '/sigaa/ava/index.jsf';
    const map = '/sigaa/ava/FrequenciaAluno/mapa.jsf';
    const sessionMarker = 'A123456789012345678901234567890123456789';
    const names = [
      'DESENHO DE SOFTWARE',
      'COMPUTAÇÃO NUMÉRICA',
      'SISTEMAS EMBARCADOS',
      'FREQUÊNCIA PENDENTE',
      'OUTRA TURMA',
    ];
    var current = 0;
    String header(int n) =>
        '<div id="nomeTurma"><p id="linkCodigoTurma" title="35T23">ABC100${n + 1} - </p>'
        '<p id="linkNomeTurma">${names[n]}</p><p id="linkPeriodoTurma">- T02 (2026.2)</p></div>';
    String classForm(int n) {
      final form = 'form_acessarTurmaVirtualj_id_$n';
      return '<tr><td><form id="$form" method="post" action="$index">'
          '<input type="hidden" name="$form" value="$form">'
          '<input type="hidden" name="javax.faces.ViewState" value="test-dashboard">'
          "<a href=\"#\" onclick=\"var b=function(){jsfcljs(document.getElementById('$form'),"
          "{'$form:select':'$form:select','frontEndIdTurma':'$sessionMarker'},'');}\">"
          '${names[n]}</a></form></td><td>Bloco A</td><td>35T23</td></tr>';
    }

    String menu() =>
        '<form id="formMenu" method="post" action="$room">'
        '<input type="hidden" name="javax.faces.ViewState" value="test-room">'
        "<a href=\"#\" onclick=\"jsfcljs(document.getElementById('formMenu'),"
        "{'formMenu:frequency':'formMenu:frequency'},'')\">Frequência</a></form>";
    String summary(int present, int registered) =>
        '<b>Presenças Registradas:</b> $present<br>'
        '<b>Número de Aulas com Registro de Frequência:</b> $registered';

    final reader = PortalLogin(
      client: MockClient((request) async {
        switch (request.url.path) {
          case '/sso-server/login':
            if (request.method == 'POST') {
              return redirect(
                'https://sigaa.unb.br/sigaa/login/cas?ticket=safe-fixture',
              );
            }
            return page(
              '<form id="login-form" method="post" action="${request.url}">'
              '<input name="username"><input type="password" name="password">'
              '<input type="hidden" name="lt" value="fixture">'
              '<input type="hidden" name="execution" value="e1s1">'
              '<input type="hidden" name="_eventId" value="submit"></form>',
            );
          case '/sigaa/login/cas':
            return redirect(
              index,
              cookie: 'JSESSIONID=portal; Path=/sigaa; Secure',
            );
          case index:
            expect(request.headers['cookie'], 'JSESSIONID=portal');
            if (request.method == 'GET') {
              return page(
                '<a href="/sigaa/logoff.do">SAIR</a><table>'
                '${List.generate(names.length, classForm).join()}</table>',
              );
            }
            current = int.parse(
              request.bodyFields.keys
                  .singleWhere((key) => key.endsWith(':select'))
                  .split(':')
                  .first
                  .split('_')
                  .last,
            );
            expect(request.bodyFields['frontEndIdTurma'], sessionMarker);
            expect(
              request.bodyFields['javax.faces.ViewState'],
              'test-dashboard',
            );
            // UnB forwards the response to the classroom without changing
            // the student portal URL in the browser.
            return page(header(current) + menu());
          case room:
            expect(
              request.bodyFields['formMenu:frequency'],
              'formMenu:frequency',
            );
            expect(request.bodyFields['javax.faces.ViewState'], 'test-room');
            return redirect(map);
          case map:
            final details = switch (current) {
              0 => summary(55, 65),
              1 => summary(32, 32),
              2 =>
                '<table><thead><tr><th>Data</th><th>Situação</th></tr></thead>'
                    '<tbody><tr><td>08/09/2026</td><td>2 Falta(s)</td></tr>'
                    '<tr><td>10/09/2026</td><td>Presente</td></tr>'
                    '<tr><td>17/09/2026</td><td>3 Faltas</td></tr></tbody></table>',
              3 =>
                '<p>A frequência ainda não foi lançada.</p>${summary(65, 65)}',
              _ => summary(0, 0),
            };
            return page(
              '${header(current)}<h2>Mapa de Frequências</h2>$details',
            );
          default:
            throw StateError('Unexpected fixture route');
        }
      }),
    );
    final result = await reader.read(
      portal,
      () async => credentials,
      session: PortalSession(portal),
    );
    expect(result.login, PortalLoginResult.authenticated);
    expect(
      result.groups[AcademicKind.enrolledClass]!.map((row) => row.title),
      names,
    );
    final attendance = result.groups[AcademicKind.attendance]!;
    expect(attendance.map((row) => row.absences), [10, 0, 5, null]);
    expect(attendance.map((row) => row.registeredClasses), [
      65,
      32,
      null,
      null,
    ]);
    expect(attendance.last.detail, AcademicRecord.attendancePending);
    expect(attendance.first.id, '2026.2:ABC1001:02');
    expect(attendance.first.presentClasses, 55);
  });

  test('published SAA rows keep exact enrolment and withdrawal dates', () {
    final dates = parseUnbCalendar(
      'Solicitação de Matrícula de 07h do dia 27/07 até 23h59 do dia 29/07/2026 '
          'TRANCAMENTO PARCIAL DE Estudante Até 09/10/2026 '
          'TRANCAMENTO GERAL DE Estudante Até 12/11/2026',
      '2026.2',
      UnbCalendar.page,
    );
    expect(dates.map((row) => row.date), [
      DateTime(2026, 7, 29),
      DateTime(2026, 10, 9),
      DateTime(2026, 11, 12),
    ]);
  });
}
