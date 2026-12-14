import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:neu_portal/core/app_state.dart';
import 'package:neu_portal/core/models.dart';
import 'package:neu_portal/core/platform_style.dart';
import 'package:neu_portal/pages/services_page.dart';

class _RefreshableState extends AppState {
  void emitRefresh() => notifyListeners();
}

void main() {
  testWidgets('diagnostic service search benchmark (10k apps, 2k services)', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    final state = AppState()
      ..apps = List.generate(
        10000,
        (i) => PortalApp(
          name: 'Synthetic app $i',
          url: '',
          category: 'Category ${i % 12}',
          desc: 'Synthetic description with item number $i',
        ),
      )
      ..services = [
        for (var section = 0; section < 20; section++)
          ServiceSection('Synthetic topic $section', [
            for (var entry = 0; entry < 100; entry++)
              ServiceEntry('Synthetic service ${section * 100 + entry}'),
          ]),
      ];
    addTearDown(state.dispose);

    await tester.pumpWidget(
      AppScope(
        state: state,
        child: const MaterialApp(home: ServicesPage()),
      ),
    );
    await tester.pumpAndSettle();
    final onChanged = tester
        .widget<AdaptiveSearchField>(find.byType(AdaptiveSearchField))
        .onChanged;

    Future<int> sample(String query) async {
      final stopwatch = Stopwatch()..start();
      onChanged(query);
      await tester.pump(const Duration(milliseconds: 100));
      stopwatch.stop();
      return stopwatch.elapsedMicroseconds;
    }

    final cold = await sample('synthetic-no-match-cold');
    final warm = <int>[];
    for (var i = 0; i < 25; i++) {
      warm.add(await sample('synthetic-no-match-warm-$i'));
    }
    warm.sort();
    final median = warm[warm.length ~/ 2];
    final p95 = warm[(warm.length * 0.95).ceil() - 1];
    expect(cold, greaterThan(0));
    expect(p95, greaterThan(0));
    expect(tester.takeException(), isNull);
    // ignore: avoid_print
    print(
      'SERVICE_SEARCH_BENCHMARK cold_us=$cold warm_median_us=$median '
      'warm_p95_us=$p95 samples=${warm.length} apps=10000 services=2000',
    );

    state.scheduleTemplate = [
      for (var weekday = 1; weekday <= 7; weekday++)
        for (var lesson = 0; lesson < 70; lesson++)
          CourseSlot(
            weekday: weekday,
            startMinutes: 510 + lesson * 50,
            endMinutes: 555 + lesson * 50,
            name: 'Synthetic course $weekday-$lesson',
            room: '',
          ),
    ];
    final agendaSamples = <int>[];
    final weekStart = DateTime(2026, 10, 25);
    for (var sample = 0; sample < 21; sample++) {
      final stopwatch = Stopwatch()..start();
      for (var offset = 1; offset <= 6; offset++) {
        state.agendaForDate(weekStart.add(Duration(days: offset)));
      }
      state.agendaForDate(weekStart);
      stopwatch.stop();
      agendaSamples.add(stopwatch.elapsedMicroseconds);
    }
    agendaSamples.sort();
    // ignore: avoid_print
    print(
      'AGENDA_WEEK_BENCHMARK median_us=${agendaSamples[agendaSamples.length ~/ 2]} '
      'p95_us=${agendaSamples[(agendaSamples.length * 0.95).ceil() - 1]} '
      'samples=${agendaSamples.length} slots=${state.scheduleTemplate.length}',
    );
  });

  testWidgets('diagnostic category rebuild benchmark (10k apps)', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    final state = _RefreshableState()
      ..apps = List.generate(
        10000,
        (i) => PortalApp(
          name: 'Synthetic app $i',
          url: '',
          category: 'Category ${i % 12}',
        ),
      )
      ..services = [];
    addTearDown(state.dispose);

    final mount = Stopwatch()..start();
    await tester.pumpWidget(
      AppScope(
        state: state,
        child: const MaterialApp(home: ServicesPage()),
      ),
    );
    mount.stop();
    final onChanged = tester
        .widget<AdaptiveSearchField>(find.byType(AdaptiveSearchField))
        .onChanged;
    final category = find.text('Category 0');
    await Scrollable.ensureVisible(tester.element(category));
    await tester.tap(category);
    await tester.pumpAndSettle();

    final samples = <int>[];
    for (var i = 0; i < 25; i++) {
      final stopwatch = Stopwatch()..start();
      state.emitRefresh();
      await tester.pump();
      stopwatch.stop();
      samples.add(stopwatch.elapsedMicroseconds);
    }
    samples.sort();
    // ignore: avoid_print
    print(
      'CATEGORY_REBUILD_BENCHMARK mount_us=${mount.elapsedMicroseconds} '
      'median_us=${samples[samples.length ~/ 2]} '
      'p95_us=${samples[(samples.length * 0.95).ceil() - 1]} '
      'samples=${samples.length} apps=${state.apps.length}',
    );

    final searchStopwatch = Stopwatch()..start();
    onChanged('synthetic-category-no-match');
    await tester.pump(const Duration(milliseconds: 100));
    searchStopwatch.stop();
    // ignore: avoid_print
    print(
      'CATEGORY_COLD_SEARCH_BENCHMARK elapsed_us=${searchStopwatch.elapsedMicroseconds} '
      'apps=${state.apps.length}',
    );
    onChanged('');
    await tester.pump();
    expect(tester.takeException(), isNull);
  });
}
