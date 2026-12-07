import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'package:altaria/training/models.dart';
import 'package:altaria/training/ui/mode_switch.dart';
import 'package:altaria/theme.dart';
import 'package:altaria/ui/wordmark.dart';

void main() {
  test('parses a stored mode', () {
    expect(AppMode.parse('listen'), AppMode.listen);
    expect(AppMode.parse('train'), AppMode.train);
    expect(AppMode.parse('eat'), AppMode.eat);
    expect(AppMode.parse('something-else'), AppMode.listen);
    expect(AppMode.parse(null), AppMode.listen);
  });

  testWidgets('switches between Listen, Train and Eat', (tester) async {
    var mode = AppMode.listen;
    await tester.pumpWidget(
      MaterialApp(
        theme: buildAltariaTheme(),
        home: Scaffold(
          body: StatefulBuilder(
            builder: (context, setState) {
              return AltariaModeSwitch(
                mode: mode,
                onChanged: (next) => setState(() => mode = next),
              );
            },
          ),
        ),
      ),
    );

    expect(mode, AppMode.listen);
    expect(find.text('Listen'), findsOneWidget);
    expect(find.text('Train'), findsOneWidget);
    expect(find.text('Eat'), findsOneWidget);

    await tester.tap(find.text('Train'));
    await tester.pumpAndSettle();
    expect(mode, AppMode.train);

    await tester.tap(find.text('Eat'));
    await tester.pumpAndSettle();
    expect(mode, AppMode.eat);

    await tester.tap(find.text('Listen'));
    await tester.pumpAndSettle();
    expect(mode, AppMode.listen);
  });

  testWidgets('fits next to the wordmark on a narrow phone', (tester) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(
      MaterialApp(
        theme: buildAltariaTheme(),
        home: Scaffold(
          body: Padding(
            padding: const EdgeInsets.fromLTRB(20, 8, 16, 0),
            child: Row(
              children: [
                const Expanded(
                  child: FittedBox(
                    fit: BoxFit.scaleDown,
                    alignment: Alignment.centerLeft,
                    child: Wordmark(),
                  ),
                ),
                const SizedBox(width: 12),
                AltariaModeSwitch(mode: AppMode.eat, onChanged: (_) {}),
              ],
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(tester.takeException(), isNull);
  });
}
