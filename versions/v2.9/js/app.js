/**
 * app.js — 应用入口：状态管理、hash 路由、导航、数据持久化
 *
 * 路由：#/home  #/accounts  #/account/:id  #/entry  #/reports  #/settings
 */

import { storage } from './storage.js';
import * as models from './models.js';
import { esc } from './charts.js';
import * as homeView from './views/home.js';
import * as accountsView from './views/accounts.js';
import * as entryView from './views/entry.js';
import * as reportsView from './views/reports.js';
import * as settingsView from './views/settings.js';

const ROUTES = {
  home: { title: '流水账', view: homeView },
  accounts: { title: '账户', view: accountsView },
  account: { title: '账户明细', view: accountsView, nav: 'accounts' },
  entry: { title: '记一笔', view: entryView },
  reports: { title: '统计', view: reportsView },
  settings: { title: '设置', view: settingsView },
};

export const app = {
  data: null,        // 当前账本
  syncing: false,
  conflict: false,
  syncError: '',
  connecting: false,
  pending: false,    // 是否有未推送的本地修改
  connected: false,  // 是否已配置 GitHub
  current: 'home',
  param: null,       // 路由参数（如 account/life 里的 life）
  month: models.monthKey(models.todayStr()), // 当前查看的月份（首页/账户/统计共用）
};

/* ---------------- 数据操作（共享） ---------------- */

export async function persist(updateFn) {
  if (app.connecting) throw new Error('正在切换账本，请稍后再保存');
  // 写入成功后才切换界面数据，避免空间不足时出现未保存的“幽灵记录”。
  const next = { ...app.data, transactions: [...app.data.transactions], balances: { ...app.data.balances } };
  updateFn(next);
  next.meta = { ...next.meta, updatedAt: Math.max(Date.now(), (app.data.meta?.updatedAt || 0) + 1) };
  storage.stage(next);
  app.data = next;
  app.pending = app.connected;
  if (app.connected && !app.conflict) scheduleSync(350);
  updateSyncBadge();
  return { ok: true, local: true };
}

export function addTransaction(raw) {
  const t = models.normalizeTransaction(raw, app.data);
  const errs = models.validateTransaction(t, app.data);
  if (errs.length) throw new Error(errs.join('；'));
  return persist((d) => d.transactions.push(t)).then(() => t);
}

export function updateTransaction(id, patch) {
  return persist((d) => {
    const i = d.transactions.findIndex((t) => t.id === id);
    if (i < 0) throw new Error('记录不存在');
    d.transactions[i] = { ...d.transactions[i], ...patch, updatedAt: Date.now() };
  });
}

/**
 * 编辑一条已有记录：按类型重新规范化 + 校验后整体替换。
 * 只传要改的字段即可（type / id / createdAt 保持原样）。
 */
export function editTransaction(id, patch) {
  const old = (app.data.transactions || []).find((t) => t.id === id);
  if (!old) throw new Error('记录不存在');
  const next = models.normalizeTransaction(
    { ...old, ...patch, id: old.id, type: old.type, createdAt: old.createdAt },
    app.data
  );
  const errs = models.validateTransaction(next, app.data);
  if (errs.length) throw new Error(errs.join('；'));
  return persist((d) => {
    const i = d.transactions.findIndex((t) => t.id === id);
    if (i < 0) throw new Error('记录不存在');
    d.transactions[i] = next;
  }).then(() => next);
}

export function deleteTransaction(id) {
  return persist((d) => {
    d.transactions = d.transactions.filter((t) => t.id !== id);
  });
}

/** 给一笔收入重新分配 */
export function allocateIncome(id, allocations, extra = {}) {
  const list = models.normalizeAllocations(allocations);
  const total = models.allocTotal(list);
  const tx = app.data.transactions.find((t) => t.id === id);
  if (!tx) throw new Error('记录不存在');
  if (total > models.round2(tx.amount) + 0.005) throw new Error('分配总额不能超过收入金额');
  return updateTransaction(id, { allocations: list, ...extra });
}

/** 保存某月实际余额（账实核对） */
export function saveActualBalances(month, map) {
  return persist((d) => models.setActualBalances(d, month, map));
}

/**
 * 切换查看月份（首页 / 账户 / 统计共用）。不允许超过当前月。
 */
export function setMonth(m) {
  const cur = models.monthKey(models.todayStr());
  if (!/^\d{4}-\d{2}$/.test(m || '')) return;
  app.month = m > cur ? cur : m;
  render();
}

/**
 * 余额校准：把某账户的账面余额对齐到银行 App 上的实际余额。
 * 差额记一条 adjust 记录（可正可负），可随时删除该记录回滚。
 * @returns {Promise<object|null>} 生成的记录；差额为 0 时返回 null
 */
export async function adjustBalance(accId, actualAmount, date) {
  const st = models.monthStats(app.data, app.month);
  const row = st.accounts.find((a) => a.id === accId);
  if (!row) throw new Error('账户不存在');
  const target = models.round2(actualAmount);
  const delta = models.round2(target - row.closing);
  if (Math.abs(delta) < 0.005) return null;

  const tx = models.normalizeTransaction({
    type: 'adjust',
    date: date || models.todayStr(),
    amount: delta,
    accountId: accId,
    note: `余额校准（${models.fmtNum(row.closing)} → ${models.fmtNum(target)}）`,
  }, app.data);
  const errs = models.validateTransaction(tx, app.data);
  if (errs.length) throw new Error(errs.join('；'));
  await persist((d) => {
    d.transactions.push(tx);
    // 同时把实际值记进当月账实核对表，报表里能直接看到差已平掉
    models.setActualBalances(d, models.monthKey(tx.date), { [accId]: target });
  });
  return tx;
}

