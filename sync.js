/* 履歴をサーバー（管理者ダッシュボード）へ送る処理
 *
 * ・入場／消込／リセットの記録を「送信待ち」に入れ、サーバーへ送る（届かなければ後で再送）
 * ・管理者が「全端末の使用記録をリセット」したら、この端末の使用記録も消す
 * ・送り先は config.js の apiBase。空ならサーバーには何も送らない（端末の中だけで動く）
 */
(function () {
  'use strict';
  var cfg = window.VOUCHER_CONFIG || {};
  var API = String(cfg.apiBase || '').replace(/\/+$/, '');
  var OUTBOX = 'voucher_v2_outbox', DEVICE = 'voucher_v2_device', EPOCH = 'voucher_v2_epoch', KEY = 'voucher_v2_key';
  var DRESET = 'voucher_v2_device_reset';   // 管理者がこの端末だけをリセットした回数
  var MAX_OUTBOX = 300, BATCH = 50, POLL_MS = 30000;

  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function rid(n) {
    var a = 'abcdefghijkmnpqrstuvwxyz23456789', s = '';
    var buf = (window.crypto && crypto.getRandomValues) ? crypto.getRandomValues(new Uint8Array(n)) : null;
    for (var i = 0; i < n; i++) s += a[(buf ? buf[i] : Math.floor(Math.random() * 256)) % a.length];
    return s;
  }
  function deviceId() {
    var d = get(DEVICE);
    if (!d) { d = rid(10); set(DEVICE, d); }
    return d;
  }
  function deviceName() {
    var ua = navigator.userAgent || '';
    var os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android'
      : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'その他';
    var br = /EdgA?\//.test(ua) ? 'Edge' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox'
      : /Safari\//.test(ua) ? 'Safari' : 'ブラウザ';
    return os + ' / ' + br;
  }
  function readOutbox() {
    try { var a = JSON.parse(get(OUTBOX) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function writeOutbox(a) {
    while (a.length > MAX_OUTBOX) a.shift();
    set(OUTBOX, JSON.stringify(a));
  }
  function localEpoch() { var n = parseInt(get(EPOCH), 10); return isNaN(n) ? null : n; }

  var sending = false;
  async function flush() {
    if (!API || sending) return;
    var key = get(KEY);
    var box = readOutbox();
    if (!key || !box.length) return;
    sending = true;
    try {
      var batch = box.slice(0, BATCH);
      var r = await fetch(API + '/api/events', {
        method: 'POST', mode: 'cors', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify({ events: batch })
      });
      if (!r.ok) return;
      var res = await r.json();
      var done = {};
      (res.accepted || []).forEach(function (id) { done[id] = 1; });
      batch.forEach(function (e) { done[e.id] = 1; });  // 不正な形式で受け付けられなかった分も再送しない
      writeOutbox(readOutbox().filter(function (e) { return !done[e.id]; }));
      if (readOutbox().length) setTimeout(flush, 500);
    } catch (e) { /* 電波がない時など。次の機会に再送 */ }
    finally { sending = false; }
  }

  // 管理者リセット（全端末／この端末だけ）の確認。リセットされていたら onReset() を呼ぶ
  var onResetCb = null;
  async function checkEpoch() {
    if (!API) return;
    var key = get(KEY);
    if (!key) return;
    try {
      var r = await fetch(API + '/api/epoch?device=' + encodeURIComponent(deviceId()), { mode: 'cors', cache: 'no-store', headers: { Authorization: 'Bearer ' + key } });
      if (!r.ok) return;
      var res = await r.json();
      var server = res.epoch, dserver = typeof res.deviceReset === 'number' ? res.deviceReset : 0;
      if (typeof server !== 'number') return;
      var mine = localEpoch();
      var dmine = parseInt(get(DRESET), 10);
      if (isNaN(dmine)) dmine = 0;   // まだ一度も確認していない端末は0回として比べる（前の版の端末も漏れなく反映）
      set(EPOCH, String(server));
      set(DRESET, String(dserver));
      var allReset = mine !== null && server > mine;
      var devReset = dserver > dmine;
      if ((allReset || devReset) && onResetCb) onResetCb(server);
    } catch (e) {}
  }

  window.VoucherSync = {
    enabled: !!API,
    deviceId: deviceId,
    pending: function () { return readOutbox().length; },
    // ev: { type, day, label, source, sim, at }
    enqueue: function (ev) {
      var box = readOutbox();
      box.push({
        id: deviceId() + '-' + Date.now().toString(36) + '-' + rid(4),
        device: deviceId(), deviceName: deviceName(),
        type: ev.type, day: ev.day || null, label: ev.label || null, source: ev.source || null,
        epoch: localEpoch(), at: ev.at || new Date().toISOString()
      });
      writeOutbox(box);
      flush();
    },
    flush: flush,
    start: function (onReset) {
      onResetCb = onReset || null;
      if (!API) return;
      checkEpoch().then(flush);
      setInterval(function () { if (!document.hidden) { checkEpoch(); flush(); } }, POLL_MS);
      document.addEventListener('visibilitychange', function () { if (!document.hidden) { checkEpoch(); flush(); } });
      window.addEventListener('online', function () { checkEpoch(); flush(); });
    }
  };
})();
