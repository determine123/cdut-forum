const config = require('./utils/config');

const SESSION_KEY = 'cdut_mp_session';

App({
  globalData: {
    apiBase: config.API_BASE,
    pendingCategoryId: null,
    session: null,
    demoMode: !config.API_BASE,
  },

  onLaunch() {
    try {
      const saved = wx.getStorageSync(SESSION_KEY);
      if (saved && saved.token && saved.anonymousName) {
        this.globalData.session = {
          token: saved.token,
          anonymousName: saved.anonymousName,
        };
      }
    } catch (_) {}
  },

  setSession(session) {
    this.globalData.session = session || null;
    try {
      if (session) wx.setStorageSync(SESSION_KEY, session);
      else wx.removeStorageSync(SESSION_KEY);
    } catch (_) {}
  },
});
