#!/usr/bin/env bash
# 成理校内论坛 · 健康检查脚本
# 检查项：
#   1. GET /api/v1/health   -> HTTP 200 且 JSON ok === true
#   2. GET /categories.json -> HTTP 200 且 category_list.categories 非空
#   3. GET /                -> HTTP 200（可用 --skip-web 跳过）
set -euo pipefail

BASE_URL="http://127.0.0.1:4190"
RETRIES=1
DELAY=2
CHECK_WEB=1

usage() {
  cat <<'EOF'
用法: scripts/healthcheck.sh [选项]
  --url URL       目标基址（默认 http://127.0.0.1:4190）
  --retries N     失败重试次数（默认 1）
  --delay SEC     重试间隔秒数（默认 2）
  --skip-web      仅检查 API，不检查网页首页 /
  -h, --help      显示帮助
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --url) BASE_URL="${2%/}"; shift 2 ;;
    --retries) RETRIES="$2"; shift 2 ;;
    --delay) DELAY="$2"; shift 2 ;;
    --skip-web) CHECK_WEB=0; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "未知参数: $1" >&2; usage >&2; exit 2 ;;
  esac
done

check_once() {
  if command -v node >/dev/null 2>&1; then
    BASE_URL="$BASE_URL" CHECK_WEB="$CHECK_WEB" node - <<'NODE'
const http = require("node:http");
const https = require("node:https");

const base = process.env.BASE_URL;
const checkWeb = process.env.CHECK_WEB === "1";

function get(urlStr) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.get(u, { timeout: 5000 }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({
        status: res.statusCode || 0,
        text: Buffer.concat(chunks).toString("utf8"),
      }));
    });
    req.on("timeout", () => req.destroy(new Error(`timeout ${urlStr}`)));
    req.on("error", reject);
  });
}

async function run() {
  const h = await get(`${base}/api/v1/health`);
  if (h.status !== 200) throw new Error(`/api/v1/health HTTP ${h.status}`);
  const hj = JSON.parse(h.text);
  if (hj?.ok !== true) throw new Error(`/api/v1/health unexpected payload: ${h.text}`);

  const c = await get(`${base}/categories.json`);
  if (c.status !== 200) throw new Error(`/categories.json HTTP ${c.status}`);
  const cj = JSON.parse(c.text);
  const cats = cj?.category_list?.categories;
  if (!Array.isArray(cats) || cats.length === 0) {
    throw new Error("/categories.json missing categories");
  }

  if (checkWeb) {
    const w = await get(`${base}/`);
    if (w.status !== 200) throw new Error(`/ HTTP ${w.status}`);
    if (!w.text || w.text.trim().length < 20) throw new Error("/ returned empty body");
  }

  console.log(`[ok] ${base} (service=${hj.service}, version=${hj.version}, categories=${cats.length}, web=${checkWeb ? "ok" : "skip"})`);
}

run().catch((err) => {
  console.error(`[fail] ${err.message}`);
  process.exit(1);
});
NODE
    return $?
  fi

  if ! command -v curl >/dev/null 2>&1; then
    echo "[fail] 需要 node 或 curl 之一以执行健康检查" >&2
    return 1
  fi

  local health
  health="$(curl -fsS --max-time 5 "${BASE_URL}/api/v1/health")" || return 1
  echo "$health" | grep -Eq '"ok"[[:space:]]*:[[:space:]]*true' || {
    echo "[fail] /api/v1/health 响应缺少 ok:true" >&2
    return 1
  }

  curl -fsS --max-time 5 "${BASE_URL}/categories.json" | grep -q '"category_list"' || {
    echo "[fail] /categories.json 响应异常" >&2
    return 1
  }

  if [[ "$CHECK_WEB" -eq 1 ]]; then
    local code
    code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 5 "${BASE_URL}/")"
    [[ "$code" -eq 200 ]] || {
      echo "[fail] / 返回 HTTP ${code}" >&2
      return 1
    }
  fi

  echo "[ok] ${BASE_URL} (curl check passed, web=$([[ "$CHECK_WEB" -eq 1 ]] && echo ok || echo skip))"
}

attempt=1
while [[ "$attempt" -le "$RETRIES" ]]; do
  if check_once; then
    exit 0
  fi
  if [[ "$attempt" -lt "$RETRIES" ]]; then
    sleep "$DELAY"
  fi
  attempt=$((attempt + 1))
done

exit 1
