import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import 'planner.dart';
import 'markdown_editor.dart';
import 'week_grid.dart';
import 'backend.dart';
import 'models.dart';

void message(BuildContext context, String text) {
  if (context.mounted) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(text)));
  }
}

Future<bool> attempt(
  BuildContext context,
  Future<void> Function() action,
) async {
  try {
    await action();
    return true;
  } catch (e) {
    if (!context.mounted) return false;
    message(
      context,
      e is FormatException && e.source == null ? e.message : '操作失败，请检查网络或设备后重试',
    );
    return false;
  }
}

Widget roleChips(
  Map<String, String> choices,
  String current,
  ValueChanged<String> select,
) => SingleChildScrollView(
  scrollDirection: Axis.horizontal,
  child: Row(
    children: [
      for (final e in choices.entries)
        Padding(
          padding: const EdgeInsets.only(right: 8),
          child: ChoiceChip(
            selected: e.key == current,
            showCheckmark: false,
            label: Text(e.value),
            onSelected: (_) => select(e.key),
          ),
        ),
    ],
  ),
);

Future<List<String>?> fields(
  BuildContext context,
  String title,
  List<String> labels, {
  List<String> initial = const [],
  Map<int, List<String>> choices = const {},
  String hint = '',
  String submit = '保存',
  ValueChanged<List<String>>? onDraft,
  void Function(List<String>)? validate,
  Future<void> Function(List<String>)? send,
}) async {
  final values = List.generate(
    labels.length,
    (i) => i < initial.length ? initial[i] : choices[i]?.first ?? '',
  );
  String? error;
  bool busy = false;
  return showDialog<List<String>>(
    context: context,
    barrierDismissible: false,
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, update) => PopScope(
        canPop: !busy,
        child: AlertDialog(
          scrollable: true,
          title: Text(title),
          content: SizedBox(
            width: 380,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (hint.isNotEmpty) Text(hint),
                for (final (i, label) in labels.indexed)
                  Padding(
                    padding: const EdgeInsets.only(top: 12),
                    child: choices[i] != null
                        ? DropdownButtonFormField<String>(
                            isExpanded: true,
                            initialValue: values[i],
                            decoration: InputDecoration(labelText: label),
                            items: [
                              for (final x in choices[i]!)
                                DropdownMenuItem(value: x, child: Text(x)),
                            ],
                            onChanged: (v) {
                              values[i] = v!;
                              onDraft?.call(values);
                            },
                          )
                        : label == '正文' && onDraft != null
                        ? MarkdownEditor(
                            initial: values[i],
                            busy: busy,
                            onChanged: (v) {
                              values[i] = v;
                              onDraft(values);
                            },
                          )
                        : TextFormField(
                            initialValue: values[i],
                            readOnly: busy,
                            onChanged: (v) {
                              values[i] = v.trim();
                              onDraft?.call(values);
                            },
                            maxLines:
                                label.startsWith('正文') || label.contains('粘贴')
                                ? 5
                                : 1,
                            decoration: InputDecoration(
                              labelText: label,
                              border: const OutlineInputBorder(),
                            ),
                          ),
                  ),
                if (error != null)
                  Text(
                    error!,
                    style: TextStyle(color: Theme.of(ctx).colorScheme.error),
                  ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: busy ? null : () => Navigator.pop(ctx),
              child: const Text('取消'),
            ),
            FilledButton(
              onPressed: busy
                  ? null
                  : () async {
                      try {
                        validate?.call(values);
                        if (send != null) {
                          update(() => busy = true);
                          await send(List.of(values));
                        }
                        if (ctx.mounted) Navigator.pop(ctx, values);
                      } catch (e) {
                        if (ctx.mounted) {
                          update(() {
                            busy = false;
                            error = e is FormatException && e.source == null
                                ? e.message
                                : '操作失败，请稍后重试';
                          });
                        }
                      }
                    },
              child: Text(busy ? '提交中…' : submit),
            ),
          ],
        ),
      ),
    ),
  );
}

