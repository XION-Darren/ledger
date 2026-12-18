/**
 * views/reports.js — 统计：收支构成、账户汇总、趋势、月底核对、CSV 导出
 */

import * as models from '../models.js';
import * as categories from '../categories.js';
import { donut, bars, esc } from '../charts.js';
import { app, rerender, toast, saveActualBalances, setMonth, go } from '../app.js';
import { openMonthPicker, openIncomeListModal } from './home.js';
import { txRow } from './txlist.js';
import { openEditModal } from './edit.js';

/** 展开中的分类明细：key = `账户id|方向|分类id`，只影响本页，不跳转任何视图 */
const view = { cat: null };
const catKey = (accId, flow, catId) => `${accId}|${flow}|${catId}`;

function legendRows(items, total, emptyText) {
  if (!items.length) return `<div class="empty-hint">${esc(emptyText)}</div>`;
  return items.map((it) => `
    <div class="legend-row">
      <span class="legend-dot" style="background:${esc(it.color)}"></span>
      <span class="legend-name">${esc(it.name)}</span>
      <span class="legend-val">${esc(models.fmtMoney(it.value))}</span>
      <span class="legend-pct">${total > 0 ? ((it.value / total) * 100).toFixed(1) : '0.0'}%</span>
    </div>`).join('');
}

/** 某账户某分类的明细：就在卡片下方展开，不换视图、不跳顶部 */
function catDetailBlock(account, item) {
  const txs = [...item.txs].sort((a, b) =>
    (b.tx.date || '').localeCompare(a.tx.date || '') || (b.tx.createdAt || 0) - (a.tx.createdAt || 0));
  const list = txs.map(({ tx }) => txRow(app.data, tx, { edit: true })).join('');
  return `
  <div class="cm-detail" data-cat-detail-zone="${esc(catKey(account.id, 'out', item.id))}">
    <div class="cm-detail-head">
      <span>${esc(item.name)} · ${txs.length} 笔 · <b>${esc(models.fmtMoney(item.value))}</b></span>
      <button class="link-btn" data-cat-close>收起 ✕</button>
    </div>
    <div class="list-card plain-list">${list}</div>
  </div>`;
}

// 保存和拉取均替换账本对象，只保留最近一次报表的计算结果。
let cached;
function report(data, m) {
  if (cached?.data === data && cached.month === m) return cached;
  const months = new Map();
  function stats(ledger, key) {
    if (!months.has(key)) months.set(key, models.monthStats(ledger, key));
    return months.get(key);
  }
  return cached = {
    data, month: m, stats,
    rc: models.reconcile(data, m, stats),
    insight: models.generateInsight(data, m, stats),
    catGroups: categories.allAccountsCategoryStats(data, m).filter((g) => g.stats.out.total > 0),
  };
}

