/**
 * run-tests.js — 单元测试（Node 直接运行：node tests/run-tests.js）
 * 覆盖 models.js 全部纯逻辑：分配、余额结转、月度核算、核对、迁移、CSV、校验
 */

import assert from 'node:assert/strict';
import * as m from '../js/models.js';
import * as cat from '../js/categories.js';

let passed = 0;
let failed = 0;
const failures = [];
const tests = [];

function test(name, fn) {
  tests.push({ name, fn });
}

async function runAll() {
  for (const t of tests) {
    try {
      await t.fn();
      passed++;
      console.log(`  ✓ ${t.name}`);
    } catch (e) {
      failed++;
      failures.push({ name: t.name, error: e });
      console.error(`  ✗ ${t.name}\n    ${e.message}`);
    }
  }
  console.log(`\n${passed} 通过, ${failed} 失败`);
  if (failed > 0) process.exit(1);
}

/* ---------------- 工具函数 ---------------- */

test('fmtMoney / fmtNum 千分位与负数', () => {
  assert.equal(m.fmtMoney(1234567.8), '¥1,234,567.8');
  assert.equal(m.fmtMoney(0), '¥0');
  assert.equal(m.fmtMoney(12.345), '¥12.35');
  assert.equal(m.fmtMoney(-500.5), '-¥500.5');
  assert.equal(m.fmtNum(-1234.5), '-1,234.5');
});

test('moneyStr 输入框显示', () => {
  assert.equal(m.moneyStr(''), '0');
  assert.equal(m.moneyStr('1500'), '1,500');
  assert.equal(m.moneyStr('1200.'), '1,200.');
  assert.equal(m.moneyStr('0'), '0');
});

test('月份工具', () => {
  assert.equal(m.monthKey('2026-03-14'), '2026-03');
  assert.equal(m.prevMonthKey('2026-01'), '2025-12');
  assert.equal(m.nextMonthKey('2026-12'), '2027-01');
  assert.equal(m.monthLabel('2026-03'), '2026年3月');
  assert.equal(m.daysLeftInMonth('2026-03-30'), 2);
});

test('daysBetween', () => {
  assert.equal(m.daysBetween('2026-01-01', '2026-01-31'), 30);
  assert.equal(m.daysBetween('2026-01-31', '2026-01-01'), -30);
});

/* ---------------- 金额键盘 ---------------- */

test('pressAmountKey 数字/退格/小数/0', () => {
  assert.equal(m.pressAmountKey('', '5'), '5');
  assert.equal(m.pressAmountKey('123', 'del'), '12');
  assert.equal(m.pressAmountKey('', 'del'), '');
  assert.equal(m.pressAmountKey('12', '.'), '12.');
  assert.equal(m.pressAmountKey('12.', '.'), '12.');
  assert.equal(m.pressAmountKey('12.34', '5'), '12.34');
  assert.equal(m.pressAmountKey('0', '5'), '5');
  assert.equal(m.pressAmountKey('0', '0'), '0');
});

/* ---------------- 账本结构 ---------------- */

test('emptyLedger 结构完整（5 个账户 + 3 个收入分类）', () => {
  const l = m.emptyLedger();
  assert.equal(l.version, 2);
  assert.equal(l.accounts.length, 5);
  assert.deepEqual(l.accounts.map((a) => a.id), ['life', 'travel', 'fixed', 'wish', 'invest']);
  assert.equal(l.incomeSources.length, 3);
  assert.ok(Array.isArray(l.transactions));
  assert.ok(l.payMethods.length >= 3);
  assert.deepEqual(l.balances, {});
});

test('默认账户预算与银行符合需求', () => {
  const map = m.accountMap(m.emptyLedger());
  assert.equal(map.life.budget, 1500);
  assert.equal(map.life.bank, '浙商银行');
  assert.equal(map.travel.budget, 3000);
  assert.equal(map.travel.bank, '南京银行');
  assert.equal(map.fixed.budget, 1500);
  assert.equal(map.fixed.bank, '邮储银行');
  assert.equal(map.wish.budget, 500);
  assert.equal(map.invest.budget, 0);
});

/* ---------------- 分配 ---------------- */

test('planAllocation 先按预算填满，剩余进无预算账户', () => {
  const data = m.emptyLedger();
  const plan = m.planAllocation(data, 8000);
  assert.equal(plan.life, 1500);
  assert.equal(plan.travel, 3000);
  assert.equal(plan.fixed, 1500);
  assert.equal(plan.wish, 500);
  assert.equal(plan.invest, 1500); // 8000 - 6500
  assert.equal(m.allocTotal(Object.entries(plan).map(([k, v]) => ({ accountId: k, amount: v }))), 8000);
});

test('planAllocation 收入不够时按优先级递减（固支优先）', () => {
  const plan = m.planAllocation(m.emptyLedger(), 2000);
  assert.equal(plan.fixed, 1500); // 房贷水电优先
  assert.equal(plan.life, 500);
  assert.equal(plan.travel, undefined);
  assert.equal(plan.wish, undefined);
  assert.equal(plan.invest, undefined);
});

test('planAllocation byBudget=false 整笔进理财账户（兼职场景）', () => {
  const plan = m.planAllocation(m.emptyLedger(), 860, { byBudget: false });
  assert.deepEqual(plan, { invest: 860 });
});

test('allocTotal / unallocatedOf / pendingTotal', () => {
  const tx = { type: 'income', amount: 1000, allocations: [{ accountId: 'life', amount: 600 }] };
  assert.equal(m.allocTotal(tx.allocations), 600);
  assert.equal(m.unallocatedOf(tx), 400);
  assert.equal(m.unallocatedOf({ type: 'expense', amount: 100 }), 0);

  const data = {
    transactions: [tx, { type: 'income', amount: 500, allocations: [] }, { type: 'expense', amount: 30 }],
  };
  assert.equal(m.pendingTotal(data), 900);
  assert.equal(m.pendingList(data).length, 2);
});

/* ---------------- 校验 ---------------- */

test('validateTransaction 合法记录', () => {
  const data = m.emptyLedger();
  assert.deepEqual(
    m.validateTransaction({ date: '2026-03-01', type: 'expense', accountId: 'life', amount: 25 }, data),
    []
  );
  assert.deepEqual(
    m.validateTransaction({
      date: '2026-03-01', type: 'income', amount: 1000, source: 'salary',
      allocations: [{ accountId: 'life', amount: 400 }],
    }, data),
    []
  );
});

