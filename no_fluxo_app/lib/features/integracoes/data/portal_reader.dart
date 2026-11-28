part of 'portal_login.dart';

class PortalReadResult {
  const PortalReadResult(this.login, this.groups, {this.partial = const {}});

  final PortalLoginResult login;

  // An absent group is unverified. A present empty group was read successfully.
  final Map<AcademicKind, List<AcademicRecord>> groups;
  final Set<AcademicKind> partial;
}

class _PortalReader {
  _PortalReader(this.login, this.cookies, this.portal);

  final PortalLogin login;
  final _PortalCookies cookies;
  final AcademicPortal portal;

  static final _moodle = Uri.https('aprender3.unb.br', '/');
  static final _sigaa = Uri.https(
    'sigaa.unb.br',
    PortalLogin._sigaaStudentPortal,
  );

  Future<_Page?> _get(Uri uri) async {
    try {
      return await login._page(portal, cookies, uri, checkingSession: true);
    } on Exception {
      return null;
    }
  }

  static String _text(String? value) =>
      (value ?? '').replaceAll(RegExp(r'\s+'), ' ').trim();

  static DateTime? _epoch(Object? value) => value is int && value > 0
      ? DateTime.fromMillisecondsSinceEpoch(value * 1000, isUtc: true)
      : null;

  Uri? _link(Uri page, String? href, {required Set<String> paths}) {
    final value = href == null ? null : page.resolve(href);
    if (value == null ||
        value.origin != page.origin ||
        !paths.contains(value.path)) {
      return null;
    }
    final parameters = {
      for (final key in const ['id', 'd'])
        if (int.tryParse(value.queryParameters[key] ?? '') case final id?
            when id > 0)
          key: '$id',
    };
    return Uri.https(
      value.host,
      value.path,
      parameters.isEmpty ? null : parameters,
    );
  }

  Future<Map<String, dynamic>?> _moodleRead(
    String key,
    String method,
    Map<String, Object> args,
  ) async {
    if (login._cancelled) return null;
    final uri = _moodle.replace(
      path: '/lib/ajax/service.php',
      queryParameters: {'sesskey': key, 'info': method},
    );
    final cookie = cookies.header(uri);
    if (cookie == null) return null;
    try {
      final request = http.Request('POST', uri)
        ..followRedirects = false
        ..headers.addAll({
          'cookie': cookie,
          'origin': uri.origin,
          'content-type': 'application/json',
          'accept': 'application/json',
        })
        ..body = jsonEncode([
          {'index': 0, 'methodname': method, 'args': args},
        ]);
      final response = await login._client.send(request);
      if (response.statusCode != 200) return null;
      cookies.accept(
        uri,
        response.headersSplitValues['set-cookie'] ?? const [],
      );
      final decoded = jsonDecode(utf8.decode(await login._body(response)));
      if (decoded is! List || decoded.isEmpty) return null;
      final first = decoded.first;
      if (first is Map &&
          first['error'] == false &&
          first['data'] is Map<String, dynamic>) {
        return first['data'] as Map<String, dynamic>;
      }
    } on Exception {
      // The authenticated request is retried on the next refresh.
    }
    return null;
  }

