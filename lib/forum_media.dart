import 'dart:async';
import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;

// Leave inline and fenced examples untouched, including any image examples.
final _token = RegExp(
  r'''```[\s\S]*?(?:```|$)|`[^`\n]*`|!\[[^\]\n]*\]\(\s*(<[^>\n]+>|(?:[^()\s<>]|\([^()\s]*\))+)(?:\s+["'][^"'\n]*["'])?\s*\)|<img\s+([^>]+)>''',
  caseSensitive: false,
);
final _src = RegExp(
  r'''(?:^|\s)src\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))''',
  caseSensitive: false,
);

String withoutForumImages(String body) => body
    .replaceAllMapped(_token, (m) => m[0]!.startsWith('`') ? m[0]! : '')
    .trim();

bool _sameOrigin(Uri url, Uri? base) =>
    base != null &&
    url.scheme == base.scheme &&
    url.host == base.host &&
    url.port == base.port;

bool _allowed(Uri url, Uri? base) =>
    url.host.isNotEmpty &&
    url.userInfo.isEmpty &&
    !url.authority.contains('@') &&
    (!_sameOrigin(url, base) ||
        RegExp(r'^/(assets|uploads|images)/').hasMatch(url.path)) &&
    (url.scheme == 'https' || (url.scheme == 'http' && _sameOrigin(url, base)));

List<Uri> forumImages(String body, {String? baseUrl}) {
  final base = Uri.tryParse(baseUrl ?? '');
  final images = <Uri>{};
  for (final m in _token.allMatches(body)) {
    final attr = m[2] == null ? null : _src.firstMatch(m[2]!);
    var raw = m[1] ?? attr?[1] ?? attr?[2] ?? attr?[3];
    if (raw == null) continue;
    if (raw.startsWith('<') && raw.endsWith('>')) {
      raw = raw.substring(1, raw.length - 1);
    }
    raw = raw.replaceAll('&amp;', '&');
    if (!RegExp(r'^(?:https://|/(?!/))', caseSensitive: false).hasMatch(raw) ||
        raw.contains(RegExp(r'[\\\x00-\x1f]'))) {
      continue;
    }
    var url = Uri.tryParse(raw);
    if (url == null) continue;
    if (raw.startsWith('/') && base != null) url = base.resolveUri(url);
    if (_allowed(url, base)) images.add(url.removeFragment());
  }
  return images.toList(growable: false);
}