test('validateTransaction 拒绝非法记录', () => {
  const data = m.emptyLedger();
  assert.ok(m.validateTransaction({ date: 'bad', type: 'expense', accountId: 'life', amount: 1 }, data).length > 0);
  assert.ok(m.validateTransaction({ date: '2026-03-01', type: 'expense', accountId: 'nope', amount: 1 }, data).length > 0);
  assert.ok(m.validateTransaction({ date: '2026-03-01', type: 'expense', accountId: 'life', amount: -5 }, data).length > 0);
  assert.ok(m.validateTransaction({ date: '2026-03-01', type: 'income', amount: 100, source: 'x' }, data).length > 0);
  assert.ok(
    m.validateTransaction({
      date: '2026-03-01', type: 'income', amount: 100, source: 'salary',
      allocations: [{ accountId: 'life', amount: 200 }],
    }, data).length > 0
  );
});

test('normalizeTransaction 规范化与分配过滤', () => {
  const data = m.emptyLedger();
  const t = m.normalizeTransaction({
    type: 'income', date: '2026-03-01', amount: '1000.456', source: 'salary',
    allocations: [{ accountId: 'life', amount: 500 }, { accountId: 'fixed', amount: 0 }, { accountId: '', amount: 10 }],
  }, data);
  assert.equal(t.amount, 1000.46);
  assert.equal(t.allocations.length, 1);
  assert.equal(t.accountId, undefined);

  const e = m.normalizeTransaction({ type: 'expense', date: '2026-03-01', amount: 30, accountId: 'life' }, data);
  assert.equal(e.accountId, 'life');
  assert.equal(e.allocations, undefined);
});

/* ---------------- 月度核算 ---------------- */

function sampleLedger() {
  const data = m.emptyLedger();
  data.transactions = [
    {
      id: 'i1', type: 'income', date: '2026-03-01', amount: 8000, source: 'salary', note: '3月工资',
      allocations: [
        { accountId: 'life', amount: 1500 },
        { accountId: 'travel', amount: 3000 },
        { accountId: 'fixed', amount: 1500 },
        { accountId: 'wish', amount: 500 },
        { accountId: 'invest', amount: 1500 },
      ],
    },
    { id: 'e1', type: 'expense', date: '2026-03-05', amount: 300, accountId: 'life', payMethod: '微信', note: '周末吃饭' },
    { id: 'e2', type: 'expense', date: '2026-03-08', amount: 2000, accountId: 'travel', payMethod: '银行卡', note: '出差' },
    { id: 'e3', type: 'expense', date: '2026-03-10', amount: 600, accountId: 'fixed', payMethod: '银行卡', note: '房贷' },
    { id: 'e4', type: 'expense', date: '2026-03-12', amount: 200, accountId: 'wish', payMethod: '微信', note: '衣服' },
    { id: 'i2', type: 'income', date: '2026-03-15', amount: 1000, source: 'side', note: '外快', allocations: [] },
    { id: 'e0', type: 'expense', date: '2026-02-20', amount: 100, accountId: 'life', note: '上月' },
  ];
  return data;
}

test('monthStats 收入/支出/分配/待分配', () => {
  const st = m.monthStats(sampleLedger(), '2026-03');
  assert.equal(st.income, 9000);
  assert.equal(st.allocated, 8000);
  assert.equal(st.unallocated, 1000);
  assert.equal(st.expense, 3100);
  assert.equal(st.net, 5900);
  assert.equal(st.byAccount.life, 300);
  assert.equal(st.byAccount.travel, 2000);
  assert.equal(st.bySource.salary, 8000);
  assert.equal(st.bySource.side, 1000);
  assert.equal(st.pending.length, 1);
});

test('monthStats 账户期末余额（期初 + 流入 − 流出）', () => {
  const st = m.monthStats(sampleLedger(), '2026-03');
  const get = (id) => st.accounts.find((a) => a.id === id);
  // 2 月那笔 100 元支出使生活的 3 月期初为 -100
  assert.equal(get('life').opening, -100);
  assert.equal(get('life').inflow, 1500);
  assert.equal(get('life').outflow, 300);
  assert.equal(get('life').closing, 1100);
  assert.equal(get('travel').closing, 1000);
  assert.equal(get('fixed').closing, 900);
  assert.equal(get('wish').closing, 300);
  assert.equal(get('invest').closing, 1500);
});

test('monthStats 跨月结转：上月期末 = 本月期初', () => {
  const data = sampleLedger();
  const apr = m.monthStats(data, '2026-04');
  const mar = m.monthStats(data, '2026-03');
  for (const a of mar.accounts) {
    const b = apr.accounts.find((x) => x.id === a.id);
    assert.equal(b.opening, a.closing, `${a.id} 期初应等于上月期末`);
    assert.equal(b.inflow, 0);
    assert.equal(b.outflow, 0);
  }
});

test('monthStats 月初之前的支出计入期初', () => {
  const st = m.monthStats(sampleLedger(), '2026-03');
  const life = st.accounts.find((a) => a.id === 'life');
  // 2 月那笔 100 元支出只影响期初（3 月期初 = -100），不影响 3 月支出
  assert.equal(life.opening, -100);
  assert.equal(life.outflow, 300);
  assert.equal(life.closing, 1100);
});

test('monthStats 注资（funding）只进账户不进收入', () => {
  const data = m.emptyLedger();
  data.transactions = [
    { id: 'f1', type: 'funding', date: '2026-03-02', amount: 200, note: '利息', allocations: [{ accountId: 'invest', amount: 200 }] },
  ];
  const st = m.monthStats(data, '2026-03');
  assert.equal(st.income, 0);
  assert.equal(st.funding, 200);
  assert.equal(st.accounts.find((a) => a.id === 'invest').closing, 200);
});

test('monthStats 期初余额参与计算', () => {
  const data = m.emptyLedger();
  data.accounts = data.accounts.map((a) => (a.id === 'life' ? { ...a, openingBalance: 500 } : a));
  data.transactions = [
    { id: 'e1', type: 'expense', date: '2026-03-05', amount: 300, accountId: 'life' },
  ];
  const st = m.monthStats(data, '2026-03');
  const life = st.accounts.find((a) => a.id === 'life');
  assert.equal(life.opening, 500);
  assert.equal(life.closing, 200);
});

test('totalAssets 含待分配', () => {
  const st = m.monthStats(sampleLedger(), '2026-03');
  // 账户合计 1100+1000+900+300+1500 = 4800，待分配 1000
  assert.equal(st.totalAssets, 5800);
});

/* ---------------- 编辑记录（app.editTransaction 的数据层等价实现） ---------------- */

/** 与 app.js 的 editTransaction 一致：整条重新规范化 + 校验后替换 */
function applyEdit(data, id, patch) {
  const old = data.transactions.find((t) => t.id === id);
  const next = m.normalizeTransaction(
    { ...old, ...patch, id: old.id, type: old.type, createdAt: old.createdAt },
    data
  );
  const errs = m.validateTransaction(next, data);
  if (errs.length) throw new Error(errs.join('；'));
  data.transactions[data.transactions.indexOf(old)] = next;
  return next;
}