  Future<void> aprender(
    _Page authenticated,
    Map<AcademicKind, List<AcademicRecord>> groups,
  ) async {
    final keyPattern = RegExp(
      r'''["']?sesskey["']?\s*:\s*["']([a-zA-Z0-9]+)''',
    );
    var key = keyPattern.firstMatch(authenticated.document.outerHtml)?.group(1);
    if (key == null) {
      final page = await _get(_moodle.resolve('/my/courses.php'));
      key = keyPattern.firstMatch(page?.document.outerHtml ?? '')?.group(1);
    }
    if (key == null) return;

    final classes = <int, String>{};
    final courseRecords = <AcademicRecord>[];
    var courseListComplete = false;
    for (var offset = 0; offset < 60 && !login._cancelled; offset += 20) {
      final response = await _moodleRead(
        key,
        'core_course_get_enrolled_courses_by_timeline_classification',
        {
          'classification': 'all',
          'limit': 20,
          'offset': offset,
          'sort': 'fullname',
        },
      );
      final courses = response?['courses'];
      if (courses is! List) break;
      for (final row in courses.whereType<Map>()) {
        final id = row['id'];
        final name = _text(row['fullname'] as String?);
        if (id is! int || id <= 1 || name.isEmpty) continue;
        classes[id] = name;
        courseRecords.add(
          _record(
            AcademicKind.course,
            '$id',
            name,
            code: _text(row['shortname'] as String?),
            date: _epoch(row['startdate']),
            detail: [
              if (_epoch(row['enddate']) case final date?)
                'Fim: ${date.toIso8601String().substring(0, 10)}',
              if (row['coursecategory'] case final String category
                  when category.isNotEmpty)
                category,
              if (row['hasprogress'] == true && row['progress'] is num)
                '${row['progress']}% concluído',
            ].join(' · '),
            url: _moodle.replace(
              path: '/course/view.php',
              queryParameters: {'id': '$id'},
            ),
          ),
        );
      }
      if (courses.length < 20) {
        courseListComplete = true;
        break;
      }
    }
    if (courseListComplete || courseRecords.isNotEmpty) {
      groups[AcademicKind.course] = courseRecords;
    }

    final eventResponse =
        await _moodleRead(key, 'core_calendar_get_action_events_by_timesort', {
          'timesortfrom':
              DateTime.now()
                  .subtract(const Duration(days: 14))
                  .millisecondsSinceEpoch ~/
              1000,
          'limitnum': 50,
          'limittononsuspendedevents': true,
        });
    final events = eventResponse?['events'];
    final deadlines = <String, AcademicRecord>{};
    for (final event in (events is List ? events : const []).whereType<Map>()) {
      final id = event['id'];
      final title = _text(event['name'] as String?);
      final date = _epoch(event['timesort']) ?? _epoch(event['timestart']);
      final course = event['course'];
      final action = event['action'];
      final href = action is Map ? action['url'] : event['url'];
      final link = _link(
        _moodle,
        href is String ? href : null,
        paths: const {
          '/mod/assign/view.php',
          '/mod/quiz/view.php',
          '/mod/choice/view.php',
          '/mod/lesson/view.php',
          '/calendar/view.php',
          '/mod/workshop/view.php',
          '/mod/forum/view.php',
        },
      );
      if (id is! int || title.isEmpty || date == null) continue;
      final module = _moduleKey(link);
      deadlines[module ?? 'event:$id'] = _record(
        AcademicKind.deadline,
        module ?? 'event:$id',
        title,
        course: course is Map ? course['fullname'] as String? : null,
        date: date,
        url: link,
      );
    }
    if (events is List) {
      groups[AcademicKind.deadline] = deadlines.values.toList();
    }
    if (!courseListComplete && classes.isEmpty) return;

    final notices = <AcademicRecord>[];
    final activities = <AcademicRecord>[];
    final grades = <AcademicRecord>[];
    var noticesComplete = courseListComplete && classes.length <= 12;
    var gradesComplete = noticesComplete;
    for (final entry in classes.entries.take(12)) {
      if (login._cancelled) return;
      final courseArgs = {'id': '${entry.key}'};
      final course = await _get(
        _moodle.replace(path: '/course/view.php', queryParameters: courseArgs),
      );
      if (course == null) {
        noticesComplete = gradesComplete = false;
        continue;
      }
      final links = course.document.querySelectorAll(
        'li.activity a.aalink, [data-activityname] a.aalink, a[href*="/mod/forum/view.php"]',
      );
      final seenForums = <Uri>{};
      for (final a in links) {
        final href = a.attributes['href'];
        final title = _text(
          a.querySelector('.instancename')?.nodes.firstOrNull?.text ?? a.text,
        );
        final resource = _link(
          course.uri,
          href,
          paths: const {
            '/mod/assign/view.php',
            '/mod/quiz/view.php',
            '/mod/forum/view.php',
            '/mod/choice/view.php',
            '/mod/workshop/view.php',
            '/mod/lesson/view.php',
            '/mod/resource/view.php',
            '/mod/folder/view.php',
            '/mod/page/view.php',
            '/mod/url/view.php',
            '/mod/book/view.php',
          },
        );
        final resourceId = _moduleKey(resource);
        if (resource != null && resourceId != null && title.isNotEmpty) {
          activities.add(
            _record(
              AcademicKind.activity,
              resourceId,
              title,
              course: entry.value,
              detail: resource.path.split('/')[2],
              url: resource,
            ),
          );
          // Retain progress if this run ends before all courses finish.
          groups[AcademicKind.activity] = List.of(activities);
        }
        final forum = resource?.path == '/mod/forum/view.php' ? resource : null;
        if (forum == null ||
            !RegExp(
              r'^(avisos|an[uú]ncios|not[ií]cias|announcements|f[oó]rum de avisos)\b',
              caseSensitive: false,
            ).hasMatch(title) ||
            !seenForums.add(forum)) {
          continue;
        }
        final page = await _get(forum);
        if (page == null || !page.uri.path.startsWith('/mod/forum/')) {
          noticesComplete = false;
          continue;
        }
        for (final item in page.document.querySelectorAll(
          'a[href*="/mod/forum/discuss.php"]',
        )) {
          final link = _link(
            page.uri,
            item.attributes['href'],
            paths: const {'/mod/forum/discuss.php'},
          );
          final id = link?.queryParameters['d'];
          final title = _text(item.attributes['title'] ?? item.text);
          final row = _discussionRow(item);
          if (id == null || title.isEmpty || row == null) continue;
          final time =
              row.querySelector('time[id^="time-created-"], .author time') ??
              row.querySelector('time');
          final dateCell = row.querySelector(
            '.lastpost .date, .timemodified .date, .created',
          );
          notices.add(
            _record(
              AcademicKind.announcement,
              id,
              title,
              course: entry.value,
              date:
                  _epoch(
                    int.tryParse(time?.attributes['data-timestamp'] ?? ''),
                  ) ??
                  DateTime.tryParse(time?.attributes['datetime'] ?? '') ??
                  _parseDate(_text(dateCell?.text)),
              detail: dateCell == null ? null : _text(dateCell.text),
              url: link,
            ),
          );
        }
      }

      final assignments = await _get(
        _moodle.replace(
          path: '/mod/assign/index.php',
          queryParameters: courseArgs,
        ),
      );
      if (assignments != null) {
        _readAssignments(assignments, entry.value, deadlines);
        if (deadlines.isNotEmpty) {
          groups[AcademicKind.deadline] = deadlines.values.toList();
        }
      }

      final gradeTab = course.document.querySelector(
        'a[href*="/grade/report/user/index.php"]',
      );
      final gradeUri =
          _link(
            course.uri,
            gradeTab?.attributes['href'],
            paths: const {'/grade/report/user/index.php'},
          ) ??
          _moodle.replace(
            path: '/grade/report/user/index.php',
            queryParameters: courseArgs,
          );
      final gradePage = await _get(gradeUri);
      final gradeTable = gradePage?.document.querySelector(
        'table.user-grade, table#user-grade',
      );
      if (gradePage == null || gradeTable == null) {
        gradesComplete = false;
        continue;
      }
      for (final row in gradeTable.querySelectorAll('tr')) {
        final grade = _text(row.querySelector('.column-grade')?.text);
        final title = _text(row.querySelector('.column-itemname')?.text);
        final id = row.id.isNotEmpty ? row.id : row.attributes['data-itemid'];
        if (title.isEmpty || id == null || _missing(grade)) continue;
        grades.add(
          _record(
            AcademicKind.grade,
            '${entry.key}:$id',
            title,
            course: entry.value,
            grade: grade,
            url: gradeUri,
          ),
        );
      }
    }
    if (noticesComplete || notices.isNotEmpty) {
      groups[AcademicKind.announcement] = notices;
    }
    if (gradesComplete || grades.isNotEmpty) {
      groups[AcademicKind.grade] = grades;
    }
  }

