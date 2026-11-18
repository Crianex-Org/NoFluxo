import 'dart:convert';
import 'package:flutter/foundation.dart'
    show debugDefaultTargetPlatformOverride;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
// ignore: depend_on_referenced_packages
import 'package:webview_flutter_platform_interface/webview_flutter_platform_interface.dart';
import 'package:nofluxo_estudos/data/store.dart';
import 'package:nofluxo_estudos/ui/explanation_viewer.dart';
import 'package:nofluxo_estudos/ui/reader.dart';
import 'package:nofluxo_estudos/ui/session_ui.dart';
import 'package:nofluxo_estudos/ui/theme.dart';
import '../integration_test/support/explanation_fixture.dart';
import 'review_test.dart' show ReaderTestPlatform;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  sqfliteFfiInit();
  setUp(() {
    WebViewPlatform.instance = ReaderTestPlatform();
    // Real MathJax rendering is verified on native; these tests exercise the
    // reader bridge and drawer navigation without asset IO in fake widget time.
    rootBundle.evict('assets/mathjax/tex-svg-full.js');
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMessageHandler(
          'flutter/assets',
          (message) async => ByteData.sublistView(
            Uint8List.fromList(utf8.encode('// trusted protocol fixture')),
          ),
        );
  });
  tearDown(() {
    rootBundle.evict('assets/mathjax/tex-svg-full.js');
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMessageHandler('flutter/assets', null);
  });

  Future<void> settleIO(WidgetTester tester) async {
    // SQLite FFI executes outside FakeAsync. Allow the actual controller/store
    // round trip to complete rather than replacing persistence with a stub.
    for (var i = 0; i < 10; i++) {
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 20)),
      );
      await tester.pump(const Duration(milliseconds: 100));
    }
    await tester.pump(const Duration(seconds: 1));
  }

  Future<ExplanationFixture> fixture(WidgetTester tester) async =>
      (await tester.runAsync(() async {
        final store = await StudyStore.open(
          factory: databaseFactoryFfi,
          path: ':memory:',
        );
        return ExplanationFixture.create(store);
      }))!;

  Future<void> tap(WidgetTester tester, Finder finder) async {
    if (finder.evaluate().isEmpty) {
      // The real question list builds off-screen alternatives lazily.
      await tester.scrollUntilVisible(
        finder,
        180,
        scrollable: find.byType(Scrollable).first,
      );
    }
    await tester.ensureVisible(finder.first);
    await settleIO(tester);
    await tester.tap(finder.first);
    await settleIO(tester);
  }

  test('all five option explanations have an explicit content source', () {
    final data = AnswerExplanationData(
      question: explanationQuestion,
      acknowledgment: {
        'correct': false,
        'correct_answer': 'B',
        'explanation': explanationSolution,
        'distractor_explanations': explanationDistractors,
      },
    );
    for (final option in data.options) {
      expect(data.optionExplanation(option['id']), isNotEmpty);
    }
    expect(data.optionExplanation('B'), explanationSolution);
  });

  testWidgets('drawer paginates and preserves position per alternative', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: studyTheme(Brightness.light),
        home: Scaffold(
          body: AnswerExplanationButton(
            data: AnswerExplanationData(
              question: explanationQuestion,
              acknowledgment: {
                'correct': false,
                'correct_answer': 'B',
                'explanation': explanationSolution,
                'distractor_explanations': explanationDistractors,
              },
              selectedAnswer: 'C',
            ),
          ),
        ),
      ),
    );
    expect(find.byType(ExplanationDrawer), findsNothing);
    await tap(tester, find.byKey(const Key('open-explanation')));
    expect(find.text('Passo 1 de 3'), findsOneWidget);
    expect(
      tester
          .widget<IconButton>(find.byKey(const Key('explanation-previous')))
          .onPressed,
      isNull,
    );
    await tap(tester, find.byKey(const Key('explanation-next')));
    expect(find.text('Passo 2 de 3'), findsOneWidget);
    await tap(tester, find.text('Alternativas'));
    expect(
      find.text('Alternativa C · Incorreta · Sua resposta'),
      findsOneWidget,
    );
    expect(find.text('Passo 1 de 2'), findsOneWidget);
    await tap(tester, find.byKey(const Key('explain-option-B')));
    expect(find.text('Alternativa B · Correta'), findsOneWidget);
    await tap(tester, find.byKey(const Key('explanation-next')));
    await tap(tester, find.text('Resolução'));
    expect(find.text('Passo 2 de 3'), findsOneWidget);
    await tap(tester, find.byKey(const Key('close-explanation')));
    expect(find.byType(ExplanationDrawer), findsNothing);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets(
    'rapid taps create one drawer and system back only dismisses it',
    (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: studyTheme(Brightness.light),
          home: Scaffold(
            body: AnswerExplanationButton(
              data: AnswerExplanationData(
                question: explanationQuestion,
                acknowledgment: {
                  'correct': true,
                  'correct_answer': 'B',
                  'explanation': explanationSolution,
                },
              ),
            ),
          ),
        ),
      );
      final button = find.byKey(const Key('open-explanation'));
      await tester.tap(button);
      await tester.tap(button, warnIfMissed: false);
      await settleIO(tester);
      expect(find.byType(ExplanationDrawer), findsOneWidget);
      final context = tester.element(find.byType(ExplanationDrawer));
      Navigator.of(context).pop();
      await settleIO(tester);
      expect(find.byType(ExplanationDrawer), findsNothing);
      expect(tester.widget<TextButton>(button).onPressed, isNotNull);
      await tester.pumpWidget(const SizedBox());
    },
  );

  testWidgets('unacknowledged payload cannot open explanations', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: AnswerExplanationButton(
            data: AnswerExplanationData(
              question: explanationQuestion,
              acknowledgment: {'explanation': explanationSolution},
            ),
          ),
        ),
      ),
    );
    expect(
      tester
          .widget<TextButton>(find.byKey(const Key('open-explanation')))
          .onPressed,
      isNull,
    );
    expect(find.byType(ExplanationDrawer), findsNothing);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('legacy missing option metadata offers the real solution', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: studyTheme(Brightness.dark),
        home: Scaffold(
          body: AnswerExplanationButton(
            data: AnswerExplanationData(
              question: explanationQuestion,
              acknowledgment: {
                'correct': false,
                'correct_answer': 'B',
                'explanation': 'Solução original.',
              },
              selectedAnswer: 'A',
            ),
          ),
        ),
      ),
    );
    await tap(tester, find.byKey(const Key('open-explanation')));
    expect(find.text('Passo 1 de 1'), findsOneWidget);
    await tap(tester, find.text('Alternativas'));
    await tester.scrollUntilVisible(
      find.text('Esta alternativa ainda não tem uma explicação individual.'),
      80,
      scrollable: find
          .descendant(
            of: find.byKey(const Key('explanation-scroll')),
            matching: find.byType(Scrollable),
          )
          .first,
    );
    await settleIO(tester);
    expect(
      find.text('Esta alternativa ainda não tem uma explicação individual.'),
      findsOneWidget,
    );
    await tap(tester, find.text('Consultar a resolução'));
    expect(find.text('Passo 1 de 1'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets(
    'accepted quiz answer opens reader without advancing or resubmitting',
    (tester) async {
      final sample = await fixture(tester);
      addTearDown(() async {
        await tester.pumpWidget(const SizedBox());
        await tester.runAsync(sample.dispose);
      });
      await tester.pumpWidget(sample.app());
      await tester.pumpAndSettle();
      await tap(tester, find.byKey(const Key('preview-start')));
      expect(find.byKey(const Key('open-explanation')), findsNothing);
      await tap(tester, find.byKey(const Key('answer-C')));
      await tap(tester, find.byKey(const Key('confirm-answer')));
      expect(sample.answers, 1);
      expect(
        find
            .byType(RichStudyText)
            .evaluate()
            .any(
              (e) => (e.widget as RichStudyText).source == explanationSolution,
            ),
        false,
      );
      await tap(tester, find.byKey(const Key('open-explanation')));
      expect(find.byType(ExplanationDrawer), findsOneWidget);
      await tap(tester, find.byKey(const Key('close-explanation')));
      expect(sample.answers, 1);
      expect(find.byKey(const Key('question-0')), findsOneWidget);
      await tap(tester, find.byKey(const Key('next-question')));
      expect(find.byKey(const Key('question-1')), findsOneWidget);
      expect(find.byKey(const Key('open-explanation')), findsNothing);
      await tester.pumpWidget(const SizedBox());
    },
  );

  testWidgets('pending offline answer exposes no explanation', (tester) async {
    final sample = await fixture(tester);
    addTearDown(() async {
      await tester.pumpWidget(const SizedBox());
      await tester.runAsync(sample.dispose);
    });
    await tester.pumpWidget(sample.app());
    await tester.pumpAndSettle();
    await tap(tester, find.byKey(const Key('preview-start')));
    sample.offline = true;
    await tap(tester, find.byKey(const Key('answer-C')));
    await tap(tester, find.byKey(const Key('confirm-answer')));
    expect(find.byKey(const Key('open-explanation')), findsNothing);
    expect(find.byType(ExplanationDrawer), findsNothing);
    expect(sample.answers, 0);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets(
    'accepted cached history keeps every option explanation offline',
    (tester) async {
      final sample = await fixture(tester);
      addTearDown(() async {
        await tester.pumpWidget(const SizedBox());
        await tester.runAsync(sample.dispose);
      });
      await tester.pumpWidget(sample.app());
      await settleIO(tester);
      await tap(tester, find.byKey(const Key('preview-start')));
      await tap(tester, find.byKey(const Key('answer-C')));
      await tap(tester, find.byKey(const Key('confirm-answer')));
      expect(sample.answers, 1);
      sample.offline = true;
      sample.router.go('/history');
      await settleIO(tester);
      await tap(
        tester,
        find.byKey(const Key('history-explanation-preview-slot-1')),
      );
      expect(find.byType(ExplanationDrawer), findsOneWidget);
      await tap(tester, find.text('Alternativas'));
      for (final key in ['A', 'B', 'C', 'D', 'E']) {
        await tap(tester, find.byKey(Key('explain-option-$key')));
        expect(
          find.text(
            key == 'C'
                ? 'Alternativa C · Incorreta · Sua resposta'
                : 'Alternativa $key · ${key == 'B' ? 'Correta' : 'Incorreta'}',
          ),
          findsOneWidget,
        );
        expect(
          find.text(
            'Esta alternativa ainda não tem uma explicação individual.',
          ),
          findsNothing,
        );
      }
      expect(sample.answers, 1);
      await tester.pumpWidget(const SizedBox());
    },
  );

  for (final platform in [TargetPlatform.iOS, TargetPlatform.android]) {
    testWidgets('open drawer follows theme and text scale on $platform', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(320, 568);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      debugDefaultTargetPlatformOverride = platform;
      try {
        final sample = await fixture(tester);
        addTearDown(() async {
          await tester.pumpWidget(const SizedBox());
          await tester.runAsync(sample.dispose);
        });
        // Match the actual session behind the sheet, including FeedbackPanel.
        // Reduce Motion must be active before the drawer changes theme/scale.
        sample.reduceMotion.value = true;
        await tester.pumpWidget(sample.app());
        await settleIO(tester);
        await tap(tester, find.byKey(const Key('preview-start')));
        await tap(tester, find.byKey(const Key('answer-C')));
        await tap(tester, find.byKey(const Key('confirm-answer')));
        expect(sample.answers, 1);
        await tap(tester, find.byKey(const Key('open-explanation')));
        final originalDrawerState = tester.state(
          find.byType(ExplanationDrawer),
        );

        void expectCurrentAppearance(Brightness brightness, double scale) {
          final drawer = tester.element(find.byType(ExplanationDrawer));
          final theme = Theme.of(drawer);
          expect(theme.brightness, brightness);
          expect(MediaQuery.disableAnimationsOf(drawer), isTrue);
          expect(
            find.descendant(
              of: find.byType(FeedbackPanel, skipOffstage: false),
              matching: find.byType(AnimatedSize, skipOffstage: false),
            ),
            findsNothing,
          );
          expect(MediaQuery.textScalerOf(drawer).scale(1), scale);
          final expectedSurface =
              theme.bottomSheetTheme.backgroundColor ??
              theme.colorScheme.surfaceContainerLow;
          expect(theme.scaffoldBackgroundColor, expectedSurface);
          final sheetMaterial = tester.widget<Material>(
            find
                .descendant(
                  of: find.byType(BottomSheet),
                  matching: find.byType(Material),
                )
                .first,
          );
          expect(sheetMaterial.color, expectedSurface);
          for (final element
              in find
                  .descendant(
                    of: find.byType(ExplanationDrawer),
                    matching: find.byType(TheoryReader),
                  )
                  .evaluate()) {
            final reader = element.widget as TheoryReader;
            expect(reader.backgroundColor, isNull);
            expect(Theme.of(element).scaffoldBackgroundColor, expectedSurface);
            if (reader.panelBackgroundColor != null) {
              expect(
                reader.panelBackgroundColor,
                theme.colorScheme.primaryContainer,
              );
            }
          }
          expect(
            tester.state(find.byType(ExplanationDrawer)),
            same(originalDrawerState),
          );
          expect(
            find.byKey(const Key('explanation-next')).hitTestable(),
            findsOneWidget,
          );
          expect(tester.takeException(), isNull);
        }

        expectCurrentAppearance(Brightness.light, 1);
        sample.brightness.value = Brightness.dark;
        await settleIO(tester);
        expectCurrentAppearance(Brightness.dark, 1);
        sample.scale.value = 2;
        await settleIO(tester);
        expectCurrentAppearance(Brightness.dark, 2);
        await tap(tester, find.text('Alternativas'));
        expect(find.text('Passo 1 de 2'), findsOneWidget);
        sample.brightness.value = Brightness.light;
        sample.scale.value = 1;
        await settleIO(tester);
        expectCurrentAppearance(Brightness.light, 1);
        expect(find.text('Passo 1 de 2'), findsOneWidget);
        await tap(tester, find.byKey(const Key('close-explanation')));
        expect(find.byType(ExplanationDrawer), findsNothing);
        await tester.pumpWidget(const SizedBox());
      } finally {
        debugDefaultTargetPlatformOverride = null;
      }
    });
  }

  for (final platform in [TargetPlatform.iOS, TargetPlatform.android]) {
    for (final size in [const Size(320, 568), const Size(844, 390)]) {
      testWidgets('large text keeps drawer usable on $platform at $size', (
        tester,
      ) async {
        tester.view.physicalSize = size;
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.reset);
        await tester.pumpWidget(
          MaterialApp(
            theme: studyTheme(Brightness.dark).copyWith(platform: platform),
            builder: (context, child) => MediaQuery(
              data: MediaQuery.of(
                context,
              ).copyWith(textScaler: const TextScaler.linear(2)),
              child: child!,
            ),
            home: Scaffold(
              body: AnswerExplanationButton(
                data: AnswerExplanationData(
                  question: explanationQuestion,
                  acknowledgment: {
                    'correct': false,
                    'correct_answer': 'B',
                    'explanation': explanationSolution,
                    'distractor_explanations': explanationDistractors,
                  },
                ),
              ),
            ),
          ),
        );
        await tap(tester, find.byKey(const Key('open-explanation')));
        expect(tester.takeException(), isNull);
        expect(
          find.byKey(const Key('explanation-next')).hitTestable(),
          findsOneWidget,
        );
        await tap(tester, find.text('Alternativas'));
        expect(find.text('Passo 1 de 2'), findsOneWidget);
        await tap(tester, find.byKey(const Key('explanation-next')));
        expect(find.text('Passo 2 de 2'), findsOneWidget);
        expect(tester.takeException(), isNull);
        await tap(tester, find.byKey(const Key('explanation-next')));
        expect(find.byType(ExplanationDrawer), findsNothing);
        await tester.pumpWidget(const SizedBox());
      });
    }
  }
}
