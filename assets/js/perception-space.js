// Shared geometry, print animation and controls. Each collection owns its cursor.
const perceptionSpace = (() => {
  'use strict';
  // Key poses in case-height units: x, y, pitch, yaw, roll, scale.
  const wave = [
    [-2.96, -.82, -15, -81, 41, 1.09],
    [-2.27, -.59, -7, -79, 36, 1.07],
    [-1.58, -.36, 1, -76, 31, 1.05],
    [-.97, -.17, 13, -71, 28, 1.02],
    [-.45, -.02, 23, -66, 19, 1],
    [0, 0, 36, -48, 0, 1],
    [.38, .39, 25, -51, -24, .98],
    [.77, .61, 18, -54, -37, .95],
    [1.12, .71, 21, -62, -25, .93],
    [1.46, .8, 26, -61, -8, .91],
    [1.78, .88, 28, -65, 13, .89],
    [2.12, 1.05, 33, -68, 24, .88],
    [2.46, 1.22, 38, -71, 32, .87]
  ];

  function pose(d, shelf = false) {
    if (shelf) return [d * .335, 0, 0, 90 + d * 5.3, 0, 1 - Math.min(.22, Math.abs(d) * .032)];
    const k = Math.min(wave.length - 1, Math.max(0, d + 5));
    if (Number.isInteger(k)) return wave[k];
    const start = wave[Math.floor(k)];
    const end = wave[Math.ceil(k)];
    return start.map((v, n) => v + (end[n] - v) * (k % 1));
  }

  const place = (x, y, scale) => 'translate3d(' + x + 'px,' + y + 'px,0) scale(' + scale + ')';
  const rotate = (rx, ry, rz) => 'perspective(1720px) rotateZ(' + rz + 'deg) rotateX(' + rx + 'deg) rotateY(' + ry + 'deg)';

  const light = (yaw, roll) => 132 + yaw * .65 + roll * .4;
  const dragDistance = width => Math.min(145, width / 4);
  const mobile = matchMedia('(max-width: 768px) and (min-height: 541px)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  function yearScale(ruler, items, current, select) {
    let rulerYear, rulerShelf;
    const byYear = new Map();
    items.forEach(({year}, i) => {
      if (!byYear.has(year)) byYear.set(year, []);
      byYear.get(year).push(i);
    });
    const years = new Map();
    const dates = items.map(album => album.year);
    for (let y = Math.min(...dates) - 16; y <= Math.max(...dates) + 16; y++) {
      const tick = document.createElement('button');
      tick.type = 'button';
      tick.textContent = y;
      ruler.append(tick);
      const choices = byYear.get(y) || [];
      tick.disabled = !choices.length;
      tick.tabIndex = -1;
      if (choices.length) {
        tick.title = choices.map(i => items[i].title).join(' / ');
        tick.addEventListener('click', () => select(choices[(choices.indexOf(current()) + 1) % choices.length]));
      }
      years.set(y, tick);
    }
    function update(year, shelf = false) {
      if (year !== rulerYear || shelf !== rulerShelf) {
        rulerYear = year;
        rulerShelf = shelf;
        years.forEach((tick, y) => {
          const d = y - year;
          const x = shelf ? 1.2 * d * d : 64 * d;
          const yOffset = shelf ? d * 56 : -.4 * d * d;
          tick.style.transform = 'translate(' + x + 'px,' + yOffset + 'px) rotate(' + (shelf ? -2.4 : -.72) * d + 'deg)';
          if (year === y) tick.setAttribute('aria-current', 'true');
          else tick.removeAttribute('aria-current');
          tick.tabIndex = year === y ? 0 : -1;
        });
      }
    }
    return {update, focus: year => years.get(year)?.focus({preventScroll:true})};
  }

  function wheelSteps() {
    // Separate mouse notches from small, decaying trackpad deltas.
    let accumulated = 0, lastWheel = -Infinity, lastStep = -Infinity, lastDelta = 0;
    return (event, delta) => {
      if (!delta) return;
      const now = event.timeStamp;
      const fresh = now - lastWheel > 155 || lastDelta * delta < 0;
      const notch = event.deltaMode !== 0 || Math.abs(delta) >= 80;
      const tail = now - lastWheel < 45 && Math.abs(delta) < Math.abs(lastDelta);
      lastWheel = now;
      lastDelta = delta;
      if (fresh) {
        accumulated = 0;
        lastStep = -Infinity;
      } else if (now - lastStep < (notch ? 45 : 230) || (tail && !accumulated)) return;
      accumulated += delta;
      if (!notch && Math.abs(accumulated) < 38) return;
      accumulated = 0;
      lastStep = now;
      return Math.sign(delta);
    };
  }

  function lettering(titleButton, noteElement) {
    let outgoing, focusIn, noteMotion, noteTarget = '';
    let noteSequence = 0;
    function clearTitleMotion() {
      outgoing?.remove();
      outgoing = null;
      focusIn?.cancel();
      focusIn = null;
    }

    function changeTitle(title) {
      if (titleButton.textContent === title) return;
      // While both titles are defocused, retarget the incoming text in place.
      if (titleButton.textContent && !outgoing && !reduced.matches && titleButton.animate) {
        const style = getComputedStyle(titleButton);
        const old = document.createElement('span');
        old.className = 'disc-title-out';
        old.setAttribute('aria-hidden', 'true');
        old.textContent = titleButton.textContent;
        old.style.fontSize = style.fontSize;
        old.style.letterSpacing = style.letterSpacing;
        old.style.width = style.width;
        const start = {filter: style.filter, opacity: style.opacity};
        outgoing = old;
        titleButton.after(old);
        const fade = old.animate([
          start,
          {filter: 'blur(.095em)', opacity: Math.min(.84, +start.opacity), offset: .52},
          {filter: 'blur(.18em)', opacity: 0}
        ], {duration: 260, easing: 'cubic-bezier(.42,0,.65,1)', fill: 'forwards'});
        fade.onfinish = () => {
          old.remove();
          if (outgoing === old) outgoing = null;
        };
        focusIn?.cancel();
        focusIn = titleButton.animate([
          {filter: 'blur(.18em)', opacity: 0},
          {filter: 'blur(.085em)', opacity: .85, offset: .38},
          {filter: 'blur(0)', opacity: 1}
        ], {delay: 108, duration: 387, easing: 'cubic-bezier(.32,0,.2,1)', fill: 'backwards'});
      }
      titleButton.textContent = title;
      titleButton.title = title;
    }

    function changeNote(note) {
      if (note === noteTarget && note === noteElement.textContent) return;
      noteTarget = note;
      const sequence = ++noteSequence;
      noteMotion?.cancel();
      noteMotion = null;
      if (reduced.matches || !noteElement.animate || !noteElement.textContent || !noteElement.offsetWidth) {
        noteElement.textContent = note;
        return;
      }
      const fade = noteElement.animate([
        {filter:'blur(0)', opacity:1},
        {filter:'blur(.06em)', opacity:.78, offset:.48},
        {filter:'blur(.16em)', opacity:0}
      ], {duration:180, easing:'cubic-bezier(.42,0,.65,1)', fill:'forwards'});
      noteMotion = fade;
      fade.onfinish = () => {
        if (sequence !== noteSequence) return;
        fade.cancel();
        noteElement.textContent = note;
        const reveal = noteElement.animate([
          {filter:'blur(.14em)', opacity:0},
          {filter:'blur(.07em)', opacity:.82, offset:.36},
          {filter:'blur(0)', opacity:1}
        ], {duration:360, easing:'cubic-bezier(.32,0,.2,1)'});
        noteMotion = reveal;
        reveal.onfinish = () => {
          reveal.cancel();
          if (sequence === noteSequence) noteMotion = null;
        };
      };
    }

    function clearNoteMotion() {
      noteSequence++;
      noteMotion?.cancel();
      noteMotion = null;
      noteElement.textContent = noteTarget;
    }
    reduced.addEventListener('change', clearTitleMotion);
    reduced.addEventListener('change', clearNoteMotion);
    return {changeTitle, changeNote, clearTitleMotion};
  }

  return {pose, wave, place, rotate, light, dragDistance, yearScale, lettering, wheelSteps, mobile, reduced};
})();
