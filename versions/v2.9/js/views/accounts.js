/**
 * views/accounts.js — 账户页（#/accounts）与账户明细页（#/account/:id）
 */

import * as models from '../models.js';
import * as categories from '../categories.js';
import { esc, donut } from '../charts.js';
import { app, go, toast, rerender, deleteTransaction, addTransaction, adjustBalance, setMonth } from '../app.js';
import { openMonthPicker } from './home.js';
import { openEditModal } from './edit.js';

const state = { range: 'month', cat: null }; // 明细页筛选：range=month|all，cat={accountId,month,flow,id,name} 分类筛选

/** 当前生效的分类筛选：账户或月份对不上就视为没选（换账户/换月不会串条件） */
function activeCat(accId, month) {
  const c = state.cat;
  if (!c) return null;
  if (c.accountId !== accId || c.month !== month) return null;
  return c;
}

/* ---------------- 账户列表 ---------------- */

function renderList(app) {
  const data = app.data;
  const m = app.month;
  const isCur = m === models.monthKey(models.todayStr());
  const flowLabel = isCur ? '本月' : `${Number(m.slice(5))}月`;
  const st = models.monthStats(data, m);
  const totalIn = models.round2(st.accounts.reduce((s, a) => s + a.inflow + a.funding, 0));
  const totalOut = models.round2(st.expense);
  const pending = models.pendingTotal(data);

  const cards = st.accounts.map((a) => {
    const net = models.round2(a.inflow + a.funding - a.outflow);
    const used = a.budget > 0 ? Math.min(100, (a.outflow / a.budget) * 100) : null;
    const over = a.budget > 0 && a.outflow > a.budget;
    return `
    <button class="acct-card" data-account="${esc(a.id)}">
      <div class="ac-head">
        <span class="acct-ico" style="background:${esc(a.color)}1F">${esc(a.icon)}</span>
        <span class="ac-info">
          <span class="ac-name">${esc(a.name)}</span>
          <span class="ac-bank">${esc(a.bank || '')}</span>
        </span>
        <span class="ac-bal">${esc(models.fmtMoney(a.closing))}</span>
      </div>
      ${used !== null ? `
      <div class="budget">
        <div class="budget-track"><div class="budget-fill ${over ? 'over' : ''}" style="width:${used.toFixed(1)}%"></div></div>
        <div class="budget-meta">
          <span>预算 ${esc(models.fmtNum(a.budget))}</span>
          <span class="${over ? 'negative' : ''}">已用 ${esc(models.fmtNum(a.outflow))}</span>
        </div>
      </div>` : ''}
      <div class="ac-flow">
        <span>${flowLabel}进 <b class="in">+${esc(models.fmtNum(a.inflow + a.funding))}</b></span>
        <span>${flowLabel}出 <b class="out">${a.outflow > 0 ? '−' + esc(models.fmtNum(a.outflow)) : '—'}</b></span>
        <span class="ac-net ${net >= 0 ? 'up' : 'down'}">${net >= 0 ? '+' : '−'}${esc(models.fmtNum(Math.abs(net)))}</span>
      </div>
    </button>`;
  }).join('');

  return `
  <div class="month-nav">
    <button class="icon-btn" data-month-dir="-1" aria-label="上一月">‹</button>
    <button class="month-title" data-month-pick>${esc(models.monthLabel(m))}</button>
    <button class="icon-btn" data-month-dir="1" aria-label="下一月" ${isCur ? 'disabled' : ''}>›</button>
  </div>

  <section class="card total-card">
    <div class="total-label">账户总资产</div>
    <div class="total-amount">${esc(models.fmtMoney(st.totalAssets))}</div>
    <div class="total-meta">${pending > 0.005 ? `含待分配 ${esc(models.fmtMoney(pending))}` : '已全部分配到账户'}</div>
    <div class="total-row">
      <span>${flowLabel}进 <b class="in">+${esc(models.fmtNum(totalIn))}</b></span>
      <span>${flowLabel}出 <b class="out">−${esc(models.fmtNum(totalOut))}</b></span>
    </div>
  </section>

  <section class="section">
    <div class="section-head"><h2>我的账户</h2><button class="link-btn" data-goto="settings">管理 ›</button></div>
    <div class="acct-cards">${cards}</div>
  </section>`;
}

