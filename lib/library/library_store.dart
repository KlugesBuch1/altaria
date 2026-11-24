import 'package:flutter/foundation.dart';

import '../data/models.dart';
import 'library_models.dart';
import 'library_repository.dart';

class LibraryStore extends ChangeNotifier {
  LibraryStore({required this.repository});

  final LibraryRepository repository;

  List<FavoriteEntry> _favorites = const [];
  List<LocalPlaylist> _playlists = const [];
  List<PlayEvent> _history = const [];
  Set<int> _favoriteIds = const {};
  bool _loading = true;
  String? _error;

  List<FavoriteEntry> get favorites => _favorites;

  List<LocalPlaylist> get playlists => _playlists;

  List<PlayEvent> get history => _history;

  bool get loading => _loading;

  String? get error => _error;

  static Future<LibraryStore> load({
    required LibraryRepository repository,
  }) async {
    final store = LibraryStore(repository: repository);
    await store.refresh();
    return store;
  }

  bool isFavorite(int trackId) => _favoriteIds.contains(trackId);

  LocalPlaylist? playlistById(int id) {
    for (final playlist in _playlists) {
      if (playlist.id == id) return playlist;
    }
    return null;
  }

  Future<void> refresh() async {
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      await _reloadAll();
    } catch (error) {
      _error = _messageFor(error);
    }
    _loading = false;
    notifyListeners();
  }

  Future<void> toggleFavorite(Track track) async {
    try {
      final next = !isFavorite(track.id);
      await repository.setFavorite(track, next);
      await _reloadFavorites();
      notifyListeners();
    } catch (error) {
      _error = _messageFor(error);
      notifyListeners();
    }
  }

  Future<FavoriteImportResult> importFavorites(List<Track> tracks) async {
    final result = await repository.importFavorites(tracks);
    await _reloadFavorites();
    notifyListeners();
    return result;
  }

  Future<LocalPlaylist> createPlaylist(String name) async {
    final playlist = await repository.createPlaylist(name);
    await _reloadPlaylists();
    notifyListeners();
    return playlist;
  }

  Future<void> renamePlaylist(int id, String name) async {
    await repository.renamePlaylist(id, name);
    await _reloadPlaylists();
    notifyListeners();
  }

  Future<void> deletePlaylist(int id) async {
    await repository.deletePlaylist(id);
    await _reloadPlaylists();
    notifyListeners();
  }

  Future<void> addToPlaylist(int playlistId, Track track) async {
    await repository.addToPlaylist(playlistId, track);
    await _reloadPlaylists();
    notifyListeners();
  }

  Future<void> removeFromPlaylist(int playlistId, int trackId) async {
    await repository.removeFromPlaylist(playlistId, trackId);
    await _reloadPlaylists();
    notifyListeners();
  }

  Future<void> recordPlay(Track track) async {
    try {
      await repository.recordPlay(track);
      _history = await repository.history();
      notifyListeners();
    } catch (error) {
      _error = _messageFor(error);
    }
  }

  Future<void> clearHistory() async {
    await repository.clearHistory();
    _history = const [];
    notifyListeners();
  }

  Future<String> exportJson() => repository.exportJson();

  Future<void> importLibrary(String raw) async {
    await repository.importJson(raw);
    await refresh();
  }

  Future<void> _reloadAll() async {
    final favorites = await repository.favorites();
    final playlists = await repository.playlists();
    final history = await repository.history();
    _favorites = favorites;
    _favoriteIds = favorites.map((entry) => entry.track.id).toSet();
    _playlists = playlists;
    _history = history;
  }

  Future<void> _reloadFavorites() async {
    _favorites = await repository.favorites();
    _favoriteIds = _favorites.map((entry) => entry.track.id).toSet();
  }

  Future<void> _reloadPlaylists() async {
    _playlists = await repository.playlists();
  }

  String _messageFor(Object error) {
    if (error is LibraryException) return error.message;
    return 'Could not load the music library.';
  }
}
