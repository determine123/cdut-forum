#!/usr/bin/env node
/**
 * 成理校内论坛 · 过渡服务端（Node 零依赖）
 *
 * 1. Discourse 同构读/写接口（与 Android / Web / 小程序共用）
 * 2. 准入与多角色身份（本科生 / 研究生 / 教师 / 校友；支持原生 SMTP 真发信与动态邀请码）
 * 3. 课程与教师评价（选课指南）+ 成理传承（资料共享库）
 * 4. 轻量审核与管理后台（受 ADMIN_TOKEN 保护）：
 *    GET  /api/v1/admin/overview
 *    GET  /api/v1/admin/reports
 *    POST /api/v1/admin/reports/:id/resolve   { action: "dismiss"|"remove"|"lock", note? }
 *    GET  /api/v1/admin/invites
 *    POST /api/v1/admin/invites               { count?, note? }
 *    GET  /api/v1/admin/audit
 *
 * 生产不变量：
 * - 绝不保存统一认证密码；不持久化明文邮箱/明文邀请码；对外仅显示匿名号与角色标签；
 * - 生产模式禁用 POST /auth/invite/reset；未配置 ADMIN_TOKEN 时管理接口默认关闭（503）。
 */
import http from "node:http";
import { randomUUID, randomInt, randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { gzipSync } from "node:zlib";
import { pathToFileURL, fileURLToPath } from "node:url";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { getSmtpConfig, sendSmtpMail } from "./smtp.mjs";
import { createStore } from "./store.mjs";
import {
  DEFAULT_CAS_BASE,
  getCasConfig,
  buildCasLoginUrl,
  buildCasLogoutUrl,
  hashCasAccount,
  mapCasRole,
  validateCasTicket,
} from "./cas.mjs";

export const VERSION = "0.15.0";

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
const VALID_RESOLVE_ACTIONS = new Set(["dismiss", "remove", "lock"]);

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
  { id: 107, title: "课题组春季大创 / 本科毕设招新交流贴（地学计算与 AI 方向）", slug: "lab-recruitment-demo", category_id: 3, audience: "faculty", author_role: "faculty", last_poster_username: "桐荫-6012", created_at: "2026-12-24T11:00:00Z", last_posted_at: "2026-12-25T09:10:00Z", reply_count: 3, views: 214, like_count: 29, pinned: false, closed: false, tags: ["课题组", "大创", "教研"], excerpt: "欢迎对科学计算、遥感解译或工程开发有兴趣的本科生与研一同学留言交流方向与前置技能。" },
  { id: 108, title: "研一第一学期复盘：怎么高效读英文文献和准备组会 PPT", slug: "grad-first-semester-review", category_id: 3, audience: "grad", author_role: "grad", last_poster_username: "马门溪-3190", created_at: "2026-12-23T18:20:00Z", last_posted_at: "2026-12-25T06:40:00Z", reply_count: 9, views: 287, like_count: 41, pinned: false, closed: false, tags: ["研一", "文献", "组会"], excerpt: "刚走完研一第一个学期，把 Zotero 分类、三遍精读法和组会汇报模板整理出来分享给大家。" },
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
  106: [{ id: 251, post_number: 1, username: "地质锤-7788", author_role: "alumni", created_at: "2026-12-19T16:30:00Z", cooked: "## 秋招时间线\n- **7–8 月**：打磨简历 + 刷高频算法与八股\n- **9–10 月**：密集投递与面试复盘\n\n> 核心还是尽早准备简历、把 1–2 个项目讲透，祝成理学弟学妹都能拿到理想 offer！", like_count: 40 }],
  107: [{ id: 261, post_number: 1, username: "桐荫-6012", author_role: "faculty", created_at: "2026-12-24T11:00:00Z", cooked: "### 课题组开放交流方向（示例）\n1. 遥感影像与地质灾害识别\n2. 高性能科学计算与 Python / C++ 工具链\n\n欢迎大二、大三想做 **大创 / 竞赛 / 毕设** 的同学在下方匿名提问，也欢迎研一同学交流科研节奏。", like_count: 29 }],
  108: [{ id: 262, post_number: 1, username: "马门溪-3190", author_role: "grad", created_at: "2026-12-23T18:20:00Z", cooked: "### 我的三遍读论文法\n- **第一遍（5 分钟）**：只看标题、摘要、图表和结论，判断值不值得精读。\n- **第二遍（30 分钟）**：梳理方法流程，把不懂的公式标出来。\n- **第三遍**：对照开源代码跑通最小复现，把笔记同步整理进「成理传承」。\n\n> 组会 PPT 记住一页一个核心图表，比堆满文字效果好很多。", like_count: 41 }],
};

const SEED_NOTIFICATIONS = [
  { id: 301, notification_type: 2, topic_id: 101, data: { display_username: "地质锤-1024", topic_title: "成理 70 周年校庆有什么你想去的活动？", original_post_excerpt: "回复了你的话题" }, created_at: "2026-12-25T08:12:00Z", read: false },
  { id: 302, notification_type: 1, topic_id: 102, data: { display_username: "砚湖-4821", original_post_excerpt: "赞了你的帖子" }, created_at: "2026-12-24T21:40:00Z", read: true },
  { id: 303, notification_type: 7, topic_id: 0, data: { display_username: "系统", original_post_excerpt: "欢迎来到成理校内论坛，请先阅读社区规则与隐私政策。" }, created_at: "2026-12-24T09:00:00Z", read: false },
];

