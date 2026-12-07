import 'package:material_ui/material_ui.dart';

import '../../theme.dart';
import '../../training/ui/widgets.dart';
import '../models.dart';
import 'format.dart';

class FoodEntrySheet extends StatefulWidget {
  const FoodEntrySheet({
    super.key,
    required this.day,
    this.initial,
    this.initialMeal,
  });

  final DateTime day;
  final FoodEntry? initial;
  final Meal? initialMeal;

  @override
  State<FoodEntrySheet> createState() => _FoodEntrySheetState();
}

class _FoodEntrySheetState extends State<FoodEntrySheet> {
  late final TextEditingController _name;
  late final TextEditingController _calories;
  late final TextEditingController _protein;
  late final TextEditingController _carbs;
  late final TextEditingController _fat;
  late Meal _meal;
  late DateTime _loggedAt;
  late bool _estimated;
  late String _note;
  String? _error;

  bool get _editing => (widget.initial?.id ?? 0) > 0;

  @override
  void initState() {
    super.initState();
    final initial = widget.initial;
    _name = TextEditingController(text: initial?.name ?? '');
    _calories = TextEditingController(
      text: initial == null ? '' : '${initial.calories}',
    );
    _protein = TextEditingController(
      text: initial == null ? '' : formatGrams(initial.proteinG),
    );
    _carbs = TextEditingController(
      text: initial == null ? '' : formatGrams(initial.carbsG),
    );
    _fat = TextEditingController(
      text: initial == null ? '' : formatGrams(initial.fatG),
    );
    final now = DateTime.now();
    _meal =
        initial?.meal ??
        widget.initialMeal ??
        mealForTime(isSameDay(widget.day, now) ? now : widget.day);
    _loggedAt =
        initial?.loggedAt ??
        (isSameDay(widget.day, now)
            ? now
            : DateTime(widget.day.year, widget.day.month, widget.day.day, 12));
    _estimated = initial?.estimated ?? false;
    _note = initial?.note ?? '';
  }

  @override
  void dispose() {
    _name.dispose();
    _calories.dispose();
    _protein.dispose();
    _carbs.dispose();
    _fat.dispose();
    super.dispose();
  }

  void _save() {
    final name = _name.text.trim();
    if (name.isEmpty) {
      setState(() => _error = 'Give the meal a name.');
      return;
    }
    final caloriesText = _calories.text.trim();
    final calories = caloriesText.isEmpty
        ? null
        : _parseNumber(caloriesText)?.round();
    if (calories == null || calories < 0 || calories > maxFoodCalories) {
      setState(() => _error = 'Enter calories between 0 and 10,000.');
      return;
    }
    final protein = _parseNumber(_protein.text);
    final carbs = _parseNumber(_carbs.text);
    final fat = _parseNumber(_fat.text);
    if (_badMacro(protein) || _badMacro(carbs) || _badMacro(fat)) {
      setState(() => _error = 'Enter protein, carbs and fat in grams.');
      return;
    }
    Navigator.of(context).pop(
      FoodEntry(
        id: widget.initial?.id ?? 0,
        loggedAt: _loggedAt,
        name: name,
        meal: _meal,
        calories: calories,
        proteinG: protein!,
        carbsG: carbs!,
        fatG: fat!,
        estimated: _estimated,
        note: _note,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SafeArea(
        top: false,
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      _editing
                          ? 'Edit food'
                          : _estimated
                          ? 'Review estimate'
                          : 'Add food',
                      style: theme.textTheme.headlineSmall,
                    ),
                  ),
                  IconButton(
                    onPressed: () => Navigator.of(context).pop(),
                    tooltip: 'Close',
                    icon: const Icon(Icons.close_rounded),
                  ),
                ],
              ),
              if (_estimated) ...[
                Row(
                  children: [
                    const TrainingTag(label: 'AI estimate'),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Check the portion before saving.',
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: muted,
                        ),
                      ),
                    ),
                  ],
                ),
                if (_note.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Text(
                    _note,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: muted,
                      height: 1.35,
                    ),
                  ),
                ],
                const SizedBox(height: 16),
              ],
              const FieldLabel('Meal'),
              Wrap(
                spacing: 7,
                runSpacing: 7,
                children: [
                  for (final meal in Meal.values)
                    ChoiceChip(
                      label: Text(meal.label),
                      selected: _meal == meal,
                      showCheckmark: false,
                      backgroundColor: panel,
                      selectedColor: wine,
                      side: BorderSide(color: _meal == meal ? ember : hairline),
                      labelStyle: theme.textTheme.bodySmall?.copyWith(
                        color: cream,
                      ),
                      onSelected: (_) => setState(() => _meal = meal),
                    ),
                ],
              ),
              const SizedBox(height: 16),
              const FieldLabel('What did you eat?'),
              TextField(
                key: const Key('food-name'),
                controller: _name,
                autofocus: !_editing && !_estimated,
                textCapitalization: TextCapitalization.sentences,
                decoration: const InputDecoration(
                  hintText: 'Chicken rice bowl',
                ),
              ),
              const SizedBox(height: 14),
              const FieldLabel('Calories'),
              TextField(
                key: const Key('food-calories'),
                controller: _calories,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(
                  hintText: '550',
                  suffixText: 'kcal',
                ),
              ),
              const SizedBox(height: 14),
              const FieldLabel('Macros'),
              Row(
                children: [
                  Expanded(
                    child: _MacroField(
                      key: const Key('food-protein'),
                      controller: _protein,
                      label: 'Protein',
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: _MacroField(
                      key: const Key('food-carbs'),
                      controller: _carbs,
                      label: 'Carbs',
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: _MacroField(
                      key: const Key('food-fat'),
                      controller: _fat,
                      label: 'Fat',
                    ),
                  ),
                ],
              ),
              if (_error != null) ...[
                const SizedBox(height: 12),
                Text(
                  _error!,
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: theme.colorScheme.error,
                  ),
                ),
              ],
              const SizedBox(height: 18),
              SizedBox(
                width: double.infinity,
                child: FilledButton(
                  key: const Key('save-food'),
                  onPressed: _save,
                  child: Text(_editing ? 'Save changes' : 'Add to diary'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _MacroField extends StatelessWidget {
  const _MacroField({super.key, required this.controller, required this.label});

  final TextEditingController controller;
  final String label;

  @override
  Widget build(BuildContext context) {
    return TextField(
      controller: controller,
      keyboardType: const TextInputType.numberWithOptions(decimal: true),
      decoration: InputDecoration(hintText: label, suffixText: 'g'),
    );
  }
}

double? _parseNumber(String value) {
  final text = value.trim().replaceAll(',', '.');
  if (text.isEmpty) return 0;
  return double.tryParse(text);
}

bool _badMacro(double? value) =>
    value == null || !value.isFinite || value < 0 || value > maxFoodMacroGrams;
