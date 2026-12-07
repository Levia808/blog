(function () {
  'use strict';
  var mobile = window.matchMedia('(max-width: 768px)');
  var region;
  var timer;
  window.showMobileToast = function (message) {
    if (!mobile.matches) return false;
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
