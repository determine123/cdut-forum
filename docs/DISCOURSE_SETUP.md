# Discourse 部署与关闭注册配置清单

> Discourse 是开源论坛框架（GPL-2.0），作为本论坛服务端基座。以下为最小可用部署步骤，服务器就绪后照着执行即可。

## 1. 服务器与依赖

- 一台 Linux（Ubuntu 22.04/24.04）2C4G 起步，40GB SSD；域名已解析到服务器，证书自动签发。
- 安装 Docker 与 Docker Compose 插件。
- 不要用 `cdut.edu.cn` 子域（除非学校正式分配）。

## 2. 目录

```
/opt/cdut-forum/
├── docker-compose.yml
├── app.yml            # Discourse 官方 launcher 配置
└── backup/            # 每日备份
```

## 3. `docker-compose.yml`（最小形态）

```yaml
services:
  caddy:
    image: caddy:2
    restart: unless-stopped
    ports: ["80:80", "443:443"]
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy_data:/data
    depends_on: [discourse]

  discourse:
    image: discourse/discourse:latest
    restart: unless-stopped
    env_file: ./discourse.env
    volumes:
      - discourse_data:/var/www/discourse/public/uploads
      - discourse_backups:/var/www/discourse/public/backups
    depends_on: [postgres, redis]

  postgres:
    image: postgres:16
    restart: unless-stopped
    environment:
      POSTGRES_DB: discourse
      POSTGRES_USER: discourse
      POSTGRES_PASSWORD_FILE: /run/secrets/pg_password
    volumes:
      - pg_data:/var/lib/postgresql/data
    secrets: [pg_password]

  redis:
    image: redis:7
    restart: unless-stopped

volumes: { caddy_data: {}, discourse_data: {}, discourse_backups: {}, pg_data: {} }
secrets:
  pg_password: { file: ./pg_password.txt }
```

> 生产环境更推荐使用 Discourse 官方 `launcher`（`app.yml`）方式，它自带升级、SSL、邮件配置与备份。上面 compose 仅作结构示意，正式部署按 [官方安装文档](https://github.com/discourse/discourse/blob/main/docs/INSTALL-cloud.md) 执行。

## 4. 关键站点设置（§ 管理后台）

| 设置 | 值 | 作用 |
| --- | --- | --- |
| `invite_only` | true | 关闭开放注册，仅邀请 |
| `must_approve_users` | true | 新用户先审 |
| `allow_new_registrations` | false | 禁用自助注册入口 |
| `email_domains_allowlist` | `stu.cdut.edu.cn|cdut.edu.cn` | 邮箱白名单（插件或自定义校验） |
| `max_topics_per_day` / `rate_limit_*` | 收紧 | 防刷 |
| `enable_anonymous_users` | 视版本 | 匿名发帖模式 |
| `approve_post_count` | 2~5 | 新用户先审后发 |
| `min_username_length` | 2 | 配合匿名号生成 |

**匿名发帖**：Discourse 自带匿名用户功能（`anonymous_users_enabled`）。若要求「学号→匿名号」映射不可回溯，需在服务端加一层映射表（见 `ARCHITECTURE.md` 的匿名模型），并在反向代理层剥离 `X-Forwarded-User` 等身份头。

## 5. 邮件

- SMTP 用学校邮箱或自建发信服务（如阿里云邮件推送）；发信域做 SPF / DKIM。
- 验证码邮件模板写明「成理校内论坛 · 非官方」，含「非本人操作请忽略」。

## 6. 备份与升级

```bash
# 每日 03:00 备份（cron）
cd /opt/cdut-forum && docker exec discourse /bin/bash -lc \
  "su discourse -c 'bundle exec rake backup:create'" \
  && cp -r discourse_backups /backup/$(date +%F)
# 升级前先备份，再按官方流程升级
```

## 7. 合规开关

- 用户协议、隐私政策、社区规则三页：`/tos`、`/privacy`、`/guidelines`。
- 关闭第三方统计与广告；关闭用户自由上传任意附件类型（仅图片/文档白名单）。
- 管理员操作日志留存，举报处理流程写入版主手册。
