import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:neu_portal/core/app_state.dart';
import 'package:neu_portal/core/grade_report.dart';
import 'package:neu_portal/core/models.dart';
import 'package:neu_portal/core/portal_client.dart';
import 'package:neu_portal/pages/shell.dart';

void main() {
  for (final platform in [TargetPlatform.android, TargetPlatform.iOS]) {
    testWidgets('$platform: prepared hidden tabs defer their network reads', (
      tester,
    ) async {
      debugDefaultTargetPlatformOverride = platform;
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1;
      final client = _TabClient();
      final state = AppState.withClient(client)
        ..mode = SessionMode.live
        ..semesters = [];
      try {
        await tester.pumpWidget(
          AppScope(
            state: state,
            child: const MaterialApp(home: AdaptiveShell()),
          ),
        );
        await tester.pumpAndSettle();
        expect(client.gradeReads, 0);
        expect(client.weekReads, 0);
        await tester.tap(find.text('成绩').last);
        await tester.pump();
        await tester.pump();
        expect(client.gradeReads, 1);
        client.grades.complete(const GradeReport([]));
        await tester.pumpAndSettle();
        await tester.tap(find.text('课表').last);
        await tester.pumpAndSettle();
        expect(client.weekReads, 1);
        await tester.tap(find.text('首页').last);
        await tester.pumpAndSettle();
        await tester.tap(find.text('成绩').last);
        await tester.pumpAndSettle();
        expect(client.gradeReads, 1);
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox.shrink());
      } finally {
        state.dispose();
        debugDefaultTargetPlatformOverride = null;
        tester.view.resetPhysicalSize();
        tester.view.resetDevicePixelRatio();
      }
    });
  }
}

class _TabClient extends PortalClient {
  int gradeReads = 0;
  int weekReads = 0;
  final grades = Completer<GradeReport>();

  @override
  Future<GradeReport> fetchGradeReport() {
    gradeReads++;
    return grades.future;
  }

  @override
  Future<List<CourseOccurrence>> fetchWeek(DateTime day) async {
    weekReads++;
    return [];
  }
}