class ForumMedia extends StatelessWidget {
  const ForumMedia({
    super.key,
    required this.images,
    this.baseUrl,
    this.compact = false,
  });
  final List<Uri> images;
  final String? baseUrl;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    if (images.isEmpty) return const SizedBox.shrink();
    final n = math.min(compact ? 2 : 3, images.length);
    return SizedBox(
      height: compact
          ? 96
          : n == 1
          ? 218
          : 128,
      child: Row(
        children: [
          for (var i = 0; i < n; i++) ...[
            if (i > 0) const SizedBox(width: 6),
            Expanded(
              child: ClipRRect(
                borderRadius: BorderRadius.circular(14),
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    _Photo(
                      key: ValueKey((images[i], baseUrl)),
                      uri: images[i],
                      baseUrl: baseUrl,
                      open: (bytes) => showForumGallery(
                        context,
                        images,
                        index: i,
                        baseUrl: baseUrl,
                        initialBytes: bytes,
                      ),
                    ),
                    if (i == n - 1 && images.length > n)
                      Positioned(
                        right: 5,
                        top: 5,
                        child: GestureDetector(
                          onTap: () => showForumGallery(
                            context,
                            images,
                            index: n,
                            baseUrl: baseUrl,
                          ),
                          child: DecoratedBox(
                            decoration: BoxDecoration(
                              color: Colors.black54,
                              borderRadius: BorderRadius.circular(16),
                            ),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 8,
                                vertical: 2,
                              ),
                              child: Text(
                                '+${images.length - n}',
                                style: const TextStyle(color: Colors.white),
                              ),
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

// A separate, unauthenticated HTTP client per image. Never allow a redirect to
// silently contact another host or change transport security.
Future<Uint8List> _download(http.Client client, Uri uri, Uri? base) async {
  const limit = 12 * 1024 * 1024;
  var current = uri;
  for (var redirect = 0; redirect <= 3; redirect++) {
    final request = http.Request('GET', current)..followRedirects = false;
    final response = await client.send(request);
    final location = response.headers['location'];
    if (response.isRedirect && location != null) {
      await response.stream.listen(null).cancel();
      current = current.resolve(location);
      if (!_sameOrigin(current, uri) || !_allowed(current, base)) break;
      continue;
    }
    if (response.statusCode != 200 || (response.contentLength ?? 0) > limit) {
      break;
    }
    final bytes = BytesBuilder(copy: false);
    await for (final chunk in response.stream) {
      if (bytes.length + chunk.length > limit) throw const FormatException();
      bytes.add(chunk);
    }
    return bytes.takeBytes();
  }
  throw const FormatException();
}

class _Photo extends StatefulWidget {
  const _Photo({
    super.key,
    required this.uri,
    required this.baseUrl,
    this.open,
    this.initialBytes,
  });
  final Uri uri;
  final String? baseUrl;
  final ValueChanged<Uint8List>? open;
  final Uint8List? initialBytes;

  @override
  State<_Photo> createState() => _PhotoState();
}

class _PhotoState extends State<_Photo> {
  http.Client? client;
  Uint8List? data;
  int? width, height;
  bool failed = false, loading = false;

  @override
  void initState() {
    super.initState();
    if (widget.initialBytes != null ||
        _sameOrigin(widget.uri, Uri.tryParse(widget.baseUrl ?? ''))) {
      load(widget.initialBytes);
    }
  }

  @override
  void dispose() {
    client?.close();
    super.dispose();
  }

  Future<void> load([Uint8List? existing]) async {
    if (loading) return;
    setState(() {
      loading = true;
      failed = false;
      data = null;
    });
    try {
      if (!_allowed(widget.uri, Uri.tryParse(widget.baseUrl ?? ''))) {
        throw const FormatException();
      }
      final bytes =
          existing ??
          await _download(
            client = http.Client(),
            widget.uri,
            Uri.tryParse(widget.baseUrl ?? ''),
          ).timeout(const Duration(seconds: 15));
      if (!mounted) return;
      final buffer = await ui.ImmutableBuffer.fromUint8List(bytes);
      try {
        final info = await ui.ImageDescriptor.encoded(buffer);
        try {
          final longest = math.max(info.width, info.height);
          final target = widget.open == null ? 2560 : 720;
          if (info.height * info.width > 64000000) {
            throw const FormatException();
          }
          final ratio = math.min(1.0, target / longest);
          width = math.max(1, (info.width * ratio).round());
          height = math.max(1, (info.height * ratio).round());
        } finally {
          info.dispose();
        }
      } finally {
        buffer.dispose();
      }
      data = bytes;
    } catch (_) {
      failed = true;
    } finally {
      client?.close();
      client = null;
      if (mounted) {
        setState(() {
          loading = false;
        });
      }
    }
  }

  Widget action(bool error) {
    final label = error ? '加载失败，重试' : '点开外图';
    return Material(
      color: Theme.of(context).colorScheme.surfaceContainerHigh,
      child: InkWell(
        onTap: () => load(),
        child: Center(
          child: FittedBox(
            fit: BoxFit.scaleDown,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(error ? Icons.refresh : Icons.image_outlined),
                Text(label, maxLines: 1, overflow: TextOverflow.ellipsis),
                if (!error)
                  Text(
                    widget.uri.host,
                    style: Theme.of(context).textTheme.labelSmall,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final bytes = data;
    if (loading) {
      return const Center(child: CircularProgressIndicator.adaptive());
    }
    if (bytes == null) return action(failed);
    final preview = widget.open != null;
    final image = Image.memory(
      bytes,
      cacheWidth: width,
      cacheHeight: height,
      fit: preview ? BoxFit.cover : BoxFit.contain,
      semanticLabel: preview ? '查看大图' : '图片',
      errorBuilder: (_, _, _) => action(true),
    );
    if (!preview) return image;
    return GestureDetector(onTap: () => widget.open!(bytes), child: image);
  }
}

Future<void> showForumGallery(
  BuildContext context,
  List<Uri> images, {
  int index = 0,
  String? baseUrl,
  Uint8List? initialBytes,
}) async {
  if (images.isEmpty || index < 0 || index >= images.length) return;
  await Navigator.of(context).push<void>(
    MaterialPageRoute(
      fullscreenDialog: true,
      builder: (_) => _Gallery(
        images: images,
        index: index,
        baseUrl: baseUrl,
        initialBytes: initialBytes,
      ),
    ),
  );
}

class _Gallery extends StatefulWidget {
  const _Gallery({
    required this.images,
    required this.index,
    this.baseUrl,
    this.initialBytes,
  });
  final List<Uri> images;
  final int index;
  final String? baseUrl;
  final Uint8List? initialBytes;
  @override
  State<_Gallery> createState() => _GalleryState();
}

class _GalleryState extends State<_Gallery> {
  late int current = widget.index;
  late final pages = PageController(initialPage: current);
  bool zoomed = false;
  @override
  void dispose() {
    pages.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final count = widget.images.length;
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        leading: const CloseButton(),
        title: Text('${current + 1} / $count'),
        centerTitle: true,
      ),
      body: PageView.builder(
        controller: pages,
        physics: zoomed ? const NeverScrollableScrollPhysics() : null,
        onPageChanged: (page) => setState(() {
          current = page;
          zoomed = false;
        }),
        itemCount: count,
        itemBuilder: (_, i) => _Zoom(
          changed: (active) {
            if (i == current && zoomed != active) {
              setState(() => zoomed = active);
            }
          },
          child: _Photo(
            uri: widget.images[i],
            baseUrl: widget.baseUrl,
            initialBytes: widget.index == i ? widget.initialBytes : null,
          ),
        ),
      ),
      bottomNavigationBar: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 16),
          child: Text(
            zoomed ? '双击还原' : '双击或捏合缩放${count > 1 ? " · 左右滑动切换" : ""}',
            textAlign: TextAlign.center,
            style: const TextStyle(color: Colors.white70),
          ),
        ),
      ),
    );
  }
}

class _Zoom extends StatefulWidget {
  const _Zoom({required this.child, required this.changed});
  final Widget child;
  final ValueChanged<bool> changed;
  @override
  State<_Zoom> createState() => _ZoomState();
}

class _ZoomState extends State<_Zoom> {
  final transform = TransformationController();
  Offset tap = Offset.zero;
  bool enlarged = false;
  @override
  void initState() {
    super.initState();
    transform.addListener(update);
  }

  void update() {
    final active = transform.value.getMaxScaleOnAxis() > 1.001;
    if (active != enlarged) {
      setState(() => enlarged = active);
      widget.changed(active);
    }
  }

  @override
  void dispose() {
    transform.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => GestureDetector(
    onDoubleTapDown: (d) => tap = d.localPosition,
    onDoubleTap: () {
      transform.value = enlarged
          ? Matrix4.identity()
          : (Matrix4.identity()
              ..translateByDouble(-tap.dx * 1.5, -tap.dy * 1.5, 0, 1)
              ..scaleByDouble(2.5, 2.5, 1, 1));
    },
    child: InteractiveViewer(
      transformationController: transform,
      minScale: 1,
      maxScale: 5,
      panEnabled: enlarged,
      child: widget.child,
    ),
  );
}
