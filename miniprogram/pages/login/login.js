const api = require('../../utils/api');
const { isCampusEmail } = require('../../utils/format');

Page({
  data: {
    email: '',
    code: '',
    inviteCode: '',
    emailMsg: '',
    inviteMsg: '',
    sending: false,
    verifying: false,
    submittingInvite: false,
    configured: false,
  },

  onLoad() {
    this.setData({ configured: api.isConfigured() });
  },

  onEmailInput(e) { this.setData({ email: e.detail.value }); },
  onCodeInput(e) { this.setData({ code: e.detail.value }); },
  onInviteInput(e) { this.setData({ inviteCode: e.detail.value }); },

  onSendCode() {
    const email = String(this.data.email || '').trim();
    if (!isCampusEmail(email)) {
      this.setData({ emailMsg: '仅支持 @stu.cdut.edu.cn / @cdut.edu.cn 校园邮箱' });
      return;
    }
    if (!api.isConfigured()) {
      this.setData({ emailMsg: '当前未配置 HTTPS 域名（离线演示模式无法发信）' });
      return;
    }
    this.setData({ sending: true, emailMsg: '' });
    api.requestEmailCode(email)
      .then(() => {
        this.setData({ emailMsg: '验证码已生成（联调期在服务端日志查看，10 分钟内有效）' });
      })
      .catch((err) => {
        this.setData({ emailMsg: err.message });
      })
      .finally(() => {
        this.setData({ sending: false });
      });
  },

  onVerifyEmail() {
    const email = String(this.data.email || '').trim();
    const code = String(this.data.code || '').trim();
    if (!isCampusEmail(email)) {
      this.setData({ emailMsg: '仅支持校园邮箱' });
      return;
    }
    if (code.length < 4) {
      this.setData({ emailMsg: '请输入收到的验证码' });
      return;
    }
    if (!api.isConfigured()) {
      this.setData({ emailMsg: '离线演示模式需配置 API_BASE 后校验' });
      return;
    }
    this.setData({ verifying: true, emailMsg: '' });
    api.verifyEmailCode(email, code)
      .then((res) => {
        getApp().setSession({ token: res.token, anonymousName: res.anonymousName });
        wx.showToast({ title: `欢迎 ${res.anonymousName}`, icon: 'none' });
        setTimeout(() => wx.navigateBack(), 400);
      })
      .catch((err) => {
        this.setData({ emailMsg: err.message });
      })
      .finally(() => {
        this.setData({ verifying: false });
      });
  },

  onVerifyInvite() {
    const code = String(this.data.inviteCode || '').trim();
    if (!code) {
      this.setData({ inviteMsg: '请输入邀请码' });
      return;
    }
    if (!api.isConfigured()) {
      this.setData({ inviteMsg: '离线演示模式需配置 API_BASE 后校验' });
      return;
    }
    this.setData({ submittingInvite: true, inviteMsg: '' });
    api.verifyInvite(code)
      .then((res) => {
        getApp().setSession({ token: res.token, anonymousName: res.anonymousName });
        wx.showToast({ title: `欢迎 ${res.anonymousName}`, icon: 'none' });
        setTimeout(() => wx.navigateBack(), 400);
      })
      .catch((err) => {
        this.setData({ inviteMsg: err.message });
      })
      .finally(() => {
        this.setData({ submittingInvite: false });
      });
  },
});