export function render(app) {
  const data = app.data;
  const m = app.month;
  const { stats, rc, insight, catGroups } = report(data, m);
  const st = rc.stats;

  // 收入构成
  const incomeItems = models.sourcesOf(data)
    .map((s) => ({ id: s.id, name: s.name, color: s.color, value: st.bySource[s.id] || 0 }))
    .filter((it) => it.value > 0)
    .sort((a, b) => b.value - a.value);

  // 支出构成
  const expenseItems = models.accountsOf(data)
    .map((a) => ({ id: a.id, name: a.name, color: a.color, value: st.byAccount[a.id] || 0 }))
    .filter((it) => it.value > 0)
    .sort((a, b) => b.value - a.value);

  const incomeDonut = donut(incomeItems, {
    centerLabel: models.fmtNum(st.income), centerSub: '本月收入',
  });
  const expenseDonut = donut(expenseItems, {
    centerLabel: models.fmtNum(st.expense), centerSub: '本月支出',
  });

  // 近 6 个月趋势
  const months6 = [];
  for (let i = 5; i >= 0; i--) {
    let key = m;
    for (let k = 0; k < i; k++) key = models.prevMonthKey(key);
    const s = stats(data, key);
    months6.push({ label: `${Number(key.slice(5))}月`, income: s.income, expense: s.expense });
  }

  // 账户汇总表
  const acctRows = rc.rows.map((r) => {
    const used = r.budget > 0 ? Math.min(100, (r.outflow / r.budget) * 100) : null;
    const over = r.budget > 0 && r.outflow > r.budget;
    return `
    <div class="acc-sum-row">
      <div class="asr-main">
        <span class="acct-ico sm" style="background:${esc(r.color)}1F">${esc(r.icon)}</span>
        <span class="asr-name">${esc(r.name)}<span class="asr-bank">${esc(r.bank || '')}</span></span>
        <span class="asr-bal">${esc(models.fmtMoney(r.closing))}</span>
      </div>
      <div class="asr-nums">
        <span>期初 <b>${esc(models.fmtNum(r.opening))}</b></span>
        <span>进 <b class="in">+${esc(models.fmtNum(r.inflow + r.funding))}</b></span>
        <span>出 <b class="out">${r.outflow > 0 ? '−' + esc(models.fmtNum(r.outflow)) : '—'}</b></span>
      </div>
      ${used !== null ? `<div class="budget thin"><div class="budget-track"><div class="budget-fill ${over ? 'over' : ''}" style="width:${used.toFixed(1)}%"></div></div></div>` : ''}
    </div>`;
  }).join('');

  // 核对
  const checkRows = rc.checks.map((c) => `
    <div class="check-row ${c.ok ? 'ok' : 'warn'}">
      <span class="check-mark">${c.ok ? '✓' : '!'}</span>
      <span class="check-body">
        <span class="check-label">${esc(c.label)}</span>
        <span class="check-detail">${esc(c.detail)}</span>
      </span>
    </div>`).join('');

  const actualInputs = rc.rows.map((r) => `
    <div class="actual-row">
      <span class="actual-name">${esc(r.name)}<span class="actual-book">账面 ${esc(models.fmtNum(r.closing))}</span></span>
      <input type="number" inputmode="decimal" step="0.01" placeholder="填实际" data-actual="${esc(r.id)}" value="${r.actual !== null ? esc(r.actual) : ''}">
      <span class="actual-diff ${r.diff === null ? '' : Math.abs(r.diff) < 0.01 ? 'positive' : 'negative'}">${r.diff === null ? '—' : (r.diff > 0 ? '+' : '') + models.fmtNum(r.diff)}</span>
    </div>`).join('');

  const isCurrent = m === models.monthKey(models.todayStr());

  // 各账户分类占比（只有支出的账户）：点某个分类 → 卡片下方就地展开该类明细，不跳转
  const catCards = catGroups.map(({ account, stats }) => {
    const items = stats.out.items;
    const small = donut(
      items.map((it) => ({ label: it.name, value: it.value, color: it.color })),
      { size: 96, thickness: 21 }
    );
    const rows = items.map((it) => {
      const key = catKey(account.id, 'out', it.id);
      const sel = view.cat === key;
      return `
      <button class="cm-row cat-row ${sel ? 'sel' : ''}" data-cat-detail="${esc(key)}"
        data-acc="${esc(account.id)}" data-flow="out" data-cat-id="${esc(it.id)}" data-cat-name="${esc(it.name)}">
        <span class="legend-dot" style="background:${esc(it.color)}"></span>
        <span class="cm-cat">${esc(it.name)}</span>
        <span class="cm-val">${esc(models.fmtNum(it.value))}</span>
        <span class="cm-pct">${it.pct.toFixed(0)}%</span>
      </button>`;
    }).join('');
    const opened = items.find((it) => view.cat === catKey(account.id, 'out', it.id));
    const detail = opened ? catDetailBlock(account, opened) : '';
    return `
    <div class="card cat-mini-card">
      <button class="cm-head" data-cat-acct="${esc(account.id)}">
        <span class="acct-ico sm" style="background:${esc(account.color)}1F">${esc(account.icon)}</span>
        <span class="cm-name">${esc(account.name)}</span>
        <span class="cm-total">${esc(models.fmtMoney(stats.out.total))}</span>
      </button>
      <div class="cm-body">
        <div class="cm-donut">${small}</div>
        <div class="cm-legend">${rows}</div>
      </div>
      ${detail}
    </div>`;
  }).join('');

  return `
  <div class="month-nav">
    <button class="icon-btn" data-month-dir="-1" aria-label="上一月">‹</button>
    <button class="month-title" data-month-pick>${esc(models.monthLabel(m))}</button>
    <button class="icon-btn" data-month-dir="1" aria-label="下一月" ${isCurrent ? 'disabled' : ''}>›</button>
  </div>

  <section class="card overview-card">
    <div class="ov-row">
      <div><span class="ov-label">收入</span><b class="in">${esc(models.fmtMoney(st.income))}</b></div>
      <div><span class="ov-label">支出</span><b class="out">${esc(models.fmtMoney(st.expense))}</b></div>
      <div><span class="ov-label">结余</span><b class="${st.net < 0 ? 'negative' : 'positive'}">${esc(models.fmtMoney(st.net))}</b></div>
    </div>
    <div class="ov-meta">
      <span>已分配 ${esc(models.fmtMoney(st.allocated))}</span>
      <span>待分配 ${esc(models.fmtMoney(st.unallocated))}</span>
      <span>注资 ${esc(models.fmtMoney(st.funding))}</span>
      ${st.adjust ? `<span>校准 ${esc(models.fmtMoney(st.adjust))}</span>` : ''}
      <span>结余率 ${st.income > 0 ? st.savingRate + '%' : '—'}</span>
    </div>
  </section>

  <section class="section">
    <div class="section-head"><h2>收入构成</h2><button class="link-btn" data-income-open>收入明细 ›</button></div>
    <div class="card chart-card">
      <div class="donut-wrap">${incomeDonut}</div>
      <div class="legend">${legendRows(incomeItems, st.income, '本月暂无收入')}</div>
    </div>
  </section>

  <section class="section">
    <div class="section-head"><h2>支出构成</h2></div>
    <div class="card chart-card">
      <div class="donut-wrap">${expenseDonut}</div>
      <div class="legend">${legendRows(expenseItems, st.expense, '本月暂无支出')}</div>
    </div>
  </section>

  <section class="section">
    <div class="section-head"><h2>各账户分类占比</h2><span class="section-sub">点分类就在下方展开明细</span></div>
    ${catCards || '<div class="card"><div class="empty-hint">本月还没有支出，先记一笔</div></div>'}
  </section>

  <section class="section">
    <div class="section-head"><h2>各账户汇总</h2><span class="section-sub">期初 / 流入 / 流出 / 期末</span></div>
    <div class="card acc-sum">${acctRows}</div>
  </section>

  <section class="section">
    <div class="section-head"><h2>近 6 个月趋势</h2></div>
    <div class="card chart-card">
      ${bars(months6)}
      <div class="trend-legend"><span class="trend-dot inc"></span>收入 <span class="trend-dot exp"></span>支出</div>
    </div>
  </section>

  <section class="section">
    <div class="section-head"><h2>月底核对</h2><span class="section-sub">${rc.checks.every((c) => c.ok) ? '全部通过' : '有待处理项'}</span></div>
    <div class="card check-card">${checkRows}</div>

    <div class="card actual-card">
      <div class="actual-head">
        <span>账实核对（可选）</span>
        <span class="hint-inline">填上银行/零钱通的实际余额，系统算差额</span>
      </div>
      <div class="actual-list">${actualInputs}</div>
      <button class="btn outline small" id="save-actual">保存实际余额</button>
    </div>
  </section>

  <section class="section">
    <div class="section-head"><h2>消费小结</h2></div>
    <div class="card insight-card">
      <div class="insight-summary">${esc(insight.summary)}</div>
      ${insight.advice.length ? `<div class="insight-advice">${insight.advice.map((a) => `<div class="insight-line">· ${esc(a)}</div>`).join('')}</div>` : ''}
    </div>
  </section>

  <section class="section">
    <div class="section-head"><h2>导出</h2></div>
    <div class="card export-card">
      <button class="btn outline" id="export-month">导出本月汇总 CSV</button>
      <button class="btn outline" id="export-all">导出全部明细 CSV</button>
    </div>
  </section>`;
}

