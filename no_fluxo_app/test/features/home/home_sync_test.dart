import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:no_fluxo_app/features/home/data/home_controller.dart';
import 'package:no_fluxo_app/features/home/data/home_storage.dart';
import 'package:no_fluxo_app/features/home/data/home_sources.dart';
import 'package:no_fluxo_app/features/home/data/home_transport.dart';
import 'package:no_fluxo_app/features/home/domain/home_state.dart';
import 'package:no_fluxo_app/features/integracoes/data/academic_record.dart';

class _Storage implements HomeStorage {
  final values = <(String, String), String>{};

  @override
  Future<Json?> read(String scope, String key) async {
    final value = values[(scope, key)];
    return value == null ? null : jsonDecode(value) as Json;
  }

  @override
  Future<void> write(String scope, String key, Json value) async {
    values[(scope, key)] = jsonEncode(value);
  }
}

class _Server implements HomeTransport {
  String? active = 'student';
  HomeSnapshot state = const HomeSnapshot();
  final receipts = <String>{};
  Completer<void>? wait;
  bool offline = false;
  bool loseAcknowledgement = false;

  @override
  bool isActive(String subject) => active == subject;

  @override
  Future<({HomeSnapshot snapshot, Set<String> acknowledged})> fetch(
    String subject,
    List<String> pending,
  ) async {
    final snapshot = state;
    final acknowledged = receipts.intersection(pending.toSet());
    await wait?.future;
    if (offline) throw StateError('offline');
    return (snapshot: snapshot, acknowledged: acknowledged);
  }

  @override
  Future<void> save(
    String subject,
    int revision,
    HomeEdit edit,
    Json change,
  ) async {
    if (offline) throw StateError('offline');
    if (state.revision != revision || receipts.contains(edit.id)) return;
    final next = edit.apply(state, force: true)!;
    state = HomeSnapshot(
      revision: state.revision + 1,
      layout: next.layout,
      deadlines: next.deadlines,
    );
    receipts.add(edit.id);
    if (loseAcknowledgement) {
      loseAcknowledgement = false;
      offline = true;
      throw StateError('receipt lost');
    }
  }
}

const _scope = (key: 'test:student', subject: 'student');
const _guest = (key: 'test:guest', subject: null);

Future<void> _until(bool Function() done) async {
  for (var attempt = 0; attempt < 120; attempt++) {
    if (done()) return;
    await Future<void>.delayed(Duration.zero);
  }
  fail('Condition never became true');
}

