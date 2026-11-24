import 'package:material_ui/material_ui.dart';

import 'library_store.dart';

class LibraryScope extends InheritedNotifier<LibraryStore> {
  const LibraryScope({
    super.key,
    required LibraryStore store,
    required super.child,
  }) : super(notifier: store);

  static LibraryStore of(BuildContext context) {
    final store = maybeOf(context);
    assert(store != null, 'LibraryScope is missing above this widget');
    return store!;
  }

  static LibraryStore? maybeOf(BuildContext context) {
    return context.dependOnInheritedWidgetOfExactType<LibraryScope>()?.notifier;
  }
}
