/**
 * main.js — 入口：注册 Service Worker 并启动应用（独立文件以配合严格 CSP）
 */

import { boot } from './app.js';

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // updateViaCache:'none' → 每次启动都向服务器核对 sw.js，发布后能尽快换上新缓存
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {});
}

boot().catch((e) => console.error(e));
