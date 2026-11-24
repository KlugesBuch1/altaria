import 'package:material_ui/material_ui.dart' hide Page;

import '../../app_scope.dart';
import '../../data/models.dart';
import '../../data/soundcloud_client.dart';
import '../../theme.dart';
import '../../training/ui/settings_screen.dart';
import '../../ui/current_track.dart';
import '../../ui/track_tile.dart';
import '../library_models.dart';
import '../library_scope.dart';
import '../library_store.dart';
import 'local_playlist_screen.dart';
import 'playlist_dialogs.dart';

enum _LibraryTab { favorites, playlists, history }

class LibraryScreen extends StatefulWidget {
  const LibraryScreen({super.key});

  @override
  State<LibraryScreen> createState() => _LibraryScreenState();
}

class _LibraryScreenState extends State<LibraryScreen> {
  _LibraryTab _tab = _LibraryTab.favorites;

  @override
  Widget build(BuildContext context) {
    final store = LibraryScope.of(context);
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Library',
                      style: theme.textTheme.displaySmall?.copyWith(
                        color: cream,
                        height: 1.05,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'Favorites, playlists and what you played.',
                      style: theme.textTheme.bodySmall?.copyWith(color: muted),
                    ),
                  ],
                ),
              ),
              PopupMenuButton<String>(
                tooltip: 'Library options',
                color: panelHigh,
                icon: const Icon(Icons.more_vert_rounded, color: muted),
                onSelected: (value) {
                  if (value == 'backup') {
                    Navigator.of(context).push(
                      MaterialPageRoute<void>(
                        builder: (_) => const SettingsScreen(),
                      ),
                    );
                  }
                },
                itemBuilder: (context) => const [
                  PopupMenuItem(value: 'backup', child: Text('Backup & data')),
                ],
              ),
            ],
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              _LibraryChip(
                label: 'Favorites',
                selected: _tab == _LibraryTab.favorites,
                onTap: () => setState(() => _tab = _LibraryTab.favorites),
              ),
              const SizedBox(width: 8),
              _LibraryChip(
                label: 'Playlists',
                selected: _tab == _LibraryTab.playlists,
                onTap: () => setState(() => _tab = _LibraryTab.playlists),
              ),
              const SizedBox(width: 8),
              _LibraryChip(
                label: 'History',
                selected: _tab == _LibraryTab.history,
                onTap: () => setState(() => _tab = _LibraryTab.history),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Expanded(
            child: switch (_tab) {
              _LibraryTab.favorites => _favorites(context, store),
              _LibraryTab.playlists => _playlists(context, store),
              _LibraryTab.history => _history(context, store),
            },
          ),
        ],
      ),
    );
  }

  Widget _favorites(BuildContext context, LibraryStore store) {
    if (store.favorites.isEmpty) {
      return _EmptyLibrary(
        icon: Icons.favorite_border_rounded,
        title: 'No favorites yet',
        message:
            'Tap the heart on a track, or import the public likes from a '
            'SoundCloud profile. Imported and local favorites stay in one '
            'list.',
        action: FilledButton.icon(
          onPressed: () => _importFavorites(context),
          icon: const Icon(Icons.cloud_download_outlined, size: 18),
          label: const Text('Import from SoundCloud'),
        ),
      );
    }
    final player = AppScope.of(context).player;
    final favorites = store.favorites;
    return Column(
      children: [
        Row(
          children: [
            Text(
              '${favorites.length} SAVED',
              style: Theme.of(context).textTheme.labelSmall
                  ?.copyWith(color: muted),
            ),
            const Spacer(),
            TextButton.icon(
              onPressed: () => _importFavorites(context),
              icon: const Icon(Icons.cloud_download_outlined, size: 18),
              label: const Text('Import'),
            ),
          ],
        ),
        Expanded(
          child: CurrentTrackBuilder(
            handler: player,
            builder: (context, currentId) => ListView.builder(
              padding: const EdgeInsets.only(bottom: 120),
              itemCount: favorites.length,
              itemBuilder: (context, index) {
                final track = favorites[index].track;
                return TrackTile(
                  track: track,
                  isCurrent: track.id == currentId,
                  onTap: () => _playFavorites(context, favorites, index),
                );
              },
            ),
          ),
        ),
      ],
    );
  }

  Widget _playlists(BuildContext context, LibraryStore store) {
    if (store.playlists.isEmpty) {
      return _EmptyLibrary(
        icon: Icons.queue_music_rounded,
        title: 'No playlists yet',
        message:
            'Build a set from your favorites for a workout, a drive or a '
            'quiet evening.',
        action: FilledButton.icon(
          onPressed: () => _createPlaylist(context, store),
          icon: const Icon(Icons.add_rounded, size: 18),
          label: const Text('New playlist'),
        ),
      );
    }
    return Column(
      children: [
        Row(
          children: [
            Text(
              '${store.playlists.length} '
              '${store.playlists.length == 1 ? 'PLAYLIST' : 'PLAYLISTS'}',
              style: Theme.of(context).textTheme.labelSmall
                  ?.copyWith(color: muted),
            ),
            const Spacer(),
            TextButton.icon(
              onPressed: () => _createPlaylist(context, store),
              icon: const Icon(Icons.add_rounded, size: 18),
              label: const Text('New'),
            ),
          ],
        ),
        Expanded(
          child: ListView.builder(
            padding: const EdgeInsets.only(top: 4, bottom: 120),
            itemCount: store.playlists.length,
            itemBuilder: (context, index) {
              final playlist = store.playlists[index];
              return _PlaylistRow(
                playlist: playlist,
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) =>
                        LocalPlaylistScreen(playlistId: playlist.id),
                  ),
                ),
              );
            },
          ),
        ),
      ],
    );
  }

  Widget _history(BuildContext context, LibraryStore store) {
    if (store.history.isEmpty) {
      return const _EmptyLibrary(
        icon: Icons.history_rounded,
        title: 'Nothing played yet',
        message: 'Tracks you start show up here, newest first.',
      );
    }
    final player = AppScope.of(context).player;
    return Column(
      children: [
        Row(
          children: [
            Text(
              '${store.history.length} RECENT',
              style: Theme.of(context).textTheme.labelSmall
                  ?.copyWith(color: muted),
            ),
            const Spacer(),
            TextButton(
              onPressed: () => _clearHistory(context, store),
              child: const Text('Clear'),
            ),
          ],
        ),
        Expanded(
          child: CurrentTrackBuilder(
            handler: player,
            builder: (context, currentId) => ListView.builder(
              padding: const EdgeInsets.only(bottom: 120),
              itemCount: store.history.length,
              itemBuilder: (context, index) {
                final event = store.history[index];
                return TrackTile(
                  track: event.track,
                  isCurrent: event.track.id == currentId,
                  onTap: () => _playOne(context, event.track),
                  trailing: SizedBox(
                    width: 62,
                    child: Text(
                      _relativeTime(event.playedAt),
                      textAlign: TextAlign.right,
                      style: Theme.of(context).textTheme.bodySmall
                          ?.copyWith(color: muted),
                    ),
                  ),
                );
              },
            ),
          ),
        ),
      ],
    );
  }

  Future<void> _importFavorites(BuildContext context) async {
    await showDialog<void>(
      context: context,
      builder: (_) => const _ImportFavoritesDialog(),
    );
  }

  Future<void> _createPlaylist(BuildContext context, LibraryStore store) async {
    final name = await promptPlaylistName(context);
    if (name == null) return;
    final playlist = await store.createPlaylist(name);
    if (!context.mounted) return;
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => LocalPlaylistScreen(playlistId: playlist.id),
      ),
    );
  }

  Future<void> _clearHistory(BuildContext context, LibraryStore store) async {
    final confirmed = await confirmLibraryAction(
      context,
      title: 'Clear listening history?',
      message:
          'Only the history list is cleared. Favorites and playlists stay.',
      confirmLabel: 'Clear',
    );
    if (!confirmed) return;
    await store.clearHistory();
  }

  Future<void> _playFavorites(
    BuildContext context,
    List<FavoriteEntry> favorites,
    int index,
  ) async {
    final selected = favorites[index].track;
    if (!selected.isPlayable) return;
    final playable = favorites
        .map((entry) => entry.track)
        .where((track) => track.isPlayable)
        .toList(growable: false);
    final start = playable.indexWhere((track) => track.id == selected.id);
    await AppScope.of(context).player
        .playTracks(playable, startIndex: start < 0 ? 0 : start);
  }

  Future<void> _playOne(BuildContext context, Track track) async {
    if (!track.isPlayable) return;
    await AppScope.of(context).player.playTracks([track]);
  }
}

