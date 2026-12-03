/* 簡易アクセス制限（関係者以外に画面を見せないための鍵）
 *
 * QRコードのURLの末尾に「#k=アクセスキー」が付いています。一度開けば、その端末では
 * 以後キーなしで開けます。キーがない時はパスコード入力画面になります。
 * ここにはキーそのものではなく、キーのハッシュ値だけを書いています（setup_key.py が書き換える）。
 * ※ 静的サイトなので、本格的な認証ではありません（詳しくは README）。
 */
(function () {
  'use strict';
  var ACCESS_HASH = '9280f1d6539a0340c6a404b76521470754b99f53d3042d3481aa356232002028';
  var STORE_KEY = 'voucher_v2_access';
  var PLAIN_KEY = 'voucher_v2_key';   // サーバーへ履歴を送る時に使う

  function sha256(ascii) {
    function rr(v, a) { return (v >>> a) | (v << (32 - a)); }
    var maxWord = Math.pow(2, 32), result = '', words = [], bitLen = ascii.length * 8;
    var hash = [], k = [], pc = 0, isComposite = {}, i, j;
    for (var cand = 2; pc < 64; cand++) {
      if (!isComposite[cand]) {
        for (i = 0; i < 313; i += cand) isComposite[i] = cand;
        hash[pc] = (Math.pow(cand, 0.5) * maxWord) | 0;
        k[pc++] = (Math.pow(cand, 1 / 3) * maxWord) | 0;
      }
    }
    hash = hash.slice(0, 8);
    ascii += '\x80';
    while (ascii.length % 64 - 56) ascii += '\x00';
    for (i = 0; i < ascii.length; i++) {
      j = ascii.charCodeAt(i);
      if (j >> 8) return '';
      words[i >> 2] |= j << ((3 - i) % 4) * 8;
    }
    words[words.length] = (bitLen / maxWord) | 0;
    words[words.length] = bitLen;
    for (j = 0; j < words.length;) {
      var w = words.slice(j, j += 16), old = hash;
      hash = hash.slice(0, 8);
      for (i = 0; i < 64; i++) {
        var w15 = w[i - 15], w2 = w[i - 2], a = hash[0], e = hash[4];
        var t1 = hash[7] + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & hash[5]) ^ ((~e) & hash[6])) + k[i] +
          (w[i] = (i < 16) ? w[i] : (w[i - 16] + (rr(w15, 7) ^ rr(w15, 18) ^ (w15 >>> 3)) + w[i - 7] +
            (rr(w2, 17) ^ rr(w2, 19) ^ (w2 >>> 10))) | 0);
        var t2 = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(t1 + t2) | 0].concat(hash);
        hash[4] = (hash[4] + t1) | 0;
      }
      for (i = 0; i < 8; i++) hash[i] = (hash[i] + old[i]) | 0;
    }
    for (i = 0; i < 8; i++) {
      for (j = 3; j + 1; j--) {
        var b = (hash[i] >> (j * 8)) & 255;
        result += ((b < 16) ? '0' : '') + b.toString(16);
      }
    }
    return result;
  }
  function check(key) { return !!key && sha256(String(key).trim()) === ACCESS_HASH; }
  function remember(key) {
    try {
      localStorage.setItem(STORE_KEY, ACCESS_HASH);
      if (key) localStorage.setItem(PLAIN_KEY, String(key).trim());
    } catch (e) {}
  }

  window.VoucherGate = { sha256: sha256 };

  // キー未設定（ローカルで setup_key.py を実行していない）時は制限しない
  if (ACCESS_HASH.indexOf('__') === 0) { window.VoucherGate.ok = true; return; }

  var ok = false;
  var m = /(?:^#|&)k=([^&]+)/.exec(location.hash);
  if (m) {
    var key = '';
    try { key = decodeURIComponent(m[1]); } catch (e) {}
    if (check(key)) { ok = true; remember(key); }
    // 画面共有やスクリーンショットでキーが漏れないよう、URLから消す
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
  }
  if (!ok) { try { ok = localStorage.getItem(STORE_KEY) === ACCESS_HASH; } catch (e) {} }
  window.VoucherGate.ok = ok;
  if (ok) return;

  // ---- パスコード入力画面 ----
  document.addEventListener('DOMContentLoaded', function () {
    document.title = '関係者専用';
    document.body.className = '';
    document.body.setAttribute('style',
      'margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;' +
      'background:#f1f5f9;color:#0f172a;font-family:-apple-system,"Hiragino Sans","Noto Sans JP",sans-serif;padding:16px');
    document.body.innerHTML =
      '<form id="gateForm" style="background:#fff;padding:24px;border-radius:16px;max-width:340px;width:100%;' +
      'box-shadow:0 4px 16px rgba(0,0,0,.08);text-align:center">' +
      '<div style="font-size:20px;font-weight:800;margin-bottom:8px">関係者専用ページです</div>' +
      '<p style="font-size:14px;color:#475569;margin:0 0 16px">配布されたQRコードから開くか、パスコードを入力してください。</p>' +
      '<input id="gateKey" type="password" autocomplete="off" autocapitalize="off" placeholder="パスコード" ' +
      'style="width:100%;font-size:18px;padding:12px;border:1px solid #cbd5e1;border-radius:10px;box-sizing:border-box">' +
      '<div id="gateErr" style="color:#dc2626;font-size:13px;min-height:20px;margin-top:6px"></div>' +
      '<button style="width:100%;font-size:16px;font-weight:700;padding:12px;border:0;border-radius:10px;' +
      'background:#1e3a8a;color:#fff">開く</button></form>';
    document.getElementById('gateForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var typed = document.getElementById('gateKey').value;
      if (check(typed)) { remember(typed); location.reload(); }
      else { document.getElementById('gateErr').textContent = 'パスコードが違います'; }
    });
  });
})();
