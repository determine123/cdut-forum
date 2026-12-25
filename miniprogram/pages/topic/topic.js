const api = require('../../utils/api');
const { formatRelative } = require('../../utils/format');

Page({
  data: {
    topic: null,
    posts: [],
    loading: true,
  },

  onLoad(options) {
    const id = Number(options && options.id);
    if (!id) {
      this.setData({ loading: false });
      return;
    }
    Promise.all([api.getCategories(), api.getThread(id)]).then(([cats, thread]) => {
      if (!thread) {
        this.setData({ loading: false, topic: null });
        return;
      }
      const cat = cats.find((c) => c.id === thread.category_id) || null;
      const posts = ((thread.post_stream && thread.post_stream.posts) || []).map((p) => Object.assign({}, p, {
        relativeTime: formatRelative(p.created_at),
        body: p.cooked || p.raw || '',
      }));
      this.setData({
        loading: false,
        topic: Object.assign({}, thread, {
          categoryName: cat ? cat.name : '',
          categoryColor: cat ? cat.color : '#0E6F6B',
        }),
        posts,
      });
    });
  },
});
