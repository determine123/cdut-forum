#!/usr/bin/env node
/**
 * 成理校内论坛 · 本地联调服务端（Node 零依赖）
 *
 * 目的：在 CAS / Discourse 就绪前，先把「客户端 ↔ 真实 HTTP API」的数据流跑通。
 * 接口与 Discourse 同构，客户端 DiscourseBackend 直接指向这里即可真实联调：
 *   GET  /categories.json
 *   GET  /latest.json
 *   GET  /c/:id/l/latest.json
 *   GET  /t/:id.json
 *   GET  /search.json?q=
 *   GET  /notifications.json?recent=true
 * 准入（替代 CAS 的过渡方案，均为演示级实现）：
 *   POST /auth/email/request   { email }  → 生成一次性验证码（控制台打印，不入库明文）
 *   POST /auth/email/verify    { email, code } → 发放会话令牌
 *   POST /auth/invite/verify   { code } → 发放会话令牌
 *   GET  /api/v1/health
 *
 * 生产不变量：不保存明文密码；学号/邮箱只入服务端内存映射；匿名号对外。
 */
import http from "node:http";
import { randomUUID, randomInt, createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const VERSION = "0.9.0-local";

// 静态网页端目录（flutter build web 产物），相对本文件：server/../build/web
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

async function serveStatic(req, res, pathname) {
  // 防目录穿越：解析后必须仍在 WEB_ROOT 内
  const rel = decodeURIComponent(pathname === "/" ? "/index.html" : pathname);
  const file = path.normalize(path.join(WEB_ROOT, rel));
  if (!file.startsWith(path.normalize(WEB_ROOT))) {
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

const CATEGORIES = [
  { id: 1, name: "校园生活", slug: "campus-life", description: "食堂、宿舍、图书馆与那些说不完的成理日常", color: "#B42318", topic_count: 42 },
  { id: 2, name: "地学与自然", slug: "geo-nature", description: "马门溪龙、地质锤、成都自然博物馆", color: "#1F6B4A", topic_count: 28 },
  { id: 3, name: "科研与竞赛", slug: "research", description: "大创、ACM、数学建模与实验室日常", color: "#2563EB", topic_count: 35 },
  { id: 4, name: "社团与活动", slug: "clubs", description: "社团招新、校园活动与志愿招募", color: "#7C3AED", topic_count: 19 },
  { id: 5, name: "求职与升学", slug: "career", description: "实习、保研、考研与学长学姐经验帖", color: "#0F766E", topic_count: 31 },
  { id: 6, name: "吐槽树洞", slug: "tree-hole", description: "匿名说说心里话，保持友善与善意", color: "#9A3412", topic_count: 24 },
];

const TOPICS = [
  { id: 101, title: "成理 70 周年校庆有什么你想去的活动？", slug: "70th-anniversary-events", category_id: 1, last_poster_username: "砚湖-4821", created_at: "2026-12-24T09:30:00Z", last_posted_at: "2026-12-25T08:12:00Z", reply_count: 12, views: 486, like_count: 38, pinned: true, closed: false, tags: ["校庆", "活动"], excerpt: "七秩风华，攀登致远。校庆周的活动安排出来了，大家最期待哪一场？" },
  { id: 102, title: "成都自然博物馆的合川马门溪龙，第一次去看真的震撼", slug: "mamenchisaurus-museum", category_id: 2, last_poster_username: "地质锤-1024", created_at: "2026-12-23T14:05:00Z", last_posted_at: "2026-12-24T21:40:00Z", reply_count: 8, views: 312, like_count: 45, pinned: false, closed: false, tags: ["博物馆", "恐龙"], excerpt: "世界上知名度最高的中国恐龙就在我们学校，周末带同学去了自然博物馆。" },
  { id: 103, title: "数学建模国赛组队，缺一个会写论文的同学", slug: "math-modeling-team", category_id: 3, last_poster_username: "砚湖-2087", created_at: "2026-12-22T10:20:00Z", last_posted_at: "2026-12-24T18:02:00Z", reply_count: 15, views: 254, like_count: 12, pinned: false, closed: false, tags: ["竞赛", "组队"], excerpt: "队里已有两个编程方向，想找一位擅长论文写作和排版的同学。" },
  { id: 104, title: "二仙桥到成华大道的这条路，走了四年还是喜欢", slug: "erxianqiao-road", category_id: 1, last_poster_username: "地质锤-3301", created_at: "2026-12-21T19:10:00Z", last_posted_at: "2026-12-23T22:15:00Z", reply_count: 6, views: 198, like_count: 52, pinned: false, closed: false, tags: ["回忆", "校友"], excerpt: "毕业之后再回来，桐荫路和砚湖的荷都还在。" },
  { id: 105, title: "树洞：期末周压力好大，有人一起自习吗", slug: "final-week-tree-hole", category_id: 6, last_poster_username: "砚湖-5510", created_at: "2026-12-24T20:45:00Z", last_posted_at: "2026-12-25T07:50:00Z", reply_count: 4, views: 162, like_count: 27, pinned: false, closed: false, tags: ["树洞"], excerpt: "期末周真的顶不住，有没有一起在图书馆四楼自习的伙伴。" },
  { id: 106, title: "2027 届实习经验帖：从投简历到拿 offer", slug: "internship-experience", category_id: 5, last_poster_username: "地质锤-7788", created_at: "2026-12-19T16:30:00Z", last_posted_at: "2026-12-24T12:05:00Z", reply_count: 21, views: 531, like_count: 63, pinned: false, closed: false, tags: ["实习", "经验"], excerpt: "整理了自己秋招的经历，时间线和面试题都放在帖子里了。" },
];

const POSTS = {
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

const NOTIFICATIONS = [
  { id: 301, notification_type: 2, topic_id: 101, data: { display_username: "地质锤-1024", topic_title: "成理 70 周年校庆有什么你想去的活动？", original_post_excerpt: "回复了你的话题" }, created_at: "2026-12-25T08:12:00Z", read: false },
  { id: 302, notification_type: 1, topic_id: 102, data: { display_username: "砚湖-4821", original_post_excerpt: "赞了你的帖子" }, created_at: "2026-12-24T21:40:00Z", read: true },
  { id: 303, notification_type: 7, topic_id: 0, data: { display_username: "系统", original_post_excerpt: "欢迎来到成理校内论坛，请先阅读社区规则与隐私政策。" }, created_at: "2026-12-24T09:00:00Z", read: false },
];

// ── 准入状态（内存，仅联调）──────────────────────────────
const CAMPUS_DOMAINS = new Set(["stu.cdut.edu.cn", "cdut.edu.cn"]);
const pendingCodes = new Map(); // email → { code, expiresAt }
const sessions = new Map(); // token → { anonymousName }
// 演示邀请码：一次性，联调重跑时可用环境变量重置（CDUT_INVITE_CODE=...）
const INVITE_CODES = new Set([process.env.CDUT_INVITE_CODE || "CDUT-2026-DEMO"]);
const usedInvites = new Set();
/** 仅联调：重置已使用的邀请码（重跑测试用） */
export function resetInvites() { usedInvites.clear(); }
const ANON_PREFIXES = ["砚湖", "地质锤", "马门溪", "桐荫", "二仙桥"];

function sha256(s) {
  return createHash("sha256").update(s).digest("hex");
}

function campusEmail(email) {
  const at = String(email || "").split("@");
  if (at.length !== 2) return false;
  return CAMPUS_DOMAINS.has(at[1].toLowerCase());
}

function makeAnonName(email) {
  const prefix = ANON_PREFIXES[randomInt(0, ANON_PREFIXES.length)];
  return `${prefix}-${String(randomInt(1000, 9999))}`;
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
    if (total > 64 * 1024) throw new Error("payload too large");
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return {};
  }
}

export function createApp() {
  const routes = [];

  routes.push({
    method: "GET",
    pattern: /^\/api\/v1\/health$/,
    handler: (_req, res) => {
      sendJson(res, 200, {
        ok: true,
        service: "cdut-forum-local",
        version: VERSION,
        auth: { emailCode: true, invite: true, sso: false },
        counts: { categories: CATEGORIES.length, topics: TOPICS.length },
      });
    },
  });

  routes.push({
    method: "GET",
    pattern: /^\/categories\.json$/,
    handler: (_req, res) => sendJson(res, 200, { category_list: { categories: CATEGORIES } }),
  });

  routes.push({
    method: "GET",
    pattern: /^\/latest\.json$/,
    handler: (_req, res) => {
      const topics = [...TOPICS].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return new Date(b.last_posted_at) - new Date(a.last_posted_at);
      });
      sendJson(res, 200, { topic_list: { topics } });
    },
  });

  routes.push({
    method: "GET",
    pattern: /^\/c\/(\d+)\/l\/latest\.json$/,
    handler: (req, res, m) => {
      const id = Number(m[1]);
      const topics = TOPICS.filter((t) => t.category_id === id);
      sendJson(res, 200, { topic_list: { topics } });
    },
  });

  routes.push({
    method: "GET",
    pattern: /^\/t\/(\d+)\.json$/,
    handler: (_req, res, m) => {
      const id = Number(m[1]);
      const topic = TOPICS.find((t) => t.id === id);
      if (!topic) return sendJson(res, 404, { error: "topic not found" });
      sendJson(res, 200, { ...topic, post_stream: { posts: POSTS[id] || [] } });
    },
  });

  routes.push({
    method: "GET",
    pattern: /^\/search\.json$/,
    handler: (req, res) => {
      const url = new URL(req.url, "http://localhost");
      const q = (url.searchParams.get("q") || "").trim().toLowerCase();
      const topics = q
        ? TOPICS.filter(
            (t) =>
              t.title.toLowerCase().includes(q) ||
              t.excerpt.toLowerCase().includes(q) ||
              t.tags.some((tag) => tag.toLowerCase().includes(q)),
          )
        : [];
      sendJson(res, 200, { topics });
    },
  });

  routes.push({
    method: "GET",
    pattern: /^\/notifications\.json$/,
    handler: (_req, res) => sendJson(res, 200, { notifications: NOTIFICATIONS }),
  });

  routes.push({
    method: "POST",
    pattern: /^\/auth\/email\/request$/,
    handler: async (req, res) => {
      const body = await readBody(req);
      const email = String(body.email || "").trim().toLowerCase();
      if (!campusEmail(email)) {
        return sendJson(res, 400, { error: "仅支持成都理工大学校园邮箱（@stu.cdut.edu.cn / @cdut.edu.cn）" });
      }
      const code = String(randomInt(100000, 999999));
      pendingCodes.set(email, { code: sha256(code), expiresAt: Date.now() + 10 * 60_000 });
      // 联调：验证码打印在服务端日志，不返回给客户端（生产改走 SMTP）
      console.log(`[auth] 验证码已生成 for ${email}: ${code} (10 分钟内有效)`);
      sendJson(res, 200, { ok: true, sent: true, expiresInSeconds: 600 });
    },
  });

  routes.push({
    method: "POST",
    pattern: /^\/auth\/email\/verify$/,
    handler: async (req, res) => {
      const body = await readBody(req);
      const email = String(body.email || "").trim().toLowerCase();
      const code = String(body.code || "").trim();
      const item = pendingCodes.get(email);
      if (!campusEmail(email)) return sendJson(res, 400, { error: "仅支持成都理工大学校园邮箱" });
      if (!item) return sendJson(res, 400, { error: "请先获取验证码" });
      if (Date.now() > item.expiresAt) {
        pendingCodes.delete(email);
        return sendJson(res, 400, { error: "验证码已过期，请重新获取" });
      }
      if (item.code !== sha256(code)) return sendJson(res, 401, { error: "验证码不正确" });
      pendingCodes.delete(email);
      const token = randomUUID();
      const anonymousName = makeAnonName(email);
      sessions.set(token, { anonymousName });
      sendJson(res, 200, { ok: true, token, anonymousName });
    },
  });

  routes.push({
    method: "POST",
    pattern: /^\/auth\/invite\/reset$/,
    handler: (_req, res) => {
      usedInvites.clear();
      sendJson(res, 200, { ok: true, reset: true });
    },
  });

  routes.push({
    method: "POST",
    pattern: /^\/auth\/invite\/verify$/,
    handler: async (req, res) => {
      const body = await readBody(req);
      const code = String(body.code || "").trim();
      if (!INVITE_CODES.has(code)) return sendJson(res, 401, { error: "邀请码无效或已过期" });
      if (usedInvites.has(code)) return sendJson(res, 409, { error: "邀请码已被使用" });
      usedInvites.add(code);
      const token = randomUUID();
      const anonymousName = makeAnonName("invite");
      sessions.set(token, { anonymousName });
      sendJson(res, 200, { ok: true, token, anonymousName });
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
          console.error("[server]", err);
          return sendJson(res, 500, { error: "internal error" });
        }
      }
    }
    // 非 API 路径：尝试托管 Flutter Web 产物（网页端 / PWA）
    if (req.method === "GET" || req.method === "HEAD") {
      // API / 认证路径不回退静态
      if (url.pathname === "/api" || url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/")) {
        return sendJson(res, 404, { error: "not found" });
      }
      // 先匹配真实静态文件（manifest.json、assets 等），再回退 SPA 首页
      const served = await serveStatic(req, res, url.pathname);
      if (served) return;
      if (await serveStatic(req, res, "/index.html")) return;
    }
    sendJson(res, 404, { error: "not found" });
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 4190);
  const host = process.env.HOST || "127.0.0.1";
  http.createServer(createApp()).listen(port, host, () => {
    console.log(`cdut-forum local server v${VERSION} → http://${host}:${port}`);
  });
}
