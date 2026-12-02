// file-check.js — 双击打开 index.html（file:// 协议）时的友好提示
// 说明：ES Module 在 file:// 下被浏览器 CORS 拦截，页面空白。
// 本脚本为普通脚本（非 module），可在 file:// 下加载，用于给出引导提示。
(function () {
  if (location.protocol !== 'file:') return;
  var main = document.getElementById('main');
  if (!main) return;
  main.innerHTML =
    '<div class="card error-card" style="text-align:center;padding:28px 18px;">' +
      '<div style="font-size:20px;font-weight:700;margin-bottom:8px;">无法直接双击打开</div>' +
      '<div style="color:#8E8E93;font-size:14px;line-height:1.7;">' +
        '浏览器安全限制不允许直接运行本页面。<br>请使用项目根目录的 <b>启动.bat</b> 启动，' +
        '或访问线上网址：<br><a href="https://xion-darren.github.io/ledger/" style="color:#7C5CFC;">https://xion-darren.github.io/ledger/</a>' +
      '</div>' +
    '</div>';
  var h = document.getElementById('page-title');
  if (h) h.textContent = '提示';
})();