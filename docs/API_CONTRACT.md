# 后端 HTTP API 契约（网页端 / Android 端 / 小程序端共用）

> 适用版本：`server/server.mjs` `v0.15.0`（与 Discourse 读接口同构，SQLite WAL 零依赖持久化版，含砚湖易办 CAS 2.0/3.0 协议、多角色身份、课程与教师评价、成理传承、原生 SMTP 发信、响应 gzip 压缩与审核管理后台）。
> 公网过渡地址：`http://43.167.191.196:8190`（后续绑定域名后切 `https://<SERVER_NAME>`）。

## 认证头约定

所有需要登录态的写接口与可选读增强接口支持任一 Header：

- `Authorization: Bearer <token>`（推荐）
- `X-Session-Token: <token>`

未登录调用写接口统一返回 `401 { "error": "..." }`；触发限流统一返回 `429 { "error": "..." }`。

## 1. 健康检查与读接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/health` | 返回 `{ ok, service, version, persistence, auth, features, counts }` |
| `GET` | `/categories.json` | 返回 `{ category_list: { categories: [...] } }` |
| `GET` | `/latest.json` | 置顶优先，支持 `?sort=active\|newest\|likes\|views` 与 `?audience=all\|undergrad\|grad\|faculty\|alumni`，返回 `{ topic_list: { topics: [...] } }` |
| `GET` | `/c/:id/l/latest.json` | 按版块筛选（支持相同 `sort` / `audience` 参数），返回 `{ topic_list: { topics: [...] } }` |
| `GET` | `/t/:id.json` | 返回话题 + `post_stream.posts`；带会话 Header 时每楼附加 `liked_by_me: boolean` |
| `GET` | `/search.json?q=...` | 搜索标题/摘要/标签，返回 `{ topics: [...] }` |
| `GET` | `/notifications.json?recent=true` | 返回最近动态 `{ notifications: [...] }` |
| `POST` | `/notifications/read-all` | 需登录；将当前通知列表标记为已读，返回 `{ ok: true, unread: 0 }` |

> 传输优化：所有 `> 1 KB` 的文本/JSON/静态资源在请求头含 `Accept-Encoding: gzip` 时自动返回 `Content-Encoding: gzip`。

## 2. 准入与会话接口

| 方法 | 路径 | 请求体 | 响应 |
| --- | --- | --- | --- |
| `POST` | `/auth/email/request` | `{ email }` | `200 { ok: true, sent: true, expiresInSeconds: 600 }`（仅 `@stu.cdut.edu.cn` / `@cdut.edu.cn`，60s 冷却） |
| `POST` | `/auth/email/verify` | `{ email, code }` | `200 { ok: true, token, anonymousName }` |
| `POST` | `/auth/invite/verify` | `{ code }` | `200 { ok: true, token, anonymousName }`（一次性，重复使用返回 `409`） |
| `GET` | `/auth/me` | 无（带认证头） | `200 { ok: true, authenticated: true, anonymousName, role, roleLabel, authMethod }` |
| `POST` | `/auth/logout` | 无（带认证头） | `200 { ok: true }` |
| `GET` | `/auth/cas/status` | 无 | `200 { ok, enabled, provider, casBase, callbackConfigured, loginPath, androidLoginPath, androidCallbackScheme }` |
| `GET` | `/auth/cas/login` | `?client=android` 可选 | `302` 跳转 `cas.paas.cdut.edu.cn/cas/login?service=...`（未启用返回 `503`；Android 端以 HttpOnly Cookie 标记而不改 `service` 白名单） |
| `GET` | `/auth/cas/callback` | `?ticket=ST-xxx` | 服务端校验 ticket + 防重放，映射匿名号；网页端 `302` 至 `/#/auth/cas?code=...`，Android 端返回 `cdutforum://auth/cas?code=...` 深链桥接页 |
| `POST` | `/auth/cas/exchange` | `{ code }` | 消费一次性 `code`，返回 `200 { ok, token, anonymousName, role, roleLabel, authMethod: "cas" }` |
| `GET` | `/auth/cas/logout` | 无 | `302` 跳转学校 CAS 官方单点登出页 |

