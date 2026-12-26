#!/usr/bin/env bash
# 成理校内论坛 · 一键部署脚本（Linux 服务器端执行）
# 支持 docker（默认，推荐）与 systemd 两种模式。
# 默认使用仓库内置的零构建轻量网页端 `web-flow/`（也可通过 --web-dir build/web 切回 Flutter Web）。
# 不会修改业务逻辑，也不会覆盖已有的 deploy/.env 或 /etc/cdut-forum.env。
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

MODE="docker"
ENV_FILE="${REPO_DIR}/deploy/.env"
APP_DIR="/opt/cdut-forum"
WEB_DIR_OVERRIDE=""
BIND_HOST_OVERRIDE=""
PORT_OVERRIDE=""
HOST_PORT_OVERRIDE=""
SERVER_NAME_OVERRIDE=""
SKIP_HEALTH=0

usage() {
  cat <<'EOF'
用法: scripts/deploy.sh [选项]
  --mode docker|systemd   部署模式（默认 docker）
  --env-file PATH         环境变量文件路径（默认 deploy/.env）
  --app-dir PATH          systemd 模式部署目录（默认 /opt/cdut-forum）
  --web-dir RELPATH       静态网页源目录（相对仓库根，默认 web-flow；可选 build/web）
  --bind-host HOST        覆盖 Docker 宿主机绑定地址（如 0.0.0.0 直连 / 127.0.0.1 反代）
  --port PORT             覆盖服务内部端口（默认 4190）
  --host-port PORT        覆盖 Docker 宿主机暴露端口（默认同 PORT）
  --server-name NAME      写入/记录 SERVER_NAME 域名占位（留空则纯 IP 访问）
  --skip-healthcheck      跳过部署后健康检查
  -h, --help              显示帮助

示例:
  # 无域名纯 IP:4190 直连（Docker + 轻量 web-flow，服务器零 Flutter 依赖）
  bash scripts/deploy.sh --mode docker --bind-host 0.0.0.0 --port 4190

  # 前置 Caddy/Nginx 反代（仅本机监听 127.0.0.1:4190）
  bash scripts/deploy.sh --mode docker --bind-host 127.0.0.1 --port 4190

  # systemd 模式（配合 Caddy/Nginx）
  bash scripts/deploy.sh --mode systemd --app-dir /opt/cdut-forum
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --mode) MODE="$2"; shift 2 ;;
    --env-file) ENV_FILE="$2"; shift 2 ;;
    --app-dir) APP_DIR="$2"; shift 2 ;;
    --web-dir) WEB_DIR_OVERRIDE="$2"; shift 2 ;;
    --bind-host) BIND_HOST_OVERRIDE="$2"; shift 2 ;;
    --port) PORT_OVERRIDE="$2"; shift 2 ;;
    --host-port) HOST_PORT_OVERRIDE="$2"; shift 2 ;;
    --server-name) SERVER_NAME_OVERRIDE="$2"; shift 2 ;;
    --skip-healthcheck) SKIP_HEALTH=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "未知参数: $1" >&2; usage >&2; exit 2 ;;
  esac
done

if [[ "$MODE" != "docker" && "$MODE" != "systemd" ]]; then
  echo "[error] --mode 仅支持 docker 或 systemd，当前为: ${MODE}" >&2
  exit 2
fi

APP_DIR="${APP_DIR%/}"

read_env_val() {
  local file="$1" key="$2" default_val="$3"
  if [[ ! -f "$file" ]]; then
    printf '%s' "$default_val"
    return
  fi
  local line val
  line="$(grep -E "^${key}=" "$file" | tail -n 1 || true)"
  val="${line#*=}"
  val="${val%$'\r'}"
  if [[ -z "$line" || -z "$val" ]]; then
    printf '%s' "$default_val"
    return
  fi
  printf '%s' "$val"
}

check_web_bundle() {
  local rel="$1"
  if [[ ! -f "${REPO_DIR}/${rel}/index.html" ]]; then
    cat >&2 <<EOF
[error] 未找到 ${rel}/index.html。
- 默认轻量网页端位于仓库内置的 web-flow/（无需构建）。
- 若你显式指定了 Flutter Web（build/web），请先执行：
    flutter build web --release --dart-define=BACKEND_URL=http://<服务器IP或域名>
  并将 build/web/ 上传到服务器仓库根目录后重试。
EOF
    exit 1
  fi
}

ensure_env_file() {
  local target="$1"
  if [[ ! -f "$target" ]]; then
    cp "${REPO_DIR}/deploy/.env.example" "$target"
    chmod 600 "$target" 2>/dev/null || true
    echo "[info] 已从模板生成 ${target}（请尽快设置非默认 CDUT_INVITE_CODE）"
  fi
}

