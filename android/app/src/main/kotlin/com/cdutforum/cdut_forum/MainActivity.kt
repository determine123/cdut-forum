package com.cdutforum.cdut_forum

import android.content.Intent
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private var pending: Pair<String, MethodChannel.Result>? = null
    private var authChannel: MethodChannel? = null
    private var pendingAuthCallback: String? = null

    private fun extractCasCallback(intent: Intent?): String? {
        val raw = intent?.dataString ?: return null
        return if (raw.startsWith("cdutforum://auth/cas")) raw else null
    }

    override fun configureFlutterEngine(engine: FlutterEngine) {
        super.configureFlutterEngine(engine)
        extractCasCallback(intent)?.let { pendingAuthCallback = it }

        MethodChannel(engine.dartExecutor.binaryMessenger, "cdut/schedule").setMethodCallHandler { call, result ->
            if (call.method == "sync") {
                getSharedPreferences("schedule", MODE_PRIVATE).edit().putString("personal",call.arguments as String?).apply()
                ScheduleWidget.refresh(this)
                result.success(null)
            } else result.notImplemented()
        }
        authChannel = MethodChannel(engine.dartExecutor.binaryMessenger, "cdut/auth").also { channel ->
            channel.setMethodCallHandler { call, result ->
                if (call.method == "consumeInitialCallback") {
                    val uri = pendingAuthCallback
                    pendingAuthCallback = null
                    result.success(uri)
                } else {
                    result.notImplemented()
                }
            }
        }

        MethodChannel(engine.dartExecutor.binaryMessenger, "cdut/calendar").setMethodCallHandler { call, result ->
            if (call.method != "save") {
                result.notImplemented()
            } else if (pending != null) {
                result.error("busy", "请先完成导出", null)
            } else {
                pending = call.arguments as String to result
                try {
                    startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("text/calendar")
                        .putExtra(Intent.EXTRA_TITLE, "cdut-schedule.ics"), 306)
                } catch (_: Exception) {
                    pending = null
                    result.error("picker", "无法选择保存位置", null)
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val callback = extractCasCallback(intent) ?: return
        val channel = authChannel
        if (channel != null) {
            channel.invokeMethod("onCallback", callback)
        } else {
            pendingAuthCallback = callback
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != 306) {
            super.onActivityResult(requestCode, resultCode, data)
            return
        }
        val (calendar, result) = pending ?: return
        pending = null
        val uri = data?.data
        if (resultCode != RESULT_OK || uri == null) {
            result.success(false)
            return
        }
        Thread {
            try {
                checkNotNull(contentResolver.openOutputStream(uri)).bufferedWriter(Charsets.UTF_8).use { it.write(calendar) }
                runOnUiThread { result.success(true) }
            } catch (_: Exception) {
                runOnUiThread { result.error("write", "日历保存失败", null) }
            }
        }.start()
    }
}
