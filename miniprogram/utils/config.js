// 后端配置：
// - 留空（''）时进入离线演示模式，方便在微信开发者工具中直接预览全部页面。
// - 联调/上线时填入已备案的 HTTPS 域名，例如：'https://bbs.example.org'
//   （并在微信公众平台「开发管理 → 开发设置 → 服务器域名」中配置 request 合法域名；
//    正式版小程序不支持裸 IP 或 HTTP 接口。）
module.exports = {
  API_BASE: '',
  CAMPUS_DOMAINS: ['stu.cdut.edu.cn', 'cdut.edu.cn'],
};
