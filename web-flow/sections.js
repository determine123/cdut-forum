// 成理校内论坛 · 课程与教师评价（选课指南）+ 成理传承（资料共享库）模块

const LEVEL_LABELS = { undergrad: '本科', grad: '研究生', both: '本研通用' };
const ROLE_LABELS = { undergrad: '本科生', grad: '研究生', faculty: '教师', alumni: '校友' };
const HERITAGE_CATS = [
  { id: 'all', label: '全部' },
  { id: 'notes', label: '课程笔记' },
  { id: 'review', label: '复习提纲' },
  { id: 'lab', label: '实验课设' },
  { id: 'guide', label: '经验指南' },
  { id: 'repo', label: '开源仓库' },
];
const HERITAGE_CAT_MAP = Object.fromEntries(HERITAGE_CATS.map((c) => [c.id, c.label]));

const sectionState = {
  courseQuery: '',
  courseLevel: 'all',
  heritageQuery: '',
  heritageCat: 'all',
  heritageLevel: 'all',
  coursesCache: [],
};

function starsText(score) {
  const n = Math.round(Number(score) || 0);
  return '★'.repeat(Math.max(0, Math.min(5, n))) + '☆'.repeat(Math.max(0, 5 - Math.min(5, n)));
}

export async function renderCourses(ctx) {
  const { h, view, apiGet, skeletonList, ensureLoggedIn, showToast, addCourseToPlanner } = ctx;
  view.replaceChildren(...skeletonList(3));

  const params = new URLSearchParams();
  if (sectionState.courseQuery.trim()) params.set('q', sectionState.courseQuery.trim());
  if (sectionState.courseLevel !== 'all') params.set('level', sectionState.courseLevel);

  let courses = [];
  try {
    const res = await apiGet(`/api/v1/courses?${params.toString()}`);
    courses = res.courses || [];
    if (!sectionState.courseQuery.trim() && sectionState.courseLevel === 'all') {
      sectionState.coursesCache = courses;
    }
  } catch {
    courses = [];
  }

  const notice = h('div', { class: 'notice', style: 'margin-bottom:0;' },
    '评课与教师评价公约：请客观描述授课方式、考核与作业负荷，严禁人身攻击、造谣诽谤或泄露隐私；正式选课请前往学校官方教务系统。');

  const searchInput = h('input', {
    type: 'search',
    placeholder: '搜索课程名、任课教师或学院…',
    value: sectionState.courseQuery,
    'aria-label': '搜索课程与教师',
  });
  let t;
  searchInput.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => {
      sectionState.courseQuery = searchInput.value;
      renderCourses(ctx);
    }, 260);
  });

  const topRow = h('div', { class: 'section-bar' },
    h('div', { class: 'search-bar', style: 'flex:1;' },
      searchInput,
      sectionState.courseQuery ? h('button', {
        type: 'button',
        class: 'search-clear',
        onClick: () => { sectionState.courseQuery = ''; renderCourses(ctx); },
      }, '清空') : null,
    ),
    h('button', {
      type: 'button',
      class: 'btn btn-primary btn-sm',
      onClick: () => ensureLoggedIn(() => openAddCourseModal(ctx)),
    }, '+ 添加课程'),
  );

  const levelBar = h('div', { class: 'chips' },
    ...[
      ['all', '全部阶段'],
      ['undergrad', '本科课程'],
      ['grad', '研究生课程'],
    ].map(([id, label]) => h('button', {
      type: 'button',
      class: `chip${sectionState.courseLevel === id ? ' active' : ''}`,
      onClick: () => { sectionState.courseLevel = id; renderCourses(ctx); },
    }, label)),
  );

  const cards = courses.length
    ? courses.map((c) => h('article', { class: 'card course-card' },
      h('div', { class: 'course-head' },
        h('div', {},
          h('div', { class: 'topic-top', style: 'margin-bottom:4px;' },
            h('span', { class: 'cat-pill' }, LEVEL_LABELS[c.level] || '课程'),
            h('span', { class: 'cat-pill' }, `${c.credits || 2} 学分`),
            h('span', {}, c.college || '全校'),
          ),
          h('h3', { class: 'course-title', onClick: () => { window.location.hash = `#/course/${c.id}`; } }, c.name),
          h('p', { class: 'course-teacher' }, `任课教师：${c.teacher}${c.schedule_hint ? ` · ${c.schedule_hint}` : ''}`),
        ),
        h('div', { class: 'score-box' },
          h('strong', {}, c.review_count ? c.avg_overall.toFixed(1) : '暂无'),
          h('span', {}, c.review_count ? `${c.review_count} 条评价` : '待首评'),
        ),
      ),
      c.review_count ? h('div', { class: 'metrics-row' },
        h('span', {}, `授课清晰 ${c.avg_clarity}`),
        h('span', {}, `给分友好 ${c.avg_grading}`),
        h('span', {}, `任务负荷 ${c.avg_workload}`),
      ) : null,
      h('div', { class: 'post-actions' },
        h('button', {
          type: 'button',
          class: 'btn btn-primary btn-sm',
          onClick: () => { window.location.hash = `#/course/${c.id}`; },
        }, '查看与评课'),
        h('button', {
          type: 'button',
          class: 'act-btn',
          onClick: () => {
            addCourseToPlanner({ name: c.name, teacher: c.teacher, credits: c.credits });
            showToast(`已带入「${c.name}」到模拟课表，请确认星期与节次`);
            window.location.hash = '#/tools';
          },
        }, '+ 加入模拟课表'),
      ),
    ))
    : [h('div', { class: 'card state-box' },
      h('span', {}, '暂无匹配课程，欢迎补充本校真实课程与任课教师'),
      h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => ensureLoggedIn(() => openAddCourseModal(ctx)) }, '+ 添加第一门课程'),
    )];

  view.replaceChildren(notice, topRow, levelBar, ...cards);
}

