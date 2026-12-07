import 'package:material_ui/material_ui.dart';

import 'store.dart';

class EatScope extends InheritedNotifier<EatStore> {
  const EatScope({super.key, required EatStore store, required super.child})
    : super(notifier: store);

  static EatStore of(BuildContext context) {
    final scope = context.dependOnInheritedWidgetOfExactType<EatScope>();
    assert(scope != null, 'EatScope is missing above this widget');
    return scope!.notifier!;
  }
}
