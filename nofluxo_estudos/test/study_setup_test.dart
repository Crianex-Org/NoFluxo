import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/data/course_groups.dart';
import 'package:nofluxo_estudos/data/study_setup.dart';
import 'package:nofluxo_estudos/main.dart';
import 'package:nofluxo_estudos/ui/study_setup.dart';
import 'package:nofluxo_estudos/ui/theme.dart';
import 'review_test.dart' show ReviewAuth, RouterMemoryStore;

class SetupAuth extends ReviewAuth {
  final setups = <String, StudySetup>{};
  bool fail = false;
  Completer<void>? pending;
  int saves = 0;
  @override
  bool get supportsStudySetup => true;
  @override
  StudySetup? get studySetup => setups[account];
  @override
  Future<void> saveStudySetup(StudySetup value) async {
    final id = account!;
    saves++;
    await pending?.future;
    if (fail) throw StateError('offline');
    setups[id] = value;
    notifyListeners();
  }
}

const setupCourses = <Json>[
  {
    'id': 'cgu',
    'title': 'CGU · Infraestrutura de TI — Prévia',
    'kind': 'concurso',
  },
  {'id': 'calculo', 'title': 'Cálculo 1', 'kind': 'university'},
  {'id': 'algebra', 'title': 'Álgebra linear', 'kind': 'university_course'},
  {'id': 'hidden', 'title': 'Outro tipo', 'kind': 'unknown'},
];