export async function renderCourseDetail(ctx, courseId) {
  const { h, view, apiGet, skeletonList, ensureLoggedIn, formatRelative, openReportModal, showToast, addCourseToPlanner } = ctx;
  view.replaceChildren(...skeletonList(3));

  let data;
  try {
    data = await apiGet(`/api/v1/courses/${courseId}`);
  } catch {
    data = null;
  }
  if (!data || !data.course) {
    view.replaceChildren(h('div', { class: 'card state-box' },
      h('span', {}, '课程不存在或加载失败'),
      h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => { window.location.hash = '#/courses'; } }, '返回评课列表'),
    ));
    return;
  }

  const { course, reviews = [], heritage = [] } = data;
  const head = h('section', { class: 'card thread-head' },
    h('div', { class: 'topic-top' },
      h('span', { class: 'cat-pill' }, LEVEL_LABELS[course.level] || '课程'),
      h('span', { class: 'cat-pill' }, `${course.credits || 2} 学分`),
      h('span', {}, course.college || '全校'),
    ),
    h('h2', {}, course.name),
    h('p', { class: 'course-teacher', style: 'margin:0;' },
      `任课教师：${course.teacher}${course.schedule_hint ? ` · 参考时段：${course.schedule_hint}` : ''}`),
    h('div', { class: 'metrics-grid' },
      h('div', { class: 'metric-cell' }, h('small', {}, '综合推荐'), h('strong', {}, course.review_count ? `${course.avg_overall} / 5` : '—')),
      h('div', { class: 'metric-cell' }, h('small', {}, '授课清晰'), h('strong', {}, course.review_count ? `${course.avg_clarity} / 5` : '—')),
      h('div', { class: 'metric-cell' }, h('small', {}, '给分友好'), h('strong', {}, course.review_count ? `${course.avg_grading} / 5` : '—')),
      h('div', { class: 'metric-cell' }, h('small', {}, '作业负荷'), h('strong', {}, course.review_count ? `${course.avg_workload} / 5` : '—')),
    ),
    h('div', { class: 'post-actions' },
      h('button', {
        type: 'button',
        class: 'btn btn-primary btn-sm',
        onClick: () => ensureLoggedIn(() => openAddReviewModal(ctx, course)),
      }, '写一条客观评价'),
      h('button', {
        type: 'button',
        class: 'act-btn',
        onClick: () => {
          addCourseToPlanner({ name: course.name, teacher: course.teacher, credits: course.credits });
          showToast(`已带入「${course.name}」到模拟课表`);
          window.location.hash = '#/tools';
        },
      }, '+ 加入模拟课表'),
      h('button', {
        type: 'button',
        class: 'act-btn',
        onClick: () => ensureLoggedIn(() => openAddHeritageModal(ctx, course.id)),
      }, '+ 关联成理传承'),
    ),
  );

  const heritageBlock = heritage.length
    ? h('section', { class: 'card' },
      h('h3', { style: 'margin:0 0 10px;font-size:15px;' }, `关联的「成理传承」资料（${heritage.length}）`),
      ...heritage.map((item) => h('div', { class: 'linked-heritage' },
        h('strong', {}, item.title),
        h('p', { class: 'topic-excerpt', style: 'margin:4px 0;' }, item.summary),
        h('button', {
          type: 'button',
          class: 'act-btn',
          onClick: () => { window.location.hash = '#/heritage'; },
        }, '前往成理传承查看 →'),
      )),
    )
    : null;

  const reviewCards = reviews.length
    ? reviews.map((r) => h('article', { class: 'card post-card' },
      h('div', { class: 'post-head' },
        h('div', { class: 'post-author' },
          h('span', {}, r.username || '匿名同学'),
          r.author_role ? h('span', { class: 'floor-badge' }, ROLE_LABELS[r.author_role] || r.author_role) : null,
          r.semester ? h('span', { class: 'cat-pill' }, r.semester) : null,
        ),
        h('span', {}, formatRelative(r.created_at)),
      ),
      h('div', { class: 'metrics-row' },
        h('span', { style: 'color:var(--amber);font-weight:700;' }, `${starsText(r.overall)} ${r.overall}.0`),
        h('span', {}, `授课 ${r.clarity}`),
        h('span', {}, `给分 ${r.grading}`),
        h('span', {}, `负荷 ${r.workload}`),
      ),
      h('p', { class: 'post-body' }, r.comment),
      h('div', { class: 'post-actions' },
        h('button', {
          type: 'button',
          class: 'act-btn act-btn-quiet',
          onClick: () => ensureLoggedIn(() => openReportModal('course_review', r.id, '该课程评价')),
        }, '举报 / 教师申诉'),
      ),
    ))
    : [h('div', { class: 'card state-box' }, '暂无同学评价，点击上方按钮写下第一条客观体验吧')];

  view.replaceChildren(head, ...(heritageBlock ? [heritageBlock] : []), ...reviewCards);
}

