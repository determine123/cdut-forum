/// 成理校内论坛 · 客户端
///
/// 默认离线演示模式：内置虚构的版块、话题与帖子，不访问网络。
/// 接入真实服务端时替换 [AppState.backend] 即可。
library;

import 'package:flutter/material.dart';
import 'package:flutter_svg/flutter_svg.dart';

import 'access_client.dart';
import 'backend.dart';
import 'login_page.dart';
import 'models.dart';
import 'theme.dart';

void main() => runApp(CdutForumApp(state: AppState.fromEnvironment()));

class AppState extends ChangeNotifier {
  AppState({ForumBackend? backend, this.accessClient})
      : _backend = backend ?? DemoBackend();

  /// 构建时通过 `--dart-define=BACKEND_URL=https://bbs.example.org`
  /// （可配 `BACKEND_KEY=...`）切换到已部署的 Discourse 后端；否则离线演示。
  factory AppState.fromEnvironment() {
    const backendUrl = String.fromEnvironment('BACKEND_URL');
    if (backendUrl.isEmpty) return AppState();
    const backendKey = String.fromEnvironment('BACKEND_KEY');
    return AppState(
      backend: DiscourseBackend(
        baseUrl: backendUrl,
        apiKey: backendKey.isEmpty ? null : backendKey,
      ),
      accessClient: AccessClient(baseUrl: backendUrl),
    );
  }

  ForumBackend _backend;
  /// 真实准入后端（可选）。
  final AccessClient? accessClient;
  ThemeMode _themeMode = ThemeMode.system;
  AccessSession? _session;

  ForumBackend get backend => _backend;

  ThemeMode get themeMode => _themeMode;
  AccessSession? get session => _session;
  bool get isDemo => _backend.reachability == BackendReachability.offlineDemo;

  void setSession(AccessSession? session) {
    _session = session;
    notifyListeners();
  }

  void setThemeMode(ThemeMode mode) {
    _themeMode = mode;
    notifyListeners();
  }

  /// 供后续接入真实接口时替换后端。
  void setBackend(ForumBackend backend) {
    _backend = backend;
    notifyListeners();
  }
}

class CdutForumApp extends StatefulWidget {
  const CdutForumApp({super.key, this.state});

  final AppState? state;

  @override
  State<CdutForumApp> createState() => _CdutForumAppState();
}

class _CdutForumAppState extends State<CdutForumApp> {
  late final AppState _state = widget.state ?? AppState.fromEnvironment();

  @override
  void dispose() {
    if (widget.state == null) _state.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: _state,
      builder: (context, _) {
        return MaterialApp(
          title: '成理校内论坛',
          debugShowCheckedModeBanner: false,
          theme: buildCdutTheme(Brightness.light),
          darkTheme: buildCdutTheme(Brightness.dark),
          themeMode: _state.themeMode,
          home: ForumShell(state: _state),
        );
      },
    );
  }
}

class ForumShell extends StatefulWidget {
  const ForumShell({super.key, required this.state});

  final AppState state;

  @override
  State<ForumShell> createState() => _ForumShellState();
}

class _ForumShellState extends State<ForumShell> {
  int _index = 0;
  int? _categoryId;

  static const _titles = ['发现', '版块', '消息', '我的'];

