/// 成理校内论坛 · 准入 API 客户端（过渡方案：校园邮箱验证码 / 邀请码）
///
/// 在 CAS/SSO 开通前，对接本地/自建服务端的 `/auth/*` 接口完成真实联调。
/// 服务端约定：
///   POST /auth/email/request  { email } → { ok, sent }
///   POST /auth/email/verify   { email, code } → { ok, token, anonymousName }
///   POST /auth/invite/verify  { code } → { ok, token, anonymousName }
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
