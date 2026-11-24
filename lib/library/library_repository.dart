import 'dart:convert';

import 'package:sqflite/sqflite.dart';

import '../data/models.dart';
import 'library_database.dart';
import 'library_models.dart';

class LibraryException implements Exception {
  const LibraryException(this.message);

  final String message;

  @override
  String toString() => message;
}

class LibraryRepository {
  LibraryRepository(this.database);

  final LibraryDatabase database;

  Database get _db => database.db;

  static const int historyLimit = 500;
  static const Duration _repeatWindow = Duration(seconds: 45);

  Future<List<FavoriteEntry>> favorites() async {
    final rows = await _db.rawQuery('''
      SELECT t.*, f.added_at, f.local, f.imported
      FROM favorites f
      JOIN tracks t ON t.id = f.track_id
      ORDER BY f.added_at DESC, f.track_id DESC
    ''');
    return rows.map(_favoriteFromRow).toList(growable: false);
  }

  Future<void> setFavorite(Track track, bool favorite) async {
    if (track.id <= 0) {
      throw const LibraryException('That track cannot be saved.');
    }
    final now = DateTime.now().millisecondsSinceEpoch;
    await _db.transaction((tx) async {
      if (!favorite) {
        await tx.delete(
          'favorites',
          where: 'track_id = ?',
          whereArgs: [track.id],
        );
        return;
      }
      await _saveTrack(tx, track);
      final existing = await tx.query(
        'favorites',
        columns: ['track_id'],
        where: 'track_id = ?',
        whereArgs: [track.id],
        limit: 1,
      );
      if (existing.isEmpty) {
        await tx.insert('favorites', {
          'track_id': track.id,
          'added_at': now,
          'local': 1,
          'imported': 0,
        });
      } else {
        await tx.update(
          'favorites',
          {'local': 1},
          where: 'track_id = ?',
          whereArgs: [track.id],
        );
      }
    });
  }

  Future<FavoriteImportResult> importFavorites(List<Track> tracks) async {
    final unique = <int, Track>{};
    for (final track in tracks) {
      if (track.id > 0) unique[track.id] = track;
    }
    if (unique.isEmpty) {
      return const FavoriteImportResult(added: 0, updated: 0);
    }
    final now = DateTime.now().millisecondsSinceEpoch;
    var added = 0;
    var updated = 0;
    await _db.transaction((tx) async {
      var index = 0;
      for (final track in unique.values) {
        await _saveTrack(tx, track);
        final existing = await tx.query(
          'favorites',
          columns: ['track_id'],
          where: 'track_id = ?',
          whereArgs: [track.id],
          limit: 1,
        );
        if (existing.isEmpty) {
          await tx.insert('favorites', {
            'track_id': track.id,
            'added_at': now - index,
            'local': 0,
            'imported': 1,
          });
          added++;
        } else {
          await tx.update(
            'favorites',
            {'imported': 1},
            where: 'track_id = ?',
            whereArgs: [track.id],
          );
          updated++;
        }
        index++;
      }
    });
    return FavoriteImportResult(added: added, updated: updated);
  }

  Future<List<LocalPlaylist>> playlists() async {
    final rows = await _db.query(
      'playlists',
      orderBy: 'updated_at DESC, id DESC',
    );
    final result = <LocalPlaylist>[];
    for (final row in rows) {
      result.add(await _playlistFromRow(row));
    }
    return result;
  }

  Future<LocalPlaylist?> playlist(int id) async {
    final rows = await _db.query(
      'playlists',
      where: 'id = ?',
      whereArgs: [id],
      limit: 1,
    );
    if (rows.isEmpty) return null;
    return _playlistFromRow(rows.first);
  }

  Future<LocalPlaylist> createPlaylist(String name) async {
    final clean = name.trim();
    if (clean.isEmpty) {
      throw const LibraryException('Give the playlist a name.');
    }
    final now = DateTime.now();
    final id = await _db.insert('playlists', {
      'name': clean,
      'created_at': now.millisecondsSinceEpoch,
      'updated_at': now.millisecondsSinceEpoch,
    });
    return LocalPlaylist(id: id, name: clean, createdAt: now, updatedAt: now);
  }