const SEED_COURSES = [
  { id: 1, name: "普通地质学", teacher: "教学组（示例 · 欢迎补充任课教师）", college: "地球与行星科学学院", level: "undergrad", credits: 3.5, schedule_hint: "周一 1-2 节 / 周三 3-4 节", created_at: "2026-12-24T08:00:00Z", created_by: "系统示例" },
  { id: 2, name: "数据结构与算法", teacher: "教学组（示例 · 欢迎补充任课教师）", college: "计算机与网络安全学院", level: "undergrad", credits: 4.0, schedule_hint: "周二 3-4 节 / 周四 5-6 节", created_at: "2026-12-24T08:05:00Z", created_by: "系统示例" },
  { id: 3, name: "矩阵分析与工程应用", teacher: "研究生公共课（示例 · 欢迎补充任课教师）", college: "数理学院", level: "grad", credits: 3.0, schedule_hint: "周三 5-7 节", created_at: "2026-12-24T08:10:00Z", created_by: "系统示例" },
  { id: 4, name: "学术规范与论文写作", teacher: "研究生公共课（示例 · 欢迎补充任课教师）", college: "研究生院 / 各学院", level: "both", credits: 2.0, schedule_hint: "周五 3-4 节", created_at: "2026-12-24T08:15:00Z", created_by: "系统示例" },
];

const SEED_COURSE_REVIEWS = {
  1: [{ id: 501, course_id: 1, username: "地质锤-1024", author_role: "undergrad", semester: "2026 秋", overall: 5, clarity: 5, grading: 4, workload: 3, comment: "示例评价：野外实习和标本观察非常直观，建议把三大岩特征和地质年代表整理成思维导图，期末复习会轻松很多。", created_at: "2026-12-24T12:00:00Z" }],
  2: [{ id: 502, course_id: 2, username: "砚湖-2087", author_role: "undergrad", semester: "2026 秋", overall: 5, clarity: 4, grading: 4, workload: 4, comment: "示例评价：实验课代码量不小，但认真自己写一遍链表、二叉树和图论后，对后面考研 408 和秋招面试帮助极大。", created_at: "2026-12-24T14:30:00Z" }],
  3: [{ id: 503, course_id: 3, username: "砚湖-5510", author_role: "grad", semester: "2026 秋", overall: 4, clarity: 4, grading: 4, workload: 3, comment: "示例评价：研一核心数学课，奇异值分解和矩阵求导在科研和论文里经常用到，建议平时多做课后证明题。", created_at: "2026-12-25T09:00:00Z" }],
};

const SEED_HERITAGE = [
  { id: 701, title: "成理传承 · 共建公约与开源许可说明（必读）", category: "guide", level: "both", college: "全校通用", course_id: null, summary: "如何合规贡献课程笔记、实验避坑、复习提纲与开源学习仓库链接，让成理学习经验一届届传承下去。", content: "欢迎共建「成理传承」！为保证资料库长期安全运行，投稿请遵循以下三条原则：\n\n1. 鼓励分享：本人原创课程笔记、思维导图、复习知识点提纲、实验/大创避坑指南、开源模板（如 LaTeX 论文/实验报告模板）及合规 GitHub/Gitee 仓库链接。\n2. 严禁上传：未经授权的出版教材整本扫描件、未公开的涉密考卷/标准答案、以及任何含他人姓名/学号/联系方式的隐私文件。\n3. 许可与下架：默认推荐采用 CC BY-NC-SA 4.0 或 MIT 协议署名共享；如发现侵权内容，点击条目上的「举报 / 侵权下架」即可快速处理。", repo_url: "https://github.com/determine123/cdut-forum", license: "CC BY-NC-SA 4.0", author: "系统示例", author_role: "alumni", stars: 24, created_at: "2026-12-24T09:00:00Z" },
  { id: 702, title: "普通地质学 · 岩石与矿物标本速记提纲", category: "review", level: "undergrad", college: "地球与行星科学学院", course_id: 1, summary: "整理火成岩、沉积岩、变质岩核心结构构造与手标本肉眼识别口诀，适合考前与野外实习速查。", content: "一、三大岩肉眼快速区分思路：\n- 岩浆岩（火成岩）：看结晶程度与色率（花岗岩肉红/灰白粒状，玄武岩暗色致密常带气孔）。\n- 沉积岩：重点找层理构造、碎屑颗粒感与化石（砂岩触感粗糙，灰岩滴稀盐酸剧烈起泡）。\n- 变质岩：重点看定向排列的片理/片麻理构造（片岩丝绢光泽明显，大理岩重结晶糖粒状）。\n\n二、复习建议：结合课堂实习箱自己拍一组「手标本 + 关键特征标签」卡片，比死背文字快一倍。", repo_url: "", license: "CC BY-NC-SA 4.0", author: "地质锤-1024", author_role: "undergrad", stars: 19, created_at: "2026-12-24T15:20:00Z" },
  { id: 703, title: "数据结构上机实验与 408 衔接避坑清单", category: "lab", level: "undergrad", college: "计算机与网络安全学院", course_id: 2, summary: "梳理指针越界、树递归边界、Dijkstra 堆优化与时间复杂度分析常见失分点。", content: "1. 链表题先画草图并善用虚拟头结点（dummy head），能省掉一半空指针判断。\n2. 二叉树遍历务必同时掌握递归与非递归栈写法；层序遍历直接用队列。\n3. 排序算法不仅要会写快排/归并，还要背熟各自的时间/空间复杂度与稳定性（选择题高频）。\n4. 图论实验注意区分邻接矩阵（稠密图）与邻接表（稀疏图），避免内存超限。", repo_url: "", license: "MIT", author: "砚湖-2087", author_role: "undergrad", stars: 16, created_at: "2026-12-24T17:10:00Z" },
  { id: 704, title: "研一新生学术工具链：文献管理、LaTeX 排版与开题准备", category: "guide", level: "grad", college: "全校研究生通用", course_id: 4, summary: "从 Zotero 文献库搭建、校内图书馆数据库检索到组会汇报与开题报告结构模板。", content: "一、文献检索与管理：\n- 优先通过学校图书馆校外访问通道使用 Web of Science / CNKI / IEEE / ScienceDirect。\n- 推荐 Zotero 搭配 PDF 批注与 BibTeX 导出，按「精读 / 泛读 / 写综述引用」分目录。\n\n二、组会与开题：\n- 每次汇报讲清 3 件事：要解决什么问题 → 现有方法的局限 → 本周实验进展与下周计划。\n- 提前一学期关注学院开题与盲审格式规范，尽早用规范模板写作，避免临交稿返工。", repo_url: "", license: "CC BY-NC-SA 4.0", author: "砚湖-5510", author_role: "grad", stars: 21, created_at: "2026-12-25T10:15:00Z" },
];