> 安全说明：`POST /auth/invite/reset` 仅在本地非生产模式下可用；`NODE_ENV=production` 时固定返回 `403`。

## 3. 社区写接口（需登录会话）

| 方法 | 路径 | 请求体 | 成功响应 |
| --- | --- | --- | --- |
| `POST` | `/topics` | `{ title, category_id, raw, tags? }` | `201 { ok: true, topic, post }`（标题 3–120 字，正文 2–5000 字，最多 5 个标签） |
| `POST` | `/t/:id/posts` | `{ raw, reply_to_post_number? }` | `201 { ok: true, post, topic }`（正文 1–5000 字，自动生成回复通知） |
| `POST` | `/posts/:id/like` | `{}` | `200 { ok: true, post_id, liked, like_count }`（幂等切换点赞/取消点赞） |
| `POST` | `/reports` | `{ target_type: "topic"|"post"|"course_review"|"heritage", target_id, reason }` | `201 { ok: true, id }`（原因 2–300 字，写入持久化举报/版权下架队列） |

## 4. 多角色身份、课程与教师评价、成理传承

| 方法 | 路径 | 请求体 / 查询参数 | 响应 |
| --- | --- | --- | --- |
| `POST` | `/auth/role` | `{ role: "undergrad"|"grad"|"faculty"|"alumni" }`（需登录） | `200 { ok: true, role, roleLabel }` |
| `GET` | `/api/v1/courses` | `?q=&college=&level=all|undergrad|grad` | `200 { ok: true, courses: [...] }`（含综合/授课/给分/负荷均分） |
| `GET` | `/api/v1/courses/:id` | 无 | `200 { ok: true, course, reviews, heritage }` |
| `POST` | `/api/v1/courses` | `{ name, teacher, college, level, credits?, schedule_hint? }`（需登录） | `201 { ok: true, course }` |
| `POST` | `/api/v1/courses/:id/reviews` | `{ overall, clarity, grading, workload, semester?, comment }`（1–5 整数，需登录） | `201 { ok: true, review, course }` |
| `GET` | `/api/v1/heritage` | `?q=&category=notes|review|lab|guide|repo&level=&course_id=` | `200 { ok: true, items: [...] }` |
| `POST` | `/api/v1/heritage` | `{ title, category, level, college?, course_id?, summary?, content, repo_url?, license? }`（需登录，外链仅限 `https://`） | `201 { ok: true, item }` |
| `POST` | `/api/v1/heritage/:id/star` | `{}`（需登录） | `200 { ok: true, id, starred, stars }` |

## 5. 审核与管理后台（需 `X-Admin-Token` 与 `ADMIN_TOKEN` 环境变量）

| 方法 | 路径 | 请求体 / 查询参数 | 响应 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/admin/overview` | 无 | `200 { ok, version, persistence, smtpConfigured, counts }` |
| `GET` | `/api/v1/admin/reports` | `?status=all|open|resolved|dismissed` | `200 { ok, reports: [...] }`（含目标内容预览） |
| `POST` | `/api/v1/admin/reports/:id/resolve` | `{ action: "dismiss"|"remove"|"lock", note? }` | `200 { ok, report, effected }`（写入审计日志） |
| `GET` | `/api/v1/admin/invites` | 无 | `200 { ok, invites: [...] }`（脱敏 hint 与核销状态） |
| `POST` | `/api/v1/admin/invites` | `{ count?: 1..20, note? }` | `201 { ok, created: [{ id, code, hint, note }] }`（明文仅签发时返回一次） |
| `GET` | `/api/v1/admin/audit` | 无 | `200 { ok, logs: [...] }`（最近 50 条审核/签发审计日志） |
