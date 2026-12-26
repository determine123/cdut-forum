import 'dart:convert';

import 'package:cdut_forum/main.dart';
import 'package:cdut_forum/planner.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  test('旧版本方案保留在 A，B 与个人课表独立保存', () async {
    final old = ['地质', 'A', 1, 1, 2, 1, 16, 1];
    SharedPreferences.setMockInitialValues({
      'x': jsonEncode({
        'five': true,
        'start': '2026-09-07',
        'courses': [old],
        'simulation': [old],
        'grades': [],
      }),
    });
    final prefs = await SharedPreferences.getInstance();
    final p = Planner(prefs, 'x')..plan = 1;
    expect(p.simulation, isEmpty);
    p.simulation.add(Lesson.csv(['数学', '王老师', 'B', '1', '2', '3']));
    await p.save();
    final q = Planner(prefs, 'x');
    expect(q.plan, 1);
    expect(q.simulation.single.teacher, '王老师');
    expect(q.courses.single.name, '地质');
    expect(
      q.alternatives[0].single.collision(q.simulation.single),
      contains('1–15 周（隔周）'),
    );
    expect(q.alternatives[2], isEmpty);
  });
  test('按已修学分反推目标绩点', () {
    expect(targetPoints([const Grade('A', 3, 85)], true, 3, 4), 4.5);
    expect(() => targetPoints([], true, 0, 4), throwsFormatException);
  });
  test('收藏与不同楼层草稿恢复及清除', () async {
    SharedPreferences.setMockInitialValues({});
    final prefs = await SharedPreferences.getInstance();
    final a = AppState(prefs: prefs);
    a.toggleSaved(101, '测试');
    a.saveDraft('reply:101:1', ['待发']);
    final b = AppState(prefs: prefs);
    expect(b.bookmarks[101], '测试');
    expect(b.draft('reply:101:2'), isNull);
    expect(b.draft('reply:101:1'), ['待发']);
    b.toggleSaved(101, '测试');
    b.saveDraft('reply:101:1', null);
    final c = AppState(prefs: prefs);
    expect(c.bookmarks, isEmpty);
    expect(c.draft('reply:101:1'), isNull);
  });
}
