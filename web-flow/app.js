// 成理校内论坛 · 网页端 Flow（电脑 + 手机自适应，零构建、同源直连）
// 原则：不保存统一身份认证密码；对外仅显示匿名号与角色标签；所有动态内容纯文本渲染防 XSS。
import { renderCourses, renderCourseDetail, renderHeritage } from './sections.js';
import { renderTools, queueCourseForPlanner } from './tools.js';
import { renderAdmin } from './admin.js';

const CAMPUS_DOMAINS = new Set(['stu.cdut.edu.cn', 'cdut.edu.cn']);
const SESSION_KEY = 'cdut-flow-session';
const THEME_KEY = 'cdut-flow-theme';
const TOPIC_DRAFT_KEY = 'cdut-flow-draft-topic';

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

const RAIL_ITEMS = [
  { id: 'feed', label: '发现', icon: '◈', hash: '#/feed' },
  { id: 'categories', label: '版块', icon: '⊞', hash: '#/categories' },
  { id: 'courses', label: '评课选课', icon: '★', hash: '#/courses' },
  { id: 'heritage', label: '成理传承', icon: '❖', hash: '#/heritage' },
  { id: 'tools', label: '校园工具', icon: '◫', hash: '#/tools' },
  { id: 'notifications', label: '消息', icon: '◔', hash: '#/notifications' },
  { id: 'profile', label: '我的', icon: '◎', hash: '#/profile' },
];

const MOBILE_TABS = [
  { id: 'feed', label: '发现', icon: '◈', hash: '#/feed' },
  { id: 'courses', label: '评课', icon: '★', hash: '#/courses' },
  { id: 'heritage', label: '传承', icon: '❖', hash: '#/heritage' },
  { id: 'tools', label: '工具', icon: '◫', hash: '#/tools' },
  { id: 'profile', label: '我的', icon: '◎', hash: '#/profile' },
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
  { id: 103, title: '数学建模国赛组队，缺一个会写论文的同学', category_id: 3, audience: 'undergrad', author_role: 'undergrad', last_poster_username: '砚湖-2087', created_at: '2026-12-22T10:20:00Z', last_posted_at: '2026-12-24T18:02:00Z', reply_count: 15, views: 254, like_count: 12, pinned: false, tags: ['竞赛', '组队'], excerpt: '队里已有两个编程方向，想找一位擅长论文写作和排版的同学。' },
  { id: 105, title: '树洞：期末周压力好大，有人一起自习吗', category_id: 6, audience: 'grad', author_role: 'grad', last_poster_username: '砚湖-5510', created_at: '2026-12-24T20:45:00Z', last_posted_at: '2026-12-25T07:50:00Z', reply_count: 4, views: 162, like_count: 27, pinned: false, tags: ['树洞'], excerpt: '期末周真的顶不住，有没有一起在图书馆四楼自习的伙伴。' },
];

const DEMO_POSTS = {
  101: [
    { id: 201, post_number: 1, username: '砚湖-4821', author_role: 'undergrad', created_at: '2026-12-24T09:30:00Z', cooked: '校庆周活动安排出来了，最想去看校史馆开馆和新书发布会。\n\n大家都准备参加哪些？', like_count: 18 },
    { id: 202, post_number: 2, username: '地质锤-1024', author_role: 'undergrad', created_at: '2026-12-24T10:15:00Z', cooked: '想看《成都理工大学校史资料汇编》新书发布会，主要是想看看老照片。', like_count: 7 },
  ],
  102: [
    { id: 211, post_number: 1, username: '地质锤-1024', author_role: 'undergrad', created_at: '2026-12-23T14:05:00Z', cooked: '周末带同学去了成都自然博物馆，镇馆之宝就是合川马门溪龙化石，真的震撼。', like_count: 30 },
  ],
};

const DEMO_NOTIFS = [
  { id: 301, notification_type: 2, topic_id: 101, data: { display_username: '地质锤-1024', topic_title: '成理 70 周年校庆有什么你想去的活动？', original_post_excerpt: '回复了你的话题' }, created_at: '2026-12-25T08:12:00Z', read: false },
  { id: 303, notification_type: 7, topic_id: 0, data: { display_username: '系统', original_post_excerpt: '欢迎来到成理校内论坛，请先阅读社区规则与隐私政策。' }, created_at: '2026-12-24T09:00:00Z', read: false },
];

