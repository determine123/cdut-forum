#!/usr/bin/env node
/**
 * 成理校内论坛 · 过渡服务端（Node 零依赖）
 *
 * 1. Discourse 同构读/写接口（与 Android / Web / 小程序共用）：
 *    GET  /api/v1/health
 *    GET  /categories.json
 *    GET  /latest.json?audience=all|undergrad|grad|faculty|alumni
 *    GET  /c/:id/l/latest.json
 *    GET  /t/:id.json
 *    GET  /search.json?q=
 *    GET  /notifications.json?recent=true
 *    POST /topics               { title, category_id, raw, tags?, audience? }
 *    POST /t/:id/posts          { raw, reply_to_post_number? }
 *    POST /posts/:id/like
 *    POST /reports              { target_type, target_id, reason }
 *
 * 2. 准入与多角色身份（本科生 / 研究生 / 教师 / 校友）：
 *    POST /auth/email/request   { email }
 *    POST /auth/email/verify    { email, code, role? }
 *    POST /auth/invite/verify   { code, role? }
 *    GET  /auth/me
 *    POST /auth/role            { role }
 *    POST /auth/logout
 *
 * 3. 课程与教师评价（选课指南）：
 *    GET  /api/v1/courses?q=&college=&level=
 *    GET  /api/v1/courses/:id
 *    POST /api/v1/courses                 { name, teacher, college, level, credits?, schedule_hint? }
 *    POST /api/v1/courses/:id/reviews     { overall, clarity, grading, workload, semester?, comment }
 *
 * 4. 成理传承（原创笔记 / 复习提纲 / 实验经验 / 开源资料索引）：
 *    GET  /api/v1/heritage?q=&category=&level=&course_id=
 *    POST /api/v1/heritage                { title, category, level, college?, course_id?, summary, content, repo_url?, license? }
 *    POST /api/v1/heritage/:id/star
 *
 * 生产不变量：
 * - 绝不保存统一认证密码；不持久化明文邮箱/邀请码；对外仅显示匿名号与角色标签；
 * - 生产模式禁用 POST /auth/invite/reset；所有写接口强制鉴权 + 限流 + 原子持久化。
 */
