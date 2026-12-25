// 离线演示数据（仅在未配置 API_BASE 或开发环境预览时使用，与 server/server.mjs 字段同构）
const CATEGORIES = [
  { id: 1, name: '校园生活', slug: 'campus-life', description: '食堂、宿舍、图书馆与那些说不完的成理日常', color: '#B42318', topic_count: 42 },
  { id: 2, name: '地学与自然', slug: 'geo-nature', description: '马门溪龙、地质锤、成都自然博物馆', color: '#1F6B4A', topic_count: 28 },
  { id: 3, name: '科研与竞赛', slug: 'research', description: '大创、ACM、数学建模与实验室日常', color: '#2563EB', topic_count: 35 },
  { id: 4, name: '社团与活动', slug: 'clubs', description: '社团招新、校园活动与志愿招募', color: '#7C3AED', topic_count: 19 },
  { id: 5, name: '求职与升学', slug: 'career', description: '实习、保研、考研与学长学姐经验帖', color: '#0F766E', topic_count: 31 },
  { id: 6, name: '吐槽树洞', slug: 'tree-hole', description: '匿名说说心里话，保持友善与善意', color: '#9A3412', topic_count: 24 },
];

const TOPICS = [
  { id: 101, title: '成理 70 周年校庆有什么你想去的活动？', category_id: 1, last_poster_username: '砚湖-4821', created_at: '2026-12-24T09:30:00Z', last_posted_at: '2026-12-25T08:12:00Z', reply_count: 12, views: 486, like_count: 38, pinned: true, tags: ['校庆', '活动'], excerpt: '七秩风华，攀登致远。校庆周的活动安排出来了，大家最期待哪一场？' },
  { id: 102, title: '成都自然博物馆的合川马门溪龙，第一次去看真的震撼', category_id: 2, last_poster_username: '地质锤-1024', created_at: '2026-12-23T14:05:00Z', last_posted_at: '2026-12-24T21:40:00Z', reply_count: 8, views: 312, like_count: 45, pinned: false, tags: ['博物馆', '恐龙'], excerpt: '世界上知名度最高的中国恐龙就在我们学校，周末带同学去了自然博物馆。' },
  { id: 103, title: '数学建模国赛组队，缺一个会写论文的同学', category_id: 3, last_poster_username: '砚湖-2087', created_at: '2026-12-22T10:20:00Z', last_posted_at: '2026-12-24T18:02:00Z', reply_count: 15, views: 254, like_count: 12, pinned: false, tags: ['竞赛', '组队'], excerpt: '队里已有两个编程方向，想找一位擅长论文写作和排版的同学。' },
  { id: 105, title: '树洞：期末周压力好大，有人一起自习吗', category_id: 6, last_poster_username: '砚湖-5510', created_at: '2026-12-24T20:45:00Z', last_posted_at: '2026-12-25T07:50:00Z', reply_count: 4, views: 162, like_count: 27, pinned: false, tags: ['树洞'], excerpt: '期末周真的顶不住，有没有一起在图书馆四楼自习的伙伴。' },
];

const POSTS = {
  101: [
    { id: 201, post_number: 1, username: '砚湖-4821', created_at: '2026-12-24T09:30:00Z', cooked: '校庆周活动安排出来了，最想去看校史馆开馆和新书发布会。\n\n大家都准备参加哪些？', like_count: 18 },
    { id: 202, post_number: 2, username: '地质锤-1024', created_at: '2026-12-24T10:15:00Z', cooked: '想看《成都理工大学校史资料汇编》新书发布会，主要是想看看老照片。', like_count: 7 },
  ],
  102: [
    { id: 211, post_number: 1, username: '地质锤-1024', created_at: '2026-12-23T14:05:00Z', cooked: '周末带同学去了成都自然博物馆，镇馆之宝就是合川马门溪龙化石，真的震撼。', like_count: 30 },
  ],
};

const NOTIFICATIONS = [
  { id: 301, notification_type: 2, topic_id: 101, data: { display_username: '地质锤-1024', original_post_excerpt: '回复了你的话题' }, created_at: '2026-12-25T08:12:00Z', read: false },
  { id: 303, notification_type: 7, topic_id: 0, data: { display_username: '系统', original_post_excerpt: '欢迎来到成理校内论坛，请先阅读社区规则与隐私政策。' }, created_at: '2026-12-24T09:00:00Z', read: false },
];

module.exports = { CATEGORIES, TOPICS, POSTS, NOTIFICATIONS };
