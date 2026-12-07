/**
 * views/txlist.js — 交易行渲染（首页 / 账户明细共用，纯字符串，无副作用）
 */

import * as models from '../models.js';
import { esc } from '../charts.js';

/**
 * 一条交易记录。
 * @param {object} data 账本
 * @param {object} t 交易
 * @param {{del?: boolean, edit?: boolean}} [opts] del=显示删除按钮，edit=整行可点开编辑
 */
export function txRow(data, t, opts = {}) {
  const accs = models.accountMap(data);
  const day = (t.date || '').slice(5); // MM-DD
  let icon = '📌';
  let title = '';
  let sub = '';
  let amountText = '';
  let amountCls = '';

  if (t.type === 'expense') {
    const a = accs[t.accountId] || {};
    icon = a.icon || '📌';
    title = t.note || a.name || '支出';
    sub = [a.name, day, t.payMethod].filter(Boolean).join(' · ');
    amountText = `-${models.fmtNum(t.amount)}`;
    amountCls = 'out';
  } else if (t.type === 'income') {
    const src = models.sourcesOf(data).find((s) => s.id === t.source) || {};
    icon = src.icon || '💰';
    title = t.note || src.name || '收入';
    const un = models.unallocatedOf(t);
    sub = [src.name, day, un > 0.005 ? `待分配 ${models.fmtMoney(un)}` : '已分配'].filter(Boolean).join(' · ');
    amountText = `+${models.fmtNum(t.amount)}`;
    amountCls = un > 0.005 ? 'in pending' : 'in';
  } else {
    const first = (t.allocations || [])[0];
    const a = accs[first ? first.accountId : ''] || {};
    icon = a.icon || '📥';
    title = t.note || '注资';
    sub = ['注资', day, a.name].filter(Boolean).join(' · ');
    amountText = `+${models.fmtNum(t.amount)}`;
    amountCls = 'in';
  }

  return `
  <div class="tx-row ${opts.edit ? 'editable' : ''}" data-id="${esc(t.id)}"${opts.edit ? ` data-edit="${esc(t.id)}" role="button" tabindex="0"` : ''}>
    <div class="tx-icon">${esc(icon)}</div>
    <div class="tx-main">
      <div class="tx-note">${esc(title)}</div>
      <div class="tx-sub">${esc(sub)}</div>
    </div>
    <div class="tx-amount ${amountCls}">${esc(amountText)}</div>
    ${opts.del ? `<button class="tx-del" data-del="${esc(t.id)}" aria-label="删除">✕</button>` : ''}
  </div>`;
}

/** 空列表提示 */
export function emptyHint(text) {
  return `<div class="empty-hint">${esc(text)}</div>`;
}
