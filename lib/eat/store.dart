import 'package:flutter/foundation.dart';

import 'models.dart';
import 'repository.dart';

class EatStore extends ChangeNotifier {
  EatStore({required this.repository});

  final EatRepository repository;

  List<FoodEntry> _entries = const [];
  EatSettings _settings = const EatSettings();
  String _aiKey = '';
  bool _loading = true;
  String? _error;

  List<FoodEntry> get entries => _entries;

  EatSettings get settings => _settings;

  String get aiKey => _aiKey;

  bool get aiConnected => _aiKey.isNotEmpty;

  bool get loading => _loading;

  String? get error => _error;

  static Future<EatStore> load({required EatRepository repository}) async {
    final store = EatStore(repository: repository);
    await store.refresh();
    return store;
  }

  Future<void> refresh() async {
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      _entries = await repository.entries();
      _settings = await repository.loadSettings();
      _aiKey = await repository.loadAiKey();
    } catch (error) {
      _error = _messageFor(error);
    }
    _loading = false;
    notifyListeners();
  }

  List<FoodEntry> entriesForDay(DateTime day) {
    return _entries
        .where(
          (entry) =>
              entry.loggedAt.year == day.year &&
              entry.loggedAt.month == day.month &&
              entry.loggedAt.day == day.day,
        )
        .toList(growable: false);
  }

  List<FoodEntry> entriesForMeal(DateTime day, Meal meal) {
    return entriesForDay(day)
        .where((entry) => entry.meal == meal)
        .toList(growable: false);
  }

  NutritionTotals totalsFor(DateTime day) =>
      NutritionTotals.of(entriesForDay(day));

  Future<FoodEntry> addEntry(FoodEntry entry) async {
    final saved = await repository.addEntry(entry);
    _entries = await repository.entries();
    notifyListeners();
    return saved;
  }

  Future<void> updateEntry(FoodEntry entry) async {
    await repository.updateEntry(entry);
    _entries = await repository.entries();
    notifyListeners();
  }

  Future<void> deleteEntry(int id) async {
    await repository.deleteEntry(id);
    _entries = await repository.entries();
    notifyListeners();
  }

  Future<void> saveSettings(EatSettings settings) async {
    _settings = settings;
    notifyListeners();
    await repository.saveSettings(settings);
  }

  Future<void> saveAiKey(String key) async {
    await repository.saveAiKey(key);
    _aiKey = key.trim();
    notifyListeners();
  }

  Future<String> exportJson() => repository.exportJson();

  Future<void> importJson(String raw) async {
    await repository.importJson(raw);
    await refresh();
  }

  Future<void> resetDiary() async {
    await repository.resetDiary();
    await refresh();
  }

  String _messageFor(Object error) {
    if (error is EatRepositoryException) return error.message;
    return 'Could not load the food diary.';
  }
}