/* ---------------- 分类占比区块 ---------------- */

function catLegendRows(items, flow, cat) {
  return items.map((it) => {
    const sel = Boolean(cat && cat.flow === flow && cat.id === it.id);
    return `
    <button class="legend-row cat-row ${sel ? 'sel' : ''}" data-cat="${esc(it.id)}" data-cat-name="${esc(it.name)}" data-flow="${esc(flow)}">
      <span class="legend-dot" style="background:${esc(it.color)}"></span>
      <span class="legend-name">${esc(it.name)}<span class="legend-sub">${it.count} 笔</span></span>
      <span class="legend-val">${esc(models.fmtMoney(it.value))}</span>
      <span class="legend-pct">${it.pct.toFixed(1)}%</span>
    </button>`;
  }).join('');
}

function catCard(items, total, flow, title, subLabel, cat) {
  const donutSvg = donut(
    items.map((it) => ({ label: it.name, value: it.value, color: it.color })),
    { size: 186, thickness: 40, centerLabel: models.fmtNum(total), centerSub: subLabel }
  );
  return `
  <div class="card chart-card cat-card">
    <div class="cat-head">
      <span class="cat-title">${esc(title)}</span>
      <span class="cat-total">${esc(models.fmtMoney(total))}</span>
    </div>
    <div class="donut-wrap">${donutSvg}</div>
    <div class="legend cat-legend">${catLegendRows(items, flow, cat)}</div>
  </div>`;
}

function renderCategoryBlock(stats, cat) {
  const blocks = [];
  if (stats.out.total > 0) {
    blocks.push(catCard(stats.out.items, stats.out.total, 'out',
      stats.in.total > 0 ? '支出分类' : '分类占比', '本月支出', cat));
  }
  if (stats.in.total > 0) {
    blocks.push(catCard(stats.in.items, stats.in.total, 'in', '资金流入分类', '本月流入', cat));
  }
  if (!blocks.length) return '';
  const tip = '<div class="cat-tip">备注里写「#分类名」（如 #住宿费）可以强制归类；没命中的统一进「其它」</div>';
  return `
  <section class="section" id="acct-cat">
    <div class="section-head">
      <h2>分类占比</h2>
      ${cat
        ? `<button class="link-btn cat-clear" data-cat-clear>筛选中：${esc(cat.name)} ✕</button>`
        : '<span class="section-sub">点分类可只看该类明细</span>'}
    </div>
    ${blocks.join('')}
    ${tip}
  </section>`;
}

/* ---------------- 账户明细 ---------------- */

function detailEntries(data, accId, month) {
  const list = [];
  for (const t of data.transactions || []) {
    if (month && models.monthKey(t.date) !== month) continue;
    if (t.type === 'expense') {
      if (t.accountId === accId) list.push({ tx: t, delta: -models.round2(t.amount), kind: 'expense' });
    } else if (t.type === 'adjust') {
      if (t.accountId === accId) list.push({ tx: t, delta: models.round2(t.amount), kind: 'adjust' });
    } else {
      const al = (t.allocations || []).find((a) => a.accountId === accId);
      const v = al ? models.round2(al.amount) : 0;
      if (v > 0) list.push({ tx: t, delta: v, kind: t.type });
    }
  }
  return list.sort((a, b) => b.tx.date.localeCompare(a.tx.date) || (b.tx.createdAt || 0) - (a.tx.createdAt || 0));
}

