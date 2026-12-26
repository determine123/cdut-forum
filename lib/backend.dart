/// 成理校内论坛 · 数据后端抽象
///
/// 当前实现：
/// - [DemoBackend]：离线演示，内容全部虚构，不访问网络；
/// - [DiscourseBackend]：对接自建 Discourse（REST API），可配置 baseUrl 与可选 API Key。
///
/// 上层界面只依赖 [ForumBackend]，切换后端不影响 UI。
library;

import 'dart:convert';
import 'dart:async';

import 'access_client.dart';

import 'package:http/http.dart' as http;

import 'models.dart';

enum BackendReachability { offlineDemo, online }

abstract class ForumBackend {
  BackendReachability get reachability;

  Future<List<ForumCategory>> categories();

  /// [categoryId] 为 null 时返回不限版块的最新话题。
  Future<List<ForumTopic>> topics({int? categoryId});

  Future<ForumThread> thread(int topicId);

  Future<List<ForumTopic>> search(String query);

  Future<List<ForumNotification>> notifications();

  /// 申请加入（邮箱验证 + 邀请码在真实后端校验；演示模式直接返回成功）。
  Future<void> requestAccess({required String email});
}

/// 仅在真实后端提供写操作，离线演示不发送请求。
abstract interface class WritableForumBackend implements ForumBackend {
  Future<Map<String, dynamic>> submit(String path, Map<String, dynamic> body);
}

class DemoBackend implements ForumBackend {
  DemoBackend();

  @override
  BackendReachability get reachability => BackendReachability.offlineDemo;

  static final List<ForumCategory> _categories = [
    const ForumCategory(
      id: 1,
      name: '校园生活',
      slug: 'campus-life',
      description: '食堂、宿舍、图书馆与那些说不完的成理日常',
      color: 0xFFB42318,
      topicCount: 42,
    ),
    const ForumCategory(
      id: 2,
      name: '地学与自然',
      slug: 'geo-nature',
      description: '马门溪龙、地质锤、成都自然博物馆',
      color: 0xFF1F6B4A,
      topicCount: 28,
    ),
    const ForumCategory(
      id: 3,
      name: '科研与竞赛',
      slug: 'research',
      description: '大创、ACM、数学建模与实验室日常',
      color: 0xFF2563EB,
      topicCount: 35,
    ),
    const ForumCategory(
      id: 4,
      name: '社团与活动',
      slug: 'clubs',
      description: '社团招新、校园活动与志愿招募',
      color: 0xFF7C3AED,
      topicCount: 19,
    ),
    const ForumCategory(
      id: 5,
      name: '求职与升学',
      slug: 'career',
      description: '实习、保研、考研与学长学姐经验帖',
      color: 0xFF0F766E,
      topicCount: 31,
    ),
    const ForumCategory(
      id: 6,
      name: '吐槽树洞',
      slug: 'tree-hole',
      description: '匿名说说心里话，保持友善与善意',
      color: 0xFF9A3412,
      topicCount: 24,
    ),
  ];

