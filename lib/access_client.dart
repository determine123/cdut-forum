/// 成理校内论坛 · 准入 API 客户端（校园邮箱验证码 / 砚湖易办 CAS / 邀请码）
///
/// 对接服务端的 `/auth/*` 接口：
///   GET  /auth/cas/status     → { ok, enabled, provider, casBase, androidLoginPath, androidCallbackScheme }
///   GET  /auth/cas/login?client=android → 302 跳转学校官方 CAS 登录页
///   POST /auth/cas/exchange   { code } → { ok, token, anonymousName, role }
///   POST /auth/email/request  { email } → { ok, sent, delivery }
///   POST /auth/email/verify   { email, code, role? } → { ok, token, anonymousName, role }
///   POST /auth/invite/verify  { code, role? } → { ok, token, anonymousName, role }
library;

import 'dart:convert';
import 'dart:async';

import 'package:http/http.dart' as http;

bool isCampusEmail(String email) => RegExp(
  r'^[^@\s]+@(?:stu\.)?cdut\.edu\.cn$',
  caseSensitive: false,
).hasMatch(email);

class AccessSession {
  const AccessSession({
    required this.token,
    required this.anonymousName,
    this.role = "undergrad",
  });
  final String role;

  final String token;
  final String anonymousName;
}

class CasStatus {
  const CasStatus({
    required this.enabled,
    required this.provider,
    required this.casBase,
    required this.loginPath,
    required this.androidLoginPath,
    required this.androidCallbackScheme,
  });

  final bool enabled;
  final String provider;
  final String casBase;
  final String loginPath;
  final String androidLoginPath;
  final String androidCallbackScheme;
}

class CasCallbackResult {
  const CasCallbackResult({this.code, this.error});

  final String? code;
  final String? error;

  static CasCallbackResult? parseUri(String raw) {
    final uri = Uri.tryParse(raw.trim());
    if (uri == null ||
        uri.scheme != 'cdutforum' ||
        uri.host != 'auth' ||
        uri.path != '/cas') {
      return null;
    }
    final code = uri.queryParameters['code']?.trim();
    final error = uri.queryParameters['error']?.trim();
    if ((code == null || code.isEmpty) && (error == null || error.isEmpty)) {
      return null;
    }
    return CasCallbackResult(
      code: (code != null && code.isNotEmpty) ? code : null,
      error: (error != null && error.isNotEmpty) ? error : null,
    );
  }
}

class AccessException implements Exception {
  const AccessException(this.message);
  final String message;

  @override
  String toString() => 'AccessException($message)';
}

class AccessClient {
  AccessClient({
    required this.baseUrl,
    http.Client? httpClient,
    this.timeout = const Duration(seconds: 15),
  }) : _http = httpClient ?? http.Client(),
       _base = Uri.parse(baseUrl.endsWith('/') ? baseUrl : '$baseUrl/');

  final Duration timeout;
  final String baseUrl;
  final http.Client _http;
  final Uri _base;

  Future<bool> requestEmailCode(String email) async {
    if (!isCampusEmail(email)) throw const AccessException('仅支持成都理工大学校园邮箱');
    final health = await _request('/api/v1/health');
    final auth = health['auth'];
    if (auth is! Map || auth['smtp'] != true) return false;
    final json = await _request('/auth/email/request', {'email': email});
    if (json['sent'] != true) throw const AccessException('未能发送验证码，请重试');
    return json['delivery'] == 'smtp';
  }

  Future<AccessSession> verifyEmailCode({
    required String email,
    required String code,
    String? role,
  }) async {
    if (!isCampusEmail(email)) throw const AccessException('仅支持成都理工大学校园邮箱');
    final json = await _request('/auth/email/verify', {
      'email': email,
      'code': code,
      'role': ?role,
    });
    return _session(json);
  }

  Future<CasStatus> getCasStatus() async {
    final json = await _request('/auth/cas/status');
    return CasStatus(
      enabled: json['enabled'] == true,
      provider: (json['provider'] ?? '成都理工大学统一身份认证（砚湖易办 CAS）').toString(),
      casBase: (json['casBase'] ?? 'https://cas.paas.cdut.edu.cn/cas')
          .toString(),
      loginPath: (json['loginPath'] ?? '/auth/cas/login').toString(),
      androidLoginPath:
          (json['androidLoginPath'] ?? '/auth/cas/login?client=android')
              .toString(),
      androidCallbackScheme:
          (json['androidCallbackScheme'] ?? 'cdutforum://auth/cas').toString(),
    );
  }

  Uri casLoginUri({bool android = true, String? loginPath}) {
    final path =
        loginPath ??
        (android ? '/auth/cas/login?client=android' : '/auth/cas/login');
    return _base.resolve(path);
  }

  Future<AccessSession> exchangeCasCode(String code) async {
    final clean = code.trim();
    if (clean.isEmpty) {
      throw const AccessException('请输入一次性登录码');
    }
    final json = await _request('/auth/cas/exchange', {'code': clean});
    return _session(json);
  }

  Future<AccessSession> verifyInvite(String code, {String? role}) async {
    final json = await _request('/auth/invite/verify', {
      'code': code,
      'role': ?role,
    });
    return _session(json);
  }

  Future<Map<String, dynamic>> _request(
    String path, [
    Map<String, String>? body,
  ]) async {
    late http.Response response;
    try {
      response = body == null
          ? await _http.get(_base.resolve(path)).timeout(timeout)
          : await _http
                .post(
                  _base.resolve(path),
                  headers: const {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                  },
                  body: jsonEncode(body),
                )
                .timeout(timeout);
    } on TimeoutException {
      throw const AccessException('连接超时，请稍后重试');
    } on http.ClientException {
      throw const AccessException('无法连接服务，请检查网络后重试');
    }
    final decoded = _decode(response);
    if (response.statusCode >= 400) {
      throw AccessException(
        (decoded['error'] ?? '请求失败（HTTP ${response.statusCode}）').toString(),
      );
    }
    if (decoded['ok'] != true) throw const AccessException('服务响应异常，请重试');
    return decoded;
  }

  Map<String, dynamic> _decode(http.Response response) {
    try {
      final decoded = jsonDecode(utf8.decode(response.bodyBytes));
      if (decoded is Map<String, dynamic>) return decoded;
    } catch (_) {}
    return const {};
  }

  AccessSession _session(Map<String, dynamic> json) {
    final token = json['token']?.toString();
    if (token == null || token.isEmpty) {
      throw const AccessException('服务端未返回会话令牌');
    }
    return AccessSession(
      token: token,
      role: json["role"]?.toString() ?? "undergrad",
      anonymousName: (json['anonymousName'] ?? '匿名用户').toString(),
    );
  }

  void close() => _http.close();
}
