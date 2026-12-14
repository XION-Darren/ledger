/**
 * views/edit.js — 记录编辑弹窗（首页 / 账户明细共用）
 *
 * 支出：金额、账户、支付方式、日期、备注
 * 收入：金额、来源、日期、备注、分配到账户（可改分配，不填即待分配），
 *       以及分配到的账户里「算哪一类」（仅对有分类的账户显示，如理财的股票/期货/储蓄收益）
 * 注资：金额、账户、日期、备注
 * 余额校准：差额（可负）、账户、日期、备注
 */

import * as models from '../models.js';
import * as categories from '../categories.js';
import { esc } from '../charts.js';
import { app, toast, rerender, editTransaction, deleteTransaction } from '../app.js';

const TYPE_LABEL = { expense: '支出', income: '收入', funding: '注资', adjust: '余额校准' };

const DEL_MSG = {
  expense: '删除这条支出？账户余额会相应恢复。',
  income: '删除这笔收入？它分配到各账户的金额会一并扣回。',
  funding: '删除这条注资？对应账户余额会减回去。',
  adjust: '删除这条余额校准？账户余额会回到校准前的数值。',
};

/**
 * 打开编辑弹窗
 * @param {string} txId 交易 id
 * @param {Function} [onDone] 保存/删除后的回调（默认重绘）
 */
