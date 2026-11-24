import 'package:material_ui/material_ui.dart';

import '../../data/models.dart';
import '../../theme.dart';
import '../library_scope.dart';

class FavoriteButton extends StatelessWidget {
  const FavoriteButton({super.key, required this.track, this.size = 20});

  final Track track;
  final double size;

  @override
  Widget build(BuildContext context) {
    final store = LibraryScope.maybeOf(context);
    if (store == null || track.id <= 0) return const SizedBox.shrink();
    final favorite = store.isFavorite(track.id);
    return IconButton(
      key: Key('favorite-${track.id}'),
      tooltip: favorite ? 'Remove from favorites' : 'Add to favorites',
      onPressed: () => store.toggleFavorite(track),
      iconSize: size,
      padding: EdgeInsets.zero,
      visualDensity: VisualDensity.compact,
      constraints: const BoxConstraints.tightFor(width: 34, height: 34),
      color: favorite ? rose : muted,
      icon: Icon(
        favorite ? Icons.favorite_rounded : Icons.favorite_border_rounded,
      ),
    );
  }
}
