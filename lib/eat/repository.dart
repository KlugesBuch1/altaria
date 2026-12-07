import 'dart:convert';

import 'package:sqflite/sqflite.dart';

import 'database.dart';
import 'models.dart';

class EatRepositoryException implements Exception {
  const EatRepositoryException(this.message);

  final String message;

  @override
  String toString() => message;
}

class EatRepository {
  EatRepository(this.database);

  final EatDatabase database;
  Database get _db => database.db;

  static const String _settingsKey = 'eat_settings';
  static const String _aiKeySetting = 'food_ai_key';
  static const String exportFormat = 'altaria-eat';
  static const int exportVersion = 1;

  Future<List<FoodEntry>> entries() async {
    final rows = await _db.query(
      'food_entries',
      orderBy: 'logged_at DESC, id DESC',
    );
    return rows.map(_entryFromRow).toList(growable: false);
  }

  Future<List<FoodEntry>> entriesForDay(DateTime day) async {
    final start = DateTime(day.year, day.month, day.day);
    final end = DateTime(day.year, day.month, day.day + 1);
    final rows = await _db.query(
      'food_entries',
      where: 'logged_at >= ? AND logged_at < ?',
      whereArgs: [start.millisecondsSinceEpoch, end.millisecondsSinceEpoch],
      orderBy: 'logged_at ASC, id ASC',
    );
    return rows.map(_entryFromRow).toList(growable: false);
  }

  Future<FoodEntry> addEntry(FoodEntry entry) async {
    final clean = _cleanEntry(entry);
    final id = await _db.insert('food_entries', _entryRow(clean));
    return clean.copyWith(id: id);
  }

  Future<void> updateEntry(FoodEntry entry) async {
    if (entry.id <= 0) {
      throw const EatRepositoryException('That food entry was not found.');
    }
    final clean = _cleanEntry(entry);
    final changed = await _db.update(
      'food_entries',
      _entryRow(clean),
      where: 'id = ?',
      whereArgs: [entry.id],
    );
    if (changed == 0) {
      throw const EatRepositoryException('That food entry was not found.');
    }
  }

  Future<void> deleteEntry(int id) async {
    await _db.delete('food_entries', where: 'id = ?', whereArgs: [id]);
  }

  Future<EatSettings> loadSettings() async {
    final rows = await _db.query(
      'settings',
      where: 'key = ?',
      whereArgs: [_settingsKey],
      limit: 1,
    );
    if (rows.isEmpty) return const EatSettings();
    try {
      final decoded = jsonDecode(_string(rows.first['value']));
      if (decoded is Map<String, dynamic>) {
        return EatSettings.fromJson(decoded);
      }
      if (decoded is Map) {
        return EatSettings.fromJson(
          decoded.map((key, value) => MapEntry('$key', value)),
        );
      }
    } on FormatException {
      return const EatSettings();
    }
    return const EatSettings();
  }

  Future<void> saveSettings(EatSettings settings) async {
    await _db.insert('settings', {
      'key': _settingsKey,
      'value': jsonEncode(settings.toJson()),
    }, conflictAlgorithm: ConflictAlgorithm.replace);
  }

  Future<String> loadAiKey() async {
    final rows = await _db.query(
      'settings',
      where: 'key = ?',
      whereArgs: [_aiKeySetting],
      limit: 1,
    );
    if (rows.isEmpty) return '';
    return _string(rows.first['value']).trim();
  }

  Future<void> saveAiKey(String key) async {
    final trimmed = key.trim();
    if (trimmed.isEmpty) {
      await _db.delete(
        'settings',
        where: 'key = ?',
        whereArgs: [_aiKeySetting],
      );
      return;
    }
    await _db.insert('settings', {
      'key': _aiKeySetting,
      'value': trimmed,
    }, conflictAlgorithm: ConflictAlgorithm.replace);
  }

  Future<String> exportJson() async {
    final items = await entries();
    final settings = await loadSettings();
    final payload = <String, dynamic>{
      'format': exportFormat,
      'version': exportVersion,
      'exportedAt': DateTime.now().toIso8601String(),
      'settings': settings.toJson(),
      'entries': items.map((entry) => entry.toJson()).toList(),
    };
    return const JsonEncoder.withIndent('  ').convert(payload);
  }

