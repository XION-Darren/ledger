/**
 * categories.js — 账户分类体系 + 备注自动归类 + 分类汇总
 *
 * 设计要点：
 *   1. 每个账户一套自己的分类（账户是资金容器，分类是容器里的用途）
 *   2. 归类只看备注（note）：先看显式标记 #分类 / 【分类】，再看关键词打分
 *   3. 关键词按长度加权（"火花锅"比"餐"更可信），同分取靠前的分类
 *   4. 分类可带 exclude 排除词：命中的词若只是排除词的一部分（"充电" ⊂ "充电宝"）就不算命中
 *   5. 一个字都没命中 → 归「其它」，绝不瞎猜
 *   6. 净值类账户（理财）区分方向：流出=亏损/支出，流入=收益
 *
 * 颜色约定：收益/上涨用红（#FF3B30），亏损/下跌用绿（#34C759）—— 跟 A 股习惯一致。
 */

import { round2, monthKey, accountMap } from './models.js';

const OTHER_COLOR = '#8E8E93';

/* ---------------- 分类体系 ---------------- */

export const CATEGORY_SETS = {
  /* 差旅：出差路上的吃喝住行 */
  travel: {
    out: [
      {
        id: 'travel_meal', name: '餐费', color: '#FF9500',
        keywords: ['餐费', '餐', '吃饭', '饭', '早餐', '午餐', '晚餐', '午饭', '晚饭', '夜宵',
          '外卖', '食堂', '小吃', '面馆', '粉', '火锅', '烧烤', '快餐', '咖啡', '奶茶', '饮料', '酒水',
          '水果', '水果店', '果切', '果盘'],
      },
      {
        id: 'travel_host', name: '招待费', color: '#FF3B30',
        keywords: ['招待', '接待', '宴请', '请客', '客户餐', '商务餐', '答谢', '礼品'],
      },
      {
        id: 'travel_traffic', name: '交通费', color: '#007AFF',
        keywords: ['交通', '打车', '出租车', '网约车', '滴滴', '高德', '地铁', '公交', '高铁', '动车',
          '火车', '车票', '机票', '飞机', '机场', '油费', '加油', '过路', '高速', '停车', '自驾',
          'ETC', '违章', '租车', '摆渡',
          // 新能源车充电（"充电宝"是日用品，不算交通，用 exclude 挡掉）
          '充电费', '充电桩', '充电站', '电车充电', '汽车充电', '新能源充电', '快充', '慢充', '充电'],
        exclude: ['充电宝', '充电器', '充电线', '充电头'],
      },
      {
        id: 'travel_hotel', name: '住宿费', color: '#5856D6',
        keywords: ['住宿', '酒店', '宾馆', '民宿', '旅馆', '房费', '客房', '招待所', '过夜'],
      },
      { id: 'travel_other', name: '其它', color: OTHER_COLOR, keywords: [] },
    ],
  },

  /* 生活：周末吃饭 + 日常基本购物 */
  life: {
    out: [
      {
        id: 'life_market', name: '超市购物', color: '#34C759',
        keywords: ['超市', '买菜', '菜场', '菜市场', '生鲜', '水果', '蔬菜', '粮油', '米面',
          '大卖场', '商超', '便利店', '山姆', '盒马', '永辉', '沃尔玛', '家乐福', '购物', '百货'],
      },
      {
        id: 'life_food', name: '餐饮外食', color: '#FF9500',
        keywords: ['餐饮', '吃饭', '饭', '早餐', '午餐', '晚餐', '午饭', '晚饭', '外卖', '食堂',
          '餐厅', '饭馆', '火锅', '烧烤', '小吃', '奶茶', '咖啡', '夜宵', '聚餐', '面馆'],
      },
      {
        id: 'life_fun', name: '娱乐开销', color: '#AF52DE',
        keywords: ['电影', '影院', 'KTV', '唱歌', '游戏', '手游', '会员', '视频会员', '演唱会',
          '演出', '展览', '门票', '景区', '旅游', '健身', '游泳', '桌游', '剧本杀', '娱乐', '露营'],
      },
      {
        id: 'life_daily', name: '日用百货', color: '#007AFF',
        keywords: ['日用', '百货', '纸巾', '抽纸', '洗衣液', '洗洁精', '洗发', '沐浴', '牙膏',
          '牙刷', '清洁', '拖把', '垃圾袋', '家居', '五金', '文具', '电池', '灯泡', '杂货'],
      },
      { id: 'life_other', name: '其它', color: OTHER_COLOR, keywords: [] },
    ],
  },

  /* 固支：每月雷打不动的硬支出 */
  fixed: {
    out: [
      {
        id: 'fixed_mortgage', name: '房贷', color: '#FF3B30',
        keywords: ['房贷', '按揭', '月供', '贷款', '银行还款', '房屋贷款', '还款'],
      },
      {
        id: 'fixed_car', name: '车子', color: '#007AFF',
        keywords: ['油费', '加油', '停车', '洗车', '保养', '车险', '年检', '违章', '过路',
          '高速', 'ETC', '充电', '充电费', '充电桩', '轮胎', '维修', '汽车', '车'],
        exclude: ['充电宝', '充电器', '充电线', '充电头'],
      },
      {
        id: 'fixed_utility', name: '水电燃', color: '#34C759',
        keywords: ['水费', '电费', '燃气', '煤气', '天然气', '水电', '取暖', '供暖', '热力'],
      },
      {
        id: 'fixed_phone', name: '话费', color: '#FF9500',
        keywords: ['话费', '流量', '宽带', '手机费', '通信', '充值', '电话费', '移动', '联通', '电信'],
      },
      {
        id: 'fixed_property', name: '物业', color: '#5856D6',
        keywords: ['物业', '物业费', '车位', '管理费', '垃圾清运', '电梯费'],
      },
      { id: 'fixed_other', name: '其它', color: OTHER_COLOR, keywords: [] },
    ],
  },

  /* 愿望：让自己开心的钱 */
  wish: {
    out: [
      {
        id: 'wish_wear', name: '服饰美妆', color: '#AF52DE',
        keywords: ['衣服', '服饰', '裤', '鞋', '帽', '外套', '裙子', '包', '包包', '化妆', '护肤',
          '美妆', '面膜', '首饰', '项链', '手表', '眼镜', '配饰'],
      },
      {
        id: 'wish_gift', name: '礼物人情', color: '#FF3B30',
        keywords: ['礼物', '礼品', '份子', '红包', '随礼', '喜糖', '生日', '结婚', '满月',
          '乔迁', '过节', '送礼', '探望'],
      },
      {
        id: 'wish_social', name: '聚餐社交', color: '#FF9500',
        keywords: ['聚餐', '请客', '聚会', '团建', '酒席', '喝茶', '咖啡', '饭局', '社交'],
      },
      {
        id: 'wish_family', name: '孝敬长辈', color: '#34C759',
        keywords: ['孝敬', '爸妈', '父母', '老人', '长辈', '保健品', '给家里'],
      },
      { id: 'wish_other', name: '其它', color: OTHER_COLOR, keywords: [] },
    ],
  },

  /* 理财：应急 + 还债 + 各类收益／亏损 */
  invest: {
    out: [
      {
        id: 'invest_medical', name: '应急医疗', color: '#FF3B30',
        keywords: ['医院', '看病', '挂号', '药', '药店', '体检', '医疗', '门诊', '住院', '手术',
          '牙科', '牙医', '眼科', '疫苗', '医保'],
      },
      {
        id: 'invest_debt', name: '还债', color: '#FF9500',
        keywords: ['还款', '还债', '信用卡', '花呗', '借呗', '借款', '白条', '利息支出', '欠款'],
      },
      {
        id: 'invest_stock_loss', name: '股票亏损', color: '#34C759',
        keywords: ['股票亏', '炒股亏', '股票', '证券', '基金亏', 'A股', '割肉', '亏损'],
      },
      {
        id: 'invest_future_loss', name: '期货亏损', color: '#30B0C7',
        keywords: ['期货亏', '期货', '期指', '保证金'],
      },
      { id: 'invest_other', name: '其它', color: OTHER_COLOR, keywords: [] },
    ],
    in: [
      {
        id: 'invest_stock_gain', name: '股票收益', color: '#FF3B30',
        keywords: ['股票收益', '炒股', '股票', '证券', '基金', 'A股', '盈利', '分红', '浮盈'],
      },
      {
        id: 'invest_future_gain', name: '期货收益', color: '#5856D6',
        keywords: ['期货收益', '期货', '期指', '浮盈'],
      },
      {
        id: 'invest_saving_gain', name: '储蓄收益', color: '#FF9500',
        keywords: ['利息', '收益', '储蓄', '存款', '零钱通', '余额宝', '理财收益', '国债', '定期'],
      },
      { id: 'invest_other_in', name: '其它', color: OTHER_COLOR, keywords: [] },
    ],
  },
};

