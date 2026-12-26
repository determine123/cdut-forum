// 成理校内论坛 · 合规校园工具箱 v0.15（纯本地计算/存储，绝不收集密码或上传成绩）
// 包含：① 可视化周网格课表 + 模拟选课防冲突 + CSV导入/ICS导出；② 本地 GPA + 目标绩点反推；③ 多角色官方入口导航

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
  schedView: 'grid', // grid | list
  linkRole: 'undergrad',
  gpaScale: 'cdut5',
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
  return diffDays < 0 ? 1 : Math.floor(diffDays / 7) + 1;
}

function detectConflicts(items) {
  const conflictIds = new Set();
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i];
      const b = items[j];
      if (a.day !== b.day) continue;
      if (a.startSlot <= b.endSlot && b.startSlot <= a.endSlot && a.startWeek <= b.endWeek && b.startWeek <= a.endWeek) {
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
  if (scale === 'cdut5') return Math.min(5, Math.max(1, (s - 50) / 10));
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
  const { h, icon, view } = ctx;

  const privacyNote = h('div', { class: 'notice', style: 'margin-bottom:0;' },
    icon('shield', 18),
    h('span', {}, '隐私声明：本地课表与成绩绩点数据全部仅存于当前浏览器，绝不上传服务器，绝不收集砚湖易办或教务密码。'));

  const tabs = h('div', { class: 'segmented' },
    ...[
      ['schedule', '个人课表 / 模拟选课'],
      ['gpa', '成绩与绩点计算'],
      ['links', '官方直达（本/研/师）'],
    ].map(([id, label]) => h('button', {
      type: 'button',
      class: `seg-btn${toolState.subtab === id ? ' active' : ''}`,
      onClick: () => { toolState.subtab = id; renderTools(ctx); },
    }, label)),
  );

  const host = h('div', { style: 'display:flex;flex-direction:column;gap:12px;' });
  if (toolState.subtab === 'gpa') renderGpaPanel(ctx, host);
  else if (toolState.subtab === 'links') renderLinksPanel(ctx, host);
  else renderSchedulePanel(ctx, host);

  view.replaceChildren(privacyNote, tabs, host);
}

function renderTimetableGrid(ctx, items, conflicts, todayIdx) {
  const { h, showToast } = ctx;
  const grid = h('div', { class: 'timetable-grid' });

  // 左上角 + 周一到周日表头
  grid.appendChild(h('div', { class: 'tt-head', style: 'grid-column:1;grid-row:1;' }, '节'));
  WEEKDAYS.forEach((d, idx) => {
    grid.appendChild(h('div', {
      class: `tt-head${todayIdx === idx + 1 ? ' today' : ''}`,
      style: `grid-column:${idx + 2};grid-row:1;`,
    }, d));
  });

  // 1-11 节编号与背景格
  for (let slot = 1; slot <= 11; slot++) {
    grid.appendChild(h('div', { class: 'tt-slot', style: `grid-column:1;grid-row:${slot + 1};` }, String(slot)));
    for (let day = 1; day <= 7; day++) {
      grid.appendChild(h('div', { class: 'tt-cell', style: `grid-column:${day + 1};grid-row:${slot + 1};` }));
    }
  }

  // 课程色块
  for (const c of items) {
    const isConf = conflicts.has(c.id);
    const block = h('div', {
      class: `tt-block${isConf ? ' conflict' : ''}`,
      style: `grid-column:${c.day + 1};grid-row:${c.startSlot + 1} / ${Math.min(12, c.endSlot + 1) + 1};`,
      title: `${c.name}（第 ${c.startSlot}-${c.endSlot} 节，第 ${c.startWeek}-${c.endWeek} 周${c.room ? `，${c.room}` : ''}）点击可移除`,
      onClick: () => {
        if (window.confirm(`从本地课表移除「${c.name}」（${WEEKDAYS[c.day - 1]} 第${c.startSlot}-${c.endSlot}节）？`)) {
          saveJson(SCHEDULE_KEY, items.filter((x) => x.id !== c.id));
          showToast(`已移除「${c.name}」`);
          renderTools(ctx);
        }
      },
    },
    h('strong', {}, c.name),
    c.room ? h('span', {}, c.room) : null,
    isConf ? h('span', { style: 'color:var(--danger);font-weight:700;' }, '⚠ 时间冲突') : null);
    grid.appendChild(block);
  }

  return h('section', { class: 'card' },
    h('div', { class: 'thread-head-top', style: 'margin-bottom:10px;' },
      h('strong', { style: 'font-size:15px;' }, '周一～周日可视化课表（点击课程块可移除）'),
      h('span', { style: 'font-size:12px;color:var(--text-muted);' }, '手机端可左右滑动完整查看'),
    ),
    h('div', { class: 'timetable-wrap' }, grid),
  );
}

