import 'dart:convert';
import 'dart:io';

import 'package:cdut_forum/access_client.dart';
import 'package:cdut_forum/backend.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  const fixture = String.fromEnvironment('CAMPUS_FIXTURE');
  if (fixture.isEmpty) return;
  test('新版服务端隔离实例：角色、发帖、回复、点赞、举报、评课与传承', () async {
    final entry = File(fixture).absolute.uri;
    final server = await Process.start('node', [
      '--input-type=module',
      '-e',
      """
   import http from 'node:http';
   import {createApp} from '$entry';
   const app=http.createServer(createApp({dataFile:'',smtp:null,adminToken:'',inviteCode:'fixture-only'}));
   app.listen(0,'127.0.0.1',()=>console.log(app.address().port));
   """,
      'fixture',
    ]);
    addTearDown(() async {
      server.kill();
      await server.exitCode;
    });
    final port = await server.stdout
        .transform(utf8.decoder)
        .transform(const LineSplitter())
        .first
        .timeout(const Duration(seconds: 10));
    final url = 'http://127.0.0.1:${int.parse(port)}';
    final access = AccessClient(baseUrl: url);
    addTearDown(access.close);
    final api = DiscourseBackend(baseUrl: url);
    addTearDown(api.close);
    api.sessionToken = (await access.verifyInvite(
      'fixture-only',
      role: 'undergrad',
    )).token;
    await api.submit('auth/role', {'role': 'grad'});
    final topic = (await api.submit('topics', {
      'title': '研究生测试话题',
      'raw': '测试正文',
      'category_id': 1,
      'audience': 'grad',
    }))['topic'];
    final id = topic['id'];
    expect((await api.thread(id)).topic.author.badge, '研究生');
    final post = (await api.submit('t/$id/posts', {'raw': '测试回复'}))['post'];
    expect((await api.submit('posts/${post["id"]}/like', {}))['liked'], true);
    await api.submit('reports', {
      'target_type': 'post',
      'target_id': post['id'],
      'reason': '测试原因',
    });
    await api.submit('api/v1/courses/1/reviews', {
      'overall': 4,
      'clarity': 4,
      'grading': 3,
      'workload': 2,
      'comment': '本地模拟评价内容',
    });
    expect((await api.campus('courses/1'))['reviews'], isNotEmpty);
    final item = (await api.campus('heritage'))['items'].first;
    expect(
      (await api.submit('api/v1/heritage/${item['id']}/star', {}))['starred'],
      true,
    );
  });
}
