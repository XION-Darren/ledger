/**
 * charts.js — 零依赖 SVG 图表（环形图 / 柱状图 / 进度环）
 * 所有用户文本经 esc() 转义，防止 XSS。
 */

export function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 环形图：items = [{label, value, color}]，返回 SVG 字符串 */
export function donut(items, { size = 180, thickness = 26, centerLabel = '', centerSub = '' } = {}) {
  const total = items.reduce((s, it) => s + (Number(it.value) || 0), 0);
  const r = (size - thickness) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const C = 2 * Math.PI * r;
  let offset = 0;
  const segs = items
    .filter((it) => Number(it.value) > 0)
    .map((it) => {
      const frac = Number(it.value) / (total || 1);
      const seg = `
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none"
          stroke="${esc(it.color || '#8E8E93')}" stroke-width="${thickness}"
          stroke-dasharray="${(frac * C).toFixed(2)} ${(C * (1 - frac)).toFixed(2)}"
          stroke-dashoffset="${(-offset * C).toFixed(2)}"
          transform="rotate(-90 ${cx} ${cy})">
          <title>${esc(it.label)}: ${esc(it.value)}</title>
        </circle>`;
      offset += frac;
      return seg;
    })
    .join('');

  return `
  <svg viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(centerLabel || '占比图')}">
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(0,0,0,0.06)" stroke-width="${thickness}"/>
    ${segs}
    <text x="${cx}" y="${cy - 2}" text-anchor="middle" class="chart-center-main">${esc(centerLabel)}</text>
    <text x="${cx}" y="${cy + 16}" text-anchor="middle" class="chart-center-sub">${esc(centerSub)}</text>
  </svg>`;
}

/** 轴刻度用的“整齐”上限：1000 → 1000，1234 → 2000，8700 → 10000 */
function niceMax(v) {
  if (!(v > 0)) return 100;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / exp;
  const nf = f <= 1 ? 1 : f <= 1.5 ? 1.5 : f <= 2 ? 2 : f <= 3 ? 3 : f <= 5 ? 5 : f <= 8 ? 8 : 10;
  return Math.round(nf * exp);
}

/** 轴标签金额缩写：12000 → 1.2万，3000 → 3k，860 → 860 */
function fmtAxis(v) {
  const n = Math.round(v);
  if (n === 0) return '0';
  if (Math.abs(n) >= 10000) {
    const w = n / 10000;
    return `${Number.isInteger(w) ? w : w.toFixed(1)}万`;
  }
  if (Math.abs(n) >= 1000) {
    const k = n / 1000;
    return `${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return String(n);
}

/** 双色柱状图：months = [{label, income, expense}]，带 Y 轴刻度与网格 */
export function bars(months, { height = 210 } = {}) {
  const rawMax = Math.max(0, ...months.flatMap((m) => [Number(m.income) || 0, Number(m.expense) || 0]));
  const max = niceMax(rawMax);
  const padTop = 12;
  const padBottom = 28;
  const labelW = 42;
  const inner = height - padTop - padBottom;
  const groupW = 46;
  const barW = 15;
  const plotW = Math.max(months.length * groupW, 200);
  const totalW = labelW + plotW;
  const yZero = height - padBottom;
  const yOf = (v) => yZero - (Math.max(0, Number(v) || 0) / max) * inner;

  // Y 轴：0 / 1/3 / 2/3 / 顶，虚线网格 + 左侧金额
  const TICKS = 3;
  const grid = [];
  for (let i = 0; i <= TICKS; i++) {
    const val = (max / TICKS) * i;
    const y = yOf(val);
    grid.push(
      `<line x1="${labelW}" y1="${y.toFixed(1)}" x2="${totalW}" y2="${y.toFixed(1)}" stroke="rgba(0,0,0,${i === 0 ? 0.16 : 0.06})"${i === 0 ? '' : ' stroke-dasharray="3 3"'}/>`,
      `<text x="${labelW - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" class="chart-axis">${esc(fmtAxis(val))}</text>`,
    );
  }

  const cols = months
    .map((m, i) => {
      const x = labelW + i * groupW + (groupW - 2 * barW - 5) / 2;
      const inc = Number(m.income) || 0;
      const exp = Number(m.expense) || 0;
      return `
        <g>
          <rect x="${x.toFixed(1)}" y="${yOf(inc).toFixed(1)}" width="${barW}" height="${Math.max(0, yZero - yOf(inc)).toFixed(1)}" rx="4" fill="#30D158">
            <title>${esc(m.label)} 收入 ${fmtAxis(inc)}</title>
          </rect>
          <rect x="${(x + barW + 5).toFixed(1)}" y="${yOf(exp).toFixed(1)}" width="${barW}" height="${Math.max(0, yZero - yOf(exp)).toFixed(1)}" rx="4" fill="#FF9500">
            <title>${esc(m.label)} 支出 ${fmtAxis(exp)}</title>
          </rect>
          <text x="${(x + barW + 2.5).toFixed(1)}" y="${(yZero + 18).toFixed(1)}" text-anchor="middle" class="chart-axis">${esc(m.label)}</text>
        </g>`;
    })
    .join('');

  return `
  <svg viewBox="0 0 ${totalW} ${height}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="收支趋势">
    ${grid.join('')}
    ${cols}
  </svg>`;
}

/** 进度环：percent 0-100 */
export function ring(percent, { size = 120, thickness = 12, color = '#007AFF', label = '' } = {}) {
  const r = (size - thickness) / 2;
  const C = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, percent));
  return `
  <svg viewBox="0 0 ${size} ${size}" role="img" aria-label="进度 ${p.toFixed(0)}%">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="rgba(0,0,0,0.06)" stroke-width="${thickness}"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none"
      stroke="${esc(color)}" stroke-width="${thickness}" stroke-linecap="round"
      stroke-dasharray="${(C * p / 100).toFixed(2)} ${C.toFixed(2)}"
      transform="rotate(-90 ${size / 2} ${size / 2})"/>
    <text x="${size / 2}" y="${size / 2 + 4}" text-anchor="middle" class="ring-pct">${p.toFixed(0)}%</text>
    <text x="${size / 2}" y="${size / 2 + 24}" text-anchor="middle" class="ring-label">${esc(label)}</text>
  </svg>`;
}
