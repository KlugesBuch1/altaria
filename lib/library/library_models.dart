import '../data/models.dart';

class FavoriteEntry {
  const FavoriteEntry({
    required this.track,
    required this.addedAt,
    required this.local,
    required this.imported,
  });

  final Track track;
  final DateTime addedAt;
  final bool local;
  final bool imported;
}

class LocalPlaylist {
  const LocalPlaylist({
    required this.id,
    required this.name,
    required this.createdAt,
    required this.updatedAt,
    this.tracks = const [],
  });

  final int id;
  final String name;
  final DateTime createdAt;
  final DateTime updatedAt;
  final List<Track> tracks;

  int get trackCount => tracks.length;
}

class PlayEvent {
  const PlayEvent({required this.track, required this.playedAt});

  final Track track;
  final DateTime playedAt;
}

class FavoriteImportResult {
  const FavoriteImportResult({required this.added, required this.updated});

  final int added;
  final int updated;

  int get total => added + updated;
}