  Future<void> renamePlaylist(int id, String name) async {
    final clean = name.trim();
    if (clean.isEmpty) {
      throw const LibraryException('Give the playlist a name.');
    }
    await _db.update(
      'playlists',
      {'name': clean, 'updated_at': DateTime.now().millisecondsSinceEpoch},
      where: 'id = ?',
      whereArgs: [id],
    );
  }

  Future<void> deletePlaylist(int id) async {
    await _db.delete('playlists', where: 'id = ?', whereArgs: [id]);
  }

  Future<void> addToPlaylist(int playlistId, Track track) async {
    if (track.id <= 0) {
      throw const LibraryException('That track cannot be saved.');
    }
    final now = DateTime.now().millisecondsSinceEpoch;
    await _db.transaction((tx) async {
      final playlist = await tx.query(
        'playlists',
        columns: ['id'],
        where: 'id = ?',
        whereArgs: [playlistId],
        limit: 1,
      );
      if (playlist.isEmpty) {
        throw const LibraryException('That playlist no longer exists.');
      }
      await _saveTrack(tx, track);
      final existing = await tx.query(
        'playlist_tracks',
        columns: ['track_id'],
        where: 'playlist_id = ? AND track_id = ?',
        whereArgs: [playlistId, track.id],
        limit: 1,
      );
      if (existing.isNotEmpty) return;
      final result = await tx.rawQuery(
        'SELECT MAX(position) AS position FROM playlist_tracks '
        'WHERE playlist_id = ?',
        [playlistId],
      );
      final position = (Sqflite.firstIntValue(result) ?? -1) + 1;
      await tx.insert('playlist_tracks', {
        'playlist_id': playlistId,
        'track_id': track.id,
        'position': position,
        'added_at': now,
      });
      await tx.update(
        'playlists',
        {'updated_at': now},
        where: 'id = ?',
        whereArgs: [playlistId],
      );
    });
  }

  Future<void> removeFromPlaylist(int playlistId, int trackId) async {
    await _db.transaction((tx) async {
      await tx.delete(
        'playlist_tracks',
        where: 'playlist_id = ? AND track_id = ?',
        whereArgs: [playlistId, trackId],
      );
      final rows = await tx.query(
        'playlist_tracks',
        columns: ['track_id'],
        where: 'playlist_id = ?',
        whereArgs: [playlistId],
        orderBy: 'position',
      );
      for (var index = 0; index < rows.length; index++) {
        await tx.update(
          'playlist_tracks',
          {'position': index},
          where: 'playlist_id = ? AND track_id = ?',
          whereArgs: [playlistId, rows[index]['track_id']],
        );
      }
      await tx.update(
        'playlists',
        {'updated_at': DateTime.now().millisecondsSinceEpoch},
        where: 'id = ?',
        whereArgs: [playlistId],
      );
    });
  }

  Future<List<PlayEvent>> history({int limit = 200}) async {
    final rows = await _db.rawQuery(
      '''
      SELECT t.*, h.played_at
      FROM history h
      JOIN tracks t ON t.id = h.track_id
      ORDER BY h.played_at DESC, h.id DESC
      LIMIT ?
      ''',
      [limit],
    );
    return rows
        .map(
          (row) => PlayEvent(
            track: _trackFromRow(row),
            playedAt: _date(row['played_at']),
          ),
        )
        .toList(growable: false);
  }

  Future<void> recordPlay(Track track, {DateTime? at}) async {
    if (track.id <= 0) return;
    final playedAt = (at ?? DateTime.now()).millisecondsSinceEpoch;
    await _db.transaction((tx) async {
      final last = await tx.query(
        'history',
        columns: ['track_id', 'played_at'],
        orderBy: 'played_at DESC, id DESC',
        limit: 1,
      );
      if (last.isNotEmpty) {
        final sameTrack = last.first['track_id'] == track.id;
        final lastAt = (last.first['played_at'] as num?)?.toInt() ?? 0;
        if (sameTrack &&
            playedAt >= lastAt &&
            playedAt - lastAt < _repeatWindow.inMilliseconds) {
          return;
        }
      }
      await _saveTrack(tx, track);
      await tx.insert('history', {'track_id': track.id, 'played_at': playedAt});
      await tx.rawDelete(
        'DELETE FROM history WHERE id NOT IN '
        '(SELECT id FROM history ORDER BY played_at DESC, id DESC LIMIT ?)',
        [historyLimit],
      );
    });
  }