  @override
  Widget build(BuildContext context) {
    final wide = MediaQuery.sizeOf(context).width >= 900;
    final body = switch (_index) {
      0 => FeedPage(
          state: widget.state,
          categoryId: _categoryId,
          onCategoryChanged: (id) => setState(() => _categoryId = id),
        ),
      1 => CategoriesPage(
          state: widget.state,
          onSelect: (id) => setState(() {
                _categoryId = id;
                _index = 0;
              }),
        ),
      2 => NotificationsPage(state: widget.state),
      _ => ProfilePage(state: widget.state),
    };

    return Scaffold(
      appBar: AppBar(
        title: Text(_titles[_index], style: const TextStyle(fontWeight: FontWeight.w700)),
        actions: [
          if (widget.state.isDemo)
            Padding(
              padding: const EdgeInsets.only(right: 12),
              child: Center(
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(
                    color: Theme.of(context).colorScheme.secondaryContainer,
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    '离线演示',
                    style: TextStyle(
                      fontSize: 12,
                      color: Theme.of(context).colorScheme.onSecondaryContainer,
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
      body: wide
          ? Row(
              children: [
                NavigationRail(
                  selectedIndex: _index,
                  onDestinationSelected: (i) => setState(() => _index = i),
                  labelType: NavigationRailLabelType.all,
                  destinations: const [
                    NavigationRailDestination(icon: Icon(Icons.forum_outlined), label: Text('发现')),
                    NavigationRailDestination(icon: Icon(Icons.grid_view_rounded), label: Text('版块')),
                    NavigationRailDestination(icon: Icon(Icons.notifications_none), label: Text('消息')),
                    NavigationRailDestination(icon: Icon(Icons.person_outline), label: Text('我的')),
                  ],
                ),
                const VerticalDivider(width: 1),
                Expanded(child: body),
              ],
            )
          : body,
      bottomNavigationBar: wide
          ? null
          : NavigationBar(
              selectedIndex: _index,
              onDestinationSelected: (i) => setState(() => _index = i),
              destinations: const [
                NavigationDestination(icon: Icon(Icons.forum_outlined), label: '发现'),
                NavigationDestination(icon: Icon(Icons.grid_view_rounded), label: '版块'),
                NavigationDestination(icon: Icon(Icons.notifications_none), label: '消息'),
                NavigationDestination(icon: Icon(Icons.person_outline), label: '我的'),
              ],
            ),
    );
  }
}

/// 发现页：话题列表 + 版块筛选。
class FeedPage extends StatefulWidget {
  const FeedPage({
    super.key,
    required this.state,
    required this.onCategoryChanged,
    this.categoryId,
  });

  final AppState state;
  final int? categoryId;
  final ValueChanged<int?> onCategoryChanged;

  @override
  State<FeedPage> createState() => _FeedPageState();
}

class _FeedPageState extends State<FeedPage> {
  late Future<(List<ForumCategory>, List<ForumTopic>)> _future;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(FeedPage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.categoryId != widget.categoryId) _load();
  }

  void _load() {
    _future = Future.wait([
      widget.state.backend.categories(),
      widget.state.backend.topics(categoryId: widget.categoryId),
    ]).then((values) => (
          values[0] as List<ForumCategory>,
          values[1] as List<ForumTopic>,
        ));
  }

  Future<void> _refresh() async {
    setState(_load);
    await _future;
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<(List<ForumCategory>, List<ForumTopic>)>(
      future: _future,
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return const Center(child: CircularProgressIndicator());
        }
        final (categories, topics) = snapshot.data!;
        return RefreshIndicator(
          onRefresh: _refresh,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
            children: [
              _CategoryFilter(
                categories: categories,
                selected: widget.categoryId,
                onSelected: widget.onCategoryChanged,
              ),
              const SizedBox(height: 12),
              if (topics.isEmpty)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 64),
                  child: Center(child: Text('这个版块还没有话题')),
                ),
              for (final topic in topics) ...[
                TopicCard(
                  topic: topic,
                  category: categories.firstWhere(
                    (c) => c.id == topic.categoryId,
                    orElse: () => categories.first,
                  ),
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => ThreadPage(state: widget.state, topicId: topic.id),
                    ),
                  ),
                ),
                const SizedBox(height: 10),
              ],
            ],
          ),
        );
      },
    );
  }
}

class _CategoryFilter extends StatelessWidget {
  const _CategoryFilter({
    required this.categories,
    required this.selected,
    required this.onSelected,
  });

  final List<ForumCategory> categories;
  final int? selected;
  final ValueChanged<int?> onSelected;

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        children: [
          _chip(context, label: '全部', value: null),
          for (final c in categories) _chip(context, label: c.name, value: c.id),
        ],
      ),
    );
  }

  Widget _chip(BuildContext context, {required String label, required int? value}) {
    final active = selected == value;
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: ChoiceChip(
        label: Text(label),
        selected: active,
        onSelected: (_) => onSelected(value),
      ),
    );
  }
}

class TopicCard extends StatelessWidget {
  const TopicCard({
    super.key,
    required this.topic,
    required this.category,
    required this.onTap,
  });

