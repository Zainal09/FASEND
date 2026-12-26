// Hanya untuk notifikasi versi web: mengetuk notifikasi membuka chat yang sesuai
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({type: 'window'}).then(function (list) {
    if (!list.length) return self.clients.openWindow('./');
    list[0].postMessage(e.notification.data);
    return list[0].focus();
  }));
});
