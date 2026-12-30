import { createLiquidChrome } from './liquid-chrome.js';

const root = document.documentElement;
const hero = document.querySelector('.levia-hero');
const $ = selector => hero.querySelector(selector);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const mobile = matchMedia('(max-width: 768px)');
const header = document.getElementById('siteHeader');
const standalone = root.classList.contains('pwa-standalone');
const mobileHeader = document.querySelector(standalone ? '.pwa-app-header' : '#siteHeaderMobile');
const links = [...header.querySelectorAll('.nf-link')];
const account = header.querySelector('.nf-actions');
const login = header.querySelector('#navLoginBtn');
const brand = header.querySelector('.nav-mark');
const replay = $('#replay');
const caption = $('.caption');
const isDark = () => root.dataset.theme === 'dark';

// Rasterize the unanimated SVG once. RG stores the lens slopes, B its exact footprint.
function makeLogoLens() {
  const mask = document.createElement('canvas');
  mask.width = 502 * 3;
  mask.height = 132 * 3;
  const ctx = mask.getContext('2d', {willReadFrequently: true});
  ctx.setTransform(3, 0, 0, 3, 36, 36);
  for (const shape of hero.querySelectorAll('#glint use, .word path, .word rect')) {
    ctx.save();
    const corner = shape.localName === 'use';
    if (!corner) ctx.translate(138, 0);
    const transforms = (corner ? shape.parentNode : shape).transform.baseVal;
    for (const {matrix: m} of transforms) ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
    if (shape.localName === 'rect') {
      const {x,y,width,height} = shape.getBBox();
      ctx.fillRect(x,y,width,height);
    } else ctx.fill(new Path2D((corner ? document.getElementById('corner') : shape).getAttribute('d')));
    ctx.restore();
  }
  ctx.resetTransform();
  const {width, height} = mask;
  const map = ctx.getImageData(0, 0, width, height);
  const data = map.data;
  const surface = document.createElement('canvas');
  surface.width = width;
  surface.height = height;
  const bump = surface.getContext('2d');
  bump.filter = 'blur(10px)';
  bump.drawImage(mask, 0, 0);
  const z = bump.getImageData(0, 0, width, height).data;
  for (let i = 3; i < data.length; i += 4) {
    data[i - 3] = 128 + (z[i + 8] - z[i - 8]) * 3;
    data[i - 2] = 128 + (z[i + width * 8] - z[i - width * 8]) * 3;
    data[i - 1] = data[i];
    data[i] = 255;
  }
  return map;
}
const logoLens = makeLogoLens();

// The SVG fill confines the texture to the ink and leaves the cutouts clear.
function printTexture() {
  const tile = document.createElement('canvas');
  const n = tile.width = tile.height = 640;
  const ctx = tile.getContext('2d');
  const texture = ctx.createImageData(n, n);
  const pixels = texture.data;
  const random = Math.random;
  for (let i = 0; i < pixels.length; i += 4) {
    const value = random() + random() - 1;
    const fleck = random() < .009;
    const shade = value > 0 ? 255 : 0;
    pixels[i] = pixels[i+1] = pixels[i+2] = shade;
    pixels[i+3] = fleck ? 45 + random() * 96 : Math.abs(value) * 55;
  }
  ctx.putImageData(texture, 0, 0);
  for (let i = 0; i < 5900; i++) {
    const x = random() * n, y = random() * n;
    const angle = random() * Math.PI, length = 1 + 15 * random() ** 3;
    const dx = Math.cos(angle) * length, dy = Math.sin(angle) * length;
    ctx.strokeStyle = i % 2 ? '#fff5' : '#15130f30';
    ctx.lineWidth = .28 + random() * .72;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + dx * .5 + random() - .5, y + dy * .5 + random() - .5, x + dx, y + dy);
    ctx.stroke();
  }
  $('#print image').setAttribute('href', tile.toDataURL());
  $('h1').classList.add('printed');
}

function sizePrint() {
  $('#print').setAttribute('patternTransform', 'scale(' + 478 / $('h1').clientWidth + ')');
}
sizePrint();
printTexture();
new ResizeObserver(sizePrint).observe($('h1'));