test('编辑支出：改金额与账户，统计与账户余额跟着变，其它字段保留', () => {
  const data = m.emptyLedger();
  data.transactions = [
    m.normalizeTransaction({ type: 'expense', date: '2026-03-05', amount: 100, accountId: 'life', note: '午饭', payMethod: '微信' }, data),
  ];
  const id = data.transactions[0].id;
  applyEdit(data, id, { amount: 260, accountId: 'travel' });
  const st = m.monthStats(data, '2026-03');
  assert.equal(st.expense, 260);
  assert.equal(st.accounts.find((a) => a.id === 'life').closing, 0);
  assert.equal(st.accounts.find((a) => a.id === 'travel').closing, -260);
  assert.equal(data.transactions[0].note, '午饭');
  assert.equal(data.transactions[0].payMethod, '微信');
});

test('编辑收入：改分配后待分配与账户余额同步', () => {
  const data = m.emptyLedger();
  data.transactions = [
    m.normalizeTransaction({ type: 'income', date: '2026-03-10', amount: 5000, source: 'salary', allocations: [{ accountId: 'fixed', amount: 3000 }] }, data),
  ];
  const id = data.transactions[0].id;
  assert.equal(m.unallocatedOf(data.transactions[0]), 2000);

  applyEdit(data, id, { allocations: [{ accountId: 'invest', amount: 5000 }] });
  assert.equal(m.unallocatedOf(data.transactions[0]), 0);
  const st = m.monthStats(data, '2026-03');
  assert.equal(st.accounts.find((a) => a.id === 'invest').closing, 5000);
  assert.equal(st.accounts.find((a) => a.id === 'fixed').closing, 0);

  // 分配可以整体清空 → 回到待分配
  applyEdit(data, id, { allocations: [] });
  assert.equal(m.unallocatedOf(data.transactions[0]), 5000);

  assert.throws(
    () => applyEdit(data, id, { allocations: [{ accountId: 'invest', amount: 6000 }] }),
    /分配总额不能超过收入金额/
  );
});

test('编辑注资与校准：金额改动后余额按新值重算', () => {
  const data = m.emptyLedger();
  data.transactions = [
    m.normalizeTransaction({ type: 'funding', date: '2026-03-02', amount: 200, allocations: [{ accountId: 'invest', amount: 200 }] }, data),
  ];
  const fid = data.transactions[0].id;
  applyEdit(data, fid, { amount: 500, allocations: [{ accountId: 'invest', amount: 500 }] });
  assert.equal(m.monthStats(data, '2026-03').accounts.find((a) => a.id === 'invest').closing, 500);

  data.transactions.push(m.normalizeTransaction({ type: 'adjust', date: '2026-03-20', amount: -50, accountId: 'life' }, data));
  const aid = data.transactions[1].id;
  applyEdit(data, aid, { amount: -80 });
  assert.equal(m.monthStats(data, '2026-03').accounts.find((a) => a.id === 'life').closing, -80);
  assert.throws(() => applyEdit(data, aid, { amount: 0 }), /差额为 0/);
});

/* ---------------- 核对 ---------------- */

test('reconcile 四项核对（有未分配时会提醒）', () => {
  const rc = m.reconcile(sampleLedger(), '2026-03');
  assert.equal(rc.checks.length, 4);
  const byId = Object.fromEntries(rc.checks.map((c) => [c.id, c]));
  assert.equal(byId.alloc.ok, false); // 还有 1000 未分配
  assert.equal(byId.balance.ok, true);
  assert.equal(byId.category.ok, true);
  assert.equal(byId.overview.ok, true);
  assert.equal(rc.hasActual, false);
});

test('reconcile 全部分配后第一项通过', () => {
  const rc = m.reconcile(sampleLedger(), '2026-03');
  assert.match(rc.checks[0].detail, /待分配/);
  const data = sampleLedger();
  data.transactions[5].allocations = [{ accountId: 'invest', amount: 1000 }];
  const rc2 = m.reconcile(data, '2026-03');
  assert.equal(rc2.checks[0].ok, true);
  assert.equal(rc2.stats.unallocated, 0);
});

test('reconcile 账实核对：一致 / 有差异', () => {
  const data = sampleLedger();
  m.setActualBalances(data, '2026-03', { life: 1100, travel: 1000, fixed: 900, wish: 300, invest: 1500 });
  const ok = m.reconcile(data, '2026-03');
  assert.equal(ok.hasActual, true);
  assert.equal(ok.checks.find((c) => c.id === 'actual').ok, true);

  m.setActualBalances(data, '2026-03', { travel: 900 });
  const bad = m.reconcile(data, '2026-03');
  const travel = bad.rows.find((r) => r.id === 'travel');
  assert.equal(travel.actual, 900);
  assert.equal(travel.diff, -100);
  assert.equal(bad.checks.find((c) => c.id === 'actual').ok, false);
});

/* ---------------- 余额校准（adjust） ---------------- */

test('adjust 只调账户余额，不进收支统计', () => {
  const data = sampleLedger();
  data.transactions.push({
    id: 'a1', type: 'adjust', date: '2026-03-20', amount: -50, accountId: 'life', note: '余额校准',
  });
  const st = m.monthStats(data, '2026-03');
  const life = st.accounts.find((a) => a.id === 'life');
  assert.equal(life.adjust, -50);
  assert.equal(life.closing, 1050); // 期初 -100（上月支出）+ 分配 1500 − 支出 300 − 校准 50
  assert.equal(st.expense, 3100); // 校准不算支出
  assert.equal(st.income, 9000);
  assert.equal(st.adjust, -50);
});

test('adjust 正向校准补回差额', () => {
  const data = sampleLedger();
  data.transactions.push({ id: 'a1', type: 'adjust', date: '2026-03-20', amount: 80, accountId: 'wish' });
  const st = m.monthStats(data, '2026-03');
  const wish = st.accounts.find((a) => a.id === 'wish');
  assert.equal(wish.closing, 380); // 500 分配 − 200 支出 + 80 校准
  assert.equal(st.adjust, 80);
});

test('adjust 历史月份的校准计入下月期初', () => {
  const data = sampleLedger();
  data.transactions.push({ id: 'a1', type: 'adjust', date: '2026-03-31', amount: 80, accountId: 'wish' });
  const mar = m.monthStats(data, '2026-03').accounts.find((a) => a.id === 'wish');
  const apr = m.monthStats(data, '2026-04').accounts.find((a) => a.id === 'wish');
  assert.equal(mar.closing, apr.opening);
  assert.equal(apr.adjust, 0);
});

test('adjust 校验：差额为 0 拒绝，负数允许', () => {
  const data = m.emptyLedger();
  const zero = m.normalizeTransaction({ type: 'adjust', date: '2026-03-01', amount: 0, accountId: 'life' }, data);
  assert.ok(m.validateTransaction(zero, data).length > 0);
  const bad = m.normalizeTransaction({ type: 'adjust', date: '2026-03-01', amount: 10, accountId: 'nope' }, data);
  assert.ok(m.validateTransaction(bad, data).some((e) => e.includes('账户')));
  const ok = m.normalizeTransaction({ type: 'adjust', date: '2026-03-01', amount: -10, accountId: 'life' }, data);
  assert.equal(m.validateTransaction(ok, data).length, 0);
});

