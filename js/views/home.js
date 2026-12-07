/**
 * views/home.js — 首页：本月总览 + 待分配提醒 + 账户余额 + 最近记录
 */

import * as models from '../models.js';
import { esc } from '../charts.js';
import { app, go, deleteTransaction, toast, rerender, setMonth } from '../app.js';
import { txRow, emptyHint } from './txlist.js';
import { openAllocateModal } from './allocate.js';
import { openEditModal } from './edit.js';

export function render(app) {
  const data = app.data;
  const m = app.month;
  const curMonth = models.monthKey(models.todayStr());
  const isCur = m === curMonth;
  const st = models.monthStats(data, m);
  const pending = models.pendingList(data, m);
  const pendingSum = models.round2(pending.reduce((s, t) => s + models.unallocatedOf(t), 0));
  const allocPct = st.income > 0 ? Math.min(100, Math.round((st.allocated / st.income) * 100)) : 0;
  const recent = (data.transactions || [])
    .filter((t) => models.monthKey(t.date) === m)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, 10);

  const accountRows = st.accounts.map((a) => {
    const net = models.round2(a.inflow + a.funding - a.outflow);
    const pct = a.budget > 0 ? Math.min(100, Math.round((a.outflow / a.budget) * 100)) : null;
    return `
    <button class="acct-row" data-account="${esc(a.id)}">
      <span class="acct-ico" style="background:${esc(a.color)}1F">${esc(a.icon)}</span>
      <span class="acct-info">
        <span class="acct-name">${esc(a.name)}</span>
        <span class="acct-bank">${esc(a.bank || '')}${pct !== null ? ` · 预算已用 ${pct}%` : ''}</span>
      </span>
      <span class="acct-num">
        <b>${esc(models.fmtMoney(a.closing))}</b>
        <span class="acct-flow ${net >= 0 ? 'up' : 'down'}">${net >= 0 ? '+' : '−'}${esc(models.fmtNum(Math.abs(net)))} 本月</span>
      </span>
    </button>`;
  }).join('');

  const pendingCard = pending.length
    ? `
    <section class="card pending-card">
      <div class="pending-head">
        <div>
          <div class="pending-label">待分配收入</div>
          <div class="pending-amount">${esc(models.fmtMoney(pendingSum))}</div>
        </div>
        <span class="pending-tip">未进账户</span>
      </div>
      <div class="pending-list">
        ${pending.map((t) => `
          <button class="pending-item" data-alloc-tx="${esc(t.id)}">
            <span class="pi-main">${esc(t.date.slice(5))} · ${esc(models.sourceName(data, t.source))}${t.note ? ' · ' + esc(t.note) : ''}</span>
            <span class="pi-amount">${esc(models.fmtMoney(t.amount))}</span>
            <span class="pi-go">分配 ›</span>
          </button>`).join('')}
      </div>
    </section>`
    : '';

  const listHtml = recent.length ? recent.map((t) => txRow(data, t, { del: true, edit: true })).join('') : emptyHint(`${isCur ? '本月' : '该月'}还没有记录，点下面「记一笔」开始`);

  return `
  <section class="hero">
    <div class="hero-top">
      <button class="hero-month" data-month-pick aria-label="切换月份">
        <span>${esc(models.monthLabel(m))}</span><span class="hm-caret">▾</span>
      </button>
      <div class="hero-right">
        ${isCur ? '' : '<button class="hero-back" data-month-now>回本月</button>'}
        <button class="hero-more" data-goto="reports">统计 ›</button>
      </div>
    </div>
    <div class="hero-label">${isCur ? '本月结余' : '该月结余'}</div>
    <div class="hero-net ${st.net < 0 ? 'neg' : ''}">${esc(models.fmtMoney(st.net))}</div>
    <div class="hero-stats">
      <button class="hs-item hs-btn" data-income-open aria-label="查看收入明细">
        <span class="hs-label">收入 ›</span><b>${esc(models.fmtMoney(st.income))}</b>
      </button>
      <div class="hs-item"><span class="hs-label">支出</span><b>${esc(models.fmtMoney(st.expense))}</b></div>
      <div class="hs-item"><span class="hs-label">结余率</span><b>${st.income > 0 ? st.savingRate + '%' : '—'}</b></div>
    </div>
    <div class="hero-alloc">
      <div class="alloc-bar"><div class="alloc-bar-fill" style="width:${allocPct}%"></div></div>
      <div class="alloc-bar-meta">
        <span>收入分配 ${esc(models.fmtMoney(st.allocated))}</span>
        <span>${st.unallocated > 0.005 ? `待分配 ${esc(models.fmtMoney(st.unallocated))}` : '已全部分配'}</span>
      </div>
    </div>
  </section>

  ${pendingCard}

  <section class="section">
    <div class="section-head"><h2>账户余额</h2><button class="link-btn" data-goto="accounts">账户明细 ›</button></div>
    <div class="card acct-list">
      ${accountRows}
      <div class="asset-line"><span>总资产（含待分配）</span><b>${esc(models.fmtMoney(st.totalAssets))}</b></div>
    </div>
  </section>

  <section class="section">
    <div class="section-head"><h2>${isCur ? '本月记录' : `${Number(m.slice(5))}月记录`}</h2><span class="section-sub">${recent.length ? recent.length + ' 条' : ''}</span></div>
    <div class="card list-card">${listHtml}</div>
  </section>`;
}