  Element? _discussionRow(Element link) {
    Element? node = link.parent;
    var isTitle = false;
    while (node != null) {
      isTitle =
          isTitle ||
          node.localName == 'th' ||
          node.classes.contains('discussionname') ||
          node.classes.contains('topic');
      if (node.localName == 'tr' ||
          node.attributes['data-region'] == 'discussion-list-item') {
        return isTitle ? node : null;
      }
      node = node.parent;
    }
    return null;
  }

  void _readAssignments(
    _Page page,
    String course,
    Map<String, AcademicRecord> deadlines,
  ) {
    for (final row in page.document.querySelectorAll('tr')) {
      final link = row.querySelector('a[href*="/mod/assign/view.php"]');
      final url = _link(
        page.uri,
        link?.attributes['href'],
        paths: const {'/mod/assign/view.php'},
      );
      final id = _moduleKey(url);
      final title = _text(link?.text);
      if (id == null || title.isEmpty) continue;
      final old = deadlines[id];
      final time = row.querySelector('time, [data-timestamp]');
      final cells = row.querySelectorAll('td');
      final statusText = _text(
        row.querySelector('.submissionstatus')?.text ??
            (cells.length >= 4 ? cells[3].text : null),
      );
      final complete =
          RegExp(
            r'enviado para avalia|submitted for grading|^enviado$',
            caseSensitive: false,
          ).hasMatch(statusText)
          ? true
          : RegExp(
              r'nenhum envio|no submission|n[aã]o enviado',
              caseSensitive: false,
            ).hasMatch(statusText)
          ? false
          : null;
      final date =
          _epoch(int.tryParse(time?.attributes['data-timestamp'] ?? '')) ??
          DateTime.tryParse(time?.attributes['datetime'] ?? '') ??
          (cells.length >= 3 ? _parseDate(cells[2].text) : null) ??
          old?.date;
      if (date == null) continue;
      deadlines[id] = _record(
        AcademicKind.deadline,
        id,
        title,
        course: course,
        date: date,
        detail: statusText,
        complete: complete,
        url: url,
      );
    }
  }

