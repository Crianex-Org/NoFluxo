import 'dart:math';

import 'package:collection/collection.dart';

import '../../integracoes/portal_config.dart';

typedef Json = Map<String, dynamic>;

const _equal = DeepCollectionEquality();
final _random = Random.secure();

String homeId() {
  final bytes = List.generate(16, (_) => _random.nextInt(256));
  bytes[6] = bytes[6] & 0x0f | 0x40;
  bytes[8] = bytes[8] & 0x3f | 0x80;
  final hex = bytes
      .map((byte) => byte.toRadixString(16).padLeft(2, '0'))
      .join();
  return '${hex.substring(0, 8)}-${hex.substring(8, 12)}-'
      '${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20)}';
}

enum HomeCardSize {
  small('Pequeno'),
  medium('Médio'),
  large('Grande');

  const HomeCardSize(this.label);

  final String label;
}

class HomeCard {
  const HomeCard({
    required this.id,
    required this.kind,
    this.version = 1,
    this.settings = const {},
    this.original = const {},
  });

  final String id;
  final String kind;
  final int version;
  final Json settings;
  final Json original;

  HomeCardSize get size =>
      HomeCardSize.values.firstWhereOrNull(
        (format) => format.name == settings['size'],
      ) ??
      switch (kind) {
        'classes' ||
        'deadlines' ||
        'courseNotices' ||
        'calendar' => HomeCardSize.small,
        'week' => HomeCardSize.large,
        _ => HomeCardSize.medium,
      };

  factory HomeCard.fromJson(Json data) => HomeCard(
    id: data['id'] as String,
    kind: data['kind'] as String,
    version: data['version'] as int,
    settings: Json.from(data['settings'] as Map),
    original: data,
  );

  Json toJson() => {
    ...original,
    'id': id,
    'kind': kind,
    'version': version,
    'settings': settings,
  };
}

class HomeDeadline {
  const HomeDeadline(this.id, this.fields);

  final String id;
  final Json fields;

  String get title => fields['title'] as String;
  String? get course => fields['course'] as String?;
  bool get completed => fields['completed'] as bool;
  DateTime get date => DateTime.parse(fields['due_date'] as String);
  DateTime? get time => DateTime.tryParse(fields['due_at'] as String? ?? '');

  factory HomeDeadline.fromJson(Json data) =>
      HomeDeadline(data['id'] as String, {
        'title': data['title'],
        'course': data['course'],
        'due_date': data['due_date'],
        'due_at': DateTime.tryParse(
          data['due_at'] as String? ?? '',
        )?.toUtc().toIso8601String(),
        'completed': data['completed'],
      });

  Json toJson() => {...fields, 'id': id};
}

class HomeSnapshot {
  const HomeSnapshot({
    this.revision = 0,
    this.layout,
    this.deadlines = const [],
  });

  final int revision;
  final Json? layout;
  final List<HomeDeadline> deadlines;

  static const initialCards = [
    HomeCard(id: 'classes', kind: 'classes'),
    HomeCard(id: 'deadlines', kind: 'deadlines'),
    if (portalIntegrationsEnabled) ...[
      HomeCard(id: 'academic-grades', kind: 'academicGrades'),
      HomeCard(id: 'course-notices', kind: 'courseNotices'),
      HomeCard(id: 'academic-calendar', kind: 'calendar'),
    ],
    HomeCard(id: 'notices', kind: 'notices'),
  ];

  List<HomeCard> get cards => layout == null
      ? initialCards
      : (layout!['cards'] as List)
            .map((card) => HomeCard.fromJson(Json.from(card as Map)))
            .toList();

  Json get classRule => Json.from(layout?['class_rule'] as Map? ?? const {});

  factory HomeSnapshot.fromJson(Json json) => HomeSnapshot(
    revision: json['revision'] as int,
    layout: json['layout'] as Json?,
    deadlines: (json['deadlines'] as List)
        .map((item) => HomeDeadline.fromJson(Json.from(item as Map)))
        .toList(),
  );

  Json toJson() => {
    'revision': revision,
    'layout': layout,
    'deadlines': deadlines.map((item) => item.toJson()).toList(),
  };

  HomeSnapshot withCards(List<HomeCard> cards, {Json? classRule}) =>
      HomeSnapshot(
        revision: revision,
        deadlines: deadlines,
        layout: {
          ...?layout,
          'version': 1,
          'cards': cards.map((card) => card.toJson()).toList(),
          'class_rule': ?(classRule ?? layout?['class_rule']),
        },
      );

