#!/usr/bin/env node
/**
 * 成理校内论坛 · 过渡服务端（Node 零依赖）
 *
 * 接口与 Discourse 同构，同源托管网页端（web-flow/ 或 build/web/）：
 *   GET  /api/v1/health
 *   GET  /categories.json
 *   GET  /latest.json
 *   GET  /c/:id/l/latest.json
 *   GET  /t/:id.json
 *   GET  /search.json?q=
 *   GET  /notifications.json?recent=true
 * 准入（替代 CAS 的过渡方案）：
 *   POST /auth/email/request   { email }        → 生成一次性验证码（日志打印，不返回客户端）
 *   POST /auth/email/verify    { email, code }  → 发放会话令牌与匿名号
 *   POST /auth/invite/verify   { code }         → 发放会话令牌与匿名号
 *   GET  /auth/me                               → 校验当前会话状态
 *   POST /auth/logout                           → 注销当前会话
 * 社区写操作（需登录会话，Header: Authorization: Bearer <token> 或 X-Session-Token: <token>）：
 *   POST /topics               { title, category_id, raw, tags? }  → 发布新话题（含 1 楼）
 *   POST /t/:id/posts          { raw, reply_to_post_number? }      → 回复话题（追加楼层）
 *   POST /posts/:id/like                                           → 点赞 / 取消点赞
 *   POST /reports              { target_type, target_id, reason }  → 提交内容举报
 *
 * 生产不变量：
 * - 不保存明文密码；不持久化明文邮箱/学号；对外仅返回随机匿名号；
 * - 生产模式（NODE_ENV=production）禁用演示重置接口 POST /auth/invite/reset；
 * - 配置 DATA_FILE 时原子落盘持久化，重启不丢数据。
 */