function openAddCourseModal(ctx) {
  const { h, openModal, closeModal, apiPost, showToast } = ctx;
  const nameInput = h('input', { type: 'text', maxlength: '60', placeholder: '例如：高等数学（上）' });
  const teacherInput = h('input', { type: 'text', maxlength: '40', placeholder: '任课教师姓名或教学组' });
  const collegeInput = h('input', { type: 'text', maxlength: '40', placeholder: '例如：地球与行星科学学院' });
  const levelSelect = h('select', {},
    h('option', { value: 'undergrad' }, '本科课程'),
    h('option', { value: 'grad' }, '研究生课程'),
    h('option', { value: 'both' }, '本研通用'),
  );
  const creditsInput = h('input', { type: 'number', step: '0.5', min: '0.5', max: '20', value: '2.0' });
  const schedInput = h('input', { type: 'text', maxlength: '80', placeholder: '可选，如：周二 3-4 节 / 周四 5-6 节' });
  const msg = h('p', { class: 'form-msg' });
  const btn = h('button', { type: 'button', class: 'btn btn-primary btn-block' }, '添加课程词条');

  btn.addEventListener('click', async () => {
    btn.disabled = true;
    msg.textContent = '';
    try {
      const res = await apiPost('/api/v1/courses', {
        name: nameInput.value.trim(),
        teacher: teacherInput.value.trim(),
        college: collegeInput.value.trim(),
        level: levelSelect.value,
        credits: Number(creditsInput.value),
        schedule_hint: schedInput.value.trim(),
      });
      closeModal();
      showToast('课程已添加');
      window.location.hash = `#/course/${res.course.id}`;
    } catch (e) {
      msg.textContent = e.message;
    } finally {
      btn.disabled = false;
    }
  });

  openModal('添加课程与任课教师', [
    h('div', { class: 'field' }, h('label', {}, '课程名称'), nameInput),
    h('div', { class: 'field' }, h('label', {}, '任课教师 / 教学组'), teacherInput),
    h('div', { class: 'field' }, h('label', {}, '开课学院'), collegeInput),
    h('div', { class: 'inline-row' },
      h('div', { class: 'field', style: 'flex:1;' }, h('label', {}, '适用阶段'), levelSelect),
      h('div', { class: 'field', style: 'width:110px;' }, h('label', {}, '学分'), creditsInput),
    ),
    h('div', { class: 'field' }, h('label', {}, '参考上课时间（可选）'), schedInput),
    msg,
    btn,
  ]);
}

