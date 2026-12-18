/**
 * views/entry.js — 记一笔：支出 / 收入（含分配到账户）
 */

import * as models from '../models.js';
import * as categories from '../categories.js';
import { esc } from '../charts.js';
import { app, addTransaction, go, toast } from '../app.js';

const state = {
  type: 'expense',
  accountId: 'life',
  amount: '',
  date: models.todayStr(),
  note: '',
  payMethod: models.DEFAULT_PAY_METHODS[0],
  source: models.DEFAULT_INCOME_SOURCES[0].id,
  alloc: {},        // { accountId: '1500' }
  allocCat: {},     // { accountId: 'invest_stock_gain' } 手动指定的账户内分类
  allocTouched: false,
};

function resetState(data) {
  let preset = null;
  try {
    preset = JSON.parse(sessionStorage.getItem('ledger:preset') || 'null');
  } catch { preset = null; }
  sessionStorage.removeItem('ledger:preset');

  state.type = preset?.type || 'expense';
  state.accountId = preset?.accountId || models.accountsOf(data)[0].id;
  state.amount = '';
  state.date = models.todayStr();
  state.note = '';
  state.payMethod = models.payMethodsOf(data)[0];
  state.source = models.sourcesOf(data)[0].id;
  state.alloc = {};
  state.allocCat = {};
  state.allocTouched = false;
}

/* ---------------- 分配区 ---------------- */