import http from "node:http";
import { randomUUID, randomInt, createHash } from "node:crypto";
import { pathToFileURL, fileURLToPath } from "node:url";
import { readFile, stat, writeFile, rename, mkdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";

export const VERSION = "0.10.0";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const WEB_ROOT = process.env.WEB_ROOT || path.join(__dirname, "..", "build", "web");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

const SEED_CATEGORIES = [
  { id: 1, name: "校园生活", slug: "campus-life", description: "食堂、宿舍、图书馆与那些说不完的成理日常", color: "#B42318", topic_count: 42 },
  { id: 2, name: "地学与自然", slug: "geo-nature", description: "马门溪龙、地质锤、成都自然博物馆", color: "#1F6B4A", topic_count: 28 },
  { id: 3, name: "科研与竞赛", slug: "research", description: "大创、ACM、数学建模与实验室日常", color: "#2563EB", topic_count: 35 },
  { id: 4, name: "社团与活动", slug: "clubs", description: "社团招新、校园活动与志愿招募", color: "#7C3AED", topic_count: 19 },
  { id: 5, name: "求职与升学", slug: "career", description: "实习、保研、考研与学长学姐经验帖", color: "#0F766E", topic_count: 31 },
  { id: 6, name: "吐槽树洞", slug: "tree-hole", description: "匿名说说心里话，保持友善与善意", color: "#9A3412", topic_count: 24 },
];

const SEED_TOPICS = [
  { id: 101, title: "成理 70 周年校庆有什么你想去的活动？", slug: "70th-anniversary-events", category_id: 1, last_poster_username: "砚湖-4821", created_at: "2026-12-24T09:30:00Z", last_posted_at: "2026-12-25T08:12:00Z", reply_count: 12, views: 486, like_count: 38, pinned: true, closed: false, tags: ["校庆", "活动"], excerpt: "七秩风华，攀登致远。校庆周的活动安排出来了，大家最期待哪一场？" },
  { id: 102, title: "成都自然博物馆的合川马门溪龙，第一次去看真的震撼", slug: "mamenchisaurus-museum", category_id: 2, last_poster_username: "地质锤-1024", created_at: "2026-12-23T14:05:00Z", last_posted_at: "2026-12-24T21:40:00Z", reply_count: 8, views: 312, like_count: 45, pinned: false, closed: false, tags: ["博物馆", "恐龙"], excerpt: "世界上知名度最高的中国恐龙就在我们学校，周末带同学去了自然博物馆。" },
  { id: 103, title: "数学建模国赛组队，缺一个会写论文的同学", slug: "math-modeling-team", category_id: 3, last_poster_username: "砚湖-2087", created_at: "2026-12-22T10:20:00Z", last_posted_at: "2026-12-24T18:02:00Z", reply_count: 15, views: 254, like_count: 12, pinned: false, closed: false, tags: ["竞赛", "组队"], excerpt: "队里已有两个编程方向，想找一位擅长论文写作和排版的同学。" },
  { id: 104, title: "二仙桥到成华大道的这条路，走了四年还是喜欢", slug: "erxianqiao-road", category_id: 1, last_poster_username: "地质锤-3301", created_at: "2026-12-21T19:10:00Z", last_posted_at: "2026-12-23T22:15:00Z", reply_count: 6, views: 198, like_count: 52, pinned: false, closed: false, tags: ["回忆", "校友"], excerpt: "毕业之后再回来，桐荫路和砚湖的荷都还在。" },
  { id: 105, title: "树洞：期末周压力好大，有人一起自习吗", slug: "final-week-tree-hole", category_id: 6, last_poster_username: "砚湖-5510", created_at: "2026-12-24T20:45:00Z", last_posted_at: "2026-12-25T07:50:00Z", reply_count: 4, views: 162, like_count: 27, pinned: false, closed: false, tags: ["树洞"], excerpt: "期末周真的顶不住，有没有一起在图书馆四楼自习的伙伴。" },
  { id: 106, title: "2027 届实习经验帖：从投简历到拿 offer", slug: "internship-experience", category_id: 5, last_poster_username: "地质锤-7788", created_at: "2026-12-19T16:30:00Z", last_posted_at: "2026-12-24T12:05:00Z", reply_count: 21, views: 531, like_count: 63, pinned: false, closed: false, tags: ["实习", "经验"], excerpt: "整理了自己秋招的经历，时间线和面试题都放在帖子里了。" },
];

const SEED_POSTS = {
  101: [
    { id: 201, post_number: 1, username: "砚湖-4821", created_at: "2026-12-24T09:30:00Z", cooked: "校庆周活动安排出来了，最想去看校史馆开馆和新书发布会。\n\n大家都准备参加哪些？", like_count: 18 },
    { id: 202, post_number: 2, username: "地质锤-1024", created_at: "2026-12-24T10:15:00Z", cooked: "想看《成都理工大学校史资料汇编》新书发布会，主要是想看看老照片。", like_count: 7 },
    { id: 203, post_number: 3, username: "地质锤-3301", created_at: "2026-12-25T08:12:00Z", cooked: "已经毕业了，准备校庆当天回校看看，砚湖的荷一定还在。", like_count: 11 },
  ],
  102: [
    { id: 211, post_number: 1, username: "地质锤-1024", created_at: "2026-12-23T14:05:00Z", cooked: "周末带同学去了成都自然博物馆，镇馆之宝就是合川马门溪龙化石，真的震撼。", like_count: 30 },
    { id: 212, post_number: 2, username: "砚湖-4821", created_at: "2026-12-24T21:40:00Z", cooked: "校徽上的小恐龙就是它。第一次去的时候以为很小，结果是亚洲保存最完整的。", like_count: 15 },
  ],
  103: [{ id: 221, post_number: 1, username: "砚湖-2087", created_at: "2026-12-22T10:20:00Z", cooked: "数模国赛组队，目前两个人：一个负责建模，一个负责编程，想找一位擅长论文写作和排版的同学。", like_count: 6 }],
  104: [{ id: 231, post_number: 1, username: "地质锤-3301", created_at: "2026-12-21T19:10:00Z", cooked: "毕业之后再走二仙桥到成华大道，还是那条路，桐荫路、砚湖都还在。", like_count: 31 }],
  105: [{ id: 241, post_number: 1, username: "砚湖-5510", created_at: "2026-12-24T20:45:00Z", cooked: "期末周压力好大，每天图书馆四楼。有一起自习的伙伴吗？", like_count: 13 }],
  106: [{ id: 251, post_number: 1, username: "地质锤-7788", created_at: "2026-12-19T16:30:00Z", cooked: "整理了一下秋招的时间线和面试题，希望能帮到学弟学妹。\n\n核心还是尽早准备简历、多做项目。", like_count: 40 }],
};

const SEED_NOTIFICATIONS = [
  { id: 301, notification_type: 2, topic_id: 101, data: { display_username: "地质锤-1024", topic_title: "成理 70 周年校庆有什么你想去的活动？", original_post_excerpt: "回复了你的话题" }, created_at: "2026-12-25T08:12:00Z", read: false },
  { id: 302, notification_type: 1, topic_id: 102, data: { display_username: "砚湖-4821", original_post_excerpt: "赞了你的帖子" }, created_at: "2026-12-24T21:40:00Z", read: true },
  { id: 303, notification_type: 7, topic_id: 0, data: { display_username: "系统", original_post_excerpt: "欢迎来到成理校内论坛，请先阅读社区规则与隐私政策。" }, created_at: "2026-12-24T09:00:00Z", read: false },
];

const CAMPUS_DOMAINS = new Set(["stu.cdut.edu.cn", "cdut.edu.cn"]);
const ANON_PREFIXES = ["砚湖", "地质锤", "马门溪", "桐荫", "二仙桥"];

function sha256(s) {
  return createHash("sha256").update(String(s)).digest("hex");
}

function campusEmail(email) {
  const at = String(email || "").split("@");
  if (at.length !== 2) return false;
  return CAMPUS_DOMAINS.has(at[1].toLowerCase());
}

function makeAnonName() {
  const prefix = ANON_PREFIXES[randomInt(0, ANON_PREFIXES.length)];
  return `${prefix}-${String(randomInt(1000, 9999))}`;
}

function makeSlug(title, id) {
  const ascii = String(title || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return ascii || `topic-${id}`;
}

function makeExcerpt(raw) {
  const clean = String(raw || "").replace(/\s+/g, " ").trim();
  return clean.length > 120 ? `${clean.slice(0, 120)}…` : clean;
}

function parseInviteCodes(raw) {
  const source = raw || "CDUT-2026-DEMO";
  return new Set(
    String(source)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

function sendJson(res, status, body) {
  const data = Buffer.from(JSON.stringify(body), "utf8");
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": data.length,
    "Cache-Control": "no-store",
  });
  res.end(data);
}

async function readBody(req) {
  const chunks = [];
  let total = 0;
  for await (const c of req) {
    total += c.length;
    if (total > 64 * 1024) {
      const err = new Error("payload too large");
      err.status = 413;
      throw err;
    }
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function getClientIp(req) {
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.trim()) {
    return xff.split(",")[0].trim();
  }
  return req.socket?.remoteAddress || "unknown";
}

function getToken(req) {
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  const hdr = req.headers["x-session-token"];
  return typeof hdr === "string" ? hdr.trim() : "";
}

async function serveStatic(req, res, pathname, webRoot) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname === "/" ? "/index.html" : pathname);
  } catch {
    res.writeHead(400).end();
    return true;
  }
  const root = path.resolve(webRoot);
  const relPath = decoded.replace(/^\/+/, "");
  const file = path.resolve(root, relPath);
  const rel = path.relative(root, file);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    res.writeHead(403).end();
    return true;
  }
  try {
    const info = await stat(file);
    if (info.isDirectory()) return false;
    const data = await readFile(file);
    const type = MIME[path.extname(file).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, {
      "Content-Type": type,
      "Content-Length": data.length,
      "Cache-Control": pathname === "/sw.js" ? "no-cache" : "public, max-age=300",
    });
    res.end(data);
    return true;
  } catch {
    return false;
  }
}