  static final List<ForumTopic> _topics = [
    ForumTopic(
      id: 101,
      title: '成理 70 周年校庆有什么你想去的活动？',
      slug: '70th-anniversary-events',
      categoryId: 1,
      author: const ForumUser(anonymousName: '砚湖-4821', badge: '在校生'),
      createdAt: DateTime(2026, 12, 24, 9, 30),
      replyCount: 12,
      viewCount: 486,
      likeCount: 38,
      lastPostedAt: DateTime(2026, 12, 25, 8, 12),
      isPinned: true,
      tags: const ['校庆', '活动'],
      excerpt: '七秩风华，攀登致远。校庆周的活动安排出来了，大家最期待哪一场？',
    ),
    ForumTopic(
      id: 102,
      title: '成都自然博物馆的合川马门溪龙，第一次去看真的震撼',
      slug: 'mamenchisaurus-museum',
      categoryId: 2,
      author: const ForumUser(anonymousName: '地质锤-1024', badge: '在校生'),
      createdAt: DateTime(2026, 12, 23, 14, 5),
      replyCount: 8,
      viewCount: 312,
      likeCount: 45,
      lastPostedAt: DateTime(2026, 12, 24, 21, 40),
      tags: const ['博物馆', '恐龙'],
      excerpt: '世界上知名度最高的中国恐龙就在我们学校，周末带同学去了自然博物馆。',
    ),
    ForumTopic(
      id: 103,
      audience: 'undergrad',
      title: '数学建模国赛组队，缺一个会写论文的同学',
      slug: 'math-modeling-team',
      categoryId: 3,
      author: const ForumUser(anonymousName: '砚湖-2087', badge: '在校生'),
      createdAt: DateTime(2026, 12, 22, 10, 20),
      replyCount: 15,
      viewCount: 254,
      likeCount: 12,
      lastPostedAt: DateTime(2026, 12, 24, 18, 2),
      tags: const ['竞赛', '组队'],
      excerpt: '队里已有两个编程方向，想找一位擅长论文写作和排版的同学。',
    ),
    ForumTopic(
      id: 104,
      audience: 'alumni',
      title: '二仙桥到成华大道的这条路，走了四年还是喜欢',
      slug: 'erxianqiao-road',
      categoryId: 1,
      author: const ForumUser(anonymousName: '地质锤-3301', badge: '校友'),
      createdAt: DateTime(2026, 12, 21, 19, 10),
      replyCount: 6,
      viewCount: 198,
      likeCount: 52,
      lastPostedAt: DateTime(2026, 12, 23, 22, 15),
      tags: const ['回忆', '校友'],
      excerpt: '毕业之后再回来，桐荫路和砚湖的荷都还在。',
    ),
    ForumTopic(
      id: 105,
      audience: 'grad',
      title: '树洞：期末周压力好大，有人一起自习吗',
      slug: 'final-week-tree-hole',
      categoryId: 6,
      author: const ForumUser(anonymousName: '砚湖-5510', badge: '在校生'),
      createdAt: DateTime(2026, 12, 24, 20, 45),
      replyCount: 4,
      viewCount: 162,
      likeCount: 27,
      lastPostedAt: DateTime(2026, 12, 25, 7, 50),
      isLocked: false,
      tags: const ['树洞'],
      excerpt: '期末周真的顶不住，有没有一起在图书馆四楼自习的伙伴。',
    ),
    ForumTopic(
      id: 106,
      audience: 'faculty',
      title: '2027 届实习经验帖：从投简历到拿 offer',
      slug: 'internship-experience',
      categoryId: 5,
      author: const ForumUser(anonymousName: '地质锤-7788', badge: '校友'),
      createdAt: DateTime(2026, 12, 19, 16, 30),
      replyCount: 21,
      viewCount: 531,
      likeCount: 63,
      lastPostedAt: DateTime(2026, 12, 24, 12, 5),
      tags: const ['实习', '经验'],
      excerpt: '整理了自己秋招的经历，时间线和面试题都放在帖子里了。',
    ),
  ];

  static final Map<int, List<ForumPost>> _posts = {
    101: [
      ForumPost(
        id: 201,
        topicId: 101,
        postNumber: 1,
        author: const ForumUser(anonymousName: '砚湖-4821', badge: '在校生'),
        createdAt: DateTime(2026, 12, 24, 9, 30),
        body: '校庆周活动安排出来了，最想去看校史馆开馆和新书发布会。\n\n大家都准备参加哪些？',
        likeCount: 18,
      ),
      ForumPost(
        id: 202,
        topicId: 101,
        postNumber: 2,
        author: const ForumUser(anonymousName: '地质锤-1024', badge: '在校生'),
        createdAt: DateTime(2026, 12, 24, 10, 15),
        body: '想看《成都理工大学校史资料汇编》新书发布会，主要是想看看老照片。',
        likeCount: 7,
      ),
      ForumPost(
        id: 203,
        topicId: 101,
        postNumber: 3,
        author: const ForumUser(anonymousName: '砚湖-3301', badge: '校友'),
        createdAt: DateTime(2026, 12, 25, 8, 12),
        body: '已经毕业了，准备校庆当天回校看看，砚湖的荷一定还在。',
        likeCount: 11,
      ),
    ],
    102: [
      ForumPost(
        id: 211,
        topicId: 102,
        postNumber: 1,
        author: const ForumUser(anonymousName: '地质锤-1024', badge: '在校生'),
        createdAt: DateTime(2026, 12, 23, 14, 5),
        body: '周末带同学去了成都自然博物馆，镇馆之宝就是合川马门溪龙化石，真的震撼。\n\n站在化石前面，突然理解了「穷究于理，成就于工」。',
        likeCount: 30,
      ),
      ForumPost(
        id: 212,
        topicId: 102,
        postNumber: 2,
        author: const ForumUser(anonymousName: '砚湖-4821', badge: '在校生'),
        createdAt: DateTime(2026, 12, 24, 21, 40),
        body: '校徽上的小恐龙就是它。第一次去的时候以为很小，结果是亚洲保存最完整的。',
        likeCount: 15,
      ),
    ],
    103: [
      ForumPost(
        id: 221,
        topicId: 103,
        postNumber: 1,
        author: const ForumUser(anonymousName: '砚湖-2087', badge: '在校生'),
        createdAt: DateTime(2026, 12, 22, 10, 20),
        body: '数模国赛组队，目前两个人：一个负责建模，一个负责编程，想找一位擅长论文写作和排版的同学。\n\n有意向的回帖或私信（站内匿名消息）。',
        likeCount: 6,
      ),
    ],
    104: [
      ForumPost(
        id: 231,
        topicId: 104,
        postNumber: 1,
        author: const ForumUser(anonymousName: '地质锤-3301', badge: '校友'),
        createdAt: DateTime(2026, 12, 21, 19, 10),
        body: '毕业之后再走二仙桥到成华大道，还是那条路，桐荫路、砚湖都还在。',
        likeCount: 31,
      ),
    ],
    105: [
      ForumPost(
        id: 241,
        topicId: 105,
        postNumber: 1,
        author: const ForumUser(anonymousName: '砚湖-5510', badge: '在校生'),
        createdAt: DateTime(2026, 12, 24, 20, 45),
        body: '期末周压力好大，每天图书馆四楼。有一起自习的伙伴吗？',
        likeCount: 13,
      ),
    ],
    106: [
      ForumPost(
        id: 251,
        topicId: 106,
        postNumber: 1,
        author: const ForumUser(anonymousName: '地质锤-7788', badge: '校友'),
        createdAt: DateTime(2026, 12, 19, 16, 30),
        body: '整理了一下秋招的时间线和面试题，希望能帮到学弟学妹。\n\n核心还是尽早准备简历、多做项目。',
        likeCount: 40,
      ),
    ],
  };