const queryApi = new URLSearchParams(window.location.search).get('api');
const API_BASE = queryApi ? queryApi.replace(/\/+$/, '') : '';

const state = {
  tab: 'feed',
  topicId: null,
  courseId: null,
  categoryId: null,
  audience: 'all',
  query: '',
  categories: [],
  topics: [],
  notifications: [],
  demoMode: window.location.protocol === 'file:',
  session: loadSession(),
  theme: loadTheme(),
  replyTarget: null,
};

const els = {
  view: document.getElementById('view'),
  railNav: document.getElementById('railNav'),
  tabbar: document.getElementById('tabbar'),
  sideCats: document.getElementById('sideCats'),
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
  els.railThemeBtn.textContent = theme === 'dark' ? '主题：深色' : '主题：浅色';
}

let toastTimer;
function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { els.toast.hidden = true; }, 2400);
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

function stripTags(raw) {
  const div = document.createElement('div');
  div.textContent = String(raw || '');
  return div.textContent;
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

async function loadTopics() {
  try {
    if (state.query.trim()) {
      const json = await apiGet(`/search.json?q=${encodeURIComponent(state.query.trim())}`);
      state.topics = json?.topics || [];
    } else if (state.categoryId) {
      const q = state.audience !== 'all' ? `?audience=${encodeURIComponent(state.audience)}` : '';
      const json = await apiGet(`/c/${state.categoryId}/l/latest.json${q}`);
      state.topics = json?.topic_list?.topics || [];
    } else {
      const q = state.audience !== 'all' ? `?audience=${encodeURIComponent(state.audience)}` : '';
      const json = await apiGet(`/latest.json${q}`);
      state.topics = json?.topic_list?.topics || [];
    }
  } catch {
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
  } catch {
    state.demoMode = true;
    state.notifications = DEMO_NOTIFS;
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

function renderNav() {
  const inDetail = state.topicId !== null || state.courseId !== null;
  els.railNav.replaceChildren(...RAIL_ITEMS.map((item) => h('button', {
    type: 'button',
    class: `rail-item${!inDetail && state.tab === item.id ? ' active' : ''}`,
    onClick: () => { window.location.hash = item.hash; },
  }, h('span', { class: 'rail-ico' }, item.icon), h('span', {}, item.label))));

  els.tabbar.replaceChildren(...MOBILE_TABS.map((item) => h('button', {
    type: 'button',
    class: `tab-item${!inDetail && state.tab === item.id ? ' active' : ''}`,
    onClick: () => { window.location.hash = item.hash; },
  }, h('span', { class: 'tab-ico' }, item.icon), h('span', {}, item.label))));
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
    categories: '版块',
    courses: '评课与选课',
    heritage: '成理传承',
    tools: '校园工具',
    notifications: '消息',
    profile: '我的',
    admin: '审核管理',
  };
  const inDetail = state.topicId !== null || state.courseId !== null;
  els.topbarTitle.textContent = state.topicId !== null
    ? '话题详情'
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
  return h('article', {
    class: 'card topic-card',
    role: 'button',
    tabindex: '0',
    onClick: () => { window.location.hash = `#/t/${t.id}`; },
    onKeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); window.location.hash = `#/t/${t.id}`; } },
  },
  h('div', { class: 'topic-top' },
    t.pinned ? h('span', { class: 'pin-pill' }, '置顶') : null,
    cat ? h('span', { class: 'cat-pill' }, h('span', { class: 'cat-dot', style: `background:${safeColor(cat.color)}` }), cat.name) : null,
    h('span', {}, t.last_poster_username || '匿名用户'),
    roleTag ? h('span', { class: 'floor-badge' }, roleTag) : null,
    h('span', {}, '·'),
    h('span', {}, formatRelative(t.last_posted_at || t.created_at)),
  ),
  h('h2', { class: 'topic-title' }, t.title),
  t.excerpt ? h('p', { class: 'topic-excerpt' }, t.excerpt) : null,
  Array.isArray(t.tags) && t.tags.length
    ? h('div', { class: 'topic-tags' }, ...t.tags.map((tag) => h('span', { class: 'tag' }, `# ${tag}`)))
    : null,
  h('div', { class: 'topic-foot' },
    h('div', { class: 'stats' },
      h('span', {}, `赞 ${t.like_count ?? 0}`),
      h('span', {}, `回复 ${t.reply_count ?? 0}`),
      h('span', {}, `浏览 ${t.views ?? 0}`),
    ),
    h('span', {}, '查看楼层 →'),
  ));
}

