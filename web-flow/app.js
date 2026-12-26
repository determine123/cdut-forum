// 成理校内论坛 · 网页端 Flow v0.15（电脑 + 手机自适应，零构建、同源直连）
// 原则：不保存统一身份认证密码；对外仅显示匿名号与角色标签；零 innerHTML 防 XSS。
import { icon, makeAvatar } from './icons.js';
import { renderMarkdown } from './markdown.js';
import { renderCourses, renderCourseDetail, renderHeritage } from './sections.js';
import { renderTools, queueCourseForPlanner } from './tools.js';
import { renderAdmin } from './admin.js';

const CAMPUS_DOMAINS = new Set(['stu.cdut.edu.cn', 'cdut.edu.cn']);
const SESSION_KEY = 'cdut-flow-session';
const THEME_KEY = 'cdut-flow-theme';
const TOPIC_DRAFT_KEY = 'cdut-flow-draft-topic';
const BOOKMARKS_KEY = 'cdut-flow-bookmarks-v1';

const ROLE_OPTIONS = [
  { id: 'undergrad', label: '本科生' },
  { id: 'grad', label: '研究生' },
  { id: 'faculty', label: '教师/教职工' },
  { id: 'alumni', label: '校友' },
];
const ROLE_MAP = Object.fromEntries(ROLE_OPTIONS.map((r) => [r.id, r.label]));

const AUDIENCE_OPTIONS = [
  { id: 'all', label: '全校' },
  { id: 'undergrad', label: '本科' },
  { id: 'grad', label: '研博' },
  { id: 'faculty', label: '教研' },
  { id: 'alumni', label: '校友' },
];

const SORT_OPTIONS = [
  { id: 'active', label: '最新回复' },
  { id: 'newest', label: '最新发布' },
  { id: 'likes', label: '最多点赞' },
  { id: 'views', label: '最多浏览' },
];

const RAIL_ITEMS = [
  { id: 'feed', label: '发现', ico: 'feed', hash: '#/feed' },
  { id: 'categories', label: '版块', ico: 'grid', hash: '#/categories' },
  { id: 'courses', label: '评课选课', ico: 'star', hash: '#/courses' },
  { id: 'heritage', label: '成理传承', ico: 'book', hash: '#/heritage' },
  { id: 'tools', label: '校园工具', ico: 'tools', hash: '#/tools' },
  { id: 'notifications', label: '消息', ico: 'bell', hash: '#/notifications' },
  { id: 'profile', label: '我的', ico: 'user', hash: '#/profile' },
];

const MOBILE_TABS = [
  { id: 'feed', label: '发现', ico: 'feed', hash: '#/feed' },
  { id: 'courses', label: '评课', ico: 'star', hash: '#/courses' },
  { id: 'heritage', label: '传承', ico: 'book', hash: '#/heritage' },
  { id: 'tools', label: '工具', ico: 'tools', hash: '#/tools' },
  { id: 'profile', label: '我的', ico: 'user', hash: '#/profile' },
];

const DEMO_CATEGORIES = [
  { id: 1, name: '校园生活', slug: 'campus-life', description: '食堂、宿舍、图书馆与那些说不完的成理日常', color: '#B42318', topic_count: 42 },
  { id: 2, name: '地学与自然', slug: 'geo-nature', description: '马门溪龙、地质锤、成都自然博物馆', color: '#1F6B4A', topic_count: 28 },
  { id: 3, name: '科研与竞赛', slug: 'research', description: '大创、ACM、数学建模、研博学术与课题组交流', color: '#2563EB', topic_count: 35 },
  { id: 4, name: '社团与活动', slug: 'clubs', description: '社团招新、校园活动与志愿招募', color: '#7C3AED', topic_count: 19 },
  { id: 5, name: '求职与升学', slug: 'career', description: '实习、保研、考研、申博与学长学姐经验帖', color: '#0F766E', topic_count: 31 },
  { id: 6, name: '吐槽树洞', slug: 'tree-hole', description: '匿名说说心里话，保持友善与善意', color: '#9A3412', topic_count: 24 },
];

const DEMO_TOPICS = [
  { id: 101, title: '成理 70 周年校庆有什么你想去的活动？', category_id: 1, audience: 'all', author_role: 'undergrad', last_poster_username: '砚湖-4821', created_at: '2026-12-24T09:30:00Z', last_posted_at: '2026-12-25T08:12:00Z', reply_count: 12, views: 486, like_count: 38, pinned: true, tags: ['校庆', '活动'], excerpt: '七秩风华，攀登致远。校庆周的活动安排出来了，大家最期待哪一场？' },
  { id: 102, title: '成都自然博物馆的合川马门溪龙，第一次去看真的震撼', category_id: 2, audience: 'all', author_role: 'undergrad', last_poster_username: '地质锤-1024', created_at: '2026-12-23T14:05:00Z', last_posted_at: '2026-12-24T21:40:00Z', reply_count: 8, views: 312, like_count: 45, pinned: false, tags: ['博物馆', '恐龙'], excerpt: '世界上知名度最高的中国恐龙就在我们学校，周末带同学去了自然博物馆。' },
];

const DEMO_POSTS = {
  101: [
    { id: 201, post_number: 1, username: '砚湖-4821', author_role: 'undergrad', created_at: '2026-12-24T09:30:00Z', cooked: '校庆周活动安排出来了，最想去看校史馆开馆和新书发布会。\n\n大家都准备参加哪些？', like_count: 18 },
  ],
};

const DEMO_NOTIFS = [
  { id: 301, notification_type: 2, topic_id: 101, data: { display_username: '地质锤-1024', topic_title: '成理 70 周年校庆有什么你想去的活动？', original_post_excerpt: '回复了你的话题' }, created_at: '2026-12-25T08:12:00Z', read: false },
];

const queryApi = new URLSearchParams(window.location.search).get('api');
const API_BASE = queryApi ? queryApi.replace(/\/+$/, '') : '';

const state = {
  tab: 'feed',
  topicId: null,
  courseId: null,
  categoryId: null,
  audience: 'all',
  sort: 'active',
  query: '',
  categories: [],
  topics: [],
  notifications: [],
  unreadCount: 0,
  siteCounts: null,
  demoMode: window.location.protocol === 'file:',
  session: loadSession(),
  theme: loadTheme(),
  bookmarks: loadBookmarks(),
  replyTarget: null,
  threadOpOnly: false,
  threadDesc: false,
};

const els = {
  view: document.getElementById('view'),
  railNav: document.getElementById('railNav'),
  tabbar: document.getElementById('tabbar'),
  sideCats: document.getElementById('sideCats'),
  sideStats: document.getElementById('sideStats'),
  sideLoginBtn: document.getElementById('sideLoginBtn'),
  railComposeBtn: document.getElementById('railComposeBtn'),
  topbarComposeBtn: document.getElementById('topbarComposeBtn'),
  notifBtn: document.getElementById('notifBtn'),
  topbarTitle: document.getElementById('topbarTitle'),
  topbarLogo: document.getElementById('topbarLogo'),
  backBtn: document.getElementById('backBtn'),
  modeBadge: document.getElementById('modeBadge'),
  refreshBtn: document.getElementById('refreshBtn'),
  themeBtn: document.getElementById('themeBtn'),
  railThemeBtn: document.getElementById('railThemeBtn'),
  modalBackdrop: document.getElementById('modalBackdrop'),
  modalTitle: document.getElementById('modalTitle'),
  modalBody: document.getElementById('modalBody'),
  modalClose: document.getElementById('modalClose'),
  toast: document.getElementById('toast'),
};

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.setAttribute('style', v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.token === 'string' && parsed.anonymousName) {
      return {
        token: parsed.token,
        anonymousName: parsed.anonymousName,
        role: parsed.role || 'undergrad',
        roleLabel: ROLE_MAP[parsed.role] || parsed.roleLabel || '本科生',
      };
    }
  } catch {}
  return null;
}

function saveSession(session) {
  state.session = session
    ? {
        token: session.token,
        anonymousName: session.anonymousName,
        role: session.role || 'undergrad',
        roleLabel: ROLE_MAP[session.role] || session.roleLabel || '本科生',
      }
    : null;
  try {
    if (state.session) localStorage.setItem(SESSION_KEY, JSON.stringify(state.session));
    else localStorage.removeItem(SESSION_KEY);
  } catch {}
  syncChrome();
}