function scoreSelect(labelText) {
  const sel = document.createElement('select');
  for (let i = 5; i >= 1; i--) {
    const opt = document.createElement('option');
    opt.value = String(i);
    opt.textContent = `${i} 分`;
    if (i === 4) opt.selected = true;
    sel.appendChild(opt);
  }
  return { sel, labelText };
}

function openAddReviewModal(ctx, course) {
  const { h, openModal, closeModal, apiPost, showToast } = ctx;
  const overall = scoreSelect('综合推荐');
  const clarity = scoreSelect('授课清晰度');
  const grading = scoreSelect('给分友好度');
  const workload = scoreSelect('作业与实验负荷（5=较重）');
  const semester = h('input', { type: 'text', maxlength: '24', placeholder: '例如：2026 秋', value: '2026 秋' });
  const comment = h('textarea', {
    maxlength: '2000',
    placeholder: '请客观分享课程内容、考核方式、复习建议与适合人群（5-2000 字，禁止人身攻击）',
  });
  const msg = h('p', { class: 'form-msg' });
  const btn = h('button', { type: 'button', class: 'btn btn-primary btn-block' }, '匿名发布客观评价');

  btn.addEventListener('click', async () => {
    btn.disabled = true;
    msg.textContent = '';
    try {
      await apiPost(`/api/v1/courses/${course.id}/reviews`, {
        overall: Number(overall.sel.value),
        clarity: Number(clarity.sel.value),
        grading: Number(grading.sel.value),
        workload: Number(workload.sel.value),
        semester: semester.value.trim(),
        comment: comment.value.trim(),
      });
      closeModal();
      showToast('评价已发布，感谢分享');
      renderCourseDetail(ctx, course.id);
    } catch (e) {
      msg.textContent = e.message;
    } finally {
      btn.disabled = false;
    }
  });

  openModal(`评价：${course.name}`, [
    h('div', { class: 'notice' }, '仅就教学内容、考核与学习收获客观评价，严禁人身攻击、造谣或泄露他人隐私。'),
    h('div', { class: 'two-col-form' },
      ...[overall, clarity, grading, workload].map((s) => h('div', { class: 'field' }, h('label', {}, s.labelText), s.sel)),
    ),
    h('div', { class: 'field' }, h('label', {}, '修读学期'), semester),
    h('div', { class: 'field' }, h('label', {}, '课程体验与选课建议'), comment),
    msg,
    btn,
  ]);
}

