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
  sha: null,         // 远端文件 sha
  pending: false,    // 是否有未推送的本地修改
  connected: false,  // 是否已配置 GitHub
  current: 'home',
  param: null,       // 路由参数（如 account/life 里的 life）
  month: models.monthKey(models.todayStr()), // 当前查看的月份（首页/账户/统计共用）
  _toastTimer: null,
};

/* ---------------- 数据操作（共享） ---------------- */

export async function persist(updateFn) {
  updateFn(app.data);
  app.data.meta = { ...(app.data.meta || {}), updatedAt: Date.now() };
  const r = await storage.save(app.data, app.sha);
  app.pending = !r.ok;
  if (r.ok && r.sha) app.sha = r.sha;
  updateSyncBadge();
  return r;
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
  el.textContent = app.pending ? '待同步' : '已同步';
  el.className = `sync-badge ${app.pending ? 'pending' : 'ok'}`;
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
  clearTimeout(app._toastTimer);
  app._toastTimer = setTimeout(() => {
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

/** 给 Promise 加超时，避免弱网下无限等待 */
function withTimeout(promise, ms, label = '网络超时') {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(label)), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); }
    );
  });
}

/**
 * 后台静默同步：首屏已经用本地缓存画完了，这里只负责把远端的新数据追上来。
 * 期间用户如果记了账（updatedAt 变了）就放弃覆盖，避免把刚记的记录冲掉。
 */
async function syncInBackground() {
  const stamp = app.data.meta?.updatedAt || 0;
  try {
    const r = await withTimeout(storage.sync(), 15000);
    if (!r.data) return;
    // 用户已经产生了新操作 → 保留本地，并把本地写回缓存（storage.sync 可能覆盖过）
    if ((app.data.meta?.updatedAt || 0) !== stamp) {
      storage.saveLocal(app.data);
      return;
    }
    const next = models.migrateLedger(r.data);
    app.sha = r.sha;
    const nextStamp = next.meta?.updatedAt || 0;
    if (nextStamp > stamp) {
      app.data = next;
      app.pending = false;
      render(true); // 保留滚动位置，别把正在看的列表弹回顶部
    }
    updateSyncBadge();
  } catch (e) {
    console.warn('后台同步失败', e);
    app.pending = true;
    updateSyncBadge();
  }
}

export async function boot() {
  app.connected = storage.isConfigured();
  const local = storage.loadLocal();

  // ① 先用本地缓存立刻出首屏（有缓存时 0 网络等待）
  app.data = models.migrateLedger(local);
  // 迁移/默认标签补齐的结果回写缓存，避免每次启动重算、也避免用户删过的标签又被补回来
  if (local) storage.saveLocal(app.data);
  window.addEventListener('hashchange', () => render());
  bindNav();
  render();

  if (!app.connected) return;

  // ② 本地没有数据（首次安装 / 清过缓存）：必须等远端，否则空账本会把它覆盖掉
  if (!local) {
    const main = document.getElementById('main');
    if (main) main.innerHTML = '<div class="card boot-tip">首次加载，正在同步数据…</div>';
    try {
      const r = await withTimeout(storage.sync(), 15000);
      if (r.data) {
        app.data = models.migrateLedger(r.data);
        app.sha = r.sha;
        app.pending = false;
      } else {
        app.pending = true;
      }
    } catch (e) {
      console.warn('首次同步失败', e);
      app.pending = true;
    }
    render();
    return;
  }

  // ③ 有本地缓存：后台慢慢同步，不挡首屏
  syncInBackground();
}
