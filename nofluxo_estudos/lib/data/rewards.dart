import 'api.dart';
import 'course_groups.dart';

/// `xp-v1`, mirrored from docs/nofluxo-dos-estudos/xp-v1.json (a test keeps
/// both in sync). The server is the authority for totals and streaks; the
/// client only applies the same rule to this session's own ACKs.
abstract final class XpRules {
  static const rules = 'xp-v1';
  static const correct = 10;
  static const incorrect = 0;
  static const completionBonus = 20;
  static const completionMinCorrect = 5;
  static const perfectBonus = 10;
  static const perfectMinQuestions = 5;
  static const firstTheoryRead = 15;

  /// XP of one session from its server-graded answers.
  static int session({
    required int total,
    required int graded,
    required int correct,
  }) {
    var xp = correct * XpRules.correct + (graded - correct) * incorrect;
    final complete = graded == total;
    if (complete && correct >= completionMinCorrect) xp += completionBonus;
    if (complete && correct == total && total >= perfectMinQuestions) {
      xp += perfectBonus;
    }
    return xp;
  }

  /// Most XP a full set of [questions] can earn (shown as a hint).
  static int maxFor(int questions) =>
      session(total: questions, graded: questions, correct: questions);
}

/// Level n needs 50·n·(n−1) XP: 1: 0, 2: 100, 3: 300, 4: 600…
abstract final class Levels {
  static int floor(int level) => 50 * level * (level - 1);
  static int of(int xp) {
    var level = 1;
    while (floor(level + 1) <= xp) {
      level++;
    }
    return level;
  }

  /// Progress inside the current level, 0..1.
  static double progress(int xp) {
    final level = of(xp);
    final from = floor(level), to = floor(level + 1);
    return (xp - from) / (to - from);
  }
}

const dailyGoals = {20: 'Leve', 50: 'Regular', 80: 'Sério', 120: 'Intenso'};
const defaultGoal = 50;
const streakMilestones = [3, 7, 14, 30, 50, 100];

/// Brazil has had no daylight saving since 2019: São Paulo is UTC−3.
String saoPauloDay([DateTime? now]) => (now ?? DateTime.now())
    .toUtc()
    .subtract(const Duration(hours: 3))
    .toIso8601String()
    .substring(0, 10);

String previousDay(String day) => DateTime.parse(
  '${day}T12:00:00Z',
).subtract(const Duration(days: 1)).toIso8601String().substring(0, 10);

class ActivityDay {
  const ActivityDay(this.day, this.xp, this.active);
  final String day;
  final int xp;
  final bool active;
}

/// Server activity, parsed defensively: anything unexpected yields null and
/// the reward layer hides instead of showing zeros.
class Activity {
  const Activity({
    required this.today,
    required this.xpTotal,
    required this.xpToday,
    required this.streak,
    required this.longest,
    required this.todayActive,
    required this.days,
    required this.theoryReads,
    this.fromCache = false,
    this.streakConfirmed = true,
    this.answered = 0,
    this.correct = 0,
    this.sessionsCompleted = 0,
    this.perfectSessions = 0,
  });
  final String today;

  /// Lifetime counters from `counts` (0 when an older server omits them).
  final int answered, correct, sessionsCompleted, perfectSessions;
  final int xpTotal, xpToday, longest, theoryReads;

  /// Current ofensiva; meaningless when ![streakConfirmed].
  final int streak;
  final bool todayActive, fromCache, streakConfirmed;
  final List<ActivityDay> days;

  int get level => Levels.of(xpTotal);

  static Activity? tryParse(Object? json) {
    try {
      if (json is! Map || json['rules'] != XpRules.rules) return null;
      if ((json['days'] as List).isEmpty) return null;
      final xp = json['xp'] as Map, streak = json['streak'] as Map;
      int n(Object? v) => (v as num).toInt();
      final counts = json['counts'] as Map;
      int opt(String k) => counts[k] is num ? n(counts[k]) : 0;
      return Activity(
        today: json['today'] as String,
        xpTotal: n(xp['total']),
        xpToday: n(xp['today']),
        streak: n(streak['current']),
        longest: n(streak['longest']),
        todayActive: streak['today_active'] as bool,
        theoryReads: n(counts['theory_reads']),
        answered: opt('answered'),
        correct: opt('correct'),
        sessionsCompleted: opt('sessions_completed'),
        perfectSessions: opt('perfect_sessions'),
        days: [
          for (final d in json['days'] as List)
            ActivityDay(d['day'] as String, n(d['xp']), d['active'] as bool),
        ],
      );
    } catch (_) {
      return null;
    }
  }

  /// A cached value fetched on an earlier day cannot claim today's activity.
  Activity asCachedOn(String clientToday) {
    if (today == clientToday) {
      return _copy(fromCache: true);
    }
    final yesterday = previousDay(clientToday);
    final carries = today == yesterday && todayActive;
    // Extend the window with inactive days up to the device's today.
    final extended = [...days];
    var last = days.last.day;
    while (last.compareTo(clientToday) < 0) {
      last = DateTime.parse(
        '${last}T12:00:00Z',
      ).add(const Duration(days: 1)).toIso8601String().substring(0, 10);
      extended.add(ActivityDay(last, 0, false));
    }
    return Activity(
      today: clientToday,
      xpTotal: xpTotal,
      xpToday: 0,
      streak: carries ? streak : 0,
      longest: longest,
      todayActive: false,
      days: extended.length > days.length
          ? extended.sublist(extended.length - days.length)
          : extended,
      theoryReads: theoryReads,
      fromCache: true,
      streakConfirmed: carries,
      answered: answered,
      correct: correct,
      sessionsCompleted: sessionsCompleted,
      perfectSessions: perfectSessions,
    );
  }