/**
 * 清空所有交易记录（保留账户配置、收入分类、支付方式）。
 * 账户的 openingBalance 也归零，等于一切从零开始记账。
 */
export function clearTransactions() {
  return persist((d) => {
    d.transactions = [];
    d.balances = {};
    d.accounts = d.accounts.map((a) => ({ ...a, openingBalance: 0 }));
    d.meta = { ...(d.meta || {}), nextId: 1 };
  });
}

export function saveAccounts(list) {
  return persist((d) => { d.accounts = list; });
}

export function saveSources(list) {
  return persist((d) => { d.incomeSources = list; });
}

export function savePayMethods(list) {
  return persist((d) => { d.payMethods = list; });
}

/* ---------------- 界面基础 ---------------- */

export function updateSyncBadge() {
  const el = document.getElementById('sync-badge');
  if (!el) return;
  if (!app.connected) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  const label = app.conflict ? '同步冲突' : app.syncing ? '同步中' : app.pending ? '待同步' : '已同步';
  const waiting = app.pending || app.syncing || app.conflict;
  el.textContent = label;
  el.className = 'sync-badge ' + (waiting ? 'pending' : 'ok');
  el.title = app.syncError;
  const status = document.getElementById('sync-status');
  if (status) {
    status.textContent = app.syncError || label;
    status.className = waiting ? 'negative' : 'positive';
  }
  const options = document.getElementById('sync-conflict');
  if (options) options.hidden = !app.conflict;
}

export function toast(msg, kind = 'ok') {
  let box = document.getElementById('toast-box');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toast-box';
    document.body.appendChild(box);
  }
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 200);
  }, 2200);
}

export function go(route) {
  location.hash = `#/${route}`;
}

/**
 * 重绘当前路由视图
 * @param {{keepScroll?: boolean}} [opts] keepScroll=true 时不把人甩回页面顶部（局部筛选/展开用）
 */
export function rerender(opts = {}) {
  render(Boolean(opts && opts.keepScroll));
}

export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

/* ---------------- 路由与渲染 ---------------- */

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '').split('?')[0];
  const segs = raw.split('/').filter(Boolean);
  const route = segs[0] || 'home';
  return { route: ROUTES[route] ? route : 'home', param: segs[1] || null };
}

function render(keepScroll) {
  const { route, param } = parseHash();
  app.current = route;
  app.param = param;
  const def = ROUTES[route];
  const title = typeof def.title === 'function' ? def.title(app) : def.title;
  document.getElementById('page-title').textContent = title;
  const main = document.getElementById('main');
  try {
    main.innerHTML = def.view.render(app);
    def.view.bind?.(app);
  } catch (e) {
    console.error(e);
    main.innerHTML = `<div class="card error-card">渲染出错：${esc(e.message)}</div>`;
  }
  const navKey = def.nav || route;
  document.querySelectorAll('.tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.route === navKey);
  });
  if (!keepScroll) window.scrollTo(0, 0);
  updateSyncBadge();
}

function bindNav() {
  document.querySelectorAll('.tab-btn').forEach((b) => {
    b.addEventListener('click', () => go(b.dataset.route));
  });
}

// 每次只运行一个同步任务。短时间连续记账只上传最后一份完整快照。
let task;
let timer;
let failures = 0;

function scheduleSync(delay) {
  clearTimeout(timer);
  timer = setTimeout(syncNow, delay);
}

export function syncNow() {
  if (task) return task;
  if (!app.connected || app.connecting) return Promise.resolve(false);
  clearTimeout(timer);
  app.syncing = true;
  app.syncError = '';
  updateSyncBadge();
  task = runSync().finally(() => {
    task = null;
    app.syncing = false;
    updateSyncBadge();
  });
  return task;
}

async function runSync() {
  try {
    const result = await storage.sync();
    if (result.source === 'remote') {
      app.data = models.migrateLedger(result.data);
      // 不重建正在输入的表单。
      if (app.current !== 'entry' && app.current !== 'settings' &&
          !document.querySelector('.modal-overlay, #main input:focus')) render(true);
    }
    app.pending = !!storage.state.dirty;
    app.conflict = false;
    failures = 0;
    return !app.pending;
  } catch (err) {
    clearTimeout(timer);
    app.pending = true;
    app.conflict = !!err.conflict;
    app.syncError = err.message;
    const transient = !err.stale && !err.conflict &&
      (!err.status || err.status >= 500 || [408, 429].includes(err.status));
    if (transient && failures < 5) scheduleSync([3000, 10000, 30000, 60000, 120000][failures++]);
    return false;
  }
}

export function cancelRetry() {
  clearTimeout(timer);
  failures = 0;
}

export async function boot() {
  app.connected = storage.isConfigured();
  let local;
  try {
    local = storage.loadLocal();
  } catch {
    document.getElementById('main').innerHTML = '<div class="card error-card">无法读取本机账本，已暂停同步以保护数据。请保留浏览器缓存，检查存储权限。</div>';
    return;
  }
  app.data = models.migrateLedger(local);
  app.pending = app.connected;
  if (local && !storage.state.repo) {
    try {
      storage.saveLocal(app.data);
    } catch (err) {
      toast(err.message, 'err');
    }
  }
  window.addEventListener('hashchange', () => render());
  bindNav();
  render();
  window.addEventListener('online', () => {
    if (app.connected && app.pending && !app.conflict) syncNow();
  });
  document.addEventListener('visibilitychange', () => {
    if (app.connected && app.pending && !app.conflict && !app.syncing) syncNow();
  });
  if (!app.connected) return;
  if (!local) {
    const main = document.getElementById('main');
    main.innerHTML = '<div class="card boot-tip">首次加载，正在同步数据…</div>';
    await syncNow();
    if (main.querySelector('.boot-tip')) render();
  } else {
    syncNow();
  }
}