import http from "node:http";
import { randomUUID, randomInt, createHash } from "node:crypto";
import { pathToFileURL, fileURLToPath } from "node:url";
import { readFile, stat, writeFile, rename, mkdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";

export const VERSION = "0.11.0";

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

const ROLE_LABELS = {
  undergrad: "本科生",
  grad: "研究生",
  faculty: "教师/教职工",
  alumni: "校友",
};

const VALID_ROLES = new Set(Object.keys(ROLE_LABELS));
const VALID_AUDIENCES = new Set(["all", "undergrad", "grad", "faculty", "alumni"]);
const VALID_LEVELS = new Set(["undergrad", "grad", "both"]);
const VALID_HERITAGE_CATS = new Set(["notes", "review", "lab", "guide", "repo"]);
const VALID_REPORT_TYPES = new Set(["topic", "post", "course_review", "heritage"]);

const SEED_CATEGORIES = [
  { id: 1, name: "校园生活", slug: "campus-life", description: "食堂、宿舍、图书馆与那些说不完的成理日常", color: "#B42318", topic_count: 42 },
  { id: 2, name: "地学与自然", slug: "geo-nature", description: "马门溪龙、地质锤、成都自然博物馆", color: "#1F6B4A", topic_count: 28 },
  { id: 3, name: "科研与竞赛", slug: "research", description: "大创、ACM、数学建模、研博学术与课题组交流", color: "#2563EB", topic_count: 35 },
  { id: 4, name: "社团与活动", slug: "clubs", description: "社团招新、校园活动与志愿招募", color: "#7C3AED", topic_count: 19 },
  { id: 5, name: "求职与升学", slug: "career", description: "实习、保研、考研、申博与学长学姐经验帖", color: "#0F766E", topic_count: 31 },
  { id: 6, name: "吐槽树洞", slug: "tree-hole", description: "匿名说说心里话，保持友善与善意", color: "#9A3412", topic_count: 24 },
];

const SEED_TOPICS = [
  { id: 101, title: "成理 70 周年校庆有什么你想去的活动？", slug: "70th-anniversary-events", category_id: 1, audience: "all", author_role: "undergrad", last_poster_username: "砚湖-4821", created_at: "2026-12-24T09:30:00Z", last_posted_at: "2026-12-25T08:12:00Z", reply_count: 12, views: 486, like_count: 38, pinned: true, closed: false, tags: ["校庆", "活动"], excerpt: "七秩风华，攀登致远。校庆周的活动安排出来了，大家最期待哪一场？" },
  { id: 102, title: "成都自然博物馆的合川马门溪龙，第一次去看真的震撼", slug: "mamenchisaurus-museum", category_id: 2, audience: "all", author_role: "undergrad", last_poster_username: "地质锤-1024", created_at: "2026-12-23T14:05:00Z", last_posted_at: "2026-12-24T21:40:00Z", reply_count: 8, views: 312, like_count: 45, pinned: false, closed: false, tags: ["博物馆", "恐龙"], excerpt: "世界上知名度最高的中国恐龙就在我们学校，周末带同学去了自然博物馆。" },
  { id: 103, title: "数学建模国赛组队，缺一个会写论文的同学", slug: "math-modeling-team", category_id: 3, audience: "undergrad", author_role: "undergrad", last_poster_username: "砚湖-2087", created_at: "2026-12-22T10:20:00Z", last_posted_at: "2026-12-24T18:02:00Z", reply_count: 15, views: 254, like_count: 12, pinned: false, closed: false, tags: ["竞赛", "组队"], excerpt: "队里已有两个编程方向，想找一位擅长论文写作和排版的同学。" },
  { id: 104, title: "二仙桥到成华大道的这条路，走了四年还是喜欢", slug: "erxianqiao-road", category_id: 1, audience: "alumni", author_role: "alumni", last_poster_username: "地质锤-3301", created_at: "2026-12-21T19:10:00Z", last_posted_at: "2026-12-23T22:15:00Z", reply_count: 6, views: 198, like_count: 52, pinned: false, closed: false, tags: ["回忆", "校友"], excerpt: "毕业之后再回来，桐荫路和砚湖的荷都还在。" },
  { id: 105, title: "树洞：期末周压力好大，有人一起自习吗", slug: "final-week-tree-hole", category_id: 6, audience: "grad", author_role: "grad", last_poster_username: "砚湖-5510", created_at: "2026-12-24T20:45:00Z", last_posted_at: "2026-12-25T07:50:00Z", reply_count: 4, views: 162, like_count: 27, pinned: false, closed: false, tags: ["树洞", "自习"], excerpt: "期末周真的顶不住，有没有一起在图书馆四楼自习的伙伴。" },
  { id: 106, title: "2027 届实习经验帖：从投简历到拿 offer", slug: "internship-experience", category_id: 5, audience: "all", author_role: "alumni", last_poster_username: "地质锤-7788", created_at: "2026-12-19T16:30:00Z", last_posted_at: "2026-12-24T12:05:00Z", reply_count: 21, views: 531, like_count: 63, pinned: false, closed: false, tags: ["实习", "经验"], excerpt: "整理了自己秋招的经历，时间线和面试题都放在帖子里了。" },
];

const SEED_POSTS = {
  101: [
    { id: 201, post_number: 1, username: "砚湖-4821", author_role: "undergrad", created_at: "2026-12-24T09:30:00Z", cooked: "校庆周活动安排出来了，最想去看校史馆开馆和新书发布会。\n\n大家都准备参加哪些？", like_count: 18 },
    { id: 202, post_number: 2, username: "地质锤-1024", author_role: "undergrad", created_at: "2026-12-24T10:15:00Z", cooked: "想看《成都理工大学校史资料汇编》新书发布会，主要是想看看老照片。", like_count: 7 },
    { id: 203, post_number: 3, username: "地质锤-3301", author_role: "alumni", created_at: "2026-12-25T08:12:00Z", cooked: "已经毕业了，准备校庆当天回校看看，砚湖的荷一定还在。", like_count: 11 },
  ],
  102: [
    { id: 211, post_number: 1, username: "地质锤-1024", author_role: "undergrad", created_at: "2026-12-23T14:05:00Z", cooked: "周末带同学去了成都自然博物馆，镇馆之宝就是合川马门溪龙化石，真的震撼。", like_count: 30 },
    { id: 212, post_number: 2, username: "砚湖-4821", author_role: "undergrad", created_at: "2026-12-24T21:40:00Z", cooked: "校徽上的小恐龙就是它。第一次去的时候以为很小，结果是亚洲保存最完整的。", like_count: 15 },
  ],
  103: [{ id: 221, post_number: 1, username: "砚湖-2087", author_role: "undergrad", created_at: "2026-12-22T10:20:00Z", cooked: "数模国赛组队，目前两个人：一个负责建模，一个负责编程，想找一位擅长论文写作和排版的同学。", like_count: 6 }],
  104: [{ id: 231, post_number: 1, username: "地质锤-3301", author_role: "alumni", created_at: "2026-12-21T19:10:00Z", cooked: "毕业之后再走二仙桥到成华大道，还是那条路，桐荫路、砚湖都还在。", like_count: 31 }],
  105: [{ id: 241, post_number: 1, username: "砚湖-5510", author_role: "grad", created_at: "2026-12-24T20:45:00Z", cooked: "期末周压力好大，每天图书馆四楼。有一起自习的伙伴吗？", like_count: 13 }],
  106: [{ id: 251, post_number: 1, username: "地质锤-7788", author_role: "alumni", created_at: "2026-12-19T16:30:00Z", cooked: "整理了一下秋招的时间线和面试题，希望能帮到学弟学妹。\n\n核心还是尽早准备简历、多做项目。", like_count: 40 }],
};

const SEED_NOTIFICATIONS = [
  { id: 301, notification_type: 2, topic_id: 101, data: { display_username: "地质锤-1024", topic_title: "成理 70 周年校庆有什么你想去的活动？", original_post_excerpt: "回复了你的话题" }, created_at: "2026-12-25T08:12:00Z", read: false },
  { id: 302, notification_type: 1, topic_id: 102, data: { display_username: "砚湖-4821", original_post_excerpt: "赞了你的帖子" }, created_at: "2026-12-24T21:40:00Z", read: true },
  { id: 303, notification_type: 7, topic_id: 0, data: { display_username: "系统", original_post_excerpt: "欢迎来到成理校内论坛，请先阅读社区规则与隐私政策。" }, created_at: "2026-12-24T09:00:00Z", read: false },
];

// 初始示例课程（不虚构真实任课教师姓名，真实教师词条由本校师生实名准入后共建）
const SEED_COURSES = [
  {
    id: 1,
    name: "普通地质学",
    teacher: "教学组（示例 · 欢迎补充任课教师）",
    college: "地球与行星科学学院",
    level: "undergrad",
    credits: 3.5,
    schedule_hint: "周一 1-2 节 / 周三 3-4 节",
    created_at: "2026-12-24T08:00:00Z",
    created_by: "系统示例",
  },
  {
    id: 2,
    name: "数据结构与算法",
    teacher: "教学组（示例 · 欢迎补充任课教师）",
    college: "计算机与网络安全学院",
    level: "undergrad",
    credits: 4.0,
    schedule_hint: "周二 3-4 节 / 周四 5-6 节",
    created_at: "2026-12-24T08:05:00Z",
    created_by: "系统示例",
  },
  {
    id: 3,
    name: "矩阵分析与工程应用",
    teacher: "研究生公共课（示例 · 欢迎补充任课教师）",
    college: "数理学院",
    level: "grad",
    credits: 3.0,
    schedule_hint: "周三 5-7 节",
    created_at: "2026-12-24T08:10:00Z",
    created_by: "系统示例",
  },
  {
    id: 4,
    name: "学术规范与论文写作",
    teacher: "研究生公共课（示例 · 欢迎补充任课教师）",
    college: "研究生院 / 各学院",
    level: "both",
    credits: 2.0,
    schedule_hint: "周五 3-4 节",
    created_at: "2026-12-24T08:15:00Z",
    created_by: "系统示例",
  },
];

const SEED_COURSE_REVIEWS = {
  1: [
    {
      id: 501,
      course_id: 1,
      username: "地质锤-1024",
      author_role: "undergrad",
      semester: "2026 秋",
      overall: 5,
      clarity: 5,
      grading: 4,
      workload: 3,
      comment: "示例评价：野外实习和标本观察非常直观，建议把三大岩特征和地质年代表整理成思维导图，期末复习会轻松很多。",
      created_at: "2026-12-24T12:00:00Z",
    },
  ],
  2: [
    {
      id: 502,
      course_id: 2,
      username: "砚湖-2087",
      author_role: "undergrad",
      semester: "2026 秋",
      overall: 5,
      clarity: 4,
      grading: 4,
      workload: 4,
      comment: "示例评价：实验课代码量不小，但认真自己写一遍链表、二叉树和图论后，对后面考研 408 和秋招面试帮助极大。",
      created_at: "2026-12-24T14:30:00Z",
    },
  ],
  3: [
    {
      id: 503,
      course_id: 3,
      username: "砚湖-5510",
      author_role: "grad",
      semester: "2026 秋",
      overall: 4,
      clarity: 4,
      grading: 4,
      workload: 3,
      comment: "示例评价：研一核心数学课，奇异值分解和矩阵求导在科研和论文里经常用到，建议平时多做课后证明题。",
      created_at: "2026-12-25T09:00:00Z",
    },
  ],
};

// 成理传承初始开源/原创指南（仅原创总结与合规开源索引，不存盗版教材与涉密试卷）
const SEED_HERITAGE = [
  {
    id: 701,
    title: "成理传承 · 共建公约与开源许可说明（必读）",
    category: "guide",
    level: "both",
    college: "全校通用",
    course_id: null,
    summary: "如何合规贡献课程笔记、实验避坑、复习提纲与开源学习仓库链接，让成理学习经验一届届传承下去。",
    content: "欢迎共建「成理传承」！为保证资料库长期安全运行，投稿请遵循以下三条原则：\n\n1. 鼓励分享：本人原创课程笔记、思维导图、复习知识点提纲、实验/大创避坑指南、开源模板（如 LaTeX 论文/实验报告模板）及合规 GitHub/Gitee 仓库链接。\n2. 严禁上传：未经授权的出版教材整本扫描件、未公开的涉密考卷/标准答案、以及任何含他人姓名/学号/联系方式的隐私文件。\n3. 许可与下架：默认推荐采用 CC BY-NC-SA 4.0 或 MIT 协议署名共享；如发现侵权内容，点击条目上的「举报 / 侵权下架」即可快速处理。",
    repo_url: "https://github.com/determine123/cdut-forum",
    license: "CC BY-NC-SA 4.0",
    author: "系统示例",
    author_role: "alumni",
    stars: 24,
    created_at: "2026-12-24T09:00:00Z",
  },
  {
    id: 702,
    title: "普通地质学 · 岩石与矿物标本速记提纲",
    category: "review",
    level: "undergrad",
    college: "地球与行星科学学院",
    course_id: 1,
    summary: "整理火成岩、沉积岩、变质岩核心结构构造与手标本肉眼识别口诀，适合考前与野外实习速查。",
    content: "一、三大岩肉眼快速区分思路：\n- 岩浆岩（火成岩）：看结晶程度与色率（花岗岩肉红/灰白粒状，玄武岩暗色致密常带气孔）。\n- 沉积岩：重点找层理构造、碎屑颗粒感与化石（砂岩触感粗糙，灰岩滴稀盐酸剧烈起泡）。\n- 变质岩：重点看定向排列的片理/片麻理构造（片岩丝绢光泽明显，大理岩重结晶糖粒状）。\n\n二、复习建议：结合课堂实习箱自己拍一组「手标本 + 关键特征标签」卡片，比死背文字快一倍。",
    repo_url: "",
    license: "CC BY-NC-SA 4.0",
    author: "地质锤-1024",
    author_role: "undergrad",
    stars: 19,
    created_at: "2026-12-24T15:20:00Z",
  },
  {
    id: 703,
    title: "数据结构上机实验与 408 衔接避坑清单",
    category: "lab",
    level: "undergrad",
    college: "计算机与网络安全学院",
    course_id: 2,
    summary: "梳理指针越界、树递归边界、Dijkstra 堆优化与时间复杂度分析常见失分点。",
    content: "1. 链表题先画草图并善用虚拟头结点（dummy head），能省掉一半空指针判断。\n2. 二叉树遍历务必同时掌握递归与非递归栈写法；层序遍历直接用队列。\n3. 排序算法不仅要会写快排/归并，还要背熟各自的时间/空间复杂度与稳定性（选择题高频）。\n4. 图论实验注意区分邻接矩阵（稠密图）与邻接表（稀疏图），避免内存超限。",
    repo_url: "",
    license: "MIT",
    author: "砚湖-2087",
    author_role: "undergrad",
    stars: 16,
    created_at: "2026-12-24T17:10:00Z",
  },
  {
    id: 704,
    title: "研一新生学术工具链：文献管理、LaTeX 排版与开题准备",
    category: "guide",
    level: "grad",
    college: "全校研究生通用",
    course_id: 4,
    summary: "从 Zotero 文献库搭建、校内图书馆数据库检索到组会汇报与开题报告结构模板。",
    content: "一、文献检索与管理：\n- 优先通过学校图书馆校外访问通道使用 Web of Science / CNKI / IEEE / ScienceDirect。\n- 推荐 Zotero 搭配 PDF 批注与 BibTeX 导出，按「精读 / 泛读 / 写综述引用」分目录。\n\n二、组会与开题：\n- 每次汇报讲清 3 件事：要解决什么问题 → 现有方法的局限 → 本周实验进展与下周计划。\n- 提前一学期关注学院开题与盲审格式规范，尽早用规范模板写作，避免临交稿返工。",
    repo_url: "",
    license: "CC BY-NC-SA 4.0",
    author: "砚湖-5510",
    author_role: "grad",
    stars: 21,
    created_at: "2026-12-25T10:15:00Z",
  },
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

function inferRoleFromEmail(email, requestedRole) {
  if (VALID_ROLES.has(requestedRole)) return requestedRole;
  const domain = String(email || "").split("@")[1]?.toLowerCase() || "";
  if (domain === "cdut.edu.cn") return "faculty";
  return "undergrad";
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

function isSafeHttpsUrl(raw) {
  if (!raw) return true;
  try {
    const u = new URL(String(raw));
    return u.protocol === "https:";
  } catch {
    return false;
  }
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function summarizeCourse(course, reviews) {
  const list = Array.isArray(reviews) ? reviews : [];
  const count = list.length;
  if (!count) {
    return {
      ...course,
      review_count: 0,
      avg_overall: 0,
      avg_clarity: 0,
      avg_grading: 0,
      avg_workload: 0,
    };
  }
  const sum = list.reduce(
    (acc, r) => ({
      overall: acc.overall + (Number(r.overall) || 0),
      clarity: acc.clarity + (Number(r.clarity) || 0),
      grading: acc.grading + (Number(r.grading) || 0),
      workload: acc.workload + (Number(r.workload) || 0),
    }),
    { overall: 0, clarity: 0, grading: 0, workload: 0 },
  );
  return {
    ...course,
    review_count: count,
    avg_overall: round1(sum.overall / count),
    avg_clarity: round1(sum.clarity / count),
    avg_grading: round1(sum.grading / count),
    avg_workload: round1(sum.workload / count),
  };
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
    courses: structuredClone(SEED_COURSES),
    courseReviews: structuredClone(SEED_COURSE_REVIEWS),
    heritage: structuredClone(SEED_HERITAGE),
    heritageStars: {}, // String(heritageId) -> [anonymousName]
    sessions: {}, // token -> { anonymousName, role, createdAt }
    likes: {}, // String(postId) -> [anonymousName]
    reports: [],
    usedInviteHashes: [],
    nextTopicId: 107,
    nextPostId: 260,
    nextNotifId: 310,
    nextCourseId: 10,
    nextReviewId: 520,
    nextHeritageId: 720,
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
      courses: Array.isArray(parsed.courses) && parsed.courses.length ? parsed.courses : base.courses,
      courseReviews: parsed.courseReviews && typeof parsed.courseReviews === "object" ? parsed.courseReviews : base.courseReviews,
      heritage: Array.isArray(parsed.heritage) && parsed.heritage.length ? parsed.heritage : base.heritage,
      heritageStars: parsed.heritageStars && typeof parsed.heritageStars === "object" ? parsed.heritageStars : {},
      sessions: parsed.sessions && typeof parsed.sessions === "object" ? parsed.sessions : {},
      likes: parsed.likes && typeof parsed.likes === "object" ? parsed.likes : {},
      reports: Array.isArray(parsed.reports) ? parsed.reports : [],
      usedInviteHashes: Array.isArray(parsed.usedInviteHashes) ? parsed.usedInviteHashes : [],
      nextTopicId: Number(parsed.nextTopicId) || base.nextTopicId,
      nextPostId: Number(parsed.nextPostId) || base.nextPostId,
      nextNotifId: Number(parsed.nextNotifId) || base.nextNotifId,
      nextCourseId: Number(parsed.nextCourseId) || base.nextCourseId,
      nextReviewId: Number(parsed.nextReviewId) || base.nextReviewId,
      nextHeritageId: Number(parsed.nextHeritageId) || base.nextHeritageId,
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
  const pendingCodes = new Map();
  const rateBuckets = new Map();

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

  function getSession(req) {
    const token = getToken(req);
    const s = token ? store.sessions[token] : null;
    if (!s) return null;
    const role = VALID_ROLES.has(s.role) ? s.role : "undergrad";
    return { token, anonymousName: s.anonymousName, role, roleLabel: ROLE_LABELS[role] };
  }

  function requireSession(req, res) {
    const session = getSession(req);
    if (!session) {
      sendJson(res, 401, { error: "请先完成校园邮箱或邀请码登录" });
      return null;
    }
    return session;
  }

  function findPostLocation(postId) {
    for (const [tid, list] of Object.entries(store.posts)) {
      const idx = list.findIndex((p) => p.id === postId);
      if (idx !== -1) return { topicId: Number(tid), post: list[idx] };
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
        features: {
          createTopic: true,
          reply: true,
          like: true,
          report: true,
          courses: true,
          heritage: true,
          roles: true,
        },
        counts: {
          categories: store.categories.length,
          topics: store.topics.length,
          courses: store.courses.length,
          heritage: store.heritage.length,
        },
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
    handler: (req, res) => {
      const url = new URL(req.url, "http://localhost");
      const audience = (url.searchParams.get("audience") || "all").trim();
      const topics = store.topics
        .filter((t) => {
          if (!audience || audience === "all") return true;
          const ta = t.audience || "all";
          return ta === audience || ta === "all";
        })
        .sort((a, b) => {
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
      const url = new URL(req.url, "http://localhost");
      const audience = (url.searchParams.get("audience") || "all").trim();
      const topics = store.topics
        .filter((t) => {
          if (t.category_id !== id) return false;
          if (!audience || audience === "all") return true;
          const ta = t.audience || "all";
          return ta === audience || ta === "all";
        })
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
      const session = getSession(req);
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

  // ── 准入与角色身份 ──────────────────────────────────────

  routes.push({
    method: "GET",
    pattern: /^\/auth\/me$/,
    handler: (req, res) => {
      const session = getSession(req);
      if (!session) return sendJson(res, 200, { ok: true, authenticated: false });
      sendJson(res, 200, {
        ok: true,
        authenticated: true,
        anonymousName: session.anonymousName,
        role: session.role,
        roleLabel: session.roleLabel,
      });
    },
  });

  routes.push({
    method: "POST",
    pattern: /^\/auth\/role$/,
    handler: async (req, res) => {
      const session = requireSession(req, res);
      if (!session) return;
      const body = await readBody(req);
      const role = String(body.role || "").trim();
      if (!VALID_ROLES.has(role)) {
        return sendJson(res, 400, { error: "无效的身份类型（仅支持 undergrad / grad / faculty / alumni）" });
      }
      store.sessions[session.token].role = role;
      await persist();
      sendJson(res, 200, { ok: true, role, roleLabel: ROLE_LABELS[role] });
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
      const role = inferRoleFromEmail(email, String(body.role || "").trim());
      store.sessions[token] = { anonymousName, role, createdAt: new Date().toISOString() };
      await persist();
      sendJson(res, 200, { ok: true, token, anonymousName, role, roleLabel: ROLE_LABELS[role] });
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
      const reqRole = String(body.role || "").trim();
      const role = VALID_ROLES.has(reqRole) ? reqRole : "alumni";
      store.sessions[token] = { anonymousName, role, createdAt: new Date().toISOString() };
      await persist();
      sendJson(res, 200, { ok: true, token, anonymousName, role, roleLabel: ROLE_LABELS[role] });
    },
  });

  // ── 社区发帖 / 回帖 / 点赞 / 举报 ────────────────────────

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
      const audienceRaw = String(body.audience || "all").trim();
      const audience = VALID_AUDIENCES.has(audienceRaw) ? audienceRaw : "all";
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
        audience,
        author_role: session.role,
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
        author_role: session.role,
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
        author_role: session.role,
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
      if (store.notifications.length > 100) store.notifications.length = 100;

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
      if (!VALID_REPORT_TYPES.has(targetType)) {
        return sendJson(res, 400, { error: "无效的举报对象类型" });
      }
      if (!Number.isInteger(targetId) || targetId <= 0) {
        return sendJson(res, 400, { error: "无效的举报对象 ID" });
      }
      if (reason.length < 2 || reason.length > 300) {
        return sendJson(res, 400, { error: "请填写 2 到 300 字的举报或申诉说明" });
      }
      const report = {
        id: store.nextReportId++,
        target_type: targetType,
        target_id: targetId,
        reason,
        reporter: session.anonymousName,
        reporter_role: session.role,
        created_at: new Date().toISOString(),
      };
      store.reports.push(report);
      await persist();
      sendJson(res, 201, { ok: true, id: report.id });
    },
  });

  // ── 课程与教师评价（选课指南）────────────────────────────

  routes.push({
    method: "GET",
    pattern: /^\/api\/v1\/courses$/,
    handler: (req, res) => {
      const url = new URL(req.url, "http://localhost");
      const q = (url.searchParams.get("q") || "").trim().toLowerCase();
      const level = (url.searchParams.get("level") || "").trim();
      const college = (url.searchParams.get("college") || "").trim().toLowerCase();
      const courses = store.courses
        .filter((c) => {
          if (level && level !== "all" && c.level !== level && c.level !== "both") return false;
          if (college && !String(c.college || "").toLowerCase().includes(college)) return false;
          if (!q) return true;
          return (
            c.name.toLowerCase().includes(q) ||
            c.teacher.toLowerCase().includes(q) ||
            (c.college || "").toLowerCase().includes(q)
          );
        })
        .map((c) => summarizeCourse(c, store.courseReviews[c.id]))
        .sort((a, b) => (b.review_count - a.review_count) || (b.avg_overall - a.avg_overall));
      sendJson(res, 200, { ok: true, courses });
    },
  });

  routes.push({
    method: "GET",
    pattern: /^\/api\/v1\/courses\/(\d+)$/,
    handler: (_req, res, m) => {
      const id = Number(m[1]);
      const course = store.courses.find((c) => c.id === id);
      if (!course) return sendJson(res, 404, { error: "课程不存在" });
      const reviews = [...(store.courseReviews[id] || [])].sort(
        (a, b) => new Date(b.created_at) - new Date(a.created_at),
      );
      const heritage = store.heritage.filter((h) => h.course_id === id);
      sendJson(res, 200, {
        ok: true,
        course: summarizeCourse(course, reviews),
        reviews,
        heritage,
      });
    },
  });

  routes.push({
    method: "POST",
    pattern: /^\/api\/v1\/courses$/,
    handler: async (req, res) => {
      const session = requireSession(req, res);
      if (!session) return;
      if (!checkRate(`write:${session.token}`, 10, 60_000)) {
        return sendJson(res, 429, { error: "操作过于频繁，请稍后再试" });
      }
      const body = await readBody(req);
      const name = String(body.name || "").trim();
      const teacher = String(body.teacher || "").trim();
      const college = String(body.college || "").trim() || "全校公选 / 其他";
      const level = VALID_LEVELS.has(body.level) ? body.level : "undergrad";
      const credits = Number(body.credits);
      const scheduleHint = String(body.schedule_hint || "").trim().slice(0, 80);

      if (name.length < 2 || name.length > 60) {
        return sendJson(res, 400, { error: "课程名称需在 2 到 60 字之间" });
      }
      if (teacher.length < 1 || teacher.length > 40) {
        return sendJson(res, 400, { error: "请填写任课教师或教学组名称（1-40 字）" });
      }
      const course = {
        id: store.nextCourseId++,
        name,
        teacher,
        college: college.slice(0, 40),
        level,
        credits: Number.isFinite(credits) && credits > 0 && credits <= 20 ? round1(credits) : 2.0,
        schedule_hint: scheduleHint,
        created_at: new Date().toISOString(),
        created_by: session.anonymousName,
      };
      store.courses.push(course);
      store.courseReviews[course.id] = [];
      await persist();
      sendJson(res, 201, { ok: true, course: summarizeCourse(course, []) });
    },
  });

  routes.push({
    method: "POST",
    pattern: /^\/api\/v1\/courses\/(\d+)\/reviews$/,
    handler: async (req, res, m) => {
      const session = requireSession(req, res);
      if (!session) return;
      if (!checkRate(`write:${session.token}`, 10, 60_000)) {
        return sendJson(res, 429, { error: "提交过于频繁，请稍后再试" });
      }
      const courseId = Number(m[1]);
      const course = store.courses.find((c) => c.id === courseId);
      if (!course) return sendJson(res, 404, { error: "课程不存在" });

      const body = await readBody(req);
      const overall = Number(body.overall);
      const clarity = Number(body.clarity);
      const grading = Number(body.grading);
      const workload = Number(body.workload);
      const semester = String(body.semester || "").trim().slice(0, 24) || "近期学期";
      const comment = String(body.comment || "").trim();

      const validScore = (v) => Number.isInteger(v) && v >= 1 && v <= 5;
      if (!validScore(overall) || !validScore(clarity) || !validScore(grading) || !validScore(workload)) {
        return sendJson(res, 400, { error: "各评分维度须为 1 到 5 的整数" });
      }
      if (comment.length < 5 || comment.length > 2000) {
        return sendJson(res, 400, { error: "课程评价内容需在 5 到 2000 字之间，请客观描述授课与考核体验" });
      }

      const list = store.courseReviews[courseId] || (store.courseReviews[courseId] = []);
      const review = {
        id: store.nextReviewId++,
        course_id: courseId,
        username: session.anonymousName,
        author_role: session.role,
        semester,
        overall,
        clarity,
        grading,
        workload,
        comment,
        created_at: new Date().toISOString(),
      };
      list.unshift(review);
      await persist();
      sendJson(res, 201, { ok: true, review, course: summarizeCourse(course, list) });
    },
  });

  // ── 成理传承（学习资料与经验共享库）──────────────────────

  routes.push({
    method: "GET",
    pattern: /^\/api\/v1\/heritage$/,
    handler: (req, res) => {
      const url = new URL(req.url, "http://localhost");
      const q = (url.searchParams.get("q") || "").trim().toLowerCase();
      const cat = (url.searchParams.get("category") || "").trim();
      const level = (url.searchParams.get("level") || "").trim();
      const courseId = Number(url.searchParams.get("course_id") || 0);
      const session = getSession(req);

      const items = store.heritage
        .filter((item) => {
          if (cat && cat !== "all" && item.category !== cat) return false;
          if (level && level !== "all" && item.level !== level && item.level !== "both") return false;
          if (courseId > 0 && item.course_id !== courseId) return false;
          if (!q) return true;
          return (
            item.title.toLowerCase().includes(q) ||
            (item.summary || "").toLowerCase().includes(q) ||
            (item.college || "").toLowerCase().includes(q) ||
            (item.content || "").toLowerCase().includes(q)
          );
        })
        .sort((a, b) => (b.stars - a.stars) || (new Date(b.created_at) - new Date(a.created_at)))
        .map((item) => {
          const starrers = store.heritageStars[String(item.id)] || [];
          return session ? { ...item, starred_by_me: starrers.includes(session.anonymousName) } : item;
        });

      sendJson(res, 200, { ok: true, items });
    },
  });

  routes.push({
    method: "POST",
    pattern: /^\/api\/v1\/heritage$/,
    handler: async (req, res) => {
      const session = requireSession(req, res);
      if (!session) return;
      if (!checkRate(`write:${session.token}`, 10, 60_000)) {
        return sendJson(res, 429, { error: "投稿过于频繁，请稍后再试" });
      }
      const body = await readBody(req);
      const title = String(body.title || "").trim();
      const category = VALID_HERITAGE_CATS.has(body.category) ? body.category : "notes";
      const level = VALID_LEVELS.has(body.level) ? body.level : "both";
      const college = String(body.college || "").trim().slice(0, 40) || "全校通用";
      const courseIdRaw = Number(body.course_id);
      const courseId = Number.isInteger(courseIdRaw) && store.courses.some((c) => c.id === courseIdRaw) ? courseIdRaw : null;
      const summary = String(body.summary || "").trim();
      const content = String(body.content || "").trim();
      const repoUrl = String(body.repo_url || "").trim();
      const license = String(body.license || "CC BY-NC-SA 4.0").trim().slice(0, 32);

      if (title.length < 3 || title.length > 100) {
        return sendJson(res, 400, { error: "标题需在 3 到 100 字之间" });
      }
      if (content.length < 10 || content.length > 8000) {
        return sendJson(res, 400, { error: "传承正文需在 10 到 8000 字之间" });
      }
      if (!isSafeHttpsUrl(repoUrl)) {
        return sendJson(res, 400, { error: "开源仓库或外链必须以 https:// 开头" });
      }

      const item = {
        id: store.nextHeritageId++,
        title,
        category,
        level,
        college,
        course_id: courseId,
        summary: summary ? summary.slice(0, 180) : makeExcerpt(content),
        content,
        repo_url: repoUrl,
        license,
        author: session.anonymousName,
        author_role: session.role,
        stars: 0,
        created_at: new Date().toISOString(),
      };
      store.heritage.unshift(item);
      await persist();
      sendJson(res, 201, { ok: true, item });
    },
  });

  routes.push({
    method: "POST",
    pattern: /^\/api\/v1\/heritage\/(\d+)\/star$/,
    handler: async (req, res, m) => {
      const session = requireSession(req, res);
      if (!session) return;
      if (!checkRate(`act:${session.token}`, 30, 60_000)) {
        return sendJson(res, 429, { error: "操作过于频繁，请稍后再试" });
      }
      const id = Number(m[1]);
      const item = store.heritage.find((h) => h.id === id);
      if (!item) return sendJson(res, 404, { error: "资料条目不存在" });

      const key = String(id);
      const list = store.heritageStars[key] || (store.heritageStars[key] = []);
      const idx = list.indexOf(session.anonymousName);
      let starred;
      if (idx === -1) {
        list.push(session.anonymousName);
        item.stars = (item.stars || 0) + 1;
        starred = true;
      } else {
        list.splice(idx, 1);
        item.stars = Math.max(0, (item.stars || 0) - 1);
        starred = false;
      }
      await persist();
      sendJson(res, 200, { ok: true, id, starred, stars: item.stars });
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