// 兼容旧测试导出（指向最近一次 createApp 的重置钩子）
let latestResetInvites = () => {};
export function resetInvites() {
  latestResetInvites();
}

function loadStore(dataFile) {
  const fresh = () => ({
    categories: structuredClone(SEED_CATEGORIES),
    topics: structuredClone(SEED_TOPICS),
    posts: structuredClone(SEED_POSTS),
    notifications: structuredClone(SEED_NOTIFICATIONS),
    sessions: {}, // token -> { anonymousName, createdAt }
    likes: {}, // String(postId) -> [anonymousName]
    reports: [], // { id, target_type, target_id, reason, reporter, created_at }
    usedInviteHashes: [], // sha256(inviteCode)
    nextTopicId: 107,
    nextPostId: 260,
    nextNotifId: 310,
    nextReportId: 1,
  });

  if (!dataFile) return fresh();
  try {
    const raw = readFileSync(dataFile, "utf8");
    const parsed = JSON.parse(raw);
    const base = fresh();
    return {
      categories: Array.isArray(parsed.categories) && parsed.categories.length ? parsed.categories : base.categories,
      topics: Array.isArray(parsed.topics) ? parsed.topics : base.topics,
      posts: parsed.posts && typeof parsed.posts === "object" ? parsed.posts : base.posts,
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : base.notifications,
      sessions: parsed.sessions && typeof parsed.sessions === "object" ? parsed.sessions : {},
      likes: parsed.likes && typeof parsed.likes === "object" ? parsed.likes : {},
      reports: Array.isArray(parsed.reports) ? parsed.reports : [],
      usedInviteHashes: Array.isArray(parsed.usedInviteHashes) ? parsed.usedInviteHashes : [],
      nextTopicId: Number(parsed.nextTopicId) || base.nextTopicId,
      nextPostId: Number(parsed.nextPostId) || base.nextPostId,
      nextNotifId: Number(parsed.nextNotifId) || base.nextNotifId,
      nextReportId: Number(parsed.nextReportId) || base.nextReportId,
    };
  } catch (err) {
    if (err && err.code !== "ENOENT") {
      console.error(`[store] 读取 ${dataFile} 失败，使用初始种子数据:`, err.message);
    }
    return fresh();
  }
}

