/// 成理校内论坛 · 客户端
///
/// 默认离线演示模式：内置虚构的版块、话题与帖子，不访问网络。
/// 接入真实服务端时替换 [AppState.backend] 即可。
library;

import 'dart:async';
import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_svg/flutter_svg.dart';

import 'access_client.dart';
import 'backend.dart';
import 'cas_channel.dart';
import 'login_page.dart';
import 'models.dart';
import 'theme.dart';
import 'campus.dart';
import 'planner.dart';
import 'topic_card.dart';
import 'reading_view.dart';
import 'forum_media.dart';

import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';
import 'package:url_launcher/url_launcher.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final state = AppState.fromEnvironment(
    prefs: await SharedPreferences.getInstance(),
  );
  unawaited(state.planner.syncWidget());
  runApp(CdutForumApp(state: state));
}

class AppState extends ChangeNotifier {
  final SharedPreferences? prefs;
  String get _key => 'session:${accessClient?.baseUrl}';

  AppState({ForumBackend? backend, this.accessClient, this.prefs})
    : _backend = backend ?? DemoBackend() {
    _themeMode =
        ThemeMode.values
            .where((m) => m.name == prefs?.getString('theme'))
            .firstOrNull ??
        ThemeMode.system;
    if (accessClient == null) return;
    final raw = prefs?.getString(_key);
    if (raw != null) {
      try {
        final data = jsonDecode(raw);
        if (data case {'token': String token, 'anonymousName': String name}
            when token.isNotEmpty && name.isNotEmpty) {
          _session = AccessSession(
            token: token,
            anonymousName: name,
            role: data['role']?.toString() ?? 'undergrad',
          );
          _bind();
        }
      } on FormatException {
        prefs?.remove(_key);
      }
    }
  }

  void _bind() {
    final source = _backend;
    if (source is DiscourseBackend) source.sessionToken = _session?.token;
  }

  factory AppState.fromEnvironment({SharedPreferences? prefs}) {
    const url = String.fromEnvironment('BACKEND_URL');
    if (url.isEmpty) return AppState(prefs: prefs);
    return AppState(
      prefs: prefs,
      backend: DiscourseBackend(baseUrl: url),
      accessClient: AccessClient(baseUrl: url),
    );
  }

  ForumBackend _backend;

  /// 真实准入后端（可选）。
  final AccessClient? accessClient;
  Planner? _planner;
  Planner get planner {
    final key =
        'campus:${accessClient?.baseUrl ?? "demo"}:${session?.anonymousName ?? "guest"}';
    if (_planner?.key != key) _planner = Planner(prefs, key);
    return _planner!;
  }

  String get historyKey => 'recent:${planner.key}';
  final _recent = <String, Map<int, String>>{};
  Map<int, String> get recent => _recent.putIfAbsent(historyKey, () {
    final data = prefs?.getString(historyKey);
    if (data == null) return {};
    return (jsonDecode(data) as Map<String, dynamic>).map(
      (id, title) => MapEntry(int.parse(id), title as String),
    );
  });
  void visit(int id, String title) {
    recent.remove(id);
    recent[id] = title;
    if (recent.length > 40) recent.remove(recent.keys.first);
    prefs?.setString(
      historyKey,
      jsonEncode(recent.map((k, v) => MapEntry('$k', v))),
    );
    notifyListeners();
  }

  void clearRecent() {
    recent.clear();
    prefs?.remove(historyKey);
    notifyListeners();
  }

  String? get mediaBase => _backend is DiscourseBackend
      ? (_backend as DiscourseBackend).baseUrl
      : null;

  String audience = 'all';
  String sort = 'active';
  final Map<String, Map<int, String>> _saved = {};
  Map<int, String> get bookmarks => _saved.putIfAbsent(planner.key, () {
    final raw = prefs?.getString('saved:${planner.key}');
    if (raw == null) return {};
    return (jsonDecode(raw) as Map<String, dynamic>).map(
      (k, v) => MapEntry(int.parse(k), v as String),
    );
  });
  void toggleSaved(int id, String title) {
    if (bookmarks.containsKey(id)) {
      bookmarks.remove(id);
    } else {
      bookmarks[id] = title;
    }
    prefs?.setString(
      'saved:${planner.key}',
      jsonEncode(bookmarks.map((k, v) => MapEntry('$k', v))),
    );
    notifyListeners();
  }

  String draftKey(String kind) => 'draft:${planner.key}:$kind';
  List<String>? draft(String kind) => prefs?.getStringList(draftKey(kind));
  void saveDraft(String kind, List<String>? value) {
    if (value == null) {
      prefs?.remove(draftKey(kind));
    } else {
      prefs?.setStringList(draftKey(kind), value);
    }
  }

  ThemeMode _themeMode = ThemeMode.system;
  AccessSession? _session;

  ForumBackend get backend => _backend;

  ThemeMode get themeMode => _themeMode;
  AccessSession? get session => _session;
  bool get isDemo => _backend.reachability == BackendReachability.offlineDemo;

  void setSession(AccessSession? session) {
    _session = session;
    unawaited(planner.syncWidget());
    _bind();
    if (session == null) {
      prefs?.remove(_key);
    } else if (accessClient != null) {
      prefs?.setString(
        _key,
        jsonEncode({
          'role': session.role,
          'token': session.token,
          'anonymousName': session.anonymousName,
        }),
      );
    }
    notifyListeners();
  }

  void setThemeMode(ThemeMode mode) {
    _themeMode = mode;
    prefs?.setString('theme', mode.name);
    notifyListeners();
  }