  Future<void> clearHistory() async {
    await _db.delete('history');
  }

  Future<String> exportJson() async {
    final trackRows = await _db.query('tracks');
    final favoriteRows = await _db.query(
      'favorites',
      orderBy: 'added_at DESC, track_id DESC',
    );
    final playlistRows = await _db.query(
      'playlists',
      orderBy: 'updated_at DESC, id DESC',
    );
    final linkRows = await _db.query(
      'playlist_tracks',
      orderBy: 'playlist_id, position',
    );
    final historyRows = await _db.query(
      'history',
      orderBy: 'played_at DESC, id DESC',
    );

    final tracks = <Map<String, dynamic>>[];
    for (final row in trackRows) {
      final json = row['json'];
      if (json is! String) continue;
      try {
        final decoded = jsonDecode(json);
        if (decoded is Map<String, dynamic>) tracks.add(decoded);
      } on FormatException {
        continue;
      }
    }

    final linksByPlaylist = <int, List<int>>{};
    for (final row in linkRows) {
      final playlistId = _int(row['playlist_id']);
      final trackId = _int(row['track_id']);
      linksByPlaylist.putIfAbsent(playlistId, () => []).add(trackId);
    }

    final payload = <String, dynamic>{
      'format': 'altaria-library',
      'version': 1,
      'exportedAt': DateTime.now().toIso8601String(),
      'tracks': tracks,
      'favorites': [
        for (final row in favoriteRows)
          {
            'trackId': _int(row['track_id']),
            'addedAt': _date(row['added_at']).toIso8601String(),
            'local': _int(row['local']) == 1,
            'imported': _int(row['imported']) == 1,
          },
      ],
      'playlists': [
        for (final row in playlistRows)
          {
            'name': _string(row['name']),
            'createdAt': _date(row['created_at']).toIso8601String(),
            'updatedAt': _date(row['updated_at']).toIso8601String(),
            'trackIds': linksByPlaylist[_int(row['id'])] ?? const <int>[],
          },
      ],
      'history': [
        for (final row in historyRows)
          {
            'trackId': _int(row['track_id']),
            'playedAt': _date(row['played_at']).toIso8601String(),
          },
      ],
    };
    return const JsonEncoder.withIndent('  ').convert(payload);
  }

  Future<void> importJson(String raw) async {
    Object? decoded;
    try {
      decoded = jsonDecode(raw);
    } on FormatException {
      throw const LibraryException('That file is not valid JSON.');
    }
    if (decoded is! Map) {
      throw const LibraryException('That is not an altaria library backup.');
    }
    final json = decoded.map((key, value) => MapEntry('$key', value));
    if (json['format'] != 'altaria-library') {
      throw const LibraryException('That is not an altaria library backup.');
    }
    if ((json['version'] as num?)?.toInt() != 1) {
      throw const LibraryException(
        'That library backup version is not supported.',
      );
    }

    final tracks = <int, Track>{};
    for (final item in _list(json['tracks'])) {
      final track = Track.fromJson(item);
      if (track.id > 0) tracks[track.id] = track;
    }
    final favorites = _list(json['favorites']);
    final playlists = _list(json['playlists']);
    final history = _list(json['history']);
    final now = DateTime.now().millisecondsSinceEpoch;

    await _db.transaction((tx) async {
      await tx.delete('history');
      await tx.delete('playlist_tracks');
      await tx.delete('playlists');
      await tx.delete('favorites');
      await tx.delete('tracks');

      for (final track in tracks.values) {
        await _saveTrack(tx, track);
      }

      for (final favorite in favorites) {
        final trackId = _int(favorite['trackId']);
        if (!tracks.containsKey(trackId)) continue;
        await tx.insert('favorites', {
          'track_id': trackId,
          'added_at': _dateOrNow(favorite['addedAt']).millisecondsSinceEpoch,
          'local': favorite['local'] == false ? 0 : 1,
          'imported': favorite['imported'] == true ? 1 : 0,
        }, conflictAlgorithm: ConflictAlgorithm.ignore);
      }

      for (final playlist in playlists) {
        final name = _string(playlist['name']).trim();
        if (name.isEmpty) continue;
        final playlistId = await tx.insert('playlists', {
          'name': name,
          'created_at': _dateOrNow(playlist['createdAt'])
              .millisecondsSinceEpoch,
          'updated_at': _dateOrNow(playlist['updatedAt'])
              .millisecondsSinceEpoch,
        });
        final seen = <int>{};
        var position = 0;
        final ids = playlist['trackIds'];
        if (ids is List) {
          for (final value in ids) {
            final trackId = value is num ? value.toInt() : 0;
            if (!tracks.containsKey(trackId) || !seen.add(trackId)) continue;
            await tx.insert('playlist_tracks', {
              'playlist_id': playlistId,
              'track_id': trackId,
              'position': position++,
              'added_at': now,
            });
          }
        }
      }

      for (final event in history) {
        final trackId = _int(event['trackId']);
        if (!tracks.containsKey(trackId)) continue;
        await tx.insert('history', {
          'track_id': trackId,
          'played_at': _dateOrNow(event['playedAt']).millisecondsSinceEpoch,
        });
      }
    });
  }

