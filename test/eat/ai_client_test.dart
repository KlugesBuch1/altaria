import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'package:altaria/eat/ai_client.dart';
import 'package:altaria/eat/models.dart';

String estimateBody({
  bool food = true,
  String name = 'Eggs on toast',
  int calories = 420,
  double protein = 21,
  double carbs = 34,
  double fat = 22,
  String note = 'Assumed two eggs and one slice of sourdough.',
}) {
  return jsonEncode({
    'candidates': [
      {
        'content': {
          'parts': [
            {
              'text': jsonEncode({
                'food': food,
                'name': name,
                'calories': calories,
                'proteinG': protein,
                'carbsG': carbs,
                'fatG': fat,
                'note': note,
              }),
            },
          ],
        },
      },
    ],
  });
}

void main() {
  test('sends the meal and parses the estimate', () async {
    late http.Request captured;
    final client = FoodAiClient(
      httpClient: MockClient((request) async {
        captured = request;
        return http.Response(estimateBody(), 200);
      }),
      baseUrl: 'https://ai.test/v1beta/models',
    );

    final estimate = await client.estimate(
      apiKey: 'secret-key',
      model: 'gemini-2.5-flash',
      description: 'Two eggs on toast',
    );

    expect(estimate.name, 'Eggs on toast');
    expect(estimate.calories, 420);
    expect(estimate.proteinG, 21);
    expect(estimate.carbsG, 34);
    expect(estimate.fatG, 22);
    expect(estimate.note, contains('sourdough'));

    expect(
      captured.url.toString(),
      'https://ai.test/v1beta/models/gemini-2.5-flash:generateContent',
    );
    expect(captured.headers['x-goog-api-key'], 'secret-key');
    final body = jsonDecode(captured.body) as Map<String, dynamic>;
    final contents = body['contents'] as List;
    final parts = (contents.single as Map)['parts'] as List;
    expect((parts.single as Map)['text'], contains('Two eggs on toast'));
    final generation = body['generationConfig'] as Map<String, dynamic>;
    expect(generation['responseMimeType'], 'application/json');
    expect(generation['responseSchema'], isA<Map>());
  });

  test('sends a photo as inline data with its own mime type', () async {
    late http.Request captured;
    final client = FoodAiClient(
      httpClient: MockClient((request) async {
        captured = request;
        return http.Response(
          estimateBody(name: 'Chicken bowl', calories: 640),
          200,
        );
      }),
      baseUrl: 'https://ai.test/v1beta/models',
    );

    final bytes = Uint8List.fromList([1, 2, 3, 4]);
    final estimate = await client.estimate(
      apiKey: 'secret-key',
      model: 'models/gemini-2.5-flash',
      description: '',
      imageBytes: bytes,
      imageMimeType: 'image/png',
    );

    expect(estimate.calories, 640);
    expect(
      captured.url.toString(),
      'https://ai.test/v1beta/models/gemini-2.5-flash:generateContent',
    );
    final body = jsonDecode(captured.body) as Map<String, dynamic>;
    final parts = (((body['contents'] as List).single as Map)['parts'] as List)
        .cast<Map<String, dynamic>>();
    expect(parts, hasLength(2));
    expect(parts.last['inlineData'], {
      'mimeType': 'image/png',
      'data': base64Encode(bytes),
    });
  });

  test('uses the default model when none is given', () async {
    late Uri captured;
    final client = FoodAiClient(
      httpClient: MockClient((request) async {
        captured = request.url;
        return http.Response(estimateBody(), 200);
      }),
      baseUrl: 'https://ai.test/v1beta/models',
    );

    await client.estimate(
      apiKey: 'secret-key',
      model: '   ',
      description: 'Oats',
    );

    expect(captured.path, contains(defaultFoodAiModel));
  });

  test('refuses non-food answers with the note', () async {
    final client = FoodAiClient(
      httpClient: MockClient(
        (_) async => http.Response(
          estimateBody(food: false, calories: 0, note: 'That is a shoe.'),
          200,
        ),
      ),
      baseUrl: 'https://ai.test/v1beta/models',
    );

    await expectLater(
      client.estimate(
        apiKey: 'secret-key',
        model: 'gemini-2.5-flash',
        description: 'A shoe',
      ),
      throwsA(
        isA<FoodAiException>().having(
          (error) => error.message,
          'message',
          contains('shoe'),
        ),
      ),
    );
  });

  test('shows the api message for a rejected key', () async {
    final client = FoodAiClient(
      httpClient: MockClient(
        (_) async => http.Response(
          jsonEncode({
            'error': {
              'code': 400,
              'message': 'API key not valid. Please pass a valid API key.',
            },
          }),
          400,
        ),
      ),
      baseUrl: 'https://ai.test/v1beta/models',
    );

    await expectLater(
      client.estimate(
        apiKey: 'not-a-key',
        model: 'gemini-2.5-flash',
        description: 'Oats',
      ),
      throwsA(
        isA<FoodAiException>().having(
          (error) => error.message,
          'message',
          'API key not valid. Please pass a valid API key.',
        ),
      ),
    );
  });

  test('maps auth, quota and server failures to readable messages', () async {
    Future<FoodAiException> errorFor(int status) async {
      final client = FoodAiClient(
        httpClient: MockClient((_) async => http.Response('{}', status)),
        baseUrl: 'https://ai.test/v1beta/models',
      );
      try {
        await client.estimate(
          apiKey: 'secret-key',
          model: 'gemini-2.5-flash',
          description: 'Oats',
        );
      } on FoodAiException catch (error) {
        return error;
      }
      fail('Expected a FoodAiException');
    }

    expect((await errorFor(403)).message, contains('key'));
    expect((await errorFor(429)).message, contains('quota'));
    expect((await errorFor(503)).message, contains('unavailable'));
  });

  test(
    'rejects empty input, oversized photos and unreadable answers',
    () async {
      var calls = 0;
      final client = FoodAiClient(
        httpClient: MockClient((_) async {
          calls++;
          return http.Response(
            jsonEncode({
              'candidates': [
                {
                  'content': {
                    'parts': [
                      {'text': 'not json'},
                    ],
                  },
                },
              ],
            }),
            200,
          );
        }),
        baseUrl: 'https://ai.test/v1beta/models',
      );

      await expectLater(
        client.estimate(
          apiKey: '',
          model: 'gemini-2.5-flash',
          description: 'Oats',
        ),
        throwsA(isA<FoodAiException>()),
      );
      await expectLater(
        client.estimate(
          apiKey: 'secret-key',
          model: 'gemini-2.5-flash',
          description: '   ',
        ),
        throwsA(isA<FoodAiException>()),
      );
      await expectLater(
        client.estimate(
          apiKey: 'secret-key',
          model: 'gemini-2.5-flash',
          description: 'Oats',
          imageBytes: Uint8List(maxAiImageBytes + 1),
        ),
        throwsA(isA<FoodAiException>()),
      );
      expect(calls, 0);

      await expectLater(
        client.estimate(
          apiKey: 'secret-key',
          model: 'gemini-2.5-flash',
          description: 'Oats',
        ),
        throwsA(
          isA<FoodAiException>().having(
            (error) => error.message,
            'message',
            contains('unreadable'),
          ),
        ),
      );
    },
  );
}
