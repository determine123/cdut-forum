# Android 升级与发布

v0.3.3 起使用固定签名，证书 SHA-256 为 `a2383c251756f610efae465c5f40a066eb1965741242c6306e7fffd3ef1f985e`。正式包使用 com.cdutforum.cdut_forum 和递增的 versionCode。旧调试包应先备份本地数据再卸载，日历导出不包含成绩或草稿。

按 BUILD.md 配置密钥，妥善离线备份 PKCS12 和访问凭据，分开保管，禁止提交。发布前执行 apksigner verify --print-certs 核对指纹。Actions 的调试签名包仅供独立测试，禁止替代正式包。

真机复测时，先安装正式包并录入个人课表，将「今日课表」放到桌面，检查修改、退出账号和日期切换。使用同签名且版本号更高的候选包执行 adb install -r，再确认课表与草稿仍在。