const CAMPUS_DOMAINS = new Set(["stu.cdut.edu.cn", "cdut.edu.cn"]);
const ANON_PREFIXES = ["砚湖", "地质锤", "马门溪", "桐荫", "二仙桥"];

function sha256(s) {
  return createHash("sha256").update(String(s)).digest("hex");
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ""), "utf8");
  const bb = Buffer.from(String(b || ""), "utf8");
  if (!ba.length || ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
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
    return { ...course, review_count: 0, avg_overall: 0, avg_clarity: 0, avg_grading: 0, avg_workload: 0 };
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

function isCompressible(type) {
  return /^(text\/|application\/(json|javascript|manifest\+json)|image\/svg\+xml)/i.test(String(type || ""));
}

function sendJson(res, status, body, req) {
  const raw = Buffer.from(JSON.stringify(body), "utf8");
  const acceptEnc = String(req?.headers?.["accept-encoding"] || "");
  if (raw.length > 1024 && acceptEnc.includes("gzip")) {
    const gz = gzipSync(raw);
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Encoding": "gzip",
      "Vary": "Accept-Encoding",
      "Content-Length": gz.length,
      "Cache-Control": "no-store",
    });
    res.end(gz);
    return;
  }
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": raw.length,
    "Cache-Control": "no-store",
  });
  res.end(raw);
}

function sortTopics(list, sortMode) {
  return [...list].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (sortMode === "newest") return new Date(b.created_at) - new Date(a.created_at);
    if (sortMode === "likes") return (b.like_count || 0) - (a.like_count || 0);
    if (sortMode === "views") return (b.views || 0) - (a.views || 0);
    return new Date(b.last_posted_at) - new Date(a.last_posted_at);
  });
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
  if (typeof xff === "string" && xff.trim()) return xff.split(",")[0].trim();
  return req.socket?.remoteAddress || "unknown";
}

function getToken(req) {
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  const hdr = req.headers["x-session-token"];
  return typeof hdr === "string" ? hdr.trim() : "";
}

