import 'dart:convert';
import 'package:sqflite/sqflite.dart';
import 'package:uuid/uuid.dart';
import 'api.dart';
import 'app_version.dart';

class StudyStore {
  StudyStore(this.db);
  final Database db;
  static Future<StudyStore> open({
    DatabaseFactory? factory,
    String? path,
  }) async {
    final f = factory ?? databaseFactory;
    final root = path ?? '${await f.getDatabasesPath()}/nofluxo_studies_v1.db';
    final db = await f.openDatabase(
      root,
      options: OpenDatabaseOptions(
        version: 2,
        onCreate: (d, _) async {
          await d.execute(
            'CREATE TABLE cache(owner TEXT NOT NULL, key TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(owner,key))',
          );
          await d.execute(
            'CREATE TABLE operations(seq INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, event_id TEXT NOT NULL, kind TEXT NOT NULL, slot_id TEXT, body TEXT NOT NULL, state TEXT NOT NULL, ack TEXT, UNIQUE(owner,event_id))',
          );
          await _slotIndexes(d);
          await d.execute(
            'CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL)',
          );
          await d.execute(
            'CREATE TABLE counters(owner TEXT NOT NULL, day TEXT NOT NULL, section TEXT NOT NULL, code TEXT NOT NULL, count INTEGER NOT NULL, total INTEGER NOT NULL, max INTEGER NOT NULL, PRIMARY KEY(owner,day,section,code))',
          );
          await d.execute(
            'CREATE TABLE telemetry(owner TEXT NOT NULL, sequence INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(owner,sequence))',
          );
        },
        onUpgrade: (d, old, _) async {
          if (old < 2) {
            await d.execute('ALTER TABLE operations RENAME TO operations_v1');
            await d.execute(
              'CREATE TABLE operations(seq INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, event_id TEXT NOT NULL, kind TEXT NOT NULL, slot_id TEXT, body TEXT NOT NULL, state TEXT NOT NULL, ack TEXT, UNIQUE(owner,event_id))',
            );
            await d.execute(
              'INSERT INTO operations SELECT * FROM operations_v1',
            );
            await d.execute('DROP TABLE operations_v1');
            await _slotIndexes(d);
          }
        },
      ),
    );
    return StudyStore(db);
  }

  static Future<void> _slotIndexes(Database d) async {
    await d.execute(
      "CREATE UNIQUE INDEX study_one_practice_answer ON operations(owner,slot_id) WHERE kind<>'exam'",
    );
    await d.execute(
      'CREATE INDEX study_latest_slot_operation ON operations(owner,slot_id,seq DESC)',
    );
  }

  Future<void> cache(String owner, String key, Json value) => db
      .insert('cache', {
        'owner': owner,
        'key': key,
        'body': jsonEncode(value),
      }, conflictAlgorithm: ConflictAlgorithm.replace)
      .then((_) {});
  Future<Json?> cached(String owner, String key) async {
    final rows = await db.query(
      'cache',
      where: 'owner=? AND key=?',
      whereArgs: [owner, key],
    );
    return rows.isEmpty
        ? null
        : jsonDecode(rows.first['body'] as String) as Json;
  }

  /// Drops every cached comment page of [owner]. Called after block, unblock,
  /// report, delete and rules acceptance, before the reload, so a failed reload
  /// can never bring back what the person just hid (plan 2026-10-18, 6.5).
  Future<void> evictComments(String owner) => db
      .delete(
        'cache',
        where: "owner=? AND key LIKE 'subjects/%/comments%'",
        whereArgs: [owner],
      )
      .then((_) {});

  Future<List<Json>> sessions(String owner) async {
    final rows = await db.query(
      'cache',
      where: 'owner=? AND key LIKE ?',
      whereArgs: [owner, 'session/%'],
    );
    return rows.map((r) => jsonDecode(r['body'] as String) as Json).toList();
  }

  Future<List<Json>> exams(String owner) async => (await db.query(
    'cache',
    where: 'owner=? AND key LIKE ?',
    whereArgs: [owner, 'exams/%'],
  )).map((r) => jsonDecode(r['body'] as String) as Json).toList();
  Future<Json?> forSlot(String owner, String slot) async {
    final rows = await db.query(
      'operations',
      where: 'owner=? AND slot_id=?',
      whereArgs: [owner, slot],
      orderBy: 'seq DESC',
      limit: 1,
    );
    return rows.isEmpty ? null : _op(rows.first);
  }

