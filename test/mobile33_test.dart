import 'dart:convert';

import 'package:cdut_forum/markdown_editor.dart';
import 'package:cdut_forum/planner.dart';
import 'package:cdut_forum/week_grid.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';

void main() {
  const lesson = Lesson('数学', '101', 1, 1, 2, 1, 15, 1, '老师');
  test('拖动保留课程跨度、教师、单双周并拒绝越界', () {
    final next = lesson.moved(2, 4);
    expect(next.toJson(), ['数学', '101', 2, 4, 5, 1, 15, 1, '老师']);
    expect(() => lesson.moved(3, 11), throwsFormatException);
    expect(next.clashes(const Lesson('物理', '', 2, 5, 6, 13, 14, 0)), isTrue);
  });
  testWidgets('长按课程拖至周二第一节', (tester) async {
    int day = 0, slot = 0;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: SingleChildScrollView(
            child: WeekGrid(
              mondayDate: DateTime.utc(2026, 9, 7),
              lessons: const [lesson],
              add: (_, _) {},
              edit: (_) {},
              move: (l, d, s) {
                day = d;
                slot = s;
              },
            ),
          ),
        ),
      ),
    );
    final start = tester.getCenter(find.byType(LongPressDraggable<Lesson>));
    final g = await tester.startGesture(start);
    await tester.pump(const Duration(milliseconds: 650));
    await g.moveBy(const Offset(108, -30));
    await tester.pump();
    await g.up();
    await tester.pumpAndSettle();
    expect([day, slot], [2, 1]);
  });
  testWidgets('预览保留原文与格式，外部图片不加载', (tester) async {
    String draft = '';
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: MarkdownEditor(
            initial: '',
            busy: false,
            onChanged: (v) => draft = v,
          ),
        ),
      ),
    );
    await tester.tap(find.byTooltip('粗体'));
    await tester.pump();
    expect(draft, '**粗体**');
    await tester.enterText(
      find.byType(TextFormField),
      '## 示例\n![图](https://example.invalid/photo)',
    );
    await tester.tap(find.text('预览'));
    await tester.pumpAndSettle();
    expect(find.byType(MarkdownBody), findsOneWidget);
    expect(find.byType(Image), findsNothing);
    await tester.tap(find.text('编辑'));
    await tester.pumpAndSettle();
    expect(
      tester.widget<TextField>(find.byType(TextField)).controller!.text,
      draft,
    );
  });
  testWidgets('桌面只同步个人课表，清空后不残留', (tester) async {
    const channel = MethodChannel('cdut/schedule');
    final messenger =
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    final calls = <String>[];
    messenger.setMockMethodCallHandler(channel, (call) async {
      calls.add(call.arguments as String);
      return null;
    });
    addTearDown(() => messenger.setMockMethodCallHandler(channel, null));
    final p = Planner(null, 'x');
    p.courses.add(lesson);
    p.simulation.add(const Lesson('模拟', '', 1, 1, 1, 1, 16, 0));
    await p.syncWidget();
    expect(calls.single, contains('数学'));
    expect(calls.single, isNot(contains('模拟')));
    expect(calls.single, isNot(contains('老师')));
    p.courses.clear();
    await p.syncWidget();
    expect(jsonDecode(calls.last)['lessons'], isEmpty);
  });
}