class _LibraryChip extends StatelessWidget {
  const _LibraryChip({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return ChoiceChip(
      label: Text(label),
      selected: selected,
      showCheckmark: false,
      onSelected: (_) => onTap(),
      backgroundColor: panel,
      selectedColor: wine,
      side: BorderSide(color: selected ? wine : hairline),
      labelStyle: Theme.of(context).textTheme.bodySmall
          ?.copyWith(color: cream, fontWeight: FontWeight.w600),
      visualDensity: VisualDensity.compact,
    );
  }
}

class _PlaylistRow extends StatelessWidget {
  const _PlaylistRow({required this.playlist, required this.onTap});

  final LocalPlaylist playlist;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 8),
        child: Row(
          children: [
            Container(
              width: 54,
              height: 54,
              decoration: BoxDecoration(
                color: panelHigh,
                borderRadius: BorderRadius.circular(9),
                border: Border.all(color: hairline),
              ),
              child: const Icon(
                Icons.queue_music_rounded,
                color: ember,
                size: 24,
              ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    playlist.name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.bodyLarge?.copyWith(
                      fontWeight: FontWeight.w500,
                      color: cream,
                    ),
                  ),
                  const SizedBox(height: 3),
                  Text(
                    '${playlist.trackCount} '
                    '${playlist.trackCount == 1 ? 'track' : 'tracks'}',
                    style: theme.textTheme.bodySmall?.copyWith(color: muted),
                  ),
                ],
              ),
            ),
            const Icon(Icons.chevron_right_rounded, color: muted, size: 22),
          ],
        ),
      ),
    );
  }
}