export function createApp(options = {}) {
  const webRoot = options.webRoot || process.env.WEB_ROOT || WEB_ROOT;
  const dataFile = options.dataFile !== undefined ? options.dataFile : (process.env.DATA_FILE || "");
  const isProd = options.isProd !== undefined ? options.isProd : (process.env.NODE_ENV === "production");
  const allowDevReset = options.allowDevReset !== undefined
    ? options.allowDevReset
    : (!isProd || process.env.ENABLE_DEV_RESET === "1");
  const enableRateLimit = options.rateLimit !== undefined
    ? options.rateLimit
    : (process.env.DISABLE_RATE_LIMIT !== "1");
  const inviteCodes = parseInviteCodes(options.inviteCode ?? process.env.CDUT_INVITE_CODE);

  const store = loadStore(dataFile);
  const usedInviteHashes = new Set(store.usedInviteHashes);
  const pendingCodes = new Map(); // emailHash -> { codeHash, expiresAt, lastSentAt }
  const rateBuckets = new Map(); // key -> number[] timestamps

  // 串行原子落盘队列（避免并发写损坏文件）
  let saveChain = Promise.resolve();
  function persist() {
    if (!dataFile) return Promise.resolve();
    store.usedInviteHashes = Array.from(usedInviteHashes);
    const payload = JSON.stringify(store, null, 2);
    saveChain = saveChain
      .then(async () => {
        await mkdir(path.dirname(dataFile), { recursive: true });
        const tmp = `${dataFile}.${process.pid}.${Date.now()}.tmp`;
        await writeFile(tmp, payload, { encoding: "utf8", mode: 0o640 });
        await rename(tmp, dataFile);
      })
      .catch((err) => {
        console.error("[store] 持久化写入失败:", err);
      });
    return saveChain;
  }

  latestResetInvites = () => {
    usedInviteHashes.clear();
    void persist();
  };

  function checkRate(key, limit, windowMs) {
    if (!enableRateLimit) return true;
    const now = Date.now();
    const list = (rateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (list.length >= limit) {
      rateBuckets.set(key, list);
      return false;
    }
    list.push(now);
    rateBuckets.set(key, list);
    if (rateBuckets.size > 2000) {
      for (const [k, v] of rateBuckets) {
        if (!v.length || now - v[v.length - 1] > 5 * 60_000) rateBuckets.delete(k);
      }
    }
    return true;
  }

  function requireSession(req, res) {
    const token = getToken(req);
    const session = token ? store.sessions[token] : null;
    if (!session) {
      sendJson(res, 401, { error: "请先完成校园邮箱或邀请码登录" });
      return null;
    }
    return { token, ...session };
  }

  function findPostLocation(postId) {
    for (const [tid, list] of Object.entries(store.posts)) {
      const idx = list.findIndex((p) => p.id === postId);
      if (idx !== -1) {
        return { topicId: Number(tid), post: list[idx] };
      }
    }
    return null;
  }

  const routes = [];

  routes.push({
    method: "GET",
    pattern: /^\/api\/v1\/health$/,
    handler: (_req, res) => {
      sendJson(res, 200, {
        ok: true,
        service: "cdut-forum-local",
        version: VERSION,
        persistence: Boolean(dataFile),
        auth: { emailCode: true, invite: true, sso: false },
        features: { createTopic: true, reply: true, like: true, report: true },
        counts: { categories: store.categories.length, topics: store.topics.length },
      });
    },
  });

  routes.push({
    method: "GET",
    pattern: /^\/categories\.json$/,
    handler: (_req, res) => sendJson(res, 200, { category_list: { categories: store.categories } }),
  });

  routes.push({
    method: "GET",
    pattern: /^\/latest\.json$/,
    handler: (_req, res) => {
      const topics = [...store.topics].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return new Date(b.last_posted_at) - new Date(a.last_posted_at);
      });
      sendJson(res, 200, { topic_list: { topics } });
    },
  });

  routes.push({
    method: "GET",
    pattern: /^\/c\/(\d+)\/l\/latest\.json$/,
    handler: (_req, res, m) => {
      const id = Number(m[1]);
      const topics = store.topics
        .filter((t) => t.category_id === id)
        .sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return new Date(b.last_posted_at) - new Date(a.last_posted_at);
        });
      sendJson(res, 200, { topic_list: { topics } });
    },
  });

  routes.push({
    method: "GET",
    pattern: /^\/t\/(\d+)\.json$/,
    handler: (req, res, m) => {
      const id = Number(m[1]);
      const topic = store.topics.find((t) => t.id === id);
      if (!topic) return sendJson(res, 404, { error: "topic not found" });
      topic.views = (topic.views || 0) + 1;
      const token = getToken(req);
      const session = token ? store.sessions[token] : null;
      const posts = (store.posts[id] || []).map((p) => {
        const likers = store.likes[String(p.id)] || [];
        return session ? { ...p, liked_by_me: likers.includes(session.anonymousName) } : p;
      });
      sendJson(res, 200, { ...topic, post_stream: { posts } });
    },
  });

  routes.push({
    method: "GET",
    pattern: /^\/search\.json$/,
    handler: (req, res) => {
      const url = new URL(req.url, "http://localhost");
      const q = (url.searchParams.get("q") || "").trim().toLowerCase();
      const topics = q
        ? store.topics.filter(
            (t) =>
              t.title.toLowerCase().includes(q) ||
              (t.excerpt || "").toLowerCase().includes(q) ||
              (t.tags || []).some((tag) => tag.toLowerCase().includes(q)),
          )
        : [];
      sendJson(res, 200, { topics });
    },
  });

  routes.push({
    method: "GET",
    pattern: /^\/notifications\.json$/,
    handler: (_req, res) => {
      const list = [...store.notifications].sort(
        (a, b) => new Date(b.created_at) - new Date(a.created_at),
      );
      sendJson(res, 200, { notifications: list.slice(0, 50) });
    },
  });

  routes.push({
    method: "GET",
    pattern: /^\/auth\/me$/,
    handler: (req, res) => {
      const token = getToken(req);
      const session = token ? store.sessions[token] : null;
      if (!session) return sendJson(res, 200, { ok: true, authenticated: false });
      sendJson(res, 200, { ok: true, authenticated: true, anonymousName: session.anonymousName });
    },
  });

  routes.push({
    method: "POST",
    pattern: /^\/auth\/logout$/,
    handler: async (req, res) => {
      const token = getToken(req);
      if (token && store.sessions[token]) {
        delete store.sessions[token];
        await persist();
      }
      sendJson(res, 200, { ok: true });
    },
  });

  routes.push({
    method: "POST",
    pattern: /^\/auth\/email\/request$/,
    handler: async (req, res) => {
      if (!checkRate(`email_req:${getClientIp(req)}`, 5, 60_000)) {
        return sendJson(res, 429, { error: "验证码请求过于频繁，请 1 分钟后再试" });
      }
      const body = await readBody(req);
      const email = String(body.email || "").trim().toLowerCase();
      if (!campusEmail(email)) {
        return sendJson(res, 400, { error: "仅支持成都理工大学校园邮箱（@stu.cdut.edu.cn / @cdut.edu.cn）" });
      }
      const emailKey = sha256(email);
      const prev = pendingCodes.get(emailKey);
      if (enableRateLimit && prev && Date.now() - prev.lastSentAt < 60_000) {
        return sendJson(res, 429, { error: "请 60 秒后再重新获取验证码" });
      }
      const code = String(randomInt(100000, 999999));
      pendingCodes.set(emailKey, {
        codeHash: sha256(code),
        expiresAt: Date.now() + 10 * 60_000,
        lastSentAt: Date.now(),
      });
      // 联调：验证码打印在服务端日志，不返回给客户端（生产接 SMTP 后改为发信）
      console.log(`[auth] 验证码已生成 for ${email}: ${code} (10 分钟内有效)`);
      sendJson(res, 200, { ok: true, sent: true, expiresInSeconds: 600 });
    },
  });

  routes.push({
    method: "POST",
    pattern: /^\/auth\/email\/verify$/,
    handler: async (req, res) => {
      if (!checkRate(`auth_verify:${getClientIp(req)}`, 15, 60_000)) {
        return sendJson(res, 429, { error: "尝试次数过多，请稍后再试" });
      }
      const body = await readBody(req);
      const email = String(body.email || "").trim().toLowerCase();
      const code = String(body.code || "").trim();
      const emailKey = sha256(email);
      const item = pendingCodes.get(emailKey);
      if (!campusEmail(email)) return sendJson(res, 400, { error: "仅支持成都理工大学校园邮箱" });
      if (!item) return sendJson(res, 400, { error: "请先获取验证码" });
      if (Date.now() > item.expiresAt) {
        pendingCodes.delete(emailKey);
        return sendJson(res, 400, { error: "验证码已过期，请重新获取" });
      }
      if (item.codeHash !== sha256(code)) return sendJson(res, 401, { error: "验证码不正确" });
      pendingCodes.delete(emailKey);
      const token = randomUUID();
      const anonymousName = makeAnonName();
      store.sessions[token] = { anonymousName, createdAt: new Date().toISOString() };
      await persist();
      sendJson(res, 200, { ok: true, token, anonymousName });
    },
  });

  routes.push({
    method: "POST",
    pattern: /^\/auth\/invite\/reset$/,
    handler: async (_req, res) => {
      if (!allowDevReset) {
        return sendJson(res, 403, { error: "disabled in production" });
      }
      usedInviteHashes.clear();
      await persist();
      sendJson(res, 200, { ok: true, reset: true });
    },
  });

  routes.push({
    method: "POST",
    pattern: /^\/auth\/invite\/verify$/,
    handler: async (req, res) => {
      if (!checkRate(`auth_verify:${getClientIp(req)}`, 15, 60_000)) {
        return sendJson(res, 429, { error: "尝试次数过多，请稍后再试" });
      }
      const body = await readBody(req);
      const code = String(body.code || "").trim();
      if (!inviteCodes.has(code)) return sendJson(res, 401, { error: "邀请码无效或已过期" });
      const codeHash = sha256(code);
      if (usedInviteHashes.has(codeHash)) return sendJson(res, 409, { error: "邀请码已被使用" });
      usedInviteHashes.add(codeHash);
      const token = randomUUID();
      const anonymousName = makeAnonName();
      store.sessions[token] = { anonymousName, createdAt: new Date().toISOString() };
      await persist();
      sendJson(res, 200, { ok: true, token, anonymousName });
    },
  });

  // ── 社区写接口（需登录会话）──────────────────────────────

  routes.push({
    method: "POST",
    pattern: /^\/topics$/,
    handler: async (req, res) => {
      const session = requireSession(req, res);
      if (!session) return;
      if (!checkRate(`write:${session.token}`, 10, 60_000)) {
        return sendJson(res, 429, { error: "发帖过于频繁，请稍后再试" });
      }
      const body = await readBody(req);
      const title = String(body.title || "").trim();
      const raw = String(body.raw || "").trim();
      const categoryId = Number(body.category_id);
      const cat = store.categories.find((c) => c.id === categoryId);
      if (!cat) return sendJson(res, 400, { error: "请选择有效的版块" });
      if (title.length < 3 || title.length > 120) {
        return sendJson(res, 400, { error: "标题长度需在 3 到 120 字之间" });
      }
      if (raw.length < 2 || raw.length > 5000) {
        return sendJson(res, 400, { error: "正文长度需在 2 到 5000 字之间" });
      }
      const tags = Array.isArray(body.tags)
        ? body.tags
            .map((t) => String(t || "").trim())
            .filter((t) => t.length > 0 && t.length <= 16)
            .slice(0, 5)
        : [];

      const now = new Date().toISOString();
      const topicId = store.nextTopicId++;
      const postId = store.nextPostId++;
      const topic = {
        id: topicId,
        title,
        slug: makeSlug(title, topicId),
        category_id: categoryId,
        last_poster_username: session.anonymousName,
        created_at: now,
        last_posted_at: now,
        reply_count: 0,
        views: 1,
        like_count: 0,
        pinned: false,
        closed: false,
        tags,
        excerpt: makeExcerpt(raw),
      };
      const post = {
        id: postId,
        post_number: 1,
        username: session.anonymousName,
        created_at: now,
        cooked: raw,
        like_count: 0,
      };
      store.topics.push(topic);
      store.posts[topicId] = [post];
      cat.topic_count = (cat.topic_count || 0) + 1;
      await persist();
      sendJson(res, 201, { ok: true, topic, post });
    },
  });

  routes.push({
    method: "POST",
    pattern: /^\/t\/(\d+)\/posts$/,
    handler: async (req, res, m) => {
      const session = requireSession(req, res);
      if (!session) return;
      if (!checkRate(`write:${session.token}`, 10, 60_000)) {
        return sendJson(res, 429, { error: "回复过于频繁，请稍后再试" });
      }
      const topicId = Number(m[1]);
      const topic = store.topics.find((t) => t.id === topicId);
      if (!topic) return sendJson(res, 404, { error: "话题不存在" });
      if (topic.closed) return sendJson(res, 403, { error: "该话题已锁定，无法回复" });

      const body = await readBody(req);
      const raw = String(body.raw || "").trim();
      if (raw.length < 1 || raw.length > 5000) {
        return sendJson(res, 400, { error: "回复内容需在 1 到 5000 字之间" });
      }

      const list = store.posts[topicId] || (store.posts[topicId] = []);
      const postNumber = list.length ? list[list.length - 1].post_number + 1 : 1;
      const now = new Date().toISOString();
      const post = {
        id: store.nextPostId++,
        post_number: postNumber,
        username: session.anonymousName,
        created_at: now,
        cooked: raw,
        like_count: 0,
      };
      const replyTo = Number(body.reply_to_post_number);
      if (Number.isInteger(replyTo) && replyTo > 0 && replyTo < postNumber) {
        post.reply_to_post_number = replyTo;
      }

      list.push(post);
      topic.reply_count = (topic.reply_count || 0) + 1;
      topic.last_posted_at = now;
      topic.last_poster_username = session.anonymousName;

      store.notifications.unshift({
        id: store.nextNotifId++,
        notification_type: 2,
        topic_id: topicId,
        data: {
          display_username: session.anonymousName,
          topic_title: topic.title,
          original_post_excerpt: `回复了话题《${topic.title}》`,
        },
        created_at: now,
        read: false,
      });
      if (store.notifications.length > 100) {
        store.notifications.length = 100;
      }

      await persist();
      sendJson(res, 201, { ok: true, post, topic });
    },
  });

  routes.push({
    method: "POST",
    pattern: /^\/posts\/(\d+)\/like$/,
    handler: async (req, res, m) => {
      const session = requireSession(req, res);
      if (!session) return;
      if (!checkRate(`act:${session.token}`, 30, 60_000)) {
        return sendJson(res, 429, { error: "操作过于频繁，请稍后再试" });
      }
      const postId = Number(m[1]);
      const loc = findPostLocation(postId);
      if (!loc) return sendJson(res, 404, { error: "楼层不存在" });

      const key = String(postId);
      const likers = store.likes[key] || (store.likes[key] = []);
      const idx = likers.indexOf(session.anonymousName);
      let liked;
      if (idx === -1) {
        likers.push(session.anonymousName);
        loc.post.like_count = (loc.post.like_count || 0) + 1;
        liked = true;
      } else {
        likers.splice(idx, 1);
        loc.post.like_count = Math.max(0, (loc.post.like_count || 0) - 1);
        liked = false;
      }
      if (loc.post.post_number === 1) {
        const topic = store.topics.find((t) => t.id === loc.topicId);
        if (topic) {
          topic.like_count = Math.max(0, (topic.like_count || 0) + (liked ? 1 : -1));
        }
      }
      await persist();
      sendJson(res, 200, { ok: true, post_id: postId, liked, like_count: loc.post.like_count });
    },
  });

  routes.push({
    method: "POST",
    pattern: /^\/reports$/,
    handler: async (req, res) => {
      const session = requireSession(req, res);
      if (!session) return;
      if (!checkRate(`act:${session.token}`, 30, 60_000)) {
        return sendJson(res, 429, { error: "提交过于频繁，请稍后再试" });
      }
      const body = await readBody(req);
      const targetType = String(body.target_type || "").trim();
      const targetId = Number(body.target_id);
      const reason = String(body.reason || "").trim();
      if (targetType !== "topic" && targetType !== "post") {
        return sendJson(res, 400, { error: "无效的举报对象类型" });
      }
      if (!Number.isInteger(targetId) || targetId <= 0) {
        return sendJson(res, 400, { error: "无效的举报对象 ID" });
      }
      if (reason.length < 2 || reason.length > 300) {
        return sendJson(res, 400, { error: "请填写 2 到 300 字的举报说明" });
      }
      const report = {
        id: store.nextReportId++,
        target_type: targetType,
        target_id: targetId,
        reason,
        reporter: session.anonymousName,
        created_at: new Date().toISOString(),
      };
      store.reports.push(report);
      await persist();
      sendJson(res, 201, { ok: true, id: report.id });
    },
  });

  return async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    for (const route of routes) {
      if (route.method !== req.method) continue;
      const m = route.pattern.exec(url.pathname);
      if (m) {
        try {
          return await route.handler(req, res, m);
        } catch (err) {
          if (err && err.status === 413) {
            return sendJson(res, 413, { error: "请求体过大" });
          }
          console.error("[server]", err);
          return sendJson(res, 500, { error: "internal error" });
        }
      }
    }
    if (req.method === "GET" || req.method === "HEAD") {
      if (
        url.pathname === "/api" ||
        url.pathname.startsWith("/api/") ||
        url.pathname.startsWith("/auth/") ||
        url.pathname === "/topics" ||
        url.pathname === "/reports" ||
        url.pathname.startsWith("/posts/")
      ) {
        return sendJson(res, 404, { error: "not found" });
      }
      const served = await serveStatic(req, res, url.pathname, webRoot);
      if (served) return;
      if (await serveStatic(req, res, "/index.html", webRoot)) return;
    }
    sendJson(res, 404, { error: "not found" });
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 4190);
  const host = process.env.HOST || "127.0.0.1";
  http.createServer(createApp()).listen(port, host, () => {
    console.log(`cdut-forum server v${VERSION} → http://${host}:${port} (web=${WEB_ROOT}, data=${process.env.DATA_FILE || "memory"})`);
  });
}