function loadBookmarks() {
  try {
    const arr = JSON.parse(localStorage.getItem(BOOKMARKS_KEY) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function toggleBookmark(topic) {
  const idx = state.bookmarks.findIndex((b) => b.id === topic.id);
  let saved;
  if (idx === -1) {
    state.bookmarks.unshift({ id: topic.id, title: topic.title, savedAt: new Date().toISOString() });
    saved = true;
  } else {
    state.bookmarks.splice(idx, 1);
    saved = false;
  }
  try { localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(state.bookmarks.slice(0, 100))); } catch {}
  return saved;
}

function isBookmarked(topicId) {
  return state.bookmarks.some((b) => b.id === topicId);
}

function loadTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {}
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  try { localStorage.setItem(THEME_KEY, theme); } catch {}
  els.themeBtn.replaceChildren(icon(theme === 'dark' ? 'sun' : 'moon', 18));
  els.railThemeBtn.replaceChildren(
    icon(theme === 'dark' ? 'sun' : 'moon', 15),
    document.createTextNode(theme === 'dark' ? '切换浅色外观' : '切换深色外观'),
  );
}

let toastTimer;
function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { els.toast.hidden = true; }, 2400);
}

function copyText(text, okMsg = '已复制到剪贴板') {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => showToast(okMsg)).catch(() => showToast('复制失败，请手动复制'));
  } else {
    showToast('当前浏览器不支持一键复制');
  }
}

function isCampusEmail(email) {
  const parts = String(email || '').trim().toLowerCase().split('@');
  return parts.length === 2 && CAMPUS_DOMAINS.has(parts[1]);
}

function formatRelative(iso) {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '';
  const diffSec = Math.floor((Date.now() - t) / 1000);
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  if (diffSec < 86400 * 30) return `${Math.floor(diffSec / 86400)} 天前`;
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function safeColor(raw) {
  return /^#[0-9a-fA-F]{3,8}$/.test(String(raw || '')) ? raw : '#0E6F6B';
}

function authHeaders(extra = {}) {
  const headers = { Accept: 'application/json', ...extra };
  if (state.session?.token) headers.Authorization = `Bearer ${state.session.token}`;
  return headers;
}

async function apiGet(path) {
  if (window.location.protocol === 'file:') throw new Error('offline');
  const res = await fetch(`${API_BASE}${path}`, { headers: authHeaders(), cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  state.demoMode = false;
  return res.json();
}

async function apiPost(path, payload) {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload || {}),
  });
  let data = {};
  try { data = await res.json(); } catch {}
  if (res.status === 401 && state.session) saveSession(null);
  if (!res.ok) {
    const err = new Error(data.error || `请求失败（HTTP ${res.status}）`);
    err.status = res.status;
    throw err;
  }
  return data;
}

async function bootstrapMeta() {
  if (window.location.protocol === 'file:') return;
  try {
    const [health, notifs] = await Promise.all([
      apiGet('/api/v1/health').catch(() => null),
      apiGet('/notifications.json?recent=true').catch(() => null),
    ]);
    if (health && health.counts) {
      state.siteCounts = health.counts;
      renderSideStats();
    }
    if (notifs && Array.isArray(notifs.notifications)) {
      state.notifications = notifs.notifications;
      state.unreadCount = notifs.notifications.filter((n) => !n.read).length;
      syncChrome();
    }
  } catch {}
}

async function verifyStoredSession() {
  if (!state.session || window.location.protocol === 'file:') return;
  try {
    const data = await apiGet('/auth/me');
    if (data && data.authenticated === false) {
      saveSession(null);
      showToast('登录态已过期，请重新登录');
    } else if (data && data.authenticated) {
      saveSession({
        token: state.session.token,
        anonymousName: data.anonymousName || state.session.anonymousName,
        role: data.role || state.session.role,
        roleLabel: data.roleLabel || state.session.roleLabel,
      });
    }
  } catch {}
}

function skeletonList(count = 3) {
  return Array.from({ length: count }, () => h('div', { class: 'card skeleton-card' },
    h('div', { class: 'sk-line w-40' }),
    h('div', { class: 'sk-line w-85' }),
    h('div', { class: 'sk-line w-65' }),
  ));
}

async function loadCategories() {
  try {
    const json = await apiGet('/categories.json');
    state.categories = json?.category_list?.categories || [];
  } catch {
    state.demoMode = true;
    state.categories = DEMO_CATEGORIES;
  }
  renderSideCats();
  syncChrome();
}

let feedRevision = 0;
let feedUnavailable = false;
async function loadTopics() {
  const revision = ++feedRevision;
  feedUnavailable = false;
  try {
    if (state.query.trim()) {
      const json = await apiGet(`/search.json?q=${encodeURIComponent(state.query.trim())}`);
      if (revision !== feedRevision) return;
      state.topics = (json?.topics || []).filter(t =>
        (!state.categoryId || state.categoryId === t.category_id) &&
        (state.audience === 'all' || !t.audience || t.audience === 'all' || t.audience === state.audience));
      const by = { active: 'last_posted_at', newest: 'created_at', likes: 'like_count', views: 'views' }[state.sort];
      state.topics.sort((a,b) => ['likes', 'views'].includes(state.sort)
        ? (b[by] || 0) - (a[by] || 0) : Date.parse(b[by] || b.created_at) - Date.parse(a[by] || a.created_at));
    } else {
      const params = new URLSearchParams();
      if (state.audience !== 'all') params.set('audience', state.audience);
      if (state.sort !== 'active') params.set('sort', state.sort);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const path = state.categoryId ? `/c/${state.categoryId}/l/latest.json${qs}` : `/latest.json${qs}`;
      const json = await apiGet(path);
      if (revision !== feedRevision) return;
      state.topics = json?.topic_list?.topics || [];
    }
  } catch {
    if (revision !== feedRevision) return;
    feedUnavailable = true;
    state.demoMode = true;
    const q = state.query.trim().toLowerCase();
    state.topics = DEMO_TOPICS.filter((t) => {
      if (state.categoryId && t.category_id !== state.categoryId) return false;
      if (state.audience !== 'all' && t.audience && t.audience !== 'all' && t.audience !== state.audience) return false;
      if (!q) return true;
      return t.title.toLowerCase().includes(q)
        || (t.excerpt || '').toLowerCase().includes(q)
        || (t.tags || []).some((tag) => tag.toLowerCase().includes(q));
    });
  }
  syncChrome();
}

async function loadNotifications() {
  try {
    const json = await apiGet('/notifications.json?recent=true');
    state.notifications = json?.notifications || [];
    state.unreadCount = state.notifications.filter((n) => !n.read).length;
  } catch {
    state.demoMode = true;
    state.notifications = DEMO_NOTIFS;
    state.unreadCount = DEMO_NOTIFS.filter((n) => !n.read).length;
  }
  syncChrome();
}

async function loadThread(id) {
  try {
    return await apiGet(`/t/${id}.json`);
  } catch {
    state.demoMode = true;
    syncChrome();
    const topic = DEMO_TOPICS.find((t) => t.id === id);
    if (!topic) return null;
    return { ...topic, post_stream: { posts: DEMO_POSTS[id] || [] } };
  }
}

function catById(id) {
  return state.categories.find((c) => c.id === id) || null;
}

function renderSideStats() {
  const c = state.siteCounts;
  if (!c) return;
  els.sideStats.replaceChildren(
    h('div', { class: 'side-stat' }, h('strong', {}, String(c.topics ?? 0)), h('span', {}, '话题')),
    h('div', { class: 'side-stat' }, h('strong', {}, String(c.courses ?? 0)), h('span', {}, '评课')),
    h('div', { class: 'side-stat' }, h('strong', {}, String(c.heritage ?? 0)), h('span', {}, '传承')),
  );
}

function renderNav() {
  const inDetail = state.topicId !== null || state.courseId !== null;
  els.railNav.replaceChildren(...RAIL_ITEMS.map((item) => h('button', {
    type: 'button',
    class: `rail-item${!inDetail && state.tab === item.id ? ' active' : ''}`,
    onClick: () => { window.location.hash = item.hash; },
  },
  icon(item.ico, 18),
  h('span', {}, item.label),
  item.id === 'notifications' && state.unreadCount > 0 ? h('span', { class: 'nav-badge' }, String(state.unreadCount)) : null)));

  els.tabbar.replaceChildren(...MOBILE_TABS.map((item) => h('button', {
    type: 'button',
    class: `tab-item${!inDetail && state.tab === item.id ? ' active' : ''}`,
    onClick: () => { window.location.hash = item.hash; },
  }, icon(item.ico, 20), h('span', {}, item.label))));

  const notifChildren = [icon('bell', 18)];
  if (state.unreadCount > 0) {
    notifChildren.push(h('span', { class: 'notif-dot', 'aria-label': `${state.unreadCount} 条未读` }));
  }
  els.notifBtn.replaceChildren(...notifChildren);
}

