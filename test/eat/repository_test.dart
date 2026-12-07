import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

import 'package:altaria/eat/database.dart';
import 'package:altaria/eat/models.dart';
import 'package:altaria/eat/repository.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUpAll(sqfliteFfiInit);

  late Directory tempDir;
  late String databasePath;
  late EatDatabase database;
  late EatRepository repository;

  Future<void> openRepository() async {
    database = await EatDatabase.openWithFactory(
      databaseFactoryFfi,
      databasePath: databasePath,
      singleInstance: false,
    );
    repository = EatRepository(database);
  }

  FoodEntry entry({
    int id = 0,
    DateTime? loggedAt,
    String name = 'Oats',
    Meal meal = Meal.breakfast,
    int calories = 350,
    double protein = 12,
    double carbs = 55,
    double fat = 8,
    bool estimated = false,
    String note = '',
  }) {
    return FoodEntry(
      id: id,
      loggedAt: loggedAt ?? DateTime(2026, 3, 4, 8, 30),
      name: name,
      meal: meal,
      calories: calories,
      proteinG: protein,
      carbsG: carbs,
      fatG: fat,
      estimated: estimated,
      note: note,
    );
  }

  setUp(() async {
    tempDir = await Directory.systemTemp.createTemp('altaria-eat-test');
    databasePath = '${tempDir.path}${Platform.pathSeparator}eat.db';
    await openRepository();
  });

  tearDown(() async {
    await database.close();
    await tempDir.delete(recursive: true);
  });

  test('adds entries and returns one day in time order', () async {
    await repository.addEntry(entry(loggedAt: DateTime(2026, 3, 4, 18)));
    await repository.addEntry(
      entry(
        loggedAt: DateTime(2026, 3, 4, 8),
        name: 'Coffee',
        calories: 40,
        protein: 1,
        carbs: 2,
        fat: 2,
      ),
    );
    await repository.addEntry(
      entry(
        loggedAt: DateTime(2026, 3, 5, 9),
        name: 'Toast',
        meal: Meal.snack,
        calories: 200,
      ),
    );

    final day = await repository.entriesForDay(DateTime(2026, 3, 4, 23, 59));
    expect(day.map((item) => item.name), ['Coffee', 'Oats']);

    final all = await repository.entries();
    expect(all, hasLength(3));
    expect(all.first.name, 'Toast');
  });

  test('updates and deletes entries', () async {
    final saved = await repository.addEntry(entry());
    expect(saved.id, greaterThan(0));

    await repository.updateEntry(
      saved.copyWith(calories: 410, proteinG: 20, note: '  big bowl  '),
    );
    var day = await repository.entriesForDay(DateTime(2026, 3, 4));
    expect(day.single.calories, 410);
    expect(day.single.proteinG, 20);
    expect(day.single.note, 'big bowl');

    await repository.deleteEntry(saved.id);
    day = await repository.entriesForDay(DateTime(2026, 3, 4));
    expect(day, isEmpty);
  });

  test('settings and the ai key survive a reopen', () async {
    await repository.saveSettings(
      const EatSettings(calorieGoal: 1850, aiModel: 'gemini-2.5-pro'),
    );
    await repository.saveAiKey('  test-key  ');

    await database.close();
    await openRepository();

    final settings = await repository.loadSettings();
    expect(settings.calorieGoal, 1850);
    expect(settings.aiModel, 'gemini-2.5-pro');
    expect(await repository.loadAiKey(), 'test-key');
  });

  test('export leaves the ai key out and import keeps it', () async {
    await repository.addEntry(entry());
    await repository.saveSettings(const EatSettings(calorieGoal: 1900));
    await repository.saveAiKey('test-key');

    final raw = await repository.exportJson();
    expect(raw, isNot(contains('test-key')));
    final decoded = jsonDecode(raw) as Map<String, dynamic>;
    expect(decoded['format'], 'altaria-eat');
    expect(decoded['version'], 1);
    expect((decoded['entries'] as List), hasLength(1));

    await repository.resetDiary();
    await repository.saveSettings(const EatSettings(calorieGoal: 2400));
    await repository.importJson(raw);

    final settings = await repository.loadSettings();
    expect(settings.calorieGoal, 1900);
    expect(await repository.loadAiKey(), 'test-key');
    final day = await repository.entriesForDay(DateTime(2026, 3, 4));
    expect(day.single.name, 'Oats');
  });

  test('reset clears entries and the goal but keeps the ai key', () async {
    await repository.addEntry(entry());
    await repository.saveSettings(const EatSettings(calorieGoal: 1800));
    await repository.saveAiKey('test-key');

    await repository.resetDiary();

    expect(await repository.entries(), isEmpty);
    expect((await repository.loadSettings()).calorieGoal, defaultCalorieGoal);
    expect(await repository.loadAiKey(), 'test-key');
  });

  test('rejects bad entries and bad backup files', () async {
    await expectLater(
      repository.addEntry(entry(name: '   ')),
      throwsA(isA<EatRepositoryException>()),
    );
    await expectLater(
      repository.addEntry(entry(calories: -1)),
      throwsA(isA<EatRepositoryException>()),
    );
    await expectLater(
      repository.addEntry(entry(protein: double.nan)),
      throwsA(isA<EatRepositoryException>()),
    );
    await expectLater(
      repository.importJson('not json'),
      throwsA(isA<EatRepositoryException>()),
    );
    await expectLater(
      repository.importJson(
        '{"format":"altaria-eat","version":1,"entries":[{"id":0}]}',
      ),
      throwsA(isA<EatRepositoryException>()),
    );
    await expectLater(
      repository.importJson('{"format":"altaria-eat","version":9}'),
      throwsA(isA<EatRepositoryException>()),
    );
  });
}
