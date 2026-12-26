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
  String? _emailMessage;
  String? _inviteMessage;
  bool _sendingCode = false;
  bool _codeSent = false;
  Timer? _timer;
  int _seconds = 0;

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
    _timer?.cancel();
    _emailController.dispose();
    _codeController.dispose();
    _inviteController.dispose();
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

  /// 打开学校官方统一认证页；密码只在 cas.paas.cdut.edu.cn 输入，
  /// 本应用不接触、不保存学校密码。认证成功后 CAS 会带 ticket 回调
  /// 已登记的 service 地址，由论坛后端校验并换发本论坛会话。
  Future<void> _openCas(BuildContext context) async {
    const url = '${CdutSsoEndpoints.casBase}/login';
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('前往学校统一身份认证'),
        content: const Text(
          '将打开成都理工大学官方认证页（cas.paas.cdut.edu.cn）。\n\n'
          '请在官方页面输入砚湖易办账号与密码——本应用不会接触、也不会保存你的学校密码。\n\n'
          '论坛暂未接通认证回调，请使用校园邮箱或邀请码登录论坛。',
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
      Uri.parse(url),
      mode: LaunchMode.externalApplication,
    );
    if (!opened && context.mounted) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('无法打开学校统一身份认证页面，请检查浏览器或网络')));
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

          // 方式二：统一身份认证（待学校接入）
          const _SectionTitle('方式二 · 学校统一身份认证（SSO）'),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    '需由学校网络与信息化处正式接入后启用。启用后跳转学校官方认证页完成登录，'
                    '本应用不接触、不保存你的学校账号密码。',
                    style: TextStyle(
                      fontSize: 13.5,
                      height: 1.55,
                      color: scheme.onSurfaceVariant,
                    ),
                  ),
                  const SizedBox(height: 12),
                  SizedBox(
                    width: double.infinity,
                    child: OutlinedButton.icon(
                      onPressed: () => _openCas(context),
                      icon: const Icon(Icons.account_balance_outlined),
                      label: const Text('使用学校统一身份认证登录'),
                    ),
                  ),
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
