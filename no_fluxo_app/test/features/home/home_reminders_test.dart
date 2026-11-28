import 'package:flutter_test/flutter_test.dart';
import 'package:timezone/data/latest_all.dart' as tz_data;
import 'package:timezone/timezone.dart' as tz;
import 'package:no_fluxo_app/features/home/domain/home_reminders.dart';
import 'package:no_fluxo_app/features/home/domain/home_state.dart';

void main() {
  test('a daily check-in uses one repeating local request across DST', () {
    tz_data.initializeTimeZones();
    final zone = tz.getLocation('America/New_York');
    final now = tz.TZDateTime(zone, 2026, 10, 31, 13);
    final prompts = homeReminderRequests(
      snapshot: const HomeSnapshot(),
      enabled: {'classes'},
      now: now,
      grade: null,
      gradeUpdated: null,
      unread: null,
      noticesUpdated: null,
      deviceZone: zone,
    );
    expect(prompts.single.repeat, ReminderRepeat.daily);
    final scheduled = prompts.single.when as tz.TZDateTime;
    expect(scheduled.hour, 7);
    expect(scheduled.minute, 30);
    expect(scheduled.location.name, 'America/New_York');
  });

  test(
    'only this-device rules schedule, notices expire and hidden cards stop',
    () {
      const snapshot = HomeSnapshot();
      final now = DateTime(2026, 11, 26, 7);
      List<ReminderRequest> requests(HomeSnapshot input, Set<String> enabled) =>
          homeReminderRequests(
            snapshot: input,
            enabled: enabled,
            now: now,
            grade: null,
            gradeUpdated: null,
            unread: 2,
            noticesUpdated: now,
          );
      expect(requests(snapshot, {}), isEmpty);
      final active = requests(snapshot, {'classes', 'notices'});
      expect(active.where((item) => item.route == '/notificacoes').length, 1);
      expect(active.where((item) => item.route == '/grade').length, 7);
      final hidden = snapshot.withCards([HomeSnapshot.initialCards.last]);
      expect(
        requests(hidden, {'classes', 'notices'}).map((item) => item.route),
        ['/notificacoes'],
      );
    },
  );

  test(
    'a timed deadline offset follows the saved instant and completion cancels it',
    () {
      final now = DateTime(2026, 11, 26, 9);
      final due = now.add(const Duration(hours: 3)).toUtc();
      final snapshot = const HomeSnapshot()
          .withCards(const [
            HomeCard(
              id: 'p',
              kind: 'deadlines',
              settings: {
                'reminder': {'offset': 60, 'days': <int>[]},
              },
            ),
          ])
          .withDeadline('one', {
            'title': 'Prova',
            'course': null,
            'due_date': '2026-11-26',
            'due_at': due.toIso8601String(),
            'completed': false,
          });
      List<ReminderRequest> requests(HomeSnapshot input) =>
          homeReminderRequests(
            snapshot: input,
            enabled: {'p'},
            now: now,
            grade: null,
            gradeUpdated: null,
            unread: null,
            noticesUpdated: null,
          );
      expect(
        requests(snapshot).single.when,
        due.subtract(const Duration(hours: 1)),
      );
      final done = snapshot.withDeadline('one', {
        ...snapshot.deadlines.single.fields,
        'completed': true,
      });
      expect(requests(done), isEmpty);
    },
  );
}