function renderDetail(app) {
  const data = app.data;
  const accId = app.param;
  const acc = models.accountMap(data)[accId];
  if (!acc) {
    return `<div class="card empty-hint">账户不存在，<button class="link-btn" data-goto="accounts">返回账户页 ›</button></div>`;
  }
  const m = app.month;
  const isCur = m === models.monthKey(models.todayStr());
  const flowLabel = isCur ? '本月' : `${Number(m.slice(5))}月`;
  const st = models.monthStats(data, m);
  const row = st.accounts.find((a) => a.id === accId);
  const used = row.budget > 0 ? Math.min(100, (row.outflow / row.budget) * 100) : null;
  const over = row.budget > 0 && row.outflow > row.budget;

  let entries = detailEntries(data, accId, state.range === 'month' ? m : null).map((e) => {
    const flow = e.kind === 'expense' ? 'out' : 'in';
    // 该账户在这个方向上有分类表才显示分类标签（否则收入分配进账户时会出现无意义的「其它」）
    const hasCats = categories.catsOf(accId, flow).length > 0;
    return {
      ...e,
      cat: e.kind === 'adjust' || !hasCats ? null : categories.classifyEntry(accId, e.tx, flow),
    };
  });
  const filterCat = activeCat(accId, m);
  if (filterCat) {
    entries = entries.filter((e) => {
      if (!e.cat) return false;
      const flow = e.kind === 'expense' ? 'out' : 'in';
      return flow === filterCat.flow && e.cat.id === filterCat.id;
    });
  }

  const rows = entries.length
    ? entries.map(({ tx, delta, kind, cat }) => {
        const icon = kind === 'expense' ? acc.icon
          : kind === 'income' ? ((models.sourcesOf(data).find((s) => s.id === tx.source) || {}).icon || '💰')
            : kind === 'adjust' ? '⚖️' : '📥';
        const title = kind === 'adjust' ? '余额校准'
          : kind === 'expense' ? (tx.note || acc.name)
            : kind === 'income' ? (tx.note || models.sourceName(data, tx.source))
              : (tx.note || '注资');
        const kindText = kind === 'expense' ? tx.payMethod
          : kind === 'income' ? '收入分配' : kind === 'funding' ? '注资' : '调整余额';
        const sub = [(tx.date || '').slice(5), kindText, cat ? cat.name : ''].filter(Boolean).join(' · ');
        return `
        <div class="tx-row editable" data-id="${esc(tx.id)}" data-edit="${esc(tx.id)}" role="button" tabindex="0">
          <div class="tx-icon">${esc(icon)}</div>
          <div class="tx-main">
            <div class="tx-note">${esc(title)}</div>
            <div class="tx-sub">${esc(sub)}</div>
          </div>
          <div class="tx-amount ${delta >= 0 ? 'in' : 'out'}">${delta >= 0 ? '+' : '−'}${esc(models.fmtNum(Math.abs(delta)))}</div>
          <button class="tx-del" data-del="${esc(tx.id)}" data-kind="${esc(kind)}" aria-label="删除">✕</button>
        </div>`;
      }).join('')
    : `<div class="empty-hint">${filterCat ? `「${esc(filterCat.name)}」下没有记录` : state.range === 'month' ? '本月该账户还没有记录' : '还没有记录'}</div>`;

  const catStats = categories.accountCategoryStats(data, accId, m);
  const catBlock = renderCategoryBlock(catStats, filterCat);

  return `
  <button class="back-line" data-goto="accounts">‹ 全部账户</button>

  <section class="card detail-head" style="border-top:3px solid ${esc(acc.color)}">
    <div class="dh-top">
      <span class="acct-ico" style="background:${esc(acc.color)}1F">${esc(acc.icon)}</span>
      <div>
        <div class="dh-name">${esc(acc.name)}</div>
        <div class="dh-bank">${esc(acc.bank || '')}${acc.desc ? ' · ' + esc(acc.desc) : ''}</div>
      </div>
    </div>
    <button class="dh-balance-btn" data-calibrate="${esc(acc.id)}" aria-label="核对账户余额">
      <span class="dh-balance">${esc(models.fmtMoney(row.closing))}</span>
      <span class="dh-cal-hint">核对余额 ›</span>
    </button>
    <div class="dh-grid">
      <div><span>期初</span><b>${esc(models.fmtNum(row.opening))}</b></div>
      <div><span>${flowLabel}进</span><b class="in">+${esc(models.fmtNum(row.inflow + row.funding))}</b></div>
      <div><span>${flowLabel}出</span><b class="out">${row.outflow > 0 ? '−' + esc(models.fmtNum(row.outflow)) : '—'}</b></div>
      ${row.adjust ? `<div><span>校准</span><b class="${row.adjust >= 0 ? 'in' : 'out'}">${row.adjust >= 0 ? '+' : '−'}${esc(models.fmtNum(Math.abs(row.adjust)))}</b></div>` : ''}
    </div>
    ${used !== null ? `
    <div class="budget">
      <div class="budget-track"><div class="budget-fill ${over ? 'over' : ''}" style="width:${used.toFixed(1)}%"></div></div>
      <div class="budget-meta"><span>月度预算 ${esc(models.fmtNum(row.budget))}</span><span class="${over ? 'negative' : ''}">已用 ${esc(models.fmtNum(row.outflow))} · 余 ${esc(models.fmtNum(row.budget - row.outflow))}</span></div>
    </div>` : ''}
    <div class="dh-actions">
      <button class="btn primary small" data-spend="${esc(acc.id)}">从本账户支出</button>
      <button class="btn outline small" data-fund="${esc(acc.id)}">补记流入</button>
    </div>
  </section>

  <div class="seg seg-inline">
    <button class="seg-btn ${state.range === 'month' ? 'sel' : ''}" data-range="month">${esc(flowLabel)}</button>
    <button class="seg-btn ${state.range === 'all' ? 'sel' : ''}" data-range="all">全部</button>
  </div>

  ${catBlock}

  <section class="section" id="acct-tx">
    <div class="section-head">
      <h2>账户明细</h2>
      ${filterCat
        ? `<button class="link-btn cat-clear" data-cat-clear>${esc(filterCat.name)} · ${entries.length} 条 ✕</button>`
        : `<span class="section-sub">${entries.length} 条</span>`}
    </div>
    <div class="card list-card">${rows}</div>
  </section>`;
}

