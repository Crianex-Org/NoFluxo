import 'dart:async';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/data/store.dart';
import 'package:nofluxo_estudos/main.dart';
import 'package:nofluxo_estudos/ui/common.dart';
import 'package:nofluxo_estudos/ui/community.dart';
import 'package:nofluxo_estudos/ui/session_ui.dart';
import 'package:nofluxo_estudos/ui/theme.dart';

class TestAuth extends AuthGateway {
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

/// Memory store whose answer for every slot is controlled by the test.
class AnswerStore extends StudyStore {
  AnswerStore(super.db);
  // Preferences stay in memory like the rest of this fake.
  final prefsByOwner = <String, Json>{};
  @override
  Future<Json?> prefs(String owner) async => prefsByOwner[owner];
  @override
  Future<void> setPrefs(String owner, Json value) async {
    prefsByOwner[owner] = value;
  }

  final values = <String, Json>{};
  Json? answer;
  @override
  Future<void> cache(String owner, String key, Json value) async {
    values['$owner/$key'] = value;
  }

  @override
  Future<Json?> cached(String owner, String key) async => values['$owner/$key'];
  @override
  Future<Json?> forSlot(String owner, String slot) async => answer;
  @override
  Future<List<Json>> sessions(String owner) async => [];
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

Widget themed(Widget child, {Brightness brightness = Brightness.light}) =>
    MaterialApp(
      theme: studyTheme(brightness),
      home: Scaffold(body: child),
    );

Json session(List<Json?> acks) => {
  'id': 'session',
  'subject_id': 'subject',
  'mode': 'practice',
  'slots': [
    for (var i = 0; i < acks.length; i++)
      {
        'id': 'slot-$i',
        'ack': acks[i],
        'item_id': 'item-$i',
        'question': {
          'stem': 'Question $i',
          'format': 'CE',
          'item_id': 'item-$i',
        },
      },
  ],
};

void main() {
  sqfliteFfiInit();

  group('FeedbackPanel', () {
    final action = FilledButton(onPressed: () {}, child: const Text('Go'));
    testWidgets('idle shows only the action and no verdict', (tester) async {
      await tester.pumpWidget(
        themed(FeedbackPanel(kind: FeedbackKind.idle, action: action)),
      );
      expect(find.text('Go'), findsOneWidget);
      expect(find.byKey(const Key('correct-answer-label')), findsNothing);
      for (final p in praise) {
        expect(find.text(p), findsNothing);
      }
    });
    testWidgets('pending keeps the exact offline sentence', (tester) async {
      await tester.pumpWidget(
        themed(FeedbackPanel(kind: FeedbackKind.pending, action: action)),
      );
      expect(
        find.text(
          'Resposta salva. A correção ficará disponível ao sincronizar.',
        ),
        findsOneWidget,
      );
      expect(find.byKey(const Key('correct-answer-label')), findsNothing);
    });
    testWidgets('correct praises without revealing a label', (tester) async {
      await tester.pumpWidget(
        themed(
          FeedbackPanel(
            kind: FeedbackKind.correct,
            praiseIndex: 2,
            correctAnswer: 'B',
            action: action,
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text(praise[2]), findsOneWidget);
      expect(find.byKey(const Key('correct-answer-label')), findsNothing);
    });
    testWidgets('incorrect shows a plain correct-answer Text', (tester) async {
      await tester.pumpWidget(
        themed(
          FeedbackPanel(
            kind: FeedbackKind.incorrect,
            correctAnswer: 'Errado',
            action: action,
          ),
        ),
      );
      await tester.pumpAndSettle();
      final label = tester.widget<Text>(
        find.byKey(const Key('correct-answer-label')),
      );
      expect(label.data, 'Resposta correta: Errado.');
      expect(find.text('Vamos rever esta questão'), findsOneWidget);
    });
    testWidgets('large text keeps the panel bounded and scrollable', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(320, 568);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(
        MediaQuery(
          data: const MediaQueryData(
            size: Size(320, 568),
            textScaler: TextScaler.linear(2),
          ),
          child: themed(
            Align(
              alignment: Alignment.bottomCenter,
              child: FeedbackPanel(
                kind: FeedbackKind.incorrect,
                correctAnswer: 'Uma alternativa bem longa para quebrar linhas',
                action: action,
              ),
            ),
            brightness: Brightness.dark,
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(
        tester.getSize(find.byType(FeedbackPanel)).height,
        lessThanOrEqualTo(568 * .48 + 1),
      );
    });
  });

  testWidgets('ChunkyButton face fills a stretched column like its lip', (
    tester,
  ) async {
    await tester.pumpWidget(
      themed(
        SizedBox(
          width: 300,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              ChunkyButton(
                buttonKey: const Key('cta'),
                onPressed: () {},
                child: const Text('Go'),
              ),
            ],
          ),
        ),
      ),
    );
    expect(tester.getSize(find.byKey(const Key('cta'))).width, 300);
    expect(tester.widget(find.byKey(const Key('cta'))), isA<FilledButton>());
  });

  group('AnswerChoice verdicts', () {
    Future<void> pumpChoice(WidgetTester tester, {required bool reveals}) =>
        tester.pumpWidget(
          themed(
            AnswerChoice(
              text: 'Certo',
              selected: true,
              verdict: false,
              revealsVerdict: reveals,
              onTap: null,
            ),
          ),
        );

    testWidgets('practice shows the server verdict', (tester) async {
      await pumpChoice(tester, reveals: true);
      expect(find.byIcon(Icons.cancel_rounded), findsOneWidget);
    });
    testWidgets('simulado never shows a verdict', (tester) async {
      await pumpChoice(tester, reveals: false);
      expect(find.byIcon(Icons.cancel_rounded), findsNothing);
      expect(find.byIcon(Icons.check_circle_rounded), findsNothing);
      expect(find.byIcon(Icons.radio_button_checked_rounded), findsOneWidget);
    });
    test('the exam screen opts out of verdicts', () {
      final source = File('lib/ui/community.dart').readAsStringSync();
      expect(
        source,
        contains(RegExp(r"section: 'simulado',\s+revealsVerdict: false,")),
      );
      expect(ExamScreen, isNotNull);
    });
  });

  group('SessionTally', () {
    test('stars need every answer graded and at least five questions', () {
      expect(
        const SessionTally(
          total: 10,
          correct: 10,
          graded: 10,
          pending: 0,
        ).stars,
        3,
      );
      expect(
        const SessionTally(total: 10, correct: 8, graded: 10, pending: 0).stars,
        2,
      );
      expect(
        const SessionTally(total: 10, correct: 6, graded: 10, pending: 0).stars,
        1,
      );
      expect(
        const SessionTally(total: 10, correct: 9, graded: 9, pending: 1).stars,
        0,
      );
      expect(
        const SessionTally(total: 1, correct: 1, graded: 1, pending: 0).stars,
        0,
      );
    });
    test('headline follows the score, never guessing pending answers', () {
      expect(
        const SessionTally(
          total: 10,
          correct: 10,
          graded: 10,
          pending: 0,
        ).headline,
        'Gabaritou!',
      );
      expect(
        const SessionTally(
          total: 10,
          correct: 2,
          graded: 10,
          pending: 0,
        ).headline,
        'Vamos revisar juntos?',
      );
      expect(
        const SessionTally(
          total: 10,
          correct: 5,
          graded: 6,
          pending: 4,
        ).headline,
        'Atividade concluída',
      );
    });
    test('topic change prefers mastery, then prior knowledge', () {
      expect(
        topicChange({'mastered': false}, {'mastered': true}),
        'Tópico dominado',
      );
      expect(
        topicChange({'known': false}, {'known': true, 'learned': true}),
        'Conhecimento prévio reconhecido',
      );
      expect(topicChange({'learned': true}, {'learned': true}), isNull);
      expect(recentLabel({'valid_attempts': 14, 'last10_correct': 8}), '8/10');
    });
  });

  group('SessionScreen', () {
    late Directory directory;
    late StudyStore store;
    late TestAuth auth;
    StudyController? controller;
    setUp(() async {
      directory = await Directory.systemTemp.createTemp('nofluxo-session-');
      store = await StudyStore.open(
        factory: databaseFactoryFfi,
        path: '${directory.path}/test.db',
      );
      auth = TestAuth();
    });
    tearDown(() async {
      controller?.dispose();
      controller = null;
      auth.dispose();
      await store.close();
      await directory.delete(recursive: true);
    });

    Future<AnswerStore> open(WidgetTester tester, Json value) async {
      final memory = AnswerStore(store.db);
      await memory.cache('A', 'session/session', value);
      controller = StudyController(
        auth,
        StudyApi(
          Uri.parse('http://127.0.0.1:58430'),
          auth,
          client: MockClient(
            (request) async => http.Response(
              // Comments are on, so the question shows its "Comentários" button.
              request.url.path.endsWith('/community/status')
                  ? '{"comments":true,"rules_version":"v1"}'
                  : '{"subjects":[]}',
              200,
            ),
          ),
        ),
        memory,
      );
      await tester.pumpWidget(StudyApp(controller: controller!));
      await tester.pumpAndSettle();
      final router = GoRouter.of(tester.element(find.byType(StudyShell)));
      unawaited(router.push('/session/session'));
      await tester.pumpAndSettle();
      return memory;
    }

    testWidgets('reopening a finished session shows a static summary', (
      tester,
    ) async {
      final ack = {'event_id': 'e', 'correct': true, 'explanation': 'x'};
      final memory = await open(tester, session([ack, ack]));
      memory.answer = {'state': 'acked', 'ack': ack};
      await tester.pumpAndSettle();
      final summary = tester.widget<SessionSummary>(
        find.byType(SessionSummary),
      );
      expect(summary.celebrate, isFalse);
      expect(summary.tally.correct, 2);
      expect(find.byKey(const Key('session-done')), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      controller!.dispose();
      controller = null;
    });

    testWidgets('answering the last slot here celebrates once', (tester) async {
      final memory = await open(tester, session([null]));
      memory.answer = {
        'event_id': 'e',
        'state': 'acked',
        'body': {'answer': true},
        'ack': {
          'event_id': 'e',
          'correct': false,
          'correct_answer': false,
          'explanation': 'Because',
        },
      };
      controller!.operationResult.value = {
        ...memory.answer!,
        'kind': 'attempt',
        'slot_id': 'slot-0',
        'body': {'answer': true, 'session_id': 'session'},
      };
      await tester.pumpAndSettle();
      expect(find.text('Resposta correta: Errado.'), findsOneWidget);
      // The tinted panel never covers the comments action in the body.
      await tester.ensureVisible(find.byKey(const Key('question-comments')));
      await tester.pumpAndSettle();
      final comments = tester.getRect(
        find.byKey(const Key('question-comments')),
      );
      final panel = tester.getRect(find.byType(FeedbackPanel));
      expect(comments.bottom, lessThanOrEqualTo(panel.top));
      await tester.tap(find.byKey(const Key('next-question')));
      await tester.pumpAndSettle();
      final summary = tester.widget<SessionSummary>(
        find.byType(SessionSummary),
      );
      expect(summary.celebrate, isTrue);
      expect(summary.tally.graded, 1);
      expect(summary.tally.correct, 0);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
      controller!.dispose();
      controller = null;
    });
  });
}