  static final List<ForumNotification> _notifications = [
    ForumNotification(
      id: 301,
      type: 'reply',
      topicId: 101,
      actor: const ForumUser(anonymousName: '地质锤-1024'),
      excerpt: '回复了你的话题《成理 70 周年校庆有什么你想去的活动？》',
      createdAt: DateTime(2026, 12, 25, 8, 12),
    ),
    ForumNotification(
      id: 302,
      type: 'like',
      topicId: 102,
      actor: const ForumUser(anonymousName: '砚湖-4821'),
      excerpt: '赞了你的帖子',
      createdAt: DateTime(2026, 12, 24, 21, 40),
      read: true,
    ),
    ForumNotification(
      id: 303,
      type: 'system',
      topicId: 0,
      actor: const ForumUser(anonymousName: '系统', isAnonymous: false),
      excerpt: '欢迎来到成理校内论坛，请先阅读社区规则与隐私政策。',
      createdAt: DateTime(2026, 12, 24, 9, 0),
    ),
  ];

  @override
  Future<List<ForumCategory>> categories() async => _categories;

  @override
  Future<List<ForumTopic>> topics({int? categoryId}) async {
    final list = _topics
        .where((t) => categoryId == null || t.categoryId == categoryId)
        .toList();
    list.sort((a, b) {
      if (a.isPinned != b.isPinned) return a.isPinned ? -1 : 1;
      return b.lastPostedAt.compareTo(a.lastPostedAt);
    });
    return list;
  }

  @override
  Future<ForumThread> thread(int topicId) async {
    final topic = _topics.firstWhere((t) => t.id == topicId);
    return ForumThread(topic: topic, posts: _posts[topicId] ?? const []);
  }

  @override
  Future<List<ForumTopic>> search(String query) async {
    final q = query.trim();
    if (q.isEmpty) return const [];
    final lower = q.toLowerCase();
    return _topics
        .where(
          (t) =>
              t.title.toLowerCase().contains(lower) ||
              t.excerpt.toLowerCase().contains(lower) ||
              t.tags.any((tag) => tag.toLowerCase().contains(lower)),
        )
        .toList();
  }

  @override
  Future<List<ForumNotification>> notifications() async => _notifications;

  @override
  Future<void> requestAccess({required String email}) async {
    // 演示模式：校验邮箱域名是否属于成理白名单，不真正发信。
    if (!isCampusEmail(email)) {
      throw const FormatException(
        '仅支持成都理工大学校园邮箱（@stu.cdut.edu.cn / @cdut.edu.cn）',
      );
    }
  }
}

