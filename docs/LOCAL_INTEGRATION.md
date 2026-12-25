# 本地联调与过渡部署（CAS 未就绪时的真实链路）

网信处统一身份认证（CAS）接入尚未开通时，用**校园邮箱验证码 + 邀请码**作为过渡准入，
先跑通「Flutter 客户端 ↔ 真实 HTTP API」的真实数据流。

## 1. 启动本地服务端（Node 零依赖）

```bash
cd cdut-forum
node server/server.mjs           # 默认 127.0.0.1:4190
# 或：PORT=4190 HOST=0.0.0.0 node server/server.mjs  （给同一 Wi-Fi 的手机访问）
```

启动后可用 `curl` 验证：

```bash
curl http://127.0.0.1:4190/api/v1/health
curl http://127.0.0.1:4190/categories.json
curl http://127.0.0.1:4190/latest.json
```

服务端接口与 Discourse 同构，客户端 `DiscourseBackend` 可直接指向它：

| 接口 | 作用 |
| --- | --- |
| `GET /api/v1/health` | 健康检查（返回版本、准入能力、数据统计） |
| `GET /categories.json` | 版块列表 |
| `GET /latest.json` | 最新话题（置顶优先） |
| `GET /c/:id/l/latest.json` | 按版块筛选 |
| `GET /t/:id.json` | 话题详情与楼层 |
| `GET /search.json?q=` | 搜索 |
| `GET /notifications.json` | 消息动态 |
| `POST /auth/email/request` | 发送校园邮箱验证码（**验证码打印在服务端日志**） |
| `POST /auth/email/verify` | 校验验证码 → 发放会话令牌与匿名号 |
| `POST /auth/invite/verify` | 校验邀请码（演示码 `CDUT-2026-DEMO`，一次性） |

> 联调约定：验证码不通过接口返回，只在服务端日志打印（生产接 SMTP 后改为发信）。
> 学号/邮箱只入服务端内存映射，客户端永远拿到的是匿名号。

## 2. 让客户端指向本地服务端

```bash
# 桌面 / 浏览器（Web）
flutter run -d chrome --dart-define=BACKEND_URL=http://127.0.0.1:4190

# 手机（与电脑同一 Wi-Fi，服务端用 HOST=0.0.0.0 启动）
flutter run -d <android-device> --dart-define=BACKEND_URL=http://<电脑局域网IP>:4190
```

构建发行包：

```bash
flutter build apk --release --target-platform android-arm64 \
  --dart-define=BACKEND_URL=https://bbs.example.org
```

未设置 `BACKEND_URL` 时，客户端仍运行离线演示模式（内置虚构数据）。

## 3. 真实联调验证

```bash
# 终端 A：启动服务端
node server/server.mjs

# 终端 B：运行真实 HTTP 联调测试（无 mock，直连 127.0.0.1:4190）
flutter test test/integration_local_test.dart

# 服务端单测
node --test server/test/server.test.mjs
```

联调覆盖：版块、最新话题（置顶）、按版块筛选、话题详情楼层、搜索、通知、
校园邮箱非白名单拒绝、邀请码准入与会话发放。

## 4. 过渡部署形态

```
Flutter 客户端 ──HTTPS──▶ 反向代理(Caddy/Nginx) ──▶ Node 服务端(server/server.mjs)
                                                    ├─ 论坛数据（内存/JSON，后续换 PostgreSQL）
                                                    └─ 准入：邮箱验证码 / 邀请码（后续换 CAS/SSO）
```

- 单机 `2C4G` 即可；反向代理负责 TLS 与限流，Node 服务监听 127.0.0.1。
- 数据持久化：在 Node 层加 JSON 文件或 PostgreSQL；接口结构不变。
- 正式切换到 Discourse：客户端只需把 `BACKEND_URL` 指到 Discourse 站点，
  `DiscourseBackend` 的接口路径与这里同构。

## 5. 上线前合规开关

- 仅允许校园邮箱域名（`@stu.cdut.edu.cn` / `@cdut.edu.cn`）注册；邀请码一次性、可追溯。
- 不收集砚湖易办/统一认证密码；不接入第三方校园平台账号。
- 隐私政策、社区规则、用户协议三页公开；举报与审核后台就绪后再开放注册。

## 6. 网页端（PWA）与手机端

同一个 Node 服务端同时托管网页端与 API，**浏览器直接打开即可用**：

- 桌面浏览器：`http://127.0.0.1:4190/`
- 手机（与电脑同一 Wi-Fi）：`http://<电脑局域网IP>:4190/`（服务端用 `HOST=0.0.0.0 node server/server.mjs` 启动）
- 手机 Safari / Chrome 可「添加到主屏幕」→ 以 PWA 方式全屏打开（`manifest.json` + `sw.js` 离线壳）

手机端（Android）：安装 `cdut-forum-v0.1.0-local.apk`（arm64，已指向 `http://127.0.0.1:4190`）。
真机与电脑不在同一机时，把 APK 重新构建为局域网地址：

```bash
flutter build apk --release --target-platform android-arm64 \
  --dart-define=BACKEND_URL=http://<电脑局域网IP>:4190
```

构建网页端：

```bash
flutter build web --release --dart-define=BACKEND_URL=http://127.0.0.1:4190
# 产物在 build/web，由 server/server.mjs 同源托管
```

> 注意：Flutter Web 默认从 Google CDN 加载 CanvasKit；本项目 `web/flutter_bootstrap.js`
> 已改为本地 `canvaskit/`，并禁用 Flutter 自带 Service Worker，避免离线/内网环境启动卡住。

