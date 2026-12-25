import 'dart:convert';

import 'package:cdut_forum/sso.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  test('CAS 登录地址拼接 service 参数', () {
    final url = CdutSsoEndpoints.loginUrl('https://bbs.example.org/auth/cas/callback');
    expect(url, startsWith('https://cas.paas.cdut.edu.cn/cas/login?service='));
    expect(url, contains('https%3A%2F%2Fbbs.example.org%2Fauth%2Fcas%2Fcallback'));
  });

  test('CAS 校验地址带 ticket 与 service', () {
    final url = CdutSsoEndpoints.serviceValidateUrl(
      ticket: 'ST-123',
      service: 'https://bbs.example.org/auth/cas/callback',
    );
    expect(url, contains('ticket=ST-123'));
    expect(url, contains('format=JSON'));
  });

  test('解析 CAS 成功响应并提取身份属性', () {
    final body = jsonEncode({
      'serviceResponse': {
        'authenticationSuccess': {
          'user': '20210001',
          'attributes': {
            'name': ['张三'],
            'userType': ['student'],
            'dept': ['地球科学学院'],
          },
        },
      },
    });
    final identity = CasResponseParser.parse(body);
    expect(identity.account, '20210001');
    expect(identity.name, '张三');
    expect(identity.identityType, 'student');
    expect(identity.department, '地球科学学院');
    expect(identity.toString(), isNot(contains('20210001')));
  });

  test('解析 CAS 失败响应抛出异常', () {
    final body = jsonEncode({
      'serviceResponse': {
        'authenticationFailure': {'code': 'INVALID_TICKET'},
      },
    });
    expect(() => CasResponseParser.parse(body), throwsA(isA<CasException>()));
  });

  test('CasClient 校验 ticket 走注入的 HTTP 客户端', () async {
    final mock = MockClient((request) async {
      expect(request.url.host, 'cas.paas.cdut.edu.cn');
      expect(request.url.queryParameters['ticket'], 'ST-9');
      return http.Response.bytes(
        utf8.encode(
          jsonEncode({
            'serviceResponse': {
              'authenticationSuccess': {
                'user': '20210001',
                'attributes': {'name': ['张三']},
              },
            },
          }),
        ),
        200,
      );
    });
    final client = CasClient(httpClient: mock);
    final identity = await client.validate(
      ticket: 'ST-9',
      service: 'https://bbs.example.org/auth/cas/callback',
    );
    expect(identity.account, '20210001');
    client.close();
  });
}