if [[ "$MODE" == "docker" ]]; then
  ensure_env_file "$ENV_FILE"

  WEB_SRC="${WEB_DIR_OVERRIDE:-$(read_env_val "$ENV_FILE" "WEB_SRC" "web-flow")}"
  WEB_SRC="${WEB_SRC#/}"
  WEB_SRC="${WEB_SRC%/}"
  check_web_bundle "$WEB_SRC"

  PORT="${PORT_OVERRIDE:-$(read_env_val "$ENV_FILE" "PORT" "4190")}"
  HOST_PORT="${HOST_PORT_OVERRIDE:-$(read_env_val "$ENV_FILE" "HOST_PORT" "$PORT")}"
  BIND_HOST="${BIND_HOST_OVERRIDE:-$(read_env_val "$ENV_FILE" "BIND_HOST" "127.0.0.1")}"
  SERVER_NAME="${SERVER_NAME_OVERRIDE:-$(read_env_val "$ENV_FILE" "SERVER_NAME" "")}"

  export WEB_SRC PORT HOST_PORT BIND_HOST SERVER_NAME

  if docker compose version >/dev/null 2>&1; then
    COMPOSE_CMD=(docker compose)
  elif command -v docker-compose >/dev/null 2>&1; then
    COMPOSE_CMD=(docker-compose)
  else
    echo "[error] 未检测到 docker compose 或 docker-compose，请先安装 Docker Engine 与 Compose 插件" >&2
    exit 1
  fi

  echo "[info] 启动 Docker 部署（WEB_SRC=${WEB_SRC}, BIND_HOST=${BIND_HOST}, HOST_PORT=${HOST_PORT}, PORT=${PORT}, SERVER_NAME=${SERVER_NAME:-<未设置/IP模式>}）"
  "${COMPOSE_CMD[@]}" -f "${REPO_DIR}/docker-compose.yml" --env-file "$ENV_FILE" up -d --build

  if [[ "$SKIP_HEALTH" -eq 0 ]]; then
    bash "${REPO_DIR}/scripts/healthcheck.sh" --url "http://127.0.0.1:${HOST_PORT}" --retries 10 --delay 2
  fi

  echo "[done] Docker 服务已启动。检查命令："
  echo "       docker compose --env-file ${ENV_FILE} ps"
  echo "       docker compose --env-file ${ENV_FILE} logs -f cdut-forum"
  if [[ "$BIND_HOST" == "0.0.0.0" ]]; then
    echo "[note] 当前为直连模式，请确认防火墙/云安全组已放行 TCP ${HOST_PORT}。"
  else
    echo "[note] 当前仅监听 127.0.0.1:${HOST_PORT}，请确保 Caddy/Nginx 已反代到该端口并放行 80/443。"
  fi
  exit 0
fi

# systemd 模式
WEB_SRC="${WEB_DIR_OVERRIDE:-$(read_env_val "/etc/cdut-forum.env" "WEB_SRC" "web-flow")}"
WEB_SRC="${WEB_SRC#/}"
WEB_SRC="${WEB_SRC%/}"
check_web_bundle "$WEB_SRC"

if ! command -v node >/dev/null 2>&1; then
  echo "[error] 未检测到 node（建议 Node.js >= 22）" >&2
  exit 1
fi
if ! command -v systemctl >/dev/null 2>&1; then
  echo "[error] 未检测到 systemctl，无法使用 systemd 模式（可改用 --mode docker）" >&2
  exit 1
fi

SUDO=""
if [[ "$(id -u)" -ne 0 ]]; then
  if command -v sudo >/dev/null 2>&1; then
    SUDO="sudo"
  else
    echo "[error] systemd 模式需要 root 权限或 sudo" >&2
    exit 1
  fi
fi

if ! id cdut-forum >/dev/null 2>&1; then
  $SUDO useradd --system --no-create-home --shell /usr/sbin/nologin cdut-forum
fi

$SUDO mkdir -p "${APP_DIR}/server" "${APP_DIR}/$(dirname "${WEB_SRC}")"
if [[ "${REPO_DIR}/server/server.mjs" != "${APP_DIR}/server/server.mjs" ]]; then
  $SUDO cp "${REPO_DIR}/server/server.mjs" "${APP_DIR}/server/server.mjs"
  $SUDO cp "${REPO_DIR}/server/smtp.mjs" "${APP_DIR}/server/smtp.mjs"
  $SUDO cp "${REPO_DIR}/server/store.mjs" "${APP_DIR}/server/store.mjs"
  $SUDO cp "${REPO_DIR}/server/cas.mjs" "${APP_DIR}/server/cas.mjs"
fi
if [[ "${REPO_DIR}/${WEB_SRC}" != "${APP_DIR}/${WEB_SRC}" ]]; then
  $SUDO rm -rf "${APP_DIR}/${WEB_SRC}"
  $SUDO cp -r "${REPO_DIR}/${WEB_SRC}" "${APP_DIR}/${WEB_SRC}"
fi
$SUDO chown -R cdut-forum:cdut-forum "${APP_DIR}"

if [[ ! -f /etc/cdut-forum.env ]]; then
  $SUDO cp "${REPO_DIR}/deploy/.env.example" /etc/cdut-forum.env
  $SUDO chown root:cdut-forum /etc/cdut-forum.env
  $SUDO chmod 640 /etc/cdut-forum.env
  echo "[info] 已生成 /etc/cdut-forum.env（请尽快修改其中的 CDUT_INVITE_CODE）"
fi

TMP_UNIT="$(mktemp)"
trap 'rm -f "$TMP_UNIT"' EXIT
sed -e "s|/opt/cdut-forum/web-flow|${APP_DIR}/${WEB_SRC}|g" \
    -e "s|/opt/cdut-forum|${APP_DIR}|g" \
    "${REPO_DIR}/deploy/cdut-forum.service" > "$TMP_UNIT"
$SUDO install -m 644 "$TMP_UNIT" /etc/systemd/system/cdut-forum.service

$SUDO systemctl daemon-reload
$SUDO systemctl enable cdut-forum
$SUDO systemctl restart cdut-forum

PORT="${PORT_OVERRIDE:-$(read_env_val "/etc/cdut-forum.env" "PORT" "4190")}"
if [[ "$SKIP_HEALTH" -eq 0 ]]; then
  bash "${REPO_DIR}/scripts/healthcheck.sh" --url "http://127.0.0.1:${PORT}" --retries 10 --delay 2
fi

echo "[done] systemd 服务已启动（WEB_SRC=${WEB_SRC}）。查看日志："
echo "       journalctl -u cdut-forum -f"
