import 'package:cdut_forum/backend.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;

void main() {
  const url = String.fromEnvironment('BACKEND_URL');
  if (url.isEmpty) return;
  test('公网联调：健康、版块、最新、版块流、101 楼层、恐龙、通知和非校园邮箱', () async {
    final client = DiscourseBackend(baseUrl: url);
    addTearDown(client.close);
    expect(await client.health(), isNotEmpty);
    final categories = await client.categories();
    expect(categories, isNotEmpty);
    final latest = await client.topics();
    expect(latest, isNotEmpty);
    final id = latest.first.categoryId;
    final board = await client.topics(categoryId: id);
    expect(board, isNotEmpty);
    expect(board.every((t) => t.categoryId == id), isTrue);
    final thread = await client.thread(101);
    expect(thread.posts.first.postNumber, 1);
    expect(thread.posts.first.body, isNotEmpty);
    expect(await client.search('恐龙'), isNotEmpty);
    expect(await client.notifications(), isNotEmpty);
    final courses = await client.campus('courses');
    expect(courses['courses'], isNotEmpty);
    final detail = await client.campus(
      'courses/${courses['courses'].first['id']}',
    );
    expect(detail['reviews'], isList);
    expect((await client.campus('heritage'))['items'], isList);
    final rejected = await http
        .post(
          Uri.parse('$url/auth/email/request'),
          headers: {'Content-Type': 'application/json'},
          body: '{"email":"test@example.invalid"}',
        )
        .timeout(const Duration(seconds: 12));
    expect(rejected.statusCode, 400);
  }, timeout: const Timeout(Duration(minutes: 2)));
}