  Future<void> importJson(String raw) async {
    Object? decoded;
    try {
      decoded = jsonDecode(raw);
    } on FormatException {
      throw const EatRepositoryException('That food file is not valid JSON.');
    }
    if (decoded is! Map) {
      throw const EatRepositoryException('That is not an altaria food backup.');
    }
    final json = decoded.map((key, value) => MapEntry('$key', value));
    if (json['format'] != exportFormat ||
        (json['version'] as num?)?.toInt() != exportVersion) {
      throw const EatRepositoryException('That food backup is not readable.');
    }
    final rawEntries = json['entries'];
    if (rawEntries is! List) {
      throw const EatRepositoryException('That food backup has no entries.');
    }
    final parsed = <FoodEntry>[];
    for (final item in rawEntries) {
      if (item is! Map) {
        throw const EatRepositoryException(
          'The food backup contains an invalid entry.',
        );
      }
      final entry = FoodEntry.fromJson(
        item.map((key, value) => MapEntry('$key', value)),
      );
      if (entry.id <= 0) {
        throw const EatRepositoryException(
          'The food backup contains an invalid entry.',
        );
      }
      parsed.add(_cleanEntry(entry));
    }
    final rawSettings = json['settings'];
    final settings = rawSettings is Map
        ? EatSettings.fromJson(
            rawSettings.map((key, value) => MapEntry('$key', value)),
          )
        : const EatSettings();

    await _db.transaction((tx) async {
      await tx.delete('food_entries');
      for (final entry in parsed) {
        await tx.insert('food_entries', {'id': entry.id, ..._entryRow(entry)});
      }
      await tx.insert('settings', {
        'key': _settingsKey,
        'value': jsonEncode(settings.toJson()),
      }, conflictAlgorithm: ConflictAlgorithm.replace);
    });
  }

  Future<void> resetDiary() async {
    await _db.transaction((tx) async {
      await tx.delete('food_entries');
      await tx.delete('settings', where: 'key = ?', whereArgs: [_settingsKey]);
    });
  }

  FoodEntry _cleanEntry(FoodEntry entry) {
    final name = entry.name.trim();
    if (name.isEmpty) {
      throw const EatRepositoryException('Give the meal a name.');
    }
    if (entry.calories < 0 || entry.calories > maxFoodCalories) {
      throw const EatRepositoryException(
        'Enter calories between 0 and 10,000.',
      );
    }
    if (_badMacro(entry.proteinG) ||
        _badMacro(entry.carbsG) ||
        _badMacro(entry.fatG)) {
      throw const EatRepositoryException(
        'Enter protein, carbs and fat in grams.',
      );
    }
    return entry.copyWith(name: name, note: entry.note.trim());
  }

  bool _badMacro(double value) =>
      !value.isFinite || value < 0 || value > maxFoodMacroGrams;
}

Map<String, Object?> _entryRow(FoodEntry entry) => {
  'logged_at': entry.loggedAt.millisecondsSinceEpoch,
  'name': entry.name,
  'meal': entry.meal.storage,
  'calories': entry.calories,
  'protein_g': entry.proteinG,
  'carbs_g': entry.carbsG,
  'fat_g': entry.fatG,
  'estimated': entry.estimated ? 1 : 0,
  'note': entry.note,
};

FoodEntry _entryFromRow(Map<String, Object?> row) {
  return FoodEntry(
    id: _int(row['id']),
    loggedAt: DateTime.fromMillisecondsSinceEpoch(_int(row['logged_at'])),
    name: _string(row['name']),
    meal: Meal.parse(row['meal']),
    calories: _int(row['calories']),
    proteinG: _double(row['protein_g']),
    carbsG: _double(row['carbs_g']),
    fatG: _double(row['fat_g']),
    estimated: _int(row['estimated']) == 1,
    note: _string(row['note']),
  );
}

String _string(Object? value, {String fallback = ''}) =>
    value is String ? value : fallback;

int _int(Object? value) => value is num ? value.toInt() : 0;

double _double(Object? value) => value is num ? value.toDouble() : 0;
