const api = require('../../utils/api');

Page({
  data: {
    categories: [],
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
    return api.getCategories().then((categories) => {
      this.setData({ categories, loading: false });
    });
  },

  onPickCategory(e) {
    const id = Number(e.currentTarget.dataset.id);
    getApp().globalData.pendingCategoryId = id;
    wx.switchTab({ url: '/pages/feed/feed' });
  },
});
