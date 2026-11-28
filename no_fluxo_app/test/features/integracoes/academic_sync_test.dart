import 'dart:async';

import 'package:flutter_test/flutter_test.dart';

import 'package:no_fluxo_app/features/integracoes/data/academic_record.dart';
import 'package:no_fluxo_app/features/integracoes/data/academic_sync.dart';
import 'package:no_fluxo_app/features/integracoes/data/portal_credentials.dart';
import 'package:no_fluxo_app/features/integracoes/data/portal_login.dart';

import 'integracoes_screen_test.dart' show MemoryHomeStorage, MemoryVault;
import 'portal_login_test.dart' show credentials;

class _Vault extends MemoryVault {
  final snapshots = <(String, AcademicPortal), String>{};

  @override
  Future<String?> readSnapshot(String scope, AcademicPortal portal) async =>
      snapshots[(scope, portal)];

  @override
  Future<void> writeSnapshot(
    String scope,
    AcademicPortal portal,
    String data,
  ) async {
    snapshots[(scope, portal)] = data;
  }

  @override
  Future<void> removeSnapshot(String scope, AcademicPortal portal) async {
    snapshots.remove((scope, portal));
  }
}

class _Reader extends PortalLogin {
  _Reader(this.result);

  final PortalReadResult result;

  @override
  Future<PortalReadResult> read(
    AcademicPortal portal,
    Future<PortalCredentials?> Function() credentials, {
    required PortalSession session,
  }) async => result;
}

class _PendingReader extends PortalLogin {
  final started = Completer<void>();
  final response = Completer<PortalReadResult>();
  bool wasCancelled = false;

  @override
  Future<PortalReadResult> read(
    AcademicPortal portal,
    Future<PortalCredentials?> Function() credentials, {
    required PortalSession session,
  }) {
    started.complete();
    return response.future;
  }

  @override
  void cancel() {
    wasCancelled = true;
    super.cancel();
  }
}

