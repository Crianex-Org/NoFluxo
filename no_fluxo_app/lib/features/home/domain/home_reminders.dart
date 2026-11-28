import 'package:timezone/timezone.dart' as tz;

import '../../grade/domain/grade_builder.dart';
import '../../integracoes/data/academic_record.dart';
import '../../integracoes/portal_config.dart';
import 'home_state.dart';

class CardReminder {
  const CardReminder({
    this.hour = 7,
    this.minute = 30,
    this.days = const [1, 2, 3, 4, 5, 6, 7],
    this.offsetMinutes,
  });

  final int hour;
  final int minute;
  final List<int> days;
  final int? offsetMinutes;

  factory CardReminder.fromJson(Object? value) {
    final data = value is Map ? value : const {};
    final hour = data['hour'];
    final minute = data['minute'];
    final days = data['days'];
    return CardReminder(
      hour: (hour is int ? hour : 7).clamp(0, 23),
      minute: (minute is int ? minute : 30).clamp(0, 59),
      days:
          (days is List ? days : null)
              ?.whereType<int>()
              .where((day) => day >= 1 && day <= 7)
              .toList() ??
          const [1, 2, 3, 4, 5, 6, 7],
      offsetMinutes: const [60, 180, 1440].contains(data['offset'])
          ? data['offset'] as int
          : null,
    );
  }

  Json toJson() => {
    'hour': hour,
    'minute': minute,
    'days': days,
    'offset': offsetMinutes,
  };
}

enum ReminderRepeat { once, daily, weekly }

typedef ReminderRequest = ({
  String key,
  DateTime when,
  String title,
  String route,
  int priority,
  ReminderRepeat repeat,
});

