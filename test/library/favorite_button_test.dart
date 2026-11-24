import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path/path.dart' as p;
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

import 'package:altaria/data/models.dart';
import 'package:altaria/library/library_database.dart';
import 'package:altaria/library/library_repository.dart';
import 'package:altaria/library/library_scope.dart';
import 'package:altaria/library/library_store.dart';
import 'package:altaria/theme.dart';
import 'package:altaria/ui/track_tile.dart';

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

  testWidgets('favorites from the tile heart without starting playback', (
    tester,
  ) async {
    late Directory tempDir;
    late LibraryDatabase database;
    late LibraryStore store;
    await tester.runAsync(() async {
      tempDir = await Directory.systemTemp.createTemp('altaria-favorite-test');
      database = await LibraryDatabase.openWithFactory(
        databaseFactoryFfi,
        databasePath: p.join(tempDir.path, 'library.db'),
        singleInstance: false,
      );
      store = await LibraryStore.load(repository: LibraryRepository(database));
    });
    addTearDown(() async {
      await database.close();
      await tempDir.delete(recursive: true);
    });
    var taps = 0;

    await tester.pumpWidget(
      LibraryScope(
        store: store,
        child: MaterialApp(
          theme: buildAltariaTheme(),
          home: Scaffold(
            body: TrackTile(track: track(7), onTap: () => taps++),
          ),
        ),
      ),
    );

    expect(find.byIcon(Icons.favorite_border_rounded), findsOneWidget);
    await tester.tap(find.byKey(const Key('favorite-7')));
    await _settleFavorite(tester, store, 7, true);

    expect(store.isFavorite(7), isTrue);
    expect(taps, 0);
    expect(find.byIcon(Icons.favorite_rounded), findsOneWidget);

    await tester.tap(find.byKey(const Key('favorite-7')));
    await _settleFavorite(tester, store, 7, false);
    expect(store.isFavorite(7), isFalse);
  });
}

Future<void> _settleFavorite(
  WidgetTester tester,
  LibraryStore store,
  int trackId,
  bool expected,
) async {
  for (var attempt = 0; attempt < 40; attempt++) {
    if (store.isFavorite(trackId) == expected) break;
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 25)),
    );
  }
  await tester.pumpAndSettle();
}