void main() {
  test(
    'a short background budget cancels a slow portal without a write',
    () async {
      const portal = AcademicPortal.sigaa;
      final vault = _Vault();
      final reader = _PendingReader();
      final events = <String>[];
      await vault.save('student', portal, credentials);
      final sync = AcademicSync(
        scope: (key: 'student', subject: null),
        active: () => true,
        storage: MemoryHomeStorage(),
        vault: vault,
        session: PortalSession.new,
        login: () => reader,
      );
      addTearDown(sync.dispose);

      await sync.refreshConnectedInBackground(
        limit: const Duration(milliseconds: 60),
        report: events.add,
      );
      expect(reader.wasCancelled, true);
      expect(events, contains('sigaa_timedOut'));
      expect(vault.snapshots, isEmpty);
    },
  );

  test(
    'a background response cannot write after the local scope changes',
    () async {
      const portal = AcademicPortal.sigaa;
      final vault = _Vault();
      final reader = _PendingReader();
      var scopeIsCurrent = true;
      await vault.save('student', portal, credentials);
      final sync = AcademicSync(
        scope: (key: 'student', subject: null),
        active: () => true,
        guardScope: () async => scopeIsCurrent,
        storage: MemoryHomeStorage(),
        vault: vault,
        session: PortalSession.new,
        login: () => reader,
      );
      addTearDown(sync.dispose);

      final run = sync.refreshPortal(portal);
      await reader.started.future;
      scopeIsCurrent = false;
      reader.response.complete(
        const PortalReadResult(PortalLoginResult.authenticated, {
          AcademicKind.enrolledClass: [],
        }),
      );
      await run;
      expect(vault.snapshots, isEmpty);
    },
  );

  test(
    'refresh preserves cached notices and local read status across reopen and disconnect',
    () async {
      const first = AcademicRecord(
        id: '1',
        kind: AcademicKind.announcement,
        source: 'Aprender3',
        title: 'Primeiro aviso',
      );
      const next = AcademicRecord(
        id: '2',
        kind: AcademicKind.announcement,
        source: 'Aprender3',
        title: 'Segundo aviso',
      );
      const portal = AcademicPortal.aprender3;
      final vault = _Vault();
      final session = PortalSession(portal);
      var result = const PortalReadResult(PortalLoginResult.authenticated, {
        AcademicKind.announcement: [first],
      });

      AcademicSync open(String key) => AcademicSync(
        scope: (key: key, subject: null),
        active: () => true,
        storage: MemoryHomeStorage(),
        vault: vault,
        session: (_) => session,
        login: () => _Reader(result),
      );

      await vault.save('student', portal, credentials);
      final sync = open('student');
      await sync.refreshPortal(portal);
      expect(sync.unread, 0);
      result = const PortalReadResult(PortalLoginResult.authenticated, {
        AcademicKind.announcement: [first, next],
      });
      await sync.refreshPortal(portal, force: true);
      expect(sync.isUnread(next), true);
      await sync.markRead(next);
      await sync.refreshPortal(portal, force: true);
      expect(sync.unread, 0);
      result = const PortalReadResult(PortalLoginResult.timedOut, {});
      await sync.refreshPortal(portal, force: true);
      expect(sync.records(AcademicKind.announcement), hasLength(2));
      expect(sync.incomplete(AcademicKind.announcement), true);
      sync.dispose();

      final reopened = open('student');
      await reopened.start();
      expect(reopened.records(AcademicKind.announcement), hasLength(2));
      expect(reopened.unread, 0);
      final other = open('other');
      await other.start();
      expect(other.records(AcademicKind.announcement), isEmpty);
      other.dispose();

      await reopened.updateCredentials(portal, null);
      expect(reopened.records(AcademicKind.announcement), isEmpty);
      expect(vault.snapshots, isEmpty);
      reopened.dispose();
    },
  );

  test(
    'class attendance overlays the official grades without deleting either source',
    () async {
      const portal = AcademicPortal.sigaa;
      const grade = AcademicRecord(
        id: '2026.2:ABC1001:',
        kind: AcademicKind.grade,
        source: 'SIGAA',
        title: 'Disciplina A',
        code: 'ABC1001',
        term: '2026.2',
        grade: 'MS',
      );
      const absence = AcademicRecord(
        id: '2026.2:ABC1001:02',
        kind: AcademicKind.attendance,
        source: 'SIGAA',
        title: 'Disciplina A',
        code: 'ABC1001',
        term: '2026.2',
        section: '02',
        absences: 10,
        registeredClasses: 65,
        presentClasses: 55,
      );
      const zero = AcademicRecord(
        id: '2026.2:ABC1002:01',
        kind: AcademicKind.attendance,
        source: 'SIGAA',
        title: 'Disciplina B',
        code: 'ABC1002',
        term: '2026.2',
        section: '01',
        absences: 0,
        registeredClasses: 32,
        presentClasses: 32,
      );
      final vault = _Vault();
      await vault.save('student', portal, credentials);
      final session = PortalSession(portal);
      var result = const PortalReadResult(PortalLoginResult.authenticated, {
        AcademicKind.grade: [grade],
        AcademicKind.attendance: [absence, zero],
      });
      final sync = AcademicSync(
        scope: (key: 'student', subject: null),
        active: () => true,
        storage: MemoryHomeStorage(),
        vault: vault,
        session: (_) => session,
        login: () => _Reader(result),
      );
      addTearDown(sync.dispose);
      await sync.refreshPortal(portal, force: true);
      final records = sync.records(AcademicKind.grade);
      expect(records, hasLength(2));
      expect(records.first.grade, 'MS');
      expect(records.first.section, '02');
      expect(records.first.absences, 10);
      expect(records.first.presentClasses, 55);
      expect(records.last.absences, 0);
      expect(sync.updated(AcademicKind.grade), isNotNull);

      result = const PortalReadResult(
        PortalLoginResult.authenticated,
        {
          AcademicKind.grade: [grade],
        },
        partial: {AcademicKind.attendance},
      );
      await sync.refreshPortal(portal, force: true);
      expect(sync.incomplete(AcademicKind.grade), isTrue);
      expect(sync.records(AcademicKind.grade).map((row) => row.absences), [
        10,
        0,
      ]);
    },
  );
}