  final ForumTopic topic;
  final ForumCategory category;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Card(
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  if (topic.isPinned)
                    Padding(
                      padding: const EdgeInsets.only(right: 6),
                      child: Icon(Icons.push_pin_rounded, size: 15, color: scheme.secondary),
                    ),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                    decoration: BoxDecoration(
                      color: Color(category.color).withValues(alpha: 0.12),
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: Text(
                      category.name,
                      style: TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w600,
                        color: Color(category.color),
                      ),
                    ),
                  ),
                  const Spacer(),
                  Text(
                    formatRelative(topic.lastPostedAt),
                    style: TextStyle(fontSize: 12, color: scheme.onSurfaceVariant),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Text(
                topic.title,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600, height: 1.35),
              ),
              if (topic.excerpt.isNotEmpty) ...[
                const SizedBox(height: 4),
                Text(
                  topic.excerpt,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 13.5, height: 1.5, color: scheme.onSurfaceVariant),
                ),
              ],
              const SizedBox(height: 10),
              Row(
                children: [
                  Icon(Icons.face_rounded, size: 15, color: scheme.onSurfaceVariant),
                  const SizedBox(width: 4),
                  Text(
                    topic.author.anonymousName,
                    style: TextStyle(fontSize: 12.5, color: scheme.onSurfaceVariant),
                  ),
                  if (topic.author.badge != null) ...[
                    const SizedBox(width: 6),
                    Text(
                      topic.author.badge!,
                      style: TextStyle(fontSize: 11.5, color: scheme.secondary),
                    ),
                  ],
                  const Spacer(),
                  _meta(Icons.chat_bubble_outline, topic.replyCount, scheme),
                  const SizedBox(width: 10),
                  _meta(Icons.favorite_border, topic.likeCount, scheme),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _meta(IconData icon, int value, ColorScheme scheme) {
    return Row(
      children: [
        Icon(icon, size: 14, color: scheme.onSurfaceVariant),
        const SizedBox(width: 3),
        Text('$value', style: TextStyle(fontSize: 12, color: scheme.onSurfaceVariant)),
      ],
    );
  }
}

/// 话题详情：楼层阅读。
class ThreadPage extends StatefulWidget {
  const ThreadPage({super.key, required this.state, required this.topicId});

  final AppState state;
  final int topicId;

  @override
  State<ThreadPage> createState() => _ThreadPageState();
}

class _ThreadPageState extends State<ThreadPage> {
  late final Future<ForumThread> _future = widget.state.backend.thread(widget.topicId);

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('话题详情')),
      body: FutureBuilder<ForumThread>(
        future: _future,
        builder: (context, snapshot) {
          if (snapshot.connectionState != ConnectionState.done) {
            return const Center(child: CircularProgressIndicator());
          }
          final thread = snapshot.data!;
          final scheme = Theme.of(context).colorScheme;
          return ListView(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
            children: [
              Text(
                thread.topic.title,
                style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700, height: 1.3),
              ),
              const SizedBox(height: 8),
              Text(
                '${thread.topic.author.anonymousName} · ${formatRelative(thread.topic.createdAt)} · ${thread.posts.length} 楼',
                style: TextStyle(fontSize: 12.5, color: scheme.onSurfaceVariant),
              ),
              const SizedBox(height: 16),
              for (final post in thread.posts) ...[
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Text(
                              '#${post.postNumber}',
                              style: TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w700,
                                color: scheme.primary,
                              ),
                            ),
                            const SizedBox(width: 8),
                            Text(
                              post.author.anonymousName,
                              style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600),
                            ),
                            if (post.author.badge != null)
                              Padding(
                                padding: const EdgeInsets.only(left: 6),
                                child: Text(
                                  post.author.badge!,
                                  style: TextStyle(fontSize: 12, color: scheme.secondary),
                                ),
                              ),
                            const Spacer(),
                            Text(
                              formatRelative(post.createdAt),
                              style: TextStyle(fontSize: 12, color: scheme.onSurfaceVariant),
                            ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        Text(post.body, style: const TextStyle(fontSize: 15, height: 1.7)),
                        const SizedBox(height: 8),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.end,
                          children: [
                            Icon(Icons.favorite_border, size: 15, color: scheme.onSurfaceVariant),
                            const SizedBox(width: 4),
                            Text(
                              '${post.likeCount}',
                              style: TextStyle(fontSize: 12, color: scheme.onSurfaceVariant),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 10),
              ],
            ],
          );
        },
      ),
    );
  }
}

/// 版块导览。
class CategoriesPage extends StatefulWidget {
  const CategoriesPage({super.key, required this.state, required this.onSelect});

  final AppState state;
  final ValueChanged<int> onSelect;

  @override
  State<CategoriesPage> createState() => _CategoriesPageState();
}