  static String? _moduleKey(Uri? link) {
    final id = link?.queryParameters['id'];
    return id == null ? null : '${link!.path}:$id';
  }

  static bool _missing(String value) =>
      value.isEmpty ||
      const {
        '-',
        '–',
        '—',
        'n/a',
        'não publicado',
      }.contains(value.toLowerCase());

  static DateTime? _parseDate(String text) {
    final match = RegExp(
      r'\b([0-3]?\d)/([01]?\d)/(\d{4})(?:\s+(?:às\s+)?([0-2]?\d)[:h]([0-5]\d))?',
    ).firstMatch(text);
    if (match == null) return null;
    final day = int.parse(match[1]!);
    final month = int.parse(match[2]!);
    final year = int.parse(match[3]!);
    final value = DateTime.utc(
      year,
      month,
      day,
      (int.tryParse(match[4] ?? '') ?? 0) + 3,
      int.tryParse(match[5] ?? '') ?? 0,
    );
    return value.day == day && value.month == month ? value : null;
  }

  List<Element> _sigaaClassForms(_Page home) => home.document
      .querySelectorAll('form')
      .where((form) => form.id.startsWith('form_acessarTurmaVirtual'))
      .toList();

  Future<void> sigaa(
    _Page authenticated,
    Map<AcademicKind, List<AcademicRecord>> groups,
    Set<AcademicKind> partial,
  ) async {
    final home = authenticated.uri.path == _sigaa.path
        ? authenticated
        : await _get(_sigaa);
    if (home == null) return;
    final enrolled = <String, AcademicRecord>{
      for (final record
          in _sigaaRows(home, AcademicKind.enrolledClass) ??
              const <AcademicRecord>[])
        record.id: record,
    };
    if (enrolled.isNotEmpty) {
      groups[AcademicKind.enrolledClass] = enrolled.values.toList();
    }
    final classes = _sigaaClassForms(home);
    if (classes.isNotEmpty) partial.add(AcademicKind.attendance);
    final notices = <AcademicRecord>[];
    final attendance = <AcademicRecord>[];
    var noticesComplete = classes.isNotEmpty;
    for (var i = 0; i < classes.length && !login._cancelled; i++) {
      final old = classes[i];
      final index = i == 0 ? home : await _get(_sigaa);
      final form = index == null
          ? null
          : _sigaaClassForms(
              index,
            ).where((item) => item.id == old.id).firstOrNull;
      final link = form?.querySelector('a[onclick]');
      final title = _text(old.querySelector('a[onclick]')?.text);
      if (index == null ||
          form == null ||
          link == null ||
          title.isEmpty ||
          _text(link.text) != title) {
        noticesComplete = false;
        continue;
      }
      final room = await _sigaaCommand(index, form, link);
      final classRecord = room == null
          ? null
          : _sigaaClassRecord(room, title, form);
      if (room == null || classRecord == null) {
        noticesComplete = false;
        continue;
      }
      enrolled[classRecord.id] = classRecord;
      groups[AcademicKind.enrolledClass] = enrolled.values.toList();
      final frequency = await _sigaaMenu(room, const {'frequência'});
      if (frequency != null &&
          _sigaaClassRecord(frequency, title, form)?.id == classRecord.id) {
        final result = _SigaaAttendance.read(frequency.document);
        if (result != null) {
          attendance.add(
            AcademicRecord(
              id: classRecord.id,
              kind: AcademicKind.attendance,
              source: classRecord.source,
              title: classRecord.title,
              code: classRecord.code,
              term: classRecord.term,
              section: classRecord.section,
              detail: result.absences == null
                  ? AcademicRecord.attendancePending
                  : null,
              absences: result.absences,
              presentClasses: result.present,
              registeredClasses: result.registered,
              url: _sigaa,
            ),
          );
          groups[AcademicKind.attendance] = List.of(attendance);
        }
      }
      final bulletin = await _sigaaMenu(frequency ?? room, const {
        'notícias',
        'avisos',
      });
      final rows = bulletin == null ? null : _sigaaNotices(bulletin, title);
      if (rows == null) {
        noticesComplete = false;
      } else {
        notices.addAll(rows);
        if (notices.isNotEmpty) {
          groups[AcademicKind.announcement] = List.of(notices);
        }
      }
    }
    if (noticesComplete) groups[AcademicKind.announcement] = notices;
    if (classes.isNotEmpty && attendance.length == classes.length) {
      partial.remove(AcademicKind.attendance);
    }
    if (login._cancelled) return;
    final dashboard = classes.isEmpty ? home : await _get(_sigaa);
    final result = dashboard == null ? null : await _sigaaGradesPage(dashboard);
    if (result != null) {
      final grades = _sigaaRows(result, AcademicKind.grade);
      if (grades != null) groups[AcademicKind.grade] = grades;
    }
  }