  HomeSnapshot withDeadline(String id, Json? next) => HomeSnapshot(
    revision: revision,
    layout: layout,
    deadlines: [
      for (final deadline in deadlines)
        if (deadline.id != id) deadline,
      if (next != null) HomeDeadline(id, next),
    ],
  );
}

class HomeEdit {
  HomeEdit(this.type, this.target, this.before, this.after, {String? id})
    : id = id ?? homeId();

  final String id;
  final String type;
  final String target;
  final Object? before;
  final Object? after;

  factory HomeEdit.fromJson(Json data) => HomeEdit(
    data['type'] as String,
    data['target'] as String,
    data['before'],
    data['after'],
    id: data['id'] as String,
  );

  Json toJson() => {
    'id': id,
    'type': type,
    'target': target,
    'before': before,
    'after': after,
  };

  /// Reapply a single intent. A null result means the user must choose
  /// whether to keep the pending edit. Forced replay still requires its target.
  HomeSnapshot? apply(HomeSnapshot current, {bool force = false}) {
    bool matches(Object? value) =>
        force || _equal.equals(value, before) || _equal.equals(value, after);

    if (type.startsWith('deadline_')) {
      final existing = current.deadlines.firstWhereOrNull(
        (deadline) => deadline.id == target,
      );
      if (type == 'deadline_create') {
        return existing == null || matches(existing.fields)
            ? current.withDeadline(target, after as Json)
            : null;
      }
      if (type == 'deadline_delete') {
        return existing == null || matches(existing.fields)
            ? current.withDeadline(target, null)
            : null;
      }
      if (existing == null) return null;
      final oldFields = before as Json;
      final newFields = after as Json;
      final compatible = newFields.keys.every(
        (key) =>
            force ||
            _equal.equals(existing.fields[key], oldFields[key]) ||
            _equal.equals(existing.fields[key], newFields[key]),
      );
      return compatible
          ? current.withDeadline(target, {...existing.fields, ...newFields})
          : null;
    }

    final cards = [...current.cards];
    final index = cards.indexWhere((card) => card.id == target);
    final card = index < 0 ? null : cards[index];
    switch (type) {
      case 'add':
        if (card != null) return current;
        final added = HomeCard.fromJson(after as Json);
        if (cards.any((item) => item.kind == added.kind)) return current;
        cards.add(added);
      case 'remove':
        if (card == null) return current;
        if (!matches(card.toJson())) return null;
        cards.removeAt(index);
      case 'move':
        if (card == null) return null;
        cards.removeAt(index);
        final anchor = cards.indexWhere((item) => item.id == after);
        if (anchor < 0 && after != null && !force) return null;
        cards.insert(anchor < 0 ? cards.length : anchor, card);
      case 'reminder':
      case 'size':
        if (card == null || !matches(card.settings[type])) return null;
        cards[index] = HomeCard(
          id: card.id,
          kind: card.kind,
          version: card.version,
          original: card.original,
          settings: {...card.settings, type: after},
        );
      case 'class_rule':
        if (!matches(current.classRule)) return null;
        return current.withCards(cards, classRule: after as Json);
      default:
        throw FormatException('Invalid Home edit: $type');
    }
    return current.withCards(cards);
  }

  Json changeFor(HomeSnapshot next) {
    if (!type.startsWith('deadline_')) {
      return {'type': 'layout', 'value': next.layout};
    }
    final deadline = next.deadlines.firstWhereOrNull(
      (item) => item.id == target,
    );
    return {
      'type': switch (type) {
        'deadline_create' => 'create_deadline',
        'deadline_delete' => 'delete_deadline',
        _ => 'edit_deadline',
      },
      'id': target,
      'value': deadline?.fields,
    };
  }
}

class HomeRecord {
  const HomeRecord({
    this.confirmed = const HomeSnapshot(),
    this.pending = const [],
  });

  final HomeSnapshot confirmed;
  final List<HomeEdit> pending;

  HomeSnapshot get visible => pending.fold(confirmed, (current, edit) {
    return edit.apply(current, force: true) ?? current;
  });

  factory HomeRecord.fromJson(Json json) => HomeRecord(
    confirmed: HomeSnapshot.fromJson(json['confirmed'] as Json),
    pending: (json['pending'] as List)
        .map((item) => HomeEdit.fromJson(item as Json))
        .toList(),
  );

  Json toJson() => {
    'confirmed': confirmed.toJson(),
    'pending': pending.map((edit) => edit.toJson()).toList(),
  };
}