export function openEditModal(txId, onDone) {
  const data = app.data;
  const tx = (data.transactions || []).find((t) => t.id === txId);
  if (!tx) return;

  const accs = models.accountsOf(data);
  const sources = models.sourcesOf(data);
  const pays = models.payMethodsOf(data);
  const isIncome = tx.type === 'income';
  const isFunding = tx.type === 'funding';
  const isAdjust = tx.type === 'adjust';

  let selAcc = isFunding
    ? ((tx.allocations || [])[0] || {}).accountId || accs[0].id
    : (tx.accountId || accs[0].id);
  let selSource = tx.source || (sources[0] || {}).id;
  let selPay = tx.payMethod || pays[0];
  const initAlloc = Object.fromEntries((tx.allocations || []).map((a) => [a.accountId, a.amount]));
  // 手动指定过的分类（理财这类有流入分类的账户才有）
  const initCat = Object.fromEntries(
    (tx.allocations || []).filter((a) => a.categoryId).map((a) => [a.accountId, a.categoryId])
  );

  /* -------- 各区块 -------- */

  const accRow = isIncome ? '' : `
    <div class="field">
      <label>${isAdjust ? '校准账户' : isFunding ? '入到哪个账户' : '支出账户'}</label>
      <div class="chip-row">
        ${accs.map((a) => `<button type="button" class="chip ${selAcc === a.id ? 'sel' : ''}" data-acc="${esc(a.id)}">${esc(a.icon)} ${esc(a.name.replace('账户', ''))}</button>`).join('')}
      </div>
    </div>`;

  const sourceRow = isIncome ? `
    <div class="field">
      <label>收入来源</label>
      <div class="chip-row">
        ${sources.map((s) => `<button type="button" class="chip ${selSource === s.id ? 'sel' : ''}" data-src="${esc(s.id)}">${esc(s.icon)} ${esc(s.name)}</button>`).join('')}
      </div>
    </div>` : '';

  const payRow = tx.type === 'expense' ? `
    <div class="field">
      <label>支付方式</label>
      <div class="chip-row">
        ${pays.map((p) => `<button type="button" class="chip ${selPay === p ? 'sel' : ''}" data-pay="${esc(p)}">${esc(p)}</button>`).join('')}
      </div>
    </div>` : '';

  const catLine = (a) => {
    const cats = categories.catsOf(a.id, 'in');
    if (!cats.length) return '';
    return `
      <div class="alloc-cat-line">
        <span>这笔钱算哪一类</span>
        <select data-cat-for="${esc(a.id)}" aria-label="${esc(a.name)}的分类">
          <option value="">自动（按备注）</option>
          ${cats.map((c) => `<option value="${esc(c.id)}"${initCat[a.id] === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}
        </select>
      </div>`;
  };

  const allocBlock = isIncome ? `
    <div class="alloc-card" style="padding:0;margin-top:10px">
      <div class="alloc-head">
        <span>分配到账户</span>
        <button type="button" class="link-btn" id="edit-auto">按预算填充</button>
      </div>
      <div class="alloc-list">
        ${accs.map((a) => `
          <label class="alloc-row">
            <span class="alloc-ico" style="background:${esc(a.color)}1F">${esc(a.icon)}</span>
            <span class="alloc-name">${esc(a.name)}<span class="alloc-hint">${a.budget > 0 ? `预算 ${models.fmtNum(a.budget)}` : '剩余全放这里'}</span></span>
            <input type="number" inputmode="decimal" min="0" step="0.01" placeholder="0"
              data-alloc="${esc(a.id)}" value="${initAlloc[a.id] !== undefined ? esc(initAlloc[a.id]) : ''}">
          </label>
          ${catLine(a)}`).join('')}
      </div>
      <div class="alloc-sum" id="edit-alloc-sum"></div>
      <div class="alloc-tip">不填就是「待分配」，之后在首页点这笔收入再分配；有分类的账户（如理财）可以在这里直接指定算哪一类，不选就按备注自动归类</div>
    </div>` : '';

  const amountLabel = isAdjust ? '差额（正=补上，负=扣掉）' : '金额';
  const amountVal = tx.amount;

  const wrap = document.createElement('div');
  wrap.className = 'modal-overlay';
  wrap.innerHTML = `
    <div class="modal-card">
      <div class="modal-title">编辑记录</div>
      <div class="modal-sub">${esc(TYPE_LABEL[tx.type] || '记录')} · ${esc(tx.date || '')}</div>

      <div class="form-card" style="margin-top:12px">
        <div class="form-row">
          <label>${esc(amountLabel)}</label>
          <input type="number" inputmode="decimal" step="0.01" id="edit-amount" value="${esc(amountVal)}">
        </div>
        <div class="form-row">
          <label>日期</label>
          <input type="date" id="edit-date" value="${esc(tx.date || models.todayStr())}">
        </div>
        <div class="form-row">
          <label>备注</label>
          <input type="text" id="edit-note" maxlength="200" placeholder="可选" value="${esc(tx.note || '')}">
        </div>
      </div>

      ${accRow}
      ${sourceRow}
      ${payRow}
      ${allocBlock}

      <div class="modal-actions">
        <button type="button" class="btn outline" id="edit-cancel">取消</button>
        <button type="button" class="btn primary" id="edit-save">保存</button>
      </div>
      <button type="button" class="edit-del-btn" id="edit-del">删除这条记录</button>
    </div>`;
  document.body.appendChild(wrap);

  const close = () => wrap.remove();
  const done = () => { close(); if (onDone) onDone(); else rerender(); };

  const amountInput = wrap.querySelector('#edit-amount');
  const allocInputs = [...wrap.querySelectorAll('[data-alloc]')];

  function readAlloc() {
    return allocInputs
      .map((i) => {
        const item = { accountId: i.dataset.alloc, amount: models.round2(parseFloat(i.value)) };
        const sel = wrap.querySelector(`[data-cat-for="${i.dataset.alloc}"]`);
        if (sel && sel.value) item.categoryId = sel.value;
        return item;
      })
      .filter((a) => a.amount > 0);
  }
  function refreshSum() {
    const sumEl = wrap.querySelector('#edit-alloc-sum');
    if (!sumEl) return;
    const amount = models.round2(parseFloat(amountInput.value) || 0);
    const total = models.allocTotal(readAlloc());
    const rest = models.round2(amount - total);
    sumEl.innerHTML = `
      <span>已分配 <b>${esc(models.fmtMoney(total))}</b></span>
      <span class="${rest < -0.005 ? 'negative' : rest > 0.005 ? 'warn' : 'positive'}">${rest < -0.005 ? '超出' : '待分配'} <b>${esc(models.fmtMoney(Math.abs(rest)))}</b></span>`;
  }
  if (isIncome) {
    allocInputs.forEach((i) => i.addEventListener('input', refreshSum));
    amountInput.addEventListener('input', refreshSum);
    wrap.querySelector('#edit-auto').addEventListener('click', () => {
      const amount = models.round2(parseFloat(amountInput.value) || 0);
      if (!(amount > 0)) return toast('先填金额', 'err');
      const plan = models.planAllocation(data, amount);
      allocInputs.forEach((i) => {
        i.value = plan[i.dataset.alloc] !== undefined ? plan[i.dataset.alloc] : '';
      });
      refreshSum();
    });
    refreshSum();
  }

  wrap.querySelectorAll('[data-acc]').forEach((b) => {
    b.addEventListener('click', () => {
      selAcc = b.dataset.acc;
      wrap.querySelectorAll('[data-acc]').forEach((c) => c.classList.toggle('sel', c === b));
    });
  });
  wrap.querySelectorAll('[data-src]').forEach((b) => {
    b.addEventListener('click', () => {
      selSource = b.dataset.src;
      wrap.querySelectorAll('[data-src]').forEach((c) => c.classList.toggle('sel', c === b));
    });
  });
  wrap.querySelectorAll('[data-pay]').forEach((b) => {
    b.addEventListener('click', () => {
      selPay = b.dataset.pay;
      wrap.querySelectorAll('[data-pay]').forEach((c) => c.classList.toggle('sel', c === b));
    });
  });

  wrap.querySelector('#edit-cancel').addEventListener('click', close);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });

  wrap.querySelector('#edit-save').addEventListener('click', async () => {
    const amount = models.round2(parseFloat(amountInput.value));
    const date = wrap.querySelector('#edit-date').value || tx.date;
    const note = wrap.querySelector('#edit-note').value.trim();
    const patch = { date, note };

    if (isAdjust) {
      if (!Number.isFinite(amount) || Math.abs(amount) < 0.005) return toast('校准差额不能为 0', 'err');
      patch.amount = amount;
      patch.accountId = selAcc;
    } else {
      if (!(amount > 0)) return toast('金额要大于 0', 'err');
      patch.amount = amount;
      if (isIncome) {
        patch.source = selSource;
        patch.allocations = readAlloc();
        if (models.allocTotal(patch.allocations) > amount + 0.005) {
          return toast('分配总额超过了收入金额', 'err');
        }
      } else if (isFunding) {
        patch.allocations = [{ accountId: selAcc, amount }];
      } else {
        patch.accountId = selAcc;
        patch.payMethod = selPay;
      }
    }

    try {
      await editTransaction(tx.id, patch);
      close();
      if (isIncome) {
        const rest = models.round2(amount - models.allocTotal(patch.allocations));
        toast(rest > 0.005 ? `已保存，还有 ${models.fmtMoney(rest)} 待分配` : '已保存');
      } else {
        toast('已保存');
      }
      if (onDone) onDone(); else rerender();
    } catch (e) {
      toast(e.message, 'err');
    }
  });

  wrap.querySelector('#edit-del').addEventListener('click', async () => {
    if (!confirm(DEL_MSG[tx.type] || '删除这条记录？')) return;
    try {
      await deleteTransaction(tx.id);
      close();
      toast('已删除');
      if (onDone) onDone(); else rerender();
    } catch (e) {
      toast(e.message, 'err');
    }
  });
}
