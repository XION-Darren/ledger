/**
 * views/accounts.js — 账户页（#/accounts）与账户明细页（#/account/:id）
 */

import * as models from '../models.js';
import { esc } from '../charts.js';
import { app, go, toast, rerender, deleteTransaction, addTransaction } from '../app.js';

const state = { range: 'month' }; // 明细页筛选：month | all

/* ---------------- 账户列表 ---------------- */

function renderList(app) {
  const data = app.data;
  const m = models.monthKey(models.todayStr());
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
        <span>本月进 <b class="in">+${esc(models.fmtNum(a.inflow + a.funding))}</b></span>
        <span>本月出 <b class="out">${a.outflow > 0 ? '−' + esc(models.fmtNum(a.outflow)) : '—'}</b></span>
        <span class="ac-net ${net >= 0 ? 'up' : 'down'}">${net >= 0 ? '+' : '−'}${esc(models.fmtNum(Math.abs(net)))}</span>
      </div>
    </button>`;
  }).join('');

  return `
  <section class="card total-card">
    <div class="total-label">账户总资产</div>
    <div class="total-amount">${esc(models.fmtMoney(st.totalAssets))}</div>
    <div class="total-meta">${pending > 0.005 ? `含待分配 ${esc(models.fmtMoney(pending))}` : '已全部分配到账户'}</div>
    <div class="total-row">
      <span>本月进 <b class="in">+${esc(models.fmtNum(totalIn))}</b></span>
      <span>本月出 <b class="out">−${esc(models.fmtNum(totalOut))}</b></span>
    </div>
  </section>

  <section class="section">
    <div class="section-head"><h2>我的账户</h2><button class="link-btn" data-goto="settings">管理 ›</button></div>
    <div class="acct-cards">${cards}</div>
  </section>`;
}

/* ---------------- 账户明细 ---------------- */

function detailEntries(data, accId) {
  const list = [];
  for (const t of data.transactions || []) {
    if (t.type === 'expense') {
      if (t.accountId === accId) list.push({ tx: t, delta: -models.round2(t.amount), kind: 'expense' });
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
  const m = models.monthKey(models.todayStr());
  const st = models.monthStats(data, m);
  const row = st.accounts.find((a) => a.id === accId);
  const used = row.budget > 0 ? Math.min(100, (row.outflow / row.budget) * 100) : null;
  const over = row.budget > 0 && row.outflow > row.budget;

  let entries = detailEntries(data, accId);
  if (state.range === 'month') entries = entries.filter((e) => models.monthKey(e.tx.date) === m);

  const rows = entries.length
    ? entries.map(({ tx, delta, kind }) => {
        const icon = kind === 'expense' ? acc.icon : (kind === 'income'
          ? ((models.sourcesOf(data).find((s) => s.id === tx.source) || {}).icon || '💰')
          : '📥');
        const title = tx.note || (kind === 'expense' ? acc.name
          : kind === 'income' ? models.sourceName(data, tx.source) : '注资');
        const sub = [(tx.date || '').slice(5), kind === 'expense' ? tx.payMethod : (kind === 'income' ? '收入分配' : '注资')]
          .filter(Boolean).join(' · ');
        return `
        <div class="tx-row">
          <div class="tx-icon">${esc(icon)}</div>
          <div class="tx-main">
            <div class="tx-note">${esc(title)}</div>
            <div class="tx-sub">${esc(sub)}</div>
          </div>
          <div class="tx-amount ${delta >= 0 ? 'in' : 'out'}">${delta >= 0 ? '+' : '−'}${esc(models.fmtNum(Math.abs(delta)))}</div>
          ${kind === 'expense' ? `<button class="tx-del" data-del="${esc(tx.id)}" aria-label="删除">✕</button>` : ''}
        </div>`;
      }).join('')
    : `<div class="empty-hint">${state.range === 'month' ? '本月该账户还没有记录' : '还没有记录'}</div>`;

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
    <div class="dh-balance">${esc(models.fmtMoney(row.closing))}</div>
    <div class="dh-grid">
      <div><span>期初</span><b>${esc(models.fmtNum(row.opening))}</b></div>
      <div><span>本月进</span><b class="in">+${esc(models.fmtNum(row.inflow + row.funding))}</b></div>
      <div><span>本月出</span><b class="out">${row.outflow > 0 ? '−' + esc(models.fmtNum(row.outflow)) : '—'}</b></div>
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
    <button class="seg-btn ${state.range === 'month' ? 'sel' : ''}" data-range="month">本月</button>
    <button class="seg-btn ${state.range === 'all' ? 'sel' : ''}" data-range="all">全部</button>
  </div>

  <section class="section">
    <div class="section-head"><h2>账户明细</h2><span class="section-sub">${entries.length} 条</span></div>
    <div class="card list-card">${rows}</div>
  </section>`;
}

export function render(app) {
  return app.param ? renderDetail(app) : renderList(app);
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
  wrap.querySelector('#fund-save').addEventListener('click', async () => {
    const amount = models.round2(parseFloat(wrap.querySelector('#fund-amount').value));
    if (!(amount > 0)) return toast('请输入金额', 'err');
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
      toast(e.message, 'err');
    }
  });
}

export function bind() {
  document.querySelectorAll('[data-goto]').forEach((b) => {
    b.addEventListener('click', () => go(b.dataset.goto));
  });
  document.querySelectorAll('[data-account]').forEach((b) => {
    b.addEventListener('click', () => {
      state.range = 'month';
      go(`account/${b.dataset.account}`);
    });
  });
  document.querySelectorAll('[data-range]').forEach((b) => {
    b.addEventListener('click', () => {
      state.range = b.dataset.range;
      rerender();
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
  document.querySelectorAll('[data-del]').forEach((b) => {
    b.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!confirm('删除这条记录？')) return;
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
