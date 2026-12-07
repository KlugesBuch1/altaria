import 'package:material_ui/material_ui.dart';

import '../../theme.dart';
import '../../training/ui/widgets.dart';
import '../eat_scope.dart';
import '../models.dart';
import 'ai_estimate_sheet.dart';
import 'food_entry_sheet.dart';
import 'format.dart';

class EatDiaryScreen extends StatefulWidget {
  const EatDiaryScreen({super.key, this.onOpenSettings});

  final VoidCallback? onOpenSettings;

  @override
  State<EatDiaryScreen> createState() => _EatDiaryScreenState();
}

class _EatDiaryScreenState extends State<EatDiaryScreen> {
  DateTime _day = dayOnly(DateTime.now());
  bool _busy = false;

  bool get _isToday => isSameDay(_day, DateTime.now());

  void _shiftDay(int days) {
    final next = dayOnly(DateTime(_day.year, _day.month, _day.day + days));
    if (next.isAfter(dayOnly(DateTime.now()))) return;
    setState(() => _day = next);
  }

  Future<void> _openFoodSheet({FoodEntry? initial, Meal? meal}) async {
    if (_busy) return;
    final draft = await showModalBottomSheet<FoodEntry>(
      context: context,
      isScrollControlled: true,
      backgroundColor: panelHigh,
      showDragHandle: true,
      builder: (_) =>
          FoodEntrySheet(day: _day, initial: initial, initialMeal: meal),
    );
    if (draft == null || !mounted) return;
    final store = EatScope.of(context);
    setState(() => _busy = true);
    try {
      if (draft.id > 0) {
        await store.updateEntry(draft);
      } else {
        await store.addEntry(draft);
      }
      if (!mounted) return;
      _toast(draft.id > 0 ? 'Meal updated.' : 'Meal added.');
    } catch (error) {
      if (mounted) _toast('$error');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _aiEstimate() async {
    if (_busy) return;
    final store = EatScope.of(context);
    if (!store.aiConnected) {
      final open = await showDialog<bool>(
        context: context,
        builder: (dialogContext) => AlertDialog(
          backgroundColor: panelHigh,
          title: const Text('Connect an AI estimator'),
          content: const Text(
            'AI estimates use your own Google Gemini API key. Add it once in '
            'Eat settings, then describe a meal or add a photo here.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(false),
              child: const Text('Not now'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(dialogContext).pop(true),
              child: const Text('Open settings'),
            ),
          ],
        ),
      );
      if (open == true) widget.onOpenSettings?.call();
      return;
    }
    final draft = await showModalBottomSheet<FoodEntry>(
      context: context,
      isScrollControlled: true,
      backgroundColor: panelHigh,
      showDragHandle: true,
      builder: (_) => AiEstimateSheet(
        day: _day,
        apiKey: store.aiKey,
        model: store.settings.aiModel,
        onOpenSettings: () => widget.onOpenSettings?.call(),
      ),
    );
    if (draft == null || !mounted) return;
    await _openFoodSheet(initial: draft);
  }

  Future<void> _delete(FoodEntry entry) async {
    final store = EatScope.of(context);
    try {
      await store.deleteEntry(entry.id);
      if (!mounted) return;
      _toast('Meal removed.');
    } catch (error) {
      if (mounted) _toast('$error');
    }
  }

  void _toast(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  Widget build(BuildContext context) {
    final store = EatScope.of(context);
    final entries = store.entriesForDay(_day);
    final totals = store.totalsFor(_day);
    final goal = store.settings.calorieGoal;
    final theme = Theme.of(context);

    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 16, 20, 28),
      children: [
        const TrainingHeader(
          eyebrow: 'Eat',
          title: 'Diary',
          subtitle: 'Calories and macros, logged on this device.',
        ),
        const SizedBox(height: 16),
        _DayBar(
          day: _day,
          onPrevious: () => _shiftDay(-1),
          onNext: _isToday ? null : () => _shiftDay(1),
        ),
        const SizedBox(height: 12),
        _CalorieSummary(totals: totals, goal: goal),
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(
              child: FilledButton.icon(
                key: const Key('add-food'),
                onPressed: _busy ? null : () => _openFoodSheet(),
                icon: const Icon(Icons.add_rounded),
                label: const Text('Add food'),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: OutlinedButton.icon(
                key: const Key('ai-estimate'),
                onPressed: _busy ? null : _aiEstimate,
                icon: const Icon(Icons.auto_awesome_rounded, size: 18),
                label: const Text('AI estimate'),
              ),
            ),
          ],
        ),
        if (store.error != null) ...[
          const SizedBox(height: 12),
          Text(
            store.error!,
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.error,
            ),
          ),
        ],
        const SizedBox(height: 20),
        if (entries.isEmpty)
          EmptyPanel(
            icon: Icons.restaurant_outlined,
            title: 'No meals yet',
            message:
                'Add what you ate and the calories land here. Macros are '
                'optional but make the day more useful.',
            action: FilledButton.tonal(
              onPressed: _busy ? null : () => _openFoodSheet(),
              child: const Text('Add your first meal'),
            ),
          )
        else
          for (final meal in Meal.values)
            if (store.entriesForMeal(_day, meal).isNotEmpty) ...[
              _MealSection(
                meal: meal,
                entries: store.entriesForMeal(_day, meal),
                onEdit: (entry) => _openFoodSheet(initial: entry),
                onDelete: _delete,
              ),
              const SizedBox(height: 16),
            ],
      ],
    );
  }
}