test('adjust 后账实核对差额归零', () => {
  const data = sampleLedger();
  const life = m.monthStats(data, '2026-03').accounts.find((a) => a.id === 'life');
  const target = 1234.5;
  data.transactions.push({
    id: 'a1', type: 'adjust', date: '2026-03-20', amount: m.round2(target - life.closing), accountId: 'life',
  });
  m.setActualBalances(data, '2026-03', { life: target });
  const rc = m.reconcile(data, '2026-03');
  const row = rc.rows.find((r) => r.id === 'life');
  assert.equal(row.closing, target);
  assert.equal(row.diff, 0);
  assert.equal(rc.checks.find((c) => c.id === 'balance').ok, true);
});

/* ---------------- 默认标签 ---------------- */

test('默认标签补齐：差旅含自驾/油费/过路费，且只补一次', () => {
  const data = m.emptyLedger();
  data.accounts = data.accounts.map((a) => (a.id === 'travel' ? { ...a, tags: ['高铁'] } : a));
  data.settings = {};
  const out = m.ensureData(data);
  const travel = out.accounts.find((a) => a.id === 'travel');
  assert.ok(travel.tags.includes('自驾'));
  assert.ok(travel.tags.includes('油费'));
  assert.ok(travel.tags.includes('高铁'));

  // 用户之后手动删掉自驾，再次进入不应被补回
  out.accounts = out.accounts.map((a) => (a.id === 'travel' ? { ...a, tags: ['高铁'] } : a));
  const again = m.ensureData(out);
  assert.ok(!again.accounts.find((a) => a.id === 'travel').tags.includes('自驾'));
});

test('旧 tagSeed 已写入但标签缺失时，仍会补齐（v2.1 清库留下的坑）', () => {
  const data = m.emptyLedger();
  data.accounts = data.accounts.map((a) =>
    a.id === 'travel' ? { ...a, tags: ['高铁', '住宿', '出差餐', '打车', '机酒'] } : a
  );
  data.settings = { tagSeed: 'v2.1' }; // 标记说补过了，实际标签还是旧的
  const out = m.ensureData(data);
  const travel = out.accounts.find((a) => a.id === 'travel');
  assert.ok(travel.tags.includes('自驾'));
  assert.ok(travel.tags.includes('油费'));
  assert.ok(travel.tags.includes('过路费'));
  assert.notEqual(out.settings.tagSeed, 'v2.1');
});

test('monthOptions 含最近月份且不含未来', () => {
  const cur = m.monthKey(m.todayStr());
  const opts = m.monthOptions(m.emptyLedger(), { back: 6 });
  assert.equal(opts[0], cur);
  assert.ok(!opts.some((k) => k > cur));
  assert.equal(opts.length, 6);
});

/* ---------------- 迁移 ---------------- */

test('migrateLedger v1 → v2 账户映射', () => {
  const v1 = {
    version: 1,
    transactions: [
      { id: 'a', type: 'expense', account: 'life', amount: 30, date: '2026-08-02', payMethod: '微信', note: '午饭' },
      { id: 'b', type: 'expense', account: 'fun', amount: 100, date: '2026-08-03', note: '游戏' },
      { id: 'c', type: 'expense', account: 'urgent', amount: 50, date: '2026-08-04', note: '药' },
      { id: 'd', type: 'income', account: 'salary', amount: 8000, date: '2026-08-01' },
      { id: 'e', type: 'income', account: 'bonus', amount: 500, date: '2026-08-05' },
      { id: 'f', type: 'deposit', account: 'wish', amount: 300, date: '2026-08-06', goalId: 'g1' },
    ],
    goals: [{ id: 'g1', name: '旧愿望', target: 1000 }],
  };
  const data = m.migrateLedger(v1);
  assert.equal(data.version, 2);
  assert.equal(data.transactions.length, 6);

  const byId = Object.fromEntries(data.transactions.map((t) => [t.id, t]));
  assert.equal(byId.a.accountId, 'life');
  assert.equal(byId.b.accountId, 'wish');   // 娱乐 → 愿望
  assert.equal(byId.c.accountId, 'life');   // 医疗 → 生活
  assert.equal(byId.d.type, 'income');
  assert.equal(byId.d.source, 'salary');
  assert.deepEqual(byId.d.allocations, []); // 旧收入变待分配
  assert.equal(byId.e.source, 'other');     // 奖金 → 其他收入
  assert.equal(byId.f.type, 'funding');     // 旧愿望存入 → 注资
  assert.equal(byId.f.allocations[0].accountId, 'wish');
  assert.equal(data.goals.length, 1);       // 旧愿望保留不丢
});

test('migrateLedger 对 v2 数据只做字段补全', () => {
  const v2 = m.migrateLedger({ version: 2, transactions: [], accounts: [{ id: 'x', name: '测试' }] });
  assert.equal(v2.version, 2);
  assert.equal(v2.accounts.length, 1);
  assert.equal(v2.accounts[0].budget, 0);
  assert.deepEqual(v2.accounts[0].tags, []);
  assert.ok(Array.isArray(v2.incomeSources) && v2.incomeSources.length === 3);
});

test('migrateLedger 空数据返回空账本', () => {
  assert.equal(m.migrateLedger(null).version, 2);
  assert.equal(m.migrateLedger(undefined).transactions.length, 0);
});

/* ---------------- CSV ---------------- */

test('transactionsCsv 表头与内容', () => {
  const csv = m.transactionsCsv(sampleLedger());
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('日期,类型,账户/来源,金额(元),备注,支付方式,分配明细'));
  assert.ok(csv.includes('-300'));
  assert.ok(csv.includes('生活账户 1500'));
});

test('transactionsCsv 转义与防公式注入', () => {
  const data = m.emptyLedger();
  data.transactions = [
    { id: 'x', type: 'expense', date: '2026-03-01', amount: 10, accountId: 'life', note: '带,逗号"和引号', payMethod: '' },
    { id: 'y', type: 'expense', date: '2026-03-02', amount: 10, accountId: 'life', note: '=HYPERLINK("x")', payMethod: '' },
    { id: 'z', type: 'expense', date: '2026-03-03', amount: 10, accountId: 'life', note: '+SUM(1,1)', payMethod: '' },
  ];
  const csv = m.transactionsCsv(data);
  assert.ok(csv.includes('"带,逗号""和引号"'));
  assert.ok(csv.includes("'=HYPERLINK"));
  assert.ok(csv.includes("'+SUM"));
  assert.ok(csv.includes(',-10,')); // 金额保持数值
});