class CampusPage extends StatefulWidget {
  final Planner planner;
  final ForumBackend backend;
  final String role;
  const CampusPage({
    super.key,
    required this.planner,
    required this.backend,
    required this.role,
  });
  @override
  State<CampusPage> createState() => _CampusState();
}

class _CampusState extends State<CampusPage> {
  Planner get p => widget.planner;
  String section = 'week';
  late String role = widget.role;
  late int week = p.week(DateTime.now()).clamp(1, 30);
  bool get sim => section == 'sim';
  List<Lesson> get items => sim ? p.simulation : p.courses;
  Future<void> change(VoidCallback f) async {
    if (!mounted) return;
    setState(f);
    unawaited(p.syncWidget());
    if (!await p.save() && mounted) message(context, '保存失败，本次修改仅在内存中有效');
  }

  Future<bool> confirm(String title) async =>
      await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(
          title: Text(title),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(c, false),
              child: const Text('取消'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(c, true),
              child: const Text('确认'),
            ),
          ],
        ),
      ) ??
      false;

  Future<void> lesson({
    Lesson? old,
    String name = '',
    String tip = '',
    int day = 1,
    int slot = 1,
  }) async {
    final v = await fields(
      context,
      old == null ? '添加课程' : '编辑课程',
      ['课程名称', '地点（可选）', '星期', '开始节', '结束节', '开始周', '结束周', '上课频率', '教师（可选）'],
      initial: old == null
          ? [
              name,
              '',
              weekdays[day - 1],
              '$slot',
              '${(slot + 1).clamp(1, 11)}',
              '1',
              '${week > 16 ? week : 16}',
              '每周',
              '',
            ]
          : [
              old.name,
              old.room,
              weekdays[old.day - 1],
              ...old.toJson().skip(3).take(4).map((x) => '$x'),
              cycles[old.cycle],
              old.teacher,
            ],
      choices: {
        2: weekdays,
        3: List.generate(11, (i) => '${i + 1}'),
        4: List.generate(11, (i) => '${i + 1}'),
        7: cycles,
      },
      hint: tip,
      validate: (v) => Lesson.parse([
        ...v.take(2),
        weekdays.indexOf(v[2]) + 1,
        ...v.skip(3),
      ]),
    );
    if (v == null || !mounted) return;
    final l = Lesson.parse([
      ...v.take(2),
      weekdays.indexOf(v[2]) + 1,
      ...v.skip(3),
    ]);
    final conflicts = items
        .where((b) => b != old && l.clashes(b))
        .map((b) => '${b.name} · ${l.collision(b)}');
    if (conflicts.isNotEmpty &&
        !await confirm('与 ${conflicts.join("、")} 时间冲突，仍要保留吗？')) {
      return;
    }
    await change(() {
      if (old == null) {
        items.add(l);
      } else {
        items[items.indexOf(old)] = l;
      }
      if (!l.occurs(week)) week = l.first + (l.occurs(l.first) ? 0 : 1);
    });
  }

  Future<void> grade({Grade? old, bool simulate = false}) async {
    final v = await fields(
      context,
      simulate
          ? '预估一门成绩'
          : old == null
          ? '添加成绩'
          : '修改成绩',
      ['课程名称', '学分', '百分制成绩'],
      initial: old == null
          ? [if (simulate) '模拟课程']
          : old.toJson().map((e) => '$e').toList(),
      validate: Grade.parse,
      submit: simulate ? '试算' : '保存',
    );
    if (v == null || !mounted) return;
    final g = Grade.parse(v);
    if (simulate) {
      final before = totals(p.grades, p.five),
          after = totals([...p.grades, g], p.five);
      await showDialog<void>(
        context: context,
        builder: (c) => AlertDialog(
          title: const Text('模拟结果 · 不保存'),
          content: Text(
            '加权均分  ${before.mean.toStringAsFixed(2)} → ${after.mean.toStringAsFixed(2)}\nGPA  ${before.gpa.toStringAsFixed(2)} → ${after.gpa.toStringAsFixed(2)}',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(c),
              child: const Text('知道了'),
            ),
          ],
        ),
      );
    } else {
      await change(() {
        if (old == null) {
          p.grades.add(g);
        } else {
          p.grades[p.grades.indexOf(old)] = g;
        }
      });
    }
  }

  Future<void> paste(bool grades) async {
    final parsed = <Object>[];
    final v = await fields(
      context,
      '批量导入',
      ['粘贴数据'],
      hint: grades ? '每行：课程,学分,成绩\n例如：高等数学,4,88' : '每行：课程,教师,地点,星期,开始节,结束节,开始周,结束周（可追加频率）\n例如：地质学,教学组,东教101,1,1,2,1,16',
      submit: '导入',
      validate: (v) {
        parsed.clear();
        for (final (i, line) in v.first.split('\n').indexed) {
          if (line.trim().isEmpty) continue;
          final cells = line
              .split(RegExp('[,，\t]'))
              .map((e) => e.trim())
              .toList();
          try {
            parsed.add(grades ? Grade.parse(cells) : Lesson.csv(cells));
          } on FormatException catch (e) {
            throw FormatException('第 ${i + 1} 行：${e.message}');
          }
        }
        if (parsed.isEmpty) throw const FormatException('请先粘贴数据');
      },
    );
    if (v != null) {
      await change(() {
        if (grades) {
          p.grades.addAll(parsed.cast<Grade>());
        } else {
          items.addAll(parsed.cast<Lesson>());
        }
      });
    }
  }

  Widget banner(String title, String sub, IconData icon) => Card(
    color: Theme.of(context).colorScheme.primaryContainer,
    child: ListTile(
      contentPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 10),
      leading: Icon(icon),
      title: Text(
        title,
        style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 18),
      ),
      subtitle: Text(sub),
    ),
  );
  Widget remove(VoidCallback action) => IconButton(
    tooltip: '删除',
    icon: const Icon(Icons.delete_outline),
    onPressed: () async {
      if (await confirm('删除这条记录？')) await change(action);
    },
  );
  List<Widget> schedule() {
    final now = DateTime.now(), today = p.week(DateTime.now());
    final conflicts = items
        .where((a) => items.any((b) => a != b && a.clashes(b)))
        .toSet();
    final active = items.where((l) => l.occurs(week)).toList()
      ..sort((a, b) => (a.day * 20 + a.from).compareTo(b.day * 20 + b.from));
    final todayCount = items
        .where((l) => l.day == now.weekday && l.occurs(today))
        .length;
    String date(DateTime d) => '${d.month}/${d.day}';
    return [
      banner(
        sim
            ? '模拟排课 · ${items.length} 门'
            : today < 1
            ? '学期尚未开始'
            : today > 30
            ? '请设置新学期'
            : '第 $today 周 · 今天 $todayCount 门课',
        '${conflicts.isEmpty ? "没有时间冲突" : "${conflicts.length} 门课程有冲突"} · ${sim ? "不会提交选课" : "请核对第一周日期"}',
        Icons.calendar_month_outlined,
      ),
      if (sim)
        roleChips(
          {'0': '方案 A', '1': '方案 B', '2': '方案 C'},
          '${p.plan}',
          (v) => change(() => p.plan = int.parse(v)),
        ),
      if (conflicts.isNotEmpty)
        Card(
          color: Theme.of(context).colorScheme.errorContainer,
          child: ExpansionTile(
            leading: const Icon(Icons.warning_amber_rounded),
            title: const Text('查看冲突并调整'),
            children: [
              for (final (i, a) in items.indexed)
                for (final b in items.skip(i + 1))
                  if (a.clashes(b))
                    ListTile(
                      title: Text('${a.name} × ${b.name}'),
                      subtitle: Text(a.collision(b)),
                      trailing: const Icon(Icons.edit_outlined),
                      onTap: () => lesson(old: b),
                    ),
            ],
          ),
        ),
      ListTile(
        dense: true,
        contentPadding: EdgeInsets.zero,
        title: Text('第一周周一  ${p.start.toIso8601String().split("T").first}'),
        trailing: const Icon(Icons.edit_calendar),
        onTap: () async {
          final d = await showDatePicker(
            context: context,
            initialDate: p.start,
            firstDate: DateTime(2020),
            lastDate: DateTime(2100),
          );
          if (d != null) {
            await change(() {
              p.start = monday(d);
              week = p.week(now).clamp(1, 30);
            });
          }
        },
      ),
      Wrap(
        spacing: 8,
        runSpacing: 6,
        children: [
          FilledButton.icon(
            onPressed: () => lesson(),
            icon: const Icon(Icons.add),
            label: const Text('添加课程'),
          ),
          OutlinedButton(
            onPressed: () => paste(false),
            child: const Text('批量导入'),
          ),
          if (sim) ...[
            TextButton(
              onPressed: p.courses.isEmpty
                  ? null
                  : () async {
                      if (await confirm('用个人课表覆盖当前模拟方案？')) {
                        await change(() => p.simulation = List.of(p.courses));
                      }
                    },
              child: const Text('复制个人课表'),
            ),
            TextButton(
              onPressed: items.isEmpty || conflicts.isNotEmpty
                  ? null
                  : () async {
                      if (await confirm('用模拟方案替换个人课表？')) {
                        await change(() {
                          p.courses = List.of(p.simulation);
                          section = 'week';
                        });
                      }
                    },
              child: const Text('采用方案'),
            ),
          ] else
            TextButton(
              onPressed: items.isEmpty
                  ? null
                  : () => attempt(context, () async {
                      final ok = await const MethodChannel('cdut/calendar')
                          .invokeMethod<bool>('save', calendar(items, p.start));
                      if (ok == true && mounted) message(context, '已导出日历');
                    }),
              child: const Text('导出 .ics'),
            ),
        ],
      ),
      Row(
        children: [
          IconButton(
            tooltip: '上一周',
            onPressed: week <= 1 ? null : () => setState(() => week--),
            icon: const Icon(Icons.chevron_left),
          ),
          Expanded(
            child: Center(
              child: Text(
                '第 $week 周 · ${date(p.start.add(Duration(days: 7 * (week - 1))))} 起',
              ),
            ),
          ),
          IconButton(
            tooltip: '下一周',
            onPressed: week >= 30 ? null : () => setState(() => week++),
            icon: const Icon(Icons.chevron_right),
          ),
          TextButton(
            onPressed: () => setState(() => week = today.clamp(1, 30)),
            child: const Text('本周'),
          ),
        ],
      ),
      Row(
        children: [
          Expanded(
            child: roleChips(
              {'grid': '网格课表', 'list': '课程列表'},
              p.grid ? 'grid' : 'list',
              (v) => change(() => p.grid = v == 'grid'),
            ),
          ),
          PopupMenuButton<String>(
            tooltip: '课表管理',
            onSelected: (v) async {
              if (v == 'demo' && items.isEmpty) {
                await change(() {
                  week = 1;
                  items.addAll([
                    const Lesson('地质学', '东教101', 1, 1, 2, 1, 16, 0),
                    const Lesson('高等数学', '西教203', 2, 3, 4, 1, 16, 1),
                    const Lesson('英语', '东教201', 3, 5, 6, 1, 16, 0),
                  ]);
                });
              } else if (v == 'clear' &&
                  await confirm('确定清空当前${sim ? "模拟方案" : "个人课表"}？')) {
                await change(() => items.clear());
              }
            },
            itemBuilder: (_) => [
              if (items.isEmpty)
                const PopupMenuItem(value: 'demo', child: Text('载入示例课表'))
              else
                const PopupMenuItem(value: 'clear', child: Text('清空当前课表')),
            ],
          ),
        ],
      ),
      if (p.grid) ...[
        const Text('长按课程拖动到新起始节，点空格添加，点课程编辑。'),
        WeekGrid(
          mondayDate: p.start.add(Duration(days: (week - 1) * 7)),
          lessons: active,
          add: (d, s) => lesson(day: d, slot: s),
          edit: (l) => lesson(old: l),
          move: (l, day, slot) async {
            if (day == l.day && slot == l.from) return;
            if (slot + l.to - l.from > 11) {
              message(context, '剩余节次不足，请选择更早的起始节');
              return;
            }
            final next = l.moved(day, slot);
            final source = items;
            final conflicts = source
                .where((e) => e != l && e.clashes(next))
                .toList();
            if (conflicts.isNotEmpty) {
              message(
                context,
                '与${conflicts.first.name}冲突 · ${next.collision(conflicts.first)}',
              );
              return;
            }
            if (await confirm(
                  '将「${l.name}」全部上课周移至${weekdays[day - 1]}第 $slot–${next.to} 节？',
                ) &&
                mounted &&
                source == items &&
                source.contains(l)) {
              await change(() => source[source.indexOf(l)] = next);
            }
          },
        ),
      ] else if (active.isEmpty)
        const Padding(
          padding: EdgeInsets.all(18),
          child: Center(child: Text('本周暂无课程')),
        ),
      if (!p.grid)
        for (int day = 1; day <= 7; day++)
          if (active.any((l) => l.day == day)) ...[
            Text(
              '${weekdays[day - 1]}  ${date(p.start.add(Duration(days: (week - 1) * 7 + day - 1)))}${today == week && day == now.weekday ? " · 今天" : ""}',
              style: Theme.of(context).textTheme.titleSmall,
            ),
            for (final l in active.where((l) => l.day == day))
              tile(l, conflicts.contains(l)),
          ],
      if (items.isNotEmpty)
        ExpansionTile(
          title: Text('全部课程 · ${items.length}'),
          children: [for (final l in items) tile(l, conflicts.contains(l))],
        ),
    ];
  }

  Widget tile(Lesson l, bool conflict) => Card(
    child: ListTile(
      onTap: () => lesson(old: l),
      title: Text(
        '${l.name}${conflict ? " · 时间冲突" : ""}',
        style: TextStyle(
          color: conflict ? Theme.of(context).colorScheme.error : null,
        ),
      ),
      subtitle: Text(
        '${weekdays[l.day - 1]} ${l.from}–${l.to} 节 · ${l.time}\n${l.first}–${l.last} 周 · ${cycles[l.cycle]}  ${l.room} ${l.teacher}',
      ),
      trailing: remove(() => items.remove(l)),
    ),
  );
  List<Widget> grades() {
    final t = totals(p.grades, p.five);
    return [
      banner(
        'GPA  ${t.gpa.toStringAsFixed(2)}',
        '加权均分 ${t.mean.toStringAsFixed(2)} · ${t.credits} 学分',
        Icons.school_outlined,
      ),
      roleChips(
        {'5': '五分制', '4': '四分制'},
        p.five ? '5' : '4',
        (v) => change(() => p.five = v == '5'),
      ),
      Text(
        p.five
            ? '60 分以下计 0，及格后按（成绩 − 50）÷ 10 试算。'
            : '按网页版分段试算，90 分及以上为 4.0，60 分以下计 0。',
      ),
      const Text('结果仅供参考，以教务系统为准。'),
      const SizedBox(height: 12),
      Wrap(
        spacing: 8,
        children: [
          FilledButton(onPressed: () => grade(), child: const Text('添加成绩')),
          OutlinedButton(
            onPressed: () => grade(simulate: true),
            child: const Text('模拟成绩'),
          ),
          TextButton(onPressed: () => paste(true), child: const Text('批量导入')),
          TextButton(
            onPressed: () async {
              double needed = 0;
              final result = await fields(
                context,
                '目标绩点反推',
                ['计划修读学分', '目标总 GPA'],
                initial: ['20', p.five ? '3.8' : '3.5'],
                submit: '计算',
                validate: (v) => needed = targetPoints(
                  p.grades,
                  p.five,
                  double.tryParse(v[0]) ?? 0,
                  double.tryParse(v[1]) ?? 0,
                ),
              );
              if (result == null || !mounted) return;
              await showDialog<void>(
                context: context,
                builder: (c) => AlertDialog(
                  title: const Text('目标试算'),
                  content: Text(
                    needed > (p.five ? 5 : 4)
                        ? '需要平均绩点 ${needed.toStringAsFixed(2)}，超过量表上限。请调整目标或修读学分。'
                        : needed <= 0
                        ? '按当前学分计划，已有绩点足以达到目标。'
                        : '接下来 ${result.first} 学分需平均达到 ${((needed * 100).ceil() / 100).toStringAsFixed(2)} 绩点。',
                  ),
                  actions: [
                    TextButton(
                      onPressed: () => Navigator.pop(c),
                      child: const Text('知道了'),
                    ),
                  ],
                ),
              );
            },
            child: const Text('目标绩点反推'),
          ),
        ],
      ),
      for (final g in p.grades)
        Card(
          child: ListTile(
            title: Text(g.name),
            subtitle: Text(
              '${g.credits} 学分 · ${g.score} 分 · 绩点 ${g.gp(p.five).toStringAsFixed(2)}',
            ),
            onTap: () => grade(old: g),
            trailing: remove(() => p.grades.remove(g)),
          ),
        ),
      if (p.grades.isNotEmpty)
        TextButton(
          onPressed: () async {
            if (await confirm('清空本机当前身份的所有成绩？')) await change(p.grades.clear);
          },
          child: const Text('清空成绩'),
        ),
    ];
  }

  List<Widget> links() => [
    roleChips(roles, role, (v) => setState(() => role = v)),
    for (final e in {
      '砚湖易办': 'bsdt',
      '统一身份认证': 'cas.paas',
      if (role == 'undergrad' || role == 'faculty') '教务处': 'aao',
      if (role == 'grad' || role == 'faculty') '研究生院': 'gra',
      '图书馆': 'lib',
      '网络与信息化处': 'wxc',
      '学校官网': 'www',
    }.entries)
      Card(
        child: ListTile(
          title: Text(e.key),
          subtitle: Text('${e.value}.cdut.edu.cn'),
          trailing: const Icon(Icons.open_in_new),
          onTap: () => attempt(context, () async {
            if (!await launchUrl(
              Uri.https('${e.value}.cdut.edu.cn', '/'),
              mode: LaunchMode.externalApplication,
            )) {
              throw const FormatException('无法打开系统浏览器');
            }
          }),
        ),
      ),
  ];
  @override
  Widget build(BuildContext context) => Column(
    children: [
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16),
        child: roleChips(
          {
            'week': '课表',
            'sim': '模拟排课',
            'grades': '绩点',
            'links': '官方导航',
            if (widget.backend is DiscourseBackend) 'courses': '课程评价',
            if (widget.backend is DiscourseBackend) 'heritage': '成理传承',
          },
          section,
          (v) => setState(() => section = v),
        ),
      ),
      Expanded(
        child: ListView(
          key: ValueKey(section),
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 36),
          children: [
            if (section == 'courses' || section == 'heritage')
              Catalog(
                backend: widget.backend as DiscourseBackend,
                section: section,
                plan: (name, hint) {
                  setState(() => section = 'sim');
                  lesson(name: name, tip: hint);
                },
              )
            else if (section == 'grades')
              ...grades()
            else if (section == 'links')
              ...links()
            else
              ...schedule(),
            if (section == 'week' || section == 'sim' || section == 'grades')
              Padding(
                padding: const EdgeInsets.only(top: 16),
                child: Text(
                  '课表与成绩仅保存在这台设备上，访客与登录账号分别存储。',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ),
          ],
        ),
      ),
    ],
  );
}