function renderSideCats() {
  els.sideCats.replaceChildren(
    h('button', {
      type: 'button',
      class: `chip${state.categoryId === null ? ' active' : ''}`,
      onClick: () => { state.categoryId = null; state.query = ''; window.location.hash = '#/feed'; renderCurrent(); },
    }, '全部'),
    ...state.categories.map((c) => h('button', {
      type: 'button',
      class: `chip${state.categoryId === c.id ? ' active' : ''}`,
      onClick: () => { state.categoryId = c.id; state.query = ''; window.location.hash = '#/feed'; renderCurrent(); },
    }, h('span', { class: 'cat-dot', style: `background:${safeColor(c.color)}` }), c.name)),
  );
}

function syncChrome() {
  const titles = {
    feed: '发现',
    categories: '版块导览',
    courses: '评课与选课',
    heritage: '成理传承',
    tools: '校园工具',
    notifications: '消息与动态',
    profile: '我的',
    admin: '审核管理',
  };
  const inDetail = state.topicId !== null || state.courseId !== null;
  els.topbarTitle.textContent = state.topicId !== null
    ? '话题讨论'
    : (state.courseId !== null ? '课程与教师评价' : (titles[state.tab] || '发现'));
  els.backBtn.hidden = !inDetail;
  els.topbarLogo.hidden = inDetail;
  els.modeBadge.hidden = !state.demoMode;
  els.sideLoginBtn.textContent = state.session
    ? `${state.session.anonymousName} · ${state.session.roleLabel}`
    : '加入 / 登录';
  renderNav();
}

function ensureLoggedIn(afterLogin) {
  if (state.demoMode) {
    showToast('离线演示模式不支持写入，请连接线上服务端');
    return;
  }
  if (state.session) {
    afterLogin();
    return;
  }
  openLoginModal(afterLogin);
}

function renderTopicCard(t) {
  const cat = catById(t.category_id);
  const roleTag = t.author_role ? ROLE_MAP[t.author_role] : null;
  const saved = isBookmarked(t.id);
  const excerpt = String(t.excerpt || '').replace(/!\[([^\]]*)\]\([^)]*(?:\)|$)/g, (_, alt) => '〔' + (alt || '图片') + '〕');
  return h('article', {
    class: `card topic-card${t.pinned ? ' is-pinned' : ''}`,
    role: 'button',
    tabindex: '0',
    onClick: () => { window.location.hash = `#/t/${t.id}`; },
    onKeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); window.location.hash = `#/t/${t.id}`; } },
  },
  h('div', { class: 'topic-top' },
    makeAvatar(t.last_poster_username || '匿', 24),
    h('strong', { style: 'color:var(--text);font-size:13px;' }, t.last_poster_username || '匿名用户'),
    roleTag ? h('span', { class: 'floor-badge' }, roleTag) : null,
    t.pinned ? h('span', { class: 'pin-pill' }, '置顶') : null,
    cat ? h('span', { class: 'cat-pill' }, h('span', { class: 'cat-dot', style: `background:${safeColor(cat.color)}` }), cat.name) : null,
    h('span', { style: 'margin-left:auto;' }, formatRelative(t.last_posted_at || t.created_at)),
  ),
  h('h2', { class: 'topic-title' }, t.title),
  t.excerpt ? h('p', { class: 'topic-excerpt' }, excerpt) : null,
  Array.isArray(t.tags) && t.tags.length
    ? h('div', { class: 'topic-tags' }, ...t.tags.map((tag) => h('span', { class: 'tag' }, `# ${tag}`)))
    : null,
  h('div', { class: 'topic-foot' },
    h('div', { class: 'stats' },
      h('span', { class: 'stat-item' }, icon('heart', 14), String(t.like_count ?? 0)),
      h('span', { class: 'stat-item' }, icon('reply', 14), String(t.reply_count ?? 0)),
      h('span', { class: 'stat-item' }, icon('eye', 14), String(t.views ?? 0)),
    ),
    saved ? h('span', { class: 'stat-item', style: 'color:var(--primary);font-weight:600;' }, icon('bookmarkFill', 13), '已收藏') : h('span', {}, '阅读楼层 →'),
  ));
}

async function renderFeed() {
  const loading = skeletonList(3);
  els.view.replaceChildren(...loading);
  if (!state.categories.length || feedUnavailable) await loadCategories();
  await loadTopics();
  if (!loading[0].isConnected) return;

  const heroStrip = (!state.query && state.categoryId === null && state.audience === 'all')
    ? h('section', { class: 'hero-strip' },
      h('div', { class: 'hero-strip-left' },
        h('img', { src: 'assets/mascot-512.png', alt: '龙小砚', width: '48', height: '48' }),
        h('div', {},
          h('h2', {}, '砚湖广场'),
          h('p', {}, '找队友、问课程，聊聊校园里的新鲜事。'),
        ),
      ),
      h('div', { class: 'hero-strip-actions' },
        h('a', { class: 'btn btn-ghost btn-sm', href: '#/courses' }, icon('star', 14), '评课选课'),
        h('a', { class: 'btn btn-ghost btn-sm', href: '#/heritage' }, icon('book', 14), '成理传承'),
      ),
    )
    : null;

  const searchInput = h('input', {
    id: 'feedSearchInput',
    type: 'search',
    placeholder: '搜话题、摘要或标签',
    value: state.query,
    'aria-label': '搜索话题',
  });
  let timer;
  const triggerSearch = async () => {
    if (!searchInput.isConnected) return;
    state.query = searchInput.value;
    await loadTopics();
    if (listHost.isConnected) listHost.replaceChildren(...buildTopicList());
  };
  searchInput.addEventListener('input', (e) => {
    if (e.isComposing) return;
    clearTimeout(timer);
    timer = setTimeout(triggerSearch, 240);
  });
  searchInput.addEventListener('keydown', (e) => {
    if (!e.isComposing && e.key === 'Enter') { clearTimeout(timer); triggerSearch(); }
  });

  const sortSel = h('select', { class: 'sort-select', 'aria-label': '话题排序' },
    ...SORT_OPTIONS.map((o) => h('option', { value: o.id, selected: state.sort === o.id }, o.label)),
  );
  sortSel.addEventListener('change', async () => {
    state.sort = sortSel.value;
    clearTimeout(timer);
    await triggerSearch();
  });

  const controls = h('div', { class: 'feed-controls' },
    h('div', { class: 'search-bar' },
      icon('search', 16),
      searchInput,

    ),
    sortSel,
  );

  const filterStack = h('div', { class: 'filter-stack' },
    h('div', { class: 'segmented', role: 'tablist', 'aria-label': '身份视角筛选' },
      ...AUDIENCE_OPTIONS.map((a) => h('button', {
        type: 'button',
        class: `seg-btn${state.audience === a.id ? ' active' : ''}`,
        onClick: async () => { state.audience = a.id; await renderFeed(); },
      }, a.label)),
    ),
    h('div', { class: 'chips', role: 'tablist', 'aria-label': '版块筛选' },
      h('button', {
        type: 'button',
        class: `chip${state.categoryId === null ? ' active' : ''}`,
        onClick: async () => { state.categoryId = null; renderSideCats(); await renderFeed(); },
      }, '全部版块'),
      ...state.categories.map((c) => h('button', {
        type: 'button',
        class: `chip${state.categoryId === c.id ? ' active' : ''}`,
        onClick: async () => { state.categoryId = c.id; renderSideCats(); await renderFeed(); },
      }, h('span', { class: 'cat-dot', style: `background:${safeColor(c.color)}` }), c.name)),
    ),
  );

  const resetAll = () => {
    state.query = '';
    state.categoryId = null;
    state.audience = 'all';
    renderSideCats();
    renderFeed();
  };
  let compact = false;
  try { compact = localStorage.getItem('cdut-compact') === 'yes'; } catch {}
  const density = h('button', {
    type: 'button', class: 'chip',
    onClick: () => {
      compact = !compact;
      try { localStorage.setItem('cdut-compact', compact ? 'yes' : 'no'); } catch {}
      listHost.classList.toggle('compact', compact);
      density.textContent = compact ? '显示摘要' : '精简列表';
    },
  }, compact ? '显示摘要' : '精简列表');
  function buildTopicList() {
    const bar = h('div', { class: 'result-bar' },
      h('span', { role: 'status' }, (state.query.trim() ? '匹配 ' : '') + state.topics.length + ' 篇话题'),
      state.query || state.categoryId || state.audience !== 'all'
        ? h('button', { type:'button', class:'chip', onClick:resetAll }, '重置筛选') : null,
      density);
    if (feedUnavailable) return [h('div', { class:'card state-box' }, '暂时无法获取最新话题',
      h('button', { type:'button', class:'btn btn-ghost btn-sm', onClick:renderFeed }, '重新连接')),
      ...state.topics.map(renderTopicCard)];
    if (!state.topics.length) {
      return [bar, h('div', { class: 'card state-box' },
        h('span', {}, state.query.trim() ? '未找到匹配的话题' : '当前筛选下暂无话题'),
        h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => ensureLoggedIn(openComposeModal) }, icon('plus', 15), '发第一条话题'),
      )];
    }
    return [bar, ...state.topics.map(renderTopicCard)];
  }

  const listHost = h('div', { class: 'feed-results' + (compact ? ' compact' : '') }, ...buildTopicList());
  els.view.replaceChildren(...(heroStrip ? [heroStrip] : []), controls, filterStack, listHost);
}

