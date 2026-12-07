import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../../theme.dart';
import '../../training/ui/widgets.dart';
import '../eat_scope.dart';
import '../models.dart';
import 'format.dart';

class EatTrendsScreen extends StatelessWidget {
  const EatTrendsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final store = EatScope.of(context);
    final theme = Theme.of(context);
    final today = dayOnly(DateTime.now());
    final days = [
      for (var index = 6; index >= 0; index--)
        DateTime(today.year, today.month, today.day - index),
    ];
    final totals = days.map(store.totalsFor).toList(growable: false);
    final weekTotal = totals.fold<int>(
      0,
      (total, entry) => total + entry.calories,
    );
    final average = (weekTotal / days.length).round();
    final loggedDays = days
        .where((day) => store.entriesForDay(day).isNotEmpty)
        .length;
    final goal = store.settings.calorieGoal;
    final logged = <DateTime>{
      for (final entry in store.entries) dayOnly(entry.loggedAt),
    }.toList()..sort((a, b) => b.compareTo(a));
    final recent = logged.take(14).toList(growable: false);

    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 16, 20, 28),
      children: [
        const TrainingHeader(
          eyebrow: 'Eat',
          title: 'Trends',
          subtitle: 'The last seven days against your calorie goal.',
        ),
        const SizedBox(height: 18),
        TrainingCard(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
          child: Row(
            children: [
              Expanded(
                child: StatCell(
                  value: formatCalories(average),
                  label: 'Daily avg',
                  accent: ember,
                ),
              ),
              Expanded(
                child: StatCell(
                  value: '$loggedDays/7',
                  label: 'Days logged',
                  accent: frost,
                ),
              ),
              Expanded(
                child: StatCell(value: formatCalories(goal), label: 'Goal'),
              ),
            ],
          ),
        ),
        const SizedBox(height: 20),
        const TrainingSectionTitle(title: 'This week'),
        const SizedBox(height: 10),
        if (store.entries.isEmpty)
          const EmptyPanel(
            icon: Icons.insights_rounded,
            title: 'Nothing to chart yet',
            message:
                'Log a few meals and the week fills in. A day with no food '
                'counts as zero, not as a missed target.',
          )
        else
          TrainingCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Text(
                      'Goal ${formatCalories(goal)}',
                      style: theme.textTheme.bodySmall?.copyWith(color: muted),
                    ),
                    const Spacer(),
                    Text(
                      'kcal',
                      style: theme.textTheme.labelSmall?.copyWith(
                        color: muted,
                        letterSpacing: 1,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                _WeekChart(days: days, totals: totals, goal: goal),
                const SizedBox(height: 8),
                Text(
                  'Bars turn rose when a day goes over the goal.',
                  style: theme.textTheme.bodySmall?.copyWith(color: muted),
                ),
              ],
            ),
          ),
        const SizedBox(height: 20),
        const TrainingSectionTitle(title: 'Recent days'),
        const SizedBox(height: 10),
        if (recent.isEmpty)
          const EmptyPanel(
            icon: Icons.calendar_today_outlined,
            title: 'No days logged',
            message: 'Meals you add show up here, newest first.',
          )
        else
          TrainingCard(
            padding: EdgeInsets.zero,
            child: Column(
              children: [
                for (var index = 0; index < recent.length; index++) ...[
                  _RecentDayRow(
                    day: recent[index],
                    totals: store.totalsFor(recent[index]),
                    goal: goal,
                    entries: store.entriesForDay(recent[index]).length,
                  ),
                  if (index < recent.length - 1)
                    const Divider(height: 1, indent: 14, endIndent: 14),
                ],
              ],
            ),
          ),
      ],
    );
  }
}

class _WeekChart extends StatelessWidget {
  const _WeekChart({
    required this.days,
    required this.totals,
    required this.goal,
  });

  final List<DateTime> days;
  final List<NutritionTotals> totals;
  final int goal;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final maxValue = [
      goal,
      ...totals.map((total) => total.calories),
      1,
    ].reduce(math.max).toDouble();

    return SizedBox(
      height: 150,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          for (var index = 0; index < days.length; index++)
            Expanded(
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 3),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.end,
                  children: [
                    Text(
                      totals[index].calories == 0
                          ? ''
                          : formatCalories(totals[index].calories),
                      maxLines: 1,
                      overflow: TextOverflow.clip,
                      style: theme.textTheme.labelSmall?.copyWith(
                        color: muted,
                        fontSize: 9,
                        letterSpacing: 0,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Container(
                      height: totals[index].calories == 0
                          ? 3
                          : 6 + (totals[index].calories / maxValue) * 92,
                      decoration: BoxDecoration(
                        color: totals[index].calories == 0
                            ? hairline
                            : totals[index].calories > goal
                            ? rose
                            : ember,
                        borderRadius: const BorderRadius.vertical(
                          top: Radius.circular(4),
                        ),
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      formatShortDay(days[index]),
                      maxLines: 1,
                      style: theme.textTheme.labelSmall?.copyWith(
                        color: muted,
                        fontSize: 9,
                        letterSpacing: 0.4,
                      ),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _RecentDayRow extends StatelessWidget {
  const _RecentDayRow({
    required this.day,
    required this.totals,
    required this.goal,
    required this.entries,
  });

  final DateTime day;
  final NutritionTotals totals;
  final int goal;
  final int entries;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final difference = totals.calories - goal;
    final delta = difference == 0
        ? 'on goal'
        : difference > 0
        ? '${formatCalories(difference)} over'
        : '${formatCalories(-difference)} under';
    return Padding(
      padding: const EdgeInsets.fromLTRB(14, 11, 14, 11),
      child: Row(
        children: [
          SizedBox(
            width: 84,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  formatDayLabel(day),
                  style: theme.textTheme.bodyMedium?.copyWith(color: cream),
                ),
                const SizedBox(height: 2),
                Text(
                  '$entries ${entries == 1 ? 'meal' : 'meals'}',
                  style: theme.textTheme.bodySmall?.copyWith(color: muted),
                ),
              ],
            ),
          ),
          Expanded(
            child: Text(
              formatMacros(totals),
              style: theme.textTheme.bodySmall?.copyWith(color: muted),
            ),
          ),
          const SizedBox(width: 8),
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text(
                '${formatCalories(totals.calories)} kcal',
                style: theme.textTheme.bodyMedium?.copyWith(color: cream),
              ),
              const SizedBox(height: 2),
              Text(
                delta,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: difference > 0 ? rose : frost,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