class _EmptyLibrary extends StatelessWidget {
  const _EmptyLibrary({
    required this.icon,
    required this.title,
    required this.message,
    this.action,
  });

  final IconData icon;
  final String title;
  final String message;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 120),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, color: muted, size: 38),
            const SizedBox(height: 12),
            Text(title, style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 6),
            ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 300),
              child: Text(
                message,
                textAlign: TextAlign.center,
                style: Theme.of(context).textTheme.bodySmall
                    ?.copyWith(color: muted, height: 1.4),
              ),
            ),
            if (action != null) ...[const SizedBox(height: 18), action!],
          ],
        ),
      ),
    );
  }
}

class _ImportFavoritesDialog extends StatefulWidget {
  const _ImportFavoritesDialog();

  @override
  State<_ImportFavoritesDialog> createState() => _ImportFavoritesDialogState();
}

class _ImportFavoritesDialogState extends State<_ImportFavoritesDialog> {
  final _controller = TextEditingController();

  bool _busy = false;
  bool _done = false;
  String? _error;
  String? _status;
  String _summary = '';

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _run() async {
    final input = _controller.text.trim();
    if (input.isEmpty) {
      setState(() => _error = 'Paste a profile link or permalink.');
      return;
    }
    final api = AppScope.of(context).api;
    final store = LibraryScope.of(context);
    setState(() {
      _busy = true;
      _error = null;
      _status = 'Finding the profile…';
    });
    try {
      final user = await api.resolveProfile(input);
      if (!mounted) return;
      setState(() => _status = 'Reading ${user.username}’s likes…');
      var page = await api.userLikes(user.id);
      final tracks = <int, Track>{};
      void collect(Page<Track> result) {
        for (final track in result.collection) {
          if (track.id > 0) tracks[track.id] = track;
        }
      }

      collect(page);
      var pages = 1;
      while (page.nextHref != null && tracks.length < 2000 && pages < 12) {
        if (!mounted) return;
        setState(() => _status = 'Reading ${tracks.length} likes…');
        final next = await api.nextLikes(page);
        if (next == null) break;
        page = next;
        pages++;
        collect(next);
      }
      final result = await store.importFavorites(
        tracks.values.take(2000).toList(growable: false),
      );
      if (!mounted) return;
      setState(() {
        _busy = false;
        _done = true;
        if (result.total == 0) {
          _summary = '${user.username} has no public favorites to import.';
        } else {
          _summary =
              'Imported ${result.total} '
              '${result.total == 1 ? 'favorite' : 'favorites'} from '
              '${user.username}.';
          if (result.updated > 0) {
            _summary += ' ${result.updated} were already saved.';
          }
        }
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = _messageFor(error);
      });
    }
  }