async function renderCategories() {
  els.view.replaceChildren(...skeletonList(2));
  await loadCategories();
  const grid = h('div', { class: 'cat-grid' }, ...state.categories.map((c) => h('button', {
    type: 'button',
    class: 'card cat-card',
    onClick: () => {
      state.categoryId = c.id;
      state.query = '';
      renderSideCats();
      window.location.hash = '#/feed';
    },
  },
  h('div', { class: 'cat-card-head' },
    h('span', { class: 'cat-card-title' }, h('span', { class: 'cat-dot', style: `background:${safeColor(c.color)}` }), c.name),
    h('span', { class: 'cat-count' }, `${c.topic_count ?? 0} 话题`),
  ),
  h('p', { class: 'cat-card-desc' }, c.description || ''))));
  els.view.replaceChildren(grid);
}

async function renderNotifications() {
  els.view.replaceChildren(...skeletonList(2));
  await loadNotifications();

  const bar = h('div', { class: 'thread-toolbar' },
    h('span', { class: 'thread-divider' }, state.unreadCount ? `共 ${state.notifications.length} 条动态（${state.unreadCount} 条未读）` : `共 ${state.notifications.length} 条动态`),
    state.unreadCount > 0 ? h('button', {
      type: 'button',
      class: 'act-btn',
      onClick: () => ensureLoggedIn(async () => {
        try {
          await apiPost('/notifications/read-all', {});
          showToast('已全部标为已读');
          renderNotifications();
        } catch (e) {
          showToast(e.message);
        }
      }),
    }, icon('check', 14), '全部标为已读') : null,
  );

  if (!state.notifications.length) {
    els.view.replaceChildren(bar, h('div', { class: 'card state-box' }, '暂无新消息'));
    return;
  }
  const typeLabel = { 1: '点赞', 2: '回复', 3: '提及', 7: '系统通知' };
  els.view.replaceChildren(bar, ...state.notifications.map((n) => {
    const data = n.data || {};
    return h('article', {
      class: `card notif-card${n.read ? '' : ' unread'}`,
      onClick: () => { if (n.topic_id > 0) window.location.hash = `#/t/${n.topic_id}`; },
    },
    h('span', { class: `unread-dot${n.read ? ' read' : ''}` }),
    h('div', { class: 'notif-body' },
      h('p', { class: 'notif-title' }, `${data.display_username || '系统'} · ${typeLabel[n.notification_type] || '通知'}`),
      h('p', { class: 'notif-excerpt' }, data.original_post_excerpt || data.topic_title || '有新动态'),
      h('span', { class: 'notif-time' }, formatRelative(n.created_at)),
    ));
  }));
}

function insertImageButton(input, edit) {
  return h('button', { type: 'button', class: 'chip', onClick: () => {
    edit.click();
    const start = input.selectionStart;
    const code = '![图片说明](https://)';
    input.setRangeText(code, start, input.selectionEnd, 'end');
    input.focus();
    input.setSelectionRange(start + code.indexOf('https'), start + code.length - 1);
    input.dispatchEvent(new Event('input'));
  } }, '插入图片链接');
}

function scrollToFloor(postNum) {
  const target = document.getElementById(`post-${postNum}`);
  if (!target || target.hidden) {
    showToast(`#${postNum} 楼当前不在视图中`);
    return;
  }
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  target.classList.add('flash-highlight');
  setTimeout(() => target.classList.remove('flash-highlight'), 1400);
}

