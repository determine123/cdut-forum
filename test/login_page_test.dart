import 'package:cdut_forum/backend.dart';
import 'package:cdut_forum/login_page.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets('登录页展示三种合规入口与不接触密码提示', (tester) async {
    await tester.pumpWidget(MaterialApp(home: LoginPage(backend: DemoBackend())));
    await tester.pumpAndSettle();
    expect(find.text('加入成理校内论坛'), findsOneWidget);
    expect(find.textContaining('方式一 · 校园邮箱验证'), findsOneWidget);
    expect(find.textContaining('学校统一身份认证'), findsWidgets);
    expect(find.textContaining('不会要求你输入砚湖易办'), findsOneWidget);
    expect(find.text('使用学校统一身份认证登录'), findsOneWidget);

    // 滚动到底部确认第三种方式可见
    await tester.dragUntilVisible(
      find.textContaining('方式三 · 校友邀请码'),
      find.byType(ListView),
      const Offset(0, -200),
    );
    expect(find.textContaining('方式三 · 校友邀请码'), findsOneWidget);
  });
}