  Json _op(Map<String, Object?> r) => {
    ...r,
    'body': jsonDecode(r['body'] as String),
    'ack': r['ack'] == null ? null : jsonDecode(r['ack'] as String),
  };
  Future<Json> enqueue(
    String owner,
    String kind,
    Json body, {
    String? slot,
  }) async {
    return db.transaction((tx) async {
      final existing = await tx.query(
        'operations',
        where: slot == null || kind == 'exam'
            ? 'owner=? AND event_id=?'
            : 'owner=? AND slot_id=?',
        whereArgs: [
          owner,
          kind == 'exam' ? body['event_id'] : slot ?? body['event_id'],
        ],
      );
      if (existing.isNotEmpty) {
        final row = _op(existing.first);
        if (jsonEncode(row['body']) != jsonEncode(body) &&
            row['body']['answer'] != body['answer']) {
          throw StateError('SLOT_ALREADY_ANSWERED');
        }
        return row;
      }
      await tx.insert('operations', {
        'owner': owner,
        'event_id': body['event_id'],
        'kind': kind,
        'slot_id': slot,
        'body': jsonEncode(body),
        'state': 'queued',
      });
      return _op(
        (await tx.query(
          'operations',
          where: 'owner=? AND event_id=?',
          whereArgs: [owner, body['event_id']],
        )).single,
      );
    });
  }

  Future<Json?> forEvent(String owner, String event) async {
    final rows = await db.query(
      'operations',
      where: 'owner=? AND event_id=?',
      whereArgs: [owner, event],
      limit: 1,
    );
    return rows.isEmpty ? null : _op(rows.first);
  }

  Future<List<Json>> pending(String owner) async => (await db.query(
    'operations',
    where: 'owner=? AND state=?',
    whereArgs: [owner, 'queued'],
    orderBy: 'seq',
  )).map(_op).toList();
  Future<List<Json>> history(String owner) async => (await db.query(
    'operations',
    where: 'owner=? AND kind=?',
    whereArgs: [owner, 'attempt'],
    orderBy: 'seq DESC',
  )).map(_op).toList();
  Future<void> acknowledge(
    String owner,
    String event,
    Json ack, {
    String? expectedAckEventId,
  }) async {
    if (ack['event_id'] == null ||
        ack['event_id'] != (expectedAckEventId ?? event)) {
      throw StateError('ACK_MISMATCH');
    }
    await db.update(
      'operations',
      {'state': 'acked', 'ack': jsonEncode(ack)},
      where: 'owner=? AND event_id=? AND state=?',
      whereArgs: [owner, event, 'queued'],
    );
  }

  Future<void> reject(String owner, String event, String code) => db
      .update(
        'operations',
        {
          'state': 'rejected',
          'ack': jsonEncode({'code': code}),
        },
        where: 'owner=? AND event_id=?',
        whereArgs: [owner, event],
      )
      .then((_) {});
  Future<String> device() async {
    return db.transaction((tx) async {
      final rows = await tx.query(
        'meta',
        where: 'key=?',
        whereArgs: ['device'],
      );
      if (rows.isNotEmpty) return rows.single['value'] as String;
      final id = const Uuid().v4();
      await tx.insert('meta', {'key': 'device', 'value': id});
      return id;
    });
  }

  Future<void> record(
    String owner,
    String section,
    String code, {
    int durationMs = 0,
  }) async {
    final day = DateTime.now().toUtc().toIso8601String().substring(0, 10);
    final ms = durationMs.clamp(0, 600000);
    const sections = {
      'auth',
      'subjects',
      'tree',
      'theory',
      'practice',
      'diagnostic',
      'general',
      'review',
      'progress',
      'history',
      'download',
      'sync',
      'settings',
      'comments',
      'simulado',
    };
    const codes = {
      'open',
      'load',
      'render',
      'timeout',
      'network',
      'sync_conflict',
      'unexpected',
      'closed',
    };
    if (!sections.contains(section) || !codes.contains(code)) {
      throw ArgumentError('Telemetry category');
    }
    await db.transaction((tx) async {
      final previous = await tx.query(
        'counters',
        where: 'owner=? AND day=? AND section=? AND code=?',
        whereArgs: [owner, day, section, code],
      );
      final count = previous.isEmpty ? 0 : previous.single['count'] as int;
      final total = previous.isEmpty ? 0 : previous.single['total'] as int;
      final rows = await tx.rawQuery(
        'SELECT COUNT(*) AS n FROM counters WHERE owner=?',
        [owner],
      );
      if (count >= 10000 ||
          total + ms > 100000000 ||
          (previous.isEmpty && (rows.single['n'] as int) >= 256)) {
        final key = 'dropped/$owner';
        final drop = await tx.query('meta', where: 'key=?', whereArgs: [key]);
        final amount = drop.isEmpty
            ? 0
            : int.parse(drop.single['value'] as String);
        await tx.insert('meta', {
          'key': key,
          'value': '${(amount + 1).clamp(0, 1000000)}',
        }, conflictAlgorithm: ConflictAlgorithm.replace);
        return;
      }
      await tx.rawInsert(
        'INSERT INTO counters(owner,day,section,code,count,total,max) VALUES(?,?,?,?,1,?,?) ON CONFLICT(owner,day,section,code) DO UPDATE SET count=count+1,total=total+excluded.total,max=MAX(max,excluded.max)',
        [owner, day, section, code, ms, ms],
      );
    });
  }