const motion = $('#motion');
let paused = false;
motion.onclick = () => {
  paused = !paused;
  motion.setAttribute('aria-pressed', !paused);
  motion.title = paused ? '继续背景动画' : '暂停背景动画';
  renderChrome();
};

const animations = [];
const ease = 'cubic-bezier(.76,0,.16,1)';
const settle = 'cubic-bezier(.16,1,.3,1)';
function animate(node, frames, duration, delay = 0, easing = ease) {
  const animation = node.animate(frames, {duration, delay, easing, fill: 'both'});
  animations.push(animation);
  return animation;
}

const material = $('#material');
material.onclick = () => {
  const glass = material.classList.toggle('glass');
  material.setAttribute('aria-pressed', glass);
  material.title = glass ? '切换为纸纹' : '切换为液态玻璃';
  renderChrome();
};

// Same scroll range, cubic easing and collapse point as the blog's heroNav.
// Reserve the two outside positions for the glint and the account menu.
let offsets = [];
function measureNav() {
  links.forEach(link => link.style.removeProperty('transform'));
  if (!mobile.matches) {
    const center = el => {
      const rect = el.getBoundingClientRect();
      return rect.left + rect.width / 2;
    };
    const start = center(brand);
    const step = (center(account) - start) / (links.length + 1);
    offsets = links.map((link, i) => start + step * (i + 1) - center(link));
  }
  updateNav();
}

function updateNav() {
  const mark = material.getBoundingClientRect();
  const visibleHeader = mobile.matches ? mobileHeader : header;
  const navHeight = visibleHeader.offsetHeight;
  const pastNav = caption.getBoundingClientRect().top < navHeight;
  visibleHeader.classList.toggle('over-mark', mark.top < navHeight && mark.bottom > 0);
  caption.classList.toggle('past-nav', pastNav);
  const fraction = Math.max(0, Math.min(1, scrollY / Math.max(1, innerHeight - 72)));
  const progress = 1 - (1 - fraction) ** 3;
  const collapsed = mobile.matches || progress > .85;
  header.classList.toggle('is-collapsed', collapsed);
  if (!mobile.matches) {
    const p = reduced.matches ? Number(collapsed) : progress;
    links.forEach((link, i) => {
      link.style.transform = 'translate3d(' + (offsets[i] * (1 - p)).toFixed(2) + 'px,0,0)';
    });
    if (login) {
      const alpha = Math.max(0, Math.min(1, (p - .08) / .34));
      login.inert = !alpha;
      login.style.setProperty('--nav-auth-track-opacity', alpha * alpha * (3 - 2 * alpha));
      login.style.setProperty('--nav-auth-track-x', (1 - alpha) * 8 + 'px');
    }
  }
}

measureNav();
window.addEventListener('resize', measureNav);
reduced.addEventListener('change', measureNav);
document.fonts.ready.then(measureNav);

const content = [header, mobileHeader, material, caption, document.querySelector('.blog-home'), document.querySelector('.mobile-menu-layer')];
let tick;
let returnFocus;
function finish() {
  if (!hero.classList.contains('playing')) return;
  cancelAnimationFrame(tick);
  for (const animation of animations) animation.cancel();
  animations.length = 0;
  hero.classList.remove('playing');
  unlock();
  renderChrome();
}
function unlock() {
  $('.intro').inert = true;
  content.forEach(el => el.inert = false);
  if (returnFocus) replay.focus({preventScroll: true});
  returnFocus = false;
}