export async function renderHeritage(ctx) {
  const { h, view, apiGet, apiPost, skeletonList, ensureLoggedIn, formatRelative, openReportModal, showToast } = ctx;
  view.replaceChildren(...skeletonList(3));

  const params = new URLSearchParams();
  if (sectionState.heritageQuery.trim()) params.set('q', sectionState.heritageQuery.trim());
  if (sectionState.heritageCat !== 'all') params.set('category', sectionState.heritageCat);
  if (sectionState.heritageLevel !== 'all') params.set('level', sectionState.heritageLevel);

  let items = [];
  try {
    const res = await apiGet(`/api/v1/heritage?${params.toString()}`);
    items = res.items || [];
  } catch {
    items = [];
  }

  const banner = h('div', { class: 'notice', style: 'margin-bottom:0;' },
    '成理传承 · 共建开源学习资料与经验索引（原创笔记 / 复习提纲 / 实验避坑 / 开源仓库）。严禁上传盗版教材扫描件或涉密试卷；发现侵权可随时一键申请下架。');

  const searchInput = h('input', {
    type: 'search',
    placeholder: '搜索课程笔记、复习提纲、学院或关键词…',
    value: sectionState.heritageQuery,
    'aria-label': '搜索成理传承资料',
  });
  let t;
  searchInput.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => {
      sectionState.heritageQuery = searchInput.value;
      renderHeritage(ctx);
    }, 260);
  });

  const topRow = h('div', { class: 'section-bar' },
    h('div', { class: 'search-bar', style: 'flex:1;' },
      searchInput,
      sectionState.heritageQuery ? h('button', {
        type: 'button',
        class: 'search-clear',
        onClick: () => { sectionState.heritageQuery = ''; renderHeritage(ctx); },
      }, '清空') : null,
    ),
    h('button', {
      type: 'button',
      class: 'btn btn-primary btn-sm',
      onClick: () => ensureLoggedIn(() => openAddHeritageModal(ctx, null)),
    }, '+ 投稿传承'),
  );

  const catBar = h('div', { class: 'chips' },
    ...HERITAGE_CATS.map((c) => h('button', {
      type: 'button',
      class: `chip${sectionState.heritageCat === c.id ? ' active' : ''}`,
      onClick: () => { sectionState.heritageCat = c.id; renderHeritage(ctx); },
    }, c.label)),
  );

  const levelBar = h('div', { class: 'chips' },
    ...[
      ['all', '全部阶段'],
      ['undergrad', '本科'],
      ['grad', '研究生'],
    ].map(([id, label]) => h('button', {
      type: 'button',
      class: `chip${sectionState.heritageLevel === id ? ' active' : ''}`,
      onClick: () => { sectionState.heritageLevel = id; renderHeritage(ctx); },
    }, label)),
  );

  const cards = items.length
    ? items.map((item) => {
      let expanded = false;
      let starred = Boolean(item.starred_by_me);
      let stars = item.stars || 0;
      const bodyEl = h('p', { class: 'post-body', hidden: true, style: 'margin-top:8px;padding-top:10px;border-top:1px solid var(--border);' }, item.content);
      const toggleBtn = h('button', {
        type: 'button',
        class: 'act-btn',
        onClick: () => {
          expanded = !expanded;
          bodyEl.hidden = !expanded;
          toggleBtn.textContent = expanded ? '收起正文' : '展开全文';
        },
      }, '展开全文');
      const starBtn = h('button', {
        type: 'button',
        class: `act-btn${starred ? ' liked' : ''}`,
        onClick: () => ensureLoggedIn(async () => {
          starBtn.disabled = true;
          try {
            const res = await apiPost(`/api/v1/heritage/${item.id}/star`, {});
            starred = Boolean(res.starred);
            stars = res.stars ?? stars;
            starBtn.className = `act-btn${starred ? ' liked' : ''}`;
            starBtn.textContent = `${starred ? '★' : '☆'} 有用 ${stars}`;
          } catch (e) {
            showToast(e.message);
          } finally {
            starBtn.disabled = false;
          }
        }),
      }, `${starred ? '★' : '☆'} 有用 ${stars}`);

      return h('article', { class: 'card post-card' },
        h('div', { class: 'topic-top' },
          h('span', { class: 'tag' }, HERITAGE_CAT_MAP[item.category] || '资料'),
          h('span', { class: 'cat-pill' }, LEVEL_LABELS[item.level] || '通用'),
          h('span', { class: 'cat-pill' }, item.license || 'CC BY-NC-SA 4.0'),
          h('span', {}, item.college || '全校通用'),
        ),
        h('h3', { class: 'topic-title' }, item.title),
        h('p', { class: 'topic-excerpt' }, item.summary),
        bodyEl,
        h('div', { class: 'topic-foot' },
          h('span', {}, `${item.author || '匿名'}${item.author_role ? ` · ${ROLE_LABELS[item.author_role] || ''}` : ''} · ${formatRelative(item.created_at)}`),
          item.course_id ? h('a', { href: `#/course/${item.course_id}` }, '关联课程评价 →') : null,
        ),
        h('div', { class: 'post-actions' },
          toggleBtn,
          starBtn,
          item.repo_url && item.repo_url.startsWith('https://')
            ? h('a', { class: 'act-btn', href: item.repo_url, target: '_blank', rel: 'noopener noreferrer' }, '打开开源链接 ↗')
            : null,
          h('button', {
            type: 'button',
            class: 'act-btn act-btn-quiet',
            onClick: () => ensureLoggedIn(() => openReportModal('heritage', item.id, '该传承资料（版权/违规下架）')),
          }, '举报 / 版权下架'),
        ),
      );
    })
    : [h('div', { class: 'card state-box' },
      h('span', {}, '暂无匹配资料，欢迎贡献你的原创学习笔记与开源索引'),
      h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => ensureLoggedIn(() => openAddHeritageModal(ctx, null)) }, '+ 投稿第一份传承'),
    )];

  view.replaceChildren(banner, topRow, catBar, levelBar, ...cards);
}

