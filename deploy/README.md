# 公网过渡部署指南（网页端 Flow 先行，IP 优先，域名后补）

本目录与仓库根目录的 `Dockerfile`、`docker-compose.yml`、`scripts/` 提供**零业务逻辑改动**的过渡部署套件，用于把当前 Node 服务端（`server/server.mjs`）连同同源托管的轻量网页端（默认 `web-flow/`）一键部署到公网 Linux 服务器。

- **零 Flutter 依赖上线**：默认打包仓库内置的轻量 `web-flow/`，服务器 `git clone` 后即可直接部署；且 `web-flow/` 自动按当前访问地址发起同源 API 请求，**切换 IP / 端口 / 域名都无需重新构建前端**。
- **公网直连端口注意（重要）**：现代浏览器（Chrome / Edge / Safari / Firefox）与 Node `fetch` 会按 WHATWG 规范拦截 `4190` 端口（`ERR_UNSAFE_PORT`，ManageSieve）。**经 Caddy/Nginx 80/443 反代时后端监听 `127.0.0.1:4190` 没问题；若无反代直接 `IP:端口` 给浏览器访问，请将公网端口设为 `8190` 等浏览器安全端口**。
- **可选切回 Flutter Web**：如需托管 `build/web/`，先在装有 Flutter 的机器构建并上传 `build/web/`，再在 `deploy/.env` 中设置 `WEB_SRC=build/web` 或传参 `--web-dir build/web`。

> **重要合规与过渡期边界**
> - 服务端已支持 **Node 22 原生 SQLite WAL 持久化**（默认 `DATA_FILE=/var/lib/cdut-forum/data.sqlite`，也兼容 `.json`；从旧版 `data.json` 切换到 `data.sqlite` 时自动迁移历史数据），重启保留全部话题、楼层、评课、成理传承、会话、点赞、举报、动态邀请码与审计日志；**不保存明文密码、明文邮箱与明文邀请码**。
> - 每日自动备份：`deploy/cdut-forum-backup.timer` 每日 03:15 调用 `scripts/backup.sh` 执行 SQLite 在线热备 + `PRAGMA integrity_check` + gzip 压缩（保留最近 14 天至 `/var/lib/cdut-forum/backups/`，零常驻内存）。恢复命令：`sudo systemctl stop cdut-forum && gunzip -c /var/lib/cdut-forum/backups/<file>.sqlite.gz | sudo tee /var/lib/cdut-forum/data.sqlite >/dev/null && sudo chown cdut-forum:cdut-forum /var/lib/cdut-forum/data.sqlite && sudo systemctl start cdut-forum`。
> - 生产模式（`NODE_ENV=production`）已默认**禁用** `POST /auth/invite/reset`（返回 `403`），并内置基础防刷限流；配置 `SMTP_HOST` / `SMTP_USER` / `SMTP_PASS` 后校园邮箱验证码自动经原生 TLS/STARTTLS SMTP 真发邮件，未配置时回退服务端日志模式。
> - 配置随机 `ADMIN_TOKEN` 后可访问网页端 `#/admin` 处理举报/版权下架、批量签发一次性邀请码与查看审核日志；未配置时管理接口自动关闭（`503`）。
> - 请在 `deploy/.env` / `/etc/cdut-forum.env` 中配置随机 `CDUT_INVITE_CODE` 与 `ADMIN_TOKEN`；校园邮箱白名单保持 `@stu.cdut.edu.cn` / `@cdut.edu.cn`。

## 1. 方式 A：Docker Compose 部署（推荐）

```bash
git clone https://github.com/determine123/cdut-forum.git /opt/cdut-forum
cd /opt/cdut-forum
cp deploy/.env.example deploy/.env
# 编辑 deploy/.env：
#   - 强烈建议填写随机 CDUT_INVITE_CODE
#   - 无反代直连 IP:4190：设置 BIND_HOST=0.0.0.0
#   - 前置 Caddy/Nginx 反代：保持 BIND_HOST=127.0.0.1

bash scripts/deploy.sh --mode docker
```

常用运维命令：

```bash
docker compose --env-file deploy/.env ps
docker compose --env-file deploy/.env logs -f cdut-forum
bash scripts/healthcheck.sh --url http://127.0.0.1:4190
```

## 2. 方式 B：systemd 原生运行（Node >= 22）

```bash
git clone https://github.com/determine123/cdut-forum.git /opt/cdut-forum
cd /opt/cdut-forum
bash scripts/deploy.sh --mode systemd --app-dir /opt/cdut-forum
```

配置位于 `/etc/cdut-forum.env`（默认仅监听 `127.0.0.1:4190`、`WEB_ROOT=/opt/cdut-forum/web-flow`），日志用 `journalctl -u cdut-forum -f` 查看。

## 3. 反向代理（域名留空 → 之后一键补域名）

### Caddy（推荐，域名到位后自动 TLS）

- **IP 模式（当前默认）**：`deploy/Caddyfile` 的 `:80` 块可直接反代 `127.0.0.1:4190`。
- **切到域名**：解析域名 A 记录到服务器 → 注释 `:80` 块 → 取消注释 `{$SERVER_NAME}` 块 → 设置 `SERVER_NAME=bbs.example.org` 后 reload Caddy。

### Nginx

- **IP 模式（当前默认）**：`deploy/nginx.conf` 使用 `server_name _;` 监听 80 并反代 `127.0.0.1:4190`（已启用 gzip 压缩）。
- **切到域名**：将 `server_name _;` 替换为实际 `SERVER_NAME`，并用 Certbot 或已有证书启用下方 443 TLS 块。

## 4. 后续：官网、微信小程序与原生端

- **官网**：部署出公网地址后，把 `website/index.html` 中 `#webLink` 与 `#openWeb` 替换为公网地址（如 `http://<服务器IP>:4190/` 或 `https://<SERVER_NAME>/`）。
- **微信小程序（阶段 2）**：见 `miniprogram/README.md`；上线须具备已备案 HTTPS 域名、合规主体与 UGC 内容安全审核。
- **Android APK（阶段 3）**：待网页端与小程序稳定后再用公网 `BACKEND_URL` 统一重编：
  ```bash
  flutter build apk --release --target-platform android-arm64 \
    --dart-define=BACKEND_URL=https://<SERVER_NAME>
  ```

## 5. 回退

- Docker：回退 `git` 到上一版本后重跑 `bash scripts/deploy.sh --mode docker`；临时停机 `docker compose --env-file deploy/.env down`。
- systemd：回退 `/opt/cdut-forum` 后执行 `sudo systemctl restart cdut-forum`；临时停机 `sudo systemctl stop cdut-forum`。