class _DayBar extends StatelessWidget {
  const _DayBar({
    required this.day,
    required this.onPrevious,
    required this.onNext,
  });

  final DateTime day;
  final VoidCallback onPrevious;
  final VoidCallback? onNext;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return TrainingCard(
      padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
      child: Row(
        children: [
          IconButton(
            onPressed: onPrevious,
            tooltip: 'Previous day',
            icon: const Icon(Icons.chevron_left_rounded),
          ),
          Expanded(
            child: Column(
              children: [
                Text(
                  formatDayHeading(day),
                  style: theme.textTheme.titleMedium?.copyWith(color: cream),
                ),
                const SizedBox(height: 2),
                Text(
                  formatDaySubheading(day),
                  style: theme.textTheme.bodySmall?.copyWith(color: muted),
                ),
              ],
            ),
          ),
          IconButton(
            onPressed: onNext,
            tooltip: 'Next day',
            icon: const Icon(Icons.chevron_right_rounded),
          ),
        ],
      ),
    );
  }
}

class _CalorieSummary extends StatelessWidget {
  const _CalorieSummary({required this.totals, required this.goal});

  final NutritionTotals totals;
  final int goal;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final over = totals.calories > goal;
    final remaining = goal - totals.calories;
    final ratio = goal <= 0 ? 0.0 : (totals.calories / goal).clamp(0.0, 1.0);
    final percent = goal <= 0 ? 0 : (totals.calories / goal * 100).round();
    final tag = over
        ? '${formatCalories(-remaining)} over'
        : '${formatCalories(remaining)} left';