class _CategoriesPageState extends State<CategoriesPage> {
  late final Future<List<ForumCategory>> _future = widget.state.backend.categories();

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<List<ForumCategory>>(
      future: _future,
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return const Center(child: CircularProgressIndicator());
        }
        final categories = snapshot.data!;
        return ListView.separated(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          itemCount: categories.length,
          separatorBuilder: (_, _) => const SizedBox(height: 10),
          itemBuilder: (context, i) {
            final c = categories[i];
            return Card(
              clipBehavior: Clip.antiAlias,
              child: InkWell(
                onTap: () => widget.onSelect(c.id),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Row(
                    children: [
                      Container(
                        width: 42,
                        height: 42,
                        decoration: BoxDecoration(
                          color: Color(c.color).withValues(alpha: 0.14),
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Icon(Icons.tag_rounded, color: Color(c.color)),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              c.name,
                              style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              c.description,
                              style: TextStyle(
                                fontSize: 13,
                                color: Theme.of(context).colorScheme.onSurfaceVariant,
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 8),
                      Text(
                        '${c.topicCount} 话题',
                        style: TextStyle(
                          fontSize: 12.5,
                          color: Theme.of(context).colorScheme.onSurfaceVariant,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            );
          },
        );
      },
    );
  }
}

/// 消息通知。
class NotificationsPage extends StatefulWidget {
  const NotificationsPage({super.key, required this.state});

  final AppState state;

  @override
  State<NotificationsPage> createState() => _NotificationsPageState();
}

class _NotificationsPageState extends State<NotificationsPage> {
  late final Future<List<ForumNotification>> _future = widget.state.backend.notifications();

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<List<ForumNotification>>(
      future: _future,
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return const Center(child: CircularProgressIndicator());
        }
        final items = snapshot.data!;
        return ListView.separated(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          itemCount: items.length,
          separatorBuilder: (_, _) => const SizedBox(height: 8),
          itemBuilder: (context, i) {
            final n = items[i];
            final icon = switch (n.type) {
              'reply' => Icons.reply_rounded,
              'like' => Icons.favorite_rounded,
              'mention' => Icons.alternate_email_rounded,
              _ => Icons.campaign_rounded,
            };
            return Card(
              child: ListTile(
                leading: CircleAvatar(
                  backgroundColor: Theme.of(context).colorScheme.primaryContainer,
                  child: Icon(icon, size: 20),
                ),
                title: Text(n.excerpt, style: const TextStyle(fontSize: 14, height: 1.45)),
                subtitle: Text(
                  '${n.actor.anonymousName} · ${formatRelative(n.createdAt)}',
                  style: const TextStyle(fontSize: 12),
                ),
                trailing: n.read
                    ? null
                    : Container(
                        width: 8,
                        height: 8,
                        decoration: BoxDecoration(
                          color: Theme.of(context).colorScheme.secondary,
                          shape: BoxShape.circle,
                        ),
                      ),
              ),
            );
          },
        );
      },
    );
  }
}

/// 我的：匿名身份、准入说明与主题切换。
class ProfilePage extends StatelessWidget {
  const ProfilePage({super.key, required this.state});

  final AppState state;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Row(
              children: [
                CircleAvatar(
                  radius: 28,
                  backgroundColor: scheme.primaryContainer,
                  child: Padding(
                    padding: const EdgeInsets.all(4),
                    child: SvgPicture.asset('assets/brand/mascot.svg'),
                  ),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        state.session?.anonymousName ?? '砚湖-4821',
                        style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        state.session != null ? '已通过准入验证 · 匿名身份' : '匿名身份 · 在校生',
                        style: const TextStyle(fontSize: 12.5),
                      ),
                    ],
                  ),
                ),
                Chip(label: Text(state.isDemo ? '演示模式' : '已连接')),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        const Card(
          child: Padding(
            padding: EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('谁能使用', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                SizedBox(height: 6),
                Text(
                  '仅限成都理工大学在读学生、校友与教职工。\n注册需要校园邮箱（@stu.cdut.edu.cn / @cdut.edu.cn）或有效邀请码，'
                  '学号仅用于身份核验，对外只显示匿名号。',
                  style: TextStyle(fontSize: 13.5, height: 1.6),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: ListTile(
            leading: const Icon(Icons.login_rounded),
            title: const Text('加入 / 登录'),
            subtitle: const Text('校园邮箱验证码 · 统一身份认证 · 校友邀请码'),
            trailing: const Icon(Icons.chevron_right_rounded),
            onTap: () async {
              await Navigator.of(context).push(
                MaterialPageRoute<bool>(
                  builder: (_) => LoginPage(
                    backend: state.backend,
                    accessClient: state.accessClient,
                    onSession: (session) => state.setSession(session),
                  ),
                ),
              );
            },
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Column(
              children: [
                ListTile(
                  leading: const Icon(Icons.dark_mode_outlined),
                  title: const Text('主题'),
                  trailing: SegmentedButton<ThemeMode>(
                    segments: const [
                      ButtonSegment(value: ThemeMode.system, label: Text('跟随系统')),
                      ButtonSegment(value: ThemeMode.light, label: Text('浅色')),
                      ButtonSegment(value: ThemeMode.dark, label: Text('深色')),
                    ],
                    selected: {state.themeMode},
                    onSelectionChanged: (s) => state.setThemeMode(s.first),
                  ),
                ),
                const Divider(height: 1),
                const ListTile(
                  leading: Icon(Icons.privacy_tip_outlined),
                  title: Text('隐私与社区规则'),
                  subtitle: Text('不收集 jAccount 密码 · 匿名不回溯 · 可注销'),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
