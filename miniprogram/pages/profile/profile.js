const api = require('../../utils/api');
const config = require('../../utils/config');

Page({
  data: {
    session: null,
    avatarChar: '龙',
    demoMode: true,
    apiBase: '',
  },

  onShow() {
    const app = getApp();
    const session = app.globalData.session;
    this.setData({
      session,
      avatarChar: session && session.anonymousName ? session.anonymousName.slice(0, 1) : '龙',
      demoMode: !api.isConfigured() || Boolean(app.globalData.demoMode),
      apiBase: config.API_BASE || '离线演示（未配置 HTTPS 域名）',
    });
  },

  onLogin() {
    wx.navigateTo({ url: '/pages/login/login' });
  },

  onLogout() {
    getApp().setSession(null);
    this.setData({ session: null, avatarChar: '龙' });
    wx.showToast({ title: '已退出登录', icon: 'none' });
  },

  onRules() {
    wx.showModal({
      title: '社区规则与隐私说明',
      content: '仅限成理在读学生、校友与教职工使用。本小程序绝不收集砚湖易办/统一身份认证密码；对外仅显示匿名号；吉祥物「龙小砚」为自创形象。正式版上线前需完成 UGC 审核与举报机制接入。',
      showCancel: false,
    });
  },

  onReport() {
    wx.showModal({
      title: '举报与反馈（预留）',
      content: '当前为联调只读版，后端接入举报与内容安全接口（含微信 msgSecCheck）后将在此开放提交入口。',
      showCancel: false,
    });
  },
});