test('monthSummaryCsv 汇总', () => {
  const csv = m.monthSummaryCsv(sampleLedger(), '2026-03');
  assert.ok(csv.includes('账户,银行,期初(元),本月分配,本月支出,期末(元),预算'));
  assert.ok(csv.includes('本月收入,9000'));
  assert.ok(csv.includes('本月支出,3100'));
  assert.ok(csv.includes('本月结余,5900'));
});

/* ---------------- 小结 ---------------- */

test('generateInsight 空数据', () => {
  const r = m.generateInsight(m.emptyLedger(), '2026-03');
  assert.match(r.summary, /还没有记录/);
  assert.equal(r.advice.length, 0);
});

test('generateInsight 待分配与超预算提醒', () => {
  const data = sampleLedger();
  data.accounts = data.accounts.map((a) => (a.id === 'travel' ? { ...a, budget: 1000 } : a));
  const r = m.generateInsight(data, '2026-03');
  assert.ok(r.advice.some((a) => /待分配/.test(a)));
  assert.ok(r.advice.some((a) => /超预算/.test(a)));
});

/* ---------------- 存储层（mock GitHub） ---------------- */

import { storage } from '../js/storage.js';

function mockLocalStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
}

function mockGitHub({ failFirstPut = false } = {}) {
  let file = null;
  let putCount = 0;
  return async (url, opts = {}) => {
    const method = opts.method || 'GET';
    if (url.includes('/contents/data/ledger.json')) {
      if (method === 'GET') {
        if (!file) return { ok: false, status: 404, json: async () => ({ message: 'Not Found' }) };
        return { ok: true, status: 200, json: async () => ({ content: Buffer.from(JSON.stringify(file.data)).toString('base64'), sha: file.sha }) };
      }
      if (method === 'PUT') {
        putCount++;
        const body = JSON.parse(opts.body);
        if (failFirstPut && putCount === 1) {
          return { ok: false, status: 409, json: async () => ({ message: 'sha mismatch' }) };
        }
        if (file && !body.sha) {
          return { ok: false, status: 422, json: async () => ({ message: "sha wasn't supplied" }) };
        }
        if (file && body.sha && body.sha !== file.sha) {
          return { ok: false, status: 409, json: async () => ({ message: 'sha mismatch' }) };
        }
        const jsonStr = decodeURIComponent(escape(atob(body.content)));
        file = { data: JSON.parse(jsonStr), sha: 'sha-' + putCount };
        return { ok: true, status: 201, json: async () => ({ content: { sha: file.sha } }) };
      }
    }
    if (url.includes('/repos/')) {
      const mt = url.match(/\/repos\/([^/]+)\/([^/?]+)/);
      const full = mt ? `${mt[1]}/${mt[2]}` : 'me/ledger';
      return { ok: true, status: 200, json: async () => ({ full_name: full, private: true, default_branch: 'main' }) };
    }
    return { ok: false, status: 404, json: async () => ({ message: 'not found' }) };
  };
}

function setupStorage(opts) {
  globalThis.localStorage = mockLocalStorage();
  const fetcher = mockGitHub(opts);
  globalThis.fetch = fetcher;
  storage.setConfig({ owner: 'me', repo: 'ledger', token: 'ghp_test' });
  storage.loadLocal();
  return fetcher;
}

async function saveAndSync(data) {
  storage.stage(data);
  return storage.sync();
}

test('storage 未配置时 isConfigured=false', () => {
  globalThis.localStorage = mockLocalStorage();
  storage.setConfig({ owner: '', repo: '', token: '' });
  assert.equal(storage.isConfigured(), false);
});

test('storage save 更新本地缓存并推送远端', async () => {
  setupStorage();
  const data = { version: 2, accounts: [], incomeSources: [], transactions: [{ id: 't1' }], meta: { updatedAt: 1 } };
  const r = await saveAndSync(data);
  assert.ok(r.sha);
  assert.equal(storage.loadLocal().transactions.length, 1);
  const remote = await storage.fetchRemote();
  assert.equal(remote.exists, true);
  assert.equal(remote.data.transactions[0].id, 't1');
});

test('storage sync 远端不存在时保留本地数据，不误报同步成功', async () => {
  setupStorage();
  storage.saveLocal({ version: 2, transactions: [{ id: 'local1' }], meta: { updatedAt: 100 } });
  await assert.rejects(storage.sync(), /未找到云端账本/);
  assert.equal(storage.loadLocal().transactions[0].id, 'local1');
});

test('storage sync 远端更新时覆盖本地', async () => {
  setupStorage();
  await saveAndSync({ version: 2, transactions: [{ id: 'remote1' }], meta: { updatedAt: 999 } });
  storage.saveLocal({ version: 2, transactions: [{ id: 'stale' }], meta: { updatedAt: 1 } });
  const r = await storage.sync();
  assert.equal(r.source, 'remote');
  assert.equal(r.data.transactions[0].id, 'remote1');
});

test('storage pushRemote 409 冲突自动重试', async () => {
  setupStorage({ failFirstPut: true });
  const r = await saveAndSync({ version: 2, transactions: [{ id: 'x' }], meta: { updatedAt: 1 } });
  assert.ok(r.sha);
  const remote = await storage.fetchRemote();
  assert.equal(remote.data.transactions[0].id, 'x');
});

test('storage 连续保存使用上次返回的 SHA', async () => {
  setupStorage();
  const r1 = await saveAndSync({ version: 2, transactions: [{ id: 'a' }], meta: { updatedAt: 1 } });
  assert.ok(r1.sha);
  const r2 = await saveAndSync({ version: 2, transactions: [{ id: 'a' }, { id: 'b' }], meta: { updatedAt: 2 } });
  assert.notEqual(r2.sha, r1.sha);
  const remote = await storage.fetchRemote();
  assert.equal(remote.data.transactions.length, 2);
});

test('storage testConnection 返回仓库信息', async () => {
  setupStorage();
  const info = await storage.testConnection();
  assert.equal(info.ok, true);
  assert.equal(info.fullName, 'me/ledger');
});

test('storage 独立数据仓库配置生效（代码/数据分离）', async () => {
  globalThis.localStorage = mockLocalStorage();
  globalThis.fetch = mockGitHub();
  storage.loadLocal();
  storage.setConfig({ owner: 'me', repo: 'app', token: 'ghp_test', dataOwner: 'me', dataRepo: 'app-data' });
  const r = await saveAndSync({ version: 2, transactions: [{ id: 'a' }], meta: { updatedAt: 1 } });
  assert.ok(r.sha);
  const info = await storage.testConnection();
  assert.equal(info.fullName, 'me/app');
  assert.equal(info.dataRepo, 'me/app-data');
  assert.equal(info.dataPrivate, true);
});