async function renderTopic(id, scrollToBottom = false) {
  state.replyTarget = null;
  els.view.replaceChildren(...skeletonList(3));
  if (!state.categories.length) await loadCategories();
  const thread = await loadThread(id);
  if (state.topicId !== id) return;
  if (!thread) {
    els.view.replaceChildren(h('div', { class: 'card state-box' },
      h('span', {}, '话题不存在或已移除'),
      h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => { window.location.hash = '#/feed'; } }, '返回发现流'),
    ));
    return;
  }
  const cat = catById(thread.category_id);
  const allPosts = thread?.post_stream?.posts || [];
  const opPost = allPosts[0] || null;
  const opUser = opPost ? opPost.username : null;
  const repliesRaw = allPosts.slice(1);
  const repliesFiltered = state.threadOpOnly && opUser
    ? repliesRaw.filter((p) => p.username === opUser)
    : repliesRaw;
  const replies = state.threadDesc ? [...repliesFiltered].reverse() : repliesFiltered;
  const draftKey = `cdut-flow-draft-reply-${id}`;

  let bookmarked = isBookmarked(thread.id);
  const bmBtn = h('button', {
    type: 'button',
    class: `act-btn${bookmarked ? ' liked' : ''}`,
    onClick: () => {
      bookmarked = toggleBookmark(thread);
      bmBtn.className = `act-btn${bookmarked ? ' liked' : ''}`;
      bmBtn.replaceChildren(icon(bookmarked ? 'bookmarkFill' : 'bookmark', 14), document.createTextNode(bookmarked ? '已收藏' : '收藏'));
      showToast(bookmarked ? '已加入「我的收藏」' : '已取消收藏');
    },
  }, icon(bookmarked ? 'bookmarkFill' : 'bookmark', 14), bookmarked ? '已收藏' : '收藏');

  const head = h('section', { class: 'card thread-head' },
    h('div', { class: 'thread-head-top' },
      h('div', { class: 'topic-top' },
        thread.pinned ? h('span', { class: 'pin-pill' }, '置顶') : null,
        cat ? h('span', { class: 'cat-pill' }, h('span', { class: 'cat-dot', style: `background:${safeColor(cat.color)}` }), cat.name) : null,
        h('span', { class: 'stat-item' }, icon('eye', 14), String(thread.views ?? 0)),
        h('span', { class: 'stat-item' }, icon('reply', 14), String(thread.reply_count ?? 0)),
      ),
      h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;' },
        bmBtn,
        h('button', {
          type: 'button',
          class: 'act-btn',
          onClick: () => copyText(`${window.location.origin}/#/t/${thread.id}`, '已复制话题链接'),
        }, icon('share', 14), '分享'),
        h('button', {
          type: 'button',
          class: 'act-btn',
          onClick: () => ensureLoggedIn(() => openReportModal('topic', thread.id, `话题《${thread.title}》`)),
        }, icon('flag', 14), '举报'),
      ),
    ),
    h('h2', {}, thread.title || '未命名话题'),
    Array.isArray(thread.tags) && thread.tags.length
      ? h('div', { class: 'topic-tags' }, ...thread.tags.map((tag) => h('span', { class: 'tag' }, `# ${tag}`)))
      : null,
  );

  // 回复框（支持编辑 / 预览 Markdown 切换）
  const replyTargetHost = h('span');
  let replyPreviewMode = false;
  const replyTextarea = h('textarea', {
    placeholder: state.session
      ? `以 ${state.session.anonymousName} 匿名回复… 支持 Markdown（**粗体**、\`代码\`、> 引用），Ctrl+Enter 发送`
      : '登录后可参与匿名回复…',
    'aria-label': '回复内容',
  });
  try {
    const savedReply = localStorage.getItem(draftKey);
    if (savedReply) replyTextarea.value = savedReply;
  } catch {}
  const replyPreview = h('div', { class: 'editor-preview', hidden: true });
  const replyCounter = h('span', {}, `${replyTextarea.value.length} / 5000`);
  replyTextarea.addEventListener('input', () => {
    try {
      if (replyTextarea.value) localStorage.setItem(draftKey, replyTextarea.value);
      else localStorage.removeItem(draftKey);
    } catch {}
    replyCounter.textContent = `${replyTextarea.value.length} / 5000`;
  });

  const editTabBtn = h('button', { type: 'button', class: 'chip active' }, '编辑');
  const prevTabBtn = h('button', { type: 'button', class: 'chip' }, '预览');
  editTabBtn.addEventListener('click', () => {
    replyPreviewMode = false;
    editTabBtn.className = 'chip active';
    prevTabBtn.className = 'chip';
    replyTextarea.hidden = false;
    replyPreview.hidden = true;
  });
  prevTabBtn.addEventListener('click', () => {
    replyPreviewMode = true;
    editTabBtn.className = 'chip';
    prevTabBtn.className = 'chip active';
    replyTextarea.hidden = true;
    replyPreview.hidden = false;
    replyPreview.replaceChildren(
      replyTextarea.value.trim() ? renderMarkdown(replyTextarea.value) : h('span', { style: 'color:var(--text-muted);font-size:13px;' }, '暂无预览内容'),
    );
  });

  const replySubmitBtn = h('button', { type: 'button', class: 'btn btn-primary btn-sm' }, '发送回复');

  function syncReplyTarget() {
    if (!state.replyTarget) {
      replyTargetHost.replaceChildren();
      return;
    }
    replyTargetHost.replaceChildren(h('span', { class: 'reply-target-pill' },
      `回复 #${state.replyTarget.postNumber} ${state.replyTarget.username}`,
      h('button', {
        type: 'button',
        'aria-label': '取消引用楼层',
        onClick: () => { state.replyTarget = null; syncReplyTarget(); },
      }, '×'),
    ));
  }

  async function submitReply() {
    const raw = replyTextarea.value.trim();
    if (!raw) {
      showToast('请输入回复内容');
      if (replyPreviewMode) editTabBtn.click();
      replyTextarea.focus();
      return;
    }
    if (raw.length > 5000) {
      showToast('回复内容不能超过 5000 字');
      return;
    }
    ensureLoggedIn(async () => {
      replySubmitBtn.disabled = true;
      try {
        await apiPost(`/t/${id}/posts`, {
          raw,
          reply_to_post_number: state.replyTarget ? state.replyTarget.postNumber : undefined,
        });
        replyTextarea.value = '';
        try { localStorage.removeItem(draftKey); } catch {}
        state.replyTarget = null;
        showToast('回复已发布');
        await renderTopic(id, true);
      } catch (e) {
        showToast(e.message);
      } finally {
        replySubmitBtn.disabled = false;
      }
    });
  }

  replySubmitBtn.addEventListener('click', submitReply);
  replyTextarea.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      submitReply();
    }
  });

  function renderPostCard(p, isOp) {
    let liked = Boolean(p.liked_by_me);
    let count = p.like_count ?? 0;
    const likeBtn = h('button', {
      type: 'button',
      class: `act-btn${liked ? ' liked' : ''}`,
      onClick: () => ensureLoggedIn(async () => {
        likeBtn.disabled = true;
        try {
          const res = await apiPost(`/posts/${p.id}/like`, {});
          liked = Boolean(res.liked);
          count = res.like_count ?? count;
          likeBtn.className = `act-btn${liked ? ' liked' : ''}`;
          likeBtn.replaceChildren(icon(liked ? 'heartFill' : 'heart', 14), document.createTextNode(`赞 ${count}`));
        } catch (e) {
          showToast(e.message);
        } finally {
          likeBtn.disabled = false;
        }
      }),
    }, icon(liked ? 'heartFill' : 'heart', 14), `赞 ${count}`);

    return h('article', { class: `card post-card${isOp ? ' op-card' : ''}`, id: `post-${p.post_number}` },
      h('div', { class: 'post-head' },
        h('div', { class: 'post-author' },
          makeAvatar(p.username || '匿', 28),
          h('span', {}, p.username || '匿名用户'),
          p.username === opUser ? h('span', { class: 'op-pill' }, '楼主') : null,
          h('span', { class: 'floor-badge' }, '#' + p.post_number),
          p.author_role ? h('span', { class: 'cat-pill' }, ROLE_MAP[p.author_role] || p.author_role) : null,
          p.reply_to_post_number
            ? h('button', {
              type: 'button',
              class: 'reply-ref',
              onClick: () => scrollToFloor(p.reply_to_post_number),
            }, `↩ 回复 #${p.reply_to_post_number}`)
            : null,
        ),
        h('span', {}, formatRelative(p.created_at)),
      ),
      renderMarkdown(p.cooked || p.raw || ''),
      h('div', { class: 'post-actions' },
        likeBtn,
        h('button', {
          type: 'button',
          class: 'act-btn',
          onClick: () => {
            state.replyTarget = { postNumber: p.post_number, username: p.username || '匿名用户' };
            syncReplyTarget();
            if (replyPreviewMode) editTabBtn.click();
            replyTextarea.scrollIntoView({ behavior: 'smooth', block: 'center' });
            replyTextarea.focus();
          },
        }, icon('reply', 14), '回复'),
        h('button', {
          type: 'button',
          class: 'act-btn act-btn-quiet',
          onClick: () => ensureLoggedIn(() => openReportModal('post', p.id, `#${p.post_number} 楼`)),
        }, icon('flag', 13), '举报'),
      ),
    );
  }

  const replyToolbar = h('div', { class: 'thread-toolbar' },
    h('span', { class: 'thread-divider' }, `全部回复（${repliesRaw.length}）`),
    h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;' },
      h('button', {
        type: 'button',
        class: `chip${state.threadOpOnly ? ' active' : ''}`,
        onClick: () => { state.threadOpOnly = !state.threadOpOnly; renderTopic(id); },
      }, '只看楼主'),
      h('button', {
        type: 'button',
        class: `chip${state.threadDesc ? ' active' : ''}`,
        onClick: () => { state.threadDesc = !state.threadDesc; renderTopic(id); },
      }, state.threadDesc ? '倒序查看' : '正序查看'),
    ),
  );

  const replyNodes = replies.length
    ? replies.map((p) => renderPostCard(p, false))
    : [h('div', { class: 'card state-box' }, state.threadOpOnly ? '楼主暂未在回复区补充内容' : '还没有回复，来做第一个发言的成理人吧')];

  const replyBox = thread.closed
    ? h('div', { class: 'card state-box' }, '该话题已锁定，暂不开放新回复')
    : h('section', { class: 'card reply-box' },
      h('div', { class: 'reply-head' },
        h('h3', {}, state.session ? `匿名回复（${state.session.anonymousName} · ${state.session.roleLabel}）` : '参与回复'),
        replyTargetHost,
      ),
      h('div', { class: 'editor-tabs' }, editTabBtn, prevTabBtn, insertImageButton(replyTextarea, editTabBtn)),
      replyTextarea,
      replyPreview,
      h('div', { class: 'reply-foot' },
        replyCounter,
        h('div', { style: 'display:flex;gap:8px;align-items:center;' },
          !state.session ? h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => openLoginModal(() => renderTopic(id)) }, '先去登录') : null,
          replySubmitBtn,
        ),
      ),
    );

  const search = h('input', { type:'search', placeholder: '搜正文、匿名号或 #楼层', 'aria-label':'楼内搜索', id:'floorSearch' });
  const countLabel = h('span', { role:'status', class:'floor-match' });
  const font = h('select', { class:'sort-select', 'aria-label':'阅读字号' },
    ...[14,15,17,20].map(n => h('option', { value:n }, '字号 ' + n)));
  let stored = '15';
  try { stored = localStorage.getItem('cdut-font'); } catch {}
  font.value = ['14','15','17','20'].includes(stored) ? stored : '15';
  const sizePosts = () => els.view.style.setProperty('--reading-size', font.value + 'px');
  font.onchange = () => {
    sizePosts();
    try { localStorage.setItem('cdut-font',font.value); } catch {}
  };
  sizePosts();
  const posts = opPost ? [opPost, ...replies] : replies;
  const nodes = opPost ? [renderPostCard(opPost, true), ...replyNodes] : replyNodes;
  search.oninput = () => {
    const q = search.value.trim().toLowerCase();
    let hits = 0;
    posts.forEach((p,i) => {
      const matches = q.startsWith('#') ? '#' + p.post_number === q :
        [p.username,p.cooked || p.raw].join(' ').toLowerCase().includes(q);
      nodes[i].hidden = !matches;
      if (matches) hits++;
    });
    countLabel.textContent = !q ? '' : hits ? '匹配 ' + hits + ' 层' : '未找到匹配楼层';
    if (!replies.length) replyNodes[0].hidden = !!q;
  };
  const readerBar = h('div', { class:'reader-bar' },
    h('div', { class:'search-bar' }, icon('search',16), search),
    font, countLabel);
  els.view.replaceChildren(
    head,
    readerBar,
    ...(opPost ? [nodes[0]] : []),
    replyToolbar,
    ...replyNodes,
    replyBox,
  );
  if (scrollToBottom) replyBox.scrollIntoView({ behavior: 'smooth', block: 'end' });
}

