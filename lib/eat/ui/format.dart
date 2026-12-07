import '../../training/ui/format.dart';
import '../models.dart';

const _shortWeekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

String formatCalories(int value) {
  final digits = value.abs().toString();
  final buffer = StringBuffer();
  for (var index = 0; index < digits.length; index++) {
    if (index > 0 && (digits.length - index) % 3 == 0) buffer.write(',');
    buffer.write(digits[index]);
  }
  return value < 0 ? '-$buffer' : buffer.toString();
}

String formatGrams(double value) {
  if (value == 0) return '0';
  if (value == value.roundToDouble()) return value.toStringAsFixed(0);
  return value.toStringAsFixed(1);
}

String formatMacros(NutritionTotals totals) {
  return 'P ${formatGrams(totals.proteinG)} · '
      'C ${formatGrams(totals.carbsG)} · '
      'F ${formatGrams(totals.fatG)}';
}

String formatEntryTime(DateTime date) {
  return '${date.hour.toString().padLeft(2, '0')}:'
      '${date.minute.toString().padLeft(2, '0')}';
}

String formatDayHeading(DateTime day) {
  final now = DateTime.now();
  final today = DateTime(now.year, now.month, now.day);
  final target = DateTime(day.year, day.month, day.day);
  final difference = today.difference(target).inDays;
  if (difference == 0) return 'Today';
  if (difference == 1) return 'Yesterday';
  return formatWeekdayDate(day);
}

String formatDaySubheading(DateTime day) => formatDate(day);

String formatDayLabel(DateTime day) {
  final heading = formatDayHeading(day);
  if (heading == 'Today' || heading == 'Yesterday') return heading;
  return formatDate(day);
}

String formatShortDay(DateTime day) => _shortWeekdays[day.weekday - 1];

Meal mealForTime(DateTime time) {
  if (time.hour < 11) return Meal.breakfast;
  if (time.hour < 15) return Meal.lunch;
  if (time.hour < 21) return Meal.dinner;
  return Meal.snack;
}

DateTime dayOnly(DateTime date) => DateTime(date.year, date.month, date.day);

bool isSameDay(DateTime a, DateTime b) =>
    a.year == b.year && a.month == b.month && a.day == b.day;
