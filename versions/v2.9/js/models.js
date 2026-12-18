/**
 * models.js — 数据模型与纯逻辑（schema v2）
 *
 * 核心闭环：收入 → 分配到账户 → 从对应账户支出 → 月底统计与核对
 * 无 DOM 依赖，可在 Node 中单测。
 *
 * 三种交易：
 *   income  收入：source(收入分类) + allocations[{accountId, amount}]
 *   expense 支出：accountId(从哪个账户扣) + payMethod
 *   funding 注资：只做分配不进收入（用于旧版「存入愿望」迁移、账户余额调整）
 *   adjust  余额校准：amount 可正可负，只调账户余额，不计入收入/支出统计
 *           （每月初拿银行 App 实际余额对账，差额记一条，账面即与实际一致）
 */

export const SCHEMA_VERSION = 2;

/** 默认标签种子版本：改默认快捷标签时同步改这里，老账本会自动补齐一次 */
const TAG_SEED = 'v2.2';

/** 默认账户：资金容器（不是消费分类），每个账户对应一张真实的卡/零钱通
 *  priority：收入不够填满所有预算时，按这个顺序优先分配（数字小的先拿钱）
 */
export const DEFAULT_ACCOUNTS = [
  {
    id: 'life', name: '生活账户', bank: '浙商银行', icon: '🍜', color: '#34C759',
    budget: 1500, openingBalance: 0, priority: 2, desc: '周末吃饭 + 日常基本购物',
    tags: ['买菜', '吃饭', '超市', '日用品', '水果'],
  },
  {
    id: 'travel', name: '差旅账户', bank: '南京银行', icon: '🚄', color: '#007AFF',
    budget: 3000, openingBalance: 0, priority: 3, desc: '每月出差的吃喝住行',
    tags: ['高铁', '住宿', '出差餐', '打车', '机酒', '自驾', '油费', '过路费'],
  },
  {
    id: 'fixed', name: '固支账户', bank: '邮储银行', icon: '🏠', color: '#FF9500',
    budget: 1500, openingBalance: 0, priority: 1, desc: '房贷 + 租电 + 水电燃气 + 话费',
    tags: ['房贷', '电费', '水费', '燃气', '话费', '物业'],
  },
  {
    id: 'wish', name: '愿望账户', bank: '微信零钱通 · 大号', icon: '🎁', color: '#AF52DE',
    budget: 500, openingBalance: 0, priority: 4, desc: '衣服、礼品、人情份子',
    tags: ['衣服', '礼品', '份子钱', '聚餐', '孝敬'],
  },
  {
    id: 'invest', name: '理财账户', bank: '微信零钱通 · 小号', icon: '📈', color: '#0A84FF',
    budget: 0, openingBalance: 0, priority: 9, desc: '剩余资金池：理财 / 还债 / 应急',
    tags: ['理财', '还款', '应急', '存入'],
  },
];

/** 默认收入分类 */
export const DEFAULT_INCOME_SOURCES = [
  { id: 'salary', name: '工资收入', icon: '💼', color: '#34C759' },
  { id: 'side', name: '兼职收入', icon: '🛠️', color: '#BF5AF2' },
  { id: 'other', name: '其他收入', icon: '💰', color: '#8E8E93' },
];

export const DEFAULT_PAY_METHODS = ['微信', '支付宝', '银行卡', '云闪付', '现金'];

export const TX_TYPES = { income: '收入', expense: '支出', funding: '注资' };

/* ---------------- 通用工具 ---------------- */

