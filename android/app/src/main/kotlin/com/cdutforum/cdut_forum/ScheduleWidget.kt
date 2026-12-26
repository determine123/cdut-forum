package com.cdutforum.cdut_forum

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import org.json.JSONObject
import java.util.Calendar
import java.util.TimeZone

class ScheduleWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = refresh(context)

    companion object {
        fun refresh(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, ScheduleWidget::class.java))
            if (ids.isEmpty()) return
            val view = RemoteViews(context.packageName, R.layout.schedule_widget)
            val now = Calendar.getInstance()
            val day = (now.get(Calendar.DAY_OF_WEEK) + 5) % 7
            val today = Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply {
                clear()
                set(now.get(Calendar.YEAR), now.get(Calendar.MONTH), now.get(Calendar.DAY_OF_MONTH))
            }
            val data = context.getSharedPreferences("schedule", Context.MODE_PRIVATE).getString("personal", null)
            var title = "今日课程 · 周" + "一二三四五六日"[day]
            val body = if (data == null) "打开论坛同步个人课表" else runCatching {
                val json = JSONObject(data)
                val week = Math.floorDiv(today.timeInMillis - json.getLong("start"), 604800000L).toInt() + 1
                if (week in 1..30) title += "    第 ${week} 周"
                val list = json.getJSONArray("lessons")
                val rows = mutableListOf<String>()
                for (i in 0 until list.length()) {
                    val l = list.getJSONObject(i)
                    val cycle = l.getInt("cycle")
                    if (l.getInt("day") == day+1 && week in l.getInt("first")..l.getInt("last") &&
                        (cycle == 0 || week % 2 == cycle % 2)) {
                        rows.add(l.getString("line"))
                    }
                }
                if (rows.size > 4) rows.take(3).joinToString("\n") + "\n另有 ${rows.size-3} 门，点击打开论坛"
                else rows.joinToString("\n").ifEmpty { "今天没有安排课程" }
            }.getOrDefault("请打开论坛重新同步")
            view.setTextViewText(R.id.heading,title)
            view.setTextViewText(R.id.classes,body)
            view.setOnClickPendingIntent(R.id.schedule, PendingIntent.getActivity(context, 0,
                Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
            manager.updateAppWidget(ids,view)
        }
    }
}
