const api = require('../../utils/api');
const { formatRelative } = require('../../utils/format');

const TYPE_MAP = { 1: '点赞', 2: '回复', 3: '提及', 7: '系统通知' };

Page({
  data: {
    items: [],
    loading: true,
  },

  onLoad() {
    this.load();
  },

  onPullDownRefresh() {
    this.load().finally(() => wx.stopPullDownRefresh());
  },

  load() {
    this.setData({ loading: true });
    return api.getNotifications().then((list) => {
      const items = list.map((n) => {
        const d = n.data || {};
        return {
          id: n.id,
          topicId: n.topic_id || 0,
          read: Boolean(n.read),
          title: `${d.display_username || '系统'} · ${TYPE_MAP[n.notification_type] || '通知'}`,
          excerpt: d.original_post_excerpt || d.topic_title || '有新动态',
          relativeTime: formatRelative(n.created_at),
        };
      });
      this.setData({ items, loading: false });
    });
  },

  onTapItem(e) {
    const topicId = Number(e.currentTarget.dataset.topicId);
    if (topicId > 0) {
      wx.navigateTo({ url: `/pages/topic/topic?id=${topicId}` });
    }
  },
});