void main() {
  setUpAll(sqfliteFfiInit);
  late Database db;
  late SetupAuth auth;
  late StudyController c;
  bool catalogFail = false;
  List<Json> courses = setupCourses;
  setUp(() async {
    db = await databaseFactoryFfi.openDatabase(inMemoryDatabasePath);
    auth = SetupAuth();
    catalogFail = false;
    courses = setupCourses;
    final client = MockClient(
      (r) async => http.Response(
        jsonEncode(
          r.url.path.endsWith('/subjects')
              ? catalogFail
                    ? {'error': 'UNAVAILABLE'}
                    : {'subjects': courses}
              : {},
        ),
        r.url.path.endsWith('/subjects') && catalogFail ? 503 : 200,
        headers: {'content-type': 'application/json; charset=utf-8'},
      ),
    );
    c = StudyController(
      auth,
      StudyApi(Uri.parse('http://127.0.0.1'), auth, client: client),
      RouterMemoryStore(db),
    );
  });
  tearDown(() async {
    c.dispose();
    auth.dispose();
    await db.close();
  });

  Future<void> tap(WidgetTester t, String key) async {
    final target = find.byKey(Key(key));
    await t.ensureVisible(target);
    if (key.startsWith('goal-') || key.startsWith('subject-')) {
      // At 200% in landscape a tall row can exceed the viewport; its visible
      // portion must still accept a tap rather than assuming its center fits.
      final viewport = t.getRect(find.byType(SingleChildScrollView).first);
      await t.tapAt(t.getRect(target).intersect(viewport).center);
    } else {
      await t.tap(target);
    }
    await t.pumpAndSettle();
  }

  test('account metadata validates version, group and bounded subject ids', () {
    final value = StudySetup(
      group: CourseGroup.university,
      subjectIds: ['algebra', 'calculo', 'calculo'],
    );
    expect(StudySetup.tryParse(value.toJson())!.subjectIds, {
      'algebra',
      'calculo',
    });
    for (final raw in [
      null,
      {},
      {'version': 1, 'group': 'bad', 'subjects': []},
      {
        'version': 1,
        'group': 'all',
        'subjects': ['cgu'],
      },
      {
        'version': 1,
        'group': 'university',
        'subjects': [1],
      },
      {
        'version': 1,
        'group': 'university',
        'subjects': List.filled(101, 'cgu'),
      },
    ]) {
      expect(StudySetup.tryParse(raw), isNull);
    }
  });

  testWidgets(
    'first login selects CGU; restart and account switches isolate completion',
    (t) async {
      await t.pumpWidget(StudyApp(controller: c));
      await t.pumpAndSettle();
      expect(find.text('O que você quer estudar?'), findsOneWidget);
      expect(
        t
            .widget<FilledButton>(find.byKey(const Key('setup-continue')))
            .onPressed,
        isNull,
      );
      await tap(t, 'goal-concursos');
      await tap(t, 'setup-continue');
      expect(find.text('Cálculo 1'), findsNothing);
      await tap(t, 'subject-cgu');
      await tap(t, 'setup-continue');
      expect(auth.studySetup!.subjectIds, {'cgu'});
      expect(c.prefs.courseGroup, CourseGroup.concursos);
      expect(find.byType(StudySetupScreen), findsNothing);
      final context = t.element(find.byType(Scaffold).first);
      expect(GoRouter.of(context).canPop(), isFalse);
      auth.change('B');
      await t.pumpAndSettle();
      expect(find.byType(StudySetupScreen), findsOneWidget);
      auth.change('A');
      await t.pumpAndSettle();
      expect(find.byType(StudySetupScreen), findsNothing);
      await t.pumpWidget(const SizedBox());
      await t.pumpAndSettle();
      c.dispose();
      c = (await t.runAsync(
        () async => StudyController(
          auth,
          StudyApi(
            Uri.parse('http://127.0.0.1'),
            auth,
            client: MockClient(
              (r) async => http.Response('{"subjects":[]}', 200),
            ),
          ),
          RouterMemoryStore(db),
        ),
      ))!;
      await t.pumpWidget(StudyApp(controller: c));
      await t.pumpAndSettle();
      expect(find.byType(StudySetupScreen), findsNothing);
    },
  );

  testWidgets(
    'faculty multiselect, back and goal changes keep a coherent draft',
    (t) async {
      await t.pumpWidget(StudyApp(controller: c));
      await t.pumpAndSettle();
      await tap(t, 'goal-university');
      await tap(t, 'setup-continue');
      expect(find.text('CGU · Infraestrutura de TI — Prévia'), findsNothing);
      await tap(t, 'subject-calculo');
      await tap(t, 'subject-algebra');
      await t.tap(find.byTooltip('Voltar'));
      await t.pumpAndSettle();
      await tap(t, 'setup-continue');
      expect(find.text('2 percursos selecionados'), findsOneWidget);
      await t.tap(find.byTooltip('Voltar'));
      await t.pumpAndSettle();
      await tap(t, 'goal-concursos');
      await tap(t, 'setup-continue');
      expect(find.text('2 percursos selecionados'), findsNothing);
      await tap(t, 'subject-cgu');
      await tap(t, 'setup-continue');
      expect(auth.studySetup!.subjectIds, {'cgu'});
    },
  );

  testWidgets(
    'failed save keeps draft, retries once, and never marks setup complete early',
    (t) async {
      auth.fail = true;
      await t.pumpWidget(StudyApp(controller: c));
      await t.pumpAndSettle();
      await tap(t, 'goal-university');
      await tap(t, 'setup-continue');
      await tap(t, 'subject-calculo');
      await tap(t, 'setup-continue');
      expect(c.needsStudySetup, true);
      expect(auth.studySetup, isNull);
      expect(find.textContaining('Não foi possível salvar'), findsOneWidget);
      auth.fail = false;
      auth.pending = Completer<void>();
      await t.tap(find.byKey(const Key('setup-continue')));
      await t.pump();
      expect(c.needsStudySetup, true);
      expect(
        t
            .widget<FilledButton>(find.byKey(const Key('setup-continue')))
            .onPressed,
        isNull,
      );
      auth.pending!.complete();
      await t.pumpAndSettle();
      expect(auth.saves, 2);
      expect(auth.studySetup!.subjectIds, {'calculo'});
    },
  );

  testWidgets(
    'catalog failure is recoverable and choosing later remains explicit',
    (t) async {
      catalogFail = true;
      await t.pumpWidget(StudyApp(controller: c));
      await t.pumpAndSettle();
      await tap(t, 'goal-concursos');
      await tap(t, 'setup-continue');
      expect(
        find.text('Não foi possível carregar o catálogo.'),
        findsOneWidget,
      );
      catalogFail = false;
      await t.tap(find.text('Tentar novamente'));
      await t.pumpAndSettle();
      expect(find.text('CGU · Infraestrutura de TI — Prévia'), findsOneWidget);
      await tap(t, 'setup-later');
      expect(auth.studySetup!.group, CourseGroup.concursos);
      expect(auth.studySetup!.subjectIds, isEmpty);
    },
  );

  testWidgets(
    'editing can cancel without writing; save keeps router out of initial setup',
    (t) async {
      auth.setups['A'] = StudySetup(
        group: CourseGroup.concursos,
        subjectIds: ['cgu'],
      );
      await t.pumpWidget(StudyApp(controller: c));
      await t.pumpAndSettle();
      var router = GoRouter.of(t.element(find.byType(Scaffold).first));
      unawaited(router.push('/study-preferences'));
      await t.pumpAndSettle();
      await tap(t, 'goal-university');
      await t.tap(find.byTooltip('Voltar'));
      await t.pumpAndSettle();
      expect(auth.saves, 0);
      expect(auth.studySetup!.subjectIds, {'cgu'});
      unawaited(router.push('/study-preferences'));
      await t.pumpAndSettle();
      await tap(t, 'goal-university');
      await tap(t, 'setup-continue');
      await tap(t, 'subject-algebra');
      await tap(t, 'setup-continue');
      expect(auth.studySetup!.subjectIds, {'algebra'});
      expect(find.byType(StudySetupScreen), findsNothing);
    },
  );

  testWidgets('late save cannot apply A preferences to B', (t) async {
    auth.pending = Completer<void>();
    final task = c.completeStudySetup(
      StudySetup(group: CourseGroup.concursos, subjectIds: ['cgu']),
    );
    final assertion = expectLater(task, throwsA(isA<AccountChanged>()));
    auth.change('B');
    await t.pump();
    auth.pending!.complete();
    await assertion;
    await t.pump();
    expect(c.prefs.courseGroup, CourseGroup.all);
    expect(c.needsStudySetup, true);
    expect(auth.studySetup, isNull);
  });

  for (final brightness in Brightness.values) {
    testWidgets(
      '320px landscape and 200% text stay scrollable in $brightness',
      (t) async {
        t.view.physicalSize = const Size(568, 320);
        t.view.devicePixelRatio = 1;
        addTearDown(t.view.resetPhysicalSize);
        addTearDown(t.view.resetDevicePixelRatio);
        await t.pumpWidget(
          MaterialApp(
            theme: studyTheme(brightness),
            builder: (context, child) => MediaQuery(
              data: MediaQuery.of(
                context,
              ).copyWith(textScaler: const TextScaler.linear(2)),
              child: child!,
            ),
            home: StudySetupScreen(c: c),
          ),
        );
        await t.pumpAndSettle();
        await tap(t, 'goal-university');
        await tap(t, 'setup-continue');
        await tap(t, 'subject-calculo');
        expect(t.takeException(), isNull);
        expect(find.text('Começar a estudar'), findsOneWidget);
        await t.pumpWidget(const SizedBox());
      },
    );
  }
}