function openRoleModal() {
  const sel = h('select', {}, ...ROLE_OPTIONS.map((r) => h('option', {
    value: r.id,
    selected: state.session?.role === r.id,
  }, r.label)));
  const msg = h('p', { class: 'form-msg' });
  const btn = h('button', { type: 'button', class: 'btn btn-primary btn-block' }, '保存身份标签');
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      const res = await apiPost('/auth/role', { role: sel.value });
      saveSession({ ...state.session, role: res.role, roleLabel: res.roleLabel });
      closeModal();
      showToast(`身份已切换为：${res.roleLabel}`);
      renderCurrent();
    } catch (e) {
      msg.textContent = e.message;
    } finally {
      btn.disabled = false;
    }
  });
  openModal('切换校园身份标签', [
    h('p', { style: 'margin:0 0 10px;font-size:13.5px;color:var(--text-muted);line-height:1.55;' },
      '用于标识你在论坛、评课和成理传承中的群体视角（对外仍仅显示匿名号，不暴露姓名学号）。'),
    h('div', { class: 'field' }, h('label', {}, '选择身份'), sel),
    msg,
    btn,
  ]);
}

function openBookmarksModal() {
  const list = state.bookmarks;
  openModal(`我的收藏（${list.length}）`, list.length
    ? list.map((b) => h('div', { class: 'sched-row' },
      h('a', {
        href: `#/t/${b.id}`,
        style: 'font-weight:600;color:var(--text);',
        onClick: () => closeModal(),
      }, b.title),
      h('button', {
        type: 'button',
        class: 'act-btn',
        onClick: () => {
          toggleBookmark(b);
          openBookmarksModal();
        },
      }, '移除'),
    ))
    : [h('div', { class: 'state-box' }, '暂未收藏话题，在话题详情页点击「收藏」即可保存。')]);
}

function renderProfile() {
  const s = state.session;
  const profileCard = h('section', { class: 'card profile-card' },
    s ? makeAvatar(s.anonymousName, 54) : h('div', { class: 'profile-avatar' }, '龙'),
    h('div', { class: 'profile-info' },
      h('p', { class: 'profile-name' }, s ? `${s.anonymousName} · ${s.roleLabel}` : '未登录 · 仅浏览'),
      h('p', { class: 'profile-sub' }, s ? '已完成准入核验（对外仅显示匿名号与身份标签）' : '支持砚湖易办 CAS / 校园邮箱 / 邀请码准入'),
    ),
    s
      ? h('button', {
        type: 'button',
        class: 'btn btn-danger btn-sm',
        onClick: async () => {
          try { if (!state.demoMode) await apiPost('/auth/logout', {}); } catch {}
          saveSession(null);
          showToast('已退出登录');
          renderProfile();
        },
      }, '退出')
      : h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => openLoginModal() }, '登录'),
  );

  const menu = h('section', { class: 'card menu-list' },
    h('button', { type: 'button', class: 'menu-row', onClick: () => ensureLoggedIn(openComposeModal) },
      h('span', {}, '发布新话题'),
      h('small', {}, '支持 Markdown 与自动草稿'),
    ),
    h('button', { type: 'button', class: 'menu-row', onClick: openBookmarksModal },
      h('span', {}, '我的收藏'),
      h('small', {}, `${state.bookmarks.length} 篇本地收藏`),
    ),
    s ? h('button', { type: 'button', class: 'menu-row', onClick: openRoleModal },
      h('span', {}, '校园身份标签'),
      h('small', {}, `${s.roleLabel} → 切换`),
    ) : null,
    h('button', { type: 'button', class: 'menu-row', onClick: () => { window.location.hash = '#/notifications'; } },
      h('span', {}, '消息与动态'),
      h('small', {}, state.unreadCount ? `${state.unreadCount} 条未读` : '查看回复与通知'),
    ),
    h('button', { type: 'button', class: 'menu-row', onClick: () => { window.location.hash = '#/categories'; } },
      h('span', {}, '全部版块导览'),
      h('small', {}, '6 大校内版块'),
    ),
    h('button', { type: 'button', class: 'menu-row', onClick: toggleTheme },
      h('span', {}, '外观主题'),
      h('small', {}, state.theme === 'dark' ? '深色 → 切换浅色' : '浅色 → 切换深色'),
    ),
    h('button', { type: 'button', class: 'menu-row', onClick: () => openInfoModal('社区规则与隐私说明', [
      '仅限成都理工大学在读本科生、研究生、校友与教职工使用。',
      '本应用绝不要求输入、也不会保存砚湖易办 / 统一身份认证 / 教务系统密码。',
      '本地课表与成绩绩点计算器数据仅存于你的浏览器，绝不上传服务器。',
      '评课与教师评价请客观理性；成理传承严禁盗版教材扫描件与涉密试卷，支持一键举报下架。',
      '本项目以 GPL-3.0 开源，非官方，吉祥物「龙小砚」为自创恐龙形象。',
    ]) },
    h('span', {}, '社区规则与隐私'),
    h('small', {}, '查看说明')),
    h('button', { type: 'button', class: 'menu-row', onClick: () => { window.location.hash = '#/admin'; } },
      h('span', {}, '社区审核管理'),
      h('small', {}, '举报处理与邀请码签发（管理员）'),
    ),
    h('div', { class: 'menu-row', style: 'cursor:default;' },
      h('span', {}, '当前连接'),
      h('small', {}, state.demoMode ? '离线演示模式' : (API_BASE || window.location.origin)),
    ),
  );

  els.view.replaceChildren(profileCard, menu);
}

function openModal(title, bodyNodes) {
  els.modalTitle.textContent = title;
  els.modalBody.replaceChildren(...bodyNodes.filter(Boolean));
  els.modalBackdrop.hidden = false;
}

function closeModal() {
  els.modalBackdrop.hidden = true;
}

function openInfoModal(title, lines) {
  openModal(title, lines.map((line) => h('p', { style: 'margin:0 0 10px;font-size:14px;line-height:1.65;' }, line)));
}

