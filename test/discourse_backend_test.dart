import 'dart:convert';

import 'package:cdut_forum/backend.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  test('DiscourseBackend 拉取版块并解析颜色与话题数', () async {
    final mock = MockClient((request) async {
      expect(request.url.path, '/categories.json');
      return http.Response.bytes(
        utf8.encode(jsonEncode({
          'category_list': {
            'categories': [
              {'id': 1, 'name': '校园生活', 'slug': 'campus-life', 'description': '日常', 'color': '#B42318', 'topic_count': 42},
            ],
          },
        })),
        200,
      );
    });
    final backend = DiscourseBackend(baseUrl: 'https://bbs.example.org', httpClient: mock);
    final categories = await backend.categories();
    expect(categories, hasLength(1));
    expect(categories.first.name, '校园生活');
    expect(categories.first.color, 0xFFB42318);
    expect(categories.first.topicCount, 42);
    backend.close();
  });

  test('DiscourseBackend 拉取话题列表并按分类切换路径', () async {
    final mock = MockClient((request) async {
      expect(request.url.path, '/c/2/l/latest.json');
      return http.Response.bytes(
        utf8.encode(jsonEncode({
          'topic_list': {
            'topics': [
              {'id': 9, 'title': '马门溪龙', 'slug': 'mms', 'category_id': 2, 'last_poster_username': '砚湖-4821', 'created_at': '2026-12-24T09:30:00Z', 'reply_count': 8, 'views': 300, 'like_count': 20, 'pinned': true, 'tags': ['恐龙']},
            ],
          },
        })),
        200,
      );
    });
    final backend = DiscourseBackend(baseUrl: 'https://bbs.example.org', httpClient: mock);
    final topics = await backend.topics(categoryId: 2);
    expect(topics, hasLength(1));
    expect(topics.first.title, '马门溪龙');
    expect(topics.first.isPinned, isTrue);
    expect(topics.first.tags, ['恐龙']);
    backend.close();
  });

  test('DiscourseBackend 解析话题详情楼层', () async {
    final mock = MockClient((request) async {
      expect(request.url.path, '/t/9.json');
      return http.Response.bytes(
        utf8.encode(jsonEncode({
          'id': 9,
          'title': '马门溪龙',
          'slug': 'mms',
          'category_id': 2,
          'post_stream': {
            'posts': [
              {'id': 1, 'post_number': 1, 'username': '砚湖-4821', 'created_at': '2026-12-24T09:30:00Z', 'cooked': '<p>首楼</p>', 'like_count': 3},
              {'id': 2, 'post_number': 2, 'username': '地质锤-1024', 'created_at': '2026-12-24T10:00:00Z', 'cooked': '<p>二楼</p>', 'like_count': 1},
            ],
          },
        })),
        200,
      );
    });
    final backend = DiscourseBackend(baseUrl: 'https://bbs.example.org', httpClient: mock);
    final thread = await backend.thread(9);
    expect(thread.posts, hasLength(2));
    expect(thread.posts.first.postNumber, 1);
    expect(thread.posts.first.body, '<p>首楼</p>');
    backend.close();
  });

  test('DiscourseBackend 401 场景返回明确异常', () async {
    final mock = MockClient((request) async => http.Response('forbidden', 403));
    final backend = DiscourseBackend(baseUrl: 'https://bbs.example.org', httpClient: mock);
    expect(() => backend.topics(), throwsA(isA<FormatException>()));
    backend.close();
  });

  test('DiscourseBackend 携带 API Key 时附加请求头', () async {
    late Map<String, String> headers;
    final mock = MockClient((request) async {
      headers = request.headers;
      return http.Response.bytes(utf8.encode(jsonEncode({'topic_list': {'topics': []}})), 200);
    });
    final backend = DiscourseBackend(baseUrl: 'https://bbs.example.org', httpClient: mock, apiKey: 'secret-key');
    await backend.topics();
    expect(headers['Api-Key'], 'secret-key');
    expect(headers['User-Agent'], contains('cdut-forum'));
    backend.close();
  });
}
