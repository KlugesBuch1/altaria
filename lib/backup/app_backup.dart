import 'dart:convert';

class AppBackupException implements Exception {
  const AppBackupException(this.message);

  final String message;

  @override
  String toString() => message;
}

class AppBackupParts {
  const AppBackupParts({
    required this.version,
    required this.trainingJson,
    this.libraryJson,
    this.eatJson,
  });

  final int version;
  final String trainingJson;
  final String? libraryJson;
  final String? eatJson;
}

class AppBackup {
  static const String format = 'altaria-backup';
  static const int currentVersion = 3;

  static String export({
    required String trainingJson,
    required String libraryJson,
    required String eatJson,
    DateTime? exportedAt,
  }) {
    final training = _decode(trainingJson, 'training');
    _check(training, format: 'altaria-backup', version: 1, label: 'training');
    final library = _decode(libraryJson, 'library');
    _check(library, format: 'altaria-library', version: 1, label: 'library');
    final eat = _decode(eatJson, 'food');
    _check(eat, format: 'altaria-eat', version: 1, label: 'food');
    final payload = <String, dynamic>{
      'format': format,
      'version': currentVersion,
      'exportedAt': (exportedAt ?? DateTime.now()).toIso8601String(),
      'training': training,
      'library': library,
      'eat': eat,
    };
    return const JsonEncoder.withIndent('  ').convert(payload);
  }

  static AppBackupParts split(String raw) {
    final json = _decode(raw, 'backup');
    if (json['format'] != format) {
      throw const AppBackupException('That is not an altaria backup.');
    }
    final version = (json['version'] as num?)?.toInt() ?? 0;
    if (version == 1) {
      return AppBackupParts(version: 1, trainingJson: raw);
    }
    if (version != 2 && version != currentVersion) {
      throw const AppBackupException('That backup version is not supported.');
    }
    final training = json['training'];
    if (training is! Map) {
      throw const AppBackupException('That backup has no training data.');
    }
    final trainingJson = jsonEncode(
      training.map((key, value) => MapEntry('$key', value)),
    );
    _check(
      _decode(trainingJson, 'training'),
      format: 'altaria-backup',
      version: 1,
      label: 'training',
    );

    final library = json['library'];
    String? libraryJson;
    if (library != null) {
      if (library is! Map) {
        throw const AppBackupException('That library data is not readable.');
      }
      libraryJson = jsonEncode(
        library.map((key, value) => MapEntry('$key', value)),
      );
      _check(
        _decode(libraryJson, 'library'),
        format: 'altaria-library',
        version: 1,
        label: 'library',
      );
    }

    String? eatJson;
    if (version >= 3) {
      final eat = json['eat'];
      if (eat is! Map) {
        throw const AppBackupException('That backup has no food data.');
      }
      eatJson = jsonEncode(eat.map((key, value) => MapEntry('$key', value)));
      _check(
        _decode(eatJson, 'food'),
        format: 'altaria-eat',
        version: 1,
        label: 'food',
      );
    }

    return AppBackupParts(
      version: version,
      trainingJson: trainingJson,
      libraryJson: libraryJson,
      eatJson: eatJson,
    );
  }

  static void _check(
    Map<String, dynamic> json, {
    required String format,
    required int version,
    required String label,
  }) {
    if (json['format'] != format ||
        (json['version'] as num?)?.toInt() != version) {
      throw AppBackupException('That $label backup is not readable.');
    }
  }

  static Map<String, dynamic> _decode(String raw, String label) {
    Object? decoded;
    try {
      decoded = jsonDecode(raw);
    } on FormatException {
      throw AppBackupException('That $label file is not valid JSON.');
    }
    if (decoded is! Map) {
      throw AppBackupException('That is not an altaria $label file.');
    }
    return decoded.map((key, value) => MapEntry('$key', value));
  }
}