    return TrainingCard(
      color: panelHigh,
      padding: const EdgeInsets.fromLTRB(18, 18, 18, 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text(
                formatCalories(totals.calories),
                style: theme.textTheme.displaySmall?.copyWith(
                  color: cream,
                  height: 1,
                  fontSize: 40,
                ),
              ),
              const SizedBox(width: 6),
              Padding(
                padding: const EdgeInsets.only(bottom: 5),
                child: Text(
                  'kcal',
                  style: theme.textTheme.bodyMedium?.copyWith(color: muted),
                ),
              ),
              const Spacer(),
              TrainingTag(label: tag, color: over ? rose : frost),
            ],
          ),
          const SizedBox(height: 12),
          ClipRRect(
            borderRadius: BorderRadius.circular(4),
            child: LinearProgressIndicator(
              value: ratio,
              minHeight: 7,
              backgroundColor: hairline,
              color: over ? rose : ember,
            ),
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Text(
                'Goal ${formatCalories(goal)}',
                style: theme.textTheme.bodySmall?.copyWith(color: muted),
              ),
              const Spacer(),
              Text(
                '$percent%',
                style: theme.textTheme.bodySmall?.copyWith(
                  color: over ? rose : frost,
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          SectionDivider(),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: StatCell(
                  value: formatGrams(totals.proteinG),
                  label: 'Protein g',
                  accent: frost,
                ),
              ),
              Expanded(
                child: StatCell(
                  value: formatGrams(totals.carbsG),
                  label: 'Carbs g',
                ),
              ),
              Expanded(
                child: StatCell(
                  value: formatGrams(totals.fatG),
                  label: 'Fat g',
                  accent: ember,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _MealSection extends StatelessWidget {
  const _MealSection({
    required this.meal,
    required this.entries,
    required this.onEdit,
    required this.onDelete,
  });

  final Meal meal;
  final List<FoodEntry> entries;
  final ValueChanged<FoodEntry> onEdit;
  final ValueChanged<FoodEntry> onDelete;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final calories = entries.fold<int>(
      0,
      (total, entry) => total + entry.calories,
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        TrainingSectionTitle(
          title: meal.label,
          action: Text(
            '${formatCalories(calories)} kcal',
            style: theme.textTheme.labelSmall?.copyWith(
              color: ember,
              letterSpacing: 1.1,
            ),
          ),
        ),
        const SizedBox(height: 8),
        TrainingCard(
          padding: EdgeInsets.zero,
          child: Column(
            children: [
              for (var index = 0; index < entries.length; index++) ...[
                _EntryTile(
                  entry: entries[index],
                  onEdit: () => onEdit(entries[index]),
                  onDelete: () => onDelete(entries[index]),
                ),
                if (index < entries.length - 1)
                  const Divider(height: 1, indent: 14, endIndent: 14),
              ],
            ],
          ),
        ),
      ],
    );
  }
}

class _EntryTile extends StatelessWidget {
  const _EntryTile({
    required this.entry,
    required this.onEdit,
    required this.onDelete,
  });

  final FoodEntry entry;
  final VoidCallback onEdit;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return InkWell(
      onTap: onEdit,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 11, 2, 11),
        child: Row(
          children: [
            SizedBox(
              width: 44,
              child: Text(
                formatEntryTime(entry.loggedAt),
                style: theme.textTheme.bodySmall?.copyWith(color: muted),
              ),
            ),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Flexible(
                        child: Text(
                          entry.name,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: theme.textTheme.bodyMedium?.copyWith(
                            color: cream,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      if (entry.estimated) ...[
                        const SizedBox(width: 6),
                        const TrainingTag(label: 'AI'),
                      ],
                    ],
                  ),
                  const SizedBox(height: 3),
                  Text(
                    formatMacros(NutritionTotals.of([entry])),
                    style: theme.textTheme.bodySmall?.copyWith(color: muted),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Text(
                  formatCalories(entry.calories),
                  style: theme.textTheme.titleMedium?.copyWith(color: cream),
                ),
                Text(
                  'kcal',
                  style: theme.textTheme.labelSmall?.copyWith(
                    color: muted,
                    letterSpacing: 0.8,
                  ),
                ),
              ],
            ),
            PopupMenuButton<_EntryAction>(
              padding: EdgeInsets.zero,
              icon: const Icon(Icons.more_vert_rounded, color: muted, size: 20),
              color: panelHigh,
              onSelected: (action) {
                if (action == _EntryAction.edit) onEdit();
                if (action == _EntryAction.delete) onDelete();
              },
              itemBuilder: (context) => [
                const PopupMenuItem(
                  value: _EntryAction.edit,
                  child: Text('Edit'),
                ),
                PopupMenuItem(
                  value: _EntryAction.delete,
                  child: Text(
                    'Delete',
                    style: TextStyle(color: theme.colorScheme.error),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

enum _EntryAction { edit, delete }
