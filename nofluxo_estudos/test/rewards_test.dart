import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/data/rewards.dart';
import 'package:nofluxo_estudos/data/store.dart';
import 'package:nofluxo_estudos/main.dart';
import 'package:nofluxo_estudos/ui/rewards_ui.dart';
import 'package:nofluxo_estudos/ui/theme.dart';

class SwitchAuth extends AuthGateway {
  String? user = 'A';
  @override
  String? get account => user;
  @override
  String? get token => user == null ? null : 'token-$user';
  @override
  String? get email => user == null ? null : '$user@example.test';
  void change(String? value) {
    user = value;
    notifyListeners();
  }

  @override
  Future<void> login(String email, String password) async => change('A');
  @override
  Future<void> logout() async => change(null);
}

class MemoryStore extends StudyStore {
  MemoryStore(super.db);
  final values = <String, Json>{};
  final prefsByOwner = <String, Json>{};
  @override
  Future<void> cache(String owner, String key, Json value) async {
    values['$owner/$key'] = value;
  }

  @override
  Future<Json?> cached(String owner, String key) async => values['$owner/$key'];
  @override
  Future<Json?> prefs(String owner) async => prefsByOwner[owner];
  @override
  Future<void> setPrefs(String owner, Json value) async {
    prefsByOwner[owner] = value;
  }

  @override
  Future<List<Json>> sessions(String owner) async => [];
  @override
  Future<List<Json>> exams(String owner) async => [];
  @override
  Future<List<Json>> pending(String owner) async => [];
  @override
  Future<void> record(
    String owner,
    String section,
    String code, {
    int durationMs = 0,
  }) async {}
  @override
  Future<void> freezeTelemetry(String owner, String platform) async {}
  @override
  Future<List<Json>> telemetry(String owner) async => [];
}

Json activityJson({
  String today = '2026-10-15',
  int total = 340,
  int xpToday = 30,
  int streak = 4,
  bool active = true,
}) => {
  'rules': 'xp-v1',
  'timezone': 'America/Sao_Paulo',
  'today': today,
  'xp': {'total': total, 'today': xpToday},
  'streak': {'current': streak, 'longest': 9, 'today_active': active},
  'days': [
    for (var i = 6; i >= 0; i--)
      {
        'day': DateTime.parse(
          '${today}T12:00:00Z',
        ).subtract(Duration(days: i)).toIso8601String().substring(0, 10),
        'xp': i == 0 ? xpToday : 10,
        'active': i == 0 ? active : true,
      },
  ],
  'counts': {
    'answered': 40,
    'correct': 30,
    'theory_reads': 3,
    'sessions_completed': 4,
    'perfect_sessions': 1,
  },
};

