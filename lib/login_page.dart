/// 成理校内论坛 · 准入（登录）页
///
/// 只提供三种**合规**入口，不接入任何第三方校园平台账号：
/// 1. 校园邮箱验证码（@stu.cdut.edu.cn / @cdut.edu.cn）
/// 2. 统一身份认证 SSO（由学校网信处正式接入后启用）
/// 3. 校友邀请码（人工审核发放）
///
/// 重要：本应用不会、也不应要求用户输入砚湖易办 / 统一身份认证密码。
library;

import 'dart:async';

import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import 'access_client.dart';
import 'backend.dart';
import 'cas_channel.dart';
import 'sso.dart';
import 'models.dart';

class LoginPage extends StatefulWidget {
  const LoginPage({
    super.key,
    required this.backend,
    this.accessClient,
    this.onSession,
  });

  final ForumBackend backend;

  /// 真实准入后端（`--dart-define=BACKEND_URL=...` 时存在）；为 null 时走离线演示校验。
  final AccessClient? accessClient;

  /// 登录成功回调（真实模式：返回服务端会话；演示模式：返回 null 表示已通过域名校验）。
  final void Function(AccessSession? session)? onSession;

  @override
  State<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends State<LoginPage> {
  String _role = 'undergrad';
  final _emailController = TextEditingController();
  final _codeController = TextEditingController();
  final _inviteController = TextEditingController();
  final _casCodeController = TextEditingController();
  String? _emailMessage;
  String? _inviteMessage;
  String? _casMessage;
  bool _sendingCode = false;
  bool _codeSent = false;
  bool _loadingCasStatus = false;
  bool _exchangingCas = false;
  bool _showManualCasCode = false;
  CasStatus? _casStatus;
  Timer? _timer;
  int _seconds = 0;

  @override
  void initState() {
    super.initState();
    CasAuthBridge.setActiveHandler(_handleCasCallback);
    unawaited(CasAuthBridge.checkInitialCallback());
    if (widget.accessClient != null) {
      unawaited(_refreshCasStatus());
    }
  }

  Future<void> _refreshCasStatus() async {
    final client = widget.accessClient;
    if (client == null) return;
    setState(() => _loadingCasStatus = true);
    try {
      final status = await client.getCasStatus();
      if (!mounted) return;
      setState(() {
        _casStatus = status;
        _loadingCasStatus = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loadingCasStatus = false);
    }
  }

  void _handleCasCallback(CasCallbackResult result) {
    if (!mounted) return;
    if (result.error != null) {
      setState(() => _casMessage = result.error);
      return;
    }
    if (result.code != null) {
      unawaited(_exchangeCasCode(result.code!));
    }
  }

  Future<void> _exchangeCasCode(String rawCode) async {
    final client = widget.accessClient;
    if (client == null || _exchangingCas) return;
    final code = rawCode.trim();
    if (code.isEmpty) {
      setState(() => _casMessage = '请输入浏览器桥接页显示的一次性登录码');
      return;
    }
    setState(() {
      _exchangingCas = true;
      _casMessage = null;
    });
    try {
      final session = await client.exchangeCasCode(code);
      if (!mounted) return;
      widget.onSession?.call(session);
      Navigator.of(context).pop(true);
    } on AccessException catch (e) {
      if (!mounted) return;
      setState(() {
        _exchangingCas = false;
        _casMessage = e.message;
      });
    }
  }

  void _cooldown() {
    _timer?.cancel();
    _seconds = 60;
    _timer = Timer.periodic(const Duration(seconds: 1), (timer) {
      setState(() => _seconds = (60 - timer.tick).clamp(0, 60));
      if (_seconds == 0) timer.cancel();
    });
  }

  bool _submittingInvite = false;

  @override
  void dispose() {
    CasAuthBridge.clearActiveHandler(_handleCasCallback);
    _timer?.cancel();
    _emailController.dispose();
    _codeController.dispose();
    _inviteController.dispose();
    _casCodeController.dispose();
    super.dispose();
  }

  Future<void> _sendCode() async {
    final email = _emailController.text.trim();
    if (!isCampusEmail(email)) {
      setState(
        () => _emailMessage = '仅支持成都理工大学校园邮箱（@stu.cdut.edu.cn / @cdut.edu.cn）',
      );
      return;
    }
    setState(() {
      _sendingCode = true;
      _emailMessage = null;
    });
    final client = widget.accessClient;
    if (client != null) {
      try {
        final delivered = await client.requestEmailCode(email);
        if (!mounted) return;
        setState(() {
          _sendingCode = false;
          _codeSent = delivered;
          if (delivered) _cooldown();
          _emailMessage = delivered
              ? '验证码已发送至校园邮箱，10 分钟内有效。'
              : '校园邮箱发信暂未开放，请使用下方邀请码登录。';
        });
      } on AccessException catch (e) {
        if (!mounted) return;
        setState(() {
          _sendingCode = false;
          _emailMessage = '发送失败：${e.message}';
        });
      }
      return;
    }
    // 离线演示：不真正发信。
    await Future<void>.delayed(const Duration(milliseconds: 400));
    if (!mounted) return;
    setState(() {
      _sendingCode = false;
      _codeSent = true;
      _emailMessage = '离线演示不会发送邮件。';
    });
  }

  Future<void> _submitEmail() async {
    final email = _emailController.text.trim();
    if (!isCampusEmail(email)) {
      setState(() => _emailMessage = '仅支持成都理工大学校园邮箱');
      return;
    }
    if (_codeController.text.trim().length < 4) {
      setState(() => _emailMessage = '请输入收到的验证码');
      return;
    }
    final client = widget.accessClient;
    if (client != null) {
      try {
        final session = await client.verifyEmailCode(
          email: email,
          role: _role,
          code: _codeController.text.trim(),
        );
        if (!mounted) return;
        widget.onSession?.call(session);
        Navigator.of(context).pop(true);
      } on AccessException catch (e) {
        if (!mounted) return;
        setState(() => _emailMessage = e.message);
      }
      return;
    }
    try {
      await widget.backend.requestAccess(email: email);
      widget.onSession?.call(null);
      if (!mounted) return;
      Navigator.of(context).pop(true);
    } on FormatException catch (e) {
      setState(() => _emailMessage = e.message);
    }
  }

  Future<void> _submitInvite() async {
    final code = _inviteController.text.trim();
    if (code.isEmpty) {
      setState(() => _inviteMessage = '请输入邀请码');
      return;
    }
    setState(() {
      _submittingInvite = true;
      _inviteMessage = null;
    });
    final client = widget.accessClient;
    if (client != null) {
      try {
        final session = await client.verifyInvite(code, role: _role);
        if (!mounted) return;
        widget.onSession?.call(session);
        Navigator.of(context).pop(true);
      } on AccessException catch (e) {
        if (!mounted) return;
        setState(() {
          _submittingInvite = false;
          _inviteMessage = e.message;
        });
      }
      return;
    }
    await Future<void>.delayed(const Duration(milliseconds: 400));
    if (!mounted) return;
    setState(() {
      _submittingInvite = false;
      _inviteMessage = '邀请码校验需在真实后端完成（演示模式仅做格式校验）';
    });
  }

  /// 发起砚湖易办统一身份认证（CAS 2.0/3.0）；密码只在 cas.paas.cdut.edu.cn 输入，
  /// 本应用不接触、不保存学校密码。服务端校验票据后通过 cdutforum://auth/cas?code=...
  /// 深链回传一次性换票码，由本页自动调用 /auth/cas/exchange 完成登录。
  Future<void> _openCas(BuildContext context) async {
    final client = widget.accessClient;
    if (client == null) {
      setState(() => _casMessage = '离线演示模式无法连接统一身份认证，请连接线上服务端。');
      return;
    }
    final status = _casStatus;
    if (status == null || !status.enabled) {
      setState(
        () => _casMessage =
            '服务端与本 App 已就绪砚湖易办 CAS 深链回调，正在等待学校网络与信息化处完成正式域名回调白名单登记；当前请先使用校园邮箱或邀请码登录。',
      );
      return;
    }
    final loginUri = client.casLoginUri(
      android: true,
      loginPath: status.androidLoginPath,
    );
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('前往砚湖易办统一身份认证'),
        content: const Text(
          '将通过系统浏览器跳转成都理工大学官方认证页（cas.paas.cdut.edu.cn）。\n\n'
          '请在官方页面输入砚湖易办账号与密码——本应用永不接触、也不保存你的学校密码。\n\n'
          '认证通过后会自动跳回「成理校内论坛」完成匿名登录；若浏览器未自动跳回，也可在页面上点击返回按钮或复制一次性登录码。',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: const Text('取消'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: const Text('前往官方认证页'),
          ),
        ],
      ),
    );
    if (confirmed != true || !context.mounted) return;
    final opened = await launchUrl(
      loginUri,
      mode: LaunchMode.externalApplication,
    );
    if (!context.mounted) return;
    if (opened) {
      setState(() {
        _showManualCasCode = true;
        _casMessage = '已在浏览器打开砚湖易办认证，完成登录后将自动返回本应用。';
      });
    } else {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('无法打开系统浏览器，请检查浏览器设置或网络')));
    }
  }

  Future<void> _openYanhuPortal(BuildContext context) async {
    final opened = await launchUrl(
      Uri.parse(CdutSsoEndpoints.ehall),
      mode: LaunchMode.externalApplication,
    );
    if (!opened && context.mounted) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('无法打开砚湖易办官方入口')));
    }
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: AppBar(title: const Text('加入成理校内论坛')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
        children: [
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: scheme.secondaryContainer.withValues(alpha: 0.5),
              borderRadius: BorderRadius.circular(14),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(Icons.shield_outlined, size: 20, color: scheme.secondary),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    '仅限成都理工大学在读学生、校友与教职工。'
                    '本应用不会要求你输入砚湖易办 / 统一身份认证密码；'
                    '社区显示匿名号和自选角色。',
                    style: TextStyle(
                      fontSize: 13,
                      height: 1.55,
                      color: scheme.onSurface,
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 18),

          if (widget.accessClient != null)
            DropdownButtonFormField<String>(
              initialValue: _role,
              decoration: const InputDecoration(labelText: '校园身份（自选，可在「我的」修改）'),
              items: [
                for (final e in roles.entries)
                  DropdownMenuItem(value: e.key, child: Text(e.value)),
              ],
              onChanged: (v) => _role = v!,
            ),
          // 方式一：校园邮箱
          const _SectionTitle('方式一 · 校园邮箱验证'),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  TextField(
                    controller: _emailController,
                    readOnly: _sendingCode,
                    onChanged: (_) {
                      _timer?.cancel();
                      _codeController.clear();
                      setState(() {
                        _seconds = 0;
                        _codeSent = false;
                        _emailMessage = null;
                      });
                    },
                    keyboardType: TextInputType.emailAddress,
                    decoration: const InputDecoration(
                      labelText: '校园邮箱',
                      hintText: '学号@stu.cdut.edu.cn',
                      prefixIcon: Icon(Icons.email_outlined),
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _codeController,
                          keyboardType: TextInputType.number,
                          decoration: const InputDecoration(
                            labelText: '验证码',
                            prefixIcon: Icon(Icons.pin_outlined),
                            border: OutlineInputBorder(),
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      OutlinedButton(
                        onPressed: _sendingCode || _seconds > 0
                            ? null
                            : _sendCode,
                        child: Text(
                          _sendingCode
                              ? '发送中…'
                              : _seconds > 0
                              ? '${_seconds}s 后重发'
                              : (_codeSent ? '重新发送' : '获取验证码'),
                        ),
                      ),
                    ],
                  ),
                  if (_emailMessage != null) ...[
                    const SizedBox(height: 8),
                    Text(
                      _emailMessage!,
                      style: TextStyle(fontSize: 12.5, color: scheme.error),
                    ),
                  ],
                  const SizedBox(height: 12),
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton(
                      onPressed: _submitEmail,
                      child: const Text('验证并登录'),
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 20),

          // 方式二：学校统一身份认证（砚湖易办 CAS 2.0/3.0 + Android 深链回调）
          const _SectionTitle('方式二 · 学校统一身份认证（砚湖易办 CAS）'),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Icon(
                        _casStatus?.enabled == true
                            ? Icons.verified_user_outlined
                            : Icons.schedule_outlined,
                        size: 18,
                        color: _casStatus?.enabled == true
                            ? scheme.primary
                            : scheme.secondary,
                      ),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          _loadingCasStatus
                              ? '正在检测服务端砚湖易办 CAS 开通状态…'
                              : (_casStatus?.enabled == true
                                    ? '服务端已启用砚湖易办 CAS，支持一键跳转并自动返回 App'
                                    : '服务端与 App 深链回调已就绪，待学校网信处登记正式域名白名单后一键启用'),
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                            color: _casStatus?.enabled == true
                                ? scheme.primary
                                : scheme.onSurface,
                          ),
                        ),
                      ),
                      if (widget.accessClient != null)
                        IconButton(
                          tooltip: '重新检测砚湖易办开通状态',
                          onPressed: _loadingCasStatus
                              ? null
                              : _refreshCasStatus,
                          icon: const Icon(Icons.refresh_rounded, size: 18),
                        ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Text(
                    '全程跳转学校官方认证页（cas.paas.cdut.edu.cn），本应用永不接触你的学校密码；'
                    '服务端仅用单向加盐哈希映射固定匿名号，不落盘明文学号。',
                    style: TextStyle(
                      fontSize: 13,
                      height: 1.55,
                      color: scheme.onSurfaceVariant,
                    ),
                  ),
                  const SizedBox(height: 12),
                  SizedBox(
                    width: double.infinity,
                    child: _casStatus?.enabled == true
                        ? FilledButton.icon(
                            onPressed: _exchangingCas
                                ? null
                                : () => _openCas(context),
                            icon: const Icon(Icons.account_balance_outlined),
                            label: Text(
                              _exchangingCas ? '正在完成认证登录…' : '使用学校统一身份认证登录',
                            ),
                          )
                        : OutlinedButton.icon(
                            onPressed: () => _openCas(context),
                            icon: const Icon(Icons.account_balance_outlined),
                            label: const Text('使用学校统一身份认证登录'),
                          ),
                  ),
                  if (_casStatus?.enabled != true) ...[
                    const SizedBox(height: 8),
                    SizedBox(
                      width: double.infinity,
                      child: TextButton.icon(
                        onPressed: () => _openYanhuPortal(context),
                        icon: const Icon(Icons.open_in_new_rounded, size: 16),
                        label: const Text('打开砚湖易办官方大厅（bsdt.cdut.edu.cn）'),
                      ),
                    ),
                  ],
                  if (_casStatus?.enabled == true) ...[
                    const SizedBox(height: 8),
                    TextButton(
                      onPressed: () => setState(
                        () => _showManualCasCode = !_showManualCasCode,
                      ),
                      child: Text(
                        _showManualCasCode ? '收起手动登录码输入' : '浏览器未自动跳回？粘贴一次性登录码',
                      ),
                    ),
                    if (_showManualCasCode) ...[
                      Row(
                        children: [
                          Expanded(
                            child: TextField(
                              controller: _casCodeController,
                              decoration: const InputDecoration(
                                labelText: '一次性登录码（60 秒有效）',
                                border: OutlineInputBorder(),
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          FilledButton.tonal(
                            onPressed: _exchangingCas
                                ? null
                                : () =>
                                      _exchangeCasCode(_casCodeController.text),
                            child: const Text('完成登录'),
                          ),
                        ],
                      ),
                    ],
                  ],
                  if (_casMessage != null) ...[
                    const SizedBox(height: 8),
                    Text(
                      _casMessage!,
                      style: TextStyle(
                        fontSize: 12.5,
                        color: scheme.onSurfaceVariant,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
          const SizedBox(height: 20),

          // 方式三：校友邀请码
          const _SectionTitle('方式三 · 校友邀请码'),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    '毕业校友邮箱可能已停用，可凭学籍证明等材料向管理员申请一次性邀请码。',
                    style: TextStyle(
                      fontSize: 13.5,
                      height: 1.55,
                      color: scheme.onSurfaceVariant,
                    ),
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _inviteController,
                          decoration: const InputDecoration(
                            labelText: '邀请码',
                            prefixIcon: Icon(
                              Icons.confirmation_number_outlined,
                            ),
                            border: OutlineInputBorder(),
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      FilledButton.tonal(
                        onPressed: _submittingInvite ? null : _submitInvite,
                        child: Text(_submittingInvite ? '校验中…' : '使用邀请码'),
                      ),
                    ],
                  ),
                  if (_inviteMessage != null) ...[
                    const SizedBox(height: 8),
                    Text(
                      _inviteMessage!,
                      style: TextStyle(
                        fontSize: 12.5,
                        color: scheme.onSurfaceVariant,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
          const SizedBox(height: 24),
          Text(
            '注意：本应用不接入任何第三方校园平台的账号体系。请勿在任何非学校官方页面输入砚湖易办或统一身份认证密码。',
            textAlign: TextAlign.center,
            style: TextStyle(
              fontSize: 11.5,
              height: 1.6,
              color: scheme.onSurfaceVariant,
            ),
          ),
        ],
      ),
    );
  }
}

class _SectionTitle extends StatelessWidget {
  const _SectionTitle(this.text);

  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(left: 4, bottom: 8),
      child: Text(
        text,
        style: TextStyle(
          fontSize: 13.5,
          fontWeight: FontWeight.w600,
          color: Theme.of(context).colorScheme.onSurfaceVariant,
        ),
      ),
    );
  }
}
