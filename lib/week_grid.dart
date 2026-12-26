import 'dart:math' as math;

import 'package:flutter/material.dart';

import 'planner.dart';

/// 左侧节次固定，各天分列；跨节课程合并，重叠格保留所有课程入口。
class WeekGrid extends StatelessWidget {
  const WeekGrid({
    super.key,
    required this.mondayDate,
    required this.lessons,
    required this.add,
    required this.edit,
    required this.move,
  });
  final DateTime mondayDate;
  final List<Lesson> lessons;
  final void Function(int day, int slot) add;
  final ValueChanged<Lesson> edit;
  final void Function(Lesson, int, int) move;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context), cs = theme.colorScheme;
    final unit = math.max(58.0, MediaQuery.textScalerOf(context).scale(52));
    final today = dateOnly(DateTime.now());
    Widget dayColumn(int d, double width) {
      final date = mondayDate.add(Duration(days: d - 1));
      final selected = date == today;
      final slots = List.generate(
        11,
        (i) => lessons
            .where((l) => l.day == d && l.from <= i + 1 && l.to >= i + 1)
            .toList(),
      );
      final children = <Widget>[
        SizedBox(
          height: unit,
          width: width,
          child: Center(
            child: Text(
              '${weekdays[d - 1]}\n${date.month}/${date.day}',
              textAlign: TextAlign.center,
              style: theme.textTheme.labelMedium?.copyWith(
                color: selected ? cs.primary : cs.onSurface,
                fontWeight: FontWeight.bold,
              ),
            ),
          ),
        ),
      ];
      for (int i = 0; i < 11;) {
        final slot = i + 1, group = slots[i];
        int end = i + 1;
        while (group.length == 1 &&
            end < 11 &&
            slots[end].length == 1 &&
            slots[end].first == group.first) {
          end++;
        }
        final l = group.firstOrNull;
        final clash = group.length > 1;
        final base = l == null
            ? cs.outline
            : clash
            ? cs.error
            : [
                cs.primary,
                cs.tertiary,
                cs.secondary,
                cs.inversePrimary,
              ][l.name.hashCode % 4];
        final label = l == null
            ? '添加课程'
            : clash
            ? '${group.length} 门冲突'
            : l.name;
        Widget cell = SizedBox(
          width: width,
          height: unit * (end - i),
          child: Padding(
            padding: const EdgeInsets.all(2),
            child: Material(
              color: base.withValues(
                alpha: l == null ? (selected ? 0.09 : 0.04) : .16,
              ),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(10),
                side: BorderSide(
                  color: base.withValues(alpha: l == null ? 0 : .38),
                ),
              ),
              clipBehavior: Clip.antiAlias,
              child: InkWell(
                onTap: () async {
                  if (l == null) {
                    add(d, slot);
                    return;
                  }
                  if (!clash) {
                    edit(l);
                    return;
                  }
                  final choice = await showModalBottomSheet<Lesson>(
                    context: context,
                    showDragHandle: true,
                    builder: (ctx) => SafeArea(
                      child: ListView(
                        shrinkWrap: true,
                        children: [
                          ListTile(
                            title: Text(
                              '${weekdays[d - 1]} 第 $slot 节 · 选择要调整的课',
                            ),
                          ),
                          for (final lesson in group)
                            ListTile(
                              title: Text(lesson.name),
                              subtitle: Text('${lesson.time}  ${lesson.room}'),
                              trailing: const Icon(Icons.edit_outlined),
                              onTap: () => Navigator.pop(ctx, lesson),
                            ),
                        ],
                      ),
                    ),
                  );
                  if (choice != null && context.mounted) edit(choice);
                },
                child: Semantics(
                  label: '${weekdays[d - 1]}第$slot节 $label',
                  child: Center(
                    child: l == null
                        ? Icon(
                            Icons.add,
                            size: 13,
                            color: cs.outline.withValues(alpha: .45),
                          )
                        : Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 4),
                            child: Text(
                              clash
                                  ? label
                                  : '$label${end - i > 1 && l.room.isNotEmpty ? "\n${l.room}" : ""}',
                              maxLines: (end - i) * 3,
                              overflow: TextOverflow.ellipsis,
                              textAlign: TextAlign.center,
                              style: theme.textTheme.labelMedium?.copyWith(
                                color: clash ? cs.error : cs.onSurface,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                  ),
                ),
              ),
            ),
          ),
        );
        if (l != null && !clash) {
          cell = LongPressDraggable<Lesson>(
            data: l,
            dragAnchorStrategy: pointerDragAnchorStrategy,
            feedback: Transform.translate(
              offset: const Offset(-40, -60),
              child: Material(
                elevation: 5,
                borderRadius: BorderRadius.circular(12),
                color: cs.primaryContainer,
                child: Padding(
                  padding: const EdgeInsets.all(10),
                  child: Text(
                    l.name,
                    overflow: TextOverflow.ellipsis,
                    maxLines: 1,
                  ),
                ),
              ),
            ),
            childWhenDragging: Opacity(opacity: .35, child: cell),
            child: cell,
          );
        }
        final content = cell;
        children.add(
          DragTarget<Lesson>(
            onAcceptWithDetails: (v) => move(v.data, d, slot),
            builder: (_, over, _) => ColoredBox(
              color: over.isEmpty ? Colors.transparent : cs.primaryContainer,
              child: content,
            ),
          ),
        );
        i = end;
      }
      return Column(children: children);
    }

    return LayoutBuilder(
      builder: (context, box) {
        final width = math.max(78.0, (box.maxWidth - 46) / 7);
        return Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(
              width: 46,
              child: Column(
                children: [
                  SizedBox(
                    height: unit,
                    child: const Center(child: Icon(Icons.schedule, size: 19)),
                  ),
                  for (final (i, start) in starts.indexed)
                    SizedBox(
                      height: unit,
                      child: Center(
                        child: Text(
                          '${i + 1}\n$start',
                          textAlign: TextAlign.center,
                          style: theme.textTheme.labelSmall,
                        ),
                      ),
                    ),
                ],
              ),
            ),
            Expanded(
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: [for (int d = 1; d <= 7; d++) dayColumn(d, width)],
                ),
              ),
            ),
          ],
        );
      },
    );
  }
}
