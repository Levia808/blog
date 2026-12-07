(function () {
  'use strict';
  if (!window.PwaSync || !window.PwaSync.enabled) return;
  var messages = {
    'repository.media': '媒体已发布，可在其他设备查看。',
    'moment.create': '动态已发布',
    'moment.update': '动态修改已同步',
    'moment.delete': '动态已删除',
    'moment.visibility': '可见性已更新',
    'profile.update': '个人资料已更新',
    'profile.avatar': '头像已更新'
  };
  window.PwaSync.on('synced', function (detail) {
    var message = detail.task && messages[detail.task.type];
    if (message && window.showMobileToast) window.showMobileToast(message);
  });
})();
