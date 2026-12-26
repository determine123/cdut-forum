// 成理校内论坛 · 合规校园工具箱（纯本地计算/存储，绝不收集统一认证密码或上传成绩）
// 包含：① 本地个人课表 + 模拟选课防冲突 + 导出 .ics 日历；② 本地 GPA 绩点计算器；③ 多角色官方入口导航

const SCHEDULE_KEY = 'cdut-tools-schedule-v1';
const TERM_START_KEY = 'cdut-tools-term-start-v1';
const GPA_KEY = 'cdut-tools-gpa-v1';

const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const SLOT_TIMES = {
  1: ['08:10', '08:55'],
  2: ['09:05', '09:50'],
  3: ['10:15', '11:00'],
  4: ['11:10', '11:55'],
  5: ['14:30', '15:15'],
  6: ['15:25', '16:10'],
  7: ['16:25', '17:10'],
  8: ['17:20', '18:05'],
  9: ['19:10', '19:55'],
  10: ['20:05', '20:50'],
  11: ['21:00', '21:45'],
};

const OFFICIAL_LINKS = {
  undergrad: [
    { name: '砚湖易办（综合办事大厅）', desc: '学校官方综合服务与一网通办入口', url: 'https://bsdt.cdut.edu.cn' },
    { name: '统一身份认证（官方 CAS）', desc: '请仅在此官方域名输入学校密码', url: 'https://cas.paas.cdut.edu.cn' },
    { name: '成都理工大学教务处', desc: '官方课表、成绩查询、正式选课与校历公告', url: 'https://aao.cdut.edu.cn' },
    { name: '成都理工大学图书馆', desc: '馆藏检索、电子资源与座位预约', url: 'https://lib.cdut.edu.cn' },
    { name: '网络与信息化处', desc: '校园网、校园邮箱与统一认证帮助手册', url: 'https://wxc.cdut.edu.cn' },
  ],
  grad: [
    { name: '成都理工大学研究生院', desc: '研究生培养方案、选课、开题与学位通知', url: 'https://gra.cdut.edu.cn' },
    { name: '砚湖易办（研究生事务）', desc: '在校证明、学籍与综合办事大厅', url: 'https://bsdt.cdut.edu.cn' },
    { name: '图书馆学术数据库', desc: 'CNKI / Web of Science / IEEE 文献检索', url: 'https://lib.cdut.edu.cn' },
    { name: '统一身份认证（官方 CAS）', desc: '官方认证入口，本站绝不代收密码', url: 'https://cas.paas.cdut.edu.cn' },
  ],
  faculty: [
    { name: '砚湖易办（教职工事务）', desc: '教职工办公、审批与校内服务', url: 'https://bsdt.cdut.edu.cn' },
    { name: '教务处（教学运行）', desc: '排课通知、成绩录入与教学日历', url: 'https://aao.cdut.edu.cn' },
    { name: '研究生院（导师与招生）', desc: '研究生招生、培养与学位管理通知', url: 'https://gra.cdut.edu.cn' },
    { name: '成都理工大学官网', desc: '学校新闻、院系与部门导航', url: 'https://www.cdut.edu.cn' },
  ],
};

const toolState = {
  subtab: 'schedule', // schedule | gpa | links
  linkRole: 'undergrad',
  gpaScale: 'cdut5', // cdut5 | std4
  pendingCourse: null,
};

export function queueCourseForPlanner(course) {
  toolState.subtab = 'schedule';
  toolState.pendingCourse = course;
}

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
}

function computeCurrentWeek(termStartStr) {
  const start = new Date(`${termStartStr}T00:00:00`);
  if (Number.isNaN(start.getTime())) return 1;
  const diffDays = Math.floor((Date.now() - start.getTime()) / 86400000);
  if (diffDays < 0) return 1;
  return Math.floor(diffDays / 7) + 1;
}

