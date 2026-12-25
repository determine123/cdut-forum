const api = require('../../utils/api');
const { formatRelative } = require('../../utils/format');

Page({
  data: {
    categories: [],
    topics: [],
    categoryId: null,
    query: '',
    loading: true,
    demoMode: true,
  },

  onLoad() {
    this.loadData();
  },

  onShow() {
    const app = getApp();
    if (app.globalData.pendingCategoryId !== null && app.globalData.pendingCategoryId !== undefined) {
      const cid = app.globalData.pendingCategoryId === 0 ? null : app.globalData.pendingCategoryId;
      app.globalData.pendingCategoryId = null;
      this.setData({ categoryId: cid, query: '' }, () => this.loadTopics());
    }
  },

  onPullDownRefresh() {
    this.loadData().finally(() => wx.stopPullDownRefresh());
  },

  loadData() {
    this.setData({ loading: true });
    return api.getCategories().then((cats) => {
      this._catMap = {};
      cats.forEach((c) => { this._catMap[c.id] = c; });
      this.setData({ categories: cats });
      return this.loadTopics();
    });
  },

  loadTopics() {
    this.setData({ loading: true });
    return api.getTopics({
      categoryId: this.data.categoryId,
      query: this.data.query,
    }).then((list) => {
      const app = getApp();
      const catMap = this._catMap || {};
      const topics = list.map((t) => {
        const cat = catMap[t.category_id] || null;
        return Object.assign({}, t, {
          categoryName: cat ? cat.name : '',
          categoryColor: cat ? cat.color : '#0E6F6B',
          relativeTime: formatRelative(t.last_posted_at || t.created_at),
        });
      });
      this.setData({
        topics,
        loading: false,
        demoMode: Boolean(app.globalData.demoMode),
      });
    });
  },

  onSelectCategory(e) {
    const raw = e.currentTarget.dataset.id;
    const cid = raw === '' || raw === undefined ? null : Number(raw);
    this.setData({ categoryId: cid, query: '' }, () => this.loadTopics());
  },

  onSearchInput(e) {
    this.setData({ query: e.detail.value });
  },

  onSearchConfirm() {
    this.loadTopics();
  },

  onSearchClear() {
    this.setData({ query: '' }, () => this.loadTopics());
  },

  onOpenTopic(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/topic/topic?id=${id}` });
  },
});