  /// 供后续接入真实接口时替换后端。
  void setBackend(ForumBackend backend) {
    _session = null;
    _backend = backend;
    unawaited(planner.syncWidget());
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
  final GlobalKey<ScaffoldMessengerState> _messengerKey =
      GlobalKey<ScaffoldMessengerState>();
  bool _exchangingCas = false;

  @override
  void initState() {
    super.initState();
    CasAuthBridge.setFallbackHandler(_handleGlobalCasCallback);
    unawaited(CasAuthBridge.checkInitialCallback());
  }

  void _handleGlobalCasCallback(CasCallbackResult result) {
    if (result.error != null) {
      _messengerKey.currentState?.showSnackBar(
        SnackBar(content: Text(result.error!)),
      );
      return;
    }
    final code = result.code;
    final client = _state.accessClient;
    if (code == null || client == null || _exchangingCas) return;
    _exchangingCas = true;
    unawaited(() async {
      try {
        final session = await client.exchangeCasCode(code);
        if (!mounted) return;
        _state.setSession(session);
        _messengerKey.currentState?.showSnackBar(
          SnackBar(content: Text('砚湖易办认证通过：已登录为 ${session.anonymousName}')),
        );
      } on AccessException catch (e) {
        if (!mounted) return;
        _messengerKey.currentState?.showSnackBar(
          SnackBar(content: Text(e.message)),
        );
      } finally {
        _exchangingCas = false;
      }
    }());
  }

  @override
  void dispose() {
    CasAuthBridge.clearFallbackHandler(_handleGlobalCasCallback);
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
          scaffoldMessengerKey: _messengerKey,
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

  static const _titles = ['发现', '版块', '工具', '消息', '我的'];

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
      2 => CampusPage(
        planner: widget.state.planner,
        backend: widget.state.backend,
        role: widget.state.session?.role ?? 'undergrad',
      ),
      3 => NotificationsPage(state: widget.state),
      _ => ProfilePage(state: widget.state),
    };

    return PopScope(
      canPop: _index == 0,
      onPopInvokedWithResult: (popped, _) {
        if (!popped && _index != 0) setState(() => _index = 0);
      },
      child: Scaffold(
        appBar: AppBar(
          leading: _index == 0
              ? Padding(
                  padding: const EdgeInsets.only(left: 14),
                  child: Image.asset(
                    'assets/brand/mascot-512.png',
                    cacheWidth: 104,
                  ),
                )
              : null,
          title: Text(
            _titles[_index],
            style: const TextStyle(fontWeight: FontWeight.w700),
          ),
          actions: [
            if (widget.state.isDemo)
              Padding(
                padding: const EdgeInsets.only(right: 12),
                child: Center(
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 4,
                    ),
                    decoration: BoxDecoration(
                      color: Theme.of(context).colorScheme.secondaryContainer,
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: Text(
                      '离线演示',
                      style: TextStyle(
                        fontSize: 12,
                        color: Theme.of(context)
                            .colorScheme
                            .onSecondaryContainer,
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
                      NavigationRailDestination(
                        icon: Icon(Icons.forum_outlined),
                        label: Text('发现'),
                      ),
                      NavigationRailDestination(
                        icon: Icon(Icons.grid_view_rounded),
                        label: Text('版块'),
                      ),
                      NavigationRailDestination(
                        icon: Icon(Icons.apps_rounded),
                        label: Text('工具'),
                      ),
                      NavigationRailDestination(
                        icon: Icon(Icons.notifications_none),
                        label: Text('消息'),
                      ),
                      NavigationRailDestination(
                        icon: Icon(Icons.person_outline),
                        label: Text('我的'),
                      ),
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
                  NavigationDestination(
                    icon: Icon(Icons.forum_outlined),
                    label: '发现',
                  ),
                  NavigationDestination(
                    icon: Icon(Icons.grid_view_rounded),
                    label: '版块',
                  ),
                  NavigationDestination(
                    icon: Icon(Icons.apps_rounded),
                    label: '工具',
                  ),
                  NavigationDestination(
                    icon: Icon(Icons.notifications_none),
                    label: '消息',
                  ),
                  NavigationDestination(
                    icon: Icon(Icons.person_outline),
                    label: '我的',
                  ),
                ],
              ),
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
  Future<void> compose(DiscourseBackend backend) async {
    final labels = {for (final c in categories) c.name: c.id};
    const audiences = {
      '全部': 'all',
      '本科生': 'undergrad',
      '研究生': 'grad',
      '教职工': 'faculty',
      '校友': 'alumni',
    };
    final selected =
        categories.where((c) => c.id == widget.categoryId).firstOrNull ??
        categories.first;
    final draft = widget.state.draft('topic');
    if (draft != null && !labels.containsKey(draft[1])) {
      draft[1] = selected.name;
    }
    final result = await fields(
      context,
      '发布话题',

      ['标题（3–120 字）', '版块', '面向人群', '正文', '标签（逗号分隔）'],
      hint: '自动保存到本机，发布成功后清除草稿。',
      onDraft: (v) => widget.state.saveDraft('topic', v),
      initial:
          draft ??
          [
            '',
            selected.name,
            audiences.keys.firstWhere(
              (k) => audiences[k] == widget.state.audience,
            ),
          ],
      choices: {1: labels.keys.toList(), 2: audiences.keys.toList()},
      submit: '发布',
      send: (v) async {
        await backend.submit('topics', {
          'title': v[0],
          'category_id': labels[v[1]],
          'audience': audiences[v[2]],
          'raw': v[3],
          'tags': v[4]
              .split(RegExp('[,，]'))
              .map((x) => x.trim())
              .where((s) => s.isNotEmpty)
              .take(5)
              .toList(),
        });
      },
    );
    if (result != null && mounted) {
      widget.state.saveDraft('topic', null);
      message(context, '话题已发布');
      await _load(refresh: true);
    }
  }

  final input = TextEditingController();
  late bool compact = widget.state.prefs?.getBool('compactFeed') ?? false;
  String? selectedTag;
  bool savedOnly = false;

  void resetFilters() {
    input.clear();
    widget.state.audience = 'all';
    selectedTag = null;
    savedOnly = false;
    if (widget.categoryId != null) {
      widget.onCategoryChanged(null);
    } else {
      _load();
    }
  }

  Timer? debounce;
  int generation = 0;
  List<ForumCategory> categories = [];
  List<ForumTopic> topics = [];
  Object? error;
  bool loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    debounce?.cancel();
    input.dispose();
    super.dispose();
  }

  @override
  void didUpdateWidget(FeedPage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.categoryId != widget.categoryId) {
      selectedTag = null;
      _load();
    }
  }

  void _search(String value) {
    selectedTag = null;
    debounce?.cancel();
    generation++;
    setState(() {
      topics = [];
      error = null;
      loading = true;
    });
    if (value.trim().isEmpty) {
      _load();
    } else {
      debounce = Timer(const Duration(milliseconds: 350), _load);
    }
  }

  Future<void> _load({bool refresh = false}) async {
    debounce?.cancel();
    final current = ++generation;
    final backend = widget.state.backend;
    final id = widget.categoryId;
    final query = input.text.trim();
    setState(() {
      loading = true;
      error = null;
      if (!refresh) topics = [];
    });
    try {
      if (categories.isEmpty || refresh) {
        final list = await backend.categories();
        if (!mounted || current != generation) return;
        categories = list;
      }
      final result = query.isEmpty
          ? backend is DiscourseBackend
                ? await backend.topics(
                    categoryId: id,
                    sort: widget.state.sort,
                    audience: widget.state.audience,
                  )
                : await backend.topics(categoryId: id)
          : await backend.search(query);
      if (!mounted || current != generation) return;
      setState(() {
        topics = result.where((t) => id == null || t.categoryId == id).toList();
        loading = false;
      });
    } catch (e) {
      if (mounted && current == generation) {
        setState(() {
          error = e;
          loading = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final visible = topics
        .where(
          (t) =>
              t.visibleFor(widget.state.audience) &&
              (selectedTag == null || t.tags.contains(selectedTag)) &&
              (!savedOnly || widget.state.bookmarks.containsKey(t.id)),
        )
        .toList();
    const sorts = {
      'active': '最新回复',
      'newest': '最新发布',
      'likes': '最多点赞',
      'views': '最多浏览',
    };
    visible.sort((a, b) {
      if (a.isPinned != b.isPinned) return a.isPinned ? -1 : 1;
      return switch (widget.state.sort) {
        'newest' => b.createdAt.compareTo(a.createdAt),
        'likes' => b.likeCount.compareTo(a.likeCount),
        'views' => b.viewCount.compareTo(a.viewCount),
        _ => b.lastPostedAt.compareTo(a.lastPostedAt),
      };
    });
    final cs = Theme.of(context).colorScheme;
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 860),
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
              child: TextField(
                controller: input,
                textInputAction: TextInputAction.search,
                onChanged: _search,
                onSubmitted: (_) => _load(),
                decoration: InputDecoration(
                  hintText: '搜索话题',
                  filled: true,
                  fillColor: cs.surfaceContainer,
                  border: OutlineInputBorder(
                    borderSide: BorderSide.none,
                    borderRadius: BorderRadius.circular(18),
                  ),
                  prefixIcon: const Icon(Icons.search),

                  suffixIcon: input.text.isEmpty
                      ? null
                      : IconButton(
                          tooltip: '清空搜索',
                          icon: const Icon(Icons.close),
                          onPressed: () {
                            input.clear();
                            _search('');
                          },
                        ),
                ),
              ),
            ),
            Expanded(
              child: RefreshIndicator(
                onRefresh: () => _load(refresh: true),
                child: ListView(
                  keyboardDismissBehavior:
                      ScrollViewKeyboardDismissBehavior.onDrag,
                  physics: const AlwaysScrollableScrollPhysics(),
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: SingleChildScrollView(
                            scrollDirection: Axis.horizontal,
                            child: Row(
                              children: [
                                for (final e in sorts.entries)
                                  InkWell(
                                    onTap: () {
                                      if (widget.state.sort == e.key) return;
                                      widget.state.sort = e.key;
                                      _load();
                                    },
                                    child: Container(
                                      padding: const EdgeInsets.fromLTRB(
                                        4,
                                        10,
                                        4,
                                        7,
                                      ),
                                      margin: const EdgeInsets.only(right: 14),
                                      decoration: BoxDecoration(
                                        border: Border(
                                          bottom: BorderSide(
                                            color: widget.state.sort == e.key
                                                ? cs.primary
                                                : Colors.transparent,
                                            width: 3,
                                          ),
                                        ),
                                      ),
                                      child: Text(
                                        e.value,
                                        style: TextStyle(
                                          fontSize: 15,
                                          fontWeight: widget.state.sort == e.key
                                              ? FontWeight.w800
                                              : FontWeight.w500,
                                          color: widget.state.sort == e.key
                                              ? cs.primary
                                              : cs.onSurfaceVariant,
                                        ),
                                      ),
                                    ),
                                  ),
                              ],
                            ),
                          ),
                        ),
                        if (widget.state.backend case DiscourseBackend backend)
                          IconButton.filled(
                            tooltip: '发布话题',
                            icon: const Icon(Icons.edit_outlined, size: 20),
                            onPressed: categories.isEmpty
                                ? null
                                : () => compose(backend),
                          ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    _CategoryFilter(
                      categories: categories,
                      selected: widget.categoryId,
                      onSelected: widget.onCategoryChanged,
                    ),
                    Row(
                      children: [
                        PopupMenuButton<String>(
                          tooltip: '角色筛选',
                          initialValue: widget.state.audience,
                          onSelected: (v) {
                            widget.state.audience = v;
                            _load();
                          },
                          itemBuilder: (_) => [
                            for (final e in {'all': '全部视角', ...roles}.entries)
                              PopupMenuItem(value: e.key, child: Text(e.value)),
                          ],
                          child: Padding(
                            padding: const EdgeInsets.symmetric(vertical: 12),
                            child: Row(
                              children: [
                                Icon(Icons.tune, size: 18, color: cs.primary),
                                const SizedBox(width: 4),
                                Text(
                                  roles[widget.state.audience] ?? '全部视角',
                                  style: TextStyle(color: cs.primary),
                                ),
                                const Icon(Icons.expand_more, size: 16),
                              ],
                            ),
                          ),
                        ),
                        Expanded(
                          child: Text(
                            '  ${visible.length} 篇',
                            overflow: TextOverflow.ellipsis,
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                        ),
                        IconButton(
                          tooltip: savedOnly ? '显示全部话题' : '只看收藏',
                          onPressed: () =>
                              setState(() => savedOnly = !savedOnly),
                          icon: Icon(
                            savedOnly ? Icons.bookmark : Icons.bookmark_border,
                            color: savedOnly ? cs.primary : cs.outline,
                          ),
                        ),
                        IconButton(
                          tooltip: compact ? '展开摘要' : '精简列表',
                          icon: Icon(
                            compact
                                ? Icons.view_agenda_outlined
                                : Icons.view_headline,
                          ),
                          onPressed: () {
                            setState(() => compact = !compact);
                            widget.state.prefs?.setBool('compactFeed', compact);
                          },
                        ),
                      ],
                    ),
                    if (selectedTag != null)
                      Align(
                        alignment: Alignment.centerLeft,
                        child: InputChip(
                          label: Text('#$selectedTag'),
                          onDeleted: () => setState(() => selectedTag = null),
                        ),
                      ),
                    if (loading) const LinearProgressIndicator(),
                    if (error != null)
                      _Retry(error!, () => _load(refresh: true)),
                    if (!loading && error == null && visible.isEmpty)
                      Padding(
                        padding: const EdgeInsets.all(36),
                        child: Column(
                          children: [
                            Icon(
                              Icons.manage_search_rounded,
                              size: 44,
                              color: cs.outline,
                            ),
                            Text(savedOnly ? '当前筛选下没有收藏' : '没有匹配的话题，试试其他关键词'),
                            TextButton(
                              onPressed: resetFilters,
                              child: const Text('清除所有筛选'),
                            ),
                          ],
                        ),
                      ),
                    for (final topic in visible) ...[
                      TopicCard(
                        key: ValueKey(topic.id),
                        saved: widget.state.bookmarks.containsKey(topic.id),
                        read: widget.state.recent.containsKey(topic.id),
                        baseUrl: widget.state.mediaBase,
                        compact: compact,
                        onTag: (tag) => setState(() => selectedTag = tag),
                        onSave: () => setState(
                          () => widget.state.toggleSaved(topic.id, topic.title),
                        ),
                        topic: topic,
                        category:
                            categories
                                .where((c) => c.id == topic.categoryId)
                                .firstOrNull ??
                            const ForumCategory(
                              id: 0,
                              name: '其他',
                              slug: '',
                              description: '',
                              color: 0xff0e6f6b,
                              topicCount: 0,
                            ),
                        onTap: () => Navigator.push(
                          context,
                          MaterialPageRoute(
                            builder: (_) => ThreadPage(
                              state: widget.state,
                              topicId: topic.id,
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(height: 10),
                    ],
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Retry extends StatelessWidget {
  const _Retry(this.error, this.retry);
  final Object error;
  final VoidCallback retry;
  @override
  Widget build(BuildContext context) => Center(
    child: Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            error is FormatException &&
                    (error as FormatException).source == null
                ? (error as FormatException).message
                : '加载失败，请检查网络或服务状态',
          ),
          TextButton.icon(
            onPressed: retry,
            icon: const Icon(Icons.refresh),
            label: const Text('重试'),
          ),
        ],
      ),
    ),
  );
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
          for (final c in categories)
            _chip(context, label: c.name, value: c.id),
        ],
      ),
    );
  }

  Widget _chip(
    BuildContext context, {
    required String label,
    required int? value,
  }) {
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

/// 话题详情：楼层阅读。
class ThreadPage extends StatefulWidget {
  const ThreadPage({super.key, required this.state, required this.topicId});

  final AppState state;
  final int topicId;

  @override
  State<ThreadPage> createState() => _ThreadPageState();
}

class _ThreadPageState extends State<ThreadPage> {
  final liking = <int>{};
  final counts = <int, int>{};
  final liked = <int, bool>{};
  bool onlyAuthor = false, descending = false;
  String plain(String body) => previewText(body);
  int? anchor;
  int revision = 0;
  void jump(int? number) {
    setState(() {
      anchor = number;
      revision++;
      if (number != null) {
        searching = false;
        query = '';
        onlyAuthor = false;
      }
    });
  }

  Future<void> chooseFloor(List<ForumPost> posts) async {
    final result = await showModalBottomSheet<int>(
      context: context,
      showDragHandle: true,
      useSafeArea: true,
      builder: (ctx) => SafeArea(
        child: Column(
          children: [
            Text('跳转楼层', style: Theme.of(ctx).textTheme.titleLarge),
            Expanded(
              child: ListView.builder(
                itemCount: posts.length,
                itemBuilder: (_, i) {
                  final p = posts[i];
                  return ListTile(
                    leading: Text('#${p.postNumber}'),
                    title: Text(p.author.anonymousName),
                    subtitle: Text(
                      plain(p.body).isEmpty ? '图片' : plain(p.body),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    onTap: () => Navigator.pop(ctx, p.postNumber),
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
    if (mounted && result != null) jump(result);
  }

  Future<void> follow(String? href) async {
    final uri = Uri.tryParse(href ?? '');
    if (uri == null ||
        !['http', 'https'].contains(uri.scheme) ||
        uri.host.isEmpty ||
        uri.userInfo.isNotEmpty) {
      message(context, '暂不支持此链接');
      return;
    }
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('在浏览器中打开？'),
        scrollable: true,
        content: SelectableText(uri.toString()),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('取消'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('打开'),
          ),
        ],
      ),
    );
    if (ok == true && mounted) {
      await attempt(context, () async {
        if (!await launchUrl(uri, mode: LaunchMode.externalApplication)) {
          throw const FormatException('无法打开链接');
        }
      });
    }
  }

  Future<void> like(DiscourseBackend api, ForumPost post) async {
    if (!liking.add(post.id)) return;
    await attempt(context, () async {
      final data = await api.submit('posts/${post.id}/like', {});
      if (mounted) {
        setState(() {
          counts[post.id] = data['like_count'] as int;
          liked[post.id] = data['liked'] == true;
        });
      }
    });
    liking.remove(post.id);
  }

  Future<void> reply(DiscourseBackend api, [ForumPost? target]) async {
    final floor = target?.postNumber;
    final draftId = 'reply:${widget.topicId}:${floor ?? 0}';
    final v = await fields(
      context,
      floor == null ? '回复话题' : '回复 #$floor',
      ['正文'],
      initial: widget.state.draft(draftId) ?? [],
      onDraft: (v) => widget.state.saveDraft(draftId, v),
      hint: target == null
          ? '草稿自动保存在本机'
          : '回复 ${target.author.anonymousName} · ${excerpt(plain(target.body))}',
      submit: '发送',
      send: (v) async {
        await api.submit('t/${widget.topicId}/posts', {
          'raw': v.first,
          'reply_to_post_number': ?floor,
        });
      },
    );
    if (v != null && mounted) {
      widget.state.saveDraft(draftId, null);
      setState(() {
        onlyAuthor = false;
        descending = true;
        searching = false;
        query = '';
        anchor = null;
        revision++;
        _future = api.thread(widget.topicId);
      });
    }
  }

  String excerpt(String text) =>
      text.characters.length > 65 ? '${text.characters.take(65)}…' : text;
  String query = '';
  bool searching = false;
  late double size = widget.state.prefs?.getDouble('readingSize') ?? 15;
  Future<ForumThread> loadThread() async {
    final key = widget.state.historyKey;
    final thread = await widget.state.backend.thread(widget.topicId);
    if (mounted && key == widget.state.historyKey) {
      widget.state.visit(thread.topic.id, thread.topic.title);
    }
    return thread;
  }

  late Future<ForumThread> _future = loadThread();

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('话题详情'),
        bottom: searching
            ? PreferredSize(
                preferredSize: const Size.fromHeight(60),
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 16,
                    vertical: 4,
                  ),
                  child: TextField(
                    autofocus: true,
                    onChanged: (v) =>
                        setState(() => query = v.trim().toLowerCase()),
                    decoration: const InputDecoration(
                      hintText: '搜正文、匿名号或 #楼层',
                      prefixIcon: Icon(Icons.search),
                    ),
                  ),
                ),
              )
            : null,
        actions: [
          IconButton(
            tooltip: searching ? '关闭楼内搜索' : '楼内搜索',
            icon: Icon(searching ? Icons.close : Icons.search),
            onPressed: () => setState(() {
              searching = !searching;
              anchor = null;
              revision++;
              query = '';
            }),
          ),
          PopupMenuButton<double>(
            tooltip: '阅读字号',
            icon: const Icon(Icons.text_fields),
            initialValue: size,
            onSelected: (v) {
              setState(() => size = v);
              widget.state.prefs?.setDouble('readingSize', v);
            },
            itemBuilder: (_) => [
              for (final s in [14.0, 15.0, 17.0, 20.0])
                PopupMenuItem(
                  value: s,
                  child: Text('正文 ${s.toInt()}', style: TextStyle(fontSize: s)),
                ),
            ],
          ),
          FutureBuilder<ForumThread>(
            future: _future,
            builder: (context, s) {
              if (!s.hasData) return const SizedBox.shrink();
              final topic = s.data!.topic;
              final saved = widget.state.bookmarks.containsKey(topic.id);
              return IconButton(
                tooltip: saved ? '取消收藏' : '收藏话题',
                icon: Icon(saved ? Icons.bookmark : Icons.bookmark_outline),
                onPressed: () {
                  setState(
                    () => widget.state.toggleSaved(topic.id, topic.title),
                  );
                  message(context, saved ? '已取消收藏' : '已加入我的收藏');
                },
              );
            },
          ),
          if (widget.state.backend case DiscourseBackend api)
            IconButton(
              tooltip: '复制分享链接',
              icon: const Icon(Icons.ios_share),
              onPressed: () async {
                await Clipboard.setData(
                  ClipboardData(
                    text:
                        '${Uri.parse(api.baseUrl).origin}/#/t/${widget.topicId}',
                  ),
                );
                if (context.mounted) message(context, '已复制话题链接');
              },
            ),
        ],
      ),
      body: FutureBuilder<ForumThread>(
        future: _future,
        builder: (context, snapshot) {
          if (snapshot.connectionState != ConnectionState.done) {
            return const Center(child: CircularProgressIndicator());
          }
          if (snapshot.hasError) {
            return _Retry(
              snapshot.error!,
              () => setState(() => _future = loadThread()),
            );
          }
          final thread = snapshot.data!;
          final op = thread.posts.firstOrNull?.author.anonymousName;
          final byFloor = {for (final x in thread.posts) x.postNumber: x};
          final replies = thread.posts
              .skip(1)
              .where((x) => !onlyAuthor || x.author.anonymousName == op)
              .toList();
          final display =
              [
                    ...thread.posts.take(1),
                    ...descending ? replies.reversed : replies,
                  ]
                  .where(
                    (p) => query.startsWith('#')
                        ? '#${p.postNumber}' == query
                        : '${p.author.anonymousName} ${plain(p.body)}'
                              .toLowerCase()
                              .contains(query),
                  )
                  .toList();
          final scheme = Theme.of(context).colorScheme;
          final baseUrl = widget.state.mediaBase;
          return ReadingView(
            key: ValueKey((revision, query, onlyAuthor, descending)),
            anchor: anchor,
            floors: display.map((p) => p.postNumber).toList(),
            onTop: () => jump(null),
            onRefresh: () async {
              try {
                final updated = await loadThread();
                if (mounted) {
                  setState(() {
                    counts.clear();
                    liked.clear();
                    _future = Future.value(updated);
                  });
                }
              } catch (_) {
                if (context.mounted) message(context, '刷新失败，已保留当前内容');
              }
            },
            header: Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      if (thread.topic.isPinned)
                        const Icon(Icons.push_pin_rounded, size: 18),
                      if (thread.topic.isLocked)
                        const Icon(Icons.lock_outline, size: 18),
                      for (final tag in thread.topic.tags)
                        Text(
                          '#$tag',
                          style: TextStyle(
                            color: scheme.primary,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    thread.topic.title,
                    style: const TextStyle(
                      fontSize: 22,
                      fontWeight: FontWeight.w700,
                      height: 1.3,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    '${op ?? thread.topic.author.anonymousName} · ${formatRelative(thread.topic.createdAt)} · ${thread.topic.viewCount} 浏览',
                    style: TextStyle(
                      fontSize: 12.5,
                      color: scheme.onSurfaceVariant,
                    ),
                  ),
                  const SizedBox(height: 16),
                  Wrap(
                    spacing: 4,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      if (thread.posts.isNotEmpty)
                        TextButton.icon(
                          onPressed: () => chooseFloor(thread.posts),
                          icon: const Icon(Icons.layers_outlined),
                          label: Text('楼层 · ${thread.posts.length}'),
                        ),
                      if (widget.state.backend case DiscourseBackend api) ...[
                        FilledButton.tonalIcon(
                          onPressed: thread.topic.isLocked
                              ? null
                              : () => reply(api),
                          icon: const Icon(Icons.reply),
                          label: Text(thread.topic.isLocked ? '话题已锁定' : '匿名回复'),
                        ),
                        TextButton(
                          onPressed: () =>
                              flag(context, api, 'topic', widget.topicId),
                          child: const Text('举报话题'),
                        ),
                      ] else
                        const Text('离线演示 · 仅供阅读'),
                    ],
                  ),
                  const SizedBox(height: 12),
                  if (query.isNotEmpty)
                    Text(
                      display.isEmpty ? '未找到匹配楼层' : '匹配 ${display.length} 层',
                    ),
                  if (thread.posts.isEmpty) const Text('暂无楼层'),
                ],
              ),
            ),
            buildFloor: (index) {
              final post = display[index];
              final body = withoutForumImages(post.body);
              final images = forumImages(post.body, baseUrl: baseUrl);
              return Padding(
                key: ValueKey(post.id),
                padding: const EdgeInsets.symmetric(horizontal: 14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Card(
                      color: anchor == post.postNumber
                          ? scheme.primaryContainer.withValues(alpha: .42)
                          : null,
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Wrap(
                              crossAxisAlignment: WrapCrossAlignment.center,
                              spacing: 6,
                              runSpacing: 4,
                              children: [
                                Text(
                                  '#${post.postNumber}',
                                  style: TextStyle(
                                    fontSize: 13,
                                    fontWeight: FontWeight.w700,
                                    color: scheme.primary,
                                  ),
                                ),

                                Text(
                                  '${post.author.anonymousName}${post.author.anonymousName == op ? " · 楼主" : ""}',
                                  style: const TextStyle(
                                    fontSize: 13.5,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                                if (post.author.anonymousName ==
                                    widget.state.session?.anonymousName)
                                  Text(
                                    '我',
                                    style: TextStyle(
                                      color: scheme.primary,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                if (post.author.badge != null)
                                  Padding(
                                    padding: const EdgeInsets.only(left: 6),
                                    child: Text(
                                      post.author.badge!,
                                      style: TextStyle(
                                        fontSize: 12,
                                        color: scheme.secondary,
                                      ),
                                    ),
                                  ),

                                Text(
                                  formatRelative(post.createdAt),
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: scheme.onSurfaceVariant,
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 8),
                            if (byFloor[post.replyTo] case final quoted?)
                              InkWell(
                                onTap: () => jump(quoted.postNumber),
                                child: Container(
                                  width: double.infinity,
                                  margin: const EdgeInsets.only(bottom: 10),
                                  padding: const EdgeInsets.all(10),
                                  decoration: BoxDecoration(
                                    color: scheme.surfaceContainerHighest,
                                    borderRadius: BorderRadius.circular(10),
                                  ),
                                  child: Text(
                                    '回复 #${quoted.postNumber} · ${quoted.author.anonymousName}\n${excerpt(plain(quoted.body))}',
                                    maxLines: 3,
                                    overflow: TextOverflow.ellipsis,
                                    style: Theme.of(context)
                                        .textTheme
                                        .bodySmall,
                                  ),
                                ),
                              ),
                            if (body.isNotEmpty)
                              SelectionArea(
                                child:
                                    body.contains(
                                      RegExp(
                                        r'[*#_~>`\[]|^[-+] ',
                                        multiLine: true,
                                      ),
                                    )
                                    ? MarkdownBody(
                                        data: body,
                                        softLineBreak: true,
                                        imageBuilder: (_, _, alt) =>
                                            Text(alt ?? '图片'),
                                        onTapLink: (_, url, _) => follow(url),
                                        styleSheet: MarkdownStyleSheet(
                                          p: TextStyle(
                                            fontSize: size,
                                            height: 1.7,
                                            color: scheme.onSurface,
                                          ),
                                          blockSpacing: 12,
                                        ),
                                      )
                                    : Text(
                                        plain(body),
                                        style: TextStyle(
                                          fontSize: size,
                                          height: 1.7,
                                        ),
                                      ),
                              ),
                            if (images.isNotEmpty)
                              Padding(
                                padding: const EdgeInsets.only(top: 10),
                                child: ForumMedia(
                                  images: images,
                                  baseUrl: baseUrl,
                                ),
                              ),
                            if (body.isEmpty && images.isEmpty)
                              const Text('图片地址不可用'),
                            const SizedBox(height: 8),
                            if (widget.state.backend case DiscourseBackend api)
                              Wrap(
                                children: [
                                  IconButton(
                                    tooltip: '举报楼层',
                                    onPressed: () =>
                                        flag(context, api, 'post', post.id),
                                    icon: const Icon(Icons.flag_outlined),
                                  ),
                                  if (!thread.topic.isLocked)
                                    IconButton(
                                      tooltip: '回复楼层',
                                      onPressed: () => reply(api, post),
                                      icon: const Icon(Icons.reply),
                                    ),
                                  TextButton.icon(
                                    onPressed: () => like(api, post),
                                    icon: Icon(
                                      (liked[post.id] ?? post.liked)
                                          ? Icons.favorite
                                          : Icons.favorite_border,
                                    ),
                                    label: Text(
                                      '${counts[post.id] ?? post.likeCount}',
                                    ),
                                  ),
                                ],
                              )
                            else
                              Text('赞 ${post.likeCount}'),
                          ],
                        ),
                      ),
                    ),
                    if (post == display.first && query.isEmpty) ...[
                      const SizedBox(height: 12),
                      Wrap(
                        spacing: 8,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Text(
                            '回复 ${replies.length}',
                            style: Theme.of(context).textTheme.titleSmall,
                          ),
                          FilterChip(
                            label: const Text('只看楼主'),
                            selected: onlyAuthor,
                            onSelected: (v) => setState(() => onlyAuthor = v),
                          ),
                          ActionChip(
                            avatar: Icon(
                              descending
                                  ? Icons.arrow_downward
                                  : Icons.arrow_upward,
                              size: 16,
                            ),
                            label: Text(descending ? '倒序' : '正序'),
                            onPressed: () =>
                                setState(() => descending = !descending),
                          ),
                        ],
                      ),
                      if (replies.isEmpty)
                        Padding(
                          padding: const EdgeInsets.all(16),
                          child: Text(onlyAuthor ? '楼主暂未补充回复' : '还没有回复'),
                        ),
                    ],
                    const SizedBox(height: 10),
                  ],
                ),
              );
            },
          );
        },
      ),
    );
  }
}

/// 版块导览。
class CategoriesPage extends StatefulWidget {
  const CategoriesPage({
    super.key,
    required this.state,
    required this.onSelect,
  });

  final AppState state;
  final ValueChanged<int> onSelect;

  @override
  State<CategoriesPage> createState() => _CategoriesPageState();
}

class _CategoriesPageState extends State<CategoriesPage> {
  late Future<List<ForumCategory>> _future = widget.state.backend.categories();

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<List<ForumCategory>>(
      future: _future,
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return const Center(child: CircularProgressIndicator());
        }
        if (snapshot.hasError) {
          return _Retry(
            snapshot.error!,
            () => setState(() => _future = widget.state.backend.categories()),
          );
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
                              style: const TextStyle(
                                fontSize: 15.5,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              c.description,
                              style: TextStyle(
                                fontSize: 13,
                                color: Theme.of(context)
                                    .colorScheme
                                    .onSurfaceVariant,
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
  late Future<List<ForumNotification>> _future = widget.state.backend
      .notifications();

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<List<ForumNotification>>(
      future: _future,
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return const Center(child: CircularProgressIndicator());
        }
        if (snapshot.hasError) {
          return _Retry(
            snapshot.error!,
            () =>
                setState(() => _future = widget.state.backend.notifications()),
          );
        }
        final items = snapshot.data!;
        if (items.isEmpty) return const Center(child: Text('暂无消息'));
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
                onTap: n.topicId <= 0
                    ? null
                    : () => Navigator.push(
                        context,
                        MaterialPageRoute(
                          builder: (_) => ThreadPage(
                            state: widget.state,
                            topicId: n.topicId,
                          ),
                        ),
                      ),
                leading: CircleAvatar(
                  backgroundColor: Theme.of(context)
                      .colorScheme
                      .primaryContainer,
                  child: Icon(icon, size: 20),
                ),
                title: Text(
                  n.excerpt,
                  style: const TextStyle(fontSize: 14, height: 1.45),
                ),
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
                        state.session?.anonymousName ??
                            (state.isDemo ? '砚湖-4821' : '访客'),
                        style: const TextStyle(
                          fontSize: 17,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        state.session != null ? '已通过准入验证 · 匿名身份' : '登录后使用匿名身份',
                        style: const TextStyle(fontSize: 12.5),
                      ),
                    ],
                  ),
                ),
                Chip(label: Text(state.isDemo ? '演示模式' : '公网模式')),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        if (state.backend case DiscourseBackend source) _Health(source),
        Card(
          child: ExpansionTile(
            leading: const Icon(Icons.history),
            title: const Text('最近浏览'),
            subtitle: Text('本机保留最近 40 篇 · 已浏览 ${state.recent.length} 篇'),
            children: [
              for (final e in state.recent.entries.toList().reversed)
                ListTile(
                  title: Text(
                    e.value,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                  onTap: () => Navigator.push(
                    context,
                    MaterialPageRoute(
                      builder: (_) => ThreadPage(state: state, topicId: e.key),
                    ),
                  ),
                ),
              if (state.recent.isNotEmpty)
                TextButton(
                  onPressed: state.clearRecent,
                  child: const Text('清空浏览记录'),
                ),
            ],
          ),
        ),
        Card(
          child: ListTile(
            leading: const Icon(Icons.bookmarks_outlined),
            title: const Text('我的收藏'),
            trailing: Text('${state.bookmarks.length} 篇'),
            onTap: () => Navigator.push(
              context,
              MaterialPageRoute(
                builder: (_) => Scaffold(
                  appBar: AppBar(title: const Text('我的收藏')),
                  body: ListenableBuilder(
                    listenable: state,
                    builder: (context, _) => state.bookmarks.isEmpty
                        ? const Center(child: Text('收藏的话题会显示在这里'))
                        : ListView(
                            children: [
                              for (final e
                                  in state.bookmarks.entries.toList().reversed)
                                ListTile(
                                  title: Text(e.value),
                                  trailing: IconButton(
                                    tooltip: '取消收藏',
                                    icon: const Icon(Icons.bookmark),
                                    onPressed: () =>
                                        state.toggleSaved(e.key, e.value),
                                  ),
                                  onTap: () => Navigator.push(
                                    context,
                                    MaterialPageRoute(
                                      builder: (_) => ThreadPage(
                                        state: state,
                                        topicId: e.key,
                                      ),
                                    ),
                                  ),
                                ),
                            ],
                          ),
                  ),
                ),
              ),
            ),
          ),
        ),

        if (state.session case final session?)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('我的身份 · 自选，未经校方认证'),
                  roleChips(roles, session.role, (role) async {
                    final backend = state.backend;
                    if (backend is! DiscourseBackend) return;
                    await attempt(context, () async {
                      await backend.submit('auth/role', {'role': role});
                      if (state.session == session) {
                        state.setSession(
                          AccessSession(
                            token: session.token,
                            anonymousName: session.anonymousName,
                            role: role,
                          ),
                        );
                      }
                    });
                  }),
                ],
              ),
            ),
          ),

        if (state.session != null)
          ListTile(
            leading: const Icon(Icons.logout),
            title: const Text('退出登录'),
            onTap: () => state.setSession(null),
          ),
        const Card(
          child: Padding(
            padding: EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '谁能使用',
                  style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600),
                ),
                SizedBox(height: 6),
                Text(
                  '仅限成都理工大学在读学生、校友与教职工。\n注册需要校园邮箱（@stu.cdut.edu.cn / @cdut.edu.cn）或有效邀请码，'
                  '社区显示匿名号和自选角色。',
                  style: TextStyle(fontSize: 13.5, height: 1.6),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        if (state.session == null)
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
                  subtitle: SegmentedButton<ThemeMode>(
                    showSelectedIcon: false,
                    segments: const [
                      ButtonSegment(
                        value: ThemeMode.system,
                        label: Text('跟随系统'),
                      ),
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
                  subtitle: Text('不收集学校密码，角色标签由用户自选'),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _Health extends StatefulWidget {
  const _Health(this.backend);
  final DiscourseBackend backend;
  @override
  State<_Health> createState() => _HealthState();
}

class _HealthState extends State<_Health> {
  late Future<String> check = widget.backend.health();
  @override
  Widget build(BuildContext context) => FutureBuilder<String>(
    future: check,
    builder: (context, snapshot) => Card(
      child: ListTile(
        title: Text(
          snapshot.connectionState != ConnectionState.done
              ? '检查连接中…'
              : snapshot.hasError
              ? '服务不可用，请检查网络'
              : '服务正常 · ${snapshot.data}',
        ),
        subtitle: SelectableText(widget.backend.baseUrl),
        trailing: IconButton(
          tooltip: '重新检测',
          icon: const Icon(Icons.refresh),
          onPressed: () => setState(() => check = widget.backend.health()),
        ),
      ),
    ),
  );
}