  Future<void> freezeTelemetry(String owner, String platform) async {
    final deviceId = await device();
    await db.transaction((tx) async {
      if ((await tx.query(
            'telemetry',
            where: 'owner=?',
            whereArgs: [owner],
          )).length >=
          64) {
        return;
      }
      final counters = await tx.query(
        'counters',
        where: 'owner=?',
        whereArgs: [owner],
        orderBy: 'day,section,code',
        limit: 32,
      );
      if (counters.isEmpty) return;
      final day = counters.first['day'];
      final samples = counters.where((r) => r['day'] == day).toList();
      final key = 'sequence/$owner';
      final next = await tx.query('meta', where: 'key=?', whereArgs: [key]);
      final seq = next.isEmpty ? 1 : int.parse(next.single['value'] as String);
      final drops = await tx.query(
        'meta',
        where: 'key=?',
        whereArgs: ['dropped/$owner'],
      );
      final dropped = drops.isEmpty
          ? 0
          : int.parse(drops.single['value'] as String);
      final body = {
        'device_id': deviceId,
        'sequence': seq,
        'day': day,
        'platform': platform,
        'app_version': appVersion,
        'samples': samples
            .map(
              (r) => {
                'section': r['section'],
                'code': r['code'],
                'count': r['count'],
                'total_duration_ms': (r['total'] as int).clamp(
                  0,
                  (r['count'] as int) * (r['max'] as int),
                ),
                'max_duration_ms': r['max'],
              },
            )
            .toList(),
        'dropped_count': dropped,
      };
      await tx.insert('telemetry', {
        'owner': owner,
        'sequence': seq,
        'body': jsonEncode(body),
      });
      await tx.insert('meta', {
        'key': key,
        'value': '${seq + 1}',
      }, conflictAlgorithm: ConflictAlgorithm.replace);
      await tx.delete('meta', where: 'key=?', whereArgs: ['dropped/$owner']);
      for (final r in samples) {
        await tx.delete(
          'counters',
          where: 'owner=? AND day=? AND section=? AND code=?',
          whereArgs: [owner, day, r['section'], r['code']],
        );
      }
    });
  }

  Future<List<Json>> telemetry(String owner) async => (await db.query(
    'telemetry',
    where: 'owner=?',
    whereArgs: [owner],
    orderBy: 'sequence',
  )).map((r) => jsonDecode(r['body'] as String) as Json).toList();
  Future<void> ackTelemetry(String owner, Json body, Json ack) async {
    if (ack['accepted'] != true ||
        ack['sequence'] != body['sequence'] ||
        ack['device_id'] != body['device_id']) {
      throw StateError('TELEMETRY_ACK_MISMATCH');
    }
    await db.delete(
      'telemetry',
      where: 'owner=? AND sequence=?',
      whereArgs: [owner, body['sequence']],
    );
  }

  /// Called only for an explicit account-deletion request; logout preserves offline data.
  /// Use exact owner keys so other accounts and the device id remain intact.
  Future<void> removeAccount(String owner) => db.transaction((tx) async {
    for (final table in ['cache', 'operations', 'counters', 'telemetry']) {
      await tx.delete(table, where: 'owner=?', whereArgs: [owner]);
    }
    await tx.delete(
      'meta',
      where: 'key IN (?, ?, ?)',
      whereArgs: ['prefs/$owner', 'sequence/$owner', 'dropped/$owner'],
    );
  });

  /// Per-account preferences on this device (gamification, goal…).
  Future<Json?> prefs(String owner) async {
    final rows = await db.query(
      'meta',
      where: 'key=?',
      whereArgs: ['prefs/$owner'],
    );
    return rows.isEmpty
        ? null
        : jsonDecode(rows.single['value'] as String) as Json;
  }

  Future<void> setPrefs(String owner, Json value) => db
      .insert('meta', {
        'key': 'prefs/$owner',
        'value': jsonEncode(value),
      }, conflictAlgorithm: ConflictAlgorithm.replace)
      .then((_) {});

  Future<void> close() => db.close();
}