  Future<void> _saveTrack(DatabaseExecutor db, Track track) async {
    final values = <String, Object?>{
      'json': jsonEncode(track.toJson()),
      'title': track.title,
      'artist': track.artist,
      'artwork_url': track.imageUrl,
      'duration_ms': track.duration.inMilliseconds,
      'permalink_url': track.permalinkUrl,
    };
    final updated = await db.update(
      'tracks',
      values,
      where: 'id = ?',
      whereArgs: [track.id],
    );
    if (updated == 0) {
      await db.insert('tracks', {
        'id': track.id,
        ...values,
        'captured_at': DateTime.now().millisecondsSinceEpoch,
      });
    }
  }

  Future<LocalPlaylist> _playlistFromRow(Map<String, Object?> row) async {
    final id = _int(row['id']);
    final trackRows = await _db.rawQuery(
      '''
      SELECT t.*
      FROM playlist_tracks pt
      JOIN tracks t ON t.id = pt.track_id
      WHERE pt.playlist_id = ?
      ORDER BY pt.position
      ''',
      [id],
    );
    return LocalPlaylist(
      id: id,
      name: _string(row['name']),
      createdAt: _date(row['created_at']),
      updatedAt: _date(row['updated_at']),
      tracks: trackRows.map(_trackFromRow).toList(growable: false),
    );
  }

  FavoriteEntry _favoriteFromRow(Map<String, Object?> row) {
    return FavoriteEntry(
      track: _trackFromRow(row),
      addedAt: _date(row['added_at']),
      local: _int(row['local']) == 1,
      imported: _int(row['imported']) == 1,
    );
  }

  Track _trackFromRow(Map<String, Object?> row) {
    final json = row['json'];
    if (json is String) {
      try {
        final decoded = jsonDecode(json);
        if (decoded is Map<String, dynamic>) return Track.fromJson(decoded);
      } on FormatException {
        // Fall through to the indexed columns.
      }
    }
    return Track(
      id: _int(row['id']),
      title: _string(row['title'], fallback: 'Untitled'),
      user: User(id: 0, username: _string(row['artist'])),
      artworkUrl: row['artwork_url'] is String
          ? row['artwork_url'] as String
          : null,
      permalinkUrl: row['permalink_url'] is String
          ? row['permalink_url'] as String
          : null,
      duration: Duration(milliseconds: _int(row['duration_ms'])),
    );
  }
}

String _string(Object? value, {String fallback = ''}) =>
    value is String ? value : fallback;

int _int(Object? value) => value is num ? value.toInt() : 0;

DateTime _date(Object? value) =>
    DateTime.fromMillisecondsSinceEpoch(value is num ? value.toInt() : 0);

DateTime _dateOrNow(Object? value) {
  if (value is String) return DateTime.tryParse(value) ?? DateTime.now();
  if (value is num) {
    return DateTime.fromMillisecondsSinceEpoch(value.toInt());
  }
  return DateTime.now();
}

List<Map<String, dynamic>> _list(Object? value) {
  if (value is! List) return const [];
  return value
      .whereType<Map>()
      .map((item) => item.map((key, value) => MapEntry('$key', value)))
      .toList(growable: false);
}
