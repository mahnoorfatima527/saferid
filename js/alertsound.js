/* SafeRide alert sound: when an SOS / over-speed / call alert is raised, every signed-in phone that is also texted
   (admins, and the students and driver of that bus) plays a siren, vibrates and shows a banner while the page is open.
   Browsers only allow sound after the person has touched the page once, so a small "Alert sound" chip is shown until then. */
(function (w) {
  var ctx = null, master = null, muted = false, since = null, timer = null, stopSiren = null, banner = null;
  try { muted = localStorage.getItem('sr_mute') === '1'; } catch (e) {}

  function audio() {
    if (!ctx) { var C = w.AudioContext || w.webkitAudioContext; if (!C) return null; try { ctx = new C(); } catch (e) { return null; } }
    if (ctx.state === 'suspended') ctx.resume().catch(function () {});
    return ctx;
  }
  /* one tone */
  function tone(c, t, f, d, vol) {
    var o = c.createOscillator(), g = c.createGain();
    o.type = 'square'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.setValueAtTime(vol, t + d - 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + d + 0.02);
  }
  /* siren: two alternating pitches. kind 'sos' = loud, about 8 s; anything else = three short beeps */
  function play(kind) {
    if (muted) return;
    var c = audio(); if (!c || c.state !== 'running') return;
    if (!master) { master = c.createGain(); master.connect(c.destination); }
    var t = c.currentTime + 0.05, i;
    if (kind === 'sos' || kind === 'call') { for (i = 0; i < 16; i++) tone(c, t + i * 0.5, i % 2 ? 1100 : 760, 0.5, 0.5); }
    else { for (i = 0; i < 3; i++) tone(c, t + i * 0.35, 980, 0.22, 0.4); }
    try { navigator.vibrate && navigator.vibrate(kind === 'sos' ? [500, 200, 500, 200, 500, 200, 500] : [300, 150, 300]); } catch (e) {}
  }
  function halt() { if (master) { try { master.disconnect(); } catch (e) {} master = null; } try { navigator.vibrate && navigator.vibrate(0); } catch (e) {} }

  /* banner */
  function show(a) {
    var GPS = { gps_lost: 'GPS LOST', device_offline: 'TRACKER OFFLINE', stoppage: 'UNEXPECTED STOP', invalid_gps: 'INVALID GPS DATA', power_cut: 'TRACKER POWER CUT', tamper: 'TRACKER TAMPER' };
    var title = a.type === 'sos' ? 'SOS ALERT' : a.type === 'call' ? 'CALL REQUEST' : GPS[a.type] || 'OVER-SPEED';
    var text = a.type === 'sos' ? (a.who || 'A passenger') + (a.bus ? ' on ' + a.bus : '') + ' needs help.'
      : a.type === 'call' ? (a.who || 'A driver') + (a.bus ? ' on ' + a.bus : '') + ' asks for a call back.'
      : GPS[a.type] ? (a.bus || 'A bus') + ': ' + (a.detail || title.toLowerCase()) + '.'
      : (a.bus || 'A bus') + ' is over-speeding' + (a.speed != null ? ' at ' + Math.round(a.speed) + ' km/h' : '') + '.';
    if (!banner) {
      banner = document.createElement('div'); banner.setAttribute('role', 'alert');
      banner.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:2147483000;padding:14px 16px;display:flex;gap:12px;align-items:center;background:#b42332;color:#fff;font:600 15px/1.35 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.4)';
      banner.innerHTML = '<div style="flex:1"><b data-t style="display:block;letter-spacing:.06em;font-size:13px"></b><span data-m></span></div><button type="button" style="border:0;border-radius:8px;padding:10px 14px;font:700 14px system-ui;background:#fff;color:#b42332;cursor:pointer">Dismiss</button>';
      banner.querySelector('button').onclick = function () { banner.style.display = 'none'; halt(); };
      document.body.appendChild(banner);
    }
    banner.querySelector('[data-t]').textContent = title; banner.querySelector('[data-m]').textContent = text; banner.style.display = 'flex';
    try { if ('Notification' in w && Notification.permission === 'granted' && document.hidden) new Notification('SafeRide ' + title, { body: text, tag: 'saferide-alert', requireInteraction: true }); } catch (e) {}
  }

  /* chip: asks for the first touch (needed for sound) and lets the person mute */
  function chip() {
    var b = document.createElement('button'); b.type = 'button';
    b.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:99;padding:7px 12px;border-radius:999px;border:0;font:600 12px system-ui;color:#fff;background:#2b6cb0;cursor:pointer';
    function label() { b.textContent = muted ? 'Alert sound: off' : (ctx && ctx.state === 'running' ? 'Alert sound: on' : 'Tap to enable alert sound'); b.style.background = muted ? '#555' : (ctx && ctx.state === 'running' ? '#2f855a' : '#2b6cb0'); }
    b.onclick = function () {
      if (!ctx || ctx.state !== 'running') { muted = false; audio(); setTimeout(function () { play('spd'); label(); }, 150); }
      else muted = !muted;
      var why = [];
      if (!ctx || ctx.state !== 'running') why.push('the browser is blocking sound, tap again');
      if (!w.isSecureContext) why.push('notifications when the site is closed need https:// (this page is http://)');
      else if (!('Notification' in w) || !('PushManager' in w)) why.push('this browser cannot show closed-site notifications (on iPhone add the site to the Home Screen)');
      else if (Notification.permission === 'denied') why.push('notifications are blocked: allow them in the browser site settings');
      if (!muted) { try { w.SR && SR.toast && SR.toast(why.length ? 'Sound test played. Note: ' + why.join('; ') + '. Also raise the media volume and turn off silent mode.' : 'Sound test played. If you heard nothing, raise the media volume and turn off silent mode.', !!why.length); } catch (e) {} }
      try { localStorage.setItem('sr_mute', muted ? '1' : '0'); } catch (e) {}
      subscribePush();
      label();
    };
    b.style.display = 'none'; document.body.appendChild(b); label();
    ['touchstart', 'click', 'keydown'].forEach(function (ev) { document.addEventListener(ev, function once() { audio(); setTimeout(label, 200); }, { once: true, passive: true }); });
  }

  /* phone notification that arrives even when SafeRide is closed (Android Chrome; on iPhone add the site to the Home Screen first) */
  function subscribePush() {
    if (!('serviceWorker' in navigator) || !('PushManager' in w) || !('Notification' in w)) return;
    Notification.requestPermission().then(function (p) {
      if (p !== 'granted') return;
      /* the worker lives in js/, so its scope is js/: use its own registration (serviceWorker.ready would wait for a page-scope worker forever) */
      return navigator.serviceWorker.register('js/sw.js').then(function (reg) {
        if (reg.active) return reg;
        return new Promise(function (res) { var sw = reg.installing || reg.waiting; if (!sw) return res(reg);
          sw.addEventListener('statechange', function () { if (sw.state === 'activated') res(reg); }); });
      }).then(function (reg) {
        return SRF.pushKey().then(function (k) {
          var raw = atob(k.key.replace(/-/g, '+').replace(/_/g, '/')), key = new Uint8Array(raw.length);
          for (var i = 0; i < raw.length; i++) key[i] = raw.charCodeAt(i);
          return reg.pushManager.getSubscription().then(function (s) { return s || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); });
        });
      }).then(function (sub) { return SRF.pushSub(JSON.parse(JSON.stringify(sub))); });
    }).catch(function () {});
  }
  function poll() {
    var q = since === null ? '' : '?since=' + since;
    SRF.feed(q).then(function (d) {
      if (since !== null) (d.items || []).forEach(function (a) { show(a); play(a.type); });
      since = d.last;
    }, function () {});
  }
  function start() {
    if (!w.SRF || !SRF.feed) return;
    chip(); poll(); try { if ('Notification' in w && Notification.permission === 'granted') subscribePush(); } catch (e) {} timer = setInterval(poll, 4000);
  }
  w.SR = w.SR || {}; w.SR.beep = function (kind) { play(kind || 'spd'); }; w.SR.alertSound = { start: start, play: play };
  document.addEventListener('DOMContentLoaded', function () { setTimeout(start, 600); });
})(window);