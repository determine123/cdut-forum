/**
 * 成理校内论坛 · 零依赖持久化存储适配器
 * 支持三种引擎（按 DATA_FILE 自动选择，无需外部 npm 包）：
 *   1. memory（未设 DATA_FILE）：纯内存，适合单测
 *   2. sqlite（DATA_FILE 以 .sqlite / .db 结尾）：Node 22 原生 node:sqlite + WAL 模式，按集合分键事务写入，支持在线热备
 *   3. json（其他路径）：原子写 .tmp + rename
 *
 * 兼容迁移：首次启用 *.sqlite 时，若同目录存在历史 data.json，会自动迁移全部数据到 SQLite。
 */
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";

const require = createRequire(import.meta.url);

const COLLECTION_KEYS = [
  "categories",
  "topics",
  "posts",
  "notifications",
  "courses",
  "courseReviews",
  "heritage",
  "heritageStars",
  "sessions",
  "likes",
  "reports",
  "dynamicInvites",
  "auditLogs",
  "casMappings",
  "usedInviteHashes",
];

const META_KEYS = [
  "nextTopicId",
  "nextPostId",
  "nextNotifId",
  "nextCourseId",
  "nextReviewId",
  "nextHeritageId",
  "nextReportId",
  "nextInviteId",
  "nextAuditId",
];

function mergeWithSeed(seed, parsed) {
  if (!parsed || typeof parsed !== "object") return seed;
  return {
    categories: Array.isArray(parsed.categories) && parsed.categories.length ? parsed.categories : seed.categories,
    topics: Array.isArray(parsed.topics) ? parsed.topics : seed.topics,
    posts: parsed.posts && typeof parsed.posts === "object" ? parsed.posts : seed.posts,
    notifications: Array.isArray(parsed.notifications) ? parsed.notifications : seed.notifications,
    courses: Array.isArray(parsed.courses) && parsed.courses.length ? parsed.courses : seed.courses,
    courseReviews: parsed.courseReviews && typeof parsed.courseReviews === "object" ? parsed.courseReviews : seed.courseReviews,
    heritage: Array.isArray(parsed.heritage) && parsed.heritage.length ? parsed.heritage : seed.heritage,
    heritageStars: parsed.heritageStars && typeof parsed.heritageStars === "object" ? parsed.heritageStars : {},
    sessions: parsed.sessions && typeof parsed.sessions === "object" ? parsed.sessions : {},
    likes: parsed.likes && typeof parsed.likes === "object" ? parsed.likes : {},
    reports: Array.isArray(parsed.reports) ? parsed.reports : [],
    dynamicInvites: Array.isArray(parsed.dynamicInvites) ? parsed.dynamicInvites : [],
    auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
    casMappings: parsed.casMappings && typeof parsed.casMappings === "object" ? parsed.casMappings : {},
    usedInviteHashes: Array.isArray(parsed.usedInviteHashes) ? parsed.usedInviteHashes : [],
    nextTopicId: Number(parsed.nextTopicId) || seed.nextTopicId,
    nextPostId: Number(parsed.nextPostId) || seed.nextPostId,
    nextNotifId: Number(parsed.nextNotifId) || seed.nextNotifId,
    nextCourseId: Number(parsed.nextCourseId) || seed.nextCourseId,
    nextReviewId: Number(parsed.nextReviewId) || seed.nextReviewId,
    nextHeritageId: Number(parsed.nextHeritageId) || seed.nextHeritageId,
    nextReportId: Number(parsed.nextReportId) || seed.nextReportId,
    nextInviteId: Number(parsed.nextInviteId) || seed.nextInviteId,
    nextAuditId: Number(parsed.nextAuditId) || seed.nextAuditId,
  };
}

function readJsonQuiet(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch (err) {
    if (err && err.code !== "ENOENT") {
      console.error(`[store] 读取 ${filePath} 失败:`, err.message);
    }
    return null;
  }
}

