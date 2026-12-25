/// 成理校内论坛 · 准入 API 客户端（过渡方案：校园邮箱验证码 / 邀请码）
///
/// 在 CAS/SSO 开通前，对接本地/自建服务端的 `/auth/*` 接口完成真实联调。
/// 服务端约定：
///   POST /auth/email/request  { email } → { ok, sent }
///   POST /auth/email/verify   { email, code } → { ok, token, anonymousName }
///   POST /auth/invite/verify  { code } → { ok, token, anonymousName }
library;

import 'dart:convert';

import 'package:http/http.dart' as http;

class AccessSession {
  const AccessSession({required this.token, required this.anonymousName});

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
  AccessClient({required this.baseUrl, http.Client? httpClient})
      : _http = httpClient ?? http.Client(),
        _base = Uri.parse(baseUrl.endsWith('/') ? baseUrl : '$baseUrl/');

  final String baseUrl;
  final http.Client _http;
  final Uri _base;

  Future<void> requestEmailCode(String email) async {
    await _post('/auth/email/request', {'email': email});
  }

  Future<AccessSession> verifyEmailCode({required String email, required String code}) async {
    final json = await _post('/auth/email/verify', {'email': email, 'code': code});
    return _session(json);
  }

  Future<AccessSession> verifyInvite(String code) async {
    final json = await _post('/auth/invite/verify', {'code': code});
    return _session(json);
  }

  Future<Map<String, dynamic>> _post(String path, Map<String, String> body) async {
    final response = await _http.post(
      _base.resolve(path),
      headers: const {'Content-Type': 'application/json', 'Accept': 'application/json'},
      body: jsonEncode(body),
    );
    final decoded = _decode(response);
    if (response.statusCode >= 400) {
      throw AccessException((decoded['error'] ?? '请求失败（HTTP ${response.statusCode}）').toString());
    }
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
      anonymousName: (json['anonymousName'] ?? '匿名用户').toString(),
    );
  }

  void close() => _http.close();
}