/// 自建 Discourse 后端适配。
///
/// 部署好 Discourse 后，通过 [baseUrl] 指向站点（如 `https://bbs.example.org`）。
/// 可选 [apiKey] 走服务端只读接口；匿名身份由服务端映射，客户端不接触学号。
class DiscourseBackend implements WritableForumBackend {
  DiscourseBackend({
    required this.baseUrl,
    http.Client? httpClient,
    this.apiKey,
    this.timeout = const Duration(seconds: 12),
    this.userAgent = 'cdut-forum-flutter/0.3.5',
  }) : _http = httpClient ?? http.Client(),
       _base = Uri.parse(baseUrl.endsWith('/') ? baseUrl : '$baseUrl/');

  final Duration timeout;
  String? sessionToken;
  Future<String> health() async {
    final data = await _getJson('api/v1/health');
    if (data['ok'] != true) throw const FormatException('服务暂不可用');
    return data['version']?.toString() ?? '';
  }

  final String baseUrl;
  final String? apiKey;
  final String userAgent;
  final http.Client _http;
  final Uri _base;

  @override
  BackendReachability get reachability => BackendReachability.online;

  Map<String, String> get _headers => {
    'Accept': 'application/json',
    'User-Agent': userAgent,
    if (sessionToken != null) 'Authorization': 'Bearer $sessionToken',
    if (apiKey != null && sessionToken == null) ...{
      'Api-Key': apiKey!,
      'Api-Username': 'system',
    },
  };

  Future<Map<String, dynamic>> campus(String path) => _getJson('api/v1/$path');

  @override
  Future<Map<String, dynamic>> submit(
    String path,
    Map<String, dynamic> body,
  ) async {
    if (_base.resolve(path).origin != _base.origin) {
      throw const FormatException('地址无效');
    }
    if (sessionToken == null) throw const FormatException('请先在「我的」登录');
    try {
      final response = await _http
          .post(
            _base.resolve(path),
            headers: {..._headers, 'Content-Type': 'application/json'},
            body: jsonEncode(body),
          )
          .timeout(timeout);
      final data = jsonDecode(utf8.decode(response.bodyBytes));
      if (data is! Map<String, dynamic>) throw const FormatException('响应异常');
      if (response.statusCode == 401) {
        throw const FormatException('登录已过期，请重新登录');
      }
      if (data['ok'] != true || response.statusCode >= 400) {
        throw FormatException(data['error']?.toString() ?? '提交失败');
      }
      return data;
    } on TimeoutException {
      throw const FormatException('请求超时，请刷新确认后再提交');
    } on http.ClientException {
      throw const FormatException('网络异常，请检查连接');
    }
  }

  Future<Map<String, dynamic>> _getJson(
    String path, [
    Map<String, String>? query,
  ]) async {
    final uri = _base.resolve(path).replace(queryParameters: query);
    late http.Response response;
    try {
      response = await _http.get(uri, headers: _headers).timeout(timeout);
    } on TimeoutException {
      throw const FormatException('连接超时，请稍后重试');
    } on http.ClientException {
      throw const FormatException('无法连接服务，请检查网络后重试');
    }
    if (response.statusCode == 401) throw const FormatException('请重新登录');
    if (response.statusCode == 403) {
      throw const FormatException('需要登录或更高权限才能访问该接口');
    }
    if (response.statusCode == 404) {
      throw const FormatException('接口不存在');
    }
    if (response.statusCode != 200) {
      throw FormatException('请求失败：HTTP ${response.statusCode}');
    }
    final decoded = jsonDecode(utf8.decode(response.bodyBytes));
    if (decoded is! Map<String, dynamic>) {
      throw const FormatException('响应不是 JSON 对象');
    }
    return decoded;
  }

  @override
  Future<List<ForumCategory>> categories() async {
    final json = await _getJson('categories.json');
    final list = (json['category_list']?['categories'] as List? ?? const []);
    return list.map(_categoryFromJson).toList();
  }

  @override
  Future<List<ForumTopic>> topics({
    int? categoryId,
    String sort = 'active',
    String audience = 'all',
  }) async {
    final path = categoryId == null
        ? 'latest.json'
        : 'c/$categoryId/l/latest.json';
    final json = await _getJson(path, {
      if (sort != 'active') 'sort': sort,
      if (audience != 'all') 'audience': audience,
    });
    final list = (json['topic_list']?['topics'] as List? ?? const []);
    return list.map((e) => _topicFromJson(e as Map<String, dynamic>)).toList();
  }