test('storage 数据仓库留空时回退代码仓库', async () => {
  setupStorage();
  await saveAndSync({ version: 2, transactions: [], meta: { updatedAt: 1 } });
  const info = await storage.testConnection();
  assert.equal(info.dataRepo, 'me/ledger');
});

/* ---------------- 账户分类（categories.js） ---------------- */

test('归类：差旅账户五个分类都能命中', () => {
  const c = (t) => cat.classifyText(t, 'travel').name;
  assert.equal(c('南京到上海 高铁票'), '交通费');
  assert.equal(c('如家酒店两晚'), '住宿费');
  assert.equal(c('和客户吃饭'), '餐费');
  assert.equal(c('请客户吃个饭'), '招待费');
  assert.equal(c('打车去机场'), '交通费');
});

test('归类：差旅「充电费」算交通费（新能源车充电）', () => {
  const c = (t) => cat.classifyText(t, 'travel');
  assert.equal(c('充电费 120').name, '交通费');
  assert.equal(c('充电桩充电').name, '交通费');
  assert.equal(c('新能源车充电').name, '交通费');
  assert.equal(c('服务区快充 60').name, '交通费');
  assert.equal(c('充电费').matched, true, '不能只当成模糊描述');
  // 充电宝是日用品，不能被「充电」误判成交通费
  assert.equal(c('买了个充电宝').name, '其它');
  assert.equal(c('充电器').name, '其它');
  // 固支账户同理：充电费算车子，电费仍是水电燃
  assert.equal(cat.classifyText('充电费', 'fixed').name, '车子');
  assert.equal(cat.classifyText('充电宝', 'fixed').name, '其它');
  assert.equal(cat.classifyText('电费', 'fixed').name, '水电燃');
});

test('归类：差旅「水果」算餐费', () => {
  assert.equal(cat.classifyText('水果', 'travel').name, '餐费');
  assert.equal(cat.classifyText('路边买水果 25', 'travel').name, '餐费');
  assert.equal(cat.classifyText('水果店', 'travel').name, '餐费');
  assert.equal(cat.classifyText('果切一盒', 'travel').name, '餐费');
});

test('归类：生活 / 固支 / 愿望', () => {
  assert.equal(cat.classifyText('山姆超市', 'life').name, '超市购物');
  assert.equal(cat.classifyText('周末火锅', 'life').name, '餐饮外食');
  assert.equal(cat.classifyText('电影票两张', 'life').name, '娱乐开销');
  assert.equal(cat.classifyText('洗衣液+纸巾', 'life').name, '日用百货');
  assert.equal(cat.classifyText('房贷月供', 'fixed').name, '房贷');
  assert.equal(cat.classifyText('洗车', 'fixed').name, '车子');
  assert.equal(cat.classifyText('电费', 'fixed').name, '水电燃');
  assert.equal(cat.classifyText('话费充值', 'fixed').name, '话费');
  assert.equal(cat.classifyText('物业费', 'fixed').name, '物业');
  assert.equal(cat.classifyText('给老婆买外套', 'wish').name, '服饰美妆');
  assert.equal(cat.classifyText('同事结婚随礼', 'wish').name, '礼物人情');
  assert.equal(cat.classifyText('给爸妈买保健品', 'wish').name, '孝敬长辈');
});

test('归类：认不出来的一律进「其它」，且标记 matched=false', () => {
  const r = cat.classifyText('随便买个东西', 'life');
  assert.equal(r.name, '其它');
  assert.equal(r.matched, false);
  assert.equal(cat.classifyText('', 'travel').name, '其它');
  assert.equal(cat.classifyText('x', 'not-an-account').name, '其它');
});

test('归类：备注里 #分类 / 【分类】 可强制指定', () => {
  assert.equal(cat.classifyText('#住宿 出差三天', 'travel').name, '住宿费');
  assert.equal(cat.classifyText('【交通费】杂七杂八', 'travel').name, '交通费');
  // 显式标记优先于关键词
  assert.equal(cat.classifyText('#招待费 吃饭', 'travel').name, '招待费');
});

test('归类：理财账户区分流入收益与流出亏损', () => {
  assert.equal(cat.classifyText('股票收益到账', 'invest', 'in').name, '股票收益');
  assert.equal(cat.classifyText('零钱通利息', 'invest', 'in').name, '储蓄收益');
  assert.equal(cat.classifyText('股票亏损割肉', 'invest', 'out').name, '股票亏损');
  assert.equal(cat.classifyText('医院挂号', 'invest', 'out').name, '应急医疗');
  assert.equal(cat.classifyText('信用卡还款', 'invest', 'out').name, '还债');
});

test('分类汇总：金额、占比、条数正确，且只统计该账户', () => {
  const data = m.emptyLedger();
  data.transactions = [
    { id: 'e1', type: 'expense', date: '2026-03-02', amount: 600, accountId: 'travel', note: '高铁票' },
    { id: 'e2', type: 'expense', date: '2026-03-03', amount: 300, accountId: 'travel', note: '如家酒店' },
    { id: 'e3', type: 'expense', date: '2026-03-04', amount: 100, accountId: 'travel', note: '没见过的东西' },
    { id: 'e4', type: 'expense', date: '2026-03-05', amount: 999, accountId: 'life', note: '山姆超市' },
    { id: 'e5', type: 'expense', date: '2026-04-01', amount: 77, accountId: 'travel', note: '打车' },
  ];
  const st = cat.accountCategoryStats(data, 'travel', '2026-03');
  assert.equal(st.out.total, 1000);
  assert.equal(st.out.items.length, 3);
  const byName = Object.fromEntries(st.out.items.map((i) => [i.name, i]));
  assert.equal(byName['交通费'].value, 600);
  assert.equal(byName['住宿费'].value, 300);
  assert.equal(byName['其它'].value, 100);
  assert.equal(byName['交通费'].pct, 60);
  assert.equal(byName['住宿费'].count, 1);

  // 不传月份 = 全部历史
  assert.equal(cat.accountCategoryStats(data, 'travel').out.total, 1077);
});

test('分类汇总：理财账户流入与流出分开统计', () => {
  const data = m.emptyLedger();
  data.transactions = [
    { id: 'i1', type: 'income', date: '2026-03-05', amount: 5000, source: 'salary', note: '股票收益', allocations: [{ accountId: 'invest', amount: 2000 }] },
    { id: 'f1', type: 'funding', date: '2026-03-06', amount: 30, note: '零钱通利息', allocations: [{ accountId: 'invest', amount: 30 }] },
    { id: 'e1', type: 'expense', date: '2026-03-07', amount: 800, accountId: 'invest', note: '医院挂号' },
  ];
  const st = cat.accountCategoryStats(data, 'invest', '2026-03');
  assert.equal(st.in.total, 2030);
  assert.equal(st.out.total, 800);
  assert.equal(st.in.items.find((i) => i.name === '股票收益').value, 2000);
  assert.equal(st.in.items.find((i) => i.name === '储蓄收益').value, 30);
  assert.equal(st.out.items[0].name, '应急医疗');
});