Future<void> flag(
  BuildContext context,
  DiscourseBackend backend,
  String type,
  int id,
) async {
  final v = await fields(
    context,
    '举报内容',
    ['举报原因（2–300 字）'],
    submit: '提交举报',
    send: (v) async {
      await backend.submit('reports', {
        'target_type': type,
        'target_id': id,
        'reason': v.first,
      });
    },
  );
  if (v != null && context.mounted) message(context, '已提交审核');
}

class Catalog extends StatefulWidget {
  final DiscourseBackend backend;
  final String section;
  final void Function(String, String) plan;
  const Catalog({
    super.key,
    required this.backend,
    required this.section,
    required this.plan,
  });
  @override
  State<Catalog> createState() => _CatalogState();
}

class _CatalogState extends State<Catalog> {
  bool get courses => widget.section == 'courses';
  DiscourseBackend get api => widget.backend;
  late Future<Map<String, dynamic>> data = api.campus(widget.section);
  String query = '', level = 'all';
  void refresh() => setState(() => data = api.campus(widget.section));
  Future<void> create() async {
    const levels = {'本科': 'undergrad', '研究生': 'grad', '本研通用': 'both'};
    const kinds = {
      '笔记': 'notes',
      '复习': 'review',
      '实验': 'lab',
      '指南': 'guide',
      '仓库': 'repo',
    };
    final v = await fields(
      context,
      courses ? '补充课程' : '分享成理传承',
      courses
          ? ['课程名称', '教师', '学院', '层次', '学分', '上课时间提示']
          : ['标题', '类型', '学院', '层次', '摘要', '正文（至少 10 字）', '来源链接（可选）', '授权说明'],
      initial: courses
          ? const []
          : [
              '',
              kinds.keys.first,
              '',
              levels.keys.first,
              '',
              '',
              '',
              'CC BY-NC-SA 4.0',
            ],
      choices: {3: levels.keys.toList(), if (!courses) 1: kinds.keys.toList()},
      hint: '仅提交你有权分享的内容，请勿填写个人成绩和学号。',
      submit: '发布',
      send: (v) async {
        await api.submit('api/v1/${widget.section}', {
          'college': v[2],
          'level': levels[v[3]],
          if (courses) ...{
            'name': v[0],
            'teacher': v[1],
            'credits': double.tryParse(v[4]),
            'schedule_hint': v[5],
          } else ...{
            'title': v[0],
            'category': kinds[v[1]],
            'summary': v[4],
            'content': v[5],
            'repo_url': v[6],
            'license': v[7],
          },
        });
      },
    );
    if (v != null && mounted) refresh();
  }