/** 某账户在某方向上的分类表 */
export function catsOf(accId, flow = 'out') {
  const set = CATEGORY_SETS[accId];
  return (set && set[flow]) || [];
}

/* ---------------- 文本归一化与打分 ---------------- */

/** 去掉空格、全角空格与标点，统一小写，便于包含匹配 */
function norm(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[，。、；：·\-—－_/\\|（）()【】\[\]{}<>《》"'“”‘’!#$%&*+=~`^@]/g, '');
}

const isOther = (cat) => cat.id.endsWith('_other') || cat.id.endsWith('_other_in');

/** 备注里的显式指定：#住宿 / 【住宿费】 → 直接归到该分类 */
function explicitPick(text, cats) {
  const raw = String(text || '');
  const marks = [];
  let m;
  const reHash = /[#＃]([^\s，。,；;、]+)/g;
  while ((m = reHash.exec(raw))) marks.push(m[1]);
  const reBracket = /[【\[]([^】\]]{1,8})[】\]]/g;
  while ((m = reBracket.exec(raw))) marks.push(m[1]);
  for (const mark of marks) {
    const key = norm(mark);
    if (!key) continue;
    const hit = cats.find((c) => !isOther(c) && norm(c.name) === key);
    if (hit) return hit;
  }
  return null;
}

/** 排除词判定：命中的关键词若只是某个排除词的一部分（"充电" ⊂ "充电宝"），就不算命中 */
function excludedHit(t, k, excls) {
  return excls.some((e) => e.includes(k) && t.includes(e));
}

/** 按关键词给一条备注打分，返回分数最高的分类（都不命中返回 null） */
function bestMatch(text, cats) {
  const t = norm(text);
  if (!t) return null;
  let best = null;
  let bestScore = 0;
  for (const cat of cats) {
    if (isOther(cat)) continue;
    const excls = (cat.exclude || []).map(norm).filter(Boolean);
    let score = 0;
    const nameKey = norm(cat.name);
    if (nameKey && t.includes(nameKey)) score = Math.max(score, 120);
    for (const kw of cat.keywords || []) {
      const k = norm(kw);
      if (!k || !t.includes(k)) continue;
      if (excludedHit(t, k, excls)) continue;
      score = Math.max(score, 36 + k.length * 8);
    }
    if (score > bestScore) {
      bestScore = score;
      best = cat;
    }
  }
  return bestScore > 0 ? best : null;
}

function fallbackCat(cats, flow) {
  const hit = cats.find(isOther);
  if (hit) return hit;
  return { id: flow === 'in' ? 'other_in' : 'other', name: '其它', color: OTHER_COLOR, keywords: [] };
}

/**
 * 归类一条备注
 * @param {string} text 备注
 * @param {string} accId 账户 id
 * @param {'out'|'in'} flow 资金方向
 * @param {string} [forcedId] 手动指定的分类 id（用户在这笔记录上选过分类时优先用它）
 * @returns {{id,name,color,matched:boolean}} 分类（含是否命中关键词）
 */
export function classifyText(text, accId, flow = 'out', forcedId) {
  const cats = catsOf(accId, flow);
  if (!cats.length) return { id: 'other', name: '其它', color: OTHER_COLOR, matched: false };
  if (forcedId) {
    const forced = cats.find((c) => c.id === forcedId);
    if (forced) return { ...forced, matched: true, forced: true };
  }
  const explicit = explicitPick(text, cats);
  if (explicit) return { ...explicit, matched: true };
  const hit = bestMatch(text, cats);
  if (hit) return { ...hit, matched: true };
  const fb = fallbackCat(cats, flow);
  return { ...fb, matched: false };
}

/* ---------------- 分类汇总 ---------------- */

/**
 * 某账户某月的分类占比
 * @param {object} data 账本
 * @param {string} accId 账户 id
 * @param {string} [month] YYYY-MM；不传则统计全部历史
 * @returns {{accountId, month, out:{total,items}, in:{total,items}}}
 *   items: [{id,name,color,value,count,pct,txs:[{tx,amount}]}]，按金额降序
 */
export function accountCategoryStats(data, accId, month) {
  const buckets = { out: new Map(), in: new Map() };
  const acc = accountMap(data)[accId];

  const add = (flow, tx, amount, forcedId) => {
    const cats = catsOf(accId, flow);
    if (!cats.length) return;
    const cat = classifyText(tx.note, accId, flow, forcedId);
    const b = buckets[flow].get(cat.id) || { cat, value: 0, count: 0, txs: [] };
    b.value = round2(b.value + amount);
    b.count += 1;
    b.txs.push({ tx, amount });
    buckets[flow].set(cat.id, b);
  };

  for (const tx of (data && data.transactions) || []) {
    if (month && monthKey(tx.date) !== month) continue;
    if (tx.type === 'expense') {
      if (tx.accountId === accId) add('out', tx, round2(tx.amount));
    } else if (tx.type === 'income' || tx.type === 'funding') {
      const al = (tx.allocations || []).find((a) => a.accountId === accId);
      const v = al ? round2(al.amount) : 0;
      if (v > 0) add('in', tx, v, al.categoryId);
    }
  }

  const pack = (flow) => {
    const items = [...buckets[flow].values()]
      .filter((b) => b.value > 0)
      .sort((a, b) => b.value - a.value)
      .map((b) => ({
        id: b.cat.id, name: b.cat.name, color: b.cat.color,
        value: b.value, count: b.count, txs: b.txs,
      }));
    const total = round2(items.reduce((s, it) => s + it.value, 0));
    items.forEach((it) => { it.pct = total > 0 ? (it.value / total) * 100 : 0; });
    return { total, items };
  };

  return {
    accountId: accId,
    accountName: acc ? acc.name : accId,
    month: month || null,
    out: pack('out'),
    in: pack('in'),
  };
}

/** 给账户明细页筛选用：这条记录的归类（收入分配上手动指定过分类的话优先用它） */
export function classifyEntry(accId, tx, flow) {
  const al = (tx.allocations || []).find((a) => a.accountId === accId);
  return classifyText(tx.note, accId, flow, al && al.categoryId);
}

/** 全账户分类汇总（统计页用）：只统计支出，按账户分组 */
export function allAccountsCategoryStats(data, month) {
  const accs = data && data.accounts ? data.accounts : [];
  return accs
    .map((a) => ({
      account: a,
      stats: accountCategoryStats(data, a.id, month),
    }))
    .filter((x) => x.stats.out.total > 0 || x.stats.in.total > 0);
}
