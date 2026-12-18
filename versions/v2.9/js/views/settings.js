/**
 * views/settings.js — 设置：账户管理、收入分类、支付方式、GitHub 同步、备份
 */

import { storage } from '../storage.js';
import * as models from '../models.js';
import { esc } from '../charts.js';
import { toast, rerender, app, persist, syncNow, cancelRetry, saveAccounts, saveSources, savePayMethods, clearTransactions } from '../app.js';
import { BUILD } from '../version.js';

export function render() {
  const data = app.data;
  const cfg = storage.getConfig();
  const masked = cfg.token ? cfg.token.slice(0, 4) + '••••' + cfg.token.slice(-4) : '';
  const conn = app.connected
    ? `<div class="conn-state ok">已连接：<b>${esc(cfg.owner)}/${esc(cfg.repo)}</b>${cfg.dataRepo ? ` · 数据 <b>${esc(cfg.dataOwner || cfg.owner)}/${esc(cfg.dataRepo)}</b>` : ''}</div>`
    : `<div class="conn-state warn">未连接 GitHub，数据仅保存在本设备</div>`;
  const syncState = app.connected
    ? `<div class="sync-line">同步状态：<b id="sync-status" class="${app.pending ? 'negative' : 'positive'}">${app.pending ? '有本地修改待推送' : '已同步'}</b>
       <button class="btn outline small" id="btn-sync">立即同步</button></div>
       <div id="sync-conflict" hidden>
         <p class="hint">同步已暂停。选择保留的版本，另一份将导出为 JSON 备份。也可暂不选择。</p>
         <div class="btn-row">
           <button class="btn outline" id="use-cloud">保留云端</button>
           <button class="btn outline" id="use-local">保留本机</button>
         </div>
       </div>`
    : `<div class="sync-line">配置 GitHub 后，手机与电脑自动同步同一份数据。</div>`;

  const acctForms = models.accountsOf(data).map((a) => `
    <div class="acct-form" data-acc-form="${esc(a.id)}">
      <div class="af-head">
        <span class="acct-ico sm" style="background:${esc(a.color)}1F">${esc(a.icon)}</span>
        <b>${esc(a.name)}</b>
      </div>
      <div class="form-row"><label>名称</label><input type="text" data-f="name" value="${esc(a.name)}" maxlength="12"></div>
      <div class="form-row"><label>卡/渠道</label><input type="text" data-f="bank" value="${esc(a.bank)}" maxlength="20"></div>
      <div class="form-row"><label>每月预算</label><input type="number" inputmode="decimal" min="0" step="10" data-f="budget" value="${a.budget}"></div>
      <div class="form-row"><label>期初余额</label><input type="number" inputmode="decimal" step="0.01" data-f="openingBalance" value="${a.openingBalance}"></div>
    </div>`).join('');

  const sourceRows = models.sourcesOf(data).map((s) => `
    <div class="src-row" data-src-row="${esc(s.id)}">
      <span class="src-ico">${esc(s.icon)}</span>
      <input type="text" data-src-name value="${esc(s.name)}" maxlength="10">
      <button class="tx-del" data-src-del="${esc(s.id)}" aria-label="删除">✕</button>
    </div>`).join('');

  const payChips = models.payMethodsOf(data).map((p) => `
    <span class="chip chip-static">${esc(p)}<button class="chip-x" data-pay-del="${esc(p)}" aria-label="删除">×</button></span>`).join('');

  return `
  <section class="section">
    <div class="section-head collapsible open" data-collapse="sec-acct">
      <h2>账户管理</h2><span class="chev">›</span>
    </div>
    <div class="collapsible-body" id="sec-acct">
      <div class="card form-card">
        <div class="hint">账户 = 资金容器。预算用于「按预算分配」和超支提醒；期初余额只在首次使用时填一次（当前卡里的钱）。</div>
        ${acctForms}
        <button class="btn primary" id="save-accounts">保存账户设置</button>
      </div>
    </div>
  </section>

  <section class="section">
    <div class="section-head collapsible" data-collapse="sec-src">
      <h2>收入分类</h2><span class="chev">›</span>
    </div>
    <div class="collapsible-body" id="sec-src" hidden>
      <div class="card form-card">
        ${sourceRows}
        <div class="src-add">
          <input type="text" id="new-src-name" placeholder="新增分类，如：年终奖" maxlength="10">
          <button class="btn outline small" id="add-src">添加</button>
        </div>
        <button class="btn primary" id="save-sources">保存分类</button>
      </div>
    </div>
  </section>

  <section class="section">
    <div class="section-head collapsible" data-collapse="sec-pay">
      <h2>支付方式</h2><span class="chev">›</span>
    </div>
    <div class="collapsible-body" id="sec-pay" hidden>
      <div class="card">
        <div class="chip-row">${payChips}</div>
        <div class="src-add">
          <input type="text" id="new-pay-name" placeholder="新增支付方式" maxlength="8">
          <button class="btn outline small" id="add-pay">添加</button>
        </div>
      </div>
    </div>
  </section>

  <section class="section">
    <div class="section-head collapsible" data-collapse="sec-gh">
      <h2>GitHub 同步</h2><span class="chev">›</span>
    </div>
    <div class="collapsible-body" id="sec-gh" hidden>
      <div class="card form-card">
        ${conn}
        ${syncState}
        <div class="form-row"><label>仓库所有者</label><input type="text" id="cfg-owner" value="${esc(cfg.owner || 'XION-Darren')}" autocomplete="off"></div>
        <div class="form-row"><label>仓库名</label><input type="text" id="cfg-repo" value="${esc(cfg.repo || 'ledger')}" autocomplete="off"></div>
        <div class="form-row">
          <label>Access Token${masked ? ` <span class="masked">${esc(masked)}</span>` : ''}</label>
          <input type="password" id="cfg-token" placeholder="ghp_... 仅保存在本浏览器" value="" autocomplete="off">
        </div>
        <div class="form-row"><label>数据所有者</label><input type="text" id="cfg-data-owner" placeholder="留空=同代码仓库" value="${esc(cfg.dataOwner || 'XION-Darren')}" autocomplete="off"></div>
        <div class="form-row"><label>数据仓库名</label><input type="text" id="cfg-data-repo" placeholder="如 ledger-data（建议私有）" value="${esc(cfg.dataRepo || 'ledger-data')}" autocomplete="off"></div>
        <div class="btn-row">
          <button class="btn primary" id="btn-test">测试连接并保存</button>
          <button class="btn outline" id="btn-clear">断开</button>
        </div>
        <div class="hint">Token 只保存在浏览器 localStorage，不写入代码或仓库。权限只需 <code>repo</code>。</div>
      </div>
    </div>
  </section>

  <section class="section">
    <div class="section-head collapsible" data-collapse="sec-backup">
      <h2>数据备份</h2><span class="chev">›</span>
    </div>
    <div class="collapsible-body" id="sec-backup" hidden>
      <div class="card form-card">
        <div class="btn-row">
          <button class="btn outline" id="btn-export-json">导出 JSON</button>
          <button class="btn outline" id="btn-import-json">导入 JSON</button>
          <input type="file" id="import-file" accept=".json,application/json" hidden>
        </div>
        <div class="hint">导出完整账本（账户、收入、支出、分配、实际余额），可随时导入恢复。</div>
        <div class="danger-zone">
          <div class="dz-title">清空数据</div>
          <div class="dz-desc">删除所有收入、支出、注资、校准记录，账户配置与预算保留，所有账户余额归零。已连接 GitHub 时会同步覆盖云端，<b>无法撤销</b>。</div>
          <button class="btn danger" id="btn-wipe">清空所有记录</button>
        </div>
      </div>
    </div>
  </section>

  <section class="section">
    <div class="section-head collapsible" data-collapse="sec-about">
      <h2>关于</h2><span class="chev">›</span>
    </div>
    <div class="collapsible-body" id="sec-about" hidden>
      <div class="card form-card about">
        <div class="about-line">流水账 Ledger v${esc(BUILD)} · 纯静态 PWA · 零依赖</div>
        <div class="about-line">5 个资金账户：生活 / 差旅 / 固支 / 愿望 / 理财</div>
        <div class="about-line">数据文件：<code>data/ledger.json</code>（数据仓库内，建议私有）</div>
        <div class="about-line"><button class="link-btn" id="btn-reset-local">清除本机缓存数据</button></div>
      </div>
    </div>
  </section>`;
}