  Future<void> detail(Map c) async {
    final result = await api.campus('courses/${c["id"]}');
    if (!mounted) return;
    final reviews = result['reviews'] as List;
    final hint = c['schedule_hint']?.toString() ?? '';
    const score = ['1', '2', '3', '4', '5'];
    final action = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        scrollable: true,
        title: Text(c['name']),
        content: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('${c["teacher"]} · ${c["credits"] ?? "—"} 学分\n$hint'),
            Text(
              '综合 ${c["avg_overall"]} · 授课 ${c["avg_clarity"]} · 给分 ${c["avg_grading"]} · 负荷 ${c["avg_workload"]}',
            ),
            if (reviews.isEmpty) const Text('暂无评价'),
            for (final r in reviews) ...[
              const Divider(),
              Text('${r["overall"]}/5 · ${r["semester"] ?? ""}'),
              SelectableText(r['comment'] ?? ''),
              TextButton(
                onPressed: () => flag(ctx, api, 'course_review', r['id']),
                child: const Text('举报'),
              ),
            ],
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('关闭'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(ctx, 'review'),
            child: const Text('匿名评课'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, 'plan'),
            child: const Text('模拟排课'),
          ),
        ],
      ),
    );
    if (!mounted) return;
    if (action == 'plan') widget.plan(c['name'], hint);
    if (action == 'review') {
      final v = await fields(
        context,
        '匿名评课',
        ['综合', '授课', '给分', '负荷', '学期', '正文（至少 5 字）'],
        initial: ['3', '3', '3', '3'],
        choices: {for (int i = 0; i < 4; i++) i: score},
        submit: '发布',
        send: (v) async {
          await api.submit('api/v1/courses/${c["id"]}/reviews', {
            'overall': int.parse(v[0]),
            'clarity': int.parse(v[1]),
            'grading': int.parse(v[2]),
            'workload': int.parse(v[3]),
            'semester': v[4],
            'comment': v[5],
          });
        },
      );
      if (v != null && mounted) refresh();
    }
  }

  @override
  Widget build(BuildContext context) => Column(
    children: [
      TextField(
        decoration: InputDecoration(
          hintText: courses ? '搜索课程、教师、学院' : '搜索资料',
          prefixIcon: const Icon(Icons.search),
        ),
        onChanged: (s) => setState(() => query = s.trim().toLowerCase()),
      ),
      roleChips(
        {'all': '全部', 'undergrad': '本科', 'grad': '研究生'},
        level,
        (s) => setState(() => level = s),
      ),
      Row(
        children: [
          TextButton.icon(
            onPressed: create,
            icon: const Icon(Icons.add),
            label: Text(courses ? '补充课程' : '分享资料'),
          ),
          const Spacer(),
          IconButton(
            onPressed: refresh,
            icon: const Icon(Icons.refresh),
            tooltip: '刷新',
          ),
        ],
      ),
      FutureBuilder<Map<String, dynamic>>(
        future: data,
        builder: (context, s) {
          if (s.hasError) {
            return TextButton(
              onPressed: refresh,
              child: const Text('加载失败，点击重试'),
            );
          }
          if (!s.hasData) return const LinearProgressIndicator();
          final matches = (s.data![courses ? 'courses' : 'items'] as List)
              .whereType<Map>()
              .where(
                (c) =>
                    (level == 'all' ||
                        c['level'] == 'both' ||
                        c['level'] == level) &&
                    [
                      'name',
                      'teacher',
                      'college',
                      'title',
                      'summary',
                      'content',
                    ].any(
                      (k) =>
                          (c[k] ?? '').toString().toLowerCase().contains(query),
                    ),
              )
              .toList();
          if (matches.isEmpty) return const Text('暂无匹配内容');
          return Column(
            children: [
              for (final c in matches)
                if (courses)
                  Card(
                    child: ListTile(
                      title: Text(c['name']),
                      subtitle: Text(
                        '${c["college"]} · ${c["teacher"]}\n综合 ${c["avg_overall"]} · ${c["review_count"]} 条评价',
                      ),
                      onTap: () => attempt(context, () => detail(c)),
                    ),
                  )
                else
                  Card(
                    child: ExpansionTile(
                      title: Text(c['title']),
                      subtitle: Text(c['summary'] ?? ''),
                      childrenPadding: const EdgeInsets.all(12),
                      children: [
                        SelectableText(c['content'] ?? ''),
                        Text(c['license'] ?? ''),
                        if ('${c["repo_url"]}'.startsWith('https://'))
                          TextButton(
                            onPressed: () => launchUrl(
                              Uri.parse(c['repo_url']),
                              mode: LaunchMode.externalApplication,
                            ),
                            child: Text(c['repo_url']),
                          ),
                        Wrap(
                          children: [
                            TextButton.icon(
                              onPressed: () => attempt(context, () async {
                                await api.submit(
                                  'api/v1/heritage/${c["id"]}/star',
                                  {},
                                );
                                if (mounted) refresh();
                              }),
                              icon: Icon(
                                c['starred_by_me'] == true
                                    ? Icons.star
                                    : Icons.star_border,
                              ),
                              label: Text('${c["stars"]} 收藏'),
                            ),
                            TextButton(
                              onPressed: () =>
                                  flag(context, api, 'heritage', c['id']),
                              child: const Text('举报'),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
            ],
          );
        },
      ),
    ],
  );
}
