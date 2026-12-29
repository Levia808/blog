(function () {
  'use strict';

  function bindIndicator(indicator, source, nested) {
    var scroller = source === window ? document.documentElement : source;
    var hideTimer = 0;
    var frame = 0;

    function update() {
      frame = 0;
      var viewport = scroller.clientHeight;
      var content = scroller.scrollHeight;
      var track = indicator.clientHeight;
      if (!viewport || content <= viewport || !track) {
        indicator.classList.remove('is-visible');
        return;
      }
      var thumb = Math.min(track, Math.max(32, Math.round(track * viewport / content)));
      var progress = Math.max(0, Math.min(1, scroller.scrollTop / (content - viewport)));
      indicator.style.setProperty('--scrollbar-thumb-size', thumb + 'px');
      indicator.style.setProperty('--scrollbar-thumb-offset', Math.round(progress * (track - thumb)) + 'px');
      indicator.classList.add('is-visible');
    }

    function scheduleUpdate() {
      if (!frame) frame = window.requestAnimationFrame(update);
    }

    function showWhileScrolling(event) {
      if (indicator.hidden) return;
      if (nested) {
        if (event.target.hasAttribute('data-scroll-region')) {
          indicator.classList.remove('is-visible');
          return;
        }
        scroller = event.target;
      }
      scheduleUpdate();
      window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(function () {
        indicator.classList.remove('is-visible');
      }, 1000);
    }

    indicator.hidden = false;
    source.addEventListener('scroll', showWhileScrolling, { passive: true, capture: nested });
    window.addEventListener('resize', function () {
      if (indicator.classList.contains('is-visible')) scheduleUpdate();
    }, { passive: true });
  }

  function initScrollIndicator() {
    var indicator = document.querySelector('[data-scroll-indicator]');
    var panel = document.querySelector('.post-dialog .note-morph');
    if (!indicator) return;
    bindIndicator(indicator, window, false);
    if (!panel) {
      var desktop = window.matchMedia('(min-width: 769px) and (hover: hover) and (pointer: fine)');
      function syncPointer() { indicator.hidden = !desktop.matches; }
      syncPointer();
      desktop.addEventListener('change', syncPointer);
      return;
    }
    // A modal lives above the page indicator. Follow its active scroll area.
    function localIndicator(parent) {
      var local = indicator.cloneNode(false);
      local.removeAttribute('data-scroll-indicator');
      parent.append(local);
      return local;
    }
    bindIndicator(localIndicator(panel), panel, true);
    panel.querySelectorAll('[data-scroll-region]').forEach(function (region) {
      bindIndicator(localIndicator(region.parentElement), region, false);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initScrollIndicator, { once: true });
  } else {
    initScrollIndicator();
  }
}());
