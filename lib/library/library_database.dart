import 'package:path/path.dart' as path;
import 'package:sqflite/sqflite.dart';

class LibraryDatabase {
  LibraryDatabase._(this.db);

  static const int schemaVersion = 1;
  static const String databaseName = 'altaria_library.db';

  final Database db;

  static Future<LibraryDatabase> open({String? databasePath}) async {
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
    return LibraryDatabase._(db);
  }

  static Future<LibraryDatabase> openWithFactory(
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
    return LibraryDatabase._(db);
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
      CREATE TABLE tracks (
        id INTEGER PRIMARY KEY,
        json TEXT NOT NULL,
        title TEXT NOT NULL,
        artist TEXT NOT NULL,
        artwork_url TEXT,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        permalink_url TEXT,
        captured_at INTEGER NOT NULL
      )
    ''');
    await db.execute('''
      CREATE TABLE favorites (
        track_id INTEGER PRIMARY KEY
          REFERENCES tracks(id) ON DELETE CASCADE,
        added_at INTEGER NOT NULL,
        local INTEGER NOT NULL DEFAULT 1,
        imported INTEGER NOT NULL DEFAULT 0
      )
    ''');
    await db.execute(
      'CREATE INDEX favorites_added ON favorites(added_at DESC)',
    );
    await db.execute('''
      CREATE TABLE playlists (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )
    ''');
    await db.execute('''
      CREATE TABLE playlist_tracks (
        playlist_id INTEGER NOT NULL
          REFERENCES playlists(id) ON DELETE CASCADE,
        track_id INTEGER NOT NULL
          REFERENCES tracks(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        added_at INTEGER NOT NULL,
        PRIMARY KEY (playlist_id, track_id)
      )
    ''');
    await db.execute(
      'CREATE INDEX playlist_tracks_playlist ON playlist_tracks(playlist_id)',
    );
    await db.execute('''
      CREATE TABLE history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        track_id INTEGER NOT NULL
          REFERENCES tracks(id) ON DELETE CASCADE,
        played_at INTEGER NOT NULL
      )
    ''');
    await db.execute('CREATE INDEX history_played ON history(played_at DESC)');
  }
}