void main() {
  sqfliteFfiInit();

  test('client XP constants match the shared backend fixture', () {
    final fixture =
        jsonDecode(
              File('../docs/nofluxo-dos-estudos/xp-v1.json').readAsStringSync(),
            )
            as Json;
    expect(fixture['rules'], XpRules.rules);
    expect(fixture['correct'], XpRules.correct);
    expect(fixture['incorrect'], XpRules.incorrect);
    expect(fixture['completion_bonus'], XpRules.completionBonus);
    expect(fixture['completion_min_correct'], XpRules.completionMinCorrect);
    expect(fixture['perfect_bonus'], XpRules.perfectBonus);
    expect(fixture['perfect_min_questions'], XpRules.perfectMinQuestions);
    expect(fixture['first_theory_read'], XpRules.firstTheoryRead);
  });

  test('session XP follows xp-v1 (only correct answers earn)', () {
    expect(XpRules.session(total: 10, graded: 10, correct: 7), 90);
    expect(XpRules.session(total: 10, graded: 10, correct: 4), 40);
    expect(XpRules.session(total: 10, graded: 10, correct: 10), 130);
    expect(XpRules.session(total: 10, graded: 9, correct: 9), 90);
    expect(XpRules.session(total: 3, graded: 3, correct: 3), 30);
    expect(XpRules.maxFor(10), 130);
  });

  test('level boundaries', () {
    expect(Levels.of(0), 1);
    expect(Levels.of(99), 1);
    expect(Levels.of(100), 2);
    expect(Levels.of(299), 2);
    expect(Levels.of(300), 3);
    expect(Levels.progress(200), .5);
  });

  test('activity parsing is defensive', () {
    expect(Activity.tryParse(activityJson())!.streak, 4);
    expect(Activity.tryParse({'subjects': []}), isNull);
    expect(Activity.tryParse({...activityJson(), 'rules': 'xp-v2'}), isNull);
    expect(Activity.tryParse({...activityJson(), 'xp': 'bad'}), isNull);
    expect(Activity.tryParse(null), isNull);
  });

  test('cache from an earlier day cannot claim today', () {
    final a = Activity.tryParse(activityJson())!;
    final same = a.asCachedOn('2026-10-15');
    expect(same.xpToday, 30);
    expect(same.fromCache, isTrue);
    final next = a.asCachedOn('2026-10-16');
    expect(next.xpToday, 0);
    expect(next.todayActive, isFalse);
    expect(next.streak, 4);
    expect(next.streakConfirmed, isTrue);
    final later = a.asCachedOn('2026-10-18');
    expect(later.streakConfirmed, isFalse);
    final inactive = Activity.tryParse(
      activityJson(active: false),
    )!.asCachedOn('2026-10-16');
    expect(inactive.streakConfirmed, isFalse);
  });

  test('São Paulo day is UTC−3', () {
    expect(saoPauloDay(DateTime.utc(2026, 10, 16, 2, 59)), '2026-10-15');
    expect(saoPauloDay(DateTime.utc(2026, 10, 16, 3)), '2026-10-16');
    expect(previousDay('2026-11-01'), '2026-10-31');
  });

  test('preferences fall back to defaults on bad values', () {
    expect(StudyPrefs.fromJson(null).goal, defaultGoal);
    expect(StudyPrefs.fromJson({'goal': 999}).goal, defaultGoal);
    expect(StudyPrefs.fromJson({'gamification': false}).gamification, false);
    expect(StudyPrefs.fromJson({'goal': 80}).goal, 80);
  });

  test('every telemetry section used by screens is accepted', () {
    const sections = {
      'auth',
      'subjects',
      'tree',
      'theory',
      'practice',
      'diagnostic',
      'general',
      'review',
      'progress',
      'history',
      'download',
      'sync',
      'settings',
      'comments',
      'simulado',
    };
    final used = <String>{};
    for (final file in Directory('lib').listSync(recursive: true)) {
      if (file is! File || !file.path.endsWith('.dart')) continue;
      final source = file.readAsStringSync();
      for (final m in RegExp(
        r"""(?:entered|report)\('([a-z_]+)'""",
      ).allMatches(source)) {
        used.add(m.group(1)!);
      }
    }
    expect(used, isNotEmpty);
    expect(sections.containsAll(used), isTrue, reason: '$used');
  });

  for (final (size, scale, still) in [
    (const Size(400, 900), 1.0, false),
    (const Size(320, 640), 2.0, true),
  ]) {
    testWidgets('daily goal picker selects, announces and fits '
        '(${size.width}pt, ${scale}x, reduce motion $still)', (tester) async {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final handle = tester.ensureSemantics();
      var goal = 50;
      await tester.pumpWidget(
        MaterialApp(
          theme: studyTheme(Brightness.light),
          home: MediaQuery(
            data: MediaQueryData(
              size: size,
              textScaler: TextScaler.linear(scale),
              disableAnimations: still,
            ),
            child: StatefulBuilder(
              builder: (context, set) => Scaffold(
                body: SingleChildScrollView(
                  child: DailyGoalPicker(
                    goal: goal,
                    xpToday: 30,
                    onChanged: (v) => set(() => goal = v),
                  ),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.text('Faltam 20 XP hoje'), findsOneWidget);
      expect(
        tester.getSemantics(find.byKey(const Key('goal-50'))),
        matchesSemantics(
          label: 'Regular, 50 XP por dia',
          isButton: true,
          isSelected: true,
          hasSelectedState: true,
          isInMutuallyExclusiveGroup: true,
          hasTapAction: true,
        ),
      );
      await tester.tap(find.byKey(const Key('goal-80')));
      await tester.pumpAndSettle();
      expect(goal, 80);
      expect(find.text('Faltam 50 XP hoje'), findsOneWidget);
      expect(find.text('≈ 8 acertos por dia · 80 XP'), findsOneWidget);
      await tester.tap(find.byKey(const Key('goal-20')));
      await tester.pumpAndSettle();
      expect(find.text('Concluída hoje: 30 XP'), findsOneWidget);
      expect(tester.takeException(), isNull);
      handle.dispose();
    });
  }

  testWidgets('week bars grow with XP', (tester) async {
    final a = Activity.tryParse(activityJson(xpToday: 40))!;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: WeekBars(activity: a)),
      ),
    );
    final bars = tester
        .widgetList<Container>(
          find.descendant(
            of: find.byType(WeekBars),
            matching: find.byType(Container),
          ),
        )
        .map((c) => c.constraints?.maxHeight ?? 0)
        .toList();
    expect(bars, hasLength(7));
    expect(bars.last, 56);
    expect(bars.first, greaterThan(4));
  });

  group('controller', () {
    late Directory directory;
    late StudyStore db;
    late SwitchAuth auth;
    setUp(() async {
      directory = await Directory.systemTemp.createTemp('nofluxo-rewards-');
      db = await StudyStore.open(
        factory: databaseFactoryFfi,
        path: '${directory.path}/test.db',
      );
      auth = SwitchAuth();
    });
    tearDown(() async {
      auth.dispose();
      await db.close();
      await directory.delete(recursive: true);
    });

    StudyController make(
      MemoryStore store,
      Future<http.Response> Function(http.Request) handler,
    ) => StudyController(
      auth,
      StudyApi(
        Uri.parse('http://127.0.0.1:58433'),
        auth,
        client: MockClient(handler),
      ),
      store,
    );

    test(
      '404 or a foreign payload hide the layer; transient uses cache',
      () async {
        final store = MemoryStore(db.db);
        var status = 404;
        final c = make(
          store,
          (r) async => status == 200
              ? http.Response(jsonEncode(activityJson()), 200)
              : http.Response('<html>404</html>', status),
        );
        expect(await c.activity(), isNull);
        status = 503;
        c.rewardsVersion++;
        expect(await c.activity(), isNull, reason: 'no cache yet');
        status = 200;
        c.rewardsVersion++;
        expect((await c.activity())!.fromCache, isFalse);
        status = 503;
        c.rewardsVersion++;
        final cached = await c.activity();
        expect(cached!.fromCache, isTrue);
        c.dispose();
      },
    );

    test('concurrent callers share one request; fresh value reused', () async {
      final store = MemoryStore(db.db);
      var calls = 0;
      final c = make(store, (r) async {
        calls++;
        return http.Response(jsonEncode(activityJson()), 200);
      });
      final both = await Future.wait([c.activity(), c.activity()]);
      expect(both.every((a) => a?.xpTotal == 340), isTrue);
      expect(calls, 1);
      await c.activity();
      expect(calls, 1, reason: 'reused within 2 s');
      c.rewardsVersion++;
      await c.activity();
      expect(calls, 2, reason: 'an accepted event invalidates the reuse');
      c.dispose();
    });

    test('preferences and activity cache are isolated A → B → A', () async {
      final store = MemoryStore(db.db);
      final c = make(
        store,
        (r) async => http.Response(
          jsonEncode(activityJson(total: auth.user == 'A' ? 500 : 0)),
          200,
        ),
      );
      await Future<void>.delayed(Duration.zero);
      await c.updatePrefs(
        (p) => p.copyWith(goal: 120, gamification: false, lastSubject: 'sa'),
      );
      expect((await c.activity())!.xpTotal, 500);
      auth.change('B');
      await Future<void>.delayed(Duration.zero);
      expect(c.prefs.goal, defaultGoal);
      expect(c.prefs.gamification, isTrue);
      expect(c.prefs.lastSubject, isNull);
      expect(store.values.containsKey('B/activity'), isFalse);
      expect((await c.activity())!.xpTotal, 0);
      auth.change('A');
      await Future<void>.delayed(Duration.zero);
      expect(c.prefs.goal, 120);
      expect(c.prefs.gamification, isFalse);
      c.dispose();
    });

    test(
      'an in-flight activity request cannot land in another account',
      () async {
        final store = MemoryStore(db.db);
        final gate = Completer<void>();
        final c = make(store, (r) async {
          await gate.future;
          return http.Response(jsonEncode(activityJson()), 200);
        });
        final pending = c.activity();
        auth.change('B');
        gate.complete();
        await expectLater(pending, throwsA(isA<AccountChanged>()));
        expect(
          store.values.keys.where((k) => k.endsWith('/activity')),
          isEmpty,
        );
        c.dispose();
      },
    );
  });

  group('home reward layer', () {
    late Directory directory;
    late StudyStore db;
    late SwitchAuth auth;
    setUp(() async {
      directory = await Directory.systemTemp.createTemp('nofluxo-home-');
      db = await StudyStore.open(
        factory: databaseFactoryFfi,
        path: '${directory.path}/test.db',
      );
      auth = SwitchAuth();
    });
    tearDown(() async {
      auth.dispose();
      await db.close();
      await directory.delete(recursive: true);
    });

    Future<StudyController> pump(
      WidgetTester tester, {
      required bool rewards,
      required bool gamification,
    }) async {
      final store = MemoryStore(db.db);
      store.prefsByOwner['A'] = {'gamification': gamification, 'goal': 50};
      final c = StudyController(
        auth,
        StudyApi(
          Uri.parse('http://127.0.0.1:58433'),
          auth,
          client: MockClient((r) async {
            if (r.url.path.endsWith('/activity')) {
              return rewards
                  ? http.Response(jsonEncode(activityJson()), 200)
                  : http.Response('<html>404</html>', 404);
            }
            return http.Response(
              jsonEncode({
                'subjects': [
                  {'id': 'sa', 'title': 'Percurso A', 'kind': 'concurso'},
                ],
              }),
              200,
            );
          }),
        ),
        store,
      );
      await tester.pumpWidget(StudyApp(controller: c));
      await tester.pumpAndSettle();
      return c;
    }

    testWidgets('rewards on: pills, goal and week strip', (tester) async {
      final c = await pump(tester, rewards: true, gamification: true);
      expect(find.byType(StatPills), findsOneWidget);
      expect(find.byType(WeekStrip), findsOneWidget);
      expect(find.text('Faltam 20 XP para a meta'), findsOneWidget);
      expect(find.byKey(const Key('home-continue')), findsOneWidget);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
      c.dispose();
    });

    testWidgets('rewards off: layer hidden, continue kept', (tester) async {
      final c = await pump(tester, rewards: true, gamification: false);
      expect(find.byType(StatPills), findsNothing);
      expect(find.byType(WeekStrip), findsNothing);
      expect(find.textContaining('XP'), findsNothing);
      expect(find.byKey(const Key('home-continue')), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      c.dispose();
    });

    testWidgets('API without /activity: no zeros, continue kept', (
      tester,
    ) async {
      final c = await pump(tester, rewards: false, gamification: true);
      expect(find.byType(StatPills), findsNothing);
      expect(find.textContaining('0 XP'), findsNothing);
      expect(find.byKey(const Key('home-continue')), findsOneWidget);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
      c.dispose();
    });
  });
}
