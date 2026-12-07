import 'dart:math' as math;

const int defaultCalorieGoal = 2200;
const int minCalorieGoal = 500;
const int maxCalorieGoal = 10000;
const int maxFoodCalories = 10000;
const double maxFoodMacroGrams = 1000;
const String defaultFoodAiModel = 'gemini-2.5-flash';

enum Meal {
  breakfast,
  lunch,
  dinner,
  snack;

  static Meal parse(Object? value) {
    for (final meal in values) {
      if (meal.storage == value) return meal;
    }
    return snack;
  }

  String get storage => name;

  String get label => switch (this) {
    breakfast => 'Breakfast',
    lunch => 'Lunch',
    dinner => 'Dinner',
    snack => 'Snack',
  };
}

class FoodEntry {
  const FoodEntry({
    required this.id,
    required this.loggedAt,
    required this.name,
    required this.meal,
    required this.calories,
    this.proteinG = 0,
    this.carbsG = 0,
    this.fatG = 0,
    this.estimated = false,
    this.note = '',
  });

  final int id;
  final DateTime loggedAt;
  final String name;
  final Meal meal;
  final int calories;
  final double proteinG;
  final double carbsG;
  final double fatG;
  final bool estimated;
  final String note;

  FoodEntry copyWith({
    int? id,
    DateTime? loggedAt,
    String? name,
    Meal? meal,
    int? calories,
    double? proteinG,
    double? carbsG,
    double? fatG,
    bool? estimated,
    String? note,
  }) {
    return FoodEntry(
      id: id ?? this.id,
      loggedAt: loggedAt ?? this.loggedAt,
      name: name ?? this.name,
      meal: meal ?? this.meal,
      calories: calories ?? this.calories,
      proteinG: proteinG ?? this.proteinG,
      carbsG: carbsG ?? this.carbsG,
      fatG: fatG ?? this.fatG,
      estimated: estimated ?? this.estimated,
      note: note ?? this.note,
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'loggedAt': loggedAt.toIso8601String(),
    'name': name,
    'meal': meal.storage,
    'calories': calories,
    'proteinG': proteinG,
    'carbsG': carbsG,
    'fatG': fatG,
    'estimated': estimated,
    'note': note,
  };

  factory FoodEntry.fromJson(Map<String, dynamic> json) {
    return FoodEntry(
      id: (json['id'] as num?)?.toInt() ?? 0,
      loggedAt:
          DateTime.tryParse(json['loggedAt'] as String? ?? '') ??
          DateTime.fromMillisecondsSinceEpoch(0),
      name: (json['name'] as String?) ?? '',
      meal: Meal.parse(json['meal']),
      calories: (json['calories'] as num?)?.round() ?? 0,
      proteinG: (json['proteinG'] as num?)?.toDouble() ?? 0,
      carbsG: (json['carbsG'] as num?)?.toDouble() ?? 0,
      fatG: (json['fatG'] as num?)?.toDouble() ?? 0,
      estimated: json['estimated'] == true,
      note: (json['note'] as String?) ?? '',
    );
  }

  @override
  bool operator ==(Object other) =>
      other is FoodEntry &&
      other.id == id &&
      other.loggedAt == loggedAt &&
      other.name == name &&
      other.meal == meal &&
      other.calories == calories &&
      other.proteinG == proteinG &&
      other.carbsG == carbsG &&
      other.fatG == fatG &&
      other.estimated == estimated &&
      other.note == note;

  @override
  int get hashCode => Object.hash(
    id,
    loggedAt,
    name,
    meal,
    calories,
    proteinG,
    carbsG,
    fatG,
    estimated,
    note,
  );
}

class NutritionTotals {
  const NutritionTotals({
    this.calories = 0,
    this.proteinG = 0,
    this.carbsG = 0,
    this.fatG = 0,
  });

  final int calories;
  final double proteinG;
  final double carbsG;
  final double fatG;

  factory NutritionTotals.of(Iterable<FoodEntry> entries) {
    var calories = 0;
    var protein = 0.0;
    var carbs = 0.0;
    var fat = 0.0;
    for (final entry in entries) {
      calories += entry.calories;
      protein += entry.proteinG;
      carbs += entry.carbsG;
      fat += entry.fatG;
    }
    return NutritionTotals(
      calories: calories,
      proteinG: protein,
      carbsG: carbs,
      fatG: fat,
    );
  }

  bool get isEmpty =>
      calories == 0 && proteinG == 0 && carbsG == 0 && fatG == 0;
}

class EatSettings {
  const EatSettings({
    this.calorieGoal = defaultCalorieGoal,
    this.aiModel = defaultFoodAiModel,
  });

  final int calorieGoal;
  final String aiModel;

  EatSettings copyWith({int? calorieGoal, String? aiModel}) {
    return EatSettings(
      calorieGoal: calorieGoal ?? this.calorieGoal,
      aiModel: aiModel ?? this.aiModel,
    );
  }

  Map<String, dynamic> toJson() => {
    'calorieGoal': calorieGoal,
    'aiModel': aiModel,
  };

  factory EatSettings.fromJson(Map<String, dynamic> json) {
    final goal = (json['calorieGoal'] as num?)?.toInt() ?? defaultCalorieGoal;
    final model = (json['aiModel'] as String?)?.trim() ?? '';
    return EatSettings(
      calorieGoal: goal < minCalorieGoal || goal > maxCalorieGoal
          ? defaultCalorieGoal
          : goal,
      aiModel: model.isEmpty ? defaultFoodAiModel : model,
    );
  }
}

int clampCalorieGoal(int value) =>
    math.min(math.max(value, minCalorieGoal), maxCalorieGoal);
