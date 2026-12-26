# 成理校内论坛 Android 构建

使用 Flutter 3.47.9、JDK 17 和 Node 22。测试在回环地址的随机端口启动独立 Node 实例，结束后关闭，无需启动开发服务。

```sh
flutter pub get
flutter analyze
flutter test
flutter test --dart-define=BACKEND_URL=http://43.167.191.196:8190 test/public_read_test.dart
flutter build apk --release --target-platform android-arm64 --dart-define=BACKEND_URL=http://43.167.191.196:8190
```

未传 BACKEND_URL 时使用离线演示。公网测试只读论坛内容，另向邮箱申请接口提交 example.invalid 以验证拒绝行为。过渡 HTTP 不加密，切换 HTTPS 后删除公网 IP 的明文例外并重新构建。切换地址后需重新登录。仅在本机偏好中保存主题、服务地址隔离的令牌和匿名号，退出时删除当前会话。正式运营前建议将令牌迁入系统安全存储。

签名可通过 android/key.properties 的 storeFile、storePassword、keyAlias、keyPassword 配置。路径相对 android 目录或使用绝对路径。环境变量 ANDROID_STORE_FILE、ANDROID_STORE_PASSWORD、ANDROID_KEY_ALIAS、ANDROID_KEY_PASSWORD 优先。正式构建必须配置完整密钥，或在 android/key.properties 中使用 signingFile 指向仓库外的属性文件。仅显式设置 CDUT_TEST_APK=true 时允许缺省密钥生成调试签名测试包。不得提交签名材料。覆盖安装要求签名一致，临时 CI 主机的 debug 签名可能不同。

工作流合入默认分支后可在 Actions 选择 Android arm64 APK，指定 BACKEND_URL，下载测试包及校验文件。工作流默认不发布 Release。

## v0.3.0 校园工具与联调

Android 分支独立于服务端开发。新版写接口需要服务端 v0.12.0。将对应的 server/server.mjs 本地路径传入下列测试，测试进程只监听回环随机端口，关闭持久化和 SMTP，使用虚构会话完成发帖、回复、点赞、举报、评课和收藏。不要传入公网地址。

```sh
flutter test --dart-define=CAMPUS_FIXTURE=/path/to/cdut-forum/server/server.mjs
```

课表、模拟方案、成绩和计分设置按后端与匿名号保存在本机。访客和登录身份分开存储，卸载应用或清除存储会丢失本机记录。按网页端 11 节时间表换算，日历以中国标准时间生成 UTC 事件。第一周起始日按所选日期所在周的周一计算。绩点为试算值，教务系统结果优先。

安卓真机验收建议覆盖从 v0.3.3 升级、切换角色和版块、弱网重试、学期跨年与单双周冲突、日历文件导入、重启恢复与切换账号隔离。仓库不保存用户课表、成绩或签名材料。