function getAdminToken(req) {
  const hdr = req.headers["x-admin-token"];
  if (typeof hdr === "string" && hdr.trim()) return hdr.trim();
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return "";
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
    const acceptEnc = String(req.headers["accept-encoding"] || "");
    const headers = {
      "Content-Type": type,
      "Cache-Control": pathname === "/sw.js" ? "no-cache" : "public, max-age=300",
    };
    if (data.length > 1024 && isCompressible(type) && acceptEnc.includes("gzip")) {
      const gz = gzipSync(data);
      headers["Content-Encoding"] = "gzip";
      headers.Vary = "Accept-Encoding";
      headers["Content-Length"] = gz.length;
      res.writeHead(200, headers);
      res.end(gz);
      return true;
    }
    headers["Content-Length"] = data.length;
    res.writeHead(200, headers);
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

function createSeedStore() {
  return {
    categories: structuredClone(SEED_CATEGORIES),
    topics: structuredClone(SEED_TOPICS),
    posts: structuredClone(SEED_POSTS),
    notifications: structuredClone(SEED_NOTIFICATIONS),
    courses: structuredClone(SEED_COURSES),
    courseReviews: structuredClone(SEED_COURSE_REVIEWS),
    heritage: structuredClone(SEED_HERITAGE),
    heritageStars: {},
    sessions: {},
    likes: {},
    reports: [],
    dynamicInvites: [], // { id, hash, hint, note, used, created_at, used_at }
    auditLogs: [], // { id, action, target_type, target_id, note, created_at }
    casMappings: {}, // hmac(salt, account) -> { anonymousName, role, updated_at }
    usedInviteHashes: [],
    nextTopicId: 109,
    nextPostId: 270,
    nextNotifId: 310,
    nextCourseId: 10,
    nextReviewId: 520,
    nextHeritageId: 720,
    nextReportId: 1,
    nextInviteId: 1,
    nextAuditId: 1,
  };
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
  const adminToken = String(options.adminToken !== undefined ? options.adminToken : (process.env.ADMIN_TOKEN || "")).trim();
  const smtpConfig = options.smtp !== undefined ? options.smtp : getSmtpConfig(process.env);
  const mailSender = options.sendMail || (smtpConfig ? (msg) => sendSmtpMail(smtpConfig, msg) : null);
  const casConfig = options.cas !== undefined ? options.cas : getCasConfig(process.env);
  const casFetch = options.casFetch || fetch;

  const storage = createStore({ dataFile, createSeed: createSeedStore });
  const store = storage.data;
  const usedInviteHashes = new Set(store.usedInviteHashes);
  const pendingCodes = new Map();
  const pendingCasCodes = new Map(); // one-time code -> { anonymousName, role, expiresAt }
  const usedCasTickets = new Map(); // ticket -> expiresAt (防重放)
  const rateBuckets = new Map();

  function persist(keys) {
    store.usedInviteHashes = Array.from(usedInviteHashes);
    return storage.persist(keys);
  }

  latestResetInvites = () => {
    usedInviteHashes.clear();
    void persist(["usedInviteHashes"]);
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

  function requireAdmin(req, res) {
    if (!adminToken) {
      sendJson(res, 503, { error: "未配置管理员令牌（ADMIN_TOKEN），管理后台已关闭" });
      return false;
    }
    const provided = getAdminToken(req);
    if (!safeEqual(provided, adminToken)) {
      if (!checkRate(`admin_fail:${getClientIp(req)}`, 10, 60_000)) {
        sendJson(res, 429, { error: "管理员验证失败次数过多，请稍后再试" });
        return false;
      }
      sendJson(res, 401, { error: "管理员令牌无效" });
      return false;
    }
    return true;
  }

  function recordAudit(action, targetType, targetId, note) {
    store.auditLogs.unshift({
      id: store.nextAuditId++,
      action,
      target_type: targetType,
      target_id: targetId,
      note: String(note || "").slice(0, 200),
      created_at: new Date().toISOString(),
    });
    if (store.auditLogs.length > 200) store.auditLogs.length = 200;
  }

  function findPostLocation(postId) {
    for (const [tid, list] of Object.entries(store.posts)) {
      const idx = list.findIndex((p) => p.id === postId);
      if (idx !== -1) return { topicId: Number(tid), idx, post: list[idx] };
    }
    return null;
  }

  function previewReportTarget(report) {
    const id = report.target_id;
    if (report.target_type === "topic") {
      const t = store.topics.find((x) => x.id === id);
      return t ? `话题 #${id}《${t.title}》（${t.closed ? "已锁定" : "正常"}）` : `话题 #${id}（已移除）`;
    }
    if (report.target_type === "post") {
      const loc = findPostLocation(id);
      return loc ? `楼层 #${loc.post.post_number}（话题 #${loc.topicId}）：${makeExcerpt(loc.post.cooked)}` : `楼层 #${id}（已移除）`;
    }
    if (report.target_type === "course_review") {
      for (const [cid, list] of Object.entries(store.courseReviews)) {
        const rev = list.find((x) => x.id === id);
        if (rev) {
          const c = store.courses.find((x) => x.id === Number(cid));
          return `评课《${c ? c.name : cid}》：${makeExcerpt(rev.comment)}`;
        }
      }
      return `课程评价 #${id}（已移除）`;
    }
    if (report.target_type === "heritage") {
      const h = store.heritage.find((x) => x.id === id);
      return h ? `成理传承《${h.title}》` : `传承资料 #${id}（已移除）`;
    }
    return `${report.target_type} #${id}`;
  }

  function removeTarget(targetType, targetId) {
    if (targetType === "topic") {
      const idx = store.topics.findIndex((x) => x.id === targetId);
      if (idx !== -1) {
        const [removed] = store.topics.splice(idx, 1);
        delete store.posts[targetId];
        const cat = store.categories.find((c) => c.id === removed.category_id);
        if (cat && cat.topic_count > 0) cat.topic_count--;
        return true;
      }
      return false;
    }
    if (targetType === "post") {
      const loc = findPostLocation(targetId);
      if (!loc) return false;
      store.posts[loc.topicId].splice(loc.idx, 1);
      delete store.likes[String(targetId)];
      const topic = store.topics.find((t) => t.id === loc.topicId);
      if (topic && topic.reply_count > 0) topic.reply_count--;
      return true;
    }
    if (targetType === "course_review") {
      for (const list of Object.values(store.courseReviews)) {
        const idx = list.findIndex((x) => x.id === targetId);
        if (idx !== -1) {
          list.splice(idx, 1);
          return true;
        }
      }
      return false;
    }
    if (targetType === "heritage") {
      const idx = store.heritage.findIndex((x) => x.id === targetId);
      if (idx !== -1) {
        store.heritage.splice(idx, 1);
        delete store.heritageStars[String(targetId)];
        return true;
      }
      return false;
    }
    return false;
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
        persistence: storage.engine !== "memory",
        storageEngine: storage.engine,
        auth: {
          emailCode: true,
          smtp: Boolean(mailSender),
          invite: true,
          sso: Boolean(casConfig),
          casBase: casConfig ? casConfig.baseUrl : DEFAULT_CAS_BASE,
        },
        features: {
          createTopic: true,
          reply: true,
          like: true,
          report: true,
          courses: true,
          heritage: true,
          roles: true,
          admin: Boolean(adminToken),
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
      const sortMode = (url.searchParams.get("sort") || "active").trim();
      const filtered = store.topics.filter((t) => {
        if (!audience || audience === "all") return true;
        const ta = t.audience || "all";
        return ta === audience || ta === "all";
      });
      sendJson(res, 200, { topic_list: { topics: sortTopics(filtered, sortMode) } }, req);
    },
  });

  routes.push({
    method: "GET",
    pattern: /^\/c\/(\d+)\/l\/latest\.json$/,
    handler: (req, res, m) => {
      const id = Number(m[1]);
      const url = new URL(req.url, "http://localhost");
      const audience = (url.searchParams.get("audience") || "all").trim();
      const sortMode = (url.searchParams.get("sort") || "active").trim();
      const filtered = store.topics.filter((t) => {
        if (t.category_id !== id) return false;
        if (!audience || audience === "all") return true;
        const ta = t.audience || "all";
        return ta === audience || ta === "all";
      });
      sendJson(res, 200, { topic_list: { topics: sortTopics(filtered, sortMode) } }, req);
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
    handler: (req, res) => {
      const list = [...store.notifications].sort(
        (a, b) => new Date(b.created_at) - new Date(a.created_at),
      );
      sendJson(res, 200, { notifications: list.slice(0, 50) }, req);
    },
  });

  routes.push({
    method: "POST",
    pattern: /^\/notifications\/read-all$/,
    handler: async (req, res) => {
      const session = requireSession(req, res);
      if (!session) return;
      for (const n of store.notifications) n.read = true;
      await persist(["notifications"]);
      sendJson(res, 200, { ok: true });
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
        authMethod: store.sessions[session.token]?.authMethod || "transition",
      });
    },
  });

  // ── 成都理工大学统一身份认证（砚湖易办 CAS 2.0/3.0）──────

  const parseCookies = (req) => {
    const out = {};
    const raw = String(req.headers.cookie || "");
    for (const part of raw.split(";")) {
      const idx = part.indexOf("=");
      if (idx <= 0) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (!k) continue;
      try { out[k] = decodeURIComponent(v); } catch { out[k] = v; }
    }
    return out;
  };

  const escapeHtml = (s) => String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

  const renderAndroidCasBridge = ({ code = "", error = "" }) => {
    const query = code ? `code=${encodeURIComponent(code)}` : `error=${encodeURIComponent(error)}`;
    const deepLink = `cdutforum://auth/cas?${query}`;
    const safeLink = escapeHtml(deepLink);
    const ok = Boolean(code);
    return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${ok ? "砚湖易办认证已通过 · 成理校内论坛" : "砚湖易办登录未完成 · 成理校内论坛"}</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;background:#f4f7f7;color:#102027;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;}
  .card{max-width:420px;width:100%;background:#fff;border:1px solid rgba(15,30,38,.1);border-radius:16px;padding:22px;box-shadow:0 8px 28px rgba(10,30,35,.08);}
  h1{margin:0 0 8px;font-size:19px;}
  p{margin:0 0 14px;font-size:14px;line-height:1.6;color:#4a5e68;}
  .btn{display:block;width:100%;box-sizing:border-box;text-align:center;text-decoration:none;border:0;border-radius:11px;padding:12px 16px;font-size:15px;font-weight:700;cursor:pointer;background:#0e6f6b;color:#fff;}
  .btn-sub{margin-top:10px;background:#edf3f3;color:#102027;}
  .code-box{margin-top:14px;padding:12px;border-radius:10px;background:#edf3f3;word-break:break-all;font-family:ui-monospace,Consolas,monospace;font-size:12.5px;}
  .err{color:#b42318;background:rgba(180,35,24,.08);padding:10px 12px;border-radius:10px;margin-bottom:14px;font-size:13.5px;}
</style>
</head>
<body>
<div class="card">
  <h1>${ok ? "砚湖易办身份核验通过" : "砚湖易办登录未完成"}</h1>
  ${ok
    ? `<p>正在自动返回「成理校内论坛」App 完成登录。若浏览器未自动拉起应用，请点击下方按钮；也可复制一次性登录码（60 秒有效）粘贴回 App。</p>
       <a class="btn" id="openApp" href="${safeLink}">返回成理校内论坛 App 完成登录</a>
       <div class="code-box" id="codeText">${escapeHtml(code)}</div>
       <button class="btn btn-sub" id="copyBtn" type="button">复制一次性登录码</button>`
    : `<div class="err">${escapeHtml(error)}</div>
       <a class="btn" href="${safeLink}">返回成理校内论坛 App</a>`}
</div>
<script>
(function(){
  var link=${JSON.stringify(deepLink)};
  ${ok ? `setTimeout(function(){ window.location.href = link; }, 120);
  var btn=document.getElementById('copyBtn');
  if(btn){btn.addEventListener('click',function(){
    var t=document.getElementById('codeText').textContent;
    if(navigator.clipboard){navigator.clipboard.writeText(t).then(function(){btn.textContent='已复制，请切回 App 粘贴';});}
  });}` : ""}
})();
</script>
</body>
</html>`;
  };

  routes.push({
    method: "GET",
    pattern: /^\/auth\/cas\/status$/,
    handler: (_req, res) => {
      sendJson(res, 200, {
        ok: true,
        enabled: Boolean(casConfig),
        provider: "成都理工大学统一身份认证（砚湖易办 CAS）",
        casBase: casConfig ? casConfig.baseUrl : DEFAULT_CAS_BASE,
        callbackConfigured: Boolean(casConfig?.callbackUrl),
        loginPath: "/auth/cas/login",
        androidLoginPath: "/auth/cas/login?client=android",
        androidCallbackScheme: "cdutforum://auth/cas",
      });
    },
  });

  routes.push({
    method: "GET",
    pattern: /^\/auth\/cas\/login$/,
    handler: (req, res) => {
      if (!casConfig) {
        return sendJson(res, 503, {
          error: "砚湖易办统一身份认证（CAS）尚未完成网信处回调白名单登记与启用，当前请使用校园邮箱或邀请码登录",
        });
      }
      const url = new URL(req.url, "http://localhost");
      const client = (url.searchParams.get("client") || "").trim().toLowerCase();
      const secureFlag = casConfig.callbackUrl.startsWith("https://") ? "; Secure" : "";
      const cookie = client === "android"
        ? `cdut_cas_client=android; Max-Age=300; Path=/auth/cas; HttpOnly; SameSite=Lax${secureFlag}`
        : `cdut_cas_client=; Max-Age=0; Path=/auth/cas; HttpOnly; SameSite=Lax${secureFlag}`;
      res.writeHead(302, {
        Location: buildCasLoginUrl(casConfig),
        "Set-Cookie": cookie,
        "Cache-Control": "no-store",
      });
      res.end();
    },
  });

  routes.push({
    method: "GET",
    pattern: /^\/auth\/cas\/callback$/,
    handler: async (req, res) => {
      if (!casConfig) {
        return sendJson(res, 503, { error: "CAS 未启用" });
      }
      const url = new URL(req.url, "http://localhost");
      const cookies = parseCookies(req);
      const isAndroid = cookies.cdut_cas_client === "android" || (url.searchParams.get("client") || "").trim().toLowerCase() === "android";
      const secureFlag = casConfig.callbackUrl.startsWith("https://") ? "; Secure" : "";
      const clearCookie = `cdut_cas_client=; Max-Age=0; Path=/auth/cas; HttpOnly; SameSite=Lax${secureFlag}`;

      const finish = ({ code = "", error = "" }) => {
        if (isAndroid) {
          const html = Buffer.from(renderAndroidCasBridge({ code, error }), "utf8");
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Content-Length": html.length,
            "Set-Cookie": clearCookie,
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer",
          });
          res.end(html);
          return;
        }
        const query = code ? `code=${encodeURIComponent(code)}` : `error=${encodeURIComponent(error)}`;
        res.writeHead(302, {
          Location: `${casConfig.frontendUrl}/#/auth/cas?${query}`,
          "Set-Cookie": clearCookie,
          "Cache-Control": "no-store",
        });
        res.end();
      };

      if (!checkRate(`cas_cb:${getClientIp(req)}`, 20, 60_000)) {
        return finish({ error: "登录请求过于频繁，请稍后再试" });
      }

      const ticket = (url.searchParams.get("ticket") || "").trim();
      if (!ticket) {
        return finish({ error: "未收到学校认证票据，请重新点击砚湖易办登录" });
      }

      // 清理过期 ticket 防重放表
      const now = Date.now();
      for (const [k, exp] of usedCasTickets) {
        if (exp <= now) usedCasTickets.delete(k);
      }
      if (usedCasTickets.has(ticket)) {
        return finish({ error: "认证票据已被使用，请重新登录" });
      }
      usedCasTickets.set(ticket, now + 10 * 60_000);

      let identity;
      try {
        identity = await validateCasTicket(casConfig, ticket, casFetch);
      } catch (err) {
        console.error("[cas] 票据校验失败:", err.message);
        return finish({ error: "学校统一身份认证校验未通过，请重试" });
      }

      // 单向加盐哈希映射：同一学号/工号始终映射同一匿名号，不落盘明文学号
      const accountHash = hashCasAccount(casConfig.salt, identity.account);
      const inferredRole = mapCasRole(identity);
      let mapping = store.casMappings[accountHash];
      if (!mapping) {
        mapping = {
          anonymousName: makeAnonName(),
          role: inferredRole,
          updated_at: new Date().toISOString(),
        };
        store.casMappings[accountHash] = mapping;
        await persist(["casMappings"]);
      }

      // 签发 60 秒一次性换票码（避免把长期 token 暴露在浏览器 URL 历史中）
      for (const [k, v] of pendingCasCodes) {
        if (v.expiresAt <= now) pendingCasCodes.delete(k);
      }
      const oneTimeCode = randomUUID();
      pendingCasCodes.set(oneTimeCode, {
        anonymousName: mapping.anonymousName,
        role: VALID_ROLES.has(mapping.role) ? mapping.role : inferredRole,
        expiresAt: now + 60_000,
      });

      return finish({ code: oneTimeCode });
    },
  });

  routes.push({
    method: "POST",
    pattern: /^\/auth\/cas\/exchange$/,
    handler: async (req, res) => {
      if (!checkRate(`auth_verify:${getClientIp(req)}`, 20, 60_000)) {
        return sendJson(res, 429, { error: "请求过于频繁，请稍后再试" });
      }
      const body = await readBody(req);
      const code = String(body.code || "").trim();
      const entry = code ? pendingCasCodes.get(code) : null;
      if (!entry) {
        return sendJson(res, 401, { error: "认证授权码无效或已被使用，请重新登录" });
      }
      pendingCasCodes.delete(code);
      if (Date.now() > entry.expiresAt) {
        return sendJson(res, 401, { error: "认证授权码已过期，请重新通过砚湖易办登录" });
      }

      const token = randomUUID();
      const role = VALID_ROLES.has(entry.role) ? entry.role : "undergrad";
      store.sessions[token] = {
        anonymousName: entry.anonymousName,
        role,
        authMethod: "cas",
        createdAt: new Date().toISOString(),
      };
      await persist(["sessions"]);
      sendJson(res, 200, {
        ok: true,
        token,
        anonymousName: entry.anonymousName,
        role,
        roleLabel: ROLE_LABELS[role],
        authMethod: "cas",
      });
    },
  });

  routes.push({
    method: "GET",
    pattern: /^\/auth\/cas\/logout$/,
    handler: (_req, res) => {
      if (!casConfig) {
        return sendJson(res, 503, { error: "CAS 未启用" });
      }
      res.writeHead(302, {
        Location: buildCasLogoutUrl(casConfig),
        "Cache-Control": "no-store",
      });
      res.end();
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

      if (mailSender) {
        try {
          await mailSender({
            to: email,
            subject: "成理校内论坛 · 校园邮箱登录验证码",
            text: [
              "你好，成理人：",
              "",
              `你的成理校内论坛一次性登录验证码为：${code}`,
              "有效期 10 分钟，请勿转发给他人。",
              "",
              "说明：本论坛不保存你的统一身份认证密码，验证通过后对外仅显示随机匿名号。",
              "如非本人操作，请直接忽略此邮件。",
            ].join("\n"),
          });
          console.log(`[auth] 验证码邮件已通过 SMTP 发送（目标哈希前缀 ${emailKey.slice(0, 8)}）`);
          return sendJson(res, 200, { ok: true, sent: true, delivery: "smtp", expiresInSeconds: 600 });
        } catch (err) {
          pendingCodes.delete(emailKey);
          console.error("[auth] SMTP 发信失败:", err.message);
          return sendJson(res, 502, { error: "验证码邮件发送失败，请稍后再试或联系管理员" });
        }
      }

      // 未配置 SMTP 时走服务端日志联调模式
      console.log(`[auth] 验证码已生成 for ${email}: ${code} (10 分钟内有效)`);
      sendJson(res, 200, { ok: true, sent: true, delivery: "log", expiresInSeconds: 600 });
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
      if (!allowDevReset) return sendJson(res, 403, { error: "disabled in production" });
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
      const codeHash = sha256(code);

      const isStatic = inviteCodes.has(code);
      const dyn = store.dynamicInvites.find((inv) => inv.hash === codeHash);
      if (!isStatic && !dyn) {
        return sendJson(res, 401, { error: "邀请码无效或已过期" });
      }
      if ((isStatic && usedInviteHashes.has(codeHash)) || (dyn && dyn.used)) {
        return sendJson(res, 409, { error: "邀请码已被使用" });
      }
      if (isStatic) usedInviteHashes.add(codeHash);
      if (dyn) {
        dyn.used = true;
        dyn.used_at = new Date().toISOString();
      }

      const token = randomUUID();
      const anonymousName = makeAnonName();
      const reqRole = String(body.role || "").trim();
      const role = VALID_ROLES.has(reqRole) ? reqRole : "alumni";
      store.sessions[token] = { anonymousName, role, createdAt: new Date().toISOString() };
      await persist();
      sendJson(res, 200, { ok: true, token, anonymousName, role, roleLabel: ROLE_LABELS[role] });
    },
  });

  // ── 社区写接口 ───────────────────────────────────────────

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
      if (title.length < 3 || title.length > 120) return sendJson(res, 400, { error: "标题长度需在 3 到 120 字之间" });
      if (raw.length < 2 || raw.length > 5000) return sendJson(res, 400, { error: "正文长度需在 2 到 5000 字之间" });
      const tags = Array.isArray(body.tags)
        ? body.tags.map((t) => String(t || "").trim()).filter((t) => t.length > 0 && t.length <= 16).slice(0, 5)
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
      if (raw.length < 1 || raw.length > 5000) return sendJson(res, 400, { error: "回复内容需在 1 到 5000 字之间" });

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
        if (topic) topic.like_count = Math.max(0, (topic.like_count || 0) + (liked ? 1 : -1));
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
      if (!VALID_REPORT_TYPES.has(targetType)) return sendJson(res, 400, { error: "无效的举报对象类型" });
      if (!Number.isInteger(targetId) || targetId <= 0) return sendJson(res, 400, { error: "无效的举报对象 ID" });
      if (reason.length < 2 || reason.length > 300) return sendJson(res, 400, { error: "请填写 2 到 300 字的举报或申诉说明" });
      const report = {
        id: store.nextReportId++,
        target_type: targetType,
        target_id: targetId,
        reason,
        reporter: session.anonymousName,
        reporter_role: session.role,
        status: "open",
        created_at: new Date().toISOString(),
      };
      store.reports.push(report);
      await persist();
      sendJson(res, 201, { ok: true, id: report.id });
    },
  });

  // ── 课程与教师评价 ───────────────────────────────────────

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
          return c.name.toLowerCase().includes(q) || c.teacher.toLowerCase().includes(q) || (c.college || "").toLowerCase().includes(q);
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
      const reviews = [...(store.courseReviews[id] || [])].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      const heritage = store.heritage.filter((h) => h.course_id === id);
      sendJson(res, 200, { ok: true, course: summarizeCourse(course, reviews), reviews, heritage });
    },
  });

  routes.push({
    method: "POST",
    pattern: /^\/api\/v1\/courses$/,
    handler: async (req, res) => {
      const session = requireSession(req, res);
      if (!session) return;
      if (!checkRate(`write:${session.token}`, 10, 60_000)) return sendJson(res, 429, { error: "操作过于频繁，请稍后再试" });
      const body = await readBody(req);
      const name = String(body.name || "").trim();
      const teacher = String(body.teacher || "").trim();
      const college = String(body.college || "").trim() || "全校公选 / 其他";
      const level = VALID_LEVELS.has(body.level) ? body.level : "undergrad";
      const credits = Number(body.credits);
      const scheduleHint = String(body.schedule_hint || "").trim().slice(0, 80);

      if (name.length < 2 || name.length > 60) return sendJson(res, 400, { error: "课程名称需在 2 到 60 字之间" });
      if (teacher.length < 1 || teacher.length > 40) return sendJson(res, 400, { error: "请填写任课教师或教学组名称（1-40 字）" });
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
      if (!checkRate(`write:${session.token}`, 10, 60_000)) return sendJson(res, 429, { error: "提交过于频繁，请稍后再试" });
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

  // ── 成理传承 ─────────────────────────────────────────────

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
          return item.title.toLowerCase().includes(q) || (item.summary || "").toLowerCase().includes(q) || (item.college || "").toLowerCase().includes(q) || (item.content || "").toLowerCase().includes(q);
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
      if (!checkRate(`write:${session.token}`, 10, 60_000)) return sendJson(res, 429, { error: "投稿过于频繁，请稍后再试" });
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

      if (title.length < 3 || title.length > 100) return sendJson(res, 400, { error: "标题需在 3 到 100 字之间" });
      if (content.length < 10 || content.length > 8000) return sendJson(res, 400, { error: "传承正文需在 10 到 8000 字之间" });
      if (!isSafeHttpsUrl(repoUrl)) return sendJson(res, 400, { error: "开源仓库或外链必须以 https:// 开头" });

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
      if (!checkRate(`act:${session.token}`, 30, 60_000)) return sendJson(res, 429, { error: "操作过于频繁，请稍后再试" });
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

  // ── 轻量审核与管理后台（ADMIN_TOKEN 保护）────────────────

  routes.push({
    method: "GET",
    pattern: /^\/api\/v1\/admin\/overview$/,
    handler: (req, res) => {
      if (!requireAdmin(req, res)) return;
      const postCount = Object.values(store.posts).reduce((sum, list) => sum + list.length, 0);
      const reviewCount = Object.values(store.courseReviews).reduce((sum, list) => sum + list.length, 0);
      const reportsOpen = store.reports.filter((r) => (r.status || "open") === "open").length;
      const activeDyn = store.dynamicInvites.filter((i) => !i.used).length;
      const activeStatic = Array.from(inviteCodes).filter((c) => !usedInviteHashes.has(sha256(c))).length;
      sendJson(res, 200, {
        ok: true,
        version: VERSION,
        persistence: storage.engine !== "memory",
        storageEngine: storage.engine,
        smtpConfigured: Boolean(mailSender),
        counts: {
          topics: store.topics.length,
          posts: postCount,
          courses: store.courses.length,
          reviews: reviewCount,
          heritage: store.heritage.length,
          sessions: Object.keys(store.sessions).length,
          reportsOpen,
          reportsTotal: store.reports.length,
          activeInvites: activeDyn + activeStatic,
          dynamicInvitesTotal: store.dynamicInvites.length,
        },
      });
    },
  });

  routes.push({
    method: "GET",
    pattern: /^\/api\/v1\/admin\/reports$/,
    handler: (req, res) => {
      if (!requireAdmin(req, res)) return;
      const url = new URL(req.url, "http://localhost");
      const statusFilter = (url.searchParams.get("status") || "all").trim();
      const reports = [...store.reports]
        .filter((r) => statusFilter === "all" || (r.status || "open") === statusFilter)
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .map((r) => ({ ...r, status: r.status || "open", target_preview: previewReportTarget(r) }));
      sendJson(res, 200, { ok: true, reports });
    },
  });

  routes.push({
    method: "POST",
    pattern: /^\/api\/v1\/admin\/reports\/(\d+)\/resolve$/,
    handler: async (req, res, m) => {
      if (!requireAdmin(req, res)) return;
      const id = Number(m[1]);
      const report = store.reports.find((r) => r.id === id);
      if (!report) return sendJson(res, 404, { error: "举报记录不存在" });

      const body = await readBody(req);
      const action = String(body.action || "").trim();
      const note = String(body.note || "").trim().slice(0, 200);
      if (!VALID_RESOLVE_ACTIONS.has(action)) {
        return sendJson(res, 400, { error: "无效的处置动作（仅支持 dismiss / remove / lock）" });
      }

      let effected = false;
      if (action === "remove") {
        effected = removeTarget(report.target_type, report.target_id);
        report.status = "resolved";
      } else if (action === "lock") {
        if (report.target_type !== "topic") {
          return sendJson(res, 400, { error: "仅话题支持锁定操作" });
        }
        const topic = store.topics.find((t) => t.id === report.target_id);
        if (topic) {
          topic.closed = true;
          effected = true;
        }
        report.status = "resolved";
      } else {
        report.status = "dismissed";
        effected = true;
      }

      report.resolved_action = action;
      report.resolved_note = note;
      report.resolved_at = new Date().toISOString();
      recordAudit(`report:${action}`, report.target_type, report.target_id, note || report.reason);
      await persist();
      sendJson(res, 200, { ok: true, report, effected });
    },
  });

  routes.push({
    method: "GET",
    pattern: /^\/api\/v1\/admin\/invites$/,
    handler: (req, res) => {
      if (!requireAdmin(req, res)) return;
      const invites = [...store.dynamicInvites]
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .map(({ hash: _hash, ...safe }) => safe);
      sendJson(res, 200, { ok: true, invites });
    },
  });

  routes.push({
    method: "POST",
    pattern: /^\/api\/v1\/admin\/invites$/,
    handler: async (req, res) => {
      if (!requireAdmin(req, res)) return;
      const body = await readBody(req);
      const count = Math.max(1, Math.min(20, Number(body.count) || 1));
      const note = String(body.note || "").trim().slice(0, 80) || "管理员签发";
      const created = [];
      const now = new Date().toISOString();

      for (let i = 0; i < count; i++) {
        const plain = `CDUT-${randomBytes(4).toString("hex").toUpperCase()}`;
        const entry = {
          id: store.nextInviteId++,
          hash: sha256(plain),
          hint: `${plain.slice(0, 7)}****${plain.slice(-2)}`,
          note,
          used: false,
          created_at: now,
          used_at: null,
        };
        store.dynamicInvites.unshift(entry);
        created.push({ id: entry.id, code: plain, hint: entry.hint, note: entry.note });
      }

      recordAudit("invite:issue", "invite", created[0].id, `签发 ${count} 个邀请码（${note}）`);
      await persist();
      sendJson(res, 201, { ok: true, created });
    },
  });

  routes.push({
    method: "GET",
    pattern: /^\/api\/v1\/admin\/audit$/,
    handler: (req, res) => {
      if (!requireAdmin(req, res)) return;
      sendJson(res, 200, { ok: true, logs: store.auditLogs.slice(0, 50) });
    },
  });

  const handler = async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    for (const route of routes) {
      if (route.method !== req.method) continue;
      const m = route.pattern.exec(url.pathname);
      if (m) {
        try {
          return await route.handler(req, res, m);
        } catch (err) {
          if (err && err.status === 413) return sendJson(res, 413, { error: "请求体过大" });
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
  handler.close = () => storage.close();
  handler.storageEngine = storage.engine;
  return handler;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 4190);
  const host = process.env.HOST || "127.0.0.1";
  const app = createApp();
  const srv = http.createServer(app);
  const shutdown = () => {
    srv.close(() => {
      app.close();
      process.exit(0);
    });
    setTimeout(() => {
      app.close();
      process.exit(0);
    }, 5000).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
  srv.listen(port, host, () => {
    console.log(`cdut-forum server v${VERSION} → http://${host}:${port} (web=${WEB_ROOT}, engine=${app.storageEngine}, data=${process.env.DATA_FILE || "memory"}, smtp=${Boolean(getSmtpConfig())})`);
  });
}