export function render(app) {
  return app.param ? renderDetail(app) : renderList(app);
}

/* ---------------- 余额核对弹窗 ---------------- */

/**
 * 每月 1 号拿银行 App 的实际余额来这里对一次：
 * 填入实际金额 → 系统按差额补一条「余额校准」→ 账面与实际一致，下月期初自然正确。
 */
function openCalibrateModal(accId) {
  const acc = models.accountMap(app.data)[accId];
  if (!acc) return;
  const st = models.monthStats(app.data, app.month);
  const row = st.accounts.find((a) => a.id === accId);
  if (!row) return;
  const isCur = app.month === models.monthKey(models.todayStr());
  const defDate = isCur ? models.todayStr() : `${app.month}-01`;

  const wrap = document.createElement('div');
  wrap.className = 'modal-overlay';
  wrap.innerHTML = `
    <div class="modal-card">
      <div class="modal-title">核对余额</div>
      <div class="modal-sub">${esc(acc.name)} · 打开${esc(acc.bank || '银行 App')}看实际余额，填进来</div>
      <div class="cal-book">
        <span>账面余额</span>
        <b>${esc(models.fmtMoney(row.closing))}</b>
      </div>
      <div class="form-card" style="margin-top:8px">
        <div class="form-row"><label>实际余额</label><input type="number" id="cal-amount" inputmode="decimal" step="0.01" placeholder="填银行看到的金额"></div>
        <div class="form-row"><label>日期</label><input type="date" id="cal-date" value="${esc(defDate)}"></div>
      </div>
      <div class="cal-diff" id="cal-diff">填入实际余额后，这里显示需要补的差额</div>
      <div class="modal-actions">
        <button class="btn outline" id="cal-cancel">取消</button>
        <button class="btn primary" id="cal-save">确认校准</button>
      </div>
    </div>`;
  document.body.appendChild(wrap);
  const close = () => wrap.remove();
  wrap.querySelector('#cal-cancel').addEventListener('click', close);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });

  const input = wrap.querySelector('#cal-amount');
  const diffEl = wrap.querySelector('#cal-diff');
  const refreshDiff = () => {
    const v = parseFloat(input.value);
    if (!Number.isFinite(v)) {
      diffEl.textContent = '填入实际余额后，这里显示需要补的差额';
      diffEl.className = 'cal-diff';
      return;
    }
    const d = models.round2(v - row.closing);
    if (Math.abs(d) < 0.005) {
      diffEl.textContent = '与账面一致，无需校准';
      diffEl.className = 'cal-diff ok';
    } else {
      diffEl.textContent = `差额 ${d > 0 ? '+' : '−'}${models.fmtMoney(Math.abs(d))}，将补一条「余额校准」记录`;
      diffEl.className = `cal-diff ${d > 0 ? 'up' : 'down'}`;
    }
  };
  input.addEventListener('input', refreshDiff);

  wrap.querySelector('#cal-save').addEventListener('click', async () => {
    const v = parseFloat(input.value);
    if (!Number.isFinite(v)) return toast('请输入实际余额', 'err');
    try {
      const tx = await adjustBalance(accId, v, wrap.querySelector('#cal-date').value || defDate);
      close();
      toast(tx ? '已校准，账面与实际一致' : '余额本来就一致，没记多余账');
      rerender();
    } catch (e) {
      toast(e.message, 'err');
    }
  });
}