async function renderFeed() {
  els.view.replaceChildren(...skeletonList(3));
  if (!state.categories.length) await loadCategories();
  await loadTopics();

  const searchInput = h('input', {
    id: 'feedSearchInput',
    type: 'search',
    placeholder: '搜索标题、摘要或标签…（按 / 快捷聚焦）',
    value: state.query,
    'aria-label': '搜索话题',
  });
  let timer;
  const triggerSearch = async () => {
    state.query = searchInput.value;
    await loadTopics();
    listHost.replaceChildren(...buildTopicList());
  };
  searchInput.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(triggerSearch, 240);
  });
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { clearTimeout(timer); triggerSearch(); }
  });

  const searchBar = h('div', { class: 'search-bar' },
    searchInput,
    state.query ? h('button', {
      type: 'button',
      class: 'search-clear',
      'aria-label': '清空搜索',
      onClick: async () => { searchInput.value = ''; state.query = ''; await renderFeed(); },
    }, '清空') : null,
  );

  const audienceBar = h('div', { class: 'chips', 'aria-label': '角色视角筛选' },
    ...AUDIENCE_OPTIONS.map((a) => h('button', {
      type: 'button',
      class: `chip${state.audience === a.id ? ' active' : ''}`,
      onClick: async () => { state.audience = a.id; await renderFeed(); },
    }, a.label)),
  );

  const chipBar = h('div', { class: 'chips', role: 'tablist', 'aria-label': '版块筛选' },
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
  );

  function buildTopicList() {
    if (!state.topics.length) {
      return [h('div', { class: 'card state-box' },
        h('span', {}, state.query.trim() ? '未找到匹配的话题' : '当前筛选下暂无话题'),
        h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => ensureLoggedIn(openComposeModal) }, '+ 发第一条话题'),
      )];
    }
    return state.topics.map(renderTopicCard);
  }

  const listHost = h('div', { style: 'display:flex;flex-direction:column;gap:12px;' }, ...buildTopicList());
  els.view.replaceChildren(searchBar, audienceBar, chipBar, listHost);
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
  if (!state.notifications.length) {
    els.view.replaceChildren(h('div', { class: 'card state-box' }, '暂无新消息'));
    return;
  }
  const typeLabel = { 1: '点赞', 2: '回复', 3: '提及', 7: '系统通知' };
  els.view.replaceChildren(...state.notifications.map((n) => {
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

async function renderTopic(id, scrollToBottom = false) {
  state.replyTarget = null;
  els.view.replaceChildren(...skeletonList(3));
  if (!state.categories.length) await loadCategories();
  const thread = await loadThread(id);
  if (!thread) {
    els.view.replaceChildren(h('div', { class: 'card state-box' },
      h('span', {}, '话题不存在或已移除'),
      h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => { window.location.hash = '#/feed'; } }, '返回发现流'),
    ));
    return;
  }
  const cat = catById(thread.category_id);
  const posts = thread?.post_stream?.posts || [];
  const draftKey = `cdut-flow-draft-reply-${id}`;

  const head = h('section', { class: 'card thread-head' },
    h('div', { class: 'thread-head-top' },
      h('div', { class: 'topic-top' },
        thread.pinned ? h('span', { class: 'pin-pill' }, '置顶') : null,
        cat ? h('span', { class: 'cat-pill' }, h('span', { class: 'cat-dot', style: `background:${safeColor(cat.color)}` }), cat.name) : null,
        h('span', {}, `浏览 ${thread.views ?? 0}`),
        h('span', {}, `回复 ${thread.reply_count ?? 0}`),
      ),
      h('button', {
        type: 'button',
        class: 'act-btn',
        onClick: () => ensureLoggedIn(() => openReportModal('topic', thread.id, `话题《${thread.title}》`)),
      }, '举报话题'),
    ),
    h('h2', {}, thread.title || '未命名话题'),
    Array.isArray(thread.tags) && thread.tags.length
      ? h('div', { class: 'topic-tags' }, ...thread.tags.map((tag) => h('span', { class: 'tag' }, `# ${tag}`)))
      : null,
  );

  const replyTargetHost = h('span');
  const replyTextarea = h('textarea', {
    placeholder: state.session ? `以 ${state.session.anonymousName} 匿名回复…（Ctrl+Enter 发送）` : '登录后可参与匿名回复…',
    'aria-label': '回复内容',
  });
  try {
    const savedReply = localStorage.getItem(draftKey);
    if (savedReply) replyTextarea.value = savedReply;
  } catch {}
  replyTextarea.addEventListener('input', () => {
    try {
      if (replyTextarea.value) localStorage.setItem(draftKey, replyTextarea.value);
      else localStorage.removeItem(draftKey);
    } catch {}
    replyCounter.textContent = `${replyTextarea.value.length} / 5000`;
  });

  const replyCounter = h('span', {}, `${replyTextarea.value.length} / 5000`);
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

  const postCards = posts.length
    ? posts.map((p) => {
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
            likeBtn.textContent = `${liked ? '♥' : '♡'} 赞 ${count}`;
          } catch (e) {
            showToast(e.message);
          } finally {
            likeBtn.disabled = false;
          }
        }),
      }, `${liked ? '♥' : '♡'} 赞 ${count}`);

      return h('article', { class: 'card post-card', id: `post-${p.post_number}` },
        h('div', { class: 'post-head' },
          h('div', { class: 'post-author' },
            h('span', { class: 'floor-badge' }, `#${p.post_number}`),
            h('span', {}, p.username || '匿名用户'),
            p.author_role ? h('span', { class: 'cat-pill' }, ROLE_MAP[p.author_role] || p.author_role) : null,
            p.reply_to_post_number ? h('span', { class: 'reply-ref' }, `↩ 回复 #${p.reply_to_post_number}`) : null,
          ),
          h('span', {}, formatRelative(p.created_at)),
        ),
        h('p', { class: 'post-body' }, stripTags(p.cooked || p.raw || '')),
        h('div', { class: 'post-actions' },
          likeBtn,
          h('button', {
            type: 'button',
            class: 'act-btn',
            onClick: () => {
              state.replyTarget = { postNumber: p.post_number, username: p.username || '匿名用户' };
              syncReplyTarget();
              replyTextarea.scrollIntoView({ behavior: 'smooth', block: 'center' });
              replyTextarea.focus();
            },
          }, '回复'),
          h('button', {
            type: 'button',
            class: 'act-btn act-btn-quiet',
            onClick: () => ensureLoggedIn(() => openReportModal('post', p.id, `#${p.post_number} 楼`)),
          }, '举报'),
        ),
      );
    })
    : [h('div', { class: 'card state-box' }, '暂无楼层内容')];

  const replyBox = thread.closed
    ? h('div', { class: 'card state-box' }, '该话题已锁定，暂不开放新回复')
    : h('section', { class: 'card reply-box' },
      h('div', { class: 'reply-head' },
        h('h3', {}, state.session ? `匿名回复（${state.session.anonymousName} · ${state.session.roleLabel}）` : '参与回复'),
        replyTargetHost,
      ),
      replyTextarea,
      h('div', { class: 'reply-foot' },
        replyCounter,
        h('div', { style: 'display:flex;gap:8px;align-items:center;' },
          !state.session ? h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => openLoginModal(() => renderTopic(id)) }, '先去登录') : null,
          replySubmitBtn,
        ),
      ),
    );

  els.view.replaceChildren(head, ...postCards, replyBox);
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

