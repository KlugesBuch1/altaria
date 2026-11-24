import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:path/path.dart' as p;
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

import 'package:altaria/data/models.dart';
import 'package:altaria/library/library_database.dart';
import 'package:altaria/library/library_repository.dart';
import 'package:altaria/library/library_store.dart';

Track track(int id) => Track.fromJson({
  'id': id,
  'title': 'Track $id',
  'duration': 180000,
  'streamable': true,
  'user': {'id': 10 + id, 'username': 'Artist $id'},
  'media': {
    'transcodings': [
      {
        'url': 'https://api.test/media/$id',
        'preset': 'aac_160k',
        'format': {'protocol': 'hls'},
      },
    ],
  },
});

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUpAll(sqfliteFfiInit);

  late Directory tempDir;
  late String databasePath;
  late LibraryDatabase database;

  Future<LibraryStore> open() async {
    database = await LibraryDatabase.openWithFactory(
      databaseFactoryFfi,
      databasePath: databasePath,
      singleInstance: false,
    );
    return LibraryStore.load(repository: LibraryRepository(database));
  }

  setUp(() async {
    tempDir = await Directory.systemTemp.createTemp('altaria-store-test');
    databasePath = p.join(tempDir.path, 'library.db');
  });

  tearDown(() async {
    await database.close();
    await tempDir.delete(recursive: true);
  });

  test('persists favorites, playlists and history across a reopen', () async {
    var store = await open();
    await store.toggleFavorite(track(1));
    expect(store.isFavorite(1), isTrue);

    final imported = await store.importFavorites([track(1), track(2)]);
    expect(imported.added, 1);
    expect(imported.updated, 1);
    expect(store.favorites, hasLength(2));

    final playlist = await store.createPlaylist('Lift');
    await store.addToPlaylist(playlist.id, track(2));
    await store.recordPlay(track(2));
    expect(store.playlists.single.tracks.single.id, 2);
    expect(store.history.single.track.id, 2);

    await database.close();
    store = await open();

    expect(store.isFavorite(1), isTrue);
    expect(store.favorites, hasLength(2));
    expect(store.playlists.single.name, 'Lift');
    expect(store.playlists.single.tracks.single.id, 2);
    expect(store.history.single.track.id, 2);
  });

  test('toggling an imported favorite off removes it', () async {
    final store = await open();
    await store.importFavorites([track(3)]);
    expect(store.isFavorite(3), isTrue);

    await store.toggleFavorite(track(3));

    expect(store.isFavorite(3), isFalse);
    expect(store.favorites, isEmpty);
  });
}