List<ReminderRequest> homeReminderRequests({
  required HomeSnapshot snapshot,
  required Set<String> enabled,
  required DateTime now,
  required GradeSemanal? grade,
  required DateTime? gradeUpdated,
  required int? unread,
  required DateTime? noticesUpdated,
  tz.Location? deviceZone,
  DateTime? gradeChangedAt,
  DateTime? courseNoticesUpdated,
  int courseNoticesUnread = 0,
  List<AcademicRecord> portalDeadlines = const [],
  List<AcademicRecord> calendar = const [],
}) {
  final requests = <ReminderRequest>[];
  final start = now.toLocal();
  final stop = start.add(const Duration(days: 7));
  for (final card in snapshot.cards) {
    if (!enabled.contains(card.id) || card.version != 1) continue;
    final title = switch (card.kind) {
      'classes' => 'Confira as aulas de hoje',
      'deadlines' => 'Confira seus prazos',
      'notices' => 'Você tem avisos no NoFluxo',
      'week' => 'Confira sua semana',
      'progress' => 'Confira seu progresso',
      'calendar' when portalIntegrationsEnabled =>
        'Confira o calendário da UnB',
      'academicGrades' when portalIntegrationsEnabled =>
        'Seus registros acadêmicos foram atualizados',
      'courseNotices' when portalIntegrationsEnabled =>
        'Você tem avisos novos da turma',
      _ => null,
    };
    if (title == null) continue;
    final route = switch (card.kind) {
      'classes' || 'week' => '/grade',
      'deadlines' => '/inicio/prazos',
      'notices' => '/notificacoes',
      'progress' => '/fluxograma',
      'calendar' => '/inicio/academico/calendar',
      'academicGrades' => '/inicio/academico/grade',
      'courseNotices' => '/inicio/academico/announcement',
      _ => '/inicio',
    };
    final reminder = CardReminder.fromJson(card.settings['reminder']);
    final conditional = const {
      'notices',
      'courseNotices',
      'academicGrades',
      'calendar',
    }.contains(card.kind);
    final repeating = deviceZone != null && !conditional;
    final everyDay = reminder.days.toSet().length == 7;
    final weekdaysScheduled = <int>{};
    for (var day = 0; day < 8; day++) {
      final when = deviceZone == null
          ? DateTime(
              start.year,
              start.month,
              start.day + day,
              reminder.hour,
              reminder.minute,
            )
          : tz.TZDateTime(
              deviceZone,
              start.year,
              start.month,
              start.day + day,
              reminder.hour,
              reminder.minute,
            );
      if (!reminder.days.contains(when.weekday) ||
          !when.isAfter(start) ||
          when.isAfter(stop)) {
        continue;
      }
      if (card.kind == 'notices' &&
          (unread == null ||
              unread == 0 ||
              noticesUpdated == null ||
              when.difference(noticesUpdated) > const Duration(hours: 24))) {
        continue;
      }
      if (card.kind == 'academicGrades' &&
          (gradeChangedAt == null ||
              when.difference(gradeChangedAt) > const Duration(hours: 24))) {
        continue;
      }
      if (card.kind == 'courseNotices' &&
          (courseNoticesUnread == 0 ||
              courseNoticesUpdated == null ||
              when.difference(courseNoticesUpdated) >
                  const Duration(hours: 24))) {
        continue;
      }
      if (card.kind == 'calendar' &&
          !calendar.any(
            (event) =>
                event.date != null &&
                event.date!.add(const Duration(days: 1)).isAfter(when) &&
                event.date!.difference(when) <= const Duration(days: 7),
          )) {
        continue;
      }
      if (repeating && !weekdaysScheduled.add(when.weekday)) continue;
      final repeat = !repeating
          ? ReminderRepeat.once
          : everyDay
          ? ReminderRepeat.daily
          : ReminderRepeat.weekly;
      final occurrence = repeating
          ? '${deviceZone.name}:${reminder.hour}:${reminder.minute}:${everyDay ? 'all' : when.weekday}'
          : when.toUtc().toIso8601String();
      requests.add((
        key: '${card.id}:daily:$occurrence',
        when: when,
        title: title,
        route: route,
        priority: 1,
        repeat: repeat,
      ));
      if (repeat == ReminderRepeat.daily) break;
    }
    final offset = reminder.offsetMinutes;
    if (card.kind != 'deadlines' || offset == null) continue;
    for (final item in portalDeadlines) {
      if (item.date == null || item.complete == true) continue;
      final when = item.date!.subtract(Duration(minutes: offset));
      if (!when.isAfter(start) || when.isAfter(stop)) continue;
      requests.add((
        key: 'portal-deadline:${item.key}:${when.toUtc().toIso8601String()}',
        when: when,
        title: 'Você tem um prazo chegando',
        route: '/inicio/academico/deadline',
        priority: 0,
        repeat: ReminderRepeat.once,
      ));
    }
    for (final deadline in snapshot.deadlines.where(
      (item) => !item.completed,
    )) {
      final date = deadline.date;
      final due =
          deadline.time ?? DateTime(date.year, date.month, date.day, 23, 59);
      final when = due.subtract(Duration(minutes: offset));
      if (!when.isAfter(start) || when.isAfter(stop)) continue;
      requests.add((
        key: 'deadline:${deadline.id}:${when.toUtc().toIso8601String()}',
        when: when,
        title: 'Você tem um prazo chegando',
        route: route,
        priority: 0,
        repeat: ReminderRepeat.once,
      ));
    }
  }

  if (grade != null && gradeUpdated != null && enabled.contains('class-rule')) {
    final zone = tz.getLocation('America/Sao_Paulo');
    final campusNow = tz.TZDateTime.from(now, zone);
    final knownThrough = gradeUpdated.add(const Duration(days: 7));
    final lead = snapshot.classRule['lead'];
    final minutes = const [10, 30, 60].contains(lead) ? lead as int : 30;
    for (var day = 0; day < 8; day++) {
      final date = tz.TZDateTime(
        zone,
        campusNow.year,
        campusNow.month,
        campusNow.day + day,
      );
      for (final block
          in grade.blocosPorDia[date.weekday] ?? const <BlocoAula>[]) {
        final pieces = block.inicio.split(':');
        final when = tz.TZDateTime(
          zone,
          date.year,
          date.month,
          date.day,
          int.parse(pieces.first),
          int.parse(pieces.last),
        ).subtract(Duration(minutes: minutes));
        if (!when.isAfter(now) ||
            when.isAfter(stop) ||
            when.isAfter(knownThrough)) {
          continue;
        }
        requests.add((
          key: 'class:${block.idTurmas}:${when.toUtc().toIso8601String()}',
          when: when,
          title: 'Uma aula começa em breve',
          route: '/grade',
          priority: 0,
          repeat: ReminderRepeat.once,
        ));
      }
    }
  }
  requests.sort((a, b) {
    final byPriority = a.priority.compareTo(b.priority);
    return byPriority != 0 ? byPriority : a.when.compareTo(b.when);
  });
  return requests.take(48).toList();
}
