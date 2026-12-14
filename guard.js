/* =========================================================
   Guard — loaded first, before anything else.
   1. The portal never runs inside a frame of another site (stops "clickjacking": a fake page laid over ours).
   2. The sign-in page shows the official address, and warns loudly when the page is opened from any other address
      (a copied / look-alike site).
   ========================================================= */
(function () {
  'use strict';
  // 1. no framing
  if (window.top !== window.self) {
    document.documentElement.style.display = 'none';
    try { window.top.location.replace(window.self.location.href); } catch (e) { /* the other site blocks it: the page simply stays hidden */ }
    return;
  }
  // 2. official addresses (add a custom domain here when the portal gets one)
  var OFFICIAL = ['redcamilo-arch.github.io', 'localhost', '127.0.0.1'];
  var host = location.hostname, ok = OFFICIAL.indexOf(host) >= 0 && (location.protocol === 'https:' || host === 'localhost' || host === '127.0.0.1');
  window.PORTAL_ADDRESS_OK = ok;
  function note() {
    var css = 'max-width:420px;margin:10px auto 0;padding:8px 12px;border-radius:8px;font:13px/1.4 system-ui,sans-serif;text-align:left;';
    var html = ok
      ? '<div style="' + css + 'background:#eef6ee;color:#1d4d2a;border:1px solid #bcdcc2">🔒 Before you type your password, check that the address bar shows <b>' + location.origin.replace(/[<>&"]/g, '') + '</b>. We never ask for your password by e-mail, chat or phone — never type it on a page you reached from a link in a message.</div>'
      : '<div style="' + css + 'background:#fde8e8;color:#7a1010;border:2px solid #d33">⚠️ <b>This is not the official address of the portal</b> (' + host.replace(/[<>&"]/g, '') + '). Do not type your password here. Close this page and open the portal from your saved bookmark.</div>';
    var forms = document.querySelectorAll('#login-form, #gate form');
    for (var i = 0; i < forms.length; i++) if (!forms[i].querySelector('.addrnote')) { var d = document.createElement('div'); d.className = 'addrnote'; d.innerHTML = html; forms[i].appendChild(d); }
  }
  document.addEventListener('DOMContentLoaded', function () { note(); new MutationObserver(note).observe(document.body, { childList: true }); });
})();
