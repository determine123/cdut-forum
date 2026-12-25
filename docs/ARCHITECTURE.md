# 技术方案 · 成理校内论坛

## 1. 总体架构

```
┌────────────────────┐        HTTPS        ┌──────────────────────────┐
│  Flutter 客户端     │  ───────────────▶   │  反向代理 (Caddy/Nginx)   │
│  Android / Windows  │                     │   TLS · 静态资源 · 限流    │
│  / macOS / Linux    │                     └───────────┬──────────────┘
└────────────────────┘                                 │
┌────────────────────┐                                  ▼
│  Web / PWA（可选）  │  ───────────────▶   ┌──────────────────────────┐
└────────────────────┘                     │  Discourse (Docker)       │
                                           │  用户 · 话题 · 帖子        │
                                           │  审核 · 通知 · 匿名扩展    │
                                           └───────────┬──────────────┘
                                                       ▼
                                           ┌──────────────────────────┐
                                           │ PostgreSQL 16 · Redis 7   │
                                           │ 持久卷每日备份            │
                                           └──────────────────────────┘
```

**为什么以 Discourse 为后端基座**
- 开源（GPL-2.0）、成熟、有完整的话题/帖子/通知/审核/权限/邮件体系，不必重写。
- 自带 REST API 与 OAuth / OpenID Connect 登录插件，客户端可直接对接。
- 可直接关闭开放注册，改用邀请与邮箱白名单（见 `IDENTITY_AND_COMPLIANCE.md`）。
- 与「水源社区」同属 Discourse 形态，但**代码、配置、数据完全自建**，不复制对方任何内容。

**客户端**（已实现，`lib/`）
- Flutter，一套代码覆盖 Android（主线）与桌面；Material 3、深浅色、自适应布局（≥900px 用侧栏导航）。
- 数据层抽象 `ForumBackend`：当前 `DemoBackend` 离线演示；后续 `DiscourseBackend` 走 `/api/v1` 或同源代理，界面层不变。
- 已有界面：发现流（版块筛选、置顶、匿名作者、相对时间、楼层预览）、话题详情（楼层阅读）、版块导览、消息通知、我的（匿名身份、准入说明、主题切换）。

## 2. 数据模型（与 Discourse 对齐的简化视图）

| 实体 | 关键字段 |
| --- | --- |
| Category | id、name、slug、color、description、topicCount |
| Topic | id、title、slug、categoryId、author、createdAt、likeCount、replyCount、viewCount、lastPostedAt、isPinned、isLocked、tags、excerpt |
| Post | id、topicId、postNumber、author、createdAt、body（本地为富文本；接入 Discourse 后为消毒后的 HTML）、likeCount |
| User（匿名展示） | anonymousName（匿名号）、badge（在校生/校友/版主）、isAnonymous |
| Notification | id、type（reply/like/mention/system）、topicId、actor、excerpt、createdAt、read |

**匿名模型**：`User.account`（学号/工号）只存在于登录与会话；对外展示的 `anonymousName` 是系统随机生成的匿名号（如「砚湖-4821」「地质锤-1024」）。二者映射由服务端单向保存且仅管理员持密钥，客户端拿不到学号。发帖、回帖、点赞全部挂在匿名号上，不可回溯。

## 3. 客户端分层（`lib/`）

```
lib/
├── main.dart      应用入口、自适应壳、发现/版块/消息/我的/话题详情；AppState.fromEnvironment() 读 BACKEND_URL
├── models.dart    Category / Topic / Post / ForumUser / Notification + 相对时间
├── backend.dart   ForumBackend 抽象 + DemoBackend（离线）+ DiscourseBackend（真实 REST）
├── sso.dart       成都理工大学 CAS 接入：登录/校验地址拼接、JSON 响应解析、CasClient
├── login_page.dart 准入页（校园邮箱 / SSO / 校友邀请码）
└── theme.dart     Material 3 深浅色主题（砚湖青 + 暖琥珀，瓷白/曜暗表面）
```

后续替换点只有 `DiscourseBackend`；接入后把 `AppState.backend` 从 `DemoBackend` 切过去即可。

## 4. 部署形态

- 一台校内或云主机（2C4G 起），Docker Compose 起 `discourse + postgres + redis + caddy`。
- 域名：`bbs.你的域名`（不要使用 `cdut.edu.cn` 子域，除非学校正式分配，避免借用学校域名）。
- 备份：每日 `pg_dump` + 上传附件打包，保留 7 天；异地一份到对象存储。
- 监控：`/srv/status` 健康检查与 uptime 告警；额度限制（登录试错、发帖频率、上传大小）。
- 合规：用户可自助注销；管理员可导出单用户全部数据；隐私政策与社区规则公开在 `/privacy` 与 `/guidelines`。

## 5. 里程碑

| 阶段 | 内容 | 依赖 |
| --- | --- | --- |
| **M0（现在）** | 立项文档、技术方案、Flutter 离线骨架 | ✅ 完成（`flutter analyze` 0 issues、`flutter test` 8/8） |
| **M1** | 学校沟通：自建平台合规、统一身份认证接入方式 | 已获授权，走正式流程留痕 |
| **M2** | 服务器部署 Discourse，配置关闭注册 + 邀请码 + 邮箱白名单 | 服务器就绪 |
| **M3** | 对接真实接口：话题列表 / 详情 / 搜索 / 登录 / 匿名发帖 | M2 |
| **M4** | 上线内测（邀请 50 人），收集反馈，补举报与审核 | M3 |
| **M5** | 校内推广（校内公众号、校园墙、社团合作） | M4 |

## 6. 风险与对策

| 风险 | 影响 | 对策 |
| --- | --- | --- |
| 学校不开放 SSO | 无法「实名准入」 | 先做校园邮箱验证 + 校友邀请码；同时申请 CARSI 或 OAuth 接入 |
| 匿名被滥用 | 违法违规内容 | 举报 + 人工审核 + 敏感词 + 发帖限频 + 封禁 |
| 版权（校徽/吉祥物/他校社区） | 侵权 + 下架 | 有授权则按授权范围使用并留档；未覆盖的造型用自创视觉；不使用他校品牌 |
| 服务器成本 | 持续支出 | 校友/社团自筹或学校支持；从低配起步 |
| 法规（个人信息保护） | 合规风险 | 最小化收集、加密存储、可注销、公开隐私政策 |