  String _messageFor(Object error) {
    if (error is SoundCloudException) {
      if (error.status == 404) {
        return 'No SoundCloud profile matched that link or name.';
      }
      if (error.status == 401 || error.status == 403) {
        return 'That profile’s likes are private.';
      }
      return error.message;
    }
    return 'Could not reach SoundCloud. Check the connection.';
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return AlertDialog(
      backgroundColor: panelHigh,
      title: Text(_done ? 'Favorites imported' : 'Import favorites'),
      content: SizedBox(
        width: 340,
        child: _done
            ? Text(
                _summary,
                style: theme.textTheme.bodyMedium?.copyWith(height: 1.4),
              )
            : SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Paste a public SoundCloud profile link or permalink. '
                      'Its likes join your favorites, and tracks you already '
                      'saved are kept once.',
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: muted,
                        height: 1.4,
                      ),
                    ),
                    const SizedBox(height: 14),
                    TextField(
                      controller: _controller,
                      enabled: !_busy,
                      autofocus: true,
                      textInputAction: TextInputAction.go,
                      onSubmitted: (_) {
                        if (!_busy) _run();
                      },
                      decoration: const InputDecoration(
                        hintText: 'soundcloud.com/you',
                        prefixIcon: Icon(Icons.link_rounded, color: muted),
                      ),
                    ),
                    if (_status != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 14),
                        child: Row(
                          children: [
                            const SizedBox(
                              width: 14,
                              height: 14,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Text(
                                _status!,
                                style: theme.textTheme.bodySmall?.copyWith(
                                  color: muted,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    if (_error != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 14),
                        child: Text(
                          _error!,
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: rose,
                            height: 1.4,
                          ),
                        ),
                      ),
                  ],
                ),
              ),
      ),
      actions: _done
          ? [
              FilledButton(
                onPressed: () => Navigator.of(context).pop(),
                child: const Text('Done'),
              ),
            ]
          : [
              TextButton(
                onPressed: _busy ? null : () => Navigator.of(context).pop(),
                child: const Text('Cancel'),
              ),
              FilledButton(
                onPressed: _busy ? null : _run,
                child: Text(_busy ? 'Importing…' : 'Import'),
              ),
            ],
    );
  }
}

const _months = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

String _relativeTime(DateTime at) {
  final local = at.toLocal();
  final now = DateTime.now();
  final today = DateTime(now.year, now.month, now.day);
  final day = DateTime(local.year, local.month, local.day);
  final difference = today.difference(day).inDays;
  final hour = local.hour.toString().padLeft(2, '0');
  final minute = local.minute.toString().padLeft(2, '0');
  if (difference == 0) return '$hour:$minute';
  if (difference == 1) return 'Yesterday';
  return '${local.day} ${_months[local.month - 1]}';
}
