import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';

import 'package:altaria/backup/app_backup.dart';

const trainingJson =
    '{"format":"altaria-backup","version":1,'
    '"exportedAt":"2026-01-01T00:00:00.000Z",'
    '"settings":{"unit":"kg"},'
    '"exercises":[{"id":1,"name":"Squat"}]}';

const libraryJson =
    '{"format":"altaria-library","version":1,'
    '"exportedAt":"2026-01-01T00:00:00.000Z",'
    '"tracks":[],"favorites":[],"playlists":[],"history":[]}';

const eatJson =
    '{"format":"altaria-eat","version":1,'
    '"exportedAt":"2026-01-01T00:00:00.000Z",'
    '"settings":{"calorieGoal":2200,"aiModel":"gemini-2.5-flash"},'
    '"entries":[]}';

String version2File() {
  return jsonEncode({
    'format': 'altaria-backup',
    'version': 2,
    'exportedAt': '2026-01-01T00:00:00.000Z',
    'training': jsonDecode(trainingJson),
    'library': jsonDecode(libraryJson),
  });
}

void main() {
  test('wraps training, library and food in one version 3 file', () {
    final raw = AppBackup.export(
      trainingJson: trainingJson,
      libraryJson: libraryJson,
      eatJson: eatJson,
      exportedAt: DateTime.utc(2026, 3, 4, 5, 6),
    );

    final decoded = jsonDecode(raw) as Map<String, dynamic>;
    expect(decoded['format'], 'altaria-backup');
    expect(decoded['version'], 3);
    expect(decoded['exportedAt'], '2026-03-04T05:06:00.000Z');
    expect(
      (decoded['training'] as Map<String, dynamic>)['format'],
      'altaria-backup',
    );
    expect(
      (decoded['library'] as Map<String, dynamic>)['format'],
      'altaria-library',
    );
    expect((decoded['eat'] as Map<String, dynamic>)['format'], 'altaria-eat');
  });

  test('splits a version 3 file back into all payloads', () {
    final raw = AppBackup.export(
      trainingJson: trainingJson,
      libraryJson: libraryJson,
      eatJson: eatJson,
    );

    final parts = AppBackup.split(raw);

    expect(parts.version, 3);
    final training = jsonDecode(parts.trainingJson) as Map<String, dynamic>;
    expect(training['format'], 'altaria-backup');
    expect(training['version'], 1);
    expect((training['settings'] as Map<String, dynamic>)['unit'], 'kg');
    final library = jsonDecode(parts.libraryJson!) as Map<String, dynamic>;
    expect(library['format'], 'altaria-library');
    expect(library['version'], 1);
    final eat = jsonDecode(parts.eatJson!) as Map<String, dynamic>;
    expect(eat['format'], 'altaria-eat');
    expect(eat['version'], 1);
    expect((eat['settings'] as Map<String, dynamic>)['calorieGoal'], 2200);
  });

  test('reads a version 2 file without food data', () {
    final parts = AppBackup.split(version2File());

    expect(parts.version, 2);
    expect(parts.libraryJson, isNotNull);
    expect(parts.eatJson, isNull);
    final training = jsonDecode(parts.trainingJson) as Map<String, dynamic>;
    expect(training['format'], 'altaria-backup');
  });

  test('passes a version 1 file through as training only', () {
    final parts = AppBackup.split(trainingJson);

    expect(parts.version, 1);
    expect(parts.trainingJson, trainingJson);
    expect(parts.libraryJson, isNull);
    expect(parts.eatJson, isNull);
  });

  test('rejects unknown formats, versions and broken payloads', () {
    expect(
      () => AppBackup.split('{"format":"something-else","version":1}'),
      throwsA(isA<AppBackupException>()),
    );
    expect(
      () => AppBackup.split('not json'),
      throwsA(isA<AppBackupException>()),
    );
    expect(
      () => AppBackup.split('{"format":"altaria-backup","version":9}'),
      throwsA(isA<AppBackupException>()),
    );
    expect(
      () => AppBackup.split('{"format":"altaria-backup","version":3}'),
      throwsA(isA<AppBackupException>()),
    );

    final raw = AppBackup.export(
      trainingJson: trainingJson,
      libraryJson: libraryJson,
      eatJson: eatJson,
    );
    final decoded = jsonDecode(raw) as Map<String, dynamic>;
    (decoded['library'] as Map<String, dynamic>)['version'] = 7;
    expect(
      () => AppBackup.split(jsonEncode(decoded)),
      throwsA(isA<AppBackupException>()),
    );

    final noFood = jsonDecode(raw) as Map<String, dynamic>;
    noFood.remove('eat');
    expect(
      () => AppBackup.split(jsonEncode(noFood)),
      throwsA(isA<AppBackupException>()),
    );

    final badFood = jsonDecode(raw) as Map<String, dynamic>;
    (badFood['eat'] as Map<String, dynamic>)['version'] = 4;
    expect(
      () => AppBackup.split(jsonEncode(badFood)),
      throwsA(isA<AppBackupException>()),
    );
  });

  test('refuses to export a payload with the wrong format', () {
    expect(
      () => AppBackup.export(
        trainingJson: libraryJson,
        libraryJson: libraryJson,
        eatJson: eatJson,
      ),
      throwsA(isA<AppBackupException>()),
    );
    expect(
      () => AppBackup.export(
        trainingJson: trainingJson,
        libraryJson: libraryJson,
        eatJson: libraryJson,
      ),
      throwsA(isA<AppBackupException>()),
    );
  });
}