function renderSchedulePanel(ctx, host) {
  const { h, showToast } = ctx;
  const items = loadJson(SCHEDULE_KEY, []);
  const termStart = loadJson(TERM_START_KEY, '2026-09-07');
  const currentWeek = computeCurrentWeek(termStart);
  const conflicts = detectConflicts(items);
  const todayIdx = ((new Date().getDay() + 6) % 7) + 1;
  const todayCourses = items
    .filter((c) => c.day === todayIdx && currentWeek >= c.startWeek && currentWeek <= c.endWeek)
    .sort((a, b) => a.startSlot - b.startSlot);

  const termInput = h('input', { type: 'date', value: termStart, style: 'padding:5px 8px;border-radius:8px;border:1px solid var(--border);background:var(--bg);' });
  termInput.addEventListener('change', () => {
    if (termInput.value) { saveJson(TERM_START_KEY, termInput.value); renderTools(ctx); }
  });

  const summaryCard = h('section', { class: 'card' },
    h('div', { class: 'thread-head-top' },
      h('div', {},
        h('strong', { style: 'font-size:16px;' }, `第 ${currentWeek} 教学周 · ${WEEKDAYS[todayIdx - 1]}`),
        h('p', { class: 'profile-sub', style: 'margin:4px 0 0;' },
          conflicts.size
            ? `检测到 ${conflicts.size} 门课程存在上课时间冲突（已标红，方便模拟选课调整）`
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
        class: `chip${toolState.schedView === 'grid' ? ' active' : ''}`,
        onClick: () => { toolState.schedView = 'grid'; renderTools(ctx); },
      }, '网格课表'),
      h('button', {
        type: 'button',
        class: `chip${toolState.schedView === 'list' ? ' active' : ''}`,
        onClick: () => { toolState.schedView = 'list'; renderTools(ctx); },
      }, '列表视图'),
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
            { id: Date.now() + 3, name: '矩阵分析', teacher: '教学组', room: '东区 402', day: 3, startSlot: 5, endSlot: 7, startWeek: 1, endWeek: 16 },
            { id: Date.now() + 4, name: '学术写作规范', teacher: '教学组', room: '九教 108', day: 5, startSlot: 3, endSlot: 4, startWeek: 1, endWeek: 12 },
          ];
          saveJson(SCHEDULE_KEY, [...items, ...demo]);
          showToast('已载入示例课表');
          renderTools(ctx);
        },
      }, '载入示例课表'),
      items.length ? h('button', {
        type: 'button',
        class: 'act-btn act-btn-quiet',
        onClick: () => { saveJson(SCHEDULE_KEY, []); showToast('已清空本地课表'); renderTools(ctx); },
      }, '清空') : null,
    ),
  );

  // 网格或列表课表展示
  const scheduleDisplay = items.length
    ? (toolState.schedView === 'grid'
      ? [renderTimetableGrid(ctx, items, conflicts, todayIdx)]
      : WEEKDAYS.map((label, idx) => {
        const dayItems = items.filter((c) => c.day === idx + 1).sort((a, b) => a.startSlot - b.startSlot);
        if (!dayItems.length) return null;
        return h('section', { class: 'card' },
          h('h3', { style: 'margin:0 0 10px;font-size:15px;' }, label),
          ...dayItems.map((c) => {
            const isConf = conflicts.has(c.id);
            return h('div', { class: `sched-row${isConf ? ' conflict' : ''}` },
              h('div', {},
                h('strong', {}, c.name),
                isConf ? h('span', { class: 'conflict-badge' }, '时间冲突') : null,
                h('p', { class: 'profile-sub', style: 'margin:3px 0 0;' },
                  `第 ${c.startSlot}-${c.endSlot} 节 · 第 ${c.startWeek}-${c.endWeek} 周${c.room ? ` · ${c.room}` : ''}${c.teacher ? ` · ${c.teacher}` : ''}`),
              ),
              h('button', {
                type: 'button',
                class: 'act-btn',
                onClick: () => { saveJson(SCHEDULE_KEY, items.filter((x) => x.id !== c.id)); renderTools(ctx); },
              }, '移除'),
            );
          }),
        );
      }).filter(Boolean))
    : [h('div', { class: 'card state-box' }, '本地课表为空，可手动添加、点击「载入示例课表」，或从「评课选课」页一键加入模拟课表。')];

  // 手动添加 + CSV 批量导入表单
  const pending = toolState.pendingCourse;
  const nameIn = h('input', { type: 'text', placeholder: '课程名称', value: pending?.name || '' });
  const teacherIn = h('input', { type: 'text', placeholder: '任课教师（可选）', value: pending?.teacher || '' });
  const roomIn = h('input', { type: 'text', placeholder: '教室，如 六教 201' });
  const daySel = h('select', {}, ...WEEKDAYS.map((d, i) => h('option', { value: String(i + 1) }, d)));
  const sSlot = h('input', { type: 'number', min: '1', max: '11', value: '1' });
  const eSlot = h('input', { type: 'number', min: '1', max: '11', value: '2' });
  const sWeek = h('input', { type: 'number', min: '1', max: '24', value: '1' });
  const eWeek = h('input', { type: 'number', min: '1', max: '24', value: '16' });
  const addBtn = h('button', { type: 'button', class: 'btn btn-primary btn-sm' }, '+ 添加到课表并检测冲突');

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

  const csvSchedIn = h('textarea', {
    style: 'min-height:66px;',
    placeholder: '可选 CSV 批量导入（每行：课程名,教师,教室,星期1-7,开始节,结束节,起始周,结束周），例：\n普通地质学,张老师,六教201,1,1,2,1,16',
  });
  const csvSchedBtn = h('button', { type: 'button', class: 'act-btn' }, 'CSV 批量导入课表');
  csvSchedBtn.addEventListener('click', () => {
    const lines = csvSchedIn.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const parsed = [];
    for (const line of lines) {
      const p = line.split(/[,，\t]+/).map((s) => s.trim());
      if (p.length < 6) continue;
      const day = Number(p[3]);
      const a = Number(p[4]);
      const b = Number(p[5]);
      const w1 = Number(p[6] || 1);
      const w2 = Number(p[7] || 16);
      if (p[0] && day >= 1 && day <= 7 && a >= 1 && a <= 11 && b >= a && b <= 11) {
        parsed.push({ id: Date.now() + parsed.length, name: p[0], teacher: p[1] || '', room: p[2] || '', day, startSlot: a, endSlot: b, startWeek: w1, endWeek: w2 });
      }
    }
    if (!parsed.length) return showToast('未识别到有效课表行，请检查逗号列格式');
    saveJson(SCHEDULE_KEY, [...items, ...parsed]);
    showToast(`已导入 ${parsed.length} 门课程`);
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
    h('div', { class: 'post-actions', style: 'margin-bottom:12px;' }, addBtn),
    h('div', { class: 'field', style: 'margin-bottom:8px;' }, h('label', {}, 'CSV 批量粘贴导入（仅本机存储）'), csvSchedIn),
    csvSchedBtn,
  );

  host.replaceChildren(summaryCard, ...scheduleDisplay, addCard);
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
  const maxGpa = toolState.gpaScale === 'cdut5' ? 5.0 : 4.0;

  const summary = h('section', { class: 'card' },
    h('div', { class: 'thread-head-top', style: 'margin-bottom:10px;' },
      h('strong', { style: 'font-size:15px;' }, '本地成绩与绩点统计'),
      h('div', { class: 'segmented' },
        h('button', {
          type: 'button',
          class: `seg-btn${toolState.gpaScale === 'cdut5' ? ' active' : ''}`,
          onClick: () => { toolState.gpaScale = 'cdut5'; renderTools(ctx); },
        }, '五分制 (score-50)/10'),
        h('button', {
          type: 'button',
          class: `seg-btn${toolState.gpaScale === 'std4' ? ' active' : ''}`,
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

  // 目标绩点反推模拟器
  const nextCredIn = h('input', { type: 'number', step: '0.5', min: '1', max: '60', value: '20' });
  const targetGpaIn = h('input', { type: 'number', step: '0.05', min: '1', max: String(maxGpa), value: toolState.gpaScale === 'cdut5' ? '3.80' : '3.50' });
  const targetResult = h('p', { style: 'margin:6px 0 0;font-size:13.5px;color:var(--primary);font-weight:600;' });
  const calcTarget = () => {
    const nc = Number(nextCredIn.value) || 0;
    const tg = Number(targetGpaIn.value) || 0;
    if (nc <= 0 || tg <= 0) { targetResult.textContent = ''; return; }
    const needed = ((tg * (totalCredits + nc)) - weightedGp) / nc;
    if (needed > maxGpa) {
      targetResult.style.color = 'var(--danger)';
      targetResult.textContent = `下学期需平均绩点 ${needed.toFixed(2)}（超过满分 ${maxGpa.toFixed(1)}），建议调高学分或分两学期冲刺。`;
    } else if (needed <= 0) {
      targetResult.style.color = 'var(--primary)';
      targetResult.textContent = '已提前达到目标 GPA，保持及格以上即可稳住！';
    } else {
      targetResult.style.color = 'var(--primary)';
      const approxScore = toolState.gpaScale === 'cdut5' ? `（约合加权 ${(needed * 10 + 50).toFixed(1)} 分）` : '';
      targetResult.textContent = `下学期 ${nc} 学分平均需拿到 ${needed.toFixed(2)} 绩点${approxScore} 即可达成总 GPA ${tg.toFixed(2)}。`;
    }
  };
  nextCredIn.addEventListener('input', calcTarget);
  targetGpaIn.addEventListener('input', calcTarget);
  calcTarget();

  const simCard = h('section', { class: 'card' },
    h('h3', { style: 'margin:0 0 10px;font-size:15px;' }, '目标绩点反推模拟器'),
    h('div', { class: 'two-col-form' },
      h('div', { class: 'field', style: 'margin:0;' }, h('label', {}, '下学期预计修读学分'), nextCredIn),
      h('div', { class: 'field', style: 'margin:0;' }, h('label', {}, `期望达到的总 GPA (满分 ${maxGpa.toFixed(1)})`), targetGpaIn),
    ),
    targetResult,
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
  const importBtn = h('button', { type: 'button', class: 'act-btn' }, '批量导入成绩行');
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
          onClick: () => { saveJson(GPA_KEY, rows.filter((x) => x.id !== r.id)); renderTools(ctx); },
        }, '删除'),
      ))
      : [h('div', { class: 'state-box' }, '暂无课程成绩')]),
  );

  host.replaceChildren(summary, simCard, addCard, listCard);
}

function renderLinksPanel(ctx, host) {
  const { h, icon } = ctx;
  const roleBar = h('div', { class: 'segmented' },
    ...[
      ['undergrad', '本科生常用'],
      ['grad', '研究生常用'],
      ['faculty', '教师 / 教职工'],
    ].map(([id, label]) => h('button', {
      type: 'button',
      class: `seg-btn${toolState.linkRole === id ? ' active' : ''}`,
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
      h('span', { class: 'cat-count', style: 'display:inline-flex;align-items:center;gap:4px;' }, '官方', icon('external', 13)),
    ),
    h('p', { class: 'cat-card-desc' }, item.desc))),
  );

  const note = h('div', { class: 'card', style: 'font-size:13px;color:var(--text-muted);line-height:1.6;' },
    '后续如获学校网信处与教务处正式只读 API 授权，将通过官方 CAS（cas.paas.cdut.edu.cn）接入自动课表与成绩同步；在获批前坚持零密码、零爬虫原则。');

  host.replaceChildren(roleBar, grid, note);
}