async function openComposeModal() {
  if (!state.categories.length) await loadCategories();
  let draft = {};
  try { draft = JSON.parse(localStorage.getItem(TOPIC_DRAFT_KEY) || '{}') || {}; } catch {}

  const catSelect = h('select', { 'aria-label': '选择版块' },
    ...state.categories.map((c) => h('option', {
      value: String(c.id),
      selected: (draft.category_id || state.categoryId || state.categories[0]?.id) === c.id,
    }, c.name)),
  );
  const audienceSelect = h('select', { 'aria-label': '面向对象' },
    ...AUDIENCE_OPTIONS.map((a) => h('option', {
      value: a.id,
      selected: (draft.audience || 'all') === a.id,
    }, a.label)),
  );
  const titleInput = h('input', {
    type: 'text',
    maxlength: '120',
    placeholder: '一句话说清你的话题（3-120 字）',
    value: draft.title || '',
  });
  const tagsInput = h('input', {
    type: 'text',
    placeholder: '可选标签，用空格或逗号分隔（最多 5 个）',
    value: draft.tags || '',
  });
  const rawInput = h('textarea', {
    maxlength: '5000',
    placeholder: '支持 Markdown（### 标题、**粗体**、- 列表、> 引用、```代码块```）…',
  });
  rawInput.value = draft.raw || '';
  const previewBox = h('div', { class: 'editor-preview', hidden: true });
  const rawCount = h('span', {}, `${rawInput.value.length} / 5000`);
  const msgEl = h('p', { class: 'form-msg' });
  const submitBtn = h('button', { type: 'button', class: 'btn btn-primary btn-block' }, `以 ${state.session?.anonymousName || '匿名'} 发布话题`);

  const tabEdit = h('button', { type: 'button', class: 'chip active' }, '编辑');
  const tabPrev = h('button', { type: 'button', class: 'chip' }, '预览');
  tabEdit.addEventListener('click', () => {
    tabEdit.className = 'chip active';
    tabPrev.className = 'chip';
    rawInput.hidden = false;
    previewBox.hidden = true;
  });
  tabPrev.addEventListener('click', () => {
    tabEdit.className = 'chip';
    tabPrev.className = 'chip active';
    rawInput.hidden = true;
    previewBox.hidden = false;
    previewBox.replaceChildren(rawInput.value.trim() ? renderMarkdown(rawInput.value) : h('span', { style: 'color:var(--text-muted);font-size:13px;' }, '暂无预览内容'));
  });

  const saveDraft = () => {
    rawCount.textContent = `${rawInput.value.length} / 5000`;
    try {
      localStorage.setItem(TOPIC_DRAFT_KEY, JSON.stringify({
        category_id: Number(catSelect.value),
        audience: audienceSelect.value,
        title: titleInput.value,
        tags: tagsInput.value,
        raw: rawInput.value,
      }));
    } catch {}
  };
  catSelect.addEventListener('change', saveDraft);
  audienceSelect.addEventListener('change', saveDraft);
  titleInput.addEventListener('input', saveDraft);
  tagsInput.addEventListener('input', saveDraft);
  rawInput.addEventListener('input', saveDraft);

  submitBtn.addEventListener('click', async () => {
    const title = titleInput.value.trim();
    const raw = rawInput.value.trim();
    const categoryId = Number(catSelect.value);
    const audience = audienceSelect.value;
    const tags = tagsInput.value.split(/[,，\s]+/).map((s) => s.trim()).filter(Boolean).slice(0, 5);
    if (title.length < 3) { msgEl.textContent = '标题至少 3 个字'; return; }
    if (raw.length < 2) { msgEl.textContent = '正文至少 2 个字'; return; }
    submitBtn.disabled = true;
    msgEl.textContent = '';
    try {
      const data = await apiPost('/topics', { title, category_id: categoryId, audience, raw, tags });
      try { localStorage.removeItem(TOPIC_DRAFT_KEY); } catch {}
      closeModal();
      showToast('话题已发布');
      await Promise.all([loadCategories(), bootstrapMeta()]);
      window.location.hash = `#/t/${data.topic.id}`;
    } catch (e) {
      msgEl.textContent = e.message;
    } finally {
      submitBtn.disabled = false;
    }
  });

  openModal('发布新话题', [
    h('div', { class: 'two-col-form' },
      h('div', { class: 'field' }, h('label', {}, '版块'), catSelect),
      h('div', { class: 'field' }, h('label', {}, '面向群体'), audienceSelect),
    ),
    h('div', { class: 'field' }, h('label', {}, '标题'), titleInput),
    h('div', { class: 'field' }, h('label', {}, '标签（可选）'), tagsInput),
    h('div', { class: 'field' },
      h('label', {}, h('span', {}, '正文（支持 Markdown）'), rawCount),
      h('div', { class: 'editor-tabs' }, tabEdit, tabPrev, insertImageButton(rawInput, tabEdit)),
      rawInput,
      previewBox,
    ),
    msgEl,
    submitBtn,
  ]);
  titleInput.focus();
}

function openReportModal(targetType, targetId, label) {
  const presets = targetType === 'heritage'
    ? ['疑似未授权教材/版权内容', '疑似涉密试卷', '泄露他人隐私', '链接失效或恶意链接']
    : (targetType === 'course_review'
      ? ['人身攻击 / 不实造谣', '泄露教师或学生私人信息', '教师申诉 / 补充说明', '广告灌水']
      : ['广告灌水', '人身攻击 / 不友善', '泄露隐私 / 学号', '涉嫌违规内容']);
  const reasonInput = h('textarea', {
    style: 'min-height:84px;',
    maxlength: '300',
    placeholder: '请简要说明原因或申诉内容（2-300 字）',
  });
  const msgEl = h('p', { class: 'form-msg' });
  const submitBtn = h('button', { type: 'button', class: 'btn btn-danger btn-block' }, '提交处理');

  submitBtn.addEventListener('click', async () => {
    const reason = reasonInput.value.trim();
    if (reason.length < 2) { msgEl.textContent = '请至少填写 2 个字说明'; return; }
    submitBtn.disabled = true;
    msgEl.textContent = '';
    try {
      await apiPost('/reports', { target_type: targetType, target_id: targetId, reason });
      closeModal();
      showToast('已收到反馈，将尽快核查处理');
    } catch (e) {
      msgEl.textContent = e.message;
    } finally {
      submitBtn.disabled = false;
    }
  });

  openModal(`举报 / 申诉：${label}`, [
    h('div', { class: 'preset-chips' }, ...presets.map((p) => h('button', {
      type: 'button',
      class: 'chip',
      onClick: () => { reasonInput.value = p; reasonInput.focus(); },
    }, p))),
    h('div', { class: 'field' }, h('label', {}, '详细说明'), reasonInput),
    msgEl,
    submitBtn,
  ]);
}

function openLoginModal(onSuccess) {
  const roleSelect = h('select', {}, ...ROLE_OPTIONS.map((r) => h('option', { value: r.id }, r.label)));
  const casStatusText = h('p', { style: 'margin:0 0 10px;font-size:12.5px;line-height:1.55;color:var(--text-muted);' },
    '正在检查砚湖易办统一身份认证状态…');
  const casBtn = h('button', { type: 'button', class: 'btn btn-primary btn-block', disabled: true },
    icon('shield', 16), '使用砚湖易办（学校统一身份认证）登录');

  const emailInput = h('input', { type: 'email', placeholder: '学号@stu.cdut.edu.cn 或 工号@cdut.edu.cn', autocomplete: 'email' });
  const codeInput = h('input', { type: 'text', inputmode: 'numeric', placeholder: '6 位验证码', autocomplete: 'one-time-code' });
  const emailMsg = h('p', { class: 'form-msg' });
  const sendBtn = h('button', { type: 'button', class: 'btn btn-ghost' }, '获取验证码');
  const emailSubmitBtn = h('button', { type: 'button', class: 'btn btn-primary btn-block' }, '验证并登录');

  const inviteInput = h('input', { type: 'text', placeholder: '输入一次性邀请码' });
  const inviteMsg = h('p', { class: 'form-msg' });
  const inviteBtn = h('button', { type: 'button', class: 'btn btn-ghost' }, '使用邀请码');

  const setMsg = (el, text, ok = false) => {
    el.textContent = text || '';
    el.className = `form-msg${ok ? ' ok' : ''}`;
  };

  const finishLogin = (data, label) => {
    saveSession({
      token: data.token,
      anonymousName: data.anonymousName,
      role: data.role || roleSelect.value,
      roleLabel: data.roleLabel || ROLE_MAP[roleSelect.value],
    });
    closeModal();
    showToast(`${label}：${data.anonymousName}`);
    if (typeof onSuccess === 'function') onSuccess();
    else renderCurrent();
  };

  sendBtn.addEventListener('click', async () => {
    const email = emailInput.value.trim();
    if (!isCampusEmail(email)) return setMsg(emailMsg, '仅支持 @stu.cdut.edu.cn / @cdut.edu.cn 邮箱');
    if (state.demoMode) return setMsg(emailMsg, '离线演示模式无法发信，请连接服务端后访问', true);
    sendBtn.disabled = true;
    try {
      const res = await apiPost('/auth/email/request', { email });
      setMsg(
        emailMsg,
        res.delivery === 'smtp'
          ? '验证码邮件已发送至你的校园邮箱，请查收收件箱（10 分钟内有效）'
          : '验证码已生成（当前未配置 SMTP，请在服务端日志查看，10 分钟内有效）',
        true,
      );
    } catch (e) {
      setMsg(emailMsg, e.message);
    } finally {
      sendBtn.disabled = false;
    }
  });

  emailSubmitBtn.addEventListener('click', async () => {
    const email = emailInput.value.trim();
    const code = codeInput.value.trim();
    if (!isCampusEmail(email)) return setMsg(emailMsg, '仅支持校园邮箱');
    if (code.length < 4) return setMsg(emailMsg, '请输入收到的验证码');
    if (state.demoMode) return setMsg(emailMsg, '离线演示模式需连接服务端校验');
    emailSubmitBtn.disabled = true;
    try {
      const data = await apiPost('/auth/email/verify', { email, code, role: roleSelect.value });
      finishLogin(data, '欢迎回来');
    } catch (e) {
      setMsg(emailMsg, e.message);
    } finally {
      emailSubmitBtn.disabled = false;
    }
  });

  inviteBtn.addEventListener('click', async () => {
    const code = inviteInput.value.trim();
    if (!code) return setMsg(inviteMsg, '请输入邀请码');
    if (state.demoMode) return setMsg(inviteMsg, '离线演示模式需连接服务端校验');
    inviteBtn.disabled = true;
    try {
      const data = await apiPost('/auth/invite/verify', { code, role: roleSelect.value });
      finishLogin(data, '已通过邀请码准入');
    } catch (e) {
      setMsg(inviteMsg, e.message);
    } finally {
      inviteBtn.disabled = false;
    }
  });

  openModal('加入成理校内论坛', [
    h('div', { class: 'notice' }, icon('shield', 18), h('span', {}, '仅限成理本科生、研究生、校友与教职工。本页面绝不收集砚湖易办或统一身份认证密码；对外只显示匿名号。')),
    h('div', { class: 'section-label' }, '方式一 · 砚湖易办 / 学校统一身份认证（官方 CAS）'),
    casStatusText,
    casBtn,
    h('div', { class: 'field', style: 'margin-top:14px;' }, h('label', {}, '校园身份（邮箱/邀请码登录可选，CAS 登录自动识别）'), roleSelect),
    h('div', { class: 'section-label' }, '方式二 · 校园邮箱验证码'),
    h('div', { class: 'field' }, h('label', {}, '校园邮箱'), emailInput),
    h('div', { class: 'field' }, h('label', {}, '验证码'), h('div', { class: 'inline-row' }, codeInput, sendBtn)),
    emailMsg,
    emailSubmitBtn,
    h('div', { class: 'section-label' }, '方式三 · 校友 / 内测邀请码'),
    h('div', { class: 'inline-row' }, inviteInput, inviteBtn),
    inviteMsg,
  ]);

  if (state.demoMode) {
    casStatusText.textContent = '离线演示模式无法跳转学校统一身份认证（cas.paas.cdut.edu.cn）。';
  } else {
    apiGet('/auth/cas/status').then((st) => {
      if (st && st.enabled) {
        casStatusText.textContent = '将跳转成都理工大学官方认证页（cas.paas.cdut.edu.cn）完成登录，密码仅在学校官网输入，本站绝不接触密码。';
        casBtn.disabled = false;
        casBtn.addEventListener('click', () => {
          window.location.href = `${API_BASE}${st.loginPath || '/auth/cas/login'}`;
        });
      } else {
        casStatusText.textContent = '服务端标准 CAS 2.0/3.0 协议已就绪，待向网信处完成回调白名单登记并在服务端开启 CAS_ENABLED=true 后即刻生效；当前请先使用下方校园邮箱或邀请码。';
        casBtn.textContent = '砚湖易办认证（待网信处白名单登记启用）';
      }
    }).catch(() => {
      casStatusText.textContent = '暂无法读取统一身份认证状态，请使用校园邮箱或邀请码登录。';
    });
  }
}

