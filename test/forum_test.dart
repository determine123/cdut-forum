import 'package:cdut_forum/backend.dart';
import 'package:cdut_forum/main.dart';
import 'package:cdut_forum/models.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('演示数据：默认版块与话题可加载，置顶话题排在最前', () async {
    final backend = DemoBackend();
    final categories = await backend.categories();
    expect(categories, isNotEmpty);

    final topics = await backend.topics();
    expect(topics, isNotEmpty);
    expect(topics.first.isPinned, isTrue);
  });

  test('演示数据：按版块筛选只返回该版块话题', () async {
    final backend = DemoBackend();
    final topics = await backend.topics(categoryId: 2);
    expect(topics, isNotEmpty);
    expect(topics.every((t) => t.categoryId == 2), isTrue);
  });

  test('演示数据：话题详情含首楼', () async {
    final backend = DemoBackend();
    final thread = await backend.thread(101);
    expect(thread.posts, isNotEmpty);
    expect(thread.posts.first.postNumber, 1);
  });

  test('演示数据：搜索命中标题与标签', () async {
    final backend = DemoBackend();
    final result = await backend.search('恐龙');
    expect(result, isNotEmpty);
    expect(result.first.title, contains('马门溪龙'));

    expect(await backend.search(''), isEmpty);
  });

  test('准入校验：仅接受成理校园邮箱', () async {
    final backend = DemoBackend();
    await backend.requestAccess(email: 'student@stu.cdut.edu.cn');
    await backend.requestAccess(email: 'teacher@cdut.edu.cn');
    expect(
      () => backend.requestAccess(email: 'someone@gmail.com'),
      throwsA(isA<FormatException>()),
    );
  });

  test('相对时间格式化', () {
    final now = DateTime(2026, 12, 25, 12, 0);
    expect(formatRelative(now.subtract(const Duration(seconds: 30)), now: now), '刚刚');
    expect(formatRelative(now.subtract(const Duration(minutes: 5)), now: now), '5 分钟前');
    expect(formatRelative(now.subtract(const Duration(hours: 3)), now: now), '3 小时前');
    expect(formatRelative(now.subtract(const Duration(days: 2)), now: now), '2 天前');
  });

  testWidgets('客户端：发现页展示离线演示话题并可进入详情', (tester) async {
    await tester.pumpWidget(const CdutForumApp());
    await tester.pumpAndSettle();

    expect(find.text('发现'), findsWidgets);
    expect(find.textContaining('成理 70 周年校庆'), findsOneWidget);
    expect(find.text('离线演示'), findsOneWidget);

    await tester.tap(find.textContaining('成理 70 周年校庆'));
    await tester.pumpAndSettle();

    expect(find.text('话题详情'), findsOneWidget);
    expect(find.textContaining('校庆周活动安排出来了'), findsOneWidget);
  });

  testWidgets('客户端：可切换到版块与我的页', (tester) async {
    await tester.pumpWidget(const CdutForumApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('版块').last);
    await tester.pumpAndSettle();
    expect(find.text('地学与自然'), findsOneWidget);

    await tester.tap(find.text('我的').last);
    await tester.pumpAndSettle();
    expect(find.text('谁能使用'), findsOneWidget);
  });
}