export function bind() {
  document.querySelectorAll('[data-collapse]').forEach((head) => {
    head.addEventListener('click', () => {
      const body = document.getElementById(head.dataset.collapse);
      if (!body) return;
      body.hidden = !body.hidden;
      head.classList.toggle('open', !body.hidden);
    });
  });

  /* 账户保存 */
  const saveAccBtn = document.getElementById('save-accounts');
  if (saveAccBtn) {
    saveAccBtn.addEventListener('click', async () => {
      const list = models.accountsOf(app.data).map((a) => {
        const box = document.querySelector(`[data-acc-form="${a.id}"]`);
        if (!box) return a;
        const val = (f) => box.querySelector(`[data-f="${f}"]`).value;
        return {
          ...a,
          name: val('name').trim() || a.name,
          bank: val('bank').trim(),
          budget: models.round2(parseFloat(val('budget'))),
          openingBalance: models.round2(parseFloat(val('openingBalance'))),
        };
      });
      try {
        await saveAccounts(list);
        toast('账户设置已保存');
        rerender();
      } catch (e) {
        toast(e.message, 'err');
      }
    });
  }

  /* 收入分类 */
  const saveSrcBtn = document.getElementById('save-sources');
  if (saveSrcBtn) {
    saveSrcBtn.addEventListener('click', async () => {
      const list = models.sourcesOf(app.data).map((s) => {
        const row = document.querySelector(`[data-src-row="${s.id}"]`);
        const input = row ? row.querySelector('[data-src-name]') : null;
        return { ...s, name: (input ? input.value.trim() : s.name) || s.name };
      });
      try {
        await saveSources(list);
        toast('分类已保存');
        rerender();
      } catch (e) {
        toast(e.message, 'err');
      }
    });
  }

  const addSrcBtn = document.getElementById('add-src');
  if (addSrcBtn) {
    addSrcBtn.addEventListener('click', async () => {
      const input = document.getElementById('new-src-name');
      const name = input.value.trim();
      if (!name) return toast('请输入分类名称', 'err');
      const palette = ['#30D158', '#64D2FF', '#BF5AF2', '#0A84FF', '#FF9F0A', '#FF375F'];
      const list = [...models.sourcesOf(app.data), {
        id: models.uid('src'),
        name,
        icon: '💵',
        color: palette[models.sourcesOf(app.data).length % palette.length],
      }];
      try {
        await saveSources(list);
        toast('已添加');
        rerender();
      } catch (e) {
        toast(e.message, 'err');
      }
    });
  }

  document.querySelectorAll('[data-src-del]').forEach((b) => {
    b.addEventListener('click', async () => {
      const id = b.dataset.srcDel;
      const used = (app.data.transactions || []).some((t) => t.type === 'income' && t.source === id);
      if (used) return toast('该分类已有收入记录，不能删除', 'err');
      if (!confirm('删除这个收入分类？')) return;
      try {
        await saveSources(models.sourcesOf(app.data).filter((s) => s.id !== id));
        toast('已删除');
        rerender();
      } catch (e) {
        toast(e.message, 'err');
      }
    });
  });

  /* 支付方式 */
  const addPayBtn = document.getElementById('add-pay');
  if (addPayBtn) {
    addPayBtn.addEventListener('click', async () => {
      const input = document.getElementById('new-pay-name');
      const name = input.value.trim();
      if (!name) return toast('请输入名称', 'err');
      if (models.payMethodsOf(app.data).includes(name)) return toast('已存在', 'err');
      try {
        await savePayMethods([...models.payMethodsOf(app.data), name]);
        toast('已添加');
        rerender();
      } catch (e) {
        toast(e.message, 'err');
      }
    });
  }
  document.querySelectorAll('[data-pay-del]').forEach((b) => {
    b.addEventListener('click', async () => {
      const name = b.dataset.payDel;
      const list = models.payMethodsOf(app.data);
      if (list.length <= 1) return toast('至少保留一种', 'err');
      try {
        await savePayMethods(list.filter((p) => p !== name));
        toast('已删除');
        rerender();
      } catch (e) {
        toast(e.message, 'err');
      }
    });
  });

  /* GitHub */
  const btnTest = document.getElementById('btn-test');
  if (btnTest) {
    btnTest.addEventListener('click', async () => {
      const owner = document.getElementById('cfg-owner').value.trim() || 'XION-Darren';
      const repo = document.getElementById('cfg-repo').value.trim() || 'ledger';
      let token = document.getElementById('cfg-token').value.trim();
      const dataOwner = document.getElementById('cfg-data-owner').value.trim() || 'XION-Darren';
      const dataRepo = document.getElementById('cfg-data-repo').value.trim() || 'ledger-data';
      const old = storage.getConfig();
      if (!token && old.token) token = old.token;
      if (!token) return toast('请填写 Access Token', 'err');
      if (app.connecting || app.syncing) return toast('正在同步，请稍后再试');
      const cfg = { owner, repo, token, dataOwner, dataRepo };
      const client = storage.client(cfg);
      const repoKey = client.repoKey();
      const same = repoKey === (storage.state.repo || storage.repoKey());
      if (!same && storage.state.dirty) return toast('请先同步当前账本，避免丢失修改', 'err');
      app.connecting = true;
      cancelRetry();
      try {
        const info = await client.testConnection();
        if (!info.dataPrivate) throw new Error('请选择私有数据仓库，以免账本公开');
        if (same && storage.state.dirty) {
          // 续期凭证时保留本机离线修改和原有 SHA。
          storage.setConfig(cfg);
        } else {
          const remote = await client.fetchRemote();
          storage.checkCache();
          let next = app.data;
          let sha = remote.sha;
          if (remote.exists) {
            if (app.data.transactions.length && (!same || !storage.state.sha || app.conflict)) {
              if (!confirm('将用 ' + repoKey + ' 的账本替换本机数据。请确认已备份本机账本，是否继续？')) return;
            }
            next = models.migrateLedger(remote.data);
          } else {
            if (app.data.transactions.length &&
                !confirm('目标仓库没有账本。确认将本机 ' + app.data.transactions.length + ' 条记录上传至 ' + repoKey + '？')) return;
            sha = (await client.pushRemote(next, null)).sha;
          }
          storage.setConfig(cfg);
          try {
            storage.saveLocal(next, { repo: repoKey, sha });
          } catch (err) {
            storage.setConfig(old);
            throw err;
          }
          app.data = next;
        }
        app.connected = true;
        app.pending = !!storage.state.dirty;
        app.conflict = false;
        app.syncError = '';
        toast('连接成功：' + info.dataRepo);
        rerender();
      } catch (e) {
        toast('连接失败：' + e.message, 'err');
      } finally {
        app.connecting = false;
        if (app.connected && app.pending && !app.conflict) syncNow();
      }
    });
  }

  document.getElementById('btn-clear')?.addEventListener('click', () => {
    if (app.syncing || app.connecting) return toast('请等待当前同步完成');
    if (!confirm('断开 GitHub 同步？本机数据保留。')) return;
    cancelRetry();
    storage.setConfig({});
    app.connected = false;
    toast('已断开同步');
    rerender();
  });

  document.getElementById('btn-sync')?.addEventListener('click', async () => {
    if (app.connecting || app.syncing) return;
    cancelRetry();
    if (await syncNow()) {
      toast('同步完成');
      if (app.current === 'settings') rerender();
    } else {
      toast('同步失败：' + app.syncError, 'err');
    }
  });

  for (const choice of ['cloud', 'local']) {
    document.getElementById('use-' + choice)?.addEventListener('click', async () => {
      if (!app.conflict || app.connecting || app.syncing) return;
      app.connecting = true;
      cancelRetry();
      try {
        const api = storage.client();
        const remote = await api.fetchRemote();
        if (!remote.exists) throw new Error('未找到云端账本，请检查仓库配置');
        storage.checkCache();
        const useLocal = choice === 'local';
        const label = useLocal ? '本机覆盖云端' : '云端覆盖本机';
        const counts = '本机 ' + app.data.transactions.length + ' 笔，云端 ' + remote.data.transactions.length + ' 笔。';
        if (!confirm(counts + '确认用' + label + '？将下载被替换账本的备份。')) return;
        download('ledger_' + (useLocal ? 'cloud_' : 'local_') + Date.now() + '.json',
          JSON.stringify(useLocal ? remote.data : app.data, null, 2), 'application/json');
        if (!confirm('请确认备份文件已保存。继续用' + label + '？')) return;
        const next = useLocal ? app.data : models.migrateLedger(remote.data);
        const sha = useLocal ? (await api.pushRemote(next, remote.sha)).sha : remote.sha;
        storage.saveLocal(next, { repo: api.repoKey(), sha });
        app.data = next;
        app.pending = app.conflict = false;
        app.syncError = '';
        toast('同步完成');
        rerender();
      } catch (err) {
        toast('处理失败：' + err.message, 'err');
      } finally {
        app.connecting = false;
      }
    });
  }

  /* 备份 */
  const btnExport = document.getElementById('btn-export-json');
  if (btnExport) {
    btnExport.addEventListener('click', () => {
      download(`ledger_backup_${models.todayStr()}.json`, JSON.stringify(app.data, null, 2), 'application/json');
      toast('已导出备份');
    });
  }
  const btnImport = document.getElementById('btn-import-json');
  const fileInput = document.getElementById('import-file');
  if (btnImport) btnImport.addEventListener('click', () => fileInput.click());
  if (fileInput) {
    fileInput.addEventListener('change', async () => {
      const f = fileInput.files[0];
      if (!f) return;
      try {
        const raw = JSON.parse(await f.text());
        if (!Array.isArray(raw.transactions)) throw new Error('文件结构无效');
        const data = models.migrateLedger(raw);
        if (!confirm(`导入 ${data.transactions.length} 条记录？（将覆盖当前数据）`)) return;
        await persist((draft) => Object.assign(draft, data));
        toast('导入成功');
        rerender();
      } catch (e) {
        toast(`导入失败：${e.message}`, 'err');
      }
      fileInput.value = '';
    });
  }

  const btnReset = document.getElementById('btn-reset-local');
  if (btnReset) {
    btnReset.addEventListener('click', () => {
      if (app.syncing || app.connecting || storage.state.dirty || app.conflict) return toast('请先完成同步或处理冲突', 'err');
      if (!confirm('清除本机缓存？远端数据不受影响。')) return;
      storage.clearLocal();
      location.reload();
    });
  }

  /* 清空所有记录（危险操作，两次确认） */
  const btnWipe = document.getElementById('btn-wipe');
  if (btnWipe) {
    btnWipe.addEventListener('click', async () => {
      const n = (app.data.transactions || []).length;
      if (!n) return toast('本来就没有记录', 'err');
      if (!confirm(`确定清空全部 ${n} 条记录？账户配置保留，所有余额归零。`)) return;
      if (!confirm('再确认一次：清空后无法撤销，云端也会同步覆盖。')) return;
      try {
        await clearTransactions();
        toast('已清空，账户配置保留');
        rerender();
      } catch (e) {
        toast(e.message, 'err');
      }
    });
  }
}

function download(filename, content, mime = 'application/json') {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
