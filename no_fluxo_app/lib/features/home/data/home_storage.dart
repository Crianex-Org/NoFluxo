import 'dart:convert';

import 'package:sqflite/sqflite.dart';

import '../domain/home_state.dart';

abstract interface class HomeStorage {
  Future<Json?> read(String scope, String key);
  Future<void> write(String scope, String key, Json value);
}

class SqliteHomeStorage implements HomeStorage {
  SqliteHomeStorage({DatabaseFactory? factory, String? path})
    : _factory = factory,
      _path = path;

  final DatabaseFactory? _factory;
  final String? _path;
  Future<Database>? _opening;

  Future<Database> _open() async {
    final factory = _factory ?? databaseFactory;
    final path = _path ?? '${await factory.getDatabasesPath()}/nofluxo_home.db';
    return factory.openDatabase(
      path,
      options: OpenDatabaseOptions(
        version: 1,
        onCreate: (db, _) => db.execute('''
          CREATE TABLE home_data (
            scope TEXT NOT NULL,
            key TEXT NOT NULL,
            payload TEXT NOT NULL,
            PRIMARY KEY (scope, key)
          )
        '''),
      ),
    );
  }

  Future<Database> get _db => _opening ??= _open().catchError((Object error) {
    _opening = null;
    throw error;
  });

  @override
  Future<Json?> read(String scope, String key) async {
    final rows = await (await _db).query(
      'home_data',
      columns: ['payload'],
      where: 'scope = ? AND key = ?',
      whereArgs: [scope, key],
    );
    return rows.isEmpty
        ? null
        : jsonDecode(rows.single['payload'] as String) as Json;
  }

  @override
  Future<void> write(String scope, String key, Json value) async {
    // State and its pending edits are one row, so replacing that row commits
    // both in the same SQLite transaction.
    await (await _db).insert('home_data', {
      'scope': scope,
      'key': key,
      'payload': jsonEncode(value),
    }, conflictAlgorithm: ConflictAlgorithm.replace);
  }
}
