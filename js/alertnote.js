/* SafeRide: small "set a loud alert tone" help card. Shows how to give the SafeRide alert number its own loud SMS tone (one time, about 1 minute). */
(function (w) {
  var KEY = 'sr_tone_done';
  try { if (localStorage.getItem(KEY) === '1') return; } catch (e) {}
  function build(num) {
    var box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:98;max-width:min(340px,calc(100vw - 24px));font:500 14px/1.45 system-ui,sans-serif;color:#fff;background:#1f3a5f;border-radius:14px;box-shadow:0 8px 28px rgba(0,0,0,.4);overflow:hidden';
    box.innerHTML = '<button type="button" data-h style="display:block;width:100%;text-align:left;border:0;background:none;color:#fff;font:700 14px system-ui;padding:11px 14px;cursor:pointer">🔔 Get a loud sound for SafeRide alerts</button>'
      + '<div data-b style="display:none;padding:0 14px 14px"><p style="margin:0 0 8px">Do this once on your phone:</p><ol style="margin:0 0 10px 18px;padding:0">'
      + '<li>Save ' + (num ? '<b>' + num + '</b>' : 'the number that sends SafeRide SMS alerts') + ' as a contact named <b>SafeRide Alert</b>.</li>'
      + '<li>Open that contact (Android: Messages, tap the chat, then Notifications. iPhone: Contacts, Edit, Text Tone).</li>'
      + '<li>Choose a <b>loud tone</b> (an alarm or siren) and turn the volume up.</li></ol>'
      + '<button type="button" data-d style="border:0;border-radius:8px;padding:8px 12px;font:700 13px system-ui;background:#fff;color:#1f3a5f;cursor:pointer">Done, hide this</button></div>';
    var b = box.querySelector('[data-b]');
    box.querySelector('[data-h]').onclick = function () { b.style.display = b.style.display === 'none' ? 'block' : 'none'; };
    box.querySelector('[data-d]').onclick = function () { try { localStorage.setItem(KEY, '1'); } catch (e) {} box.remove(); };
    document.body.appendChild(box);
  }
  document.addEventListener('DOMContentLoaded', function () {
    var f = w.SRF && SRF.alertNumber ? SRF.alertNumber() : Promise.resolve({});
    f.then(function (d) { build(d && d.number); }, function () { build(''); });
  });
})(window);