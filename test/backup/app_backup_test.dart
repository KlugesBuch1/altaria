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

void main() {
  test('wraps training and library in one version 2 file', () {
    final raw = AppBackup.export(
      trainingJson: trainingJson,
      libraryJson: libraryJson,
      exportedAt: DateTime.utc(2026, 3, 4, 5, 6),
    );

    final decoded = jsonDecode(raw) as Map<String, dynamic>;
    expect(decoded['format'], 'altaria-backup');
    expect(decoded['version'], 2);
    expect(decoded['exportedAt'], '2026-03-04T05:06:00.000Z');
    expect(
      (decoded['training'] as Map<String, dynamic>)['format'],
      'altaria-backup',
    );
    expect(
      (decoded['library'] as Map<String, dynamic>)['format'],
      'altaria-library',
    );
  });

  test('splits a version 2 file back into both payloads', () {
    final raw = AppBackup.export(
      trainingJson: trainingJson,
      libraryJson: libraryJson,
    );

    final parts = AppBackup.split(raw);

    expect(parts.version, 2);
    final training = jsonDecode(parts.trainingJson) as Map<String, dynamic>;
    expect(training['format'], 'altaria-backup');
    expect(training['version'], 1);
    expect((training['settings'] as Map<String, dynamic>)['unit'], 'kg');
    final library = jsonDecode(parts.libraryJson!) as Map<String, dynamic>;
    expect(library['format'], 'altaria-library');
    expect(library['version'], 1);
  });

  test('passes a version 1 file through as training only', () {
    final parts = AppBackup.split(trainingJson);

    expect(parts.version, 1);
    expect(parts.trainingJson, trainingJson);
    expect(parts.libraryJson, isNull);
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
      () => AppBackup.split('{"format":"altaria-backup","version":2}'),
      throwsA(isA<AppBackupException>()),
    );

    final raw = AppBackup.export(
      trainingJson: trainingJson,
      libraryJson: libraryJson,
    );
    final decoded = jsonDecode(raw) as Map<String, dynamic>;
    (decoded['library'] as Map<String, dynamic>)['version'] = 7;
    expect(
      () => AppBackup.split(jsonEncode(decoded)),
      throwsA(isA<AppBackupException>()),
    );
  });

  test('refuses to export a payload with the wrong format', () {
    expect(
      () =>
          AppBackup.export(trainingJson: libraryJson, libraryJson: libraryJson),
      throwsA(isA<AppBackupException>()),
    );
  });
}
