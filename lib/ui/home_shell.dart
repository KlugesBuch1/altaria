import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../app_scope.dart';
import '../eat/ui/eat_diary_screen.dart';
import '../eat/ui/eat_settings_screen.dart';
import '../eat/ui/eat_trends_screen.dart';
import '../library/ui/library_screen.dart';
import '../training/models.dart';
import '../training/training_scope.dart';
import '../training/ui/history_screen.dart';
import '../training/ui/mode_switch.dart';
import '../training/ui/progress_screen.dart';
import '../training/ui/routines_screen.dart';
import '../training/ui/workout_screen.dart';
import 'browse_screen.dart';
import 'mini_player.dart';
import 'search_screen.dart';
import 'wordmark.dart';

class HomeShell extends StatefulWidget {
  const HomeShell({super.key});

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  AppMode _mode = AppMode.listen;
  bool _modeLoaded = false;
  int _listenTab = 0;
  int _trainTab = 0;
  int _eatTab = 0;
  StreamSubscription<String>? _errors;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _errors ??= AppScope.of(context).player.errors.listen((message) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(content: Text(message)));
    });
    if (!_modeLoaded) {
      _modeLoaded = true;
      _mode = TrainingScope.of(context).settings.lastMode;
    }
  }

  @override
  void dispose() {
    _errors?.cancel();
    super.dispose();
  }

  void _setMode(AppMode mode) {
    if (_mode == mode) return;
    setState(() => _mode = mode);
    unawaited(TrainingScope.of(context).setMode(mode));
  }

  int get _selectedIndex => switch (_mode) {
    AppMode.listen => _listenTab,
    AppMode.train => 3 + _trainTab,
    AppMode.eat => 7 + _eatTab,
  };

  @override
  Widget build(BuildContext context) {
    final selectedTab = switch (_mode) {
      AppMode.listen => _listenTab,
      AppMode.train => _trainTab,
      AppMode.eat => _eatTab,
    };
    final destinations = switch (_mode) {
      AppMode.listen => const [
        NavigationDestination(
          icon: Icon(Icons.search_rounded),
          label: 'Search',
        ),
        NavigationDestination(
          icon: Icon(Icons.explore_outlined),
          selectedIcon: Icon(Icons.explore_rounded),
          label: 'Browse',
        ),
        NavigationDestination(
          icon: Icon(Icons.library_music_outlined),
          selectedIcon: Icon(Icons.library_music_rounded),
          label: 'Library',
        ),
      ],
      AppMode.train => const [
        NavigationDestination(
          icon: Icon(Icons.fitness_center_outlined),
          selectedIcon: Icon(Icons.fitness_center_rounded),
          label: 'Workout',
        ),
        NavigationDestination(
          icon: Icon(Icons.view_agenda_outlined),
          selectedIcon: Icon(Icons.view_agenda_rounded),
          label: 'Routines',
        ),
        NavigationDestination(
          icon: Icon(Icons.history_outlined),
          selectedIcon: Icon(Icons.history_rounded),
          label: 'History',
        ),
        NavigationDestination(
          icon: Icon(Icons.show_chart_outlined),
          selectedIcon: Icon(Icons.show_chart_rounded),
          label: 'Progress',
        ),
      ],
      AppMode.eat => const [
        NavigationDestination(
          icon: Icon(Icons.restaurant_outlined),
          selectedIcon: Icon(Icons.restaurant_rounded),
          label: 'Diary',
        ),
        NavigationDestination(
          icon: Icon(Icons.insights_outlined),
          selectedIcon: Icon(Icons.insights_rounded),
          label: 'Trends',
        ),
        NavigationDestination(
          icon: Icon(Icons.tune_outlined),
          selectedIcon: Icon(Icons.tune_rounded),
          label: 'Settings',
        ),
      ],
    };
    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 8, 16, 0),
              child: Row(
                children: [
                  const Expanded(
                    child: FittedBox(
                      fit: BoxFit.scaleDown,
                      alignment: Alignment.centerLeft,
                      child: Wordmark(),
                    ),
                  ),
                  const SizedBox(width: 12),
                  AltariaModeSwitch(mode: _mode, onChanged: _setMode),
                ],
              ),
            ),
            Expanded(
              child: IndexedStack(
                index: _selectedIndex,
                children: [
                  const SearchScreen(),
                  const BrowseScreen(),
                  const LibraryScreen(),
                  WorkoutScreen(
                    onOpenRoutines: () => setState(() => _trainTab = 1),
                    onOpenHistory: () => setState(() => _trainTab = 2),
                  ),
                  const RoutinesScreen(),
                  const HistoryScreen(),
                  const ProgressScreen(),
                  EatDiaryScreen(
                    onOpenSettings: () => setState(() => _eatTab = 2),
                  ),
                  const EatTrendsScreen(),
                  const EatSettingsScreen(),
                ],
              ),
            ),
          ],
        ),
      ),
      bottomNavigationBar: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const MiniPlayer(),
          NavigationBar(
            selectedIndex: selectedTab,
            onDestinationSelected: (index) {
              setState(() {
                if (_mode == AppMode.listen) _listenTab = index;
                if (_mode == AppMode.train) _trainTab = index;
                if (_mode == AppMode.eat) _eatTab = index;
              });
            },
            destinations: destinations,
          ),
        ],
      ),
    );
  }
}