void main() {
  test('size replays onto server layout without replacing a reminder', () {
    const card = HomeCard(id: 'classes', kind: 'classes');
    expect(card.size, HomeCardSize.small);
    final server = const HomeSnapshot().withCards([
      const HomeCard(
        id: 'classes',
        kind: 'classes',
        settings: {
          'reminder': {'enabled': true},
          'future_option': true,
        },
      ),
    ]);
    final resized = HomeEdit('size', 'classes', null, 'large').apply(server)!;
    final restored = HomeSnapshot.fromJson(resized.toJson()).cards.single;
    expect(restored.size, HomeCardSize.large);
    expect(restored.settings['reminder'], {'enabled': true});
    expect(restored.settings['future_option'], true);
    expect(HomeEdit('size', 'classes', null, 'medium').apply(resized), isNull);
    expect(const HomeSnapshot().withCards([]).cards, isEmpty);
  });

  test('cached current SIGAA classes supply the timetable offline', () {
    const classRow = AcademicRecord(
      id: 'active',
      kind: AcademicKind.enrolledClass,
      source: 'SIGAA',
      code: 'ABC001',
      title: 'Disciplina',
      section: '02',
      term: '2026.2',
      schedule: '35T23',
      room: 'Sala 1',
    );
    const past = AcademicRecord(
      id: 'past',
      kind: AcademicKind.enrolledClass,
      source: 'SIGAA',
      code: 'ABC002',
      title: 'Outra disciplina',
      section: '01',
      term: '2026.1',
      schedule: '2M12',
    );
    final row = projectPortalSchedule([classRow, past], [], '2026.2').single;
    expect(row.horario, '35T23');
    expect(row.local, 'Sala 1');
    expect(row.idTurmas, lessThan(0));
    expect(
      projectPortalSchedule([classRow], [], '2026.2').single.idTurmas,
      row.idTurmas,
    );
  });

  test(
    'cached Home renders immediately and slower server read preserves an edit',
    () async {
      final storage = _Storage();
      final server = _Server()
        ..state = const HomeSnapshot(revision: 1).withCards([
          ...HomeSnapshot.initialCards,
          const HomeCard(id: 'week', kind: 'week'),
        ])
        ..wait = Completer<void>();
      final controller = HomeController(
        scope: _scope,
        storage: storage,
        transport: server,
      );
      addTearDown(controller.dispose);
      await controller.start();
      expect(
        controller.record!.visible.cards.map((card) => card.id),
        HomeSnapshot.initialCards.map((card) => card.id),
      );
      await controller.edit(HomeEdit('move', 'notices', null, 'classes'));
      expect(controller.record!.visible.cards.first.id, 'notices');
      server.wait!.complete();
      await _until(
        () => controller.record!.pending.isEmpty && server.state.revision == 2,
      );
      expect(controller.record!.visible.cards.map((card) => card.id), [
        'notices',
        for (final card in HomeSnapshot.initialCards)
          if (card.id != 'notices') card.id,
        'week',
      ]);
    },
  );

  test(
    'offline queue survives restart and a lost acknowledgement is deduplicated',
    () async {
      final storage = _Storage();
      final server = _Server()..offline = true;
      final first = HomeController(
        scope: _scope,
        storage: storage,
        transport: server,
      );
      await first.start();
      final edit = HomeEdit(
        'remove',
        'classes',
        HomeSnapshot.initialCards.first.toJson(),
        null,
      );
      await first.edit(edit);
      await _until(() => first.syncError);
      expect(first.record!.pending.single.id, edit.id);
      first.dispose();

      server
        ..offline = false
        ..loseAcknowledgement = true;
      final second = HomeController(
        scope: _scope,
        storage: storage,
        transport: server,
      );
      addTearDown(second.dispose);
      await second.start();
      expect(
        second.record!.visible.cards.any((card) => card.id == 'classes'),
        isFalse,
      );
      await _until(() => second.syncError && server.state.revision == 1);
      server.offline = false;
      await second.refresh();
      expect(second.record!.pending, isEmpty);
      expect(server.receipts, {edit.id});
      expect(server.state.revision, 1);
    },
  );

  test(
    'guest can deliberately remove all cards without affecting account cache',
    () async {
      final storage = _Storage();
      final server = _Server();
      final guest = HomeController(
        scope: _guest,
        storage: storage,
        transport: server,
      );
      await guest.start();
      for (final card in HomeSnapshot.initialCards) {
        await guest.edit(HomeEdit('remove', card.id, card.toJson(), null));
      }
      guest.dispose();

      final reload = HomeController(
        scope: _guest,
        storage: storage,
        transport: server,
      );
      addTearDown(reload.dispose);
      await reload.start();
      expect(reload.record!.visible.cards, isEmpty);
      expect(await storage.read(_scope.key, 'home-v1'), isNull);
      expect(server.receipts, isEmpty);
    },
  );

  test(
    'concurrent edits to different deadline fields merge, same field conflicts',
    () {
      const values = <String, dynamic>{
        'title': 'Original',
        'course': 'MAT',
        'due_date': '2026-12-02',
        'due_at': null,
        'completed': false,
      };
      final snapshot = const HomeSnapshot().withDeadline('one', {
        ...values,
        'completed': true,
      });
      final title = HomeEdit('deadline_patch', 'one', values, {
        'title': 'Prova',
      });
      final merged = title.apply(snapshot)!;
      expect(merged.deadlines.single.completed, isTrue);
      expect(merged.deadlines.single.title, 'Prova');
      expect(
        title.apply(
          merged.withDeadline('one', {...values, 'title': 'Trabalho'}),
        ),
        isNull,
      );
      expect(
        title.apply(merged.withDeadline('one', null), force: true),
        isNull,
      );
    },
  );

  test('late data is ignored after closing the scope', () async {
    final storage = _Storage();
    final server = _Server()
      ..state = const HomeSnapshot(revision: 1)
      ..wait = Completer<void>();
    final controller = HomeController(
      scope: _scope,
      storage: storage,
      transport: server,
    );
    await controller.start();
    server.active = 'another';
    server.wait!.complete();
    await Future<void>.delayed(Duration.zero);
    expect(await storage.read(_scope.key, 'home-v1'), isNull);
    controller.dispose();
  });
}
