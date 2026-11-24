import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:path/path.dart' as p;
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

import 'package:altaria/data/models.dart';
import 'package:altaria/library/library_database.dart';
import 'package:altaria/library/library_repository.dart';

Track track(int id) => Track.fromJson({
  'id': id,
  'title': 'Track $id',
  'duration': 180000,
  'streamable': true,
  'user': {'id': 10 + id, 'username': 'Artist $id'},
  'artwork_url': 'https://i1.sndcdn.com/artworks-$id-large.jpg',
  'permalink_url': 'https://soundcloud.com/artist-$id/track-$id',
  'media': {
    'transcodings': [
      {
        'url': 'https://api.test/media/$id',
        'preset': 'aac_160k',
        'snipped': false,
        'format': {'protocol': 'hls', 'mime_type': 'audio/mp4'},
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
  late LibraryRepository repository;

  setUp(() async {
    tempDir = await Directory.systemTemp.createTemp('altaria-library-test');
    databasePath = p.join(tempDir.path, 'library.db');
    database = await LibraryDatabase.openWithFactory(
      databaseFactoryFfi,
      databasePath: databasePath,
      singleInstance: false,
    );
    repository = LibraryRepository(database);
  });

  tearDown(() async {
    await database.close();
    await tempDir.delete(recursive: true);
  });

  test('merges imported favorites into the local ones', () async {
    await repository.setFavorite(track(1), true);

    final result = await repository.importFavorites([
      track(1),
      track(2),
      track(3),
    ]);

    expect(result.added, 2);
    expect(result.updated, 1);
    final favorites = await repository.favorites();
    expect(favorites.map((entry) => entry.track.id), containsAll([1, 2, 3]));

    final local = favorites.firstWhere((entry) => entry.track.id == 1);
    expect(local.local, isTrue);
    expect(local.imported, isTrue);

    final imported = favorites.firstWhere((entry) => entry.track.id == 2);
    expect(imported.local, isFalse);
    expect(imported.imported, isTrue);
    expect(imported.track.title, 'Track 2');

    await repository.setFavorite(track(1), false);
    expect(
      (await repository.favorites()).where((entry) => entry.track.id == 1),
      isEmpty,
    );
  });

  test('keeps playlist order and drops duplicates', () async {
    final playlist = await repository.createPlaylist('Focus');
    await repository.addToPlaylist(playlist.id, track(1));
    await repository.addToPlaylist(playlist.id, track(2));
    await repository.addToPlaylist(playlist.id, track(3));
    await repository.addToPlaylist(playlist.id, track(2));

    var loaded = await repository.playlist(playlist.id);
    expect(loaded!.tracks.map((item) => item.id), [1, 2, 3]);

    await repository.removeFromPlaylist(playlist.id, 2);
    loaded = await repository.playlist(playlist.id);
    expect(loaded!.tracks.map((item) => item.id), [1, 3]);

    await repository.renamePlaylist(playlist.id, 'Deep focus');
    expect((await repository.playlist(playlist.id))!.name, 'Deep focus');

    await repository.deletePlaylist(playlist.id);
    expect(await repository.playlist(playlist.id), isNull);
  });

  test('history skips the same track inside the repeat window', () async {
    final start = DateTime(2026, 1, 1, 10);
    await repository.recordPlay(track(1), at: start);
    await repository.recordPlay(
      track(1),
      at: start.add(const Duration(seconds: 10)),
    );
    await repository.recordPlay(
      track(2),
      at: start.add(const Duration(minutes: 2)),
    );
    await repository.recordPlay(
      track(1),
      at: start.add(const Duration(minutes: 3)),
    );

    final history = await repository.history();
    expect(history.map((event) => event.track.id), [1, 2, 1]);

    await repository.clearHistory();
    expect(await repository.history(), isEmpty);
  });

  test('exports and restores favorites, playlists and history', () async {
    await repository.setFavorite(track(1), true);
    await repository.importFavorites([track(2), track(3)]);
    final playlist = await repository.createPlaylist('Night drive');
    await repository.addToPlaylist(playlist.id, track(3));
    await repository.addToPlaylist(playlist.id, track(1));
    await repository.recordPlay(track(2), at: DateTime(2026, 2, 3, 20, 15));

    final raw = await repository.exportJson();
    final decoded = jsonDecode(raw) as Map<String, dynamic>;
    expect(decoded['format'], 'altaria-library');
    expect(decoded['version'], 1);
    expect((decoded['favorites'] as List), hasLength(3));

    final restoredPath = p.join(tempDir.path, 'restored.db');
    final restoredDatabase = await LibraryDatabase.openWithFactory(
      databaseFactoryFfi,
      databasePath: restoredPath,
      singleInstance: false,
    );
    addTearDown(restoredDatabase.close);
    final restored = LibraryRepository(restoredDatabase);
    await restored.importJson(raw);

    final favorites = await restored.favorites();
    expect(favorites.map((entry) => entry.track.id), containsAll([1, 2, 3]));
    expect(favorites.firstWhere((entry) => entry.track.id == 1).local, isTrue);
    expect(
      favorites.firstWhere((entry) => entry.track.id == 2).imported,
      isTrue,
    );

    final playlists = await restored.playlists();
    expect(playlists.single.name, 'Night drive');
    expect(playlists.single.tracks.map((item) => item.id), [3, 1]);

    final history = await restored.history();
    expect(history.single.track.id, 2);
    expect(history.single.playedAt, DateTime(2026, 2, 3, 20, 15));
  });

  test('rejects files that are not library backups', () async {
    await expectLater(
      repository.importJson('{"format":"something-else","version":1}'),
      throwsA(isA<LibraryException>()),
    );
    await expectLater(
      repository.importJson('not json'),
      throwsA(isA<LibraryException>()),
    );
    await expectLater(
      repository.importJson('{"format":"altaria-library","version":9}'),
      throwsA(isA<LibraryException>()),
    );
  });
}
