/**
 * main.js — 入口：注册 Service Worker 并启动应用（独立文件以配合严格 CSP）
 */

import { boot } from './app.js';

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // 打开时是否已经由旧 SW 控制：是 → 说明不是首次安装，新 SW 接管后可以自动刷新
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;

  // 新 SW 接管（activate + clients.claim）：本地已持有旧页面，直接刷一次用上新缓存。
  // 没这一步的话，只有等你下次重新打开才会换成新版，容易让人以为"没更新"。
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    location.reload();
  });

  // updateViaCache:'none' → 每次启动都向服务器核对 sw.js，发布后能尽快换上新缓存
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
    .then((reg) => {
      // 主动催一次更新检查（停在前台的 PWA 靠这一步就能拿到新版本）
      if (reg && typeof reg.update === 'function') reg.update().catch(() => {});
    })
    .catch(() => {});
}

boot().catch((e) => console.error(e));
