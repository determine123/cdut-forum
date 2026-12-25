// 真实 HTTP 联调测试：需要本地服务端在 127.0.0.1:4190 运行
//   node server/server.mjs
// 运行：flutter test test/integration_local_test.dart
//
// 直接使用 DiscourseBackend / AccessClient（无 mock），验证客户端与后端的数据流。
import 'dart:io';

import 'package:cdut_forum/access_client.dart';
import 'package:cdut_forum/backend.dart';
import 'package:flutter_test/flutter_test.dart';

const _base = 'http://127.0.0.1:4190';

Future<bool> _serverUp() async {
  try {
    final client = HttpClient()..connectionTimeout = const Duration(seconds: 2);
    final req = await client.getUrl(Uri.parse('$_base/api/v1/health'));
    final res = await req.close();
    await res.drain<void>();
    client.close();
    return res.statusCode == 200;
  } catch (_) {
    return false;
  }
}

void main() {
  late bool up;

  setUpAll(() async {
    up = await _serverUp();
  });

  DiscourseBackend client() => DiscourseBackend(baseUrl: _base);

  test('真实联调：拉取版块', () async {
    if (!up) return;
    final backend = client();
    final categories = await backend.categories();
    expect(categories, hasLength(6));
    expect(categories.first.name, '校园生活');
    expect(categories.first.color, 0xFFB42318);
    backend.close();
  });

  test('真实联调：拉取最新话题，置顶在最前', () async {
    if (!up) return;
    final backend = client();
    final topics = await backend.topics();
    expect(topics, isNotEmpty);
    expect(topics.first.isPinned, isTrue);
    expect(topics.first.title, contains('70 周年校庆'));
    backend.close();
  });

  test('真实联调：按版块筛选', () async {
    if (!up) return;
    final backend = client();
    final topics = await backend.topics(categoryId: 2);
    expect(topics, isNotEmpty);
    expect(topics.every((t) => t.categoryId == 2), isTrue);
    expect(topics.first.title, contains('马门溪龙'));
    backend.close();
  });

  test('真实联调：话题详情含楼层', () async {
    if (!up) return;
    final backend = client();
    final thread = await backend.thread(101);
    expect(thread.topic.title, contains('校庆'));
    expect(thread.posts, hasLength(3));
    expect(thread.posts.first.postNumber, 1);
    expect(thread.posts.first.body, contains('校庆周'));
    backend.close();
  });

  test('真实联调：搜索命中', () async {
    if (!up) return;
    final backend = client();
    final result = await backend.search('恐龙');
    expect(result, hasLength(1));
    expect(result.first.id, 102);
    expect(await backend.search(''), isEmpty);
    backend.close();
  });

  test('真实联调：通知列表', () async {
    if (!up) return;
    final backend = client();
    final items = await backend.notifications();
    expect(items, isNotEmpty);
    expect(items.first.type, 'reply');
    backend.close();
  });

  test('真实联调：校园邮箱验证码准入全流程', () async {
    if (!up) return;
    final access = AccessClient(baseUrl: _base);
    // 非校园邮箱应被拒绝
    await expectLater(
      access.requestEmailCode('someone@gmail.com'),
      throwsA(isA<AccessException>()),
    );
    // 校园邮箱：发送验证码（服务端日志会打印验证码）
    await access.requestEmailCode('student@cdut.edu.cn');
    expect(true, isTrue); // 请求成功即未抛异常
    access.close();
  });

  test('真实联调：邀请码准入', () async {
    if (!up) return;
    // 联调前重置邀请码使用状态（重新启动服务端同样会重置）
    final http = HttpClient();
    final req = await http.postUrl(Uri.parse('$_base/auth/invite/reset'));
    final res = await req.close();
    await res.drain<void>();
    http.close();
    final access = AccessClient(baseUrl: _base);
    final session = await access.verifyInvite('CDUT-2026-DEMO');
    expect(session.token, isNotEmpty);
    expect(session.anonymousName, isNotEmpty);
    access.close();
  });
}
