import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:flutter/semantics.dart';
import 'package:nofluxo_estudos/ui/path_ui.dart';
import 'package:nofluxo_estudos/ui/rewards_ui.dart';
import 'package:nofluxo_estudos/ui/marks.dart';
import 'package:nofluxo_estudos/data/rewards.dart';
import 'package:nofluxo_estudos/ui/theme.dart';

Json node(String id, String? parent, int position, {String? topic}) => {
  'id': id,
  'parent_id': parent,
  'position': position,
  'title': 'Título $id',
  'topic_revision_id': topic,
};

void main() {
  // root ─ unit1 ─ t1        (unit with leaves → inlined)
  //      ├ unit2 ─ t2, t3
  //      ├ t4                (direct leaf)
  //      └ deep ─ sub ─ t5   (deeper branch → link)
  final nodes = [
    node('unit1', null, 0),
    node('t1', 'unit1', 0, topic: 'T1'),
    node('unit2', null, 1),
    node('t2', 'unit2', 0, topic: 'T2'),
    node('t3', 'unit2', 1, topic: 'T3'),
    node('t4', null, 2, topic: 'T4'),
    node('deep', null, 3),
    node('sub', 'deep', 0),
    node('t5', 'sub', 0, topic: 'T5'),
  ];

  test('units holding leaves are inlined; deeper branches stay links', () {
    final entries = pathEntries(nodes, null);
    expect(entries.map((e) => e.node['id']), [
      'unit1',
      't1',
      'unit2',
      't2',
      't3',
      't4',
      'deep',
    ]);
    expect((entries[0] as UnitEntry).inline, isTrue);
    expect((entries.last as UnitEntry).inline, isFalse);
  });

  test('state precedence follows the projection', () {
    expect(nodeState(null), NodeState.notStarted);
    expect(nodeState({'valid_attempts': 3}), NodeState.inProgress);
    expect(
      nodeState({'valid_attempts': 3, 'learned': true}),
      NodeState.learned,
    );
    expect(nodeState({'learned': true, 'mastered': true}), NodeState.mastered);
  });

  test('suggestion respects prerequisites and never locks', () {
    final entries = pathEntries(nodes, null);
    final progress = {
      'T1': {'learned': true},
    };
    // t2 requires the whole deep branch (t5), which is not learned yet.
    final prereq = [
      {'node_id': 't2', 'required_node_id': 'deep'},
    ];
    expect(suggestedTopic(nodes, entries, progress, prereq), 't3');
    // Everything blocked → fall back to program order.
    final all = [
      for (final t in ['t2', 't3', 't4'])
        {'node_id': t, 'required_node_id': 'deep'},
    ];
    expect(suggestedTopic(nodes, entries, progress, all), 't2');
    expect(
      suggestedTopic(nodes, entries, {
        for (final t in ['T1', 'T2', 'T3', 'T4']) t: {'learned': true},
      }, const []),
      isNull,
    );
  });

  test('topic code and name come from real curriculum titles', () {
    for (final (title, code, name) in [
      (
        '1.1 Estado, governo e administração; autoridade, legitimidade e poder',
        '1.1',
        'Estado, governo e administração; autoridade, legitimidade e poder',
      ),
      ('6 Continuidade e recuperação', '6', 'Continuidade e recuperação'),
      ('2.3.1.4 Subitem profundo', '2.3.1.4', 'Subitem profundo'),
      (
        'Liberdade de expressão e imprensa',
        null,
        'Liberdade de expressão e imprensa',
      ),
      ('2026 Lei de acesso', null, '2026 Lei de acesso'),
      ('Unidade 4', null, 'Unidade 4'),
    ]) {
      expect(topicCode(title), (code, name), reason: title);
    }
    expect(isUnitLabel('Unidade 12'), isTrue);
    expect(isUnitLabel('Unidade de medida'), isFalse);
  });

  for (final reduce in [false, true]) {
    testWidgets('ofensiva mark animates once, then idles (reduce: $reduce)', (
      tester,
    ) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: studyTheme(Brightness.light),
          builder: (context, child) => MediaQuery(
            data: MediaQuery.of(context).copyWith(disableAnimations: reduce),
            child: child!,
          ),
          home: const Scaffold(body: Center(child: OfensivaIgnite(days: 4))),
        ),
      );
      if (reduce) {
        expect(tester.binding.transientCallbackCount, 0);
      }
      await tester.pumpAndSettle();
      expect(tester.binding.transientCallbackCount, 0);
      expect(find.text('4'), findsOneWidget);
      expect(find.text('dias de estudo'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('unit header is announced as a header with progress', (
    tester,
  ) async {
    final handle = tester.ensureSemantics();
    await tester.pumpWidget(
      MaterialApp(
        theme: studyTheme(Brightness.light),
        home: const Scaffold(
          body: UnitHeader(title: 'Unidade 1', learned: 1, total: 2),
        ),
      ),
    );
    expect(find.text('UNIDADE 1'), findsOneWidget);
    expect(
      tester.getSemantics(find.byType(UnitHeader)),
      matchesSemantics(label: 'Unidade 1, 1 de 2 aprendidos', isHeader: true),
    );
    handle.dispose();
  });

  test('ofensiva hero day survives the prefs round trip', () {
    final prefs = const StudyPrefs().copyWith(streakShownDay: '2026-10-15');
    expect(StudyPrefs.fromJson(prefs.toJson()).streakShownDay, '2026-10-15');
  });

  testWidgets('path nodes expose a tap action to assistive tech', (
    tester,
  ) async {
    final handle = tester.ensureSemantics();
    var taps = 0;
    await tester.pumpWidget(
      MaterialApp(
        theme: studyTheme(Brightness.light),
        home: Scaffold(
          body: Center(
            child: StudyMateriaCard(
              title: 'Tópico',
              state: NodeState.learned,
              onTap: () => taps++,
            ),
          ),
        ),
      ),
    );
    final node = tester.getSemantics(find.bySemanticsLabel(RegExp('Tópico')));
    expect(node.getSemanticsData().hasAction(SemanticsAction.tap), isTrue);
    tester.semantics.tap(find.semantics.byLabel(RegExp('Tópico')));
    await tester.pump();
    expect(taps, 1);
    handle.dispose();
  });

  testWidgets('confetti is skipped and disposes cleanly under Reduce Motion', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: studyTheme(Brightness.light),
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(context).copyWith(disableAnimations: true),
          child: child!,
        ),
        home: const Scaffold(body: ConfettiBurst()),
      ),
    );
    await tester.pumpWidget(const SizedBox());
    expect(tester.takeException(), isNull);
  });

  testWidgets('a failed review lookup never reads as "Tudo em dia"', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: studyTheme(Brightness.light),
        home: const Scaffold(
          body: ReviewHero(total: 0, complete: true, failed: true),
        ),
      ),
    );
    expect(find.text('Tudo em dia!'), findsNothing);
    expect(find.text('Revisões indisponíveis'), findsOneWidget);
  });

  for (final brightness in Brightness.values) {
    testWidgets('path node and card fit 320pt at 200% ($brightness)', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(320, 568);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      var studied = false;
      await tester.pumpWidget(
        MaterialApp(
          theme: studyTheme(brightness),
          builder: (context, child) => MediaQuery(
            data: MediaQuery.of(
              context,
            ).copyWith(textScaler: const TextScaler.linear(2)),
            child: child!,
          ),
          home: Scaffold(
            body: ListView(
              children: [
                const UnitHeader(
                  title:
                      'Fundamentos de governança, riscos e integridade pública e privada',
                  learned: 1,
                  total: 4,
                ),
                Builder(
                  builder: (context) => Center(
                    child: StudyMateriaCard(
                      title:
                          '1.1 Estado, governo e administração; autoridade e poder',
                      state: NodeState.inProgress,
                      current: true,
                      questions: 20,
                      recent: '5/10',
                      onTap: () {
                        final box = context.findRenderObject() as RenderBox;
                        showNodeCard(
                          context,
                          anchor: box.localToGlobal(Offset.zero) & box.size,
                          title: 'Um título longo de conteúdo para quebrar',
                          state: NodeState.inProgress,
                          meta: '20 questões · 1 teoria',
                          recent: '5/10',
                          current: true,
                          onStudy: () => studied = true,
                        );
                      },
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.bySemanticsLabel(RegExp('sugerido agora')), findsOneWidget);
      await tester.ensureVisible(find.byType(StudyMateriaCard));
      await tester.pumpAndSettle();
      await tester.tap(find.byType(StudyMateriaCard));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      final card = tester.getRect(
        find
            .ancestor(
              of: find.text('Estudar este conteúdo'),
              matching: find.byType(Material),
            )
            .first,
      );
      expect(card.left, greaterThanOrEqualTo(0));
      expect(card.right, lessThanOrEqualTo(320));
      await tester.ensureVisible(find.text('Estudar este conteúdo'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Estudar este conteúdo'));
      await tester.pumpAndSettle();
      expect(studied, isTrue);
      expect(find.text('Estudar este conteúdo'), findsNothing);
    });
  }
}
