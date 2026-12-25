const config = require('./config');
const mock = require('./mock');

function getBase() {
  return String(config.API_BASE || '').replace(/\/+$/, '');
}

function request(path, options) {
  const opts = options || {};
  const base = getBase();
  if (!base) {
    return Promise.reject(new Error('OFFLINE_DEMO'));
  }
  const app = getApp();
  const header = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  if (app && app.globalData && app.globalData.session && app.globalData.session.token) {
    header['X-Session-Token'] = app.globalData.session.token;
  }
  return new Promise((resolve, reject) => {
    wx.request({
      url: base + path,
      method: opts.method || 'GET',
      data: opts.data,
      header,
      timeout: 8000,
      success(res) {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(res.data || {});
        } else {
          const msg = (res.data && res.data.error) || `请求失败（HTTP ${res.statusCode}）`;
          reject(new Error(msg));
        }
      },
      fail(err) {
        reject(new Error((err && err.errMsg) || '网络请求失败'));
      },
    });
  });
}

function setDemo(flag) {
  const app = getApp();
  if (app && app.globalData) app.globalData.demoMode = flag;
}

function getCategories() {
  return request('/categories.json')
    .then((res) => {
      setDemo(false);
      return (res.category_list && res.category_list.categories) || [];
    })
    .catch(() => {
      setDemo(true);
      return mock.CATEGORIES;
    });
}

function getTopics(params) {
  const p = params || {};
  const q = String(p.query || '').trim();
  const cid = p.categoryId;
  let path = '/latest.json';
  if (q) path = `/search.json?q=${encodeURIComponent(q)}`;
  else if (cid) path = `/c/${cid}/l/latest.json`;

  return request(path)
    .then((res) => {
      setDemo(false);
      if (q) return res.topics || [];
      return (res.topic_list && res.topic_list.topics) || [];
    })
    .catch(() => {
      setDemo(true);
      const lower = q.toLowerCase();
      return mock.TOPICS.filter((t) => {
        if (cid && t.category_id !== cid) return false;
        if (!lower) return true;
        return t.title.toLowerCase().indexOf(lower) !== -1
          || (t.excerpt || '').toLowerCase().indexOf(lower) !== -1
          || (t.tags || []).some((tag) => tag.toLowerCase().indexOf(lower) !== -1);
      });
    });
}

function getThread(topicId) {
  const id = Number(topicId);
  return request(`/t/${id}.json`)
    .then((res) => {
      setDemo(false);
      return res;
    })
    .catch(() => {
      setDemo(true);
      const topic = mock.TOPICS.find((t) => t.id === id);
      if (!topic) return null;
      return Object.assign({}, topic, { post_stream: { posts: mock.POSTS[id] || [] } });
    });
}

function getNotifications() {
  return request('/notifications.json?recent=true')
    .then((res) => {
      setDemo(false);
      return res.notifications || [];
    })
    .catch(() => {
      setDemo(true);
      return mock.NOTIFICATIONS;
    });
}

function requestEmailCode(email) {
  return request('/auth/email/request', { method: 'POST', data: { email } });
}

function verifyEmailCode(email, code) {
  return request('/auth/email/verify', { method: 'POST', data: { email, code } });
}

function verifyInvite(code) {
  return request('/auth/invite/verify', { method: 'POST', data: { code } });
}

module.exports = {
  isConfigured: () => Boolean(getBase()),
  getCategories,
  getTopics,
  getThread,
  getNotifications,
  requestEmailCode,
  verifyEmailCode,
  verifyInvite,
};