function detectConflicts(items) {
  const conflictIds = new Set();
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i];
      const b = items[j];
      if (a.day !== b.day) continue;
      const slotOverlap = a.startSlot <= b.endSlot && b.startSlot <= a.endSlot;
      const weekOverlap = a.startWeek <= b.endWeek && b.startWeek <= a.endWeek;
      if (slotOverlap && weekOverlap) {
        conflictIds.add(a.id);
        conflictIds.add(b.id);
      }
    }
  }
  return conflictIds;
}

function exportScheduleIcs(items, termStartStr) {
  const baseDate = new Date(`${termStartStr}T00:00:00`);
  if (Number.isNaN(baseDate.getTime())) return null;
  const pad = (n) => String(n).padStart(2, '0');
  const fmtDate = (d, hm) => {
    const [hh, mm] = hm.split(':');
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${hh}${mm}00`;
  };
  const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CDUT Campus Forum//Local Schedule//ZH',
    'CALSCALE:GREGORIAN',
  ];

  for (const item of items) {
    const first = new Date(baseDate.getTime());
    first.setDate(first.getDate() + (item.startWeek - 1) * 7 + (item.day - 1));
    const st = (SLOT_TIMES[item.startSlot] || ['08:10'])[0];
    const et = (SLOT_TIMES[item.endSlot] || ['09:50', '09:50'])[1];
    const count = Math.max(1, item.endWeek - item.startWeek + 1);
    lines.push(
      'BEGIN:VEVENT',
      `UID:cdut-${item.id}@local`,
      `SUMMARY:${esc(item.name)}`,
      `LOCATION:${esc(item.room || '')}`,
      `DESCRIPTION:${esc(`教师：${item.teacher || '未填'}（第 ${item.startSlot}-${item.endSlot} 节，第 ${item.startWeek}-${item.endWeek} 周）`)}`,
      `DTSTART:${fmtDate(first, st)}`,
      `DTEND:${fmtDate(first, et)}`,
      `RRULE:FREQ=WEEKLY;COUNT=${count}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

function scoreToGp(score, scale) {
  const s = Number(score);
  if (!Number.isFinite(s) || s < 60) return 0;
  if (scale === 'cdut5') {
    return Math.min(5, Math.max(1, (s - 50) / 10));
  }
  if (s >= 90) return 4.0;
  if (s >= 85) return 3.7;
  if (s >= 82) return 3.3;
  if (s >= 78) return 3.0;
  if (s >= 75) return 2.7;
  if (s >= 72) return 2.3;
  if (s >= 68) return 2.0;
  if (s >= 64) return 1.5;
  return 1.0;
}

export function renderTools(ctx) {
  const { h, view } = ctx;

  const privacyNote = h('div', { class: 'notice', style: 'margin-bottom:0;' },
    '隐私声明：本地课表与成绩绩点计算器数据全部仅保存在你当前浏览器，绝不上传服务器，也绝不收集砚湖易办或教务密码。');

  const tabs = h('div', { class: 'chips' },
    ...[
      ['schedule', '个人课表 / 模拟选课'],
      ['gpa', '成绩与绩点计算'],
      ['links', '官方直达导航（本/研/师）'],
    ].map(([id, label]) => h('button', {
      type: 'button',
      class: `chip${toolState.subtab === id ? ' active' : ''}`,
      onClick: () => { toolState.subtab = id; renderTools(ctx); },
    }, label)),
  );

  const host = h('div', { style: 'display:flex;flex-direction:column;gap:12px;' });
  if (toolState.subtab === 'gpa') renderGpaPanel(ctx, host);
  else if (toolState.subtab === 'links') renderLinksPanel(ctx, host);
  else renderSchedulePanel(ctx, host);

  view.replaceChildren(privacyNote, tabs, host);
}

function renderSchedulePanel(ctx, host) {
  const { h, showToast } = ctx;
  const items = loadJson(SCHEDULE_KEY, []);
  const termStart = loadJson(TERM_START_KEY, '2026-09-07');
  const currentWeek = computeCurrentWeek(termStart);
  const conflicts = detectConflicts(items);

  const todayIdx = ((new Date().getDay() + 6) % 7) + 1; // 1..7
  const todayCourses = items
    .filter((c) => c.day === todayIdx && currentWeek >= c.startWeek && currentWeek <= c.endWeek)
    .sort((a, b) => a.startSlot - b.startSlot);

  const termInput = h('input', { type: 'date', value: termStart, style: 'padding:5px 8px;border-radius:8px;border:1px solid var(--border);background:var(--bg);' });
  termInput.addEventListener('change', () => {
    if (termInput.value) {
      saveJson(TERM_START_KEY, termInput.value);
      renderTools(ctx);
    }
  });

  const summaryCard = h('section', { class: 'card' },
    h('div', { class: 'thread-head-top' },
      h('div', {},
        h('strong', { style: 'font-size:16px;' }, `第 ${currentWeek} 教学周 · ${WEEKDAYS[todayIdx - 1]}`),
        h('p', { class: 'profile-sub', style: 'margin:4px 0 0;' },
          conflicts.size
            ? `检测到 ${conflicts.size} 门课程存在上课时间冲突（下方已标红，方便模拟选课调整）`
            : `共 ${items.length} 门课程，当前无时间冲突`),
      ),
      h('div', { style: 'display:flex;align-items:center;gap:6px;font-size:12.5px;color:var(--text-muted);' },
        h('span', {}, '第1周周一:'),
        termInput,
      ),
    ),
    todayCourses.length
      ? h('div', { style: 'margin-top:10px;display:flex;flex-wrap:wrap;gap:8px;' },
        ...todayCourses.map((c) => h('span', { class: 'tag' },
          `今日第${c.startSlot}-${c.endSlot}节 · ${c.name}${c.room ? ` (${c.room})` : ''}`)),
      )
      : h('p', { class: 'profile-sub', style: 'margin:10px 0 0;' }, '今天暂无安排课程。'),
    h('div', { class: 'post-actions', style: 'margin-top:12px;' },
      h('button', {
        type: 'button',
        class: 'act-btn',
        onClick: () => {
          if (!items.length) return showToast('请先添加课程再导出');
          const ics = exportScheduleIcs(items, termStart);
          const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'cdut-schedule.ics';
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          showToast('已导出 cdut-schedule.ics，可导入手机/电脑系统日历');
        },
      }, '导出 .ics 日历'),
      h('button', {
        type: 'button',
        class: 'act-btn',
        onClick: () => {
          const demo = [
            { id: Date.now() + 1, name: '普通地质学', teacher: '教学组', room: '六教 201', day: 1, startSlot: 1, endSlot: 2, startWeek: 1, endWeek: 16 },
            { id: Date.now() + 2, name: '数据结构与算法', teacher: '教学组', room: '九教 305', day: 2, startSlot: 3, endSlot: 4, startWeek: 1, endWeek: 16 },
            { id: Date.now() + 3, name: '模拟选课冲突示例', teacher: '待定', room: '东区实验楼', day: 2, startSlot: 3, endSlot: 4, startWeek: 1, endWeek: 16 },
          ];
          saveJson(SCHEDULE_KEY, [...items, ...demo]);
          showToast('已填入示例课表（含冲突检测演示）');
          renderTools(ctx);
        },
      }, '载入示例课表'),
      items.length ? h('button', {
        type: 'button',
        class: 'act-btn act-btn-quiet',
        onClick: () => { saveJson(SCHEDULE_KEY, []); showToast('已清空本地课表'); renderTools(ctx); },
      }, '清空课表') : null,
    ),
  );

  // 添加 / 模拟排课表单
  const pending = toolState.pendingCourse;
  const nameIn = h('input', { type: 'text', placeholder: '课程名称', value: pending?.name || '' });
  const teacherIn = h('input', { type: 'text', placeholder: '任课教师（可选）', value: pending?.teacher || '' });
  const roomIn = h('input', { type: 'text', placeholder: '教室，如 六教 201' });
  const daySel = h('select', {}, ...WEEKDAYS.map((d, i) => h('option', { value: String(i + 1) }, d)));
  const sSlot = h('input', { type: 'number', min: '1', max: '11', value: '1' });
  const eSlot = h('input', { type: 'number', min: '1', max: '11', value: '2' });
  const sWeek = h('input', { type: 'number', min: '1', max: '24', value: '1' });
  const eWeek = h('input', { type: 'number', min: '1', max: '24', value: '16' });
  const addBtn = h('button', { type: 'button', class: 'btn btn-primary btn-sm' }, '+ 添加到课表 / 检测冲突');

  addBtn.addEventListener('click', () => {
    const name = nameIn.value.trim();
    if (!name) return showToast('请填写课程名称');
    const a = Math.max(1, Math.min(11, Number(sSlot.value) || 1));
    const b = Math.max(a, Math.min(11, Number(eSlot.value) || a));
    const w1 = Math.max(1, Math.min(24, Number(sWeek.value) || 1));
    const w2 = Math.max(w1, Math.min(24, Number(eWeek.value) || w1));
    const next = [...items, {
      id: Date.now(),
      name,
      teacher: teacherIn.value.trim(),
      room: roomIn.value.trim(),
      day: Number(daySel.value),
      startSlot: a,
      endSlot: b,
      startWeek: w1,
      endWeek: w2,
    }];
    toolState.pendingCourse = null;
    saveJson(SCHEDULE_KEY, next);
    const nextConf = detectConflicts(next);
    showToast(nextConf.size > conflicts.size ? '已添加，但检测到时间冲突（已标红）！' : '已添加到本地课表');
    renderTools(ctx);
  });

  const addCard = h('section', { class: 'card' },
    h('h3', { style: 'margin:0 0 10px;font-size:15px;' }, pending ? `模拟排课：${pending.name}（请确认时段）` : '添加课程 / 模拟选课排课'),
    h('div', { class: 'two-col-form' },
      h('div', { class: 'field' }, h('label', {}, '课程名'), nameIn),
      h('div', { class: 'field' }, h('label', {}, '任课教师'), teacherIn),
      h('div', { class: 'field' }, h('label', {}, '上课地点'), roomIn),
      h('div', { class: 'field' }, h('label', {}, '星期'), daySel),
    ),
    h('div', { class: 'four-col-form' },
      h('div', { class: 'field' }, h('label', {}, '开始节'), sSlot),
      h('div', { class: 'field' }, h('label', {}, '结束节'), eSlot),
      h('div', { class: 'field' }, h('label', {}, '起始周'), sWeek),
      h('div', { class: 'field' }, h('label', {}, '结束周'), eWeek),
    ),
    addBtn,
  );

  // 按星期分组展示课表
  const dayCards = [];
  for (let d = 1; d <= 7; d++) {
    const dayItems = items.filter((c) => c.day === d).sort((a, b) => a.startSlot - b.startSlot);
    if (!dayItems.length) continue;
    dayCards.push(h('section', { class: 'card' },
      h('h3', { style: 'margin:0 0 10px;font-size:15px;' }, WEEKDAYS[d - 1]),
      ...dayItems.map((c) => {
        const isConflict = conflicts.has(c.id);
        return h('div', { class: `sched-row${isConflict ? ' conflict' : ''}` },
          h('div', {},
            h('strong', {}, c.name),
            isConflict ? h('span', { class: 'conflict-badge' }, '时间冲突') : null,
            h('p', { class: 'profile-sub', style: 'margin:3px 0 0;' },
              `第 ${c.startSlot}-${c.endSlot} 节 · 第 ${c.startWeek}-${c.endWeek} 周${c.room ? ` · ${c.room}` : ''}${c.teacher ? ` · ${c.teacher}` : ''}`),
          ),
          h('button', {
            type: 'button',
            class: 'act-btn',
            onClick: () => {
              saveJson(SCHEDULE_KEY, items.filter((x) => x.id !== c.id));
              renderTools(ctx);
            },
          }, '移除'),
        );
      }),
    ));
  }

  host.replaceChildren(
    summaryCard,
    addCard,
    ...(dayCards.length ? dayCards : [h('div', { class: 'card state-box' }, '本地课表为空，可手动添加、点击「载入示例课表」，或从「评课选课」页一键加入模拟课表。')]),
  );
}

function renderGpaPanel(ctx, host) {
  const { h, showToast } = ctx;
  const rows = loadJson(GPA_KEY, [
    { id: 1, name: '示例：高等数学（上）', credits: 5, score: 88 },
    { id: 2, name: '示例：大学英语', credits: 3, score: 82 },
  ]);

  let totalCredits = 0;
  let weightedScore = 0;
  let weightedGp = 0;
  for (const r of rows) {
    const cr = Number(r.credits) || 0;
    const sc = Number(r.score) || 0;
    if (cr <= 0) continue;
    totalCredits += cr;
    weightedScore += cr * sc;
    weightedGp += cr * scoreToGp(sc, toolState.gpaScale);
  }
  const avgScore = totalCredits ? (weightedScore / totalCredits).toFixed(2) : '0.00';
  const gpa = totalCredits ? (weightedGp / totalCredits).toFixed(3) : '0.000';

  const summary = h('section', { class: 'card' },
    h('div', { class: 'thread-head-top', style: 'margin-bottom:10px;' },
      h('strong', { style: 'font-size:15px;' }, '本地成绩与绩点统计'),
      h('div', { class: 'chips' },
        h('button', {
          type: 'button',
          class: `chip${toolState.gpaScale === 'cdut5' ? ' active' : ''}`,
          onClick: () => { toolState.gpaScale = 'cdut5'; renderTools(ctx); },
        }, '五分制 (score-50)/10'),
        h('button', {
          type: 'button',
          class: `chip${toolState.gpaScale === 'std4' ? ' active' : ''}`,
          onClick: () => { toolState.gpaScale = 'std4'; renderTools(ctx); },
        }, '标准 4.0 制'),
      ),
    ),
    h('div', { class: 'metrics-grid' },
      h('div', { class: 'metric-cell' }, h('small', {}, '计算 GPA'), h('strong', { style: 'color:var(--primary);' }, gpa)),
      h('div', { class: 'metric-cell' }, h('small', {}, '加权平均分'), h('strong', {}, avgScore)),
      h('div', { class: 'metric-cell' }, h('small', {}, '总学分'), h('strong', {}, totalCredits.toFixed(1))),
      h('div', { class: 'metric-cell' }, h('small', {}, '课程门数'), h('strong', {}, String(rows.length))),
    ),
  );

  const nameIn = h('input', { type: 'text', placeholder: '课程名（如：线性代数）' });
  const credIn = h('input', { type: 'number', step: '0.5', min: '0.5', max: '20', value: '3' });
  const scoreIn = h('input', { type: 'number', min: '0', max: '100', value: '85' });
  const addBtn = h('button', { type: 'button', class: 'btn btn-primary btn-sm' }, '+ 添加并重算');
  addBtn.addEventListener('click', () => {
    const name = nameIn.value.trim() || `课程 ${rows.length + 1}`;
    const credits = Number(credIn.value);
    const score = Number(scoreIn.value);
    if (!Number.isFinite(credits) || credits <= 0) return showToast('请输入有效学分');
    if (!Number.isFinite(score) || score < 0 || score > 100) return showToast('请输入 0-100 成绩');
    saveJson(GPA_KEY, [...rows, { id: Date.now(), name, credits, score }]);
    renderTools(ctx);
  });

  const csvIn = h('textarea', {
    style: 'min-height:66px;',
    placeholder: '可选批量粘贴（每行：课程名,学分,成绩），例如：\n普通地质学,3.5,91\n大学物理,4,84',
  });
  const importBtn = h('button', { type: 'button', class: 'act-btn' }, '批量导入行');
  importBtn.addEventListener('click', () => {
    const lines = csvIn.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const parsed = [];
    for (const line of lines) {
      const parts = line.split(/[,，\t]+/).map((s) => s.trim());
      if (parts.length < 3) continue;
      const cr = Number(parts[1]);
      const sc = Number(parts[2]);
      if (Number.isFinite(cr) && cr > 0 && Number.isFinite(sc) && sc >= 0 && sc <= 100) {
        parsed.push({ id: Date.now() + parsed.length, name: parts[0], credits: cr, score: sc });
      }
    }
    if (!parsed.length) return showToast('未识别到有效行（格式：课程名,学分,成绩）');
    saveJson(GPA_KEY, [...rows, ...parsed]);
    showToast(`已导入 ${parsed.length} 门课程`);
    renderTools(ctx);
  });

  const addCard = h('section', { class: 'card' },
    h('h3', { style: 'margin:0 0 10px;font-size:15px;' }, '录入成绩 / 预估模拟'),
    h('div', { class: 'inline-row', style: 'flex-wrap:wrap;margin-bottom:10px;' },
      h('div', { class: 'field', style: 'flex:2;min-width:140px;margin:0;' }, h('label', {}, '课程名'), nameIn),
      h('div', { class: 'field', style: 'flex:1;min-width:80px;margin:0;' }, h('label', {}, '学分'), credIn),
      h('div', { class: 'field', style: 'flex:1;min-width:80px;margin:0;' }, h('label', {}, '成绩'), scoreIn),
    ),
    h('div', { class: 'post-actions', style: 'margin-bottom:12px;' },
      addBtn,
      rows.length ? h('button', {
        type: 'button',
        class: 'act-btn act-btn-quiet',
        onClick: () => { saveJson(GPA_KEY, []); renderTools(ctx); },
      }, '清空全部') : null,
    ),
    h('div', { class: 'field', style: 'margin-bottom:8px;' }, h('label', {}, 'CSV 批量粘贴导入（仅本机计算）'), csvIn),
    importBtn,
  );

  const listCard = h('section', { class: 'card' },
    h('h3', { style: 'margin:0 0 10px;font-size:15px;' }, '已录入课程'),
    ...(rows.length
      ? rows.map((r) => h('div', { class: 'sched-row' },
        h('div', {},
          h('strong', {}, r.name),
          h('p', { class: 'profile-sub', style: 'margin:3px 0 0;' },
            `学分 ${r.credits} · 成绩 ${r.score} · 单科绩点 ${scoreToGp(r.score, toolState.gpaScale).toFixed(2)}`),
        ),
        h('button', {
          type: 'button',
          class: 'act-btn',
          onClick: () => {
            saveJson(GPA_KEY, rows.filter((x) => x.id !== r.id));
            renderTools(ctx);
          },
        }, '删除'),
      ))
      : [h('div', { class: 'state-box' }, '暂无课程成绩')]),
  );

  host.replaceChildren(summary, addCard, listCard);
}

function renderLinksPanel(ctx, host) {
  const { h } = ctx;
  const roleBar = h('div', { class: 'chips' },
    ...[
      ['undergrad', '本科生常用'],
      ['grad', '研究生常用'],
      ['faculty', '教师 / 教职工常用'],
    ].map(([id, label]) => h('button', {
      type: 'button',
      class: `chip${toolState.linkRole === id ? ' active' : ''}`,
      onClick: () => { toolState.linkRole = id; renderTools(ctx); },
    }, label)),
  );

  const links = OFFICIAL_LINKS[toolState.linkRole] || OFFICIAL_LINKS.undergrad;
  const grid = h('div', { class: 'cat-grid' },
    ...links.map((item) => h('a', {
      class: 'card cat-card',
      href: item.url,
      target: '_blank',
      rel: 'noopener noreferrer',
    },
    h('div', { class: 'cat-card-head' },
      h('span', { class: 'cat-card-title' }, item.name),
      h('span', { class: 'cat-count' }, '官方 ↗'),
    ),
    h('p', { class: 'cat-card-desc' }, item.desc))),
  );

  const note = h('div', { class: 'card', style: 'font-size:13px;color:var(--text-muted);line-height:1.6;' },
    '后续如获学校网信处与教务处正式只读 API 授权，将通过官方 CAS（cas.paas.cdut.edu.cn）接入自动课表与成绩同步；在获批前坚持零密码、零爬虫原则。');

  host.replaceChildren(roleBar, grid, note);
}