  AcademicRecord? _sigaaClassRecord(
    _Page page,
    String title,
    Element classForm,
  ) {
    final header = page.document.querySelector('#nomeTurma');
    final name = _text(header?.querySelector('#linkNomeTurma')?.text);
    final code = RegExp(
      r'^[A-Z]{2,8}\d{3,5}\b',
    ).stringMatch(_text(header?.querySelector('#linkCodigoTurma')?.text));
    final period = _text(header?.querySelector('#linkPeriodoTurma')?.text);
    final term = _term(period);
    final section = RegExp(r'\bT([0-9]{1,5}[A-Z]?)\b').firstMatch(period)?[1];
    if (name != title || code == null || term == null || section == null) {
      return null;
    }
    Element? row = classForm.parent;
    while (row != null && row.localName != 'tr') {
      row = row.parent;
    }
    final cells = row?.children ?? const <Element>[];
    final schedule = header
        ?.querySelector('#linkCodigoTurma')
        ?.attributes['title'];
    return _record(
      AcademicKind.enrolledClass,
      '$term:$code:$section',
      name,
      code: code,
      term: term,
      section: section,
      room: cells.length > 1 ? _text(cells[1].text) : null,
      schedule: schedule == null ? null : _text(schedule.split(' (').first),
      url: _sigaa,
    );
  }

