import 'package:flutter/material.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';

class MarkdownEditor extends StatefulWidget {
  const MarkdownEditor({
    super.key,
    required this.initial,
    required this.busy,
    required this.onChanged,
  });
  final String initial;
  final bool busy;
  final ValueChanged<String> onChanged;
  @override
  State<MarkdownEditor> createState() => _MarkdownEditorState();
}

class _MarkdownEditorState extends State<MarkdownEditor> {
  late final controller = TextEditingController(text: widget.initial);
  bool preview = false;
  @override
  void dispose() {
    controller.dispose();
    super.dispose();
  }

  void insert(String prefix, String suffix, String hint) {
    final s = controller.selection;
    final start = s.isValid ? s.start : controller.text.length;
    final end = s.isValid ? s.end : start;
    final selected = start == end
        ? hint
        : controller.text.substring(start, end);
    final pos = start + prefix.length;
    controller.value = TextEditingValue(
      text: controller.text.replaceRange(start, end, '$prefix$selected$suffix'),
      selection: TextSelection(
        baseOffset: pos,
        extentOffset: pos + selected.length,
      ),
    );
    widget.onChanged(controller.text);
  }

  @override
  Widget build(BuildContext context) {
    Widget button(IconData icon, String label, String prefix, String suffix) =>
        IconButton(
          tooltip: label,
          onPressed: widget.busy ? null : () => insert(prefix, suffix, label),
          icon: Icon(icon),
        );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            const Expanded(child: Text('Markdown')),
            TextButton.icon(
              onPressed: () => setState(() => preview = !preview),
              icon: Icon(
                preview ? Icons.edit_outlined : Icons.visibility_outlined,
              ),
              label: Text(preview ? '编辑' : '预览'),
            ),
          ],
        ),
        if (preview)
          MarkdownBody(
            data: controller.text.trim().isEmpty ? '还没有正文' : controller.text,
            imageBuilder: (_, _, alt) => Text('[图片 · ${alt ?? "预览不加载外部资源"}]'),
          )
        else ...[
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                button(Icons.format_bold, '粗体', '**', '**'),
                button(Icons.format_italic, '斜体', '*', '*'),
                button(Icons.title, '标题', '## ', ''),
                button(Icons.format_quote, '引用', '> ', ''),
                button(Icons.format_list_bulleted, '列表', '- ', ''),
                button(Icons.code, '代码', '`', '`'),
                button(Icons.link, '链接', '[', '](https://)'),
                button(
                  Icons.add_photo_alternate_outlined,
                  '图片链接',
                  '![图片](',
                  ')',
                ),
              ],
            ),
          ),
          TextFormField(
            controller: controller,
            readOnly: widget.busy,
            minLines: 4,
            maxLines: 8,
            onChanged: widget.onChanged,
            decoration: const InputDecoration(
              labelText: '正文',
              border: OutlineInputBorder(),
            ),
          ),
        ],
      ],
    );
  }
}
