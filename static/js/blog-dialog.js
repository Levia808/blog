(() => {
  'use strict';
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Lucide icons, ISC license in /vendor/licenses/lucide.txt
  const paths = {
    close: 'M18 6 6 18M6 6l12 12',
    check: 'M20 6 9 17l-5-5',
    warn: 'M21.73 18 13.73 4a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4M12 17h.01',
    edit: 'M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z',
    info: 'M12 16v-4M12 8h.01M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  };
  function icon(name) {
    return '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + paths[name] + '"/></svg>';
  }
  function theme(node) {
    const mode =
      document.querySelector('.wa')?.dataset.scheme ||
      document.documentElement.dataset.theme ||
      document.documentElement.style.colorScheme;
    node.toggleAttribute(
      'data-dark',
      mode
        ? mode === 'dark'
        : document.body.matches('.admin-modern-dark') || matchMedia('(prefers-color-scheme:dark)').matches,
    );
  }
  let active, notice, lastClick;
  // Keep page shortcuts and nested editors from responding to modal keystrokes.
  window.addEventListener(
    'keydown',
    (e) => {
      if (!active || !active.el.open) return;
      e.stopImmediatePropagation();
      if (e.key === 'Escape' && !e.isComposing) {
        e.preventDefault();
        active.dismiss();
      }
    },
    true,
  );
  window.addEventListener(
    'click',
    (e) => {
      if (active || e.target.closest?.('.blog-toast')) return;
      const source = e
        .composedPath()
        .find((el) => el.matches?.('button,a,[role=button],[role=menuitem],select'));
      lastClick = source && { source, box: source.getBoundingClientRect(), time: performance.now() };
    },
    true,
  );

  function origin(source, fallback) {
    const recent = lastClick && performance.now() - lastClick.time < 1200 ? lastClick : null;
    const trigger = source || recent?.source || (fallback ? null : document.activeElement);
    const r = trigger && trigger.getBoundingClientRect();
    if (trigger !== document.body && r?.width && r.width < innerWidth * 0.9 && r.height < 130) return r;
    return recent?.box.width
      ? recent.box
      : fallback || new DOMRect(innerWidth / 2 - 28, innerHeight / 2 - 22, 56, 44);
  }

  // Both the glass and its unwarped content follow a single reversible timeline.
  function travel(dialog, from, isNotice = false) {
    const glass = dialog.firstElementChild,
      form = dialog.lastElementChild;
    let frame,
      progress = 0;
    function draw() {
      const box = dialog.getBoundingClientRect(),
        p = progress;
      if (!box.width || !box.height) return;
      const x = (from.x + from.width / 2 - box.x - box.width / 2) * (1 - p);
      const y = (from.y + from.height / 2 - box.y - box.height / 2) * (1 - p);
      const w = from.width + (box.width - from.width) * p,
        h = from.height + (box.height - from.height) * p;
      const shift = 'translate3d(' + x + 'px,' + y + 'px,0)';
      Object.assign(glass.style, {
        width: w + 'px',
        height: h + 'px',
        left: (box.width - w) / 2 + 'px',
        top: (box.height - h) / 2 + 'px',
        transform: shift,
        borderRadius: 11 + (isNotice ? 5 : 14) * p + 'px',
      });
      form.style.transform = shift + ' scale(' + Math.min(1, w / box.width, h / box.height) + ')';
      form.style.opacity = Math.max(0, Math.min(1, (p - 0.12) * 1.8));
      form.style.pointerEvents = p < 0.55 ? 'none' : 'auto';
      if (!isNotice) dialog.style.setProperty('--shade', p);
    }
    const observer = new ResizeObserver(draw);
    observer.observe(dialog);
    function run(to, done) {
      cancelAnimationFrame(frame);
      const start = performance.now(),
        previous = progress;
      const duration = reduced() ? 0 : (to ? 430 : 280) * Math.abs(to - previous);
      function tick(now) {
        const t = duration ? Math.min(1, Math.max(0, (now - start) / duration)) : 1;
        progress = previous + (to - previous) * (1 - (1 - t) ** 4);
        draw();
        if (t < 1) frame = requestAnimationFrame(tick);
        else done?.();
      }
      tick(start);
    }
    run(1);
    return (immediate, done) => {
      const finish = () => {
        cancelAnimationFrame(frame);
        observer.disconnect();
        done();
      };
      if (immediate) finish();
      else run(0, finish);
    };
  }
  function ask(options, input = false) {
    if (typeof options === 'string') options = { message: options };
    const {
      message = '',
      title = input ? '请输入内容' : '确认操作',
      confirmText = '确认',
      cancelText = '取消',
      value = '',
      label = '',
      danger = false,
      source,
      maxLength,
      readOnly = false,
    } = options;
    const from = active?.el.firstElementChild.getBoundingClientRect() || origin(source);
    active?.cancel();
    const el = document.createElement('dialog');
    el.className = 'blog-dialog cv-flight' + (options.admin ? ' work-confirm' : '');
    el.toggleAttribute('data-danger', danger);
    el.setAttribute('data-lenis-prevent', '');
    el.setAttribute('role', input ? 'dialog' : 'alertdialog');
    el.setAttribute('aria-labelledby', 'blog-question');
    el.setAttribute('aria-describedby', 'blog-details');
    theme(el);
    el.innerHTML =
      '<div class="cv-glass" aria-hidden="true"></div><form class="cv-confirm" novalidate>' +
      '<button type="button" class="cv-confirm-close" aria-label="关闭">' +
      icon('close') +
      '</button>' +
      '<div class="cv-symbol">' +
      icon(danger ? 'warn' : input ? 'edit' : 'info') +
      '</div>' +
      '<h2 id="blog-question"></h2><p id="blog-details"></p>' +
      (input ? '<label><span></span><input autocomplete="off"></label><small role="alert"></small>' : '') +
      '<div class="cv-confirm-actions"><button type="button" value="cancel" data-cf-no></button>' +
      '<button type="submit" value="ok" data-cf-yes></button></div></form>';
    const form = el.querySelector('form'),
      field = form.querySelector('input'),
      safe = form.querySelector('[value=cancel]');
    form.dataset.danger = String(danger);
    if (!message) el.removeAttribute('aria-describedby');
    form.querySelector('h2').textContent = title;
    form.querySelector('p').textContent = message;
    safe.textContent = cancelText;
    form.querySelector('[value=ok]').textContent = confirmText;
    if (field) {
      form.querySelector('label span').textContent = label || title;
      field.value = value;
      field.readOnly = readOnly;
      if (maxLength) field.maxLength = maxLength;
      field.oninput = () => {
        form.querySelector('small').textContent = '';
        field.removeAttribute('aria-invalid');
      };
    }
    (field || safe).autofocus = true;
    document.body.append(el);
    el.showModal();
    (field || safe).focus({ preventScroll: true });
    field?.select();
    const back = travel(el, from);
    return new Promise((resolve) => {
      const negative = input ? null : false;
      let decision = negative;
      let closing = false,
        pressed = false;
      function end(result, immediate = false) {
        if (closing && !immediate) return;
        if (!closing) decision = result;
        closing = true;
        form.inert = true;
        back(immediate, () => {
          if (active?.el === el) active = null;
          el.close();
          el.remove();
          resolve(decision);
        });
      }
      active = { el, cancel: () => end(negative, true), dismiss: () => end(negative) };
      el.oncancel = (e) => {
        e.preventDefault();
        end(negative);
      };
      el.onclose = () => {
        if (!closing) end(negative, true);
      };
      el.onpointerdown = (e) => {
        pressed = e.target === el && e.button === 0 && e.detail < 2;
      };
      el.onclick = (e) => {
        if (pressed && e.target === el && e.detail === 1) end(negative);
        pressed = false;
      };
      safe.onclick = form.querySelector('.cv-confirm-close').onclick = () => end(negative);
      form.onsubmit = (e) => {
        e.preventDefault();
        if (field && !field.value.trim()) {
          form.querySelector('small').textContent = '请填写' + (label || '内容');
          field.setAttribute('aria-invalid', 'true');
          field.focus();
          return;
        }
        end(field ? field.value : true);
      };
    });
  }
  function toast(message, type) {
    if (!message) return false;
    const from =
      notice?.el.firstElementChild.getBoundingClientRect() ||
      origin(null, new DOMRect(innerWidth / 2 - 24, innerHeight - 54, 48, 38));
    notice?.close(true);
    const el = document.createElement('div');
    el.className = 'cv-flight blog-toast';
    el.setAttribute('popover', 'manual');
    const error = type === 'error' || type === 'warning';
    el.toggleAttribute('data-error', error);
    theme(el);
    el.innerHTML =
      '<div class="cv-glass" aria-hidden="true"></div><div class="cv-notice">' +
      icon(error ? 'warn' : type === 'success' ? 'check' : 'info') +
      '<span role="status"></span><button type="button" aria-label="关闭提示">' +
      icon('close') +
      '</button></div>';
    document.body.append(el);
    el.showPopover?.();
    el.querySelector('span').textContent = message;
    const back = travel(el, from, true);
    function close(immediate = false) {
      clearTimeout(timer);
      el.inert = true;
      back(immediate, () => {
        if (notice?.el === el) notice = null;
        el.remove();
      });
    }
    const timer = setTimeout(close, error ? 5200 : 3000);
    el.querySelector('button').onclick = () => close();
    notice = { el, close };
    return true;
  }
  window.BlogDialog = { confirm: (options) => ask(options), input: (options) => ask(options, true), toast };
})();
