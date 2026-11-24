import 'package:material_ui/material_ui.dart';

import '../../app_scope.dart';
import '../../theme.dart';
import '../../ui/track_tile.dart';
import '../library_models.dart';
import '../library_scope.dart';
import 'playlist_dialogs.dart';

class LocalPlaylistScreen extends StatelessWidget {
  const LocalPlaylistScreen({super.key, required this.playlistId});

  final int playlistId;

  @override
  Widget build(BuildContext context) {
    final store = LibraryScope.of(context);
    final playlist = store.playlistById(playlistId);
    if (playlist == null) {
      return Scaffold(
        appBar: AppBar(leading: const BackButton(color: cream)),
        body: const Center(
          child: Text(
            'This playlist was deleted.',
            style: TextStyle(color: muted),
          ),
        ),
      );
    }
    return Scaffold(
      appBar: AppBar(
        backgroundColor: ink,
        leading: const BackButton(color: cream),
        actions: [
          PopupMenuButton<String>(
            tooltip: 'Playlist options',
            color: panelHigh,
            icon: const Icon(Icons.more_vert_rounded, color: muted),
            onSelected: (value) async {
              if (value == 'rename') {
                final name = await promptPlaylistName(
                  context,
                  title: 'Rename playlist',
                  confirmLabel: 'Rename',
                  initial: playlist.name,
                );
                if (name != null) await store.renamePlaylist(playlist.id, name);
                return;
              }
              if (value == 'delete') {
                final confirmed = await confirmLibraryAction(
                  context,
                  title: 'Delete this playlist?',
                  message:
                      'The tracks stay in your favorites; only the playlist is '
                      'removed.',
                  confirmLabel: 'Delete',
                );
                if (!confirmed) return;
                await store.deletePlaylist(playlist.id);
                if (context.mounted) Navigator.of(context).pop();
              }
            },
            itemBuilder: (context) => const [
              PopupMenuItem(value: 'rename', child: Text('Rename')),
              PopupMenuItem(value: 'delete', child: Text('Delete playlist')),
            ],
          ),
        ],
      ),
      body: SafeArea(
        top: false,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
              child: Row(
                children: [
                  Container(
                    width: 96,
                    height: 96,
                    decoration: BoxDecoration(
                      color: panelHigh,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: hairline),
                    ),
                    child: const Icon(
                      Icons.queue_music_rounded,
                      color: ember,
                      size: 38,
                    ),
                  ),
                  const SizedBox(width: 16),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'LOCAL PLAYLIST',
                          style: Theme.of(context).textTheme.labelSmall
                              ?.copyWith(color: muted),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          playlist.name,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.titleLarge
                              ?.copyWith(color: cream, height: 1.15),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          '${playlist.trackCount} '
                          '${playlist.trackCount == 1 ? 'track' : 'tracks'}',
                          style: Theme.of(context).textTheme.bodySmall
                              ?.copyWith(color: muted),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
              child: Row(
                children: [
                  Expanded(
                    child: FilledButton.icon(
                      onPressed: playlist.tracks.isEmpty
                          ? null
                          : () => _playAll(context, playlist),
                      icon: const Icon(Icons.play_arrow_rounded),
                      label: const Text('Play all'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () => _addTracks(context, playlist),
                      icon: const Icon(Icons.add_rounded, size: 18),
                      label: const Text('Add tracks'),
                    ),
                  ),
                ],
              ),
            ),
            const Divider(height: 1),
            Expanded(child: _body(context, playlist)),
          ],
        ),
      ),
    );
  }

  Widget _body(BuildContext context, LocalPlaylist playlist) {
    if (playlist.tracks.isEmpty) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.symmetric(horizontal: 32),
          child: Text(
            'This playlist is empty. Add tracks from your favorites.',
            textAlign: TextAlign.center,
            style: TextStyle(color: muted, height: 1.4),
          ),
        ),
      );
    }
    return ListView.builder(
      padding: const EdgeInsets.only(top: 8, bottom: 120),
      itemCount: playlist.tracks.length,
      itemBuilder: (context, index) {
        final track = playlist.tracks[index];
        return TrackTile(
          track: track,
          onTap: () => _playAt(context, playlist, index),
          trailing: IconButton(
            tooltip: 'Remove from playlist',
            onPressed: () =>
                LibraryScope.of(context)
                    .removeFromPlaylist(playlist.id, track.id),
            icon: const Icon(
              Icons.remove_circle_outline_rounded,
              color: muted,
              size: 21,
            ),
          ),
        );
      },
    );
  }

  Future<void> _playAll(BuildContext context, LocalPlaylist playlist) async {
    final playable = playlist.tracks
        .where((track) => track.isPlayable)
        .toList(growable: false);
    if (playable.isEmpty) return;
    await AppScope.of(context).player.playTracks(playable);
  }

  Future<void> _playAt(
    BuildContext context,
    LocalPlaylist playlist,
    int index,
  ) async {
    final selected = playlist.tracks[index];
    if (!selected.isPlayable) return;
    final playable = playlist.tracks
        .where((track) => track.isPlayable)
        .toList(growable: false);
    final start = playable.indexWhere((track) => track.id == selected.id);
    await AppScope.of(context).player
        .playTracks(playable, startIndex: start < 0 ? 0 : start);
  }

  Future<void> _addTracks(BuildContext context, LocalPlaylist playlist) async {
    final store = LibraryScope.of(context);
    if (store.favorites.isEmpty) {
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          const SnackBar(
            content: Text('Favorite a track first, then add it here.'),
          ),
        );
      return;
    }
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: panel,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (context) => _TrackPicker(playlistId: playlist.id),
    );
  }
}

class _TrackPicker extends StatelessWidget {
  const _TrackPicker({required this.playlistId});

  final int playlistId;

  @override
  Widget build(BuildContext context) {
    final store = LibraryScope.of(context);
    final playlist = store.playlistById(playlistId);
    if (playlist == null) return const SizedBox.shrink();
    final favorites = store.favorites;
    final inPlaylist = playlist.tracks.map((track) => track.id).toSet();
    return SizedBox(
      height: MediaQuery.sizeOf(context).height * 0.72,
      child: SafeArea(
        top: false,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 18, 12, 6),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      'Add tracks',
                      style: Theme.of(context).textTheme.titleLarge
                          ?.copyWith(color: cream),
                    ),
                  ),
                  TextButton(
                    onPressed: () => Navigator.of(context).pop(),
                    child: const Text('Done'),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
              child: Text(
                'Tap a favorite to add or remove it.',
                style: Theme.of(context).textTheme.bodySmall
                    ?.copyWith(color: muted),
              ),
            ),
            const Divider(height: 1),
            Expanded(
              child: ListView.builder(
                padding: const EdgeInsets.only(bottom: 24),
                itemCount: favorites.length,
                itemBuilder: (context, index) {
                  final entry = favorites[index];
                  final selected = inPlaylist.contains(entry.track.id);
                  return ListTile(
                    onTap: () async {
                      if (selected) {
                        await store.removeFromPlaylist(
                          playlistId,
                          entry.track.id,
                        );
                      } else {
                        await store.addToPlaylist(playlistId, entry.track);
                      }
                    },
                    leading: Icon(
                      selected
                          ? Icons.check_circle_rounded
                          : Icons.add_circle_outline_rounded,
                      color: selected ? rose : muted,
                    ),
                    title: Text(
                      entry.track.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    subtitle: Text(
                      entry.track.artist,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    iconColor: cream,
                    textColor: cream,
                    subtitleTextStyle: Theme.of(context).textTheme.bodySmall
                        ?.copyWith(color: muted),
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}
