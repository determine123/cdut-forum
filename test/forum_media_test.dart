import 'package:cdut_forum/forum_media.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  const base = 'http://43.167.191.196:8190';
  test('Markdown 和 HTML 按原顺序提取图像，去重并保留内联代码', () {
    const body = '''砚湖 ![湖](/uploads/lake(2).jpg "冬日") <IMG alt='龙' src="https://cdn.example/p.png?k=1&amp;j=2"> ![重复](/uploads/lake(2).jpg#large)
`![代码](https://cdn.example/code.png)`
```md
![示范](https://cdn.example/example.png)
```''';
    expect(forumImages(body, baseUrl: base).map((u) => u.toString()), [
      '$base/uploads/lake(2).jpg',
      'https://cdn.example/p.png?k=1&j=2',
    ]);
    expect(withoutForumImages(body), contains('![示范]'));
    expect(withoutForumImages('正文 ![右图](/a.png)'), '正文');
  });
  test('拒绝携带凭证、跨源明文或危险协议地址', () {
    const body = '''![a](http://43.167.191.196:4190/1)
![b](http://other.example/1)
![b](/api/health)
![b](/uploads/../private)
![c](javascript:alert(1))
![d](https://name:password@example.org/p.png)
<img src="//cdn.example/1">
<img src="data:image/png;base64,YQ==">
<img src="file:///not-public.png">''';
    expect(forumImages(body, baseUrl: base), isEmpty);
    expect(forumImages('![a](/1)'), isEmpty);
  });
  testWidgets('缩略图折叠多图，默认不加载站外图', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ForumMedia(
            baseUrl: base,
            compact: true,
            images: List.generate(
              6,
              (i) => Uri.parse('https://example.org/$i'),
            ),
          ),
        ),
      ),
    );
    expect(find.text('点开外图'), findsNWidgets(2));
    expect(find.text('+4'), findsOneWidget);
    expect(find.byType(Image), findsNothing);
    await tester.tap(find.text('+4'));
    await tester.pumpAndSettle();
    expect(find.text('3 / 6'), findsOneWidget);
    expect(find.byType(Image), findsNothing);
  });
  testWidgets('外链点击后才发起匿名请求，弱网失败允许重试', (tester) async {
    final requests = <http.Request>[];
    await http.runWithClient(
      () async {
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: ForumMedia(
                baseUrl: base,
                images: [Uri.parse('https://cdn.example/not-found')],
              ),
            ),
          ),
        );
        expect(requests, isEmpty);
        await tester.tap(find.text('点开外图'));
        await tester.pumpAndSettle();
        expect(find.text('加载失败，重试'), findsOneWidget);
        await tester.tap(find.text('加载失败，重试'));
        await tester.pumpAndSettle();
        expect(find.text('加载失败，重试'), findsOneWidget);
        expect(requests, hasLength(2));
        for (final request in requests) {
          expect(request.headers.containsKey('authorization'), isFalse);
          expect(request.headers.containsKey('cookie'), isFalse);
          expect(request.headers.containsKey('referer'), isFalse);
        }
      },
      () => MockClient((request) async {
        requests.add(request);
        return http.Response('', 503);
      }),
    );
  });
  testWidgets('灯箱左右翻图、双击放大还原与返回', (tester) async {
    final images = [
      Uri.parse('https://a.example/1'),
      Uri.parse('https://b.example/2'),
    ];
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Builder(
            builder: (ctx) => TextButton(
              onPressed: () => showForumGallery(ctx, images),
              child: const Text('看图'),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('看图'));
    await tester.pumpAndSettle();
    expect(find.text('1 / 2'), findsOneWidget);
    await tester.drag(find.byType(PageView), const Offset(-550, 0));
    await tester.pumpAndSettle();
    expect(find.text('2 / 2'), findsOneWidget);
    for (final zoomed in [true, false]) {
      await tester.tap(find.byType(PageView));
      await tester.pump(const Duration(milliseconds: 80));
      await tester.tap(find.byType(PageView));
      await tester.pumpAndSettle();
      expect(find.text('双击还原'), zoomed ? findsOneWidget : findsNothing);
    }
    await tester.tap(find.byType(CloseButton));
    await tester.pumpAndSettle();
    expect(find.text('看图'), findsOneWidget);
  });
}