test('分类汇总：每个分类自带可展开的明细清单（统计页就地展开用）', () => {
  const data = m.emptyLedger();
  data.transactions = [
    { id: 'e1', type: 'expense', date: '2026-03-03', amount: 800, accountId: 'travel', note: '如家酒店两晚' },
    { id: 'e2', type: 'expense', date: '2026-03-04', amount: 200, accountId: 'travel', note: '住宿补差价' },
    { id: 'e3', type: 'expense', date: '2026-03-05', amount: 300, accountId: 'travel', note: '打车去机场' },
  ];
  const st = cat.accountCategoryStats(data, 'travel', '2026-03');
  const hotel = st.out.items.find((i) => i.name === '住宿费');
  assert.equal(hotel.count, 2);
  assert.equal(hotel.txs.length, 2, '分类里要带出原始记录，才能就地展开');
  assert.equal(hotel.txs.reduce((s, x) => s + x.amount, 0), hotel.value, '明细金额合计 = 分类金额');
  assert.deepEqual(hotel.txs.map((x) => x.tx.id).sort(), ['e1', 'e2']);
});

test('分类汇总：展开的明细不含别的账户/别的月份', () => {
  const data = m.emptyLedger();
  data.transactions = [
    { id: 'e1', type: 'expense', date: '2026-03-03', amount: 800, accountId: 'travel', note: '如家酒店' },
    { id: 'e2', type: 'expense', date: '2026-04-03', amount: 500, accountId: 'travel', note: '如家酒店' },
    { id: 'e3', type: 'expense', date: '2026-03-03', amount: 100, accountId: 'life', note: '如家酒店' },
  ];
  const st = cat.accountCategoryStats(data, 'travel', '2026-03');
  const hotel = st.out.items.find((i) => i.name === '住宿费');
  assert.equal(hotel.txs.length, 1);
  assert.equal(hotel.txs[0].tx.id, 'e1');
});

test('收入分配可手动指定分类：统计与明细都以它为准', () => {
  const data = m.emptyLedger();
  data.transactions = [
    { id: 'i1', type: 'income', date: '2026-12-05', amount: 5000, source: 'salary', note: '12月工资',
      allocations: [{ accountId: 'invest', amount: 2000, categoryId: 'invest_stock_gain' }] },
    { id: 'i2', type: 'income', date: '2026-12-06', amount: 3000, source: 'side', note: '到账一笔',
      allocations: [{ accountId: 'invest', amount: 3000 }] },
  ];
  const st = cat.accountCategoryStats(data, 'invest', '2026-12');
  assert.equal(st.in.items.find((i) => i.name === '股票收益').value, 2000);
  assert.equal(st.in.items.find((i) => i.name === '其它').value, 3000);
  // 账户明细页与统计页同一口径
  assert.equal(cat.classifyEntry('invest', data.transactions[0], 'in').name, '股票收益');
  assert.equal(cat.classifyEntry('invest', data.transactions[1], 'in').name, '其它');
  // 备注命中关键词时，不指定分类也能归对
  data.transactions[1].note = '零钱通利息';
  assert.equal(cat.classifyEntry('invest', data.transactions[1], 'in').name, '储蓄收益');
});

test('手动分类：id 不存在时回落到按备注自动归类', () => {
  const data = m.emptyLedger();
  const tx = { id: 'i1', type: 'income', date: '2026-12-05', amount: 100, source: 'salary', note: '股票收益到账',
    allocations: [{ accountId: 'invest', amount: 100, categoryId: 'not-exist' }] };
  assert.equal(cat.classifyEntry('invest', tx, 'in').name, '股票收益');
  const st = cat.accountCategoryStats({ ...data, transactions: [tx] }, 'invest', '2026-12');
  assert.equal(st.in.total, 100);
});

test('classifyText 支持强制分类（第四参数）', () => {
  assert.equal(cat.classifyText('随便写点什么', 'invest', 'in', 'invest_future_gain').name, '期货收益');
  assert.equal(cat.classifyText('随便写点什么', 'invest', 'in', 'nope').name, '其它');
  // 没传就还是按备注走
  assert.equal(cat.classifyText('零钱通利息', 'invest', 'in').name, '储蓄收益');
});

test('分配归一化保留手动分类，空值丢弃', () => {
  assert.deepEqual(
    m.normalizeAllocations([
      { accountId: 'invest', amount: 100, categoryId: 'invest_stock_gain' },
      { accountId: 'life', amount: 50, categoryId: '' },
    ]),
    [{ accountId: 'invest', amount: 100, categoryId: 'invest_stock_gain' }, { accountId: 'life', amount: 50 }]
  );
});

import { app, persist, addTransaction, syncNow, cancelRetry } from '../js/app.js';
import * as entry from '../js/views/entry.js';
import * as reports from '../js/views/reports.js';
import * as accounts from '../js/views/accounts.js';

const expense = { type: 'expense', amount: 25, accountId: 'life', note: '午餐', date: '2026-12-01' };
function startApp() {
  const fetcher = setupStorage();
  Object.assign(app, { data: m.emptyLedger(), month: '2026-12', connected: true, pending: false, conflict: false, current: 'entry' });
  globalThis.document = { getElementById: () => null };
  return fetcher;
}

test('记账不等网络，连续保存合并为一个请求，缓存状态不上传', async () => {
  const fetcher = startApp();
  const methods = [];
  globalThis.fetch = (url, opts) => { methods.push(opts.method); return fetcher(url, opts); };
  await addTransaction(expense);
  await addTransaction(expense);
  assert.equal(storage.loadLocal().transactions.length, 2);
  assert.equal(app.pending, true);
  assert.deepEqual(methods, []);
  assert.equal(await syncNow(), true);
  assert.deepEqual(methods, ['GET', 'PUT']);
  const remote = await storage.fetchRemote();
  assert.equal(remote.data.transactions.length, 2);
  assert.equal(remote.data.transactions[0].note, '午餐');
  assert.ok(!('_sync' in remote.data));
  assert.equal(app.pending, false);
});

test('上传期间再记账，旧请求不能清空新修改，同步严格串行', async () => {
  const fetcher = startApp();
  await addTransaction(expense);
  await syncNow();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let puts = 0;
  globalThis.fetch = async (url, opts) => {
    if (opts.method === 'PUT' && ++puts === 1) await gate;
    return fetcher(url, opts);
  };
  await addTransaction(expense);
  const first = syncNow();
  await addTransaction(expense);
  assert.equal(first, syncNow());
  assert.equal(puts, 1);
  release();
  assert.equal(await first, true);
  assert.equal(puts, 2);
  assert.equal((await storage.fetchRemote()).data.transactions.length, 3);
});

