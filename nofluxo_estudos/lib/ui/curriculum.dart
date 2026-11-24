import '../data/api.dart';

/// Containment/order projection only. Prerequisites never become access locks.
List<Json> orderedNodes(Iterable<Json> nodes) => nodes.toList()
  ..sort((a, b) {
    final order = ((a['position'] as num?) ?? 0).compareTo(
      (b['position'] as num?) ?? 0,
    );
    if (order != 0) return order;
    final title = '${a['title']}'.compareTo('${b['title']}');
    return title != 0 ? title : '${a['id']}'.compareTo('${b['id']}');
  });
String _name(Object? value) => '$value'
    .replaceFirst(
      RegExp(r'\s*[—–-]\s*Provas anteriores\s*$', caseSensitive: false),
      '',
    )
    .replaceAll(RegExp(r'[·—–-]'), ' ')
    .replaceAll(RegExp(r'\s+'), ' ')
    .trim()
    .toLowerCase();
Json? wrapperRoot(List<Json> nodes, String subjectTitle) {
  final roots = nodes.where((n) => n['parent_id'] == null).toList();
  if (roots.length != 1) return null;
  final root = roots.single;
  return root['topic_revision_id'] == null &&
          _name(root['title']) == _name(subjectTitle)
      ? root
      : null;
}

List<Json> visibleChildren(
  List<Json> nodes,
  String? parent,
  String subjectTitle,
) {
  final effectiveParent = parent ?? wrapperRoot(nodes, subjectTitle)?['id'];
  return orderedNodes(nodes.where((n) => n['parent_id'] == effectiveParent));
}

Json? firstStudyTopic(List<Json> nodes) {
  final children = <String?, List<Json>>{};
  for (final n in nodes) {
    children.putIfAbsent(n['parent_id'] as String?, () => []).add(n);
  }
  final stack = orderedNodes(children[null] ?? []).reversed.toList();
  final seen = <String>{};
  while (stack.isNotEmpty) {
    final node = stack.removeLast();
    if (node['id'] is! String || !seen.add(node['id'])) continue;
    if (node['topic_revision_id'] is String) return node;
    stack.addAll(orderedNodes(children[node['id']] ?? []).reversed);
  }
  return null;
}

List<Json> ancestorPath(List<Json> nodes, Json node) {
  final byId = {for (final n in nodes) n['id']: n};
  final path = <Json>[];
  final seen = <Object?>{node['id']};
  var id = node['parent_id'];
  while (id != null && seen.add(id)) {
    final parent = byId[id];
    if (parent == null) break;
    path.add(parent);
    id = parent['parent_id'];
  }
  return path.reversed.toList();
}

String learnerState(Json topic) => topic['mastered'] == true
    ? 'Dominado'
    : topic['known'] == true
    ? 'Conhecido'
    : topic['learned'] == true
    ? 'Aprendido'
    : (topic['valid_attempts'] as num? ?? 0) > 0 ||
          topic['theory_read'] == true ||
          topic['practice_completed'] == true
    ? 'Em estudo'
    : 'Sem tentativas';
bool inProgressFilter(Json topic, String filter) =>
    filter == 'Todos' ||
    (filter == 'Dominados'
        ? topic['mastered'] == true
        : topic['mastered'] != true && learnerState(topic) != 'Sem tentativas');
String theoryName(Json theory, int ordinal) {
  final match = RegExp(
    r'^#{1,3}\s+(.+?)\s*#*$',
    multiLine: true,
  ).firstMatch('${theory['body_markdown'] ?? ''}');
  return match?.group(1) ?? 'Teoria $ordinal';
}

/// Canonical chapter identity is separate from its editable display title.
Json? chapterForTopic(List<Json> nodes, String topic, String subjectTitle) {
  final placement = orderedNodes(
    nodes.where((n) => n['topic_revision_id'] == topic),
  ).firstOrNull;
  if (placement == null) return null;
  final path = [...ancestorPath(nodes, placement), placement];
  final wrapper = wrapperRoot(nodes, subjectTitle);
  if (path.isNotEmpty && wrapper != null && path.first['id'] == wrapper['id']) {
    path.removeAt(0);
  }
  return path.firstOrNull;
}

String defaultProgressFilter(List<Json> topics, {String? focus}) =>
    focus != null || !topics.any((t) => inProgressFilter(t, 'Em estudo'))
    ? 'Todos'
    : 'Em estudo';

/// Explicit release-backed metadata; display titles never identify an optional unit.
class OptionalPreparation {
  const OptionalPreparation(this.unit, this.topics, this.nodeIds);
  final Json unit;
  final List<Json> topics;
  final Set<String> nodeIds;

  static OptionalPreparation? fromTree(Json data) {
    final metadata = data['optional_preparation'];
    final rawNodes = data['nodes'];
    if (metadata is! Map ||
        rawNodes is! List ||
        metadata['unit_node_id'] is! String ||
        metadata['topic_revision_ids'] is! List) {
      return null;
    }
    final nodes = rawNodes.cast<Json>();
    final unit = nodes
        .where((n) => n['id'] == metadata['unit_node_id'])
        .firstOrNull;
    if (unit == null || unit['topic_revision_id'] != null) return null;
    final ids = <String>{unit['id']};
    final stack = <String>[unit['id']];
    while (stack.isNotEmpty) {
      final parent = stack.removeLast();
      for (final node in nodes.where((n) => n['parent_id'] == parent)) {
        if (node['id'] is String && ids.add(node['id'])) stack.add(node['id']);
      }
    }
    final topics = orderedNodes(
      nodes.where(
        (n) => ids.contains(n['id']) && n['topic_revision_id'] is String,
      ),
    );
    final topicIds = metadata['topic_revision_ids'] as List;
    if (topicIds.any((id) => id is! String)) return null;
    final expected = topicIds.cast<String>().toSet();
    if (expected.length != topicIds.length) return null;
    final actual = topics.map((n) => n['topic_revision_id'] as String).toSet();
    if (expected.isEmpty ||
        actual.length != expected.length ||
        !actual.containsAll(expected)) {
      return null;
    }
    return OptionalPreparation(unit, topics, ids);
  }

  List<Json> withoutPreparation(List<Json> nodes) =>
      nodes.where((n) => !nodeIds.contains(n['id'])).toList();
}
