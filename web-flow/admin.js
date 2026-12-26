// 成理校内论坛 · 轻量审核与管理后台（受 ADMIN_TOKEN 保护，仅存于 sessionStorage）

const ADMIN_SESSION_KEY = 'cdut-flow-admin-token';

const adminState = {
  subtab: 'reports', // reports | invites | audit
  reportFilter: 'open', // open | all
  lastIssued: [],
};

function getToken() {
  try { return sessionStorage.getItem(ADMIN_SESSION_KEY) || ''; } catch { return ''; }
}

function setToken(token) {
  try {
    if (token) sessionStorage.setItem(ADMIN_SESSION_KEY, token);
    else sessionStorage.removeItem(ADMIN_SESSION_KEY);
  } catch {}
}

async function adminFetch(apiBase, path, options = {}) {
  const token = getToken();
  const headers = {
    Accept: 'application/json',
    'X-Admin-Token': token,
    ...(options.headers || {}),
  };
  const res = await fetch(`${apiBase}${path}`, { ...options, headers, cache: 'no-store' });
  let data = {};
  try { data = await res.json(); } catch {}
  if (!res.ok) {
    const err = new Error(data.error || `请求失败（HTTP ${res.status}）`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function renderAdmin(ctx) {
  const { h, view, apiBase, showToast, formatRelative } = ctx;
  const token = getToken();

  if (!token) {
    const input = h('input', {
      type: 'password',
      placeholder: '输入服务器配置的 ADMIN_TOKEN',
      autocomplete: 'off',
    });
    const msg = h('p', { class: 'form-msg' });
    const btn = h('button', { type: 'button', class: 'btn btn-primary btn-block' }, '验证并进入管理后台');

    const submit = async () => {
      const val = input.value.trim();
      if (!val) { msg.textContent = '请输入管理员令牌'; return; }
      btn.disabled = true;
      msg.textContent = '';
      setToken(val);
      try {
        await adminFetch(apiBase, '/api/v1/admin/overview');
        showToast('管理员验证通过');
        renderAdmin(ctx);
      } catch (e) {
        setToken('');
        msg.textContent = e.message;
      } finally {
        btn.disabled = false;
      }
    };
    btn.addEventListener('click', submit);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });

    view.replaceChildren(
      h('section', { class: 'card' },
        h('h2', { style: 'margin:0 0 8px;font-size:18px;' }, '社区审核与管理后台'),
        h('div', { class: 'notice' }, '本页面仅限社区管理员使用，令牌仅保存在当前浏览器标签页的 sessionStorage，关闭标签页自动清除。'),
        h('div', { class: 'field' }, h('label', {}, '管理员令牌（ADMIN_TOKEN）'), input),
        msg,
        btn,
      ),
    );
    input.focus();
    return;
  }

  view.replaceChildren(h('div', { class: 'card state-box' }, '加载管理总览…'));

  let overview;
  try {
    overview = await adminFetch(apiBase, '/api/v1/admin/overview');
  } catch (e) {
    if (e.status === 401 || e.status === 503) setToken('');
    showToast(e.message);
    return renderAdmin(ctx);
  }

  const c = overview.counts || {};
  const headCard = h('section', { class: 'card' },
    h('div', { class: 'thread-head-top', style: 'margin-bottom:10px;' },
      h('div', {},
        h('strong', { style: 'font-size:16px;' }, `审核与管理后台 · v${overview.version}`),
        h('p', { class: 'profile-sub', style: 'margin:4px 0 0;' },
          `存储引擎：${overview.storageEngine || (overview.persistence ? '已开启' : '内存模式')} · 校园邮箱发信：${overview.smtpConfigured ? 'SMTP 已启用' : '服务端日志模式（未配 SMTP）'}`),
      ),
      h('button', {
        type: 'button',
        class: 'btn btn-danger btn-sm',
        onClick: () => { setToken(''); showToast('已锁定管理后台'); renderAdmin(ctx); },
      }, '锁定退出'),
    ),
    h('div', { class: 'metrics-grid' },
      h('div', { class: 'metric-cell' }, h('small', {}, '待处理举报'), h('strong', { style: c.reportsOpen ? 'color:var(--danger);' : '' }, String(c.reportsOpen ?? 0))),
      h('div', { class: 'metric-cell' }, h('small', {}, '话题 / 楼层'), h('strong', {}, `${c.topics ?? 0} / ${c.posts ?? 0}`)),
      h('div', { class: 'metric-cell' }, h('small', {}, '评课 / 传承'), h('strong', {}, `${c.reviews ?? 0} / ${c.heritage ?? 0}`)),
      h('div', { class: 'metric-cell' }, h('small', {}, '可用邀请码'), h('strong', {}, String(c.activeInvites ?? 0))),
    ),
  );

  const tabs = h('div', { class: 'chips' },
    ...[
      ['reports', `举报与下架队列 (${c.reportsOpen ?? 0})`],
      ['invites', '一次性邀请码签发'],
      ['audit', '审核操作日志'],
    ].map(([id, label]) => h('button', {
      type: 'button',
      class: `chip${adminState.subtab === id ? ' active' : ''}`,
      onClick: () => { adminState.subtab = id; renderAdmin(ctx); },
    }, label)),
  );

  const panelHost = h('div', { style: 'display:flex;flex-direction:column;gap:12px;' });
  view.replaceChildren(headCard, tabs, panelHost);

  if (adminState.subtab === 'invites') {
    await renderInvitesPanel(ctx, panelHost);
  } else if (adminState.subtab === 'audit') {
    await renderAuditPanel(ctx, panelHost);
  } else {
    await renderReportsPanel(ctx, panelHost);
  }
}

async function renderReportsPanel(ctx, host) {
  const { h, apiBase, showToast, formatRelative } = ctx;
  const data = await adminFetch(apiBase, `/api/v1/admin/reports?status=${adminState.reportFilter}`);
  const reports = data.reports || [];

  const filterRow = h('div', { class: 'chips' },
    ...[
      ['open', '仅看待处理'],
      ['all', '全部记录'],
    ].map(([id, label]) => h('button', {
      type: 'button',
      class: `chip${adminState.reportFilter === id ? ' active' : ''}`,
      onClick: () => { adminState.reportFilter = id; renderAdmin(ctx); },
    }, label)),
  );

  const resolve = async (r, action, label) => {
    const note = window.prompt(`确认执行「${label}」？（可选填写审核备注，点取消则中止）`, '');
    if (note === null) return;
    try {
      await adminFetch(apiBase, `/api/v1/admin/reports/${r.id}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, note }),
      });
      showToast(`已执行：${label}`);
      renderAdmin(ctx);
    } catch (e) {
      showToast(e.message);
    }
  };

  const cards = reports.length
    ? reports.map((r) => h('article', { class: 'card post-card' },
      h('div', { class: 'post-head' },
        h('div', { class: 'post-author' },
          h('span', { class: 'floor-badge' }, `#${r.id}`),
          h('span', { class: 'tag' }, r.target_type),
          h('span', { class: 'cat-pill' }, r.status === 'open' ? '待处理' : (r.status === 'resolved' ? `已处置 (${r.resolved_action || ''})` : '已驳回')),
        ),
        h('span', {}, formatRelative(r.created_at)),
      ),
      h('strong', { style: 'font-size:14.5px;' }, r.target_preview || `${r.target_type} #${r.target_id}`),
      h('p', { class: 'post-body', style: 'font-size:14px;' }, `举报原因：${r.reason}`),
      h('p', { class: 'profile-sub', style: 'margin:0;' },
        `举报人：${r.reporter || '匿名'}${r.resolved_note ? ` · 审核备注：${r.resolved_note}` : ''}`),
      r.status === 'open' ? h('div', { class: 'post-actions' },
        h('button', { type: 'button', class: 'btn btn-danger btn-sm', onClick: () => resolve(r, 'remove', '下架移除内容') }, '下架移除'),
        r.target_type === 'topic' ? h('button', { type: 'button', class: 'act-btn', onClick: () => resolve(r, 'lock', '锁定话题') }, '锁定话题') : null,
        h('button', { type: 'button', class: 'act-btn', onClick: () => resolve(r, 'dismiss', '驳回忽略') }, '驳回忽略'),
      ) : null,
    ))
    : [h('div', { class: 'card state-box' }, adminState.reportFilter === 'open' ? '当前没有待处理举报' : '暂无举报记录')];

  host.replaceChildren(filterRow, ...cards);
}

