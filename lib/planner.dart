import 'dart:convert';

import 'package:flutter/services.dart';

import 'package:shared_preferences/shared_preferences.dart';

const weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const starts = [
  '08:10',
  '09:05',
  '10:15',
  '11:10',
  '14:30',
  '15:25',
  '16:25',
  '17:20',
  '19:10',
  '20:05',
  '21:00',
];
const ends = [
  '08:55',
  '09:50',
  '11:00',
  '11:55',
  '15:15',
  '16:10',
  '17:10',
  '18:05',
  '19:55',
  '20:50',
  '21:45',
];
const cycles = ['每周', '单周', '双周'];
DateTime dateOnly(DateTime d) => DateTime.utc(d.year, d.month, d.day);
DateTime monday(DateTime d) =>
    dateOnly(d).subtract(Duration(days: d.weekday - 1));

class Lesson {
  final String name, room, teacher;
  final int day, from, to, first, last, cycle;
  const Lesson(
    this.name,
    this.room,
    this.day,
    this.from,
    this.to,
    this.first,
    this.last,
    this.cycle, [
    this.teacher = "",
  ]);
  Lesson moved(int weekday, int slot) => Lesson.parse([
    name,
    room,
    weekday,
    slot,
    slot + to - from,
    first,
    last,
    cycle,
    teacher,
  ]);
  bool occurs(int w) =>
      w >= first && w <= last && (cycle == 0 || w % 2 == cycle % 2);
  bool clashes(Lesson b) {
    if (day != b.day || from > b.to || to < b.from) return false;
    for (int w = first; w <= last; w++) {
      if (occurs(w) && b.occurs(w)) return true;
    }
    return false;
  }

  factory Lesson.csv(List<String> v) {
    if (v.length == 8 && cycles.contains(v.last)) return Lesson.parse(v);
    if (v.length < 6 || v.length > 9) throw const FormatException('请检查课表列数');
    return Lesson.parse([
      v[0],
      v[2],
      v[3],
      v[4],
      v[5],
      if (v.length > 6 && v[6].isNotEmpty) v[6] else 1,
      if (v.length > 7 && v[7].isNotEmpty) v[7] else 16,
      v.length > 8 ? v[8] : '每周',
      v[1],
    ]);
  }
  String collision(Lesson b) {
    if (!clashes(b)) return '';
    final weeks = [
      for (int w = first; w <= last; w++)
        if (occurs(w) && b.occurs(w)) w,
    ];
    final range = weeks.length == 1
        ? '第 ${weeks.first} 周'
        : '第 ${weeks.first}–${weeks.last} 周${weeks[1] - weeks[0] == 2 ? "（隔周）" : ""}';
    return '$range · ${weekdays[day - 1]} ${from > b.from ? from : b.from}–${to < b.to ? to : b.to} 节';
  }

  String get time => '${starts[from - 1]}–${ends[to - 1]}';
  List<Object> toJson() => [
    name,
    room,
    day,
    from,
    to,
    first,
    last,
    cycle,
    teacher,
  ];
  factory Lesson.parse(List v) {
    if (v.length != 8 && v.length != 9) {
      throw const FormatException('请填写课程、地点、星期、起止节、起止周、单双周');
    }
    final n = v.map((e) => e.toString().trim()).toList();
    final nums = n.skip(2).map((s) => int.tryParse(s) ?? -1).toList();
    final l = Lesson(
      n[0],
      n[1],
      nums[0],
      nums[1],
      nums[2],
      nums[3],
      nums[4],
      cycles.contains(n[7]) ? cycles.indexOf(n[7]) : nums[5],
      n.length == 9 ? n[8] : "",
    );
    if (l.name.isEmpty ||
        l.day < 1 ||
        l.day > 7 ||
        l.from < 1 ||
        l.to > 11 ||
        l.to < l.from ||
        l.first < 1 ||
        l.last > 30 ||
        l.first > l.last ||
        l.cycle < 0 ||
        l.cycle > 2 ||
        (!l.occurs(l.first) && l.first == l.last)) {
      throw const FormatException('请检查课程名、星期、节次（1–11）及周次（1–30）');
    }
    return l;
  }
}

class Grade {
  final String name;
  final double credits, score;
  const Grade(this.name, this.credits, this.score);
  factory Grade.parse(List v) {
    if (v.length != 3) throw const FormatException('请填写课程、学分、成绩');
    final c = double.tryParse('${v[1]}'), s = double.tryParse('${v[2]}');
    if ('${v[0]}'.trim().isEmpty ||
        c == null ||
        !c.isFinite ||
        c <= 0 ||
        c > 100 ||
        s == null ||
        !s.isFinite ||
        s < 0 ||
        s > 100) {
      throw const FormatException('请检查课程名、学分（大于 0，最多 100）及成绩（0–100）');
    }
    return Grade('${v[0]}'.trim(), c, s);
  }
  List<Object> toJson() => [name, credits, score];
  double gp(bool five) {
    if (score < 60) return 0;
    if (five) return (score - 50) / 10;
    return switch (score) {
      >= 90 => 4,
      >= 85 => 3.7,
      >= 82 => 3.3,
      >= 78 => 3,
      >= 75 => 2.7,
      >= 72 => 2.3,
      >= 68 => 2,
      >= 64 => 1.5,
      _ => 1,
    };
  }
}

