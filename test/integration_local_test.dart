// 每次启动独立的临时服务，不访问开发者已有的实例。
import 'dart:convert';
import 'dart:io';

import 'package:cdut_forum/access_client.dart';
import 'package:cdut_forum/backend.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  late String base;
  late Process server;
  setUpAll(() async {
    server = await Process.start(
      'node',
      [
        '--input-type=module',
        '-e',
        '''
      import http from 'node:http';
      import {createApp} from './server/server.mjs';
      const app = http.createServer(createApp());
      app.listen(0, '127.0.0.1', () => console.log(app.address().port));
    ''',
        'fixture',
      ],
      environment: {'CDUT_INVITE_CODE': 'local-test-only'},
    );
    addTearDown(() async {
      server.kill();
      await server.exitCode;
    });
    final port = await server.stdout
        .transform(utf8.decoder)
        .transform(const LineSplitter())
        .first
        .timeout(const Duration(seconds: 10));
    base = 'http://127.0.0.1:${int.parse(port)}';
  });

  DiscourseBackend client() => DiscourseBackend(baseUrl: base);

  test('真实联调：拉取版块', () async {
    final backend = client();
    final categories = await backend.categories();
    expect(categories, hasLength(6));
    expect(categories.first.name, '校园生活');
    expect(categories.first.color, 0xFFB42318);
    backend.close();
  });

  test('真实联调：拉取最新话题，置顶在最前', () async {
    final backend = client();
    final topics = await backend.topics();
    expect(topics, isNotEmpty);
    expect(topics.first.isPinned, isTrue);
    expect(topics.first.title, contains('70 周年校庆'));
    backend.close();
  });

  test('真实联调：按版块筛选', () async {
    final backend = client();
    final topics = await backend.topics(categoryId: 2);
    expect(topics, isNotEmpty);
    expect(topics.every((t) => t.categoryId == 2), isTrue);
    expect(topics.first.title, contains('马门溪龙'));
    backend.close();
  });

  test('真实联调：话题详情含楼层', () async {
    final backend = client();
    final thread = await backend.thread(101);
    expect(thread.topic.title, contains('校庆'));
    expect(thread.posts, hasLength(3));
    expect(thread.posts.first.postNumber, 1);
    expect(thread.posts.first.body, contains('校庆周'));
    backend.close();
  });

  test('真实联调：搜索命中', () async {
    final backend = client();
    final result = await backend.search('恐龙');
    expect(result, hasLength(1));
    expect(result.first.id, 102);
    expect(await backend.search(''), isEmpty);
    backend.close();
  });

  test('真实联调：通知列表', () async {
    final backend = client();
    final items = await backend.notifications();
    expect(items, isNotEmpty);
    expect(items.first.type, 'reply');
    backend.close();
  });

  test('真实联调：校园邮箱验证码准入全流程', () async {
    final access = AccessClient(baseUrl: base);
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
    final access = AccessClient(baseUrl: base);
    final session = await access.verifyInvite('local-test-only');
    expect(session.token, isNotEmpty);
    expect(session.anonymousName, isNotEmpty);
    access.close();
  });
}