  Future<_Page?> _sigaaMenu(_Page room, Set<String> labels) async {
    final menu = room.document.querySelector('form[id="formMenu"]');
    final link = menu
        ?.querySelectorAll('a[onclick]')
        .where((anchor) => labels.contains(_text(anchor.text).toLowerCase()))
        .firstOrNull;
    if (menu == null || link == null) return null;
    return _sigaaCommand(room, menu, link);
  }

  List<AcademicRecord>? _sigaaNotices(_Page page, String course) {
    if (course.isEmpty) return null;
    for (final table in page.document.querySelectorAll('table.listing')) {
      final headings = table
          .querySelectorAll('th')
          .map((th) => _text(th.text).toLowerCase())
          .toList();
      final titleIndex = headings.indexWhere(
        (value) => value == 'título' || value == 'notícia',
      );
      final dateIndex = headings.indexWhere(
        (value) => value.startsWith('data'),
      );
      if (titleIndex < 0 || dateIndex < 0) continue;
      final records = <AcademicRecord>[];
      for (final row in table.querySelectorAll('tbody tr')) {
        final cells = row.children;
        if (cells.length <= titleIndex || cells.length <= dateIndex) continue;
        final title = _text(cells[titleIndex].text);
        final date = _parseDate(cells[dateIndex].text);
        if (title.isEmpty || date == null) continue;
        records.add(
          _record(
            AcademicKind.announcement,
            '$course:${date.toIso8601String()}:$title',
            title,
            course: course,
            date: date,
            url: _sigaa,
          ),
        );
      }
      return records;
    }
    return null;
  }

  Future<_Page?> _sigaaCommand(_Page page, Element form, Element link) async {
    final script = link.attributes['onclick'] ?? '';
    final pattern = RegExp(
      r"""(?:mojarra\.cljs|jsfcljs)\(\s*[^,]+,\s*\{([^}]{1,500})\}""",
    );
    final arguments = pattern.firstMatch(script)?[1];
    if (arguments == null) return null;
    final pairs = RegExp(
      r"""^\s*['"]([\w:.-]+)['"]\s*:\s*['"]([\w:.-]+)['"]\s*$""",
    );
    final fields = <String, String>{};
    var hasCommand = false;
    for (final pair in arguments.split(',')) {
      final parsed = pairs.firstMatch(pair);
      if (parsed == null || fields.containsKey(parsed[1])) return null;
      final key = parsed[1]!;
      final value = parsed[2]!;
      if (!hasCommand && key == value && key.startsWith('${form.id}:')) {
        hasCommand = true;
      } else if (!(form.id.startsWith('form_acessarTurmaVirtual') &&
          key == 'frontEndIdTurma' &&
          RegExp(r'^[0-9A-Fa-f]{40}$').hasMatch(value))) {
        return null;
      }
      fields[key] = value;
    }
    if (!hasCommand) return null;
    return _submitSigaa(page, form, fields);
  }

