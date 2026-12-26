import 'package:cdut_forum/main.dart';
import 'package:cdut_forum/reading_view.dart';
import 'package:cdut_forum/topic_card.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  testWidgets('发现页标签、收藏筛选与精简偏好协同', (t) async {
    SharedPreferences.setMockInitialValues({});
    final prefs = await SharedPreferences.getInstance();
    final state = AppState(prefs: prefs);
    await t.pumpWidget(CdutForumApp(state: state));
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('收藏话题').first);
    await t.pumpAndSettle();
    expect(state.bookmarks.containsKey(101), isTrue);
    await t.tap(find.byTooltip('只看收藏'));
    await t.pumpAndSettle();
    expect(find.byType(TopicCard), findsOneWidget);
    await t.tap(find.text('#校庆'));
    await t.pumpAndSettle();
    expect(find.byType(InputChip), findsOneWidget);
    await t.tap(find.byTooltip('精简列表'));
    await t.pumpAndSettle();
    expect(prefs.getBool('compactFeed'), isTrue);
    expect(t.widget<TopicCard>(find.byType(TopicCard)).compact, isTrue);
    await t.tap(find.byTooltip('取消收藏'));
    await t.pumpAndSettle();
    expect(find.text('清除所有筛选'), findsOneWidget);
    await t.tap(find.text('清除所有筛选'));
    await t.pumpAndSettle();
    expect(find.byType(InputChip), findsNothing);
    expect(find.byType(TopicCard), findsWidgets);
  });
  testWidgets('点击楼层后回到首楼，保留全文和搜索能力', (t) async {
    await t.pumpWidget(
      MaterialApp(home: ThreadPage(state: AppState(), topicId: 101)),
    );
    await t.pumpAndSettle();
    await t.tap(find.text('楼层 · 3'));
    await t.pumpAndSettle();
    await t.tap(find.text('#3').last);
    await t.pumpAndSettle();
    expect(t.widget<ReadingView>(find.byType(ReadingView)).anchor, 3);
    expect(find.text('#3').hitTestable(), findsWidgets);
    await t.tap(find.byTooltip('回到顶部'));
    await t.pumpAndSettle();
    expect(find.text('#1').hitTestable(), findsOneWidget);
    expect(t.widget<ReadingView>(find.byType(ReadingView)).anchor, isNull);
  });
  testWidgets('小屏长楼层跨越屏幕时显示进度和返回按钮', (t) async {
    await t.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ReadingView(
            header: const Text('帖子'),
            floors: List.generate(50, (i) => i + 1),
            buildFloor: (i) => SizedBox(height: 200, child: Text('楼层$i')),
            anchor: null,
            onTop: () {},
            onRefresh: () async {},
          ),
        ),
      ),
    );
    await t.pumpAndSettle();
    await t.drag(find.byType(CustomScrollView), const Offset(0, -530));
    await t.pumpAndSettle();
    expect(find.byType(LinearProgressIndicator), findsOneWidget);
    await t.tap(find.byTooltip('回到顶部'));
    await t.pumpAndSettle();
    expect(find.text('帖子').hitTestable(), findsOneWidget);
  });
}