async function openAddHeritageModal(ctx, presetCourseId) {
  const { h, openModal, closeModal, apiGet, apiPost, showToast } = ctx;
  let courses = sectionState.coursesCache;
  if (!courses.length) {
    try {
      courses = (await apiGet('/api/v1/courses')).courses || [];
      sectionState.coursesCache = courses;
    } catch {
      courses = [];
    }
  }

  const title = h('input', { type: 'text', maxlength: '100', placeholder: '例如：高等数学上期末核心公式与题型速查' });
  const category = h('select', {},
    ...HERITAGE_CATS.filter((c) => c.id !== 'all').map((c) => h('option', { value: c.id }, c.label)),
  );
  const level = h('select', {},
    h('option', { value: 'undergrad' }, '本科'),
    h('option', { value: 'grad' }, '研究生'),
    h('option', { value: 'both', selected: true }, '本研通用'),
  );
  const college = h('input', { type: 'text', maxlength: '40', placeholder: '例如：地球与行星科学学院 / 全校通用' });
  const courseSel = h('select', {},
    h('option', { value: '' }, '不关联特定课程'),
    ...courses.map((c) => h('option', { value: String(c.id), selected: presetCourseId === c.id }, `${c.name}（${c.teacher}）`)),
  );
  const license = h('select', {},
    h('option', { value: 'CC BY-NC-SA 4.0' }, 'CC BY-NC-SA 4.0（署名-非商业-相同方式共享）'),
    h('option', { value: 'MIT' }, 'MIT（代码/模板推荐）'),
    h('option', { value: '原创校内共享' }, '原创校内共享'),
  );
  const repoUrl = h('input', { type: 'url', placeholder: '可选：https://github.com/... 或 Gitee 开源仓地址' });
  const content = h('textarea', { maxlength: '8000', placeholder: '写下原创笔记、复习提纲、实验避坑或开源仓库说明（10-8000 字）' });
  const pledge = h('input', { type: 'checkbox' });
  const msg = h('p', { class: 'form-msg' });
  const btn = h('button', { type: 'button', class: 'btn btn-primary btn-block' }, '发布到「成理传承」');

  btn.addEventListener('click', async () => {
    if (!pledge.checked) {
      msg.textContent = '请先勾选版权与合规确认';
      return;
    }
    btn.disabled = true;
    msg.textContent = '';
    try {
      await apiPost('/api/v1/heritage', {
        title: title.value.trim(),
        category: category.value,
        level: level.value,
        college: college.value.trim(),
        course_id: courseSel.value ? Number(courseSel.value) : null,
        license: license.value,
        repo_url: repoUrl.value.trim(),
        content: content.value.trim(),
      });
      closeModal();
      showToast('已发布到「成理传承」');
      window.location.hash = '#/heritage';
      renderHeritage(ctx);
    } catch (e) {
      msg.textContent = e.message;
    } finally {
      btn.disabled = false;
    }
  });

  openModal('投稿到「成理传承」', [
    h('div', { class: 'field' }, h('label', {}, '资料标题'), title),
    h('div', { class: 'two-col-form' },
      h('div', { class: 'field' }, h('label', {}, '资料类型'), category),
      h('div', { class: 'field' }, h('label', {}, '适用阶段'), level),
    ),
    h('div', { class: 'field' }, h('label', {}, '所属学院'), college),
    h('div', { class: 'field' }, h('label', {}, '关联评课课程（可选）'), courseSel),
    h('div', { class: 'field' }, h('label', {}, '开源 / 共享协议'), license),
    h('div', { class: 'field' }, h('label', {}, '开源仓库或公开外链（仅 https://）'), repoUrl),
    h('div', { class: 'field' }, h('label', {}, '正文内容'), content),
    h('label', { style: 'display:flex;gap:8px;align-items:flex-start;font-size:12.5px;color:var(--text-muted);margin-bottom:8px;cursor:pointer;' },
      pledge,
      h('span', {}, '我确认本投稿为本人原创或合法开源授权内容，不包含盗版教材扫描件、涉密试卷及他人隐私。'),
    ),
    msg,
    btn,
  ]);
}