function play(manual = false) {
  if (reduced.matches || !hero.animate || hero.classList.contains('playing')) return;
  if (manual) window.scrollTo({top: 0, behavior: 'instant'});
  returnFocus = manual;
  $('.intro').inert = false;
  hero.classList.add('playing');
  renderChrome();
  content.forEach(el => el.inert = true);
  if (manual) $('.skip').focus({preventScroll: true});

  // Measure the two endpoints so the same SVG moves from the drawing to the masthead.
  const mark = $('.symbol').getBoundingClientRect();
  const draft = $('.draft').getBoundingClientRect();
  const x = draft.left + draft.width / 2 - mark.left - mark.width / 2;
  const y = draft.top + draft.height / 2 - mark.top - mark.height / 2;
  const origin = 'translate(' + x + 'px,' + y + 'px) scale(' + draft.width / mark.width + ')';
  animate($('.symbol'), {transform: [origin,'none']}, 930, 1230);
  animate($('.symbol svg'), {transform: ['rotate(-90deg)','rotate(0deg)']}, 910, 90);
  document.querySelectorAll('#glint use').forEach((corner, i) => {
    animate(corner, {transform: ['translate(-34px,-34px) scale(0)','none']}, 670, 60 + i * 75, settle);
  });
  animate($('.blueprint'), [
    {opacity: 0, clipPath:'inset(48% 48%)'},
    {opacity: 1, clipPath:'inset(0%)', offset:.38},
    {opacity: 1, clipPath:'inset(0%)', offset:.73},
    {opacity: 0, clipPath:'inset(0%)'}
  ], 1460, 0, 'linear');

  // The counter measures the opening sequence, independent of network speed.
  const progress = animate($('.track i'), {transform:['scaleX(0)','scaleX(1)']}, 1150, 0, 'cubic-bezier(.45,0,.25,1)');
  const number = $('.number');
  function count() {
    const p = progress.effect.getComputedTiming().progress;
    number.textContent = Math.round(p * 100) + '%';
    if (p < 1) tick = requestAnimationFrame(count);
  }
  count();
  animate($('.status'), {opacity:[1,0]}, 200, 1220);
  animate($('.skip'), {opacity:[1,0]}, 200, 1220);
  animate($('.ink'), {clipPath:['inset(0 0 0% 0)','inset(0 0 100% 0)']}, 740, 1320).onfinish = unlock;
  const letters = hero.querySelectorAll('.word > g');
  letters.forEach((letter, i) => {
    const entrance = animate(letter, {transform:['translateY(' + (i % 2 ? -110 : 110) + 'px)','none']}, 660, 1900 + i * 52, settle);
    if (i === letters.length - 1) entrance.onfinish = finish;
  });
  animate(caption, {opacity:[0,1]}, 460, 1920);
  // Independent Y translation leaves the scroll-driven X positions intact.
  const row = mobile.matches
    ? [mobileHeader.querySelector('.nav-mark'), mobileHeader.querySelector('.nm-actions, .pwa-app-search')]
    : [brand, ...links, account];
  row.reverse().forEach((item, i) => {
    animate(item, {translate: ['0 -90px', '0 0']}, 420, 2000 + i * 35, settle);
  });
}

replay.onclick = () => { finish(); play(true); };
$('.intro').onclick = finish;
window.addEventListener('keydown', event => {
  if (event.key === 'Escape' || event.key === 'Tab') finish();
});
window.addEventListener('resize', finish);
window.addEventListener('scroll', () => {
  if (scrollY > 4) finish();
  updateNav();
}, {passive:true});
reduced.addEventListener('change', finish);
// Mount before the opening sheet lifts. Reuse the GL context across theme changes.
const updateChrome = createLiquidChrome($('.liquid-chrome'), logoLens, {
  panel: header.querySelector('#userDropdown'),
  // Mercury
  color: '#ffffff', speed: 0.14, amplitude: 0.22, detail: 3, thickness: 1.15,
  interactive: true, frequencyX: 2.5, frequencyY: 2.5, depth: 1, roughness: 0.2,
  exposure: 1, rippleStrength: 1, rippleSize: 1, tilt: 1, intro: true,
  lightMode: !isDark(), paused: paused || reduced.matches,
});

function renderChrome() {
  updateChrome({
    light: !isDark(), paused: paused || reduced.matches,
    refractLogo: material.classList.contains('glass') && !hero.classList.contains('playing')
  });
}

new MutationObserver(renderChrome).observe(root, {attributes: true, attributeFilter: ['data-theme']});
reduced.addEventListener('change', renderChrome);

let skipSplash = false;
if (standalone) {
  try {
    const key = 'levia-pwa-home-splash-seen-v2';
    skipSplash = localStorage.getItem(key) === '1';
    localStorage.setItem(key, '1');
  } catch {}
}
root.classList.remove('hero-pending');
if (!skipSplash && !location.hash && scrollY === 0) play();