  Activity _copy({required bool fromCache}) => Activity(
    today: today,
    xpTotal: xpTotal,
    xpToday: xpToday,
    streak: streak,
    longest: longest,
    todayActive: todayActive,
    days: days,
    theoryReads: theoryReads,
    fromCache: fromCache,
    streakConfirmed: streakConfirmed,
    answered: answered,
    correct: correct,
    sessionsCompleted: sessionsCompleted,
    perfectSessions: perfectSessions,
  );

  /// The last seven days ending today, oldest first.
  List<ActivityDay> get week =>
      days.length <= 7 ? days : days.sublist(days.length - 7);

  int? get nextMilestone =>
      streakMilestones.where((m) => m > streak).firstOrNull;
}

/// Per-account, per-device preferences. Missing or unreadable → defaults.
class StudyPrefs {
  const StudyPrefs({
    this.gamification = true,
    this.goal = defaultGoal,
    this.lastSubject,
    this.seenCurrent = const {},
    this.goalShineDay,
    this.streakShownDay,
    this.pathStyle = 'cartoes',
    this.courseGroup = CourseGroup.all,
    this.skippedPreparation = const {},
    this.unitOrder = const {},
  });
  final bool gamification;
  final int goal;
  final String? lastSubject;

  /// Last suggested node seen per subject, to pulse only when it changes.
  final Map<String, String> seenCurrent;
  final String? goalShineDay;

  /// Day the ofensiva hero last animated (at most once a day).
  final String? streakShownDay;

  /// Path style: 'cartoes' (default), 'fluxo' and 'trilha' (debug comparison).
  final String pathStyle;

  /// Catalog selection, stored per account on this device.
  final CourseGroup courseGroup;

  /// Optional preparation hidden by choice, never a proficiency flag.
  /// Scoped to the authenticated account on this device.
  final Set<String> skippedPreparation;

  /// Per-account, per-subject presentation; never changes curriculum order.
  final Map<String, String> unitOrder;

  factory StudyPrefs.fromJson(Json? json) {
    if (json == null) return const StudyPrefs();
    final goal = json['goal'];
    return StudyPrefs(
      gamification: json['gamification'] != false,
      goal: goal is int && dailyGoals.containsKey(goal) ? goal : defaultGoal,
      lastSubject: json['last_subject'] as String?,
      courseGroup: CourseGroup.fromId(json['course_group']),
      unitOrder: json['unit_order'] is Map
          ? Map.fromEntries(
              (json['unit_order'] as Map).entries
                  .where(
                    (e) =>
                        e.key is String &&
                        {'program', 'occurrence'}.contains(e.value),
                  )
                  .map((e) => MapEntry(e.key as String, e.value as String)),
            )
          : const {},
      skippedPreparation: (json['skipped_preparation'] is List)
          ? (json['skipped_preparation'] as List).whereType<String>().toSet()
          : const {},
      seenCurrent: (json['seen_current'] as Map?)?.cast<String, String>() ?? {},
      goalShineDay: json['goal_shine_day'] as String?,
      streakShownDay: json['streak_shown_day'] as String?,
      pathStyle: const {'fluxo', 'trilha'}.contains(json['path_style'])
          ? json['path_style'] as String
          : 'cartoes',
    );
  }

  Json toJson() => {
    'gamification': gamification,
    'goal': goal,
    'last_subject': ?lastSubject,
    'seen_current': seenCurrent,
    'goal_shine_day': ?goalShineDay,
    'streak_shown_day': ?streakShownDay,
    'path_style': pathStyle,
    'course_group': courseGroup.id,
    'unit_order': unitOrder,
    'skipped_preparation': skippedPreparation.toList()..sort(),
  };

  StudyPrefs copyWith({
    bool? gamification,
    int? goal,
    String? lastSubject,
    Map<String, String>? seenCurrent,
    String? goalShineDay,
    String? streakShownDay,
    String? pathStyle,
    CourseGroup? courseGroup,
    Set<String>? skippedPreparation,
    Map<String, String>? unitOrder,
  }) => StudyPrefs(
    gamification: gamification ?? this.gamification,
    goal: goal ?? this.goal,
    lastSubject: lastSubject ?? this.lastSubject,
    seenCurrent: seenCurrent ?? this.seenCurrent,
    goalShineDay: goalShineDay ?? this.goalShineDay,
    streakShownDay: streakShownDay ?? this.streakShownDay,
    pathStyle: pathStyle ?? this.pathStyle,
    courseGroup: courseGroup ?? this.courseGroup,
    skippedPreparation: skippedPreparation ?? this.skippedPreparation,
    unitOrder: unitOrder ?? this.unitOrder,
  );
}
