import 'dart:async';

import 'package:cdut_forum/access_client.dart';
import 'package:cdut_forum/backend.dart';
import 'package:cdut_forum/main.dart';
import 'package:cdut_forum/models.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

class Feed extends DemoBackend {
  bool offline = true;
  final calls = <String>[];
  @override
  Future<List<ForumCategory>> categories() async {
    if (offline) throw const FormatException('无法连接服务');
    return super.categories();
  }

  @override
  Future<List<ForumTopic>> search(String query) {
    calls.add(query);
    return super.search(query);
  }
}

void main() {
  test('未配置 SMTP 不提交邮箱，只有明确 SMTP 投递才提示已发信', () async {
    var enabled = false;
    var delivery = 'log';
    var posts = 0;
    final client = AccessClient(
      baseUrl: 'https://example.org',
      httpClient: MockClient((r) async {
        if (r.url.path == '/api/v1/health') {
          return http.Response('{"ok":true,"auth":{"smtp":$enabled}}', 200);
        }
        posts++;
        return http.Response(
          '{"ok":true,"sent":true,"delivery":"$delivery"}',
          200,
        );
      }),
    );
    const email = 'demo@stu.cdut.edu.cn';
    expect(await client.requestEmailCode(email), isFalse);
    expect(posts, 0);
    enabled = true;
    expect(await client.requestEmailCode(email), isFalse);
    delivery = 'smtp';
    expect(await client.requestEmailCode(email), isTrue);
    expect(posts, 2);
  });

  test('恢复会话及主题，切换服务隔离，退出清除凭据', () async {
    SharedPreferences.setMockInitialValues({});
    final prefs = await SharedPreferences.getInstance();
    AppState open([String url = 'https://example.org']) => AppState(
      prefs: prefs,
      backend: DiscourseBackend(baseUrl: url),
      accessClient: AccessClient(baseUrl: url),
    );
    open()
      ..setThemeMode(ThemeMode.dark)
      ..setSession(
        const AccessSession(token: 'fake', anonymousName: '匿名-1234'),
      );
    final restored = open();
    expect(restored.themeMode, ThemeMode.dark);
    expect(restored.session?.anonymousName, '匿名-1234');
    expect((restored.backend as DiscourseBackend).sessionToken, 'fake');
    expect(open('https://other.example.org').session, isNull);
    restored.setSession(null);
    expect(open().session, isNull);
    expect(prefs.getKeys(), {'theme'});
  });
  test('超时与校园邮箱校验', () async {
    const url = 'https://example.org';
    final mock = MockClient((_) => Completer<http.Response>().future);
    const timeout = Duration(milliseconds: 5);
    final access = AccessClient(
      baseUrl: url,
      httpClient: mock,
      timeout: timeout,
    );
    for (final email in [
      'a@b@cdut.edu.cn',
      '@cdut.edu.cn',
      'a@cdut.edu.cn.example',
      'cdut.edu.cn',
    ]) {
      expect(isCampusEmail(email), isFalse);
    }
    expect(isCampusEmail('a@stu.cdut.edu.cn'), isTrue);
    await expectLater(
      access.verifyInvite('fake'),
      throwsA(
        isA<AccessException>().having((e) => e.message, '错误', contains('超时')),
      ),
    );
    await expectLater(
      DiscourseBackend(
        baseUrl: url,
        httpClient: mock,
        timeout: timeout,
      ).topics(),
      throwsA(
        isA<FormatException>().having((e) => e.message, '错误', contains('超时')),
      ),
    );
  });
  testWidgets('发现页断网重试、防抖搜索、清空', (tester) async {
    final feed = Feed();
    await tester.pumpWidget(CdutForumApp(state: AppState(backend: feed)));
    await tester.pumpAndSettle();
    feed.offline = false;
    await tester.tap(find.text('重试'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), '恐');
    await tester.pump(const Duration(milliseconds: 100));
    await tester.enterText(find.byType(TextField), '恐龙');
    await tester.pump(const Duration(milliseconds: 400));
    await tester.pumpAndSettle();
    expect(feed.calls, ['恐龙']);
    expect(find.textContaining('马门溪龙'), findsWidgets);
    await tester.tap(find.byTooltip('清空搜索'));
    await tester.pumpAndSettle();
    expect(find.textContaining('70 周年校庆'), findsWidgets);
  });
  testWidgets('窄屏消息跳转到可复制楼层，返回先回消息再回发现', (tester) async {
    tester.view.physicalSize = const Size(320, 720);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(const CdutForumApp());
    await tester.pumpAndSettle();
    await tester.tap(find.text('消息').last);
    await tester.pumpAndSettle();
    await tester.tap(find.textContaining('回复了你的话题'));
    await tester.pumpAndSettle();
    expect(find.text('#1'), findsOneWidget);
    expect(find.byType(SelectionArea), findsWidgets);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.byType(NotificationsPage), findsOneWidget);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.byType(FeedPage), findsOneWidget);
    await tester.tap(find.text('我的').last);
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
  });

  test('砚湖易办 CAS 状态探测、Android 深链解析与一次性换票登录', () async {
    final parsedOk = CasCallbackResult.parseUri(
      'cdutforum://auth/cas?code=abc-123',
    );
    expect(parsedOk?.code, 'abc-123');
    expect(parsedOk?.error, isNull);

    final parsedErr = CasCallbackResult.parseUri(
      'cdutforum://auth/cas?error=%E6%A0%A1%E9%AA%8C%E5%A4%B1%E8%B4%A5',
    );
    expect(parsedErr?.error, '校验失败');
    expect(CasCallbackResult.parseUri('https://evil.example/cas?code=x'), isNull);

    final client = AccessClient(
      baseUrl: 'https://forum.example.edu.cn',
      httpClient: MockClient((r) async {
        const jsonHeaders = {'content-type': 'application/json; charset=utf-8'};
        if (r.url.path == '/auth/cas/status') {
          return http.Response(
            '{"ok":true,"enabled":true,"provider":"砚湖易办 CAS","casBase":"https://cas.paas.cdut.edu.cn/cas","loginPath":"/auth/cas/login","androidLoginPath":"/auth/cas/login?client=android","androidCallbackScheme":"cdutforum://auth/cas"}',
            200,
            headers: jsonHeaders,
          );
        }
        if (r.url.path == '/auth/cas/exchange') {
          return http.Response(
            '{"ok":true,"token":"tok-cas-1","anonymousName":"砚湖-8888","role":"grad"}',
            200,
            headers: jsonHeaders,
          );
        }
        return http.Response('{"error":"not found"}', 404, headers: jsonHeaders);
      }),
    );
    final status = await client.getCasStatus();
    expect(status.enabled, isTrue);
    expect(status.androidCallbackScheme, 'cdutforum://auth/cas');
    expect(
      client.casLoginUri(android: true).toString(),
      'https://forum.example.edu.cn/auth/cas/login?client=android',
    );
    final session = await client.exchangeCasCode('abc-123');
    expect(session.token, 'tok-cas-1');
    expect(session.anonymousName, '砚湖-8888');
    expect(session.role, 'grad');
  });
}
