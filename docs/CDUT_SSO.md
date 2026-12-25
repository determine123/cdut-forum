# 接入成都理工大学统一身份认证（SSO / 砚湖易办）

> 目标：用户点击「使用学校统一身份认证登录」→ 跳转学校**官方认证页** → 认证成功后回调本论坛完成登录。
> **原则：本论坛永不接触、永不保存用户的砚湖易办/统一认证密码；密码只在 `cas.paas.cdut.edu.cn` 的官方页面输入。**

## 1. 已确认的学校官方入口

| 项 | 地址 |
| --- | --- |
| 统一身份认证（CAS）登录入口 | `https://cas.paas.cdut.edu.cn/cas/login?service=<回调地址>` |
| 砚湖易办 | `https://bsdt.cdut.edu.cn` |
| 统一身份认证使用手册 | https://wxc.cdut.edu.cn/info/1013/1560.htm |
| 砚湖易办使用手册 | https://wxc.cdut.edu.cn/info/1013/1241.htm |
| 个人安全中心 | https://personal-security-center.paas.cdut.edu.cn |

协议为 **CAS（Central Authentication Service）**：`/cas/login?service=...`、`/cas/serviceValidate?ticket=...&service=...`、`/cas/logout?service=...`。具体版本（CAS 2.0 / 3.0）以网信处提供的接口文档为准。

## 2. 需要向学校网络与信息化处确认的事项

学校通知要求「系统集成参照《成都理工大学信息系统集成技术标准》执行」，新系统接入统一认证需按流程登记。联系**数据与信息系统中心**（电话 84079530 / 84078860）确认：

1. **能否接入**：本论坛（校友发起、已获学校授权）是否可登记为校内接入应用。
2. **协议与版本**：CAS 2.0 / 3.0，是否支持 OAuth2/OIDC。
3. **分配凭据**：client_id / service 白名单、共享密钥（如需）。
4. **允许回调的 service 地址**（需精确匹配，如 `https://bbs.example.edu.cn/auth/cas/callback`）。
5. **获取属性**：学号/工号、姓名、身份类别（本科/研究生/教职工/校友）、院系——用于「在校生 / 校友 / 教职工」徽标与准入判定。
6. **登出联动**：`/cas/logout` 是否支持单点登出。
7. **校友账号**：手册说明「离校后身份转为校友，三年未登录会锁定、需重新激活」——确认校友能否通过 CAS 登录。

## 3. 接入流程（服务端，标准 CAS）

```
① 用户点「学校统一身份认证登录」
   GET → https://cas.paas.cdut.edu.cn/cas/login?service=<回调>
② 用户在官方页面输入账号密码（本论坛不接触密码）
③ CAS 重定向回 https://bbs.<domain>/auth/cas/callback?ticket=ST-xxx
④ 服务端校验：
   GET https://cas.paas.cdut.edu.cn/cas/serviceValidate?ticket=ST-xxx&service=<回调>&format=json
   → 返回用户名（学号/工号）与属性
⑤ 服务端建立会话：学号 ↔ 匿名号映射（加密存储，仅存映射不存密码）
⑥ 设置 HttpOnly + Secure + SameSite=Lax 会话 Cookie，跳回首页
⑦ 退出：本地清会话 + 跳转 https://cas.paas.cdut.edu.cn/cas/logout?service=<首页>
```

**校验要点**：`ticket` 一次性、不可复用；`service` 参数必须与登记值完全一致（防开放重定向）；校验响应必须确认 `cas:authenticationSuccess`；失败进入错误页不暴露细节。

## 4. 匿名身份映射

CAS 只返回学号/工号，用于核验；对外展示统一用 `anonymousName`（如「砚湖-4821」）。映射表 `account_hash(sha256(salt+学号)) ↔ anonymous_id` 单向保存，管理员需双人复核才能解匿名，操作写审计日志。**声明学号 / 姓名 / 院系不得写入客户端日志与埋点。**

## 5. Discourse 接入建议

Discourse 已有 `discourse-openid-connect` 插件与 CAS 集成方案。两条路线择一：

- **A（推荐）**：反代/中间层做「CAS → 论坛会话」转换——中间层完成 CAS 登录后，用 Discourse 的 API 签发会话或 SSO 票据；论坛本身不开 CAS 改造。
- **B**：用 Discourse 的 `discourse-openid-connect`，需学校提供 OIDC 端点；若学校只有 CAS，则用 CAS 适配层。

两种方式都应关闭 Discourse 的本地密码登录入口（管理员保留应急通道），保证「只有经统一认证的成理师生能进」。

## 6. 客户端改动（Flutter）

当前 `lib/login_page.dart` 的「方式二 · 学校统一身份认证」按钮是占位。接入后：

1. 点按钮 → `url_launcher` 打开 `https://cas.paas.cdut.edu.cn/cas/login?service=<通用链接>?platform=app`。
2. 学校认证成功后，Deep Link 携一次性 `code` 回调 App（`cdutforum://auth?code=...`）。
3. App 把 `code` 发给论坛后端换取会话令牌；**App 内不实现 CAS 校验**，也不保存密码。
4. 登录后「我的」页可显示「已通过学校统一身份认证」，徽标按身份类别显示「在校生 / 校友 / 教职工」。

## 7. 测试清单

- [ ] 未登录访问受保护页面 → 跳转学校官方登录页
- [ ] 错误密码 / 关闭登录页 → 回落到本论坛错误提示，不泄露账号是否存在
- [ ] 非法 `service` 参数被拒绝
- [ ] 重复/过期 `ticket` 被拒绝
- [ ] 登录成功后学号只进映射表，不出现在任何接口响应与日志
- [ ] 退出登录后 CAS 单点登出回到首页
- [ ] 校友账号（若有）可登录并显示「校友」徽标
- [ ] 学期内未登录到 SSO 的窗口（CAS 会保留会话）——确认论坛登出语义