export function bind(app) {
  document.querySelectorAll('[data-month-pick]').forEach((b) => {
    b.addEventListener('click', openMonthPicker);
  });
  document.querySelectorAll('[data-month-dir]').forEach((b) => {
    b.addEventListener('click', () => {
      const dir = Number(b.dataset.monthDir);
      view.cat = null;
      setMonth(dir < 0 ? models.prevMonthKey(app.month) : models.nextMonthKey(app.month));
    });
  });

  // 账户抬头 → 进账户页（保持原有入口）
  document.querySelectorAll('[data-cat-acct]').forEach((b) => {
    b.addEventListener('click', () => go(`account/${b.dataset.catAcct}`));
  });

  // 具体分类 → 本页就地展开该类明细，不跳转任何视图
  document.querySelectorAll('[data-cat-detail]').forEach((b) => {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      const key = b.dataset.catDetail;
      view.cat = view.cat === key ? null : key;
      rerender({ keepScroll: true });
      if (!view.cat) return;
      const zone = document.querySelector(`[data-cat-detail-zone="${key}"]`);
      if (!zone) return;
      const rect = zone.getBoundingClientRect();
      if (rect.top > window.innerHeight - 60) {
        window.scrollTo({ top: window.scrollY + rect.top - 12, behavior: 'auto' });
      }
    });
  });
  document.querySelectorAll('[data-cat-close]').forEach((b) => {
    b.addEventListener('click', (e) => { e.stopPropagation(); view.cat = null; rerender({ keepScroll: true }); });
  });
  document.querySelectorAll('[data-edit]').forEach((b) => {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      openEditModal(b.dataset.edit, () => rerender({ keepScroll: true }));
    });
  });

  document.querySelectorAll('[data-income-open]').forEach((b) => {
    b.addEventListener('click', () => openIncomeListModal());
  });

  const saveActual = document.getElementById('save-actual');
  if (saveActual) {
    saveActual.addEventListener('click', async () => {
      const map = {};
      document.querySelectorAll('[data-actual]').forEach((i) => {
        const v = i.value.trim();
        map[i.dataset.actual] = v === '' ? null : models.round2(parseFloat(v));
      });
      try {
        await saveActualBalances(app.month, map);
        toast('实际余额已保存');
        rerender();
      } catch (e) {
        toast(e.message, 'err');
      }
    });
  }

  const expMonth = document.getElementById('export-month');
  if (expMonth) {
    expMonth.addEventListener('click', () => {
      download(`ledger_${app.month}_汇总.csv`, models.monthSummaryCsv(app.data, app.month));
      toast('已导出本月汇总');
    });
  }
  const expAll = document.getElementById('export-all');
  if (expAll) {
    expAll.addEventListener('click', () => {
      download(`ledger_明细_${models.todayStr()}.csv`, models.transactionsCsv(app.data));
      toast('已导出明细');
    });
  }
}

function download(filename, content) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
