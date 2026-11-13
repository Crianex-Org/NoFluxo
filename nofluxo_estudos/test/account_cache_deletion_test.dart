import 'package:flutter_test/flutter_test.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:nofluxo_estudos/data/store.dart';

void main() {
  setUpAll(sqfliteFfiInit);
  test(
    'confirmed account removal erases only that owner and preserves device identity',
    () async {
      final store = await StudyStore.open(
        factory: databaseFactoryFfi,
        path: inMemoryDatabasePath,
      );
      final device = await store.device();
      for (final owner in ['A', 'B']) {
        await store.cache(owner, 'subjects', {'private': owner});
        await store.setPrefs(owner, {'private': owner});
        await store.db.insert('operations', {
          'owner': owner,
          'event_id': 'event-$owner',
          'kind': 'answer',
          'body': '{}',
          'state': 'pending',
        });
        await store.db.insert('counters', {
          'owner': owner,
          'day': '2026-10-30',
          'section': 'study',
          'code': 'test',
          'count': 1,
          'total': 1,
          'max': 1,
        });
        await store.db.insert('telemetry', {
          'owner': owner,
          'sequence': 1,
          'body': '{}',
        });
        for (final prefix in ['sequence', 'dropped']) {
          await store.db.insert('meta', {
            'key': '$prefix/$owner',
            'value': '1',
          });
        }
      }
      await store.removeAccount('A');
      for (final table in ['cache', 'operations', 'counters', 'telemetry']) {
        expect(
          await store.db.query(table, where: 'owner=?', whereArgs: ['A']),
          isEmpty,
        );
        expect(
          await store.db.query(table, where: 'owner=?', whereArgs: ['B']),
          hasLength(1),
        );
      }
      expect(await store.prefs('A'), isNull);
      expect(await store.prefs('B'), {'private': 'B'});
      expect(await store.device(), device);
      expect(
        await store.db.query(
          'meta',
          where: 'key IN (?,?)',
          whereArgs: ['sequence/A', 'dropped/A'],
        ),
        isEmpty,
      );
      await store.removeAccount('A');
      expect(await store.cached('B', 'subjects'), {'private': 'B'});
      await store.close();
    },
  );
}
