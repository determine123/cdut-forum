/// 成理校内论坛 · 数据模型
///
/// 与 Discourse 对齐的简化视图：版块、话题、帖子、匿名用户与通知。
library;

const roles = {
  'undergrad': '本科生',
  'grad': '研究生',
  'faculty': '教职工',
  'alumni': '校友',
};

class ForumCategory {
  const ForumCategory({
    required this.id,
    required this.name,
    required this.slug,
    required this.description,
    required this.color,
    required this.topicCount,
  });

  final int id;
  final String name;
  final String slug;
  final String description;
  final int color;
  final int topicCount;
}

class ForumUser {
  const ForumUser({
    required this.anonymousName,
    this.badge,
    this.isAnonymous = true,
  });

  /// 对外展示的匿名号（永不包含学号 / 真实姓名）。
  final String anonymousName;

  /// 可选头衔，如「在校生」「校友」「版主」。
  final String? badge;
  final bool isAnonymous;
}

class ForumTopic {
  const ForumTopic({
    required this.id,
    required this.title,
    required this.slug,
    required this.categoryId,
    required this.author,
    required this.createdAt,
    required this.replyCount,
    required this.viewCount,
    required this.likeCount,
    required this.lastPostedAt,
    this.audience = 'all',
    this.isPinned = false,
    this.isLocked = false,
    this.tags = const [],
    this.excerpt = '',
  });

  final int id;
  final String title;
  final String slug;
  final int categoryId;
  final ForumUser author;
  final DateTime createdAt;
  final int replyCount;
  final int viewCount;
  final int likeCount;
  final DateTime lastPostedAt;
  final String audience;
  bool visibleFor(String role) =>
      role == 'all' || audience == 'all' || role == audience;
  final bool isPinned;
  final bool isLocked;
  final List<String> tags;
  final String excerpt;
}

class ForumPost {
  const ForumPost({
    required this.id,
    required this.topicId,
    required this.postNumber,
    required this.author,
    required this.createdAt,
    required this.body,
    this.likeCount = 0,
    this.liked = false,
    this.replyTo,
  });

  final int id;
  final int topicId;
  final int postNumber;
  final bool liked;
  final int? replyTo;
  final ForumUser author;
  final DateTime createdAt;

  /// 帖子正文（演示模式为纯文本；接入 Discourse 后为消毒后的 HTML）。
  final String body;
  final int likeCount;
}

class ForumNotification {
  const ForumNotification({
    required this.id,
    required this.type,
    required this.topicId,
    required this.actor,
    required this.excerpt,
    required this.createdAt,
    this.read = false,
  });

  final int id;

  /// like | reply | mention | system
  final String type;
  final int topicId;
  final ForumUser actor;
  final String excerpt;
  final DateTime createdAt;
  final bool read;
}

class ForumThread {
  const ForumThread({required this.topic, required this.posts});

  final ForumTopic topic;
  final List<ForumPost> posts;
}

/// 相对时间：刚刚 / N 分钟前 / N 小时前 / N 天前 / 日期。
String formatRelative(DateTime time, {DateTime? now}) {
  final current = now ?? DateTime.now();
  final diff = current.difference(time);
  if (diff.isNegative) return '刚刚';
  if (diff.inMinutes < 1) return '刚刚';
  if (diff.inMinutes < 60) return '${diff.inMinutes} 分钟前';
  if (diff.inHours < 24) return '${diff.inHours} 小时前';
  if (diff.inDays < 30) return '${diff.inDays} 天前';
  return '${time.year}-${time.month.toString().padLeft(2, '0')}-${time.day.toString().padLeft(2, '0')}';
}
