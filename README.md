# 成理校内论坛 · CDUT Campus Forum（项目立项）

> **状态**：立项与方案阶段（Phase 1）。客户端骨架已可运行（离线演示），服务端与身份接入待确认。
> **定位**：成都理工大学**校内**论坛，仅面向本校在读学生、校友与教职工开放。发起人已获学校相关授权。

## 一句话说明

做一个**只给成都理工大学自己人用**的校内社区：匿名发帖、实名准入（身份只用于验证，不对外暴露），基于开源论坛框架自建，不复制任何他校社区。

## 三条必须写在最前面的边界

1. **不复刻他校社区**。水源社区是上海交大运营的私有社区，不是开源项目，不能复制、改名或宣称「成理版水源」。可合法复用的只有其底层 **Discourse（GPL-2.0 开源论坛框架）**。
2. **形象：自创恐龙 IP**。不直接借用成都理工大学 70 周年校庆吉祥物「理小川」「林小柒」（校方公告：其知识产权归学校所有）。本项目采用**自创恐龙形象**（沿用合川马门溪龙、林氏开江龙等校园恐龙文化基因，原创命名与绘制），仅在文档中致谢校庆吉祥物的文化出处。
3. **已获授权，仍要留痕**。发起人已获成都理工大学相关授权。上线前按 `docs/IDENTITY_AND_COMPLIANCE.md` 第 5 节核对授权覆盖项（校名 / 校徽 / 吉祥物形象是否在授权范围内），并把授权材料脱敏归档到 `docs/authorization/`。

## 目标与不做的事

**做**：匿名发帖/回帖、版块分类、搜索、收藏、草稿、消息提醒、举报与审核、深色模式、手机优先。

**不做**：不发私信、不做商城/支付、不做直播、不接广告、不做用户画像与推荐算法、不采集与论坛无关的个人信息；**不接入「微控理工」等第三方平台的账号体系**（校网信处已将其仿冒统一认证、爬取数据的行为定性为钓鱼）。

## 当前进度

| 模块 | 状态 |
| --- | --- |
| 立项文档（本文件） | ✅ 完成 |
| 技术方案（`docs/ARCHITECTURE.md`） | ✅ 完成 |
| 身份与合规方案（`docs/IDENTITY_AND_COMPLIANCE.md`） | ✅ 完成 |
| Flutter 客户端骨架（离线演示可跑） | ✅ 完成（`lib/`，通过 `flutter test`） |
| Discourse 部署方案与配置清单（`docs/DISCOURSE_SETUP.md`） | ✅ 完成 |
| 统一身份认证接入（SSO / 砚湖易办） | 📄 方案已写（`docs/CDUT_SSO.md`，官方入口 `cas.paas.cdut.edu.cn`），⏳ 待向网信处登记接入 |
| 授权文件归档与授权范围核对 | ⏳ 待补充 `docs/authorization/` |
| 服务端部署与真实数据联调 | ⏳ 待服务器与接入方式确认 |

## 快速开始（客户端）

```bash
cd cdut-forum
flutter pub get
flutter analyze
flutter test
flutter run -d chrome        # 或 -d windows / android 设备
```

默认运行**离线演示模式**，内置虚构的版块与话题，不访问任何真实服务。

接入已部署的 Discourse 后端（服务端就绪后）：

```bash
flutter run --dart-define=BACKEND_URL=https://bbs.example.org
# 或构建：flutter build apk --release --dart-define=BACKEND_URL=https://bbs.example.org
```

`--dart-define=BACKEND_KEY=...` 可附加只读 API Key；认证与匿名映射由服务端完成，客户端永不接触学号与学校密码。

> 看板与联调：`flutter build web --release` 已验证可构建；`flutter test` 18 项（含 CAS 校验解析与 Discourse 适配）。

## 本地联调（CAS 未就绪时的真实链路）

网信处统一身份认证尚未开通时，用**校园邮箱验证码 + 邀请码**过渡，先跑通客户端 ↔ 真实 HTTP API：

```bash
node server/server.mjs                                   # 终端 A：本地服务端 127.0.0.1:4190
flutter run -d chrome --dart-define=BACKEND_URL=http://127.0.0.1:4190
flutter test test/integration_local_test.dart            # 终端 B：真实 HTTP 联调测试（无 mock）
node --test server/test/server.test.mjs                  # 服务端单测
```

详见 [本地联调与过渡部署](docs/LOCAL_INTEGRATION.md)。

## 目录

- `lib/` Flutter 客户端：自适应界面、离线演示数据、Discourse 后端适配、CAS/SSO 接入层、版块/话题/楼层模型、主题
- `docs/` 立项与技术方案
- 后续：`server/`（Discourse 部署与配置）、`admin/`（审核后台，按需）

## 参考与致谢（只借鉴思路，不复制代码）

- **Discourse**（GPL-2.0）：开源论坛框架，本项目自建论坛的技术基座。
- **上海交通大学水源社区**：仅作为「校内实名社区」的产品形态参考；本项目与其无任何代码、数据或品牌关联。
- **TairanHe/SJTU-Anonymous_Forum**（Apache-2.0）与后续 Kotlin 重写版：借鉴「校内身份 → 匿名发帖」的匿名社区产品思路；本项目不复制其代码与界面。
- **成都理工大学** 70 周年校庆吉祥物「理小川」「林小柒」及校徽、校名：版权归学校所有，本项目仅在文档中作为校园文化出处致谢，不在产品中使用其形象。

## 许可

本项目以 **GPL-3.0** 开源，参见 [LICENSE](LICENSE)。欢迎查看源码、提交 Issue 或参与贡献；二次分发与修改须遵循 GPL-3.0 条款。
