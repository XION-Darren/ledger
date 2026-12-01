/**
 * views/allocate.js — 收入分配弹窗（首页待分配、账户页共用）
 */

import * as models from '../models.js';
import { esc } from '../charts.js';
import { app, allocateIncome, toast, rerender } from '../app.js';

/**
 * 打开某笔收入的分配弹窗。
 * @param {string} txId 收入交易 id
 * @param {Function} [onDone] 保存成功后的回调（默认重绘）
 */
export function openAllocateModal(txId, onDone) {
  const tx = app.data.transactions.find((t) => t.id === txId);
  if (!tx) return;

  const accs = models.accountsOf(app.data);
  const has = (tx.allocations || []).length > 0;
  const initial = has
    ? Object.fromEntries((tx.allocations || []).map((a) => [a.accountId, a.amount]))
    : models.planAllocation(app.data, tx.amount, { byBudget: tx.source === 'salary' });

  const rows = accs.map((a) => `
    <label class="alloc-row">
      <span class="alloc-ico" style="background:${esc(a.color)}1F">${esc(a.icon)}</span>
      <span class="alloc-name">${esc(a.name)}<span class="alloc-hint">${esc(a.bank || '')}${a.budget > 0 ? ` · 预算 ${models.fmtNum(a.budget)}` : ''}</span></span>
      <input type="number" inputmode="decimal" min="0" step="0.01" placeholder="0"
        data-alloc="${esc(a.id)}" value="${initial[a.id] !== undefined ? esc(initial[a.id]) : ''}">
    </label>`).join('');

  const wrap = document.createElement('div');
  wrap.className = 'modal-overlay';
  wrap.id = 'alloc-modal';
  wrap.innerHTML = `
    <div class="modal-card">
      <div class="modal-title">分配到账户</div>
      <div class="modal-sub">收入 ${esc(models.fmtMoney(tx.amount))} · ${esc(tx.date)}${tx.note ? ' · ' + esc(tx.note) : ''}</div>
      <div class="alloc-list">${rows}</div>
      <div class="alloc-tools">
        <button class="btn outline small" id="alloc-auto">按预算填充</button>
        <button class="btn outline small" id="alloc-rest">剩余→理财</button>
      </div>
      <div class="alloc-sum">
        <span>已分配 <b id="alloc-sum">0</b></span>
        <span>待分配 <b id="alloc-rest-num">0</b></span>
      </div>
      <div class="modal-actions">
        <button class="btn outline" id="alloc-cancel">取消</button>
        <button class="btn primary" id="alloc-save">保存分配</button>
      </div>
    </div>`;
  document.body.appendChild(wrap);

  const inputs = [...wrap.querySelectorAll('[data-alloc]')];
  const sumEl = wrap.querySelector('#alloc-sum');
  const restEl = wrap.querySelector('#alloc-rest-num');

  function read() {
    const list = inputs
      .map((i) => ({ accountId: i.dataset.alloc, amount: models.round2(parseFloat(i.value)) }))
      .filter((a) => a.amount > 0);
    return list;
  }
  function refresh() {
    const total = models.allocTotal(read());
    const rest = models.round2(tx.amount - total);
    sumEl.textContent = models.fmtMoney(total);
    restEl.textContent = models.fmtMoney(Math.max(0, rest));
    restEl.className = rest < -0.005 ? 'negative' : '';
  }
  function close() {
    wrap.remove();
  }

  inputs.forEach((i) => i.addEventListener('input', refresh));
  refresh();

  wrap.querySelector('#alloc-auto').addEventListener('click', () => {
    const plan = models.planAllocation(app.data, tx.amount);
    inputs.forEach((i) => { i.value = plan[i.dataset.alloc] !== undefined ? plan[i.dataset.alloc] : ''; });
    refresh();
  });

  wrap.querySelector('#alloc-rest').addEventListener('click', () => {
    const total = models.allocTotal(read());
    const rest = models.round2(tx.amount - total);
    if (rest <= 0.005) return toast('已经分配完了');
    const accs2 = models.accountsOf(app.data);
    const sink = accs2.find((a) => !(a.budget > 0)) || accs2[accs2.length - 1];
    const target = inputs.find((i) => i.dataset.alloc === sink.id);
    if (!target) return;
    target.value = models.round2((parseFloat(target.value) || 0) + rest);
    refresh();
  });

  wrap.querySelector('#alloc-cancel').addEventListener('click', close);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });

  wrap.querySelector('#alloc-save').addEventListener('click', async () => {
    const list = read();
    if (models.allocTotal(list) > models.round2(tx.amount) + 0.005) {
      return toast('分配总额超过了收入金额', 'err');
    }
    try {
      await allocateIncome(tx.id, list);
      close();
      const un = models.round2(tx.amount - models.allocTotal(list));
      toast(un > 0.005 ? `已分配 ${models.fmtMoney(models.allocTotal(list))}，还剩 ${models.fmtMoney(un)} 待分配` : '分配完成');
      if (onDone) onDone(); else rerender();
    } catch (e) {
      toast(e.message, 'err');
    }
  });
}
