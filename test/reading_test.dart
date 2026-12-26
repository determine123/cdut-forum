import 'package:cdut_forum/main.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  test('最近浏览按时间去重、限制 40 篇且可清空', () async {
    SharedPreferences.setMockInitialValues({});
    final prefs = await SharedPreferences.getInstance();
    final state = AppState(prefs: prefs);
    for (int i = 0; i < 41; i++) {
      state.visit(i, '标题$i');
    }
    state.visit(1, '更新');
    final restored = AppState(prefs: prefs);
    expect(restored.recent.length, 40);
    expect(restored.recent.keys.last, 1);
    expect(restored.recent.containsKey(0), isFalse);
    restored.clearRecent();
    expect(AppState(prefs: prefs).recent, isEmpty);
  });
  testWidgets('楼层精确搜索、关闭恢复与字号保存', (t) async {
    SharedPreferences.setMockInitialValues({});
    final prefs = await SharedPreferences.getInstance();
    final state = AppState(prefs: prefs);
    await t.pumpWidget(
      MaterialApp(home: ThreadPage(state: state, topicId: 101)),
    );
    await t.pumpAndSettle();
    expect(state.recent.containsKey(101), isTrue);
    await t.tap(find.byTooltip('楼内搜索'));
    await t.pumpAndSettle();
    await t.enterText(find.byType(TextField), '#1');
    await t.pumpAndSettle();
    expect(find.text('匹配 1 层'), findsOneWidget);
    await t.enterText(find.byType(TextField), '#99999');
    await t.pumpAndSettle();
    expect(find.text('未找到匹配楼层'), findsOneWidget);
    await t.tap(find.byTooltip('关闭楼内搜索'));
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('阅读字号'));
    await t.pumpAndSettle();
    await t.tap(find.text('正文 20'));
    await t.pumpAndSettle();
    expect(prefs.getDouble('readingSize'), 20);
  });
}