function renderProfile() {
  const s = state.session;
  const profileCard = h('section', { class: 'card profile-card' },
    h('div', { class: 'profile-avatar' }, s ? s.anonymousName.slice(0, 1) : '龙'),
    h('div', { class: 'profile-info' },
      h('p', { class: 'profile-name' }, s ? `${s.anonymousName} · ${s.roleLabel}` : '未登录 · 仅浏览'),
      h('p', { class: 'profile-sub' }, s ? '已完成准入核验（对外仅显示匿名号与身份标签）' : '支持本科生 / 研究生 / 教师 / 校友准入'),
    ),
    s
      ? h('button', {
        type: 'button',
        class: 'btn btn-danger',
        onClick: async () => {
          try { if (!state.demoMode) await apiPost('/auth/logout', {}); } catch {}
          saveSession(null);
          showToast('已退出登录');
          renderProfile();
        },
      }, '退出')
      : h('button', { type: 'button', class: 'btn btn-primary', onClick: () => openLoginModal() }, '登录'),
  );

  const menu = h('section', { class: 'card menu-list' },
    h('button', { type: 'button', class: 'menu-row', onClick: () => ensureLoggedIn(openComposeModal) },
      h('span', {}, '发布新话题'),
      h('small', {}, '匿名发帖 · 自动保存草稿'),
    ),
    s ? h('button', { type: 'button', class: 'menu-row', onClick: openRoleModal },
      h('span', {}, '校园身份标签'),
      h('small', {}, `${s.roleLabel} → 切换`),
    ) : null,
    h('button', { type: 'button', class: 'menu-row', onClick: () => { window.location.hash = '#/notifications'; } },
      h('span', {}, '消息与动态'),
      h('small', {}, '查看回复与通知'),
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

  const installTip = h('div', { class: 'card', style: 'font-size:13px;color:var(--text-muted);line-height:1.6;' },
    '提示：电脑端可用 / 聚焦搜索、N 发帖；手机浏览器可在菜单中选择「添加到主屏幕」，像 App 一样全屏打开。');

  els.view.replaceChildren(profileCard, menu, installTip);
}

function openModal(title, bodyNodes) {
  els.modalTitle.textContent = title;
  els.modalBody.replaceChildren(...bodyNodes);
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
    placeholder: '写下正文内容…（保持友善与尊重，切勿泄露他人隐私）',
  });
  rawInput.value = draft.raw || '';
  const rawCount = h('span', {}, `${rawInput.value.length} / 5000`);
  const msgEl = h('p', { class: 'form-msg' });
  const submitBtn = h('button', { type: 'button', class: 'btn btn-primary btn-block' }, `以 ${state.session?.anonymousName || '匿名'} 发布话题`);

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
    const tags = tagsInput.value
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 5);
    if (title.length < 3) { msgEl.textContent = '标题至少 3 个字'; return; }
    if (raw.length < 2) { msgEl.textContent = '正文至少 2 个字'; return; }
    submitBtn.disabled = true;
    msgEl.textContent = '';
    try {
      const data = await apiPost('/topics', { title, category_id: categoryId, audience, raw, tags });
      try { localStorage.removeItem(TOPIC_DRAFT_KEY); } catch {}
      closeModal();
      showToast('话题已发布');
      await loadCategories();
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
    h('div', { class: 'field' }, h('label', {}, h('span', {}, '正文'), rawCount), rawInput),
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
    '使用砚湖易办（学校统一身份认证）登录');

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
    h('div', { class: 'notice' }, '仅限成理本科生、研究生、校友与教职工。本页面绝不收集砚湖易办或统一身份认证密码；对外只显示匿名号。'),
    h('div', { class: 'section-label' }, '方式一 · 砚湖易办 / 学校统一身份认证（官方 CAS）'),
    casStatusText,
    casBtn,
    h('div', { class: 'field', style: 'margin-top:14px;' }, h('label', {}, '你的校园身份（校园邮箱 / 邀请码登录时可选，CAS 登录自动识别）'), roleSelect),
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
        casStatusText.textContent = '服务端标准 CAS 2.0/3.0 回调协议已就绪，待向学校网络与信息化处完成回调白名单登记并在服务器启用 CAS_ENABLED=true 后即刻可用；当前请先使用下方校园邮箱或邀请码登录。';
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
    state.topicId = Number(topicMatch[1]);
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

els.backBtn.addEventListener('click', () => {
  if (window.history.length > 1) window.history.back();
  else window.location.hash = state.courseId !== null ? '#/courses' : '#/feed';
});
els.refreshBtn.addEventListener('click', () => renderCurrent());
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
window.addEventListener('hashchange', () => { parseRoute(); renderCurrent(); });
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !els.modalBackdrop.hidden) {
    closeModal();
    return;
  }
  const tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !els.modalBackdrop.hidden) return;
  if (e.key === '/' && state.topicId === null && state.courseId === null) {
    const input = document.getElementById('feedSearchInput');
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
verifyStoredSession().finally(() => renderCurrent());
