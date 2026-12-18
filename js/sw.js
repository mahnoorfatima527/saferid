/* SafeRide service worker: shows the alert notification (with the phone's notification sound and vibration) even when the site is closed. */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('push', function (e) {
  var d = {}; try { d = e.data.json(); } catch (x) {}
  e.waitUntil(self.registration.showNotification(d.title || 'SafeRide alert', {
    body: d.body || '', tag: 'saferide-' + (d.type || 'alert'), renotify: true, requireInteraction: true, silent: false,
    vibrate: d.type === 'sos' ? [500, 200, 500, 200, 500, 200, 500] : [300, 150, 300], data: { url: d.url || '/' }, icon: '../assets/favicon.png' }));
});
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) if ('focus' in list[i]) return list[i].focus();
    return self.clients.openWindow((e.notification.data && e.notification.data.url) || '/');
  }));
});