/// 成都理工大学统一身份认证（CAS / 砚湖易办）接入
///
/// 登录流程：
/// 1. 浏览器打开 [casLoginUrl]，用户在学校**官方页面**输入账号密码；
/// 2. CAS 认证成功后重定向到 `service` 回调地址并附带 `ticket`；
/// 3. 服务端（或联调用的验证辅助）调用 [serviceValidateUrl] 校验 ticket，
///    解析 `cas:authenticationSuccess` 得到学号/工号与属性。
///
/// 注意：
/// - 本应用**永不接触、永不保存**用户的砚湖易办 / 统一认证密码；
/// - 学号/工号仅用于服务端身份核验与匿名号映射，不得写入客户端日志；
/// - `service` 必须与向网信处登记的回调地址完全一致。
library;

import 'dart:convert';

import 'package:http/http.dart' as http;

/// 成都理工大学统一身份认证官方地址（来自网信处服务指南）。
abstract final class CdutSsoEndpoints {
  /// CAS 登录页，`service` 为网页端回调地址。
  static const String casBase = 'https://cas.paas.cdut.edu.cn/cas';

  /// 砚湖易办入口（个人安全中心、办事大厅等同一套统一身份认证）。
  static const String ehall = 'https://bsdt.cdut.edu.cn';

  static String loginUrl(String service) =>
      '$casBase/login?service=${Uri.encodeQueryComponent(service)}';

  static String serviceValidateUrl({
    required String ticket,
    required String service,
  }) =>
      '$casBase/serviceValidate?ticket=${Uri.encodeQueryComponent(ticket)}'
      '&service=${Uri.encodeQueryComponent(service)}&format=JSON';

  static String logoutUrl(String service) =>
      '$casBase/logout?service=${Uri.encodeQueryComponent(service)}';
}

/// CAS 校验成功后的身份信息（仅服务端/联调使用，不对外展示）。
class CasIdentity {
  const CasIdentity({
    required this.account,
    this.name,
    this.identityType,
    this.department,
    this.attributes = const {},
  });

  /// 学号 / 工号（敏感性：不得写入客户端日志或埋点）。
  final String account;
  final String? name;

  /// 学校返回的身份类别（如 本科/研究生/教职工/校友），以实际属性为准。
  final String? identityType;
  final String? department;
  final Map<String, String> attributes;

  @override
  String toString() => 'CasIdentity(account: <redacted>, type: $identityType)';
}

class CasException implements Exception {
  const CasException(this.message);
  final String message;

  @override
  String toString() => 'CasException($message)';
}

/// CAS 响应解析器（纯函数，可单测）。
class CasResponseParser {
  /// 解析 CAS 2.0 / 3.0 的 JSON 校验响应（`format=JSON`）。
  ///
  /// 成功示例：
  /// ```json
  /// {"serviceResponse":{"authenticationSuccess":{"user":"20210001",
  ///   "attributes":{"name":["张三"],"userType":["student"],"dept":["地科院"]}}}}
  /// ```
  /// 失败示例：`{"serviceResponse":{"authenticationFailure":{"code":"INVALID_TICKET"}}}`
  static CasIdentity parse(String body) {
    final dynamic decoded;
    try {
      decoded = jsonDecode(body);
    } catch (_) {
      throw const CasException('CAS 响应不是合法 JSON');
    }
    if (decoded is! Map<String, dynamic>) {
      throw const CasException('CAS 响应结构不正确');
    }
    final response = decoded['serviceResponse'];
    if (response is! Map<String, dynamic>) {
      throw const CasException('CAS 响应缺少 serviceResponse');
    }
    final success = response['authenticationSuccess'];
    if (success is Map<String, dynamic>) {
      final user = success['user'];
      if (user is! String || user.isEmpty) {
        throw const CasException('CAS 成功响应缺少用户标识');
      }
      final attrs = _flattenAttributes(success['attributes']);
      return CasIdentity(
        account: user,
        name: attrs['name'] ?? attrs['displayName'],
        identityType: attrs['userType'] ?? attrs['identity'] ?? attrs['role'],
        department: attrs['dept'] ?? attrs['department'] ?? attrs['org'],
        attributes: attrs,
      );
    }
    final failure = response['authenticationFailure'];
    if (failure is Map<String, dynamic>) {
      final code = failure['code']?.toString() ?? 'UNKNOWN';
      throw CasException('CAS 校验失败：$code');
    }
    throw const CasException('CAS 响应不含 authenticationSuccess');
  }

  static Map<String, String> _flattenAttributes(dynamic raw) {
    if (raw is! Map) return const {};
    final result = <String, String>{};
    raw.forEach((key, value) {
      final k = key.toString();
      if (value is List && value.isNotEmpty) {
        result[k] = value.first.toString();
      } else if (value != null) {
        result[k] = value.toString();
      }
    });
    return result;
  }
}

/// 客户端侧的最小 CAS 校验辅助（用于联调、桌面/测试环境）。
///
/// 生产环境中 `ticket` 校验应放在服务端完成，App 只负责把回调带回的
/// 一次性 `code` 交给论坛后端换取会话令牌。
class CasClient {
  CasClient({http.Client? httpClient}) : _http = httpClient ?? http.Client();

  final http.Client _http;

  /// 校验一次性 ticket，返回身份信息。ticket 只能使用一次。
  Future<CasIdentity> validate({
    required String ticket,
    required String service,
  }) async {
    final uri = Uri.parse(
      CdutSsoEndpoints.serviceValidateUrl(ticket: ticket, service: service),
    );
    final response = await _http.get(uri, headers: const {'Accept': 'application/json'});
    if (response.statusCode != 200) {
      throw CasException('CAS 校验接口返回 ${response.statusCode}');
    }
    return CasResponseParser.parse(response.body);
  }

  void close() => _http.close();
}
