import 'package:material_ui/material_ui.dart';

import 'app_scope.dart';
import 'data/soundcloud_client.dart';
import 'eat/eat_scope.dart';
import 'eat/store.dart';
import 'library/library_scope.dart';
import 'library/library_store.dart';
import 'playback/audio_handler.dart';
import 'theme.dart';
import 'training/training_scope.dart';
import 'training/training_store.dart';
import 'ui/home_shell.dart';

class AltariaApp extends StatelessWidget {
  const AltariaApp({
    super.key,
    required this.api,
    required this.player,
    required this.training,
    required this.library,
    required this.eat,
  });

  final SoundCloudClient api;
  final AltariaAudioHandler player;
  final TrainingStore training;
  final LibraryStore library;
  final EatStore eat;

  @override
  Widget build(BuildContext context) {
    return LibraryScope(
      store: library,
      child: AppScope(
        api: api,
        player: player,
        child: TrainingScope(
          store: training,
          child: EatScope(
            store: eat,
            child: MaterialApp(
              title: 'altaria',
              debugShowCheckedModeBanner: false,
              theme: buildAltariaTheme(),
              home: const HomeShell(),
            ),
          ),
        ),
      ),
    );
  }
}