async function handleCasCallback(hash) {
  const qIdx = hash.indexOf('?');
  const params = new URLSearchParams(qIdx >= 0 ? hash.slice(qIdx + 1) : '');
  const err = params.get('error');
  const code = params.get('code');
  if (err) {
    window.location.hash = '#/feed';
    showToast(`砚湖易办登录未完成：${err}`);
    return;
  }
  if (!code) {
    window.location.hash = '#/feed';
    return;
  }
  els.view.replaceChildren(h('div', { class: 'card state-box' }, '正在完成砚湖易办身份核验…'));
  try {
    const data = await apiPost('/auth/cas/exchange', { code });
    saveSession({
      token: data.token,
      anonymousName: data.anonymousName,
      role: data.role,
      roleLabel: data.roleLabel,
    });
    showToast(`已通过砚湖易办认证：${data.anonymousName} · ${data.roleLabel}`);
  } catch (e) {
    showToast(`砚湖易办登录失败：${e.message}`);
  }
  window.location.hash = '#/feed';
}

function toggleTheme() {
  applyTheme(state.theme === 'dark' ? 'light' : 'dark');
  if (state.tab === 'profile' && state.topicId === null && state.courseId === null) renderProfile();
}

function makeModuleCtx() {
  return {
    h,
    icon,
    makeAvatar,
    renderMarkdown,
    copyText,
    view: els.view,
    apiBase: API_BASE,
    apiGet,
    apiPost,
    skeletonList,
    ensureLoggedIn,
    formatRelative,
    openModal,
    closeModal,
    openReportModal,
    showToast,
    addCourseToPlanner: queueCourseForPlanner,
    refreshMeta: bootstrapMeta,
  };
}

function parseRoute() {
  const hash = window.location.hash || '#/feed';
  if (hash.startsWith('#/auth/cas')) {
    state.tab = 'cas_callback';
    state.topicId = null;
    state.courseId = null;
    return;
  }
  const topicMatch = /^#\/t\/(\d+)/.exec(hash);
  if (topicMatch) {
    const nextId = Number(topicMatch[1]);
    if (nextId !== state.topicId) {
      state.threadOpOnly = false;
      state.threadDesc = false;
    }
    state.topicId = nextId;
    state.courseId = null;
    return;
  }
  const courseMatch = /^#\/course\/(\d+)/.exec(hash);
  if (courseMatch) {
    state.courseId = Number(courseMatch[1]);
    state.topicId = null;
    state.tab = 'courses';
    return;
  }
  state.topicId = null;
  state.courseId = null;
  if (hash.startsWith('#/categories')) state.tab = 'categories';
  else if (hash.startsWith('#/courses')) state.tab = 'courses';
  else if (hash.startsWith('#/heritage')) state.tab = 'heritage';
  else if (hash.startsWith('#/tools')) state.tab = 'tools';
  else if (hash.startsWith('#/notifications')) state.tab = 'notifications';
  else if (hash.startsWith('#/admin')) state.tab = 'admin';
  else if (hash.startsWith('#/profile')) state.tab = 'profile';
  else state.tab = 'feed';
}

async function renderCurrent() {
  if (state.tab === 'cas_callback') return handleCasCallback(window.location.hash || '');
  syncChrome();
  if (state.topicId !== null) return renderTopic(state.topicId);
  if (state.courseId !== null) return renderCourseDetail(makeModuleCtx(), state.courseId);
  if (state.tab === 'categories') return renderCategories();
  if (state.tab === 'courses') return renderCourses(makeModuleCtx());
  if (state.tab === 'heritage') return renderHeritage(makeModuleCtx());
  if (state.tab === 'tools') return renderTools(makeModuleCtx());
  if (state.tab === 'notifications') return renderNotifications();
  if (state.tab === 'admin') return renderAdmin(makeModuleCtx());
  if (state.tab === 'profile') return renderProfile();
  return renderFeed();
}

// 初始化固定按钮 SVG 图标
els.backBtn.replaceChildren(icon('back', 20));
els.refreshBtn.replaceChildren(icon('refresh', 17));
els.modalClose.replaceChildren(icon('close', 18));
els.railComposeBtn.replaceChildren(icon('plus', 16), document.createTextNode('发布新话题'));
els.topbarComposeBtn.replaceChildren(icon('plus', 15), document.createTextNode('发帖'));

els.backBtn.addEventListener('click', () => {
  if (window.history.length > 1) window.history.back();
  else window.location.hash = state.courseId !== null ? '#/courses' : '#/feed';
});
els.refreshBtn.addEventListener('click', () => { bootstrapMeta(); renderCurrent(); });
els.themeBtn.addEventListener('click', toggleTheme);
els.railThemeBtn.addEventListener('click', toggleTheme);
els.notifBtn.addEventListener('click', () => { window.location.hash = '#/notifications'; });
els.railComposeBtn.addEventListener('click', () => ensureLoggedIn(openComposeModal));
els.topbarComposeBtn.addEventListener('click', () => ensureLoggedIn(openComposeModal));
els.sideLoginBtn.addEventListener('click', () => {
  if (state.session) window.location.hash = '#/profile';
  else openLoginModal();
});
els.modalClose.addEventListener('click', closeModal);
els.modalBackdrop.addEventListener('click', (e) => {
  if (e.target === els.modalBackdrop) closeModal();
});
window.addEventListener('hashchange', () => { closeModal(); parseRoute(); renderCurrent(); });
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !els.modalBackdrop.hidden) {
    closeModal();
    return;
  }
  const tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !els.modalBackdrop.hidden) return;
  if (e.key === '/' && state.courseId === null) {
    const input = document.getElementById(state.topicId === null ? 'feedSearchInput' : 'floorSearch');
    if (input) { e.preventDefault(); input.focus(); }
  } else if ((e.key === 'n' || e.key === 'N') && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    ensureLoggedIn(openComposeModal);
  }
});

if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}

applyTheme(state.theme);
parseRoute();
Promise.all([verifyStoredSession(), bootstrapMeta()]).finally(() => renderCurrent());
