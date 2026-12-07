import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../../theme.dart';
import '../../training/ui/widgets.dart';
import '../ai_client.dart';
import '../models.dart';
import 'format.dart';

class AiEstimateSheet extends StatefulWidget {
  const AiEstimateSheet({
    super.key,
    required this.day,
    required this.apiKey,
    required this.model,
    required this.onOpenSettings,
  });

  final DateTime day;
  final String apiKey;
  final String model;
  final VoidCallback onOpenSettings;

  @override
  State<AiEstimateSheet> createState() => _AiEstimateSheetState();
}

class _AiEstimateSheetState extends State<AiEstimateSheet> {
  final _description = TextEditingController();
  late final FoodAiClient _client;
  Uint8List? _image;
  String? _imageName;
  String? _imageMime;
  FoodAiEstimate? _estimate;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _client = FoodAiClient();
  }

  @override
  void dispose() {
    _client.close();
    _description.dispose();
    super.dispose();
  }

  bool get _connected => widget.apiKey.trim().isNotEmpty;

  Future<void> _pickPhoto() async {
    if (_busy) return;
    try {
      final file = await FilePicker.pickFile(
        type: FileType.image,
        compressionQuality: 70,
      );
      if (file == null) return;
      final bytes = await file.readAsBytes();
      final mime = _mimeFor(file.extension);
      if (bytes.isEmpty) {
        setState(() => _error = 'That photo could not be read.');
        return;
      }
      if (mime == null) {
        setState(() => _error = 'Pick a JPEG, PNG, WebP or HEIC photo.');
        return;
      }
      if (bytes.length > maxAiImageBytes) {
        setState(() => _error = 'Pick a photo under 4 MB.');
        return;
      }
      if (!mounted) return;
      setState(() {
        _image = bytes;
        _imageMime = mime;
        _imageName = file.name;
        _error = null;
      });
    } catch (error) {
      if (mounted) setState(() => _error = '$error');
    }
  }

  void _removePhoto() {
    setState(() {
      _image = null;
      _imageName = null;
      _imageMime = null;
    });
  }

  Future<void> _estimateNow() async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final estimate = await _client.estimate(
        apiKey: widget.apiKey,
        model: widget.model,
        description: _description.text,
        imageBytes: _image,
        imageMimeType: _imageMime,
      );
      if (!mounted) return;
      setState(() => _estimate = estimate);
    } on FoodAiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } catch (_) {
      if (mounted) {
        setState(() => _error = 'The estimate failed. Try again.');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _review() {
    final estimate = _estimate;
    if (estimate == null) return;
    final now = DateTime.now();
    final loggedAt = isSameDay(widget.day, now)
        ? now
        : DateTime(widget.day.year, widget.day.month, widget.day.day, 12);
    Navigator.of(context).pop(
      FoodEntry(
        id: 0,
        loggedAt: loggedAt,
        name: estimate.name,
        meal: mealForTime(loggedAt),
        calories: estimate.calories,
        proteinG: estimate.proteinG,
        carbsG: estimate.carbsG,
        fatG: estimate.fatG,
        estimated: true,
        note: estimate.note,
      ),
    );
  }

  void _startOver() {
    setState(() {
      _estimate = null;
      _error = null;
    });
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
                      'AI estimate',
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
              Text(
                'Describe the meal or add a photo. Gemini estimates the '
                'calories and macros, then you check the portion before it '
                'is saved.',
                style: theme.textTheme.bodySmall?.copyWith(
                  color: muted,
                  height: 1.4,
                ),
              ),
              const SizedBox(height: 18),
              if (!_connected)
                EmptyPanel(
                  icon: Icons.key_rounded,
                  title: 'No AI key yet',
                  message:
                      'The estimate uses your own Google Gemini API key. '
                      'Add it once in Eat settings, then come back here.',
                  action: FilledButton.tonal(
                    onPressed: () {
                      Navigator.of(context).pop();
                      widget.onOpenSettings();
                    },
                    child: const Text('Open Eat settings'),
                  ),
                )
              else if (_estimate == null)
                _input(theme)
              else
                _result(theme, _estimate!),
            ],
          ),
        ),
      ),
    );
  }

  Widget _input(ThemeData theme) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const FieldLabel('The meal'),
        TextField(
          key: const Key('ai-description'),
          controller: _description,
          minLines: 2,
          maxLines: 4,
          textCapitalization: TextCapitalization.sentences,
          decoration: const InputDecoration(
            hintText: 'Two eggs on toast with butter and a coffee',
          ),
        ),
        const SizedBox(height: 12),
        if (_image == null)
          SizedBox(
            width: double.infinity,
            child: OutlinedButton.icon(
              onPressed: _busy ? null : _pickPhoto,
              icon: const Icon(Icons.add_photo_alternate_outlined, size: 18),
              label: const Text('Add a photo'),
            ),
          )
        else
          TrainingCard(
            padding: const EdgeInsets.all(10),
            child: Row(
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(8),
                  child: SizedBox(
                    width: 56,
                    height: 56,
                    child: Image.memory(
                      _image!,
                      fit: BoxFit.cover,
                      errorBuilder: (_, _, _) => const ColoredBox(
                        color: panelHigh,
                        child: Icon(
                          Icons.image_not_supported_outlined,
                          color: muted,
                        ),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    _imageName ?? 'Photo attached',
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.bodySmall?.copyWith(color: cream),
                  ),
                ),
                TextButton(
                  onPressed: _busy ? null : _removePhoto,
                  child: const Text('Remove'),
                ),
              ],
            ),
          ),
        if (_error != null) ...[
          const SizedBox(height: 12),
          Text(
            _error!,
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.error,
              height: 1.35,
            ),
          ),
        ],
        const SizedBox(height: 16),
        SizedBox(
          width: double.infinity,
          child: FilledButton.icon(
            key: const Key('estimate-food'),
            onPressed: _busy ? null : _estimateNow,
            icon: _busy
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.auto_awesome_rounded, size: 18),
            label: Text(_busy ? 'Estimating…' : 'Estimate calories'),
          ),
        ),
        const SizedBox(height: 8),
        Text(
          'Estimates are a guess. You can edit everything before saving.',
          style: theme.textTheme.bodySmall?.copyWith(color: muted),
        ),
      ],
    );
  }

  Widget _result(ThemeData theme, FoodAiEstimate estimate) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        TrainingCard(
          color: panelHigh,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  const TrainingTag(label: 'AI estimate'),
                  const Spacer(),
                  Text(
                    'Review',
                    style: theme.textTheme.labelSmall?.copyWith(
                      color: frost,
                      letterSpacing: 1.2,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              Text(
                estimate.name,
                style: theme.textTheme.titleLarge?.copyWith(color: cream),
              ),
              const SizedBox(height: 10),
              Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text(
                    formatCalories(estimate.calories),
                    style: theme.textTheme.displaySmall?.copyWith(
                      color: cream,
                      height: 1,
                      fontSize: 38,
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
                ],
              ),
              const SizedBox(height: 14),
              SectionDivider(),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: StatCell(
                      value: formatGrams(estimate.proteinG),
                      label: 'Protein g',
                      accent: frost,
                    ),
                  ),
                  Expanded(
                    child: StatCell(
                      value: formatGrams(estimate.carbsG),
                      label: 'Carbs g',
                    ),
                  ),
                  Expanded(
                    child: StatCell(
                      value: formatGrams(estimate.fatG),
                      label: 'Fat g',
                      accent: ember,
                    ),
                  ),
                ],
              ),
              if (estimate.note.isNotEmpty) ...[
                const SizedBox(height: 12),
                Text(
                  estimate.note,
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: muted,
                    height: 1.35,
                  ),
                ),
              ],
            ],
          ),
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
        const SizedBox(height: 16),
        Row(
          children: [
            TextButton(
              onPressed: _busy ? null : _startOver,
              child: const Text('Start over'),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: FilledButton(
                onPressed: _review,
                child: const Text('Review & add'),
              ),
            ),
          ],
        ),
      ],
    );
  }
}

String? _mimeFor(String? extension) {
  return switch (extension?.toLowerCase()) {
    'jpg' || 'jpeg' => 'image/jpeg',
    'png' => 'image/png',
    'webp' => 'image/webp',
    'heic' || 'heif' => 'image/heic',
    null || '' => 'image/jpeg',
    _ => null,
  };
}
