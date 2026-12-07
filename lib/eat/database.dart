import 'package:path/path.dart' as path;
import 'package:sqflite/sqflite.dart';

class EatDatabase {
  EatDatabase._(this.db);

  static const int schemaVersion = 1;
  static const String databaseName = 'altaria_eat.db';

  final Database db;

  static Future<EatDatabase> open({String? databasePath}) async {
    final target =
        databasePath ?? path.join(await getDatabasesPath(), databaseName);
    final db = await openDatabase(
      target,
      version: schemaVersion,
      onConfigure: _configure,
      onCreate: (db, version) => _migrate(db, 1, version),
      onUpgrade: (db, oldVersion, newVersion) =>
          _migrate(db, oldVersion + 1, newVersion),
    );
    return EatDatabase._(db);
  }

  static Future<EatDatabase> openWithFactory(
    DatabaseFactory factory, {
    String databasePath = ':memory:',
    bool singleInstance = false,
  }) async {
    final db = await factory.openDatabase(
      databasePath,
      options: OpenDatabaseOptions(
        version: schemaVersion,
        singleInstance: singleInstance,
        onConfigure: _configure,
        onCreate: (db, version) => _migrate(db, 1, version),
        onUpgrade: (db, oldVersion, newVersion) =>
            _migrate(db, oldVersion + 1, newVersion),
      ),
    );
    return EatDatabase._(db);
  }

  Future<void> close() => db.close();

  static Future<void> _configure(Database db) async {
    await db.execute('PRAGMA foreign_keys = ON');
  }

  static Future<void> _migrate(
    DatabaseExecutor db,
    int fromVersion,
    int toVersion,
  ) async {
    for (var version = fromVersion; version <= toVersion; version++) {
      if (version == 1) {
        await _createVersion1(db);
      } else {
        throw StateError('No migration for schema version $version');
      }
      await db.insert('schema_migrations', {
        'version': version,
        'applied_at': DateTime.now().millisecondsSinceEpoch,
      });
    }
  }

  static Future<void> _createVersion1(DatabaseExecutor db) async {
    await db.execute('''
      CREATE TABLE schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at INTEGER NOT NULL
      )
    ''');
    await db.execute('''
      CREATE TABLE food_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        logged_at INTEGER NOT NULL,
        name TEXT NOT NULL,
        meal TEXT NOT NULL,
        calories INTEGER NOT NULL DEFAULT 0,
        protein_g REAL NOT NULL DEFAULT 0,
        carbs_g REAL NOT NULL DEFAULT 0,
        fat_g REAL NOT NULL DEFAULT 0,
        estimated INTEGER NOT NULL DEFAULT 0,
        note TEXT NOT NULL DEFAULT ''
      )
    ''');
    await db.execute(
      'CREATE INDEX food_entries_logged_at ON food_entries(logged_at)',
    );
    await db.execute('''
      CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      )
    ''');
  }
}