  @override
  Future<ForumThread> thread(int topicId) async {
    final json = await _getJson('t/$topicId.json');
    final topic = _topicFromJson(json);
    final posts = (json['post_stream']?['posts'] as List? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map((p) => _postFromJson(p, topicId))
        .toList();
    return ForumThread(topic: topic, posts: posts);
  }

  @override
  Future<List<ForumTopic>> search(String query) async {
    final q = query.trim();
    if (q.isEmpty) return const [];
    final json = await _getJson('search.json', {'q': q});
    final list = (json['topics'] as List? ?? const []);
    return list.whereType<Map<String, dynamic>>().map(_topicFromJson).toList();
  }

  @override
  Future<List<ForumNotification>> notifications() async {
    final json = await _getJson('notifications.json', {'recent': 'true'});
    final list = (json['notifications'] as List? ?? const []);
    return list.whereType<Map<String, dynamic>>().map((n) {
      final data = n['data'] as Map<String, dynamic>? ?? const {};
      return ForumNotification(
        id: (n['id'] as num?)?.toInt() ?? 0,
        type: switch (n['notification_type']) {
          1 => 'like',
          2 => 'reply',
          3 => 'mention',
          _ => 'system',
        },
        topicId: (n['topic_id'] as num?)?.toInt() ?? 0,
        actor: ForumUser(
          anonymousName: (data['display_username'] ?? '系统').toString(),
        ),
        excerpt:
            (data['original_post_excerpt'] ?? data['topic_title'] ?? '有新动态')
                .toString(),
        createdAt:
            DateTime.tryParse(n['created_at']?.toString() ?? '') ??
            DateTime.now(),
        read: n['read'] == true,
      );
    }).toList();
  }

  @override
  Future<void> requestAccess({required String email}) async {
    throw UnsupportedError('真实后端请通过服务端完成校园邮箱验证码 / 邀请码校验');
  }

  ForumCategory _categoryFromJson(dynamic raw) {
    final map = raw as Map<String, dynamic>;
    return ForumCategory(
      id: (map['id'] as num?)?.toInt() ?? 0,
      name: (map['name']?.toString() ?? '未命名'),
      slug: (map['slug']?.toString() ?? ''),
      description: (map['description']?.toString() ?? ''),
      color: _parseColor(map['color']?.toString()),
      topicCount: (map['topic_count'] as num?)?.toInt() ?? 0,
    );
  }

  ForumTopic _topicFromJson(Map<String, dynamic> map) {
    final lastPosted = DateTime.tryParse(
      map['last_posted_at']?.toString() ?? '',
    );
    return ForumTopic(
      id: (map['id'] as num?)?.toInt() ?? 0,
      audience: map['audience']?.toString() ?? 'all',
      title: (map['title']?.toString() ?? '未命名话题'),
      slug: (map['slug']?.toString() ?? ''),
      categoryId: (map['category_id'] as num?)?.toInt() ?? 0,
      author: ForumUser(
        badge: roles[map['author_role']],
        anonymousName: (map['last_poster_username']?.toString() ?? '匿名用户'),
      ),
      createdAt:
          DateTime.tryParse(map['created_at']?.toString() ?? '') ??
          DateTime.now(),
      replyCount: (map['reply_count'] as num?)?.toInt() ?? 0,
      viewCount: (map['views'] as num?)?.toInt() ?? 0,
      likeCount: (map['like_count'] as num?)?.toInt() ?? 0,
      lastPostedAt: lastPosted ?? DateTime.now(),
      isPinned: map['pinned'] == true,
      isLocked: map['closed'] == true,
      tags: (map['tags'] as List? ?? const [])
          .map((e) => e.toString())
          .toList(),
      excerpt: (map['excerpt']?.toString() ?? ''),
    );
  }

  ForumPost _postFromJson(Map<String, dynamic> map, int topicId) {
    return ForumPost(
      id: (map['id'] as num?)?.toInt() ?? 0,
      topicId: topicId,
      liked: map['liked_by_me'] == true,
      replyTo: (map['reply_to_post_number'] as num?)?.toInt(),
      postNumber: (map['post_number'] as num?)?.toInt() ?? 0,
      author: ForumUser(
        badge: roles[map['author_role']],
        anonymousName: (map['username']?.toString() ?? '匿名用户'),
      ),
      createdAt:
          DateTime.tryParse(map['created_at']?.toString() ?? '') ??
          DateTime.now(),
      body: (map['cooked']?.toString() ?? map['raw']?.toString() ?? ''),
      likeCount: (map['like_count'] as num?)?.toInt() ?? 0,
    );
  }

  static int _parseColor(String? raw) {
    if (raw == null || raw.isEmpty) return 0xFF0E6F6B;
    final cleaned = raw.replaceFirst('#', '');
    final value = int.tryParse(cleaned, radix: 16);
    if (value == null) return 0xFF0E6F6B;
    return cleaned.length <= 6 ? 0xFF000000 | value : value;
  }

  void close() => _http.close();
}
