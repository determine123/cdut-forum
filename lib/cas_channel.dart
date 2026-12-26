/// Android 砚湖易办 CAS 深链回调通道（cdutforum://auth/cas?code=...）
///
/// 通过单通道分发回调：若登录页正在前台则由登录页优先处理并自动关闭登录页；
/// 否则由全局外壳兜底换票登录，避免重复消费一次性授权码。
library;

import 'package:flutter/services.dart';

import 'access_client.dart';

typedef CasCallbackHandler = void Function(CasCallbackResult result);

class CasAuthBridge {
  CasAuthBridge._();

  static const MethodChannel _channel = MethodChannel('cdut/auth');
  static bool _initialized = false;
  static CasCallbackHandler? _activeHandler;
  static CasCallbackHandler? _fallbackHandler;
  static CasCallbackResult? _buffered;

  static void _ensureInitialized() {
    if (_initialized) return;
    _initialized = true;
    _channel.setMethodCallHandler((call) async {
      if (call.method == 'onCallback' && call.arguments is String) {
        final parsed = CasCallbackResult.parseUri(call.arguments as String);
        if (parsed != null) _dispatch(parsed);
      }
    });
  }

  static void _dispatch(CasCallbackResult result) {
    final target = _activeHandler ?? _fallbackHandler;
    if (target != null) {
      target(result);
    } else {
      _buffered = result;
    }
  }

  static void _flushBuffered() {
    final pending = _buffered;
    if (pending == null) return;
    final target = _activeHandler ?? _fallbackHandler;
    if (target != null) {
      _buffered = null;
      target(pending);
    }
  }

  static void setActiveHandler(CasCallbackHandler handler) {
    _ensureInitialized();
    _activeHandler = handler;
    _flushBuffered();
  }

  static void clearActiveHandler(CasCallbackHandler handler) {
    if (_activeHandler == handler) _activeHandler = null;
  }

  static void setFallbackHandler(CasCallbackHandler handler) {
    _ensureInitialized();
    _fallbackHandler = handler;
    _flushBuffered();
  }

  static void clearFallbackHandler(CasCallbackHandler handler) {
    if (_fallbackHandler == handler) _fallbackHandler = null;
  }

  static Future<void> checkInitialCallback() async {
    _ensureInitialized();
    try {
      final raw = await _channel.invokeMethod<String>('consumeInitialCallback');
      if (raw == null || raw.isEmpty) return;
      final parsed = CasCallbackResult.parseUri(raw);
      if (parsed != null) _dispatch(parsed);
    } on MissingPluginException {
      // 非 Android 原生宿主或单测环境无此通道，静默忽略。
    } on PlatformException {
      // 忽略偶发平台异常，不影响其它登录方式。
    }
  }
}
