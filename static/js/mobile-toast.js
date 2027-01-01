(function () {
  'use strict';
  var region;
  var timer;
  window.showMobileToast = function (message, type) {
    if (window.BlogDialog) return window.BlogDialog.toast(message, type);
    if (!region) {
      region = document.createElement('div');
      region.className = 'mobile-toast-region';
      region.setAttribute('role', 'status');
      region.setAttribute('aria-atomic', 'true');
      document.body.appendChild(region);
    }
    var notice = document.createElement('div');
    notice.className = 'mobile-toast';
    notice.textContent = message;
    region.replaceChildren(notice);
    clearTimeout(timer);
    timer = setTimeout(function () { notice.remove(); }, 2380);
    return true;
  };
})();