  Future<_Page?> _sigaaGradesPage(_Page home) async {
    final menu = home.document.querySelector(
      'form[id="menu:form_menu_discente"]',
    );
    if (menu != null) {
      final command = RegExp(
        r"""['"]Consultar (?:as )?Minhas Notas['"]\s*,\s*['"](menu_form_menu_discente[A-Za-z0-9_.:;%-]+)['"]""",
        caseSensitive: false,
      ).firstMatch(home.document.outerHtml)?.group(1);
      if (command != null) {
        final report = await _submitSigaa(home, menu, {
          'jscook_action': command,
        });
        if (report != null) return report;
      }
    }
    final labels = RegExp(
      r'^consultar (?:as )?minhas notas$',
      caseSensitive: false,
    );
    for (final anchor in home.document.querySelectorAll('a, button')) {
      if (!labels.hasMatch(_text(anchor.text)) &&
          !labels.hasMatch(_text(anchor.attributes['title']))) {
        continue;
      }
      final href = anchor.attributes['href'];
      if (href != null) {
        final target = home.uri.resolve(href);
        if (target.origin == home.uri.origin &&
            target.path.startsWith('/sigaa/') &&
            target.path != home.uri.path &&
            RegExp(
              r'nota|rendimento',
              caseSensitive: false,
            ).hasMatch(target.path)) {
          return _get(target);
        }
      }
      // The read-only JSF command carries the current view state. Only use
      // the command on the protected dashboard that supplied that state.
      final script = anchor.attributes['onclick'] ?? href ?? '';
      final cmd = RegExp(
        r'''(?:mojarra\.cljs|jsfcljs)\(\s*(?:document\.getElementById\(['"]([^'"]+)['"]\)|document\.forms\[['"]([^'"]+)['"]\])\s*,\s*\{\s*['"]([\w:.-]+)['"]\s*:\s*['"]([\w:.-]+)['"]''',
      ).firstMatch(script);
      if (cmd == null) continue;
      final formId = cmd[1] ?? cmd[2];
      final field = cmd[3]!;
      final form = home.document
          .querySelectorAll('form')
          .where((f) => f.id == formId)
          .firstOrNull;
      if (form == null || field != cmd[4] || !field.startsWith('$formId:')) {
        continue;
      }
      return _submitSigaa(home, form, {field: field});
    }
    return null;
  }

  Future<_Page?> _submitSigaa(
    _Page page,
    Element form,
    Map<String, String> action,
  ) async {
    final target = page.uri.resolve(form.attributes['action'] ?? '');
    final targetPath = target.path.split(';').first;
    final pagePath = page.uri.path.split(';').first;
    const menuPages = {
      '/sigaa/ava/index.jsf',
      '/sigaa/ava/FrequenciaAluno/mapa.jsf',
    };
    final usesClassMenu =
        form.id == 'formMenu' &&
        (pagePath == _sigaa.path || menuPages.contains(pagePath)) &&
        menuPages.contains(targetPath);
    if (target.origin != page.uri.origin ||
        (targetPath != pagePath && !usesClassMenu) ||
        form.attributes['method']?.toLowerCase() != 'post') {
      return null;
    }
    final fields = {
      for (final input in form.querySelectorAll('input[type="hidden"][name]'))
        input.attributes['name']!: input.attributes['value'] ?? '',
      ...action,
    };
    final viewState = fields['javax.faces.ViewState'];
    if (viewState == null || viewState.isEmpty || viewState.length > 250000) {
      return null;
    }
    try {
      return await login._page(
        portal,
        cookies,
        target,
        fields: fields,
        from: page.uri,
        checkingSession: true,
      );
    } on Exception {
      return null;
    }
  }

  static String? _term(String? raw) => RegExp(
    r'\b20\d{2}[./][124]\b',
  ).firstMatch(raw ?? '')?.group(0)?.replaceAll('/', '.');

