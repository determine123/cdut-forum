import 'package:cdut_forum/backend.dart';
import 'package:cdut_forum/main.dart';
import 'package:cdut_forum/planner.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  const a = Lesson('地质学', 'A,1', 1, 1, 2, 1, 16, 1);
  test('单双周分开，交界节和周次重合才冲突', () {
    expect(a.clashes(const Lesson('B', '', 1, 2, 3, 1, 16, 2)), isFalse);
    expect(a.clashes(const Lesson('C', '', 1, 2, 3, 15, 20, 0)), isTrue);
    expect(a.clashes(const Lesson('D', '', 1, 1, 2, 16, 20, 0)), isFalse);
    expect(
      () => Lesson.parse(['A', '', 1, 2, 1, 1, 16, 0]),
      throwsFormatException,
    );
  });
  test('教学周跨年和日历导出按北京时间，单周八次', () {
    final p = Planner(null, 'x')..start = DateTime.utc(2026, 12, 28);
    expect(p.week(DateTime(2027, 1, 3)), 1);
    expect(p.week(DateTime(2027, 1, 4)), 2);
    final text = calendar([a], p.start);
    expect('BEGIN:VEVENT'.allMatches(text), hasLength(8));
    expect(text, contains('DTSTART:20261228T001000Z'));
    expect(text, contains(r'LOCATION:A\,1'));
  });
  test('绩点两种量表、加权、不及格和非法数据', () {
    const list = [Grade('A', 3, 85), Grade('B', 1, 59)];
    expect(totals(list, true).mean, 78.5);
    expect(totals(list, true).gpa, 2.625);
    expect(totals(list, false).gpa, closeTo(2.775, 1e-6));
    expect(() => Grade.parse(['x', 'NaN', '92']), throwsFormatException);
    expect(() => Grade.parse(['x', 1, 101]), throwsFormatException);
  });
  test('本机课表与模拟方案分离，按用户隔离', () async {
    SharedPreferences.setMockInitialValues({});
    final prefs = await SharedPreferences.getInstance();
    final p = Planner(prefs, 'a');
    p.simulation.add(a);
    p.grades.add(const Grade('A', 3, 90));
    await p.save();
    final restored = Planner(prefs, 'a');
    expect(restored.courses, isEmpty);
    expect(restored.simulation.single.cycle, 1);
    expect(restored.grades.single.score, 90);
    expect(Planner(prefs, 'b').grades, isEmpty);
  });
  test('角色过滤保留公共话题，隐藏不匹配的定向话题', () async {
    final topics = await DemoBackend().topics();
    expect(
      topics.where((t) => t.visibleFor('grad')).map((t) => t.id),
      containsAll([101, 105]),
    );
    expect(
      topics.where((t) => t.visibleFor('grad')).map((t) => t.id),
      isNot(contains(103)),
    );
  });
  testWidgets('小屏添加模拟课程，不改个人课表，批量录入及模拟成绩', (t) async {
    t.view.physicalSize = const Size(360, 800);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.resetPhysicalSize);
    addTearDown(t.view.resetDevicePixelRatio);
    final state = AppState();
    await t.pumpWidget(CdutForumApp(state: state));
    await t.pumpAndSettle();
    Future<void> tap(String s) async {
      final target = find.text(s).last;
      await t.ensureVisible(target);
      await t.tap(target);
      await t.pumpAndSettle();
    }

    await tap('工具');
    await tap('模拟排课');
    await tap('添加课程');
    await t.enterText(find.byType(TextFormField).first, '地质学');
    await tap('保存');
    expect(state.planner.simulation.single.name, '地质学');
    expect(state.planner.courses, isEmpty);
    await tap('绩点');
    await tap('批量导入');
    await t.enterText(find.byType(TextFormField), '数学,4,85\n英语,2,70');
    await tap('导入');
    expect(state.planner.grades.length, 2);
    await tap('模拟成绩');
    await t.enterText(find.byType(TextFormField).at(1), '2');
    await t.enterText(find.byType(TextFormField).at(2), '90');
    await tap('试算');
    expect(find.textContaining('模拟结果'), findsOneWidget);
    expect(state.planner.grades.length, 2);
  });
}