export function createStore({ dataFile, createSeed }) {
  const seed = createSeed();

  if (!dataFile) {
    return {
      engine: "memory",
      data: seed,
      persist: () => Promise.resolve(),
      close: () => {},
    };
  }

  const lower = String(dataFile).toLowerCase();
  const useSqlite = lower.endsWith(".sqlite") || lower.endsWith(".db") || lower.endsWith(".sqlite3");

  if (useSqlite) {
    const { DatabaseSync } = require("node:sqlite");
    mkdirSync(path.dirname(dataFile), { recursive: true });
    const db = new DatabaseSync(dataFile);
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS kv_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);

    const rows = db.prepare("SELECT key, value FROM kv_state").all();
    let data;
    const upsertStmt = db.prepare(
      "INSERT INTO kv_state (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
    );

    function writeKeys(keys) {
      const now = new Date().toISOString();
      const targetKeys = Array.isArray(keys) && keys.length ? keys : [...COLLECTION_KEYS, "meta"];
      db.exec("BEGIN IMMEDIATE");
      try {
        for (const k of targetKeys) {
          if (k === "meta") {
            const meta = {};
            for (const mk of META_KEYS) meta[mk] = data[mk];
            upsertStmt.run("meta", JSON.stringify(meta), now);
          } else if (COLLECTION_KEYS.includes(k)) {
            upsertStmt.run(k, JSON.stringify(data[k]), now);
          }
        }
        db.exec("COMMIT");
      } catch (err) {
        try { db.exec("ROLLBACK"); } catch {}
        throw err;
      }
    }

    if (rows.length > 0) {
      const loaded = {};
      for (const r of rows) {
        try {
          const val = JSON.parse(r.value);
          if (r.key === "meta" && val && typeof val === "object") {
            Object.assign(loaded, val);
          } else {
            loaded[r.key] = val;
          }
        } catch (err) {
          console.error(`[store] 解析 SQLite 键 ${r.key} 失败:`, err.message);
        }
      }
      data = mergeWithSeed(seed, loaded);
    } else {
      // 首次初始化 SQLite：若同目录存在旧版 data.json，自动迁移
      const legacyJson = path.join(path.dirname(dataFile), "data.json");
      const migrated = existsSync(legacyJson) ? readJsonQuiet(legacyJson) : null;
      if (migrated) {
        console.log(`[store] 检测到旧版 ${legacyJson}，正在自动迁移至 SQLite (${dataFile})`);
      }
      data = mergeWithSeed(seed, migrated);
      writeKeys([...COLLECTION_KEYS, "meta"]);
    }

    let closed = false;
    return {
      engine: "sqlite",
      data,
      persist(keys) {
        if (closed) return Promise.resolve();
        try {
          writeKeys(keys);
        } catch (err) {
          console.error("[store] SQLite 写入失败:", err);
        }
        return Promise.resolve();
      },
      close() {
        if (closed) return;
        closed = true;
        try { db.close(); } catch {}
      },
    };
  }

  // JSON 原子文件模式
  const parsed = readJsonQuiet(dataFile);
  const data = mergeWithSeed(seed, parsed);

  let saveChain = Promise.resolve();
  function persist() {
    const payload = JSON.stringify(data, null, 2);
    saveChain = saveChain
      .then(async () => {
        await mkdir(path.dirname(dataFile), { recursive: true });
        const tmp = `${dataFile}.${process.pid}.${Date.now()}.tmp`;
        await writeFile(tmp, payload, { encoding: "utf8", mode: 0o640 });
        await rename(tmp, dataFile);
      })
      .catch((err) => {
        console.error("[store] JSON 持久化写入失败:", err);
      });
    return saveChain;
  }

  // 首次启动即初始化落盘文件，确保备份任务第 1 天就能采集到有效快照
  if (!existsSync(dataFile)) {
    void persist();
  }

  return {
    engine: "json",
    data,
    persist,
    close: () => {},
  };
}