export const uid = (prefix) =>
  `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export function round2(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.round(v * 100) / 100;
}

export function todayStr(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return d.toISOString().slice(0, 10);
}

export function monthKey(dateStr) {
  return (dateStr || '').slice(0, 7); // "2026-12"
}

export function prevMonthKey(m) {
  const [y, mo] = (m || monthKey(todayStr())).split('-').map(Number);
  const d = new Date(y, mo - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function nextMonthKey(m) {
  const [y, mo] = (m || monthKey(todayStr())).split('-').map(Number);
  const d = new Date(y, mo, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function monthLabel(m) {
  const [y, mo] = (m || '').split('-');
  return `${y}年${Number(mo)}月`;
}

/** 金额键盘按键处理（纯函数）。key ∈ {'0'..'9', '.', 'del'} */
export function pressAmountKey(amount, key) {
  const cur = String(amount ?? '');
  if (key === 'del') return cur.slice(0, -1);
  if (key === '.') {
    if (cur.includes('.')) return cur;
    return cur + '.';
  }
  if (cur.includes('.') && cur.split('.')[1].length >= 2) return cur;
  if (cur === '0' && key === '0') return cur;
  if (cur === '0') return key;
  return cur + key;
}

export function fmtMoney(n, currency = '¥') {
  const v = round2(n);
  const sign = v < 0 ? '-' : '';
  return `${sign}${currency}${Math.abs(v).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

/** 不带货币符号的千分位 */
export function fmtNum(n) {
  const v = round2(n);
  const sign = v < 0 ? '-' : '';
  return `${sign}${Math.abs(v).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

/** 输入框金额字符串 → 千分位显示（保留用户正在输入的小数点） */
export function moneyStr(amount) {
  if (amount === '' || amount === null || amount === undefined) return '0';
  const [i, d] = String(amount).split('.');
  const int = (i || '0').replace(/^0+(?=\d)/, '');
  return `${(int.replace(/\B(?=(\d{3})+(?!\d))/g, ',') || '0')}${d !== undefined ? '.' + d : ''}`;
}

export function daysBetween(fromStr, toStr) {
  const a = new Date(fromStr).getTime();
  const b = new Date(toStr).getTime();
  return Math.round((b - a) / 86400000);
}

/** 本月还剩几天（含今天） */
export function daysLeftInMonth(today) {
  const t = today || todayStr();
  const [y, mo] = t.split('-').map(Number);
  const last = new Date(y, mo, 0).getDate();
  return Math.max(0, last - Number(t.slice(8, 10)) + 1);
}

/* ---------------- 账本结构 ---------------- */

export function emptyLedger() {
  return {
    version: SCHEMA_VERSION,
    accounts: DEFAULT_ACCOUNTS.map((a) => ({ ...a, tags: [...a.tags] })),
    incomeSources: DEFAULT_INCOME_SOURCES.map((s) => ({ ...s })),
    payMethods: [...DEFAULT_PAY_METHODS],
    transactions: [],
    balances: {}, // { '2026-12': { life: 1234.5 } } 月底实填的实际余额（对账用）
    goals: [], // 旧版愿望目标：保留不展示，避免数据丢失
    settings: {},
    meta: { createdAt: Date.now(), updatedAt: Date.now(), nextId: 1 },
  };
}

/** 补全 v2 账本可能缺失的字段（用户手改过 / 云端旧结构） */
export function ensureData(raw) {
  const base = emptyLedger();
  if (!raw || typeof raw !== 'object') return base;
  const data = {
    ...base,
    ...raw,
    version: SCHEMA_VERSION,
    accounts: Array.isArray(raw.accounts) && raw.accounts.length ? raw.accounts : base.accounts,
    incomeSources: Array.isArray(raw.incomeSources) && raw.incomeSources.length ? raw.incomeSources : base.incomeSources,
    payMethods: Array.isArray(raw.payMethods) && raw.payMethods.length ? raw.payMethods : base.payMethods,
    transactions: Array.isArray(raw.transactions) ? raw.transactions : [],
    balances: raw.balances && typeof raw.balances === 'object' ? raw.balances : {},
    goals: Array.isArray(raw.goals) ? raw.goals : [],
    settings: raw.settings && typeof raw.settings === 'object' ? raw.settings : {},
    meta: { ...base.meta, ...(raw.meta || {}) },
  };
  // 账户字段补全（老账户可能缺 bank/budget/tags/priority）
  data.accounts = data.accounts.map((a) => ({
    id: a.id,
    name: a.name || a.id,
    bank: a.bank || '',
    icon: a.icon || '💳',
    color: a.color || '#8E8E93',
    budget: round2(a.budget),
    openingBalance: round2(a.openingBalance),
    priority: Number.isFinite(Number(a.priority)) ? Number(a.priority) : 99,
    desc: a.desc || '',
    tags: Array.isArray(a.tags) ? [...a.tags] : [],
  }));
  // 默认快捷标签补齐（v2.1：差旅加了自驾/油费/过路费）。只在首次升级时补一次，
  // 之后用户自己增删标签不会被覆盖。
  if (data.settings.tagSeed !== TAG_SEED) {
    data.accounts = data.accounts.map((a) => {
      const def = DEFAULT_ACCOUNTS.find((d) => d.id === a.id);
      if (!def) return a;
      const missing = def.tags.filter((t) => !a.tags.includes(t));
      return missing.length ? { ...a, tags: [...a.tags, ...missing] } : a;
    });
    data.settings.tagSeed = TAG_SEED;
  }
  return data;
}

/** v1（消费分类账户）→ v2（资金容器账户）迁移 */
const V1_EXPENSE_MAP = {
  life: 'life',   // 生活 → 生活
  study: 'life',  // 学习买书 → 生活
  fun: 'wish',    // 娱乐非必要 → 愿望
  urgent: 'life', // 医疗意外 → 生活
  wish: 'wish',   // 愿望 → 愿望
  other: 'life',  // 兜底 → 生活
};
const V1_INCOME_MAP = { salary: 'salary', side: 'side', bonus: 'other', invest: 'other', otherIn: 'other' };

export function migrateLedger(raw) {
  if (!raw || typeof raw !== 'object') return emptyLedger();
  if (Number(raw.version) >= SCHEMA_VERSION) return ensureData(raw);

  const data = emptyLedger();
  data.meta = { ...data.meta, ...(raw.meta || {}) };
  data.goals = Array.isArray(raw.goals) ? raw.goals : [];
  data.settings = raw.settings || {};

  for (const t of raw.transactions || []) {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(t.date || '') ? t.date : todayStr();
    const amount = round2(t.amount);
    if (!(amount > 0)) continue;

    if (t.type === 'expense') {
      data.transactions.push({
        id: t.id || uid('t'),
        type: 'expense',
        date,
        amount,
        accountId: V1_EXPENSE_MAP[t.account] || 'life',
        note: t.note || '',
        payMethod: t.payMethod || '',
        createdAt: t.createdAt || Date.now(),
        updatedAt: Date.now(),
      });
    } else if (t.type === 'income') {
      // 旧版收入不进账户：迁移后为「待分配」，由用户在首页分配
      data.transactions.push({
        id: t.id || uid('t'),
        type: 'income',
        date,
        amount,
        source: V1_INCOME_MAP[t.account] || 'other',
        allocations: [],
        note: t.note || '',
        payMethod: '',
        createdAt: t.createdAt || Date.now(),
        updatedAt: Date.now(),
      });
    } else if (t.type === 'deposit') {
      // 旧版「存入愿望」= 只往愿望账户放钱，不算收入
      data.transactions.push({
        id: t.id || uid('t'),
        type: 'funding',
        date,
        amount,
        allocations: [{ accountId: 'wish', amount }],
        note: t.note || '（旧版愿望存入）',
        payMethod: '',
        createdAt: t.createdAt || Date.now(),
        updatedAt: Date.now(),
      });
    }
  }
  return ensureData(data);
}

/* ---------------- 取用 ---------------- */

export function accountsOf(data) {
  const list = data && Array.isArray(data.accounts) && data.accounts.length ? data.accounts : DEFAULT_ACCOUNTS;
  return list;
}

export function accountMap(data) {
  const out = {};
  for (const a of accountsOf(data)) out[a.id] = a;
  return out;
}

export function sourcesOf(data) {
  return data && Array.isArray(data.incomeSources) && data.incomeSources.length ? data.incomeSources : DEFAULT_INCOME_SOURCES;
}

export function sourceName(data, id) {
  const s = sourcesOf(data).find((x) => x.id === id);
  return s ? s.name : (id || '收入');
}

export function payMethodsOf(data) {
  return data && Array.isArray(data.payMethods) && data.payMethods.length ? data.payMethods : DEFAULT_PAY_METHODS;
}

export function accountName(data, id) {
  const a = accountMap(data)[id];
  return a ? a.name : (id || '—');
}

/* ---------------- 分配 ---------------- */

export function allocTotal(allocations) {
  let s = 0;
  for (const a of allocations || []) s += round2(a.amount);
  return round2(s);
}

/** 收入里还没分配出去的金额 */
export function unallocatedOf(tx) {
  if (!tx || tx.type !== 'income') return 0;
  return Math.max(0, round2(round2(tx.amount) - allocTotal(tx.allocations)));
}

/** 全部历史待分配金额（钱已到账但还没归入任何账户） */
export function pendingTotal(data) {
  let s = 0;
  for (const t of (data && data.transactions) || []) s += unallocatedOf(t);
  return round2(s);
}

/**
 * 分配方案。
 * byBudget=true：固定额账户先按预算填满，剩下的全给「无预算账户」（理财）—— 工资场景
 * byBudget=false：整笔进「无预算账户」—— 兼职/其他收入场景
 * @returns {Object} { [accountId]: amount }
 */
export function planAllocation(data, amount, { byBudget = true } = {}) {
  const accs = accountsOf(data);
  const out = {};
  const sink = accs.find((a) => !(a.budget > 0)) || accs[accs.length - 1];
  if (!byBudget) {
    if (sink) out[sink.id] = round2(amount);
    return out;
  }
  let left = round2(amount);
  const ordered = [...accs].sort((a, b) => (a.priority || 99) - (b.priority || 99));
  for (const a of ordered) {
    if (!(a.budget > 0)) continue;
    const v = round2(Math.min(a.budget, left));
    if (v > 0) {
      out[a.id] = v;
      left = round2(left - v);
    }
  }
  if (left > 0 && sink) out[sink.id] = round2((out[sink.id] || 0) + left);
  return out;
}

/** 待分配的收入列表（按月，不含该月之后的） */
export function pendingList(data, month) {
  return ((data && data.transactions) || [])
    .filter((t) => t.type === 'income' && unallocatedOf(t) > 0.005)
    .filter((t) => !month || monthKey(t.date) <= month)
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

/* ---------------- 校验与规范化 ---------------- */

export function normalizeAllocations(list) {
  return (list || [])
    .map((a) => {
      const out = { accountId: a.accountId, amount: round2(a.amount) };
      // 用户手动指定的分类（可选，如理财账户的「股票收益」）；不填就按备注自动归类
      if (a.categoryId) out.categoryId = String(a.categoryId);
      return out;
    })
    .filter((a) => a.accountId && a.amount > 0);
}

export function normalizeTransaction(raw, data) {
  const t = {
    id: raw.id || uid('t'),
    type: raw.type,
    date: raw.date || todayStr(),
    amount: round2(raw.amount),
    note: (raw.note || '').trim().slice(0, 200),
    payMethod: raw.payMethod || '',
    createdAt: raw.createdAt || Date.now(),
    updatedAt: Date.now(),
  };
  if (raw.type === 'adjust') {
    // 余额校准：amount 带符号（正=账面少了补上，负=账面多了扣掉），只影响该账户余额
    t.accountId = raw.accountId;
    t.source = undefined;
    t.allocations = undefined;
    t.payMethod = '';
    return t;
  }
  if (raw.type === 'expense') {
    t.accountId = raw.accountId;
    t.source = undefined;
    t.allocations = undefined;
  } else {
    t.source = raw.type === 'income' ? (raw.source || (sourcesOf(data)[0] || {}).id) : undefined;
    t.allocations = normalizeAllocations(raw.allocations);
    t.accountId = undefined;
    t.payMethod = '';
  }
  return t;
}

export function validateTransaction(t, data) {
  const errs = [];
  if (!t || typeof t !== 'object') return ['交易对象无效'];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t.date || '')) errs.push('日期格式应为 YYYY-MM-DD');
  if (!['income', 'expense', 'funding', 'adjust'].includes(t.type)) errs.push('类型无效');
  if (t.type === 'adjust') {
    if (!accountMap(data)[t.accountId]) errs.push('请选择账户');
    if (!Number.isFinite(Number(t.amount)) || Math.abs(Number(t.amount)) < 0.005) errs.push('校准差额为 0，无需记录');
    return errs;
  }
  if (!Number.isFinite(Number(t.amount)) || Number(t.amount) <= 0) errs.push('金额须为正数');

  if (t.type === 'expense') {
    if (!accountMap(data)[t.accountId]) errs.push('请选择支出账户');
  } else {
    const total = allocTotal(t.allocations);
    if (t.type === 'income') {
      if (!sourcesOf(data).some((s) => s.id === t.source)) errs.push('请选择收入来源');
      if (total > round2(t.amount) + 0.005) errs.push('分配总额不能超过收入金额');
    } else {
      if (!(total > 0)) errs.push('注资金额须大于 0');
      if (Math.abs(total - round2(t.amount)) > 0.005) errs.push('注资金额与收入金额不一致');
    }
    for (const a of t.allocations || []) {
      if (!accountMap(data)[a.accountId]) errs.push('分配账户无效');
    }
  }
  return errs;
}

/* ---------------- 月度核算 ---------------- */

/**
 * 某月的完整账目。
 * @returns {{
 *   month, income, allocated, unallocated, expense, funding, net, savingRate,
 *   bySource, byAccount, accounts:Array, pending:Array
 * }}
 */
export function monthStats(data, month) {
  const m = month || monthKey(todayStr());
  const accs = accountsOf(data);
  const opening = {};
  const inflow = {};
  const outflow = {};
  const fund = {};
  const adj = {};
  for (const a of accs) {
    opening[a.id] = round2(a.openingBalance);
    inflow[a.id] = 0;
    outflow[a.id] = 0;
    fund[a.id] = 0;
    adj[a.id] = 0;
  }

  const st = {
    month: m, income: 0, allocated: 0, unallocated: 0, expense: 0, funding: 0, adjust: 0,
    net: 0, savingRate: 0, bySource: {}, byAccount: {}, accounts: [], pending: [],
  };

  for (const tx of (data && data.transactions) || []) {
    const mk = monthKey(tx.date);
    if (!mk || mk > m) continue; // 该月之后的不影响期初与本月
    const before = mk < m;
    const amt = round2(tx.amount);

    if (tx.type === 'expense') {
      const id = tx.accountId;
      if (id in outflow) {
        if (before) opening[id] -= amt;
        else outflow[id] += amt;
      }
      if (!before) {
        st.expense = round2(st.expense + amt);
        st.byAccount[id] = round2((st.byAccount[id] || 0) + amt);
      }
      continue;
    }

    // 余额校准：只调账户余额，不进收入/支出统计
    if (tx.type === 'adjust') {
      const id = tx.accountId;
      if (id in adj) {
        if (before) opening[id] += amt;
        else adj[id] += amt;
      }
      if (!before) st.adjust = round2(st.adjust + amt);
      continue;
    }

    // income / funding
    for (const al of tx.allocations || []) {
      const id = al.accountId;
      if (!(id in inflow)) continue;
      const v = round2(al.amount);
      if (before) opening[id] += v;
      else if (tx.type === 'income') inflow[id] += v;
      else fund[id] += v;
    }

    if (!before) {
      if (tx.type === 'income') {
        st.income = round2(st.income + amt);
        st.allocated = round2(st.allocated + allocTotal(tx.allocations));
        st.unallocated = round2(st.unallocated + unallocatedOf(tx));
        st.bySource[tx.source] = round2((st.bySource[tx.source] || 0) + amt);
        if (unallocatedOf(tx) > 0.005) st.pending.push(tx);
      } else {
        st.funding = round2(st.funding + amt);
      }
    }
  }

  st.accounts = accs.map((a) => {
    const op = round2(opening[a.id]);
    const inf = round2(inflow[a.id]);
    const fnd = round2(fund[a.id]);
    const out = round2(outflow[a.id]);
    const ad = round2(adj[a.id]);
    return {
      id: a.id, name: a.name, bank: a.bank, icon: a.icon, color: a.color,
      budget: round2(a.budget), desc: a.desc || '',
      opening: op, inflow: inf, funding: fnd, outflow: out, adjust: ad,
      closing: round2(op + inf + fnd + ad - out),
    };
  });

  st.net = round2(st.income - st.expense);
  st.savingRate = st.income > 0 ? Math.round((st.net / st.income) * 100) : 0;
  st.totalAssets = round2(st.accounts.reduce((s, a) => s + a.closing, 0) + pendingTotal(data));
  return st;
}

/** 历史所有月份的键（含本月），升序 */
export function allMonths(data) {
  const set = new Set([monthKey(todayStr())]);
  for (const t of (data && data.transactions) || []) {
    const mk = monthKey(t.date);
    if (mk) set.add(mk);
  }
  return [...set].sort();
}

/**
 * 月份选择器用的候选月：有记录的月份 + 最近 back 个月，降序（最新的在前）。
 * 未来的月份不出现。
 */
export function monthOptions(data, { back = 24 } = {}) {
  const cur = monthKey(todayStr());
  const set = new Set();
  for (const t of (data && data.transactions) || []) {
    const mk = monthKey(t.date);
    if (mk && mk <= cur) set.add(mk);
  }
  let k = cur;
  for (let i = 0; i < back; i++) {
    set.add(k);
    k = prevMonthKey(k);
  }
  return [...set].sort().reverse();
}

/* ---------------- 月底核对 ---------------- */

/**
 * 四条核对 + 账实对照。
 * checks[].ok=false 表示需要关注（不是系统错误，而是账没对平）
 */
export function reconcile(data, month, stats = monthStats) {
  const m = month || monthKey(todayStr());
  const st = stats(data, m);
  const actualList = (data && data.balances && data.balances[m]) || {};

  const rows = st.accounts.map((a) => {
    const rawActual = actualList[a.id];
    const has = rawActual !== undefined && rawActual !== null && rawActual !== '' && Number.isFinite(Number(rawActual));
    const actual = has ? round2(rawActual) : null;
    return { ...a, actual, diff: has ? round2(actual - a.closing) : null };
  });

  const sumIn = round2(rows.reduce((s, r) => s + r.inflow, 0));
  const sumOut = round2(rows.reduce((s, r) => s + r.outflow, 0));
  const balanceOk = rows.every(
    (r) => Math.abs(round2(r.opening + r.inflow + r.funding + (r.adjust || 0) - r.outflow) - r.closing) < 0.01
  );
  const filled = rows.filter((r) => r.diff !== null);
  const actualOk = filled.length > 0 && filled.every((r) => Math.abs(r.diff) < 0.01);

  const checks = [
    {
      id: 'alloc',
      label: '收入总额 = 各账户分配总额',
      ok: st.unallocated < 0.01,
      detail: st.unallocated > 0.005
        ? `收入 ${fmtMoney(st.income)} = 已分配 ${fmtMoney(st.allocated)} + 待分配 ${fmtMoney(st.unallocated)}`
        : `收入 ${fmtMoney(st.income)}，已全部分配到账户`,
    },
    {
      id: 'balance',
      label: '期初 + 本月分配 − 本月支出 = 期末',
      ok: balanceOk,
      detail: balanceOk
        ? `${rows.length} 个账户逐个校验通过（分配合计 ${fmtMoney(sumIn)}）`
        : '存在账户余额不平，请检查记录',
    },
    {
      id: 'category',
      label: '支出分类汇总 = 各账户扣减',
      ok: Math.abs(sumOut - st.expense) < 0.01,
      detail: `支出 ${fmtMoney(st.expense)} = 各账户扣减合计 ${fmtMoney(sumOut)}`,
    },
    {
      id: 'overview',
      label: '总收入 − 总支出 = 本月结余',
      ok: st.net >= 0,
      detail: `${fmtMoney(st.income)} − ${fmtMoney(st.expense)} = ${fmtMoney(st.net)}`,
    },
  ];

  if (filled.length) {
    checks.push({
      id: 'actual',
      label: '账面余额 = 实际余额（账实核对）',
      ok: actualOk,
      detail: actualOk
        ? `已录入 ${filled.length} 个账户的实际余额，全部一致`
        : `${filled.filter((r) => Math.abs(r.diff) >= 0.01).length} 个账户存在差异，见下表`,
    });
  }

  return { month: m, stats: st, rows, checks, hasActual: filled.length > 0 };
}

/** 保存某月实填的实际余额 */
export function setActualBalances(data, month, map) {
  data.balances = data.balances || {};
  data.balances[month] = { ...(data.balances[month] || {}), ...map };
}

/* ---------------- 小结（本地规则，隐私安全） ---------------- */

export function generateInsight(data, month, stats = monthStats) {
  const m = month || monthKey(todayStr());
  const st = stats(data, m);
  const prev = stats(data, prevMonthKey(m));
  const advice = [];
  let summary = '';

  if (st.income > 0) {
    summary = `本月收入 ${fmtMoney(st.income)}，已分配 ${fmtMoney(st.allocated)}`;
    if (st.unallocated > 0.005) summary += `，还有 ${fmtMoney(st.unallocated)} 待分配`;
    summary += `；支出 ${fmtMoney(st.expense)}，结余 ${fmtMoney(st.net)}（结余率 ${st.savingRate}%）。`;
  } else if (st.expense > 0) {
    summary = `本月还没记收入，已支出 ${fmtMoney(st.expense)}。`;
  } else {
    summary = '本月还没有记录，先记一笔收入并分配到账户吧。';
  }

  if (st.unallocated > 0.005) advice.push(`还有 ${fmtMoney(st.unallocated)} 待分配，分配后账户余额才完整`);

  for (const a of st.accounts) {
    if (a.budget > 0 && a.outflow > a.budget) {
      advice.push(`${a.name} 已超预算 ${fmtMoney(a.outflow - a.budget)}（预算 ${fmtMoney(a.budget)}）`);
    }
  }

  const over80 = st.accounts.filter((a) => a.budget > 0 && a.outflow <= a.budget && a.outflow / a.budget >= 0.8);
  if (over80.length) advice.push(`${over80.map((a) => a.name).join('、')} 预算已用超 80%，注意节奏`);

  if (prev.income > 0 && st.income > 0) {
    const diff = round2(st.income - prev.income);
    if (Math.abs(diff) >= 1) advice.push(`收入较上月${diff > 0 ? '增加' : '减少'} ${fmtMoney(Math.abs(diff))}`);
  }
  if (st.income > 0 && st.savingRate < 0) advice.push('本月支出已超过收入，建议收紧');
  else if (st.income > 0 && st.savingRate < 20) advice.push(`结余率 ${st.savingRate}% 偏低，建议提到 20% 以上`);

  if (!advice.length && st.income > 0) advice.push('本月账目健康，继续保持');

  return { summary, advice };
}

/* ---------------- CSV ---------------- */

function csvEscape(v) {
  const s = String(v ?? '');
  // 防 CSV 公式注入：= + @ 开头、- 后接非数字、制表/回车开头 → 前缀单引号
  const dangerous = /^[=+@]/.test(s) || /^-(?!\d)/.test(s) || /^[\t\r]/.test(s);
  const escaped = s.replace(/"/g, '""');
  const needsQuote = /[",\n\r]/.test(escaped);
  if (dangerous) return needsQuote ? `"'${escaped}"` : `'${escaped}`;
  return needsQuote ? `"${escaped}"` : escaped;
}

function toCsv(rows) {
  return '\uFEFF' + rows.map((r) => r.map(csvEscape).join(',')).join('\r\n');
}

/** 交易明细 CSV */
export function transactionsCsv(data) {
  const head = ['日期', '类型', '账户/来源', '金额(元)', '备注', '支付方式', '分配明细'];
  const rows = [...(data.transactions || [])]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((t) => {
      if (t.type === 'expense') {
        return [t.date, '支出', accountName(data, t.accountId), `-${round2(t.amount)}`, t.note, t.payMethod, ''];
      }
      if (t.type === 'adjust') {
        return [t.date, '余额校准', accountName(data, t.accountId), String(round2(t.amount)), t.note, '', ''];
      }
      const detail = (t.allocations || [])
        .map((a) => `${accountName(data, a.accountId)} ${round2(a.amount)}`)
        .join(' / ');
      return [
        t.date,
        t.type === 'income' ? '收入' : '注资',
        t.type === 'income' ? sourceName(data, t.source) : '注资',
        String(round2(t.amount)),
        t.note,
        '',
        detail,
      ];
    });
  return toCsv([head, ...rows]);
}

/** 某月账户汇总 CSV（期初 / 流入 / 流出 / 期末） */
export function monthSummaryCsv(data, month) {
  const m = month || monthKey(todayStr());
  const rc = reconcile(data, m);
  const rows = [['账户', '银行', '期初(元)', '本月分配', '本月支出', '期末(元)', '预算']];
  for (const r of rc.rows) {
    rows.push([r.name, r.bank, String(r.opening), String(r.inflow + r.funding), String(r.outflow), String(r.closing), String(r.budget)]);
  }
  rows.push([]);
  rows.push(['本月收入', String(rc.stats.income)]);
  rows.push(['已分配', String(rc.stats.allocated)]);
  rows.push(['待分配', String(rc.stats.unallocated)]);
  rows.push(['本月支出', String(rc.stats.expense)]);
  rows.push(['本月校准', String(rc.stats.adjust || 0)]);
  rows.push(['本月结余', String(rc.stats.net)]);
  return toCsv(rows);
}