/** 月份选择弹窗：点首页左上角的月份打开 */
export function openMonthPicker() {
  const months = models.monthOptions(app.data, { back: 24 });
  const wrap = document.createElement('div');
  wrap.className = 'modal-overlay';
  wrap.innerHTML = `
    <div class="modal-card">
      <div class="modal-title">选择月份</div>
      <div class="modal-sub">查看任意月份的收入、支出、账户余额与记录</div>
      <div class="month-grid">
        ${months.map((k) => `
          <button class="month-cell ${k === app.month ? 'sel' : ''}" data-pick="${esc(k)}">
            <span class="mc-y">${esc(k.slice(0, 4))}</span>
            <span class="mc-m">${Number(k.slice(5))}月</span>
          </button>`).join('')}
      </div>
      <div class="modal-actions">
        <button class="btn outline" id="month-cancel">关闭</button>
      </div>
    </div>`;
  document.body.appendChild(wrap);
  const close = () => wrap.remove();
  wrap.querySelector('#month-cancel').addEventListener('click', close);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  wrap.querySelectorAll('[data-pick]').forEach((b) => {
    b.addEventListener('click', () => {
      close();
      setMonth(b.dataset.pick);
    });
  });
}

/** 某月收入明细弹窗：点首页「收入」或统计页「收入明细」打开 */
export function openIncomeListModal(month) {
  const m = month || app.month;
  const data = app.data;
  const list = (data.transactions || [])
    .filter((t) => t.type === 'income' && models.monthKey(t.date) === m)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0));
  const total = models.round2(list.reduce((s, t) => s + models.round2(t.amount), 0));
  const pendingSum = models.round2(list.reduce((s, t) => s + models.unallocatedOf(t), 0));

  const rows = list.length
    ? list.map((t) => {
        const src = models.sourcesOf(data).find((s) => s.id === t.source) || {};
        const un = models.unallocatedOf(t);
        const sub = [t.date.slice(5), src.name || '收入', un > 0.005 ? `待分配 ${models.fmtMoney(un)}` : '已分配']
          .filter(Boolean).join(' · ');
        return `
        <button class="inc-row" data-income-tx="${esc(t.id)}">
          <span class="tx-icon">${esc(src.icon || '💰')}</span>
          <span class="inc-main">
            <span class="inc-note">${esc(t.note || src.name || '收入')}</span>
            <span class="inc-sub ${un > 0.005 ? 'pending' : ''}">${esc(sub)}</span>
          </span>
          <span class="inc-amt">+${esc(models.fmtNum(t.amount))}</span>
        </button>`;
      }).join('')
    : '<div class="empty-hint">该月还没有收入记录</div>';

  const wrap = document.createElement('div');
  wrap.className = 'modal-overlay';
  wrap.innerHTML = `
    <div class="modal-card">
      <div class="modal-title">${esc(models.monthLabel(m))} 收入明细</div>
      <div class="modal-sub">共 ${list.length} 笔 · 合计 ${esc(models.fmtMoney(total))}${pendingSum > 0.005 ? ` · 待分配 ${esc(models.fmtMoney(pendingSum))}` : ''}</div>
      <div class="inc-list">${rows}</div>
      <div class="inc-foot">点任意一笔可编辑（含重新分配）</div>
      <div class="modal-actions">
        <button class="btn outline" id="inc-close">关闭</button>
        <button class="btn primary" id="inc-new">记收入</button>
      </div>
    </div>`;
  document.body.appendChild(wrap);

  const close = () => wrap.remove();
  wrap.querySelector('#inc-close').addEventListener('click', close);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  wrap.querySelector('#inc-new').addEventListener('click', () => {
    sessionStorage.setItem('ledger:preset', JSON.stringify({ type: 'income' }));
    close();
    go('entry');
  });
  wrap.querySelectorAll('[data-income-tx]').forEach((b) => {
    b.addEventListener('click', () => {
      const id = b.dataset.incomeTx;
      close();
      openEditModal(id);
    });
  });
}

export function bind() {
  document.querySelectorAll('[data-goto]').forEach((b) => {
    b.addEventListener('click', () => go(b.dataset.goto));
  });
  document.querySelectorAll('[data-month-pick]').forEach((b) => {
    b.addEventListener('click', openMonthPicker);
  });
  document.querySelectorAll('[data-month-now]').forEach((b) => {
    b.addEventListener('click', () => setMonth(models.monthKey(models.todayStr())));
  });
  document.querySelectorAll('[data-account]').forEach((b) => {
    b.addEventListener('click', () => go(`account/${b.dataset.account}`));
  });
  document.querySelectorAll('[data-alloc-tx]').forEach((b) => {
    b.addEventListener('click', () => openAllocateModal(b.dataset.allocTx));
  });
  document.querySelectorAll('[data-income-open]').forEach((b) => {
    b.addEventListener('click', (e) => { e.stopPropagation(); openIncomeListModal(); });
  });
  document.querySelectorAll('[data-edit]').forEach((b) => {
    const open = (e) => { e.stopPropagation(); openEditModal(b.dataset.edit); };
    b.addEventListener('click', open);
    b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(e); } });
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