/* ---------------- 补记流入弹窗 ---------------- */

function openFundingModal(accId) {
  const acc = models.accountMap(app.data)[accId];
  if (!acc) return;
  const wrap = document.createElement('div');
  wrap.className = 'modal-overlay';
  wrap.innerHTML = `
    <div class="modal-card">
      <div class="modal-title">补记流入</div>
      <div class="modal-sub">${esc(acc.name)} · 用于补录利息、红包、现金存入等非收入进账</div>
      <div class="form-card" style="margin-top:8px">
        <div class="form-row"><label>金额</label><input type="number" id="fund-amount" inputmode="decimal" min="0" step="0.01" placeholder="0"></div>
        <div class="form-row"><label>备注</label><input type="text" id="fund-note" maxlength="60" placeholder="如：利息 / 现金存入"></div>
        <div class="form-row"><label>日期</label><input type="date" id="fund-date" value="${esc(models.todayStr())}"></div>
      </div>
      <div class="modal-actions">
        <button class="btn outline" id="fund-cancel">取消</button>
        <button class="btn primary" id="fund-save">保存</button>
      </div>
    </div>`;
  document.body.appendChild(wrap);
  const close = () => wrap.remove();
  wrap.querySelector('#fund-cancel').addEventListener('click', close);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  const save = wrap.querySelector('#fund-save');
  save.addEventListener('click', async () => {
    if (save.disabled) return;
    const amount = models.round2(parseFloat(wrap.querySelector('#fund-amount').value));
    if (!(amount > 0)) return toast('请输入金额', 'err');
    save.disabled = true;
    try {
      await addTransaction({
        type: 'funding',
        date: wrap.querySelector('#fund-date').value || models.todayStr(),
        amount,
        note: wrap.querySelector('#fund-note').value.trim() || '补记流入',
        allocations: [{ accountId: accId, amount }],
      });
      close();
      toast('已补记');
      rerender();
    } catch (e) {
      save.disabled = false;
      toast(e.message, 'err');
    }
  });
}

