import 'package:flutter/material.dart';

/// Keep a jump destination at offset zero, even for posts of unknown height.
/// Earlier floors are built lazily above that point.
class ReadingView extends StatefulWidget {
  const ReadingView({
    super.key,
    required this.header,
    required this.floors,
    required this.buildFloor,
    required this.anchor,
    required this.onTop,
    required this.onRefresh,
  });
  final Widget header;
  final List<int> floors;
  final Widget Function(int index) buildFloor;
  final int? anchor;
  final VoidCallback onTop;
  final Future<void> Function() onRefresh;

  @override
  State<ReadingView> createState() => _ReadingViewState();
}

class _ReadingViewState extends State<ReadingView> {
  final scroller = ScrollController(keepScrollOffset: false);
  final progress = ValueNotifier<double>(0);
  final showTop = ValueNotifier<bool>(false);

  @override
  void dispose() {
    scroller.dispose();
    progress.dispose();
    showTop.dispose();
    super.dispose();
  }

  void track(ScrollMetrics metrics) {
    final span = metrics.maxScrollExtent - metrics.minScrollExtent;
    final offset = metrics.pixels - metrics.minScrollExtent;
    final value = span > 0 ? (offset / span).clamp(0.0, 1.0) : 0.0;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      progress.value = value;
      showTop.value = offset > metrics.viewportDimension * .65;
    });
  }

  @override
  Widget build(BuildContext context) {
    final split = widget.anchor == null
        ? 0
        : widget.floors.indexOf(widget.anchor!) + 1;
    const center = ValueKey('start');
    Widget item(int i) => i == 0 ? widget.header : widget.buildFloor(i - 1);
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 840),
        child: Stack(
          children: [
            NotificationListener<ScrollMetricsNotification>(
              onNotification: (n) {
                if (n.depth == 0) track(n.metrics);
                return false;
              },
              child: NotificationListener<ScrollUpdateNotification>(
                onNotification: (n) {
                  if (n.depth == 0) track(n.metrics);
                  return false;
                },
                child: RefreshIndicator(
                  onRefresh: widget.onRefresh,
                  child: CustomScrollView(
                    controller: scroller,
                    center: center,
                    physics: const AlwaysScrollableScrollPhysics(),
                    slivers: [
                      if (split > 0)
                        SliverList.builder(
                          itemCount: split,
                          itemBuilder: (_, i) => item(split - 1 - i),
                        ),
                      SliverList.builder(
                        key: center,
                        itemCount: widget.floors.length + 1 - split,
                        itemBuilder: (_, i) => item(i + split),
                      ),
                      const SliverToBoxAdapter(child: SizedBox(height: 80)),
                    ],
                  ),
                ),
              ),
            ),
            ValueListenableBuilder<double>(
              valueListenable: progress,
              builder: (_, v, _) => v == 0
                  ? const SizedBox.shrink()
                  : LinearProgressIndicator(value: v, minHeight: 3),
            ),
            Positioned(
              right: 18,
              bottom: 20,
              child: ValueListenableBuilder<bool>(
                valueListenable: showTop,
                builder: (_, visible, _) => !visible && split == 0
                    ? const SizedBox.shrink()
                    : FloatingActionButton.small(
                        heroTag: null,
                        tooltip: '回到顶部',
                        onPressed: split == 0
                            ? () => scroller.animateTo(
                                0,
                                duration: const Duration(milliseconds: 300),
                                curve: Curves.easeOut,
                              )
                            : widget.onTop,
                        child: const Icon(Icons.vertical_align_top_rounded),
                      ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
