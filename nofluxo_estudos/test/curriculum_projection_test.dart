import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/ui/curriculum.dart';

Json node(
  String id,
  String? parent,
  int position, {
  String? topic,
  String? title,
}) => {
  'id': id,
  'parent_id': parent,
  'position': position,
  'topic_revision_id': topic,
  'title': title ?? id,
};
void main() {
  test(
    'canonical DFS is stable, preserves branches and input, ignores prerequisite locks',
    () {
      final nodes = [
        node('b1', 'b', 0, topic: 'tB'),
        node('b', 'root', 2),
        node('a1', 'a', 1, topic: 'tA'),
        node('root', null, 0),
        node('a', 'root', 1),
      ];
      final before = jsonEncode(nodes);
      expect(firstStudyTopic(nodes)?['id'], 'a1');
      expect(firstStudyTopic(nodes.reversed.toList())?['id'], 'a1');
      expect(
        orderedNodes(
          nodes.where((n) => n['parent_id'] == 'root'),
        ).map((n) => n['id']),
        ['a', 'b'],
      );
      expect(jsonEncode(nodes), before);
    },
  );
  test(
    'a thousand arbitrary levels preserve exact ancestry without recursion',
    () {
      final nodes = [
        for (var i = 0; i < 1000; i++)
          node(
            '$i',
            i == 0 ? null : '${i - 1}',
            i,
            topic: i == 999 ? 'deep' : null,
          ),
      ];
      expect(firstStudyTopic(nodes)?['topic_revision_id'], 'deep');
      expect(ancestorPath(nodes, nodes.last).length, 999);
      expect(ancestorPath(nodes, nodes.last).first['id'], '0');
    },
  );
  test('only an exact redundant non-assessable root is transparent', () {
    final root = node('root', null, 0, title: 'CGU — Infraestrutura de TI');
    final nodes = [root, node('a', 'root', 0), node('b', 'root', 1)];
    final before = jsonEncode(nodes);
    expect(
      visibleChildren(
        nodes,
        null,
        'CGU · Infraestrutura de TI',
      ).map((n) => n['id']),
      ['a', 'b'],
    );
    expect(visibleChildren(nodes, 'root', 'CGU').map((n) => n['id']), [
      'a',
      'b',
    ]);
    expect(visibleChildren(nodes, null, 'Outro assunto').single['id'], 'root');
    expect(
      wrapperRoot([
        root,
        node('second', null, 1),
      ], 'CGU — Infraestrutura de TI'),
      isNull,
    );
    expect(
      wrapperRoot([
        {...root, 'topic_revision_id': 't'},
      ], 'CGU — Infraestrutura de TI'),
      isNull,
    );
    expect(jsonEncode(nodes), before);
  });
  test('assessable internal nodes and underfilled topics are not hidden', () {
    final root = node('r', null, 0, topic: 'first');
    final nodes = [root, node('c', 'r', 0, topic: 'child')];
    expect(firstStudyTopic(nodes)?['id'], 'r');
    expect(visibleChildren(nodes, 'r', 'r').single['id'], 'c');
  });
  test('cycles and orphans terminate without invented ancestry', () {
    final nodes = [
      node('a', 'b', 0),
      node('b', 'a', 0),
      node('orphan', 'absent', 0, topic: 't'),
    ];
    expect(firstStudyTopic(nodes), isNull);
    expect(ancestorPath(nodes, nodes.first).map((n) => n['id']), ['b']);
    expect(ancestorPath(nodes, nodes.last), isEmpty);
  });
  test(
    'filters use acknowledged flags, not a short perfect window or local evidence',
    () {
      final short = {
        'topic_revision_id': 'short',
        'valid_attempts': 2,
        'last10_correct': 2,
      };
      final mastered = {
        'topic_revision_id': 'm',
        'mastered': true,
        'learned': true,
        'theory_read': true,
      };
      final theory = {'topic_revision_id': 'read', 'theory_read': true};
      expect(learnerState(short), 'Em estudo');
      expect(inProgressFilter(short, 'Dominados'), false);
      expect(inProgressFilter(mastered, 'Dominados'), true);
      expect(inProgressFilter(mastered, 'Em estudo'), false);
      expect(inProgressFilter(theory, 'Em estudo'), true);
      expect(learnerState({'queued_attempts': 10}), 'Sem tentativas');
      expect(inProgressFilter(short, 'Todos'), true);
    },
  );
  test(
    'theory labels use actual authored heading and explicit ordinal fallback',
    () {
      expect(
        theoryName({'body_markdown': '# Camadas de rede\n\nCorpo'}, 1),
        'Camadas de rede',
      );
      expect(theoryName({'summary': 'não é um título'}, 2), 'Teoria 2');
    },
  );
  test(
    'chapter IDs preserve duplicate titles and meaningful multiple roots',
    () {
      final nodes = [
        node('root-a', null, 0, title: 'Mesmo título'),
        node('root-b', null, 1, title: 'Mesmo título'),
        node('a', 'root-a', 0, topic: 'ta'),
        node('b', 'root-b', 0, topic: 'tb'),
      ];
      expect(chapterForTopic(nodes, 'ta', 'Subject')?['id'], 'root-a');
      expect(chapterForTopic(nodes, 'tb', 'Subject')?['id'], 'root-b');
      final wrapped = [
        node('wrapper', null, 0, title: 'Subject'),
        node('chapter', 'wrapper', 0, title: 'Capítulo'),
        node('leaf', 'chapter', 0, topic: 't'),
      ];
      expect(chapterForTopic(wrapped, 't', 'Subject')?['id'], 'chapter');
      expect(chapterForTopic(wrapped, 't', 'Different')?['id'], 'wrapper');
    },
  );
  test(
    'all-mastered or untouched banks default to a populated honest filter',
    () {
      expect(
        defaultProgressFilter([
          {'mastered': true, 'learned': true},
          {'valid_attempts': 0},
        ]),
        'Todos',
      );
      expect(
        defaultProgressFilter([
          {'valid_attempts': 2, 'last10_correct': 2},
        ]),
        'Em estudo',
      );
    },
  );
}
