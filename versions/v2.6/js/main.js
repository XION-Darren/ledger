/**
 * main.js — 入口：注册 Service Worker 并启动应用（独立文件以配合严格 CSP）
 */

import { boot } from './app.js';
import { BUILD } from './version.js';

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // 打开时是否已经由旧 SW 控制：是 → 说明不是首次安装
  const hadController = !!navigator.serviceWorker.controller;
  const RELOAD_KEY = 'ledger:sw-reload';

  /**
   * 新 SW 接管后刷新一次，让当前页面用上新缓存。
   * 加 sessionStorage 防抖：GitHub Pages 的 CDN 有约 10 分钟缓存窗口，
   * 发布后新旧 sw.js 可能来回切换，不设防会变成反复刷新（页面一直闪）。
   * 规则：每个标签页会话最多自动刷新一次，之后安静地等你下次打开。
   */
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;                       // 首次安装不用刷
    if (sessionStorage.getItem(RELOAD_KEY)) return;    // 本会话已刷过，防循环
    sessionStorage.setItem(RELOAD_KEY, BUILD);
    location.reload();
  });

  // sw.js 带 BUILD 查询串：每次发版 URL 都不同，能绕开 CDN 缓存的旧副本
  navigator.serviceWorker.register(`./sw.js?v=${BUILD}`, { scope: './', updateViaCache: 'none' })
    .then((reg) => {
      if (reg && typeof reg.update === 'function') reg.update().catch(() => {});
    })
    .catch(() => {});
}

boot().catch((e) => console.error(e));