({double credits, double mean, double gpa}) totals(
  List<Grade> grades,
  bool five,
) {
  double c = 0, m = 0, g = 0;
  for (final x in grades) {
    c += x.credits;
    m += x.credits * x.score;
    g += x.credits * x.gp(five);
  }
  return (credits: c, mean: c == 0 ? 0.0 : m / c, gpa: c == 0 ? 0.0 : g / c);
}

double targetPoints(
  List<Grade> grades,
  bool five,
  double upcoming,
  double target,
) {
  if (!upcoming.isFinite ||
      upcoming <= 0 ||
      !target.isFinite ||
      target <= 0 ||
      target > (five ? 5 : 4)) {
    throw const FormatException('请输入正学分和量表范围内的目标绩点');
  }
  final current = totals(grades, five);
  return target + (target - current.gpa) * current.credits / upcoming;
}

class Planner {
  final SharedPreferences? prefs;
  final String key;
  DateTime start = monday(DateTime.now());
  bool five = true, grid = true;
  int plan = 0;
  final alternatives = <List<Lesson>>[[], [], []];
  List<Lesson> get simulation => alternatives[plan];
  set simulation(List<Lesson> value) => alternatives[plan] = value;
  List<Lesson> courses = [];
  List<Grade> grades = [];
  Planner(this.prefs, this.key) {
    final raw = prefs?.getString(key);
    if (raw == null) return;
    final data = jsonDecode(raw);
    start = DateTime.parse(data['start']);
    five = data['five'];
    grid = data['grid'] ?? true;
    courses = (data['courses'] as List).cast<List>().map(Lesson.parse).toList();
    simulation = (data['simulation'] as List)
        .cast<List>()
        .map(Lesson.parse)
        .toList();
    if (data['plans'] is List) {
      for (final (i, rows) in (data['plans'] as List).take(3).indexed) {
        alternatives[i] = (rows as List)
            .cast<List>()
            .map(Lesson.parse)
            .toList();
      }
      plan = (data['plan'] as int? ?? 0).clamp(0, 2);
    }
    grades = (data['grades'] as List).cast<List>().map(Grade.parse).toList();
  }
  int week(DateTime day) =>
      (dateOnly(day).difference(start).inDays / 7).floor() + 1;
  Future<void> syncWidget() async {
    final lessons = [...courses]..sort((a, b) => a.from.compareTo(b.from));
    try {
      await const MethodChannel('cdut/schedule').invokeMethod<void>(
        'sync',
        jsonEncode({
          'start': dateOnly(start).millisecondsSinceEpoch,
          'lessons': [
            for (final l in lessons)
              {
                'day': l.day,
                'first': l.first,
                'last': l.last,
                'cycle': l.cycle,
                'line': '${starts[l.from - 1]}  ${l.name}  ${l.room}'
                    .replaceAll('\n', ' '),
              },
          ],
        }),
      );
    } on MissingPluginException {
      return;
    } on PlatformException {
      return;
    }
  }

  Future<bool> save() async =>
      await prefs?.setString(
        key,
        jsonEncode({
          'start': start.toIso8601String(),
          'five': five,
          'courses': courses,
          'simulation': alternatives.first,
          'plans': alternatives,
          'plan': plan,
          'grid': grid,
          'grades': grades,
        }),
      ) ??
      true;
}

String calendar(List<Lesson> items, DateTime start) {
  String iso(DateTime d) =>
      '${d.toIso8601String().split('.').first.replaceAll(RegExp('[-:]'), '')}Z';
  String escape(String s) => s
      .replaceAll('\\', '\\\\')
      .replaceAll(',', '\\,')
      .replaceAll(';', '\\;')
      .replaceAll(RegExp(r'[\r\n]+'), '\\n');
  final lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CDUT Forum//Android//ZH',
  ];
  for (final (i, l) in items.indexed) {
    for (int w = l.first; w <= l.last; w++) {
      if (!l.occurs(w)) continue;
      final day = start.add(Duration(days: (w - 1) * 7 + l.day - 1));
      String stamp(String t) => iso(
        day.add(
          Duration(
            hours: int.parse(t.substring(0, 2)) - 8,
            minutes: int.parse(t.substring(3)),
          ),
        ),
      );
      final begin = stamp(starts[l.from - 1]);
      lines.addAll([
        'BEGIN:VEVENT',
        'UID:$begin-$i@cdut-forum.local',
        'DTSTAMP:${iso(DateTime.now().toUtc())}',
        'DTSTART:$begin',
        'DTEND:${stamp(ends[l.to - 1])}',
        'SUMMARY:${escape(l.name)}',
        'LOCATION:${escape(l.room)}',
        'END:VEVENT',
      ]);
    }
  }
  lines.add('END:VCALENDAR');
  return '${lines.join('\r\n')}\r\n';
}
