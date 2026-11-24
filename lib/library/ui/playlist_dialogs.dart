import 'package:material_ui/material_ui.dart';

import '../../theme.dart';

Future<String?> promptPlaylistName(
  BuildContext context, {
  String title = 'New playlist',
  String confirmLabel = 'Create',
  String initial = '',
}) async {
  final controller = TextEditingController(text: initial);
  final result = await showDialog<String>(
    context: context,
    builder: (context) {
      return StatefulBuilder(
        builder: (context, setState) {
          final value = controller.text.trim();
          void submit() {
            if (value.isEmpty) return;
            Navigator.of(context).pop(value);
          }

          return AlertDialog(
            backgroundColor: panelHigh,
            title: Text(title),
            content: TextField(
              controller: controller,
              autofocus: true,
              textInputAction: TextInputAction.done,
              onChanged: (_) => setState(() {}),
              onSubmitted: (_) => submit(),
              decoration: const InputDecoration(hintText: 'Playlist name'),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.of(context).pop(),
                child: const Text('Cancel'),
              ),
              FilledButton(
                onPressed: value.isEmpty ? null : submit,
                child: Text(confirmLabel),
              ),
            ],
          );
        },
      );
    },
  );
  controller.dispose();
  return result;
}

Future<bool> confirmLibraryAction(
  BuildContext context, {
  required String title,
  required String message,
  required String confirmLabel,
}) async {
  final result = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      backgroundColor: panelHigh,
      title: Text(title),
      content: Text(
        message,
        style: Theme.of(context).textTheme.bodyMedium
            ?.copyWith(color: muted, height: 1.4),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(false),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: () => Navigator.of(context).pop(true),
          child: Text(confirmLabel),
        ),
      ],
    ),
  );
  return result ?? false;
}
