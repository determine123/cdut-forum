# 多端推进路线图（参考水源 / Discourse 信息流思路）

> 原则：**只借鉴「网页优先、信息流阅读、零安装门槛」的架构与交互思路，不复制任何他校社区代码、资源或品牌。**
> 三端共用同一套 Discourse 同构 HTTP API（`server/server.mjs`，正式阶段可切换自建 Discourse）与合规边界（不保存学校统一认证密码、校园邮箱白名单 `@stu.cdut.edu.cn` / `@cdut.edu.cn`、对外仅显示匿名号）。

## 阶段优先级

| 顺序 | 端形态 | 目录 | 当前状态 | 上线依赖 |
| --- | --- | --- | --- | --- |
| **1（最优先）** | **网页端 Flow / PWA**（零构建轻量版，手机/桌面自适应） | `web-flow/` | ✅ 已完成可运行联调版（保留原 Flutter Web `web/` + `build/web/` 备选） | 公网服务器（先 IP 访问，域名后补） |
| **2（次优先）** | **微信小程序端**（原生 WXML/WXSS/JS，零 npm 依赖） | `miniprogram/` | ✅ 已完成可导入微信开发者工具预览骨架（含离线演示） | **已备案 HTTPS 域名**、非个人主体/类目资质、UGC 内容安全审核 |
| **3（最后）** | **Android / iOS 原生应用端**（Flutter 客户端） | `lib/`、`android/` | ⏸ 维持现有 `v0.1.0` APK 与测试，暂停新增原生端投入 | 等网页端与小程序跑通真实用户反馈后再收口上架 |

## 阶段 1：为什么新增轻量 `web-flow/`（而非只靠 Flutter Web）

| 对比项 | `web-flow/`（推荐先行） | Flutter Web（`build/web/`） |
| --- | --- | --- |
| 首屏体积 | 约数十 KB（原生 HTML/CSS/JS + 小图标） | `main.dart.js` ~2.9 MB + 本地 `canvaskit/` 数 MB |
| 微信内浏览器打开速度 | 秒开 | 偏慢 |
| 换服务器 IP / 域名 | **默认同源自适应，无需重编**（也可 `?api=` 覆盖） | 需重跑 `flutter build web --dart-define=BACKEND_URL=...` |
| 构建依赖 | 零构建、无需 Flutter SDK | 需本地安装匹配版本 Flutter SDK |
| 主题与功能 | 发现流 / 搜索 / 版块 / 楼层 Hash 路由 / 消息 / 邮箱与邀请码登录 / 深浅色 / PWA | 完整复刻原生端控件 |

本地立即体验轻量网页端（零改动服务端代码）：

```bash
WEB_ROOT=./web-flow node server/server.mjs
# 浏览器打开 http://127.0.0.1:4190/
```

（PowerShell：`$env:WEB_ROOT="./web-flow"; node server/server.mjs`）

## 阶段 2：微信小程序上线硬门槛（提前避坑）

1. **不能用裸 IP 或 HTTP**：生产环境必须有 **已备案 HTTPS 域名**，并在微信公众平台登记 `request` 合法域名。
2. **主体与类目审核**：论坛 / 社区 / UGC 类目一般要求高校、事业单位或企业主体，个人主体无法过审。
3. **先审后发 / 内容安全**：开放发帖与回复前，后端必须接入微信 `msgSecCheck` / `mediaCheckAsync`、敏感词过滤、人工审核队列与用户举报/屏蔽。
4. **认证合规**：小程序内**不得出现统一身份认证密码输入框**；现阶段走校园邮箱验证码与校友邀请码，二期接入学校官方 CAS。

## 阶段 3：Android / 各手机应用端收口

待网页端与微信小程序完成内测并确定真实发帖、回复、点赞、举报、审核、CAS 接口契约后，再统一回填 Flutter 客户端（`lib/`、`android/`），一次性构建正式签名版（release keystore）APK 与其他移动/桌面端。

## 验收节奏

- **网页端上线门槛**：`scripts/healthcheck.sh` 通过 → 手机浏览器与微信内打开秒开 → 邮箱验证码/邀请码流程跑通 → 移除/保护演示接口 `/auth/invite/reset` 与默认演示邀请码。
- **小程序提审门槛**：`API_BASE` 切换备案 HTTPS 域名 → 主体与类目就绪 → 接入内容安全与举报审核 → 补全隐私指引弹窗。
- **原生端收口门槛**：多端 API 契约冻结 → 正式签名证书 → 双端回归测试。
