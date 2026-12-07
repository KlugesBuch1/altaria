import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;

import 'models.dart';

const String aiBaseUrl =
    'https://generativelanguage.googleapis.com/v1beta/models';
const int maxAiImageBytes = 4 * 1024 * 1024;
const Duration _requestTimeout = Duration(seconds: 45);

class FoodAiException implements Exception {
  const FoodAiException(this.message);

  final String message;

  @override
  String toString() => message;
}

class FoodAiEstimate {
  const FoodAiEstimate({
    required this.name,
    required this.calories,
    required this.proteinG,
    required this.carbsG,
    required this.fatG,
    this.note = '',
  });

  final String name;
  final int calories;
  final double proteinG;
  final double carbsG;
  final double fatG;
  final String note;
}

class FoodAiClient {
  FoodAiClient({http.Client? httpClient, String baseUrl = aiBaseUrl})
    : _http = httpClient ?? http.Client(),
      _ownsHttp = httpClient == null,
      _baseUrl = baseUrl.replaceFirst(RegExp(r'/$'), '');

  final http.Client _http;
  final bool _ownsHttp;
  final String _baseUrl;

  Future<FoodAiEstimate> estimate({
    required String apiKey,
    required String model,
    required String description,
    Uint8List? imageBytes,
    String? imageMimeType,
  }) async {
    final key = apiKey.trim();
    if (key.isEmpty) {
      throw const FoodAiException(
        'Add a Gemini API key in Eat settings first.',
      );
    }
    final text = description.trim();
    final image = imageBytes != null && imageBytes.isNotEmpty
        ? imageBytes
        : null;
    if (text.isEmpty && image == null) {
      throw const FoodAiException('Describe the meal or add a photo.');
    }
    if (image != null && image.length > maxAiImageBytes) {
      throw const FoodAiException('Pick a photo under 4 MB.');
    }

    var modelName = model.trim();
    if (modelName.isEmpty) modelName = defaultFoodAiModel;
    if (modelName.startsWith('models/')) {
      modelName = modelName.substring('models/'.length);
    }
    final uri = Uri.parse(
      '$_baseUrl/${Uri.encodeComponent(modelName)}:generateContent',
    );
    final payload = <String, dynamic>{
      'contents': [
        {
          'role': 'user',
          'parts': [
            {'text': _prompt(text, hasImage: image != null)},
            if (image != null)
              {
                'inlineData': {
                  'mimeType': imageMimeType ?? 'image/jpeg',
                  'data': base64Encode(image),
                },
              },
          ],
        },
      ],
      'generationConfig': {
        'temperature': 0.2,
        'responseMimeType': 'application/json',
        'responseSchema': _responseSchema,
      },
    };

    http.Response response;
    try {
      response = await _http
          .post(
            uri,
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': key,
            },
            body: jsonEncode(payload),
          )
          .timeout(_requestTimeout);
    } on TimeoutException {
      throw const FoodAiException('The estimate timed out. Try again.');
    } on http.ClientException {
      throw const FoodAiException('Could not reach the AI service.');
    }
    if (response.statusCode != 200) {
      throw FoodAiException(_statusMessage(response.statusCode, response.body));
    }
    return _parse(response.body);
  }

  void close() {
    if (_ownsHttp) _http.close();
  }

  String _prompt(String description, {required bool hasImage}) {
    final source = description.isEmpty
        ? 'The meal is in the attached photo.'
        : description;
    return '''
You estimate the calories and macronutrients of a meal.

Rules:
- Estimate the whole portion the user describes${hasImage ? ' or shows' : ''}.
- Use common portion sizes when no amount is given and put the assumptions in note.
- Combine the meal into one result, not one result per ingredient.
- calories is a whole number. proteinG, carbsG and fatG are grams.
- If the input is not food, set food to false, calories to 0 and explain in note.
- Return only the requested JSON.

Meal: $source
''';
  }

  FoodAiEstimate _parse(String body) {
    Object? decoded;
    try {
      decoded = jsonDecode(body);
    } on FormatException {
      throw const FoodAiException('The AI returned an unreadable answer.');
    }
    if (decoded is! Map) {
      throw const FoodAiException('The AI returned an unreadable answer.');
    }
    final candidates = decoded['candidates'];
    if (candidates is! List || candidates.isEmpty) {
      throw const FoodAiException('The AI did not return an estimate.');
    }
    final candidate = candidates.first;
    if (candidate is! Map) {
      throw const FoodAiException('The AI did not return an estimate.');
    }
    final content = candidate['content'];
    if (content is! Map) {
      throw const FoodAiException('The AI did not return an estimate.');
    }
    final parts = content['parts'];
    if (parts is! List) {
      throw const FoodAiException('The AI did not return an estimate.');
    }
    String? text;
    for (final part in parts) {
      if (part is Map && part['text'] is String) {
        text = part['text'] as String;
        break;
      }
    }
    if (text == null) {
      throw const FoodAiException('The AI did not return an estimate.');
    }

    Object? estimate;
    try {
      estimate = jsonDecode(_stripFence(text));
    } on FormatException {
      throw const FoodAiException('The AI returned an unreadable answer.');
    }
    if (estimate is! Map) {
      throw const FoodAiException('The AI returned an unreadable answer.');
    }
    final note = (estimate['note'] as String?)?.trim() ?? '';
    if (estimate['food'] == false) {
      throw FoodAiException(
        note.isEmpty ? 'The AI did not recognise a meal.' : note,
      );
    }

    final calories = _number(estimate['calories']);
    final protein = _number(estimate['proteinG']);
    final carbs = _number(estimate['carbsG']);
    final fat = _number(estimate['fatG']);
    if (calories == null ||
        calories < 0 ||
        calories > maxFoodCalories ||
        _badMacro(protein) ||
        _badMacro(carbs) ||
        _badMacro(fat)) {
      throw const FoodAiException(
        'The AI returned nutrition numbers that do not add up. Try again.',
      );
    }
    final name = (estimate['name'] as String?)?.trim() ?? '';
    return FoodAiEstimate(
      name: name.isEmpty ? 'Estimated meal' : name,
      calories: calories.round(),
      proteinG: protein!,
      carbsG: carbs!,
      fatG: fat!,
      note: note,
    );
  }
}

