#!/usr/bin/env bash
# 成理校内论坛 · 数据在线安全备份脚本（支持 SQLite 在线热备与 JSON 校验压缩）
# 用法：
#   bash scripts/backup.sh
#   bash scripts/backup.sh --data-file /var/lib/cdut-forum/data.sqlite --backup-dir /var/lib/cdut-forum/backups --keep-days 14
set -euo pipefail

ENV_FILE="/etc/cdut-forum.env"
DATA_FILE=""
BACKUP_DIR="/var/lib/cdut-forum/backups"
KEEP_DAYS=14
NODE_BIN=""

usage() {
  cat <<'EOF'
用法: scripts/backup.sh [选项]
  --env-file PATH     环境变量文件（默认 /etc/cdut-forum.env）
  --data-file PATH    数据文件路径（默认从 env 读取 DATA_FILE）
  --backup-dir PATH   备份输出目录（默认 /var/lib/cdut-forum/backups）
  --keep-days N       保留天数（默认 14）
  --node PATH         指定 node 可执行文件（默认优先 /opt/cdut-forum/bin/node 或 PATH）
  -h, --help          显示帮助
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env-file) ENV_FILE="$2"; shift 2 ;;
    --data-file) DATA_FILE="$2"; shift 2 ;;
    --backup-dir) BACKUP_DIR="$2"; shift 2 ;;
    --keep-days) KEEP_DAYS="$2"; shift 2 ;;
    --node) NODE_BIN="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "未知参数: $1" >&2; usage >&2; exit 2 ;;
  esac
done

if [[ -z "$DATA_FILE" && -f "$ENV_FILE" ]]; then
  line="$(grep -E '^DATA_FILE=' "$ENV_FILE" | tail -n 1 || true)"
  val="${line#*=}"
  DATA_FILE="${val%$'\r'}"
fi

if [[ -z "$DATA_FILE" ]]; then
  if [[ -f /var/lib/cdut-forum/data.sqlite ]]; then
    DATA_FILE="/var/lib/cdut-forum/data.sqlite"
  else
    DATA_FILE="/var/lib/cdut-forum/data.json"
  fi
fi

if [[ ! -f "$DATA_FILE" ]]; then
  echo "[error] 未找到数据文件: ${DATA_FILE}" >&2
  exit 1
fi

if [[ -z "$NODE_BIN" ]]; then
  if [[ -x /opt/cdut-forum/bin/node ]]; then
    NODE_BIN="/opt/cdut-forum/bin/node"
  elif command -v node >/dev/null 2>&1; then
    NODE_BIN="$(command -v node)"
  else
    echo "[error] 未找到 node 可执行文件" >&2
    exit 1
  fi
fi

mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

LOWER_FILE="$(echo "$DATA_FILE" | tr 'A-Z' 'a-z')"

if [[ "$LOWER_FILE" == *.sqlite || "$LOWER_FILE" == *.db || "$LOWER_FILE" == *.sqlite3 ]]; then
  SNAP="${TMP_DIR}/cdut-forum-${STAMP}.sqlite"
  DATA_FILE="$DATA_FILE" SNAP="$SNAP" "$NODE_BIN" - <<'NODE'
const { DatabaseSync, backup } = require("node:sqlite");
const src = new DatabaseSync(process.env.DATA_FILE, { open: true, readOnly: true });
backup(src, process.env.SNAP)
  .then(() => {
    src.close();
    const checkDb = new DatabaseSync(process.env.SNAP, { readOnly: true });
    const row = checkDb.prepare("PRAGMA integrity_check").get();
    checkDb.close();
    if (!row || row.integrity_check !== "ok") {
      throw new Error("SQLite integrity_check failed: " + JSON.stringify(row));
    }
  })
  .catch((err) => {
    try { src.close(); } catch {}
    console.error("[fail]", err.message);
    process.exit(1);
  });
NODE
  OUT="${BACKUP_DIR}/cdut-forum-${STAMP}.sqlite.gz"
  gzip -9c "$SNAP" > "$OUT"
else
  SNAP="${TMP_DIR}/cdut-forum-${STAMP}.json"
  cp "$DATA_FILE" "$SNAP"
  SNAP="$SNAP" "$NODE_BIN" -e 'JSON.parse(require("node:fs").readFileSync(process.env.SNAP,"utf8"))'
  OUT="${BACKUP_DIR}/cdut-forum-${STAMP}.json.gz"
  gzip -9c "$SNAP" > "$OUT"
fi

chmod 640 "$OUT" 2>/dev/null || true

# 清理超过保留天数的历史备份
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'cdut-forum-*.sqlite.gz' -o -name 'cdut-forum-*.json.gz' \) -mtime "+${KEEP_DAYS}" -delete 2>/dev/null || true

SIZE="$(du -h "$OUT" | awk '{print $1}')"
COUNT="$(find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'cdut-forum-*.sqlite.gz' -o -name 'cdut-forum-*.json.gz' \) | wc -l | tr -d ' ')"
echo "[ok] backup=${OUT} size=${SIZE} integrity=ok retained=${COUNT} (keep_days=${KEEP_DAYS})"