test('上传失败返回失败，重启后仍能恢复待同步账本', async () => {
  const fetcher = startApp();
  await addTransaction(expense);
  globalThis.fetch = async () => { throw Error('断网'); };
  assert.equal(await syncNow(), false);
  cancelRetry();
  assert.equal(app.pending, true);
  assert.equal(storage.loadLocal().transactions.length, 1);
  assert.equal(storage.state.dirty, true);
  globalThis.fetch = fetcher;
  assert.equal(await syncNow(), true);
  assert.equal(storage.state.dirty, false);
});

test('多设备冲突保留本机和云端两份数据，重启不会覆盖', async () => {
  startApp();
  await addTransaction(expense);
  await syncNow();
  const other = { ...app.data, transactions: [{ id: 'other' }] };
  await storage.pushRemote(other, storage.state.sha);
  await addTransaction(expense);
  assert.equal(await syncNow(), false);
  assert.equal(app.conflict, true);
  assert.equal(storage.loadLocal().transactions.length, 2);
  assert.equal(await syncNow(), false);
  assert.equal((await storage.fetchRemote()).data.transactions[0].id, 'other');
});

test('启动拉取期间本机记账，不能被云端覆盖', async () => {
  startApp();
  await addTransaction(expense);
  await syncNow();
  await storage.pushRemote({ transactions: [{ id: 'other' }] }, storage.state.sha);
  const pull = syncNow();
  await addTransaction(expense);
  assert.equal(await pull, false);
  cancelRetry();
  assert.equal(storage.loadLocal().transactions.length, 2);
  assert.equal((await storage.fetchRemote()).data.transactions[0].id, 'other');
});

test('写入响应丢失时识别已上传版本，不重复提交', async () => {
  const fetcher = startApp();
  await addTransaction(expense);
  await syncNow();
  await addTransaction(expense);
  globalThis.fetch = async (...args) => { await fetcher(...args); throw Error('响应丢失'); };
  assert.equal(await syncNow(), false);
  globalThis.fetch = fetcher;
  assert.equal(await syncNow(), true);
  assert.equal((await storage.fetchRemote()).data.transactions.length, 2);
});

test('本地空间不足，内存账本和同步状态保持原样', async () => {
  startApp();
  localStorage.setItem = () => { throw Error('QuotaExceededError'); };
  await assert.rejects(addTransaction(expense), /本机保存失败/);
  assert.equal(app.data.transactions.length, 0);
  assert.equal(app.pending, false);
});

test('旧页面不会覆盖其他标签页刚保存的数据', async () => {
  startApp();
  localStorage.setItem('ledger:cache', JSON.stringify({ transactions: [{ id: 'new' }] }));
  await assert.rejects(addTransaction(expense), /刷新/);
  assert.equal(storage.loadLocal().transactions[0].id, 'new');
});

test('超过 1 MB 时按原 SHA 取原始内容', async () => {
  startApp();
  const large = { transactions: Array.from({length: 6000}, (_, id) => ({ id, note: '测试'.repeat(40) })) };
  assert.ok(Buffer.byteLength(JSON.stringify(large)) > 1048576);
  globalThis.fetch = async (url, opts) => {
    if (url.endsWith('ledger.json')) {
      assert.equal(opts.headers.Accept, 'application/vnd.github.object+json');
      return { ok: true, json: async () => ({ encoding: 'none', sha: 'large' }) };
    }
    assert.ok(url.endsWith('/git/blobs/large'));
    assert.equal(opts.headers.Accept, 'application/vnd.github.raw+json');
    return { ok: true, json: async () => large };
  };
  assert.equal((await storage.fetchRemote()).data.transactions.length, 6000);
});

test('保存按钮连点两次只新增一笔', async () => {
  startApp();
  globalThis.sessionStorage = mockLocalStorage();
  globalThis.location = { hash: '#/entry' };
  const nodes = {};
  const node = id => nodes[id] ??= {
    dataset: { num: '2' }, addEventListener(k, fn) { this[k] = fn; }, appendChild() {},
    classList: { add() {} }, remove() {},
  };
  globalThis.document = { getElementById: node, querySelectorAll: q => q === '.num' ? [node('digit')] : [], createElement: node };
  entry.render(app);
  entry.bind(app);
  node('digit').click();
  await Promise.all([node('save-tx').click(), node('save-tx').click()]);
  cancelRetry();
  assert.equal(location.hash, '#/home');
  assert.equal(app.data.transactions.length, 1);
});

test('连续查看报表复用计算，修改后更新，明细只展示当月', async () => {
  startApp();
  app.param = 'life';
  await addTransaction(expense);
  await addTransaction({ ...expense, date: '2026-11-01', note: '上个月' });
  cancelRetry();
  const a = reports.render(app);
  assert.equal(reports.render(app), a);
  assert.ok(accounts.render(app).includes('午餐'));
  assert.ok(!accounts.render(app).includes('上个月'));
  await persist(d => { d.transactions = []; });
  cancelRetry();
  assert.notEqual(reports.render(app), a);
});

test('临时断网后定时补传，不需要再次点击保存', async () => {
  const fetcher = startApp();
  await addTransaction(expense);
  globalThis.fetch = async () => { throw new Error('断网'); };
  assert.equal(await syncNow(), false);
  globalThis.fetch = fetcher;
  await new Promise(resolve => setTimeout(resolve, 3200));
  assert.equal(app.pending, false);
  assert.equal((await storage.fetchRemote()).data.transactions.length, 1);
});

test('旧版本本地缓存升级，在首次拉取前记账不会丢失', async () => {
  startApp();
  const legacy = app.data;
  localStorage.setItem('ledger:cache', JSON.stringify(legacy));
  app.data = storage.loadLocal();
  await storage.pushRemote(legacy, null);
  await addTransaction(expense);
  assert.equal(await syncNow(), true);
  assert.equal((await storage.fetchRemote()).data.transactions.length, 1);
  assert.ok(storage.state.sha);
});

test('版本不同但没有本地修改时只下载，无需重新提交', async () => {
  const fetcher = startApp();
  await addTransaction(expense);
  await syncNow();
  const remote = { ...app.data, transactions: [] };
  await storage.pushRemote(remote, storage.state.sha);
  const methods = [];
  globalThis.fetch = (url, opts) => { methods.push(opts.method); return fetcher(url, opts); };
  assert.equal(await syncNow(), true);
  assert.deepEqual(methods, ['GET']);
  assert.equal(app.data.transactions.length, 0);
});

test('离线未上传时更换目标仓库，不把旧账上传到新仓库', async () => {
  startApp();
  await addTransaction(expense);
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw Error('不应连接'); };
  storage.setConfig({ ...storage.getConfig(), dataRepo: 'family' });
  assert.equal(await syncNow(), false);
  assert.equal(calls, 0);
  assert.equal(storage.state.dirty, true);
});

await runAll();
