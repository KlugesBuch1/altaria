import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

import 'package:altaria/eat/database.dart';
import 'package:altaria/eat/models.dart';
import 'package:altaria/eat/repository.dart';
import 'package:altaria/eat/store.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUpAll(sqfliteFfiInit);

  late Directory tempDir;
  late String databasePath;
  late EatDatabase database;

  Future<EatStore> openStore() async {
    database = await EatDatabase.openWithFactory(
      databaseFactoryFfi,
      databasePath: databasePath,
      singleInstance: false,
    );
    return EatStore.load(repository: EatRepository(database));
  }

  setUp(() async {
    tempDir = await Directory.systemTemp.createTemp('altaria-eat-store-test');
    databasePath = '${tempDir.path}${Platform.pathSeparator}eat.db';
  });

  tearDown(() async {
    await database.close();
    await tempDir.delete(recursive: true);
  });

  test('groups entries by day and meal with totals', () async {
    final store = await openStore();
    final day = DateTime(2026, 3, 4);

    await store.addEntry(
      FoodEntry(
        id: 0,
        loggedAt: DateTime(2026, 3, 4, 8),
        name: 'Oats',
        meal: Meal.breakfast,
        calories: 350,
        proteinG: 12,
        carbsG: 55,
        fatG: 8,
      ),
    );
    await store.addEntry(
      FoodEntry(
        id: 0,
        loggedAt: DateTime(2026, 3, 4, 13),
        name: 'Chicken rice',
        meal: Meal.lunch,
        calories: 600,
        proteinG: 45,
        carbsG: 70,
        fatG: 14,
      ),
    );
    await store.addEntry(
      FoodEntry(
        id: 0,
        loggedAt: DateTime(2026, 3, 5, 9),
        name: 'Toast',
        meal: Meal.breakfast,
        calories: 200,
      ),
    );

    expect(store.entriesForDay(day), hasLength(2));
    expect(store.entriesForMeal(day, Meal.breakfast).single.name, 'Oats');
    final totals = store.totalsFor(day);
    expect(totals.calories, 950);
    expect(totals.proteinG, 57);
    expect(totals.carbsG, 125);
    expect(totals.fatG, 22);
  });

  test('saves the goal and ai connection, then restores them', () async {
    final store = await openStore();
    await store.saveSettings(
      const EatSettings(calorieGoal: 1800, aiModel: 'gemini-2.5-pro'),
    );
    await store.saveAiKey('abc123');
    expect(store.aiConnected, isTrue);

    await database.close();
    final reopened = await openStore();

    expect(reopened.settings.calorieGoal, 1800);
    expect(reopened.settings.aiModel, 'gemini-2.5-pro');
    expect(reopened.aiKey, 'abc123');
    expect(reopened.aiConnected, isTrue);
  });

  test('deletes an entry and resets the diary', () async {
    final store = await openStore();
    final saved = await store.addEntry(
      FoodEntry(
        id: 0,
        loggedAt: DateTime(2026, 3, 4, 8),
        name: 'Oats',
        meal: Meal.breakfast,
        calories: 350,
      ),
    );

    await store.deleteEntry(saved.id);
    expect(store.entries, isEmpty);

    await store.addEntry(
      FoodEntry(
        id: 0,
        loggedAt: DateTime(2026, 3, 4, 8),
        name: 'Oats',
        meal: Meal.breakfast,
        calories: 350,
      ),
    );
    await store.saveAiKey('abc123');
    await store.resetDiary();

    expect(store.entries, isEmpty);
    expect(store.settings.calorieGoal, defaultCalorieGoal);
    expect(store.aiConnected, isTrue);
  });
}
