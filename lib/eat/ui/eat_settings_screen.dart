import 'package:material_ui/material_ui.dart';

import '../../theme.dart';
import '../../training/ui/widgets.dart';
import '../eat_scope.dart';
import '../models.dart';

class EatSettingsScreen extends StatefulWidget {
  const EatSettingsScreen({super.key});

  @override
  State<EatSettingsScreen> createState() => _EatSettingsScreenState();
}

class _EatSettingsScreenState extends State<EatSettingsScreen> {
  final _goal = TextEditingController();
  bool _loaded = false;
  bool _working = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_loaded) return;
    _loaded = true;
    _syncFrom(EatScope.of(context).settings);
  }

  @override
  void dispose() {
    _goal.dispose();
    super.dispose();
  }

  void _syncFrom(EatSettings settings) {
    _goal.text = '${settings.calorieGoal}';
    if (mounted) setState(() {});
  }

  Future<void> _saveGoal() async {
    final goal = int.tryParse(_goal.text.trim());
    if (goal == null || goal < minCalorieGoal || goal > maxCalorieGoal) {
      _toast('Enter a goal between 500 and 10,000 kcal.');
      return;
    }
    final store = EatScope.of(context);
    await store.saveSettings(store.settings.copyWith(calorieGoal: goal));
    if (!mounted) return;
    _toast('Calorie goal saved.');
  }

  Future<void> _reset() async {
    final confirmed = await confirmAction(
      context,
      title: 'Reset the food diary?',
      message:
          'Every logged meal and the calorie goal are deleted from this '
          'device. Your music and training data stay. The AI key stays.',
      confirmLabel: 'Reset',
      destructive: true,
    );
    if (!confirmed || !mounted) return;
    setState(() => _working = true);
    try {
      await EatScope.of(context).resetDiary();
      if (!mounted) return;
      _syncFrom(EatScope.of(context).settings);
      _toast('Food diary reset.');
    } catch (error) {
      if (mounted) _toast('$error');
    } finally {
      if (mounted) setState(() => _working = false);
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
    final theme = Theme.of(context);
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 16, 20, 28),
      children: [
        const TrainingHeader(
          eyebrow: 'Eat',
          title: 'Settings',
          subtitle: 'The calorie goal and the local diary.',
        ),
        const SizedBox(height: 20),
        const TrainingSectionTitle(title: 'Daily goal'),
        const SizedBox(height: 10),
        TrainingCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'A soft target for the day. The diary shows how much is left '
                'and turns rose when you go past it.',
                style: theme.textTheme.bodySmall?.copyWith(
                  color: muted,
                  height: 1.4,
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                key: const Key('calorie-goal'),
                controller: _goal,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(
                  hintText: '2200',
                  suffixText: 'kcal',
                ),
              ),
              const SizedBox(height: 12),
              SizedBox(
                width: double.infinity,
                child: OutlinedButton(
                  onPressed: _saveGoal,
                  child: const Text('Save goal'),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 22),
        const TrainingSectionTitle(title: 'Data'),
        const SizedBox(height: 10),
        TrainingCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'The food diary lives on this device. It joins the same JSON '
                'backup as training and listening.',
                style: theme.textTheme.bodySmall?.copyWith(
                  color: muted,
                  height: 1.4,
                ),
              ),
              const SizedBox(height: 12),
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton(
                  onPressed: _working ? null : _reset,
                  child: Text(
                    'Reset food diary',
                    style: TextStyle(color: theme.colorScheme.error),
                  ),
                ),
              ),
              if (_working)
                const Padding(
                  padding: EdgeInsets.only(top: 4),
                  child: SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}