  String? _tableTerm(Element table) {
    final caption = _term(table.querySelector('caption')?.text);
    if (caption != null) return caption;
    var previous = table.previousElementSibling;
    for (var i = 0; i < 4 && previous != null; i++) {
      if (previous.localName == 'table') break;
      final period = _term(previous.text);
      if (period != null) return period;
      previous = previous.previousElementSibling;
    }
    return null;
  }

  List<AcademicRecord>? _sigaaRows(_Page page, AcademicKind kind) {
    final rows = <AcademicRecord>[];
    final termLabel = page.document.querySelector(
      '#periodo, .periodo, #periodoLetivo, #periodo-atual, #info-sistema',
    );
    final defaultTerm = _term(termLabel?.text);
    for (final table in page.document.querySelectorAll('table')) {
      final headings =
          table.querySelectorAll('thead tr').lastOrNull?.children ??
          table
              .querySelectorAll('tr')
              .where((r) => r.children.any((cell) => cell.localName == 'th'))
              .firstOrNull
              ?.children ??
          const <Element>[];
      int column(String pattern) => headings.indexWhere(
        (element) =>
            RegExp(pattern, caseSensitive: false).hasMatch(_text(element.text)),
      );
      final course = column(r'disciplina|componente');
      final period = column(r'per[ií]odo|semestre');
      final section = column(r'^turma$');
      final mark = column(
        r'men[cç][aã]o|nota final|m[eé]dia final|^nota$|^resultado$',
      );
      final absences = column(r'faltas');
      final status = column(r'situa[cç][aã]o');
      final tableTerm = _tableTerm(table) ?? defaultTerm;
      if (course < 0 ||
          (kind == AcademicKind.enrolledClass
              ? section < 0
              : mark < 0 && absences < 0)) {
        continue;
      }
      for (final row in table.querySelectorAll('tbody tr')) {
        final cells = row.children
            .where((cell) => cell.localName == 'td')
            .toList();
        String read(int index) =>
            index >= 0 && index < cells.length ? _text(cells[index].text) : '';
        final name = read(course);
        final code =
            RegExp(r'\b[A-Z]{2,8}\d{3,5}\b').firstMatch(name)?.group(0) ??
            RegExp(
              r'^[A-Z]{2,8}\d{3,5}$',
            ).firstMatch(read(column(r'c[oó]digo')))?.group(0);
        final offered = read(section);
        final term = _term(read(period)) ?? tableTerm;
        if (name.isEmpty || code == null || term == null) continue;
        if (kind == AcademicKind.enrolledClass &&
            !RegExp(r'^[A-Z0-9]+$').hasMatch(offered)) {
          continue;
        }
        final grade = read(mark);
        final state = read(status);
        final absent =
            RegExp(
              r'^matriculad|cursando',
              caseSensitive: false,
            ).hasMatch(state)
            ? null
            : int.tryParse(read(absences));
        rows.add(
          _record(
            kind,
            '$term:$code:$offered',
            name,
            code: code,
            term: term,
            section: offered,
            grade: _missing(grade) ? null : grade,
            absences: absent,
            detail: state.isEmpty ? null : state,
            schedule: read(column(r'hor[aá]rio')),
            room: read(column(r'local|sala')),
            url: page.uri.hasQuery ? null : page.uri,
          ),
        );
      }
    }
    return rows.isEmpty ? null : rows;
  }

  AcademicRecord _record(
    AcademicKind kind,
    String id,
    String title, {
    String? course,
    String? code,
    String? term,
    String? section,
    String? schedule,
    String? room,
    DateTime? date,
    String? detail,
    String? grade,
    int? absences,
    bool? complete,
    Uri? url,
  }) => AcademicRecord(
    id: id,
    kind: kind,
    source: portal.label,
    title: title,
    course: course,
    code: code,
    term: term,
    section: section,
    schedule: schedule,
    room: room,
    date: date,
    detail: detail,
    grade: grade,
    absences: absences,
    complete: complete,
    url: url,
  );
}
