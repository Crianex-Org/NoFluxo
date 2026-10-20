import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/ui/common.dart';
import 'package:nofluxo_estudos/ui/screens.dart';
import 'package:nofluxo_estudos/ui/theme.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'review_test.dart' show ReviewAuth, RouterMemoryStore;

void main() {
  setUpAll(sqfliteFfiInit);
  late Database db;
  setUp(() async {
    db = await databaseFactoryFfi.openDatabase(inMemoryDatabasePath);
  });
  tearDown(() async {
    await db.close();
  });
  for (final brightness in Brightness.values) {
    testWidgets(
      'long study labels and answers remain usable at 320px / 200% in $brightness',
      (tester) async {
        tester.view.physicalSize = const Size(320, 960);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        var tapped = false;
        var selected = false;
        await tester.pumpWidget(
          MaterialApp(
            theme: studyTheme(brightness),
            home: MediaQuery(
              data: const MediaQueryData(
                size: Size(320, 960),
                textScaler: TextScaler.linear(2),
              ),
              child: StatefulBuilder(
                builder: (context, setState) => StudyPage(
                  title: 'Conteúdos',
                  children: [
                    const StudyIntro(
                      title:
                          'Gerenciamento de redes, infraestrutura e serviços de tecnologia da informação',
                    ),
                    StudyTile(
                      title:
                          'Políticas e configuração de servidores de domínio',
                      subtitle:
                          '20 questões · 1 teoria. Revisão de procedimentos e conceitos essenciais.',
                      icon: Icons.menu_book,
                      onTap: () => tapped = true,
                    ),
                    AnswerChoice(
                      key: const Key('long-answer'),
                      text:
                          'Certo. Todos os componentes descritos precisam ser avaliados em conjunto antes de escolher uma configuração.',
                      selected: selected,
                      onTap: () => setState(() => selected = !selected),
                    ),
                  ],
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        final row = find.text(
          'Políticas e configuração de servidores de domínio',
        );
        await tester.scrollUntilVisible(row, 180);
        await tester.ensureVisible(row);
        await tester.pumpAndSettle();
        await tester.tap(row);
        expect(tapped, true);
        await tester.scrollUntilVisible(
          find.byKey(const Key('long-answer')),
          180,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.ensureVisible(find.byKey(const Key('long-answer')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('long-answer')));
        await tester.pumpAndSettle();
        expect(selected, true);
        expect(
          tester
              .widget<AnswerChoice>(find.byKey(const Key('long-answer')))
              .selected,
          true,
        );
        expect(tester.takeException(), isNull);
      },
    );
  }
  testWidgets(
    'course overview preserves exact published title and opens the selected subject',
    (tester) async {
      final auth = ReviewAuth();
      final client = MockClient(
        (request) async => http.Response(
          jsonEncode({
            'subjects': [
              {'id': 'cgu', 'title': 'CGU — Infraestrutura de TI'},
            ],
          }),
          200,
          headers: {'content-type': 'application/json; charset=utf-8'},
        ),
      );
      final c = StudyController(
        auth,
        StudyApi(Uri.parse('http://localhost'), auth, client: client),
        RouterMemoryStore(db),
      );
      final router = GoRouter(
        routes: [
          GoRoute(
            path: '/',
            builder: (_, _) => SubjectsScreen(c: c),
          ),
          GoRoute(
            path: '/subject/:id',
            builder: (_, state) =>
                Scaffold(body: Text('Selected ${state.pathParameters['id']}')),
          ),
        ],
      );
      try {
        await tester.pumpWidget(
          MaterialApp.router(
            theme: studyTheme(Brightness.light),
            routerConfig: router,
          ),
        );
        await tester.pumpAndSettle();
        await tester.runAsync(() async {
          await Future<void>.delayed(const Duration(milliseconds: 20));
        });
        await tester.pumpAndSettle();
        await tester.scrollUntilVisible(
          find.byKey(const Key('subject-cgu')),
          150,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.ensureVisible(find.byKey(const Key('subject-cgu')));
        await tester.pumpAndSettle();
        expect(find.text('CGU — Infraestrutura de TI'), findsOneWidget);

        await tester.tap(find.byKey(const Key('subject-cgu')));
        await tester.pumpAndSettle();
        expect(find.text('Selected cgu'), findsOneWidget);
        expect(tester.takeException(), isNull);
      } finally {
        await tester.pumpWidget(const SizedBox());
        router.dispose();
        c.dispose();
        auth.dispose();
        client.close();
      }
    },
  );
  testWidgets(
    'completion progress provides a way back to study without reopening the finished session',
    (tester) async {
      final auth = ReviewAuth();
      final client = MockClient(
        (_) async => http.Response(
          '{"topics":[]}',
          200,
          headers: {'content-type': 'application/json'},
        ),
      );
      final c = StudyController(
        auth,
        StudyApi(Uri.parse('http://localhost'), auth, client: client),
        RouterMemoryStore(db),
      );
      final router = GoRouter(
        routes: [
          GoRoute(
            path: '/',
            builder: (_, _) => ProgressScreen(c: c, subject: 'course'),
          ),
          GoRoute(
            path: '/study',
            builder: (_, _) => const Scaffold(body: Text('Study catalogue')),
          ),
        ],
      );
      try {
        await tester.pumpWidget(
          MaterialApp.router(
            theme: studyTheme(Brightness.light),
            routerConfig: router,
          ),
        );
        await tester.runAsync(
          () => Future<void>.delayed(const Duration(milliseconds: 30)),
        );
        await tester.pumpAndSettle();
        expect(router.canPop(), false);
        expect(find.byKey(const Key('progress-home')), findsOneWidget);
        await tester.tap(find.byKey(const Key('progress-home')));
        await tester.pumpAndSettle();
        expect(find.text('Study catalogue'), findsOneWidget);
        expect(
          router.canPop(),
          false,
          reason: 'Returning home must not revive the completed flow',
        );
        expect(tester.takeException(), isNull);
      } finally {
        await tester.pumpWidget(const SizedBox());
        router.dispose();
        c.dispose();
        auth.dispose();
        client.close();
      }
    },
  );
}
