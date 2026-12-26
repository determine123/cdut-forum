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

签名可通过 android/key.properties 的 storeFile、storePassword、keyAlias、keyPassword 配置。路径相对 android 目录或使用绝对路径。环境变量 ANDROID_STORE_FILE、ANDROID_STORE_PASSWORD、ANDROID_KEY_ALIAS、ANDROID_KEY_PASSWORD 优先。四项全部缺省时回退 debug 签名用于侧载，部分缺失会终止构建。不得提交签名材料。覆盖安装要求签名一致，临时 CI 主机的 debug 签名可能不同。

工作流合入默认分支后可在 Actions 选择 Android arm64 APK，指定 BACKEND_URL，下载测试包及校验文件。工作流默认不发布 Release。
