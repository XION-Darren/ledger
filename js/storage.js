/**
 * storage.js — GitHub 数据存储层
 *
 * ★ 双仓库架构（代码公开 + 数据私有）：
 *   代码仓库 owner/repo 部署 GitHub Pages（公开）；数据文件存数据仓库
 *   dataOwner/dataRepo（建议私有）。两者可相同（单仓库模式，留空数据仓库即回退）。
 * 数据文件：数据仓库根目录 data/ledger.json（GitHub contents API）
 * 策略：localStorage 为本地缓存（离线可读写），GitHub 为权威备份；
 *       写操作更新本地后推送远端，推送失败标记「待同步」。
 * 安全：token 仅存于 localStorage，绝不写入代码/仓库/日志。
 */

const CONFIG_KEY = 'ledger:config';
const CACHE_KEY = 'ledger:cache';
const DATA_PATH = 'data/ledger.json';
const API = 'https://api.github.com';

export const storage = {
  /** @returns {{owner:string, repo:string, token:string, dataOwner:string, dataRepo:string}} */
  getConfig() {
    try {
      return JSON.parse(localStorage.getItem(CONFIG_KEY) || '{}');
    } catch {
      return {};
    }
  },

  setConfig(cfg) {
    localStorage.setItem(CONFIG_KEY, JSON.stringify({ owner: '', repo: '', token: '', dataOwner: '', dataRepo: '', ...cfg }));
  },

  isConfigured() {
    const c = this.getConfig();
    return !!(c.owner && c.repo && c.token);
  },

  /** 数据仓库：优先独立数据仓库，未配置则回退代码仓库 */
  _dataRepo() {
    const c = this.getConfig();
    return {
      owner: c.dataOwner || c.owner,
      repo: c.dataRepo || c.repo,
    };
  },

  /* ---------- 本地缓存 ---------- */

  // 账本和同步状态一次写入，关闭页面后仍能恢复。元数据不会上传或导出。
  loadLocal() {
    this.raw = localStorage.getItem(CACHE_KEY);
    const { _sync, ...data } = JSON.parse(this.raw ?? '{}');
    if (this.raw !== null && !Array.isArray(data.transactions)) throw new Error('缓存格式错误');
    this.state = _sync || {};
    this.local = this.raw ? data : null;
    return this.local;
  },

  checkCache() {
    if (localStorage.getItem(CACHE_KEY) !== this.raw) {
      throw Object.assign(new Error('其他页面已修改账本，请刷新后再操作'), { stale: true });
    }
  },

  saveLocal(data, state = {}) {
    if (this.raw === undefined) this.loadLocal();
    this.checkCache();
    const raw = JSON.stringify({ ...data, _sync: state });
    try {
      localStorage.setItem(CACHE_KEY, raw);
    } catch {
      throw new Error('本机保存失败，请检查浏览器剩余空间并导出备份');
    }
    this.raw = raw;
    this.state = state;
    this.local = data;
  },

  clearLocal() {
    this.checkCache();
    localStorage.removeItem(CACHE_KEY);
    this.loadLocal();
  },

  repoKey() {
    const { owner, repo } = this._dataRepo();
    return (owner + '/' + repo).toLowerCase();
  },

  // 测试新配置时不改变正在使用的凭证。
  client(cfg = this.getConfig()) {
    return Object.assign(Object.create(this), { getConfig: () => cfg });
  },

  stage(data) {
    const state = this.state || {};
    if (!this.isConfigured()) {
      this.saveLocal(data, state.repo ? { ...state, dirty: true } : {});
      return;
    }
    const repo = this.repoKey();
    if (state.repo && state.repo !== repo) throw new Error('账本仓库已切换，请刷新');
    const baseStamp = state.baseStamp ?? this.local?.meta?.updatedAt ?? 0;
    this.saveLocal(data, { ...state, repo, baseStamp, dirty: true });
  },

  /* ---------- GitHub API ---------- */

  async _request(method, path, body, timeoutMs = 20000, media = 'application/vnd.github+json') {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(API + path, {
        method,
        headers: {
          Authorization: 'Bearer ' + this.getConfig().token,
          Accept: media,
          'X-GitHub-Api-Version': '2022-11-28',
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
        cache: 'no-store',
      });
      if (!res.ok) {
        let msg = 'HTTP ' + res.status;
        try {
          const j = await res.json();
          if (j.message) msg += ' ' + j.message;
        } catch { /* 非 JSON 错误 */ }
        throw Object.assign(new Error(msg), { status: res.status });
      }
      return res.status === 204 ? null : await res.json();
    } catch (err) {
      if (err.name === 'AbortError') throw new Error('网络请求超时');
      throw err;
    } finally {
      clearTimeout(timer);
    }
  },

  repoPath() {
    const d = this._dataRepo();
    return '/repos/' + encodeURIComponent(d.owner) + '/' + encodeURIComponent(d.repo);
  },

  async fetchRemote() {
    const path = this.repoPath();
    let file;
    try {
      file = await this._request('GET', path + '/contents/' + DATA_PATH, null, 12000, 'application/vnd.github.object+json');
    } catch (e) {
      if (e.status === 404) return { exists: false, sha: null, data: null };
      throw e;
    }
    if (!file.sha) throw new Error('账本缺少版本信息');
    let data;
    if (file.encoding === 'none') {
      // 大于 1 MB 时 Contents 只返回元数据，按同一个 SHA 取原始 JSON。
      data = await this._request('GET', path + '/git/blobs/' + encodeURIComponent(file.sha),
        null, 30000, 'application/vnd.github.raw+json');
    } else {
      const binary = atob(file.content);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      data = JSON.parse(new TextDecoder().decode(bytes));
    }
    if (!Array.isArray(data?.transactions)) throw new Error('云端账本格式无效');
    return { exists: true, sha: file.sha, data };
  },

  async pushRemote(data, sha) {
    const content = btoa(unescape(encodeURIComponent(JSON.stringify(data))));
    const body = { message: 'update ledger data', content, ...(sha ? { sha } : {}) };
    const j = await this._request('PUT', this.repoPath() + '/contents/' + DATA_PATH, body);
    if (!j?.content?.sha) throw new Error('云端未返回保存版本');
    return { ok: true, sha: j.content.sha };
  },

  /** 校验 token 与仓库可访问性（设置页「测试连接」：代码仓库 + 数据仓库都要可访问） */
  async testConnection() {
    const cfg = this.getConfig();
    const d = this._dataRepo();
    const j = await this._request('GET', `/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`);
    let dataInfo = null;
    try {
      const dj = await this._request('GET', `/repos/${encodeURIComponent(d.owner)}/${encodeURIComponent(d.repo)}`);
      dataInfo = { fullName: dj.full_name, private: dj.private };
    } catch (e) {
      throw new Error(`代码仓库 OK，但数据仓库访问失败：${e.message}`);
    }
    return { ok: true, fullName: j.full_name, private: j.private, defaultBranch: j.default_branch, dataRepo: dataInfo.fullName, dataPrivate: dataInfo.private };
  },

  /* ---------- 同步（由 app 串行调用） ---------- */

  async sync() {
    const api = this.client();
    const repo = api.repoKey();
    const check = () => {
      this.checkCache();
      if (!this.isConfigured() || this.repoKey() !== repo || (this.state.repo && this.state.repo !== repo)) {
        throw Object.assign(new Error('仓库配置已变化，请刷新'), { stale: true });
      }
    };
    const conflict = () => {
      throw Object.assign(new Error('两端账本均有更改，已暂停上传，请在设置中处理'), { conflict: true });
    };
    check();
    let sha = this.state.sha;
    if (!this.state.dirty || !sha) {
      const remote = await api.fetchRemote();
      check();
      // GET 期间可能已经产生新的本机记录，必须重新读取当前状态。
      if (!this.state.dirty) {
        if (!remote.exists) {
          // GitHub 对没有访问权限的私有仓库也可能返回 404。不能报告同步成功。
          throw Object.assign(new Error('未找到云端账本，请在设置中检查仓库和访问权限'), { status: 404 });
        }
        if (remote.sha === sha) return { source: 'local', data: this.local, sha };
        // 旧版没有保存 SHA。若本地时间较新，不允许静默丢失离线更改。
        if (!sha && this.local && this.local.meta?.updatedAt > (remote.data.meta?.updatedAt || 0)) conflict();
        this.saveLocal(remote.data, { repo, sha: remote.sha });
        return { source: 'remote', data: this.local, sha: remote.sha };
      }
      if (remote.sha !== sha && (sha || remote.exists)) {
        if (sameLedger(remote.data, this.local)) {
          this.saveLocal(this.local, { repo, sha: remote.sha });
          return { source: 'local', data: this.local, sha: remote.sha };
        }
        if (sha || !this.state.baseStamp || remote.data?.meta?.updatedAt !== this.state.baseStamp) conflict();
      }
      sha = remote.sha;
    }

    let retries = 0;
    while (this.state.dirty) {
      check();
      const snapshot = this.local;
      try {
        ({ sha } = await api.pushRemote(snapshot, sha));
      } catch (e) {
        if (!(e.status === 409 || (e.status === 422 && /sha/i.test(e.message)))) throw e;
        const fresh = await api.fetchRemote();
        check();
        if (sameLedger(fresh.data, snapshot)) {
          sha = fresh.sha; // 上次已写入但响应丢失
        } else {
          if (fresh.sha !== sha) conflict();
          if (++retries > 1) throw e;
          continue;
        }
      }
      check();
      // 较早的上传完成时，只更新基准版本，保留最新本机快照。
      this.saveLocal(this.local, { repo, sha, dirty: this.local !== snapshot });
    }
    return { source: 'local', data: this.local, sha };
  },
};

function sameLedger(a, b) {
  return a && b && JSON.stringify(a) === JSON.stringify(b);
}