/** 有分类的账户（如理财）给一个「算哪一类」的下拉，不填就按备注自动归类 */
function allocCatLine(a) {
  const cats = categories.catsOf(a.id, 'in');
  if (!cats.length) return '';
  return `
    <div class="alloc-cat-line">
      <span>这笔钱算哪一类</span>
      <select data-cat-for="${esc(a.id)}" aria-label="${esc(a.name)}的分类">
        <option value="">自动（按备注）</option>
        ${cats.map((c) => `<option value="${esc(c.id)}"${state.allocCat[a.id] === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}
      </select>
    </div>`;
}

function allocRows(data) {
  return models.accountsOf(data).map((a) => `
    <label class="alloc-row">
      <span class="alloc-ico" style="background:${esc(a.color)}1F">${esc(a.icon)}</span>
      <span class="alloc-name">${esc(a.name)}<span class="alloc-hint">${a.budget > 0 ? `预算 ${models.fmtNum(a.budget)}` : '剩余全放这里'}</span></span>
      <input type="number" inputmode="decimal" min="0" step="0.01" placeholder="0"
        data-alloc="${esc(a.id)}" value="${state.alloc[a.id] !== undefined ? esc(state.alloc[a.id]) : ''}">
    </label>
    ${allocCatLine(a)}`).join('');
}

function allocSummary(data) {
  const total = models.round2(
    Object.values(state.alloc).reduce((s, v) => s + (parseFloat(v) || 0), 0)
  );
  const amount = models.round2(parseFloat(state.amount) || 0);
  const rest = models.round2(amount - total);
  return { total, rest, over: rest < -0.005 };
}

/* ---------------- 渲染 ---------------- */

export function render(app) {
  resetState(app.data);
  return renderBody(app);
}

function renderBody(app) {
  const data = app.data;
  const accs = models.accountsOf(data);
  const m = models.monthKey(models.todayStr());
  const st = models.monthStats(data, m);
  const isIncome = state.type === 'income';

  const accountGrid = isIncome ? '' : `
    <div class="card acct-grid">
      ${accs.map((a) => {
        const row = st.accounts.find((r) => r.id === a.id) || {};
        return `
        <button class="acct-cell ${state.accountId === a.id ? 'sel' : ''}" data-acct="${esc(a.id)}">
          <span class="acct-ico" style="background:${esc(a.color)}1F">${esc(a.icon)}</span>
          <span class="acct-name">${esc(a.name.replace('账户', ''))}</span>
          <span class="acct-bal">${esc(models.fmtNum(row.closing || 0))}</span>
        </button>`;
      }).join('')}
    </div>`;

  const sourceChips = isIncome ? `
    <div class="field">
      <label>收入来源</label>
      <div class="chip-row">
        ${models.sourcesOf(data).map((s) => `<button class="chip ${state.source === s.id ? 'sel' : ''}" data-source="${esc(s.id)}">${esc(s.icon)} ${esc(s.name)}</button>`).join('')}
      </div>
    </div>` : '';

  const allocCard = isIncome ? `
    <div class="card alloc-card">
      <div class="alloc-head">
        <span>分配到账户</span>
        <span class="alloc-head-tools">
          <button class="link-btn" id="entry-auto">按预算填充</button>
          <button class="link-btn" id="entry-sink">剩余→理财</button>
        </span>
      </div>
      <div class="alloc-tip">不填就是「待分配」，之后在首页点这笔收入再分配</div>
      <div class="alloc-list">${allocRows(data)}</div>
      <div class="alloc-sum" id="entry-alloc-sum"></div>
    </div>` : '';

  const curAcct = models.accountMap(data)[state.accountId] || {};
  const tags = !isIncome && curAcct.tags?.length
    ? `<div class="note-tags">
        ${curAcct.tags.map((t) => `<button class="chip ${state.note === t ? 'sel' : ''}" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}
      </div>`
    : '';

  const payRow = isIncome ? '' : `
    <div class="field">
      <label>支付方式</label>
      <div class="chip-row">
        ${models.payMethodsOf(data).map((p) => `<button class="chip ${state.payMethod === p ? 'sel' : ''}" data-pay="${esc(p)}">${esc(p)}</button>`).join('')}
      </div>
    </div>`;

  return `
  <div class="seg">
    <button class="seg-btn ${!isIncome ? 'sel' : ''}" data-type="expense">支出</button>
    <button class="seg-btn ${isIncome ? 'sel' : ''}" data-type="income">收入</button>
  </div>

  <div class="amount-box">
    <div class="amount-display"><span class="amount-cur">¥</span><span id="amount-text">${models.moneyStr(state.amount)}</span></div>
  </div>

  ${accountGrid}
  ${sourceChips}
  ${allocCard}
  ${payRow}

  <div class="card form-card">
    <div class="form-row">
      <label>日期</label>
      <input type="date" id="tx-date" value="${esc(state.date)}">
    </div>
    <div class="form-row">
      <label>备注</label>
      <input type="text" id="tx-note" placeholder="${isIncome ? '如：12月工资' : '可选'}" maxlength="200" value="${esc(state.note)}">
    </div>
    ${tags}
  </div>

  <div class="numpad" id="numpad">
    ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button class="num" data-num="${n}">${n}</button>`).join('')}
    <button class="num" data-num=".">.</button>
    <button class="num" data-num="0">0</button>
    <button class="num del" data-del aria-label="退格">⌫</button>
  </div>

  <button class="btn primary big" id="save-tx">${isIncome ? '保存收入' : '保存支出'}</button>`;
}

/* ---------------- 交互 ---------------- */

function rerenderEntry() {
  const main = document.getElementById('main');
  main.innerHTML = renderBody(app);
  bind(app);
  refreshAlloc();
}

function refreshAlloc() {
  if (state.type !== 'income') return;
  const data = app.data;
  const sumEl = document.getElementById('entry-alloc-sum');
  if (!sumEl) return;
  const { total, rest, over } = allocSummary(data);
  sumEl.innerHTML = `
    <span>已分配 <b>${esc(models.fmtMoney(total))}</b></span>
    <span class="${over ? 'negative' : rest > 0.005 ? 'warn' : 'positive'}">${over ? '超出' : '待分配'} <b>${esc(models.fmtMoney(Math.abs(rest)))}</b></span>`;
}

/** 点「按预算填充」时才算一套方案；用户不动就不填，记为待分配 */
function fillByPlan(byBudget = true) {
  if (state.type !== 'income') return;
  const amount = models.round2(parseFloat(state.amount) || 0);
  if (!(amount > 0)) {
    state.alloc = {};
    document.querySelectorAll('[data-alloc]').forEach((i) => { i.value = ''; });
    return;
  }
  const plan = models.planAllocation(app.data, amount, { byBudget });
  state.alloc = {};
  Object.entries(plan).forEach(([k, v]) => { state.alloc[k] = String(v); });
  document.querySelectorAll('[data-alloc]').forEach((i) => {
    i.value = state.alloc[i.dataset.alloc] !== undefined ? state.alloc[i.dataset.alloc] : '';
  });
}

/** 把待分配余额整笔塞给「无预算账户」（理财） */
function restToSink() {
  if (state.type !== 'income') return;
  const amount = models.round2(parseFloat(state.amount) || 0);
  if (!(amount > 0)) return;
  const accs = models.accountsOf(app.data);
  const sink = accs.find((a) => !(a.budget > 0)) || accs[accs.length - 1];
  if (!sink) return;
  const input = document.querySelector(`[data-alloc="${sink.id}"]`);
  if (!input) return;
  const cur = models.round2(
    [...document.querySelectorAll('[data-alloc]')].reduce((s, i) => {
      if (i === input) return s;
      return s + (parseFloat(i.value) || 0);
    }, 0)
  );
  const rest = models.round2(amount - cur);
  if (rest <= 0.005) return toast('已经分配完了');
  input.value = rest;
  state.alloc[sink.id] = String(rest);
  state.allocTouched = true;
}

export function bind(app) {
  // 类型切换
  document.querySelectorAll('.seg-btn[data-type]').forEach((b) => {
    b.addEventListener('click', () => {
      state.type = b.dataset.type;
      state.note = '';
      state.alloc = {};
      state.allocTouched = false;
      rerenderEntry();
    });
  });

  // 账户选择（支出）
  document.querySelectorAll('[data-acct]').forEach((b) => {
    b.addEventListener('click', () => {
      state.accountId = b.dataset.acct;
      state.note = '';
      rerenderEntry();
    });
  });

  // 收入来源
  document.querySelectorAll('[data-source]').forEach((b) => {
    b.addEventListener('click', () => {
      state.source = b.dataset.source;
      rerenderEntry();
      refreshAlloc();
    });
  });

  // 高频备注词
  document.querySelectorAll('[data-tag]').forEach((b) => {
    b.addEventListener('click', () => {
      state.note = b.dataset.tag;
      const input = document.getElementById('tx-note');
      if (input) input.value = state.note;
      document.querySelectorAll('[data-tag]').forEach((c) => c.classList.toggle('sel', c === b));
    });
  });

  // 支付方式
  document.querySelectorAll('[data-pay]').forEach((b) => {
    b.addEventListener('click', () => {
      state.payMethod = b.dataset.pay;
      document.querySelectorAll('[data-pay]').forEach((c) => c.classList.toggle('sel', c === b));
    });
  });

  // 分配输入
  document.querySelectorAll('[data-alloc]').forEach((i) => {
    i.addEventListener('input', () => {
      state.allocTouched = true;
      state.alloc[i.dataset.alloc] = i.value;
      refreshAlloc();
    });
  });

  // 账户内分类（理财这类有流入分类的账户才有）
  document.querySelectorAll('[data-cat-for]').forEach((s) => {
    s.addEventListener('change', () => { state.allocCat[s.dataset.catFor] = s.value; });
  });

  const autoBtn = document.getElementById('entry-auto');
  if (autoBtn) {
    autoBtn.addEventListener('click', () => {
      state.allocTouched = true;
      fillByPlan(true);
      refreshAlloc();
    });
  }
  const sinkBtn = document.getElementById('entry-sink');
  if (sinkBtn) {
    sinkBtn.addEventListener('click', () => {
      restToSink();
      refreshAlloc();
    });
  }

  // 数字键盘
  const amountText = document.getElementById('amount-text');
  document.querySelectorAll('.num').forEach((b) => {
    b.addEventListener('click', () => {
      const key = b.dataset.del !== undefined ? 'del' : b.dataset.num;
      state.amount = models.pressAmountKey(state.amount, key);
      amountText.textContent = models.moneyStr(state.amount);
      refreshAlloc();
    });
  });

  document.getElementById('tx-date').addEventListener('change', (e) => { state.date = e.target.value; });
  document.getElementById('tx-note').addEventListener('input', (e) => { state.note = e.target.value; });

  const save = document.getElementById('save-tx');
  save.addEventListener('click', async () => {
    if (save.disabled) return;
    const amount = models.round2(parseFloat(state.amount));
    if (!(amount > 0)) return toast('请输入金额', 'err');
    const isIncome = state.type === 'income';
    const allocations = isIncome
      ? models.accountsOf(app.data)
          .map((a) => {
            const item = { accountId: a.id, amount: models.round2(parseFloat(state.alloc[a.id])) };
            if (state.allocCat[a.id]) item.categoryId = state.allocCat[a.id];
            return item;
          })
          .filter((a) => a.amount > 0)
      : [];
    if (isIncome && models.allocTotal(allocations) > amount + 0.005) {
      return toast('分配总额超过了收入金额', 'err');
    }
    save.disabled = true;
    try {
      await addTransaction({
        type: state.type,
        date: state.date || models.todayStr(),
        amount,
        note: state.note,
        payMethod: isIncome ? '' : state.payMethod,
        accountId: isIncome ? undefined : state.accountId,
        source: isIncome ? state.source : undefined,
        allocations,
      });
      if (isIncome) {
        const rest = models.round2(amount - models.allocTotal(allocations));
        toast(rest > 0.005 ? `已记录，还有 ${models.fmtMoney(rest)} 待分配` : '收入已记录并分配');
      } else {
        toast('支出已记录');
      }
      state.amount = '';
      go('home');
    } catch (e) {
      save.disabled = false;
      toast(e.message, 'err');
    }
  });

  refreshAlloc();
}