/**
 * 切换分类筛选后重绘明细：不把人甩回页面顶部，
 * 只在「账户明细」还在视口下方时，向下滚到它露出来（绝不会向上跳）。
 */
function refreshDetailKeepPlace() {
  rerender({ keepScroll: true });
  const sec = document.getElementById('acct-tx');
  if (!sec) return;
  const rect = sec.getBoundingClientRect();
  if (rect.top > window.innerHeight - 96) {
    window.scrollTo({ top: window.scrollY + rect.top - 12, behavior: 'auto' });
  }
}

export function bind() {
  document.querySelectorAll('[data-goto]').forEach((b) => {
    b.addEventListener('click', () => go(b.dataset.goto));
  });
  document.querySelectorAll('[data-account]').forEach((b) => {
    b.addEventListener('click', () => {
      state.range = 'month';
      state.cat = null;
      go(`account/${b.dataset.account}`);
    });
  });
  document.querySelectorAll('[data-range]').forEach((b) => {
    b.addEventListener('click', () => {
      state.range = b.dataset.range;
      state.cat = null;
      rerender();
    });
  });
  document.querySelectorAll('[data-cat]').forEach((b) => {
    b.addEventListener('click', () => {
      const id = b.dataset.cat;
      const flow = b.dataset.flow;
      const cur = activeCat(app.param, app.month);
      if (cur && cur.id === id && cur.flow === flow) state.cat = null;   // 再点一次取消
      else state.cat = { accountId: app.param, month: app.month, flow, id, name: b.dataset.catName };
      state.range = 'month';
      refreshDetailKeepPlace();
    });
  });
  document.querySelectorAll('[data-cat-clear]').forEach((b) => {
    b.addEventListener('click', () => { state.cat = null; refreshDetailKeepPlace(); });
  });
  document.querySelectorAll('[data-month-pick]').forEach((b) => {
    b.addEventListener('click', openMonthPicker);
  });
  document.querySelectorAll('[data-month-dir]').forEach((b) => {
    b.addEventListener('click', () => {
      const dir = Number(b.dataset.monthDir);
      state.cat = null;
      setMonth(dir < 0 ? models.prevMonthKey(app.month) : models.nextMonthKey(app.month));
    });
  });
  document.querySelectorAll('[data-spend]').forEach((b) => {
    b.addEventListener('click', () => {
      sessionStorage.setItem('ledger:preset', JSON.stringify({ type: 'expense', accountId: b.dataset.spend }));
      go('entry');
    });
  });
  document.querySelectorAll('[data-fund]').forEach((b) => {
    b.addEventListener('click', () => openFundingModal(b.dataset.fund));
  });
  document.querySelectorAll('[data-calibrate]').forEach((b) => {
    b.addEventListener('click', () => openCalibrateModal(b.dataset.calibrate));
  });
  document.querySelectorAll('[data-edit]').forEach((b) => {
    const open = (e) => { e.stopPropagation(); openEditModal(b.dataset.edit, () => rerender({ keepScroll: true })); };
    b.addEventListener('click', open);
    b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(e); } });
  });
  document.querySelectorAll('[data-del]').forEach((b) => {
    b.addEventListener('click', async (e) => {
      e.stopPropagation();
      const msg = {
        expense: '删除这条支出？账户余额会相应恢复。',
        income: '删除这笔收入？它分配到各账户的金额会一并扣回。',
        funding: '删除这条注资？对应账户余额会减回去。',
        adjust: '删除这条余额校准？账户余额会回到校准前的数值。',
      }[b.dataset.kind] || '删除这条记录？';
      if (!confirm(msg)) return;
      try {
        await deleteTransaction(b.dataset.del);
        toast('已删除');
        rerender();
      } catch (err) {
        toast(err.message, 'err');
      }
    });
  });
}