async function renderInvitesPanel(ctx, host) {
  const { h, apiBase, showToast, formatRelative } = ctx;
  const data = await adminFetch(apiBase, '/api/v1/admin/invites');
  const invites = data.invites || [];

  const countIn = h('input', { type: 'number', min: '1', max: '20', value: '5' });
  const noteIn = h('input', { type: 'text', maxlength: '80', placeholder: '批次备注，如：2026 校友内测批次' });
  const issueBtn = h('button', { type: 'button', class: 'btn btn-primary btn-sm' }, '签发一次性邀请码');

  issueBtn.addEventListener('click', async () => {
    issueBtn.disabled = true;
    try {
      const res = await adminFetch(apiBase, '/api/v1/admin/invites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ count: Number(countIn.value) || 1, note: noteIn.value.trim() }),
      });
      adminState.lastIssued = res.created || [];
      showToast(`已签发 ${adminState.lastIssued.length} 个一次性邀请码`);
      renderAdmin(ctx);
    } catch (e) {
      showToast(e.message);
    } finally {
      issueBtn.disabled = false;
    }
  });

  const issueCard = h('section', { class: 'card' },
    h('h3', { style: 'margin:0 0 10px;font-size:15px;' }, '批量签发一次性邀请码'),
    h('div', { class: 'inline-row', style: 'margin-bottom:10px;flex-wrap:wrap;' },
      h('div', { class: 'field', style: 'width:96px;margin:0;' }, h('label', {}, '数量 (1-20)'), countIn),
      h('div', { class: 'field', style: 'flex:1;min-width:160px;margin:0;' }, h('label', {}, '用途备注'), noteIn),
    ),
    issueBtn,
  );

  const newlyIssuedCard = adminState.lastIssued.length
    ? h('section', { class: 'card' },
      h('div', { class: 'thread-head-top', style: 'margin-bottom:8px;' },
        h('strong', { style: 'color:var(--primary);' }, '刚签发的明文邀请码（仅显示本次，请立即复制保存）'),
        h('button', {
          type: 'button',
          class: 'act-btn',
          onClick: () => {
            const text = adminState.lastIssued.map((i) => i.code).join('\n');
            if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => showToast('已复制全部邀请码'));
          },
        }, '复制全部'),
      ),
      h('pre', { style: 'margin:0;padding:10px;border-radius:10px;background:var(--surface-alt);overflow:auto;font-size:13px;' },
        adminState.lastIssued.map((i) => i.code).join('\n')),
    )
    : null;

  const listCard = h('section', { class: 'card' },
    h('h3', { style: 'margin:0 0 10px;font-size:15px;' }, `历史签发记录（${invites.length}）`),
    ...(invites.length
      ? invites.map((inv) => h('div', { class: 'sched-row' },
        h('div', {},
          h('strong', {}, inv.hint),
          h('p', { class: 'profile-sub', style: 'margin:3px 0 0;' }, `${inv.note || '无备注'} · ${formatRelative(inv.created_at)}`),
        ),
        h('span', { class: 'cat-pill' }, inv.used ? '已核销' : '可用'),
      ))
      : [h('div', { class: 'state-box' }, '尚未通过管理后台签发过邀请码')]),
  );

  host.replaceChildren(issueCard, ...(newlyIssuedCard ? [newlyIssuedCard] : []), listCard);
}

async function renderAuditPanel(ctx, host) {
  const { h, apiBase, formatRelative } = ctx;
  const data = await adminFetch(apiBase, '/api/v1/admin/audit');
  const logs = data.logs || [];

  host.replaceChildren(h('section', { class: 'card' },
    h('h3', { style: 'margin:0 0 10px;font-size:15px;' }, `最近审核与签发日志（${logs.length}）`),
    ...(logs.length
      ? logs.map((l) => h('div', { class: 'sched-row' },
        h('div', {},
          h('strong', {}, `${l.action} · ${l.target_type} #${l.target_id}`),
          h('p', { class: 'profile-sub', style: 'margin:3px 0 0;' }, l.note || '无备注'),
        ),
        h('span', { class: 'cat-pill' }, formatRelative(l.created_at)),
      ))
      : [h('div', { class: 'state-box' }, '暂无审核操作日志')]),
  ));
}