const Map<String, dynamic> _responseSchema = {
  'type': 'OBJECT',
  'properties': {
    'food': {'type': 'BOOLEAN'},
    'name': {'type': 'STRING'},
    'calories': {'type': 'INTEGER'},
    'proteinG': {'type': 'NUMBER'},
    'carbsG': {'type': 'NUMBER'},
    'fatG': {'type': 'NUMBER'},
    'note': {'type': 'STRING'},
  },
  'required': [
    'food',
    'name',
    'calories',
    'proteinG',
    'carbsG',
    'fatG',
    'note',
  ],
};

String _stripFence(String value) {
  var text = value.trim();
  if (!text.startsWith('```')) return text;
  final firstBreak = text.indexOf('\n');
  if (firstBreak == -1) return text;
  text = text.substring(firstBreak + 1);
  if (text.endsWith('```')) {
    text = text.substring(0, text.length - 3);
  }
  return text.trim();
}

double? _number(Object? value) {
  if (value is num) return value.toDouble();
  if (value is String) return double.tryParse(value.trim());
  return null;
}

bool _badMacro(double? value) =>
    value == null || !value.isFinite || value < 0 || value > maxFoodMacroGrams;

String _statusMessage(int status, String body) {
  if (status == 400) {
    return _apiErrorMessage(body) ??
        'The AI request was rejected. Check the key and model name in Eat '
            'settings.';
  }
  if (status == 401 || status == 403) {
    return 'The Gemini API key was rejected. Check it in Eat settings.';
  }
  if (status == 404) {
    return 'That Gemini model was not found. Check the model name in Eat '
        'settings.';
  }
  if (status == 429) {
    return 'The Gemini quota is used up for now. Try again later.';
  }
  if (status >= 500) return 'The AI service is unavailable right now.';
  return 'The estimate failed (HTTP $status).';
}

String? _apiErrorMessage(String body) {
  Object? decoded;
  try {
    decoded = jsonDecode(body);
  } on FormatException {
    return null;
  }
  if (decoded is! Map) return null;
  final error = decoded['error'];
  if (error is! Map) return null;
  final message = error['message'];
  if (message is! String) return null;
  final text = message.replaceAll(RegExp(r'\s+'), ' ').trim();
  if (text.isEmpty) return null;
  if (text.length <= 240) return text;
  return '${text.substring(0, 240)}…';
}
