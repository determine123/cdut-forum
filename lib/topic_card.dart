import 'package:flutter/material.dart';

import 'forum_media.dart';
import 'models.dart';

String previewText(String raw) =>
    withoutForumImages(raw)
        .replaceAll(RegExp(r'<br\s*/?>|</p>', caseSensitive: false), '\n')
        .replaceAll(RegExp(r'<[^>]+>'), '')
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>')
        .replaceAll('&amp;', '&')
        .trim();

class TopicCard extends StatelessWidget {
  const TopicCard({
    super.key,
    required this.topic,
    required this.category,
    required this.onTap,
    required this.onSave,
    required this.saved,
    required this.onTag,
    required this.compact,
    required this.read,
    this.baseUrl,
  });
  final ForumTopic topic;
  final ForumCategory category;
  final VoidCallback onTap, onSave;
  final ValueChanged<String> onTag;
  final bool compact, saved, read;
  final String? baseUrl;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final accent = Color(category.color);
    final muted = TextStyle(fontSize: 12, color: cs.onSurfaceVariant);
    final summary = previewText(topic.excerpt);
    final photos = forumImages(topic.excerpt, baseUrl: baseUrl);
    Widget stat(IconData icon, int value) => Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 15, color: cs.onSurfaceVariant),
        const SizedBox(width: 4),
        Text('$value', style: muted),
      ],
    );
    return Card(
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(15, 2, 12, 13),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  if (topic.isPinned) ...[
                    Icon(
                      Icons.push_pin_rounded,
                      size: 16,
                      color: cs.secondary,
                      semanticLabel: '置顶',
                    ),
                    const SizedBox(width: 6),
                  ],
                  Container(
                    width: 8,
                    height: 8,
                    decoration: BoxDecoration(
                      color: accent,
                      shape: BoxShape.circle,
                    ),
                  ),
                  const SizedBox(width: 6),
                  Flexible(
                    child: Text(
                      category.name,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: cs.primary,
                        fontWeight: FontWeight.w700,
                        fontSize: 13,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Text(formatRelative(topic.lastPostedAt), style: muted),
                  if (topic.isLocked) const Icon(Icons.lock_outline, size: 14),
                  const Spacer(),
                  IconButton(
                    tooltip: saved ? '取消收藏' : '收藏话题',
                    onPressed: onSave,
                    iconSize: 20,
                    color: saved ? cs.primary : cs.outline,
                    icon: Icon(saved ? Icons.bookmark : Icons.bookmark_border),
                  ),
                ],
              ),
              Text(
                topic.title,
                maxLines: compact ? 2 : 3,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: read ? cs.onSurfaceVariant : cs.onSurface,
                  fontSize: compact ? 16 : 18,
                  fontWeight: FontWeight.w700,
                  height: 1.4,
                ),
              ),
              if (!compact) ...[
                if (summary.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Text(
                      summary,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: cs.onSurfaceVariant,
                        fontSize: 14,
                        height: 1.55,
                      ),
                    ),
                  ),
                if (photos.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 10),
                    child: ForumMedia(
                      images: photos,
                      baseUrl: baseUrl,
                      compact: true,
                    ),
                  ),
                if (topic.tags.isNotEmpty)
                  Wrap(
                    spacing: 12,
                    children: [
                      for (final tag in topic.tags.take(3))
                        InkWell(
                          onTap: () => onTag(tag),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(vertical: 9),
                            child: Text(
                              '#$tag',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(fontSize: 13, color: cs.primary),
                            ),
                          ),
                        ),
                    ],
                  ),
              ],
              const SizedBox(height: 7),
              Wrap(
                spacing: 12,
                runSpacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Text(topic.author.anonymousName, style: muted),
                  if (!compact && topic.author.badge != null)
                    Text(topic.author.badge!, style: muted),
                  stat(Icons.chat_bubble_outline, topic.replyCount),
                  stat(Icons.favorite_border, topic.likeCount),
                  if (!compact)
                    stat(Icons.visibility_outlined, topic.viewCount),
                  if (read) Text('已读', style: muted),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
