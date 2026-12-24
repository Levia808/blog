// Runs only in the sandboxed museum document. Use the artwork's own store and physics.
const museum = document.querySelector('main');
const view = museum.querySelector('.scene');
const surfaces = museum.querySelectorAll('.museum-glass');
const notice = document.createElement('div');
notice.className = 'museum-notice';
notice.setAttribute('role', 'status');
notice.hidden = true;
museum.append(panel, notice);
let exhibit, noticeTimer;
function announce(text) {
  notice.textContent = text;
  notice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => notice.hidden = true, 3000);
}
function failMuseum(error) {
  console.error(error);
  parent.postMessage('about-scene:error', '*');
}
document.addEventListener('DOMContentLoaded', async () => {
  try {
    if (Object.keys(window.museumMaps).length !== 7) throw Error('博物馆材质未能载入');
    exhibit = await window.museumEngine.start(view, museum.querySelector('.weather-layer'), () => {}, failMuseum);
    delete window.museumMaps;
    parent.postMessage('about-scene:ready', '*');
  } catch (error) {
    failMuseum(error);
  }
});

function bindMuseum() {
  const { store, times, weather, views, quality } = window.museumEngine;
  const { getState, setState } = store;
  const glyphs = [
    'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
    'M6 18a4 4 0 0 1-.6-8 6.5 6.5 0 0 1 12.5-1.1A4.6 4.6 0 1 1 18 18Z',
    'M6 14a4 4 0 0 1 0-8 6 6 0 0 1 11 0 4 4 0 1 1 1 8M9 16l-1 2m7-1-1 2',
    'M5.5 13a3.5 3.5 0 0 1 .3-7 6 6 0 0 1 11 0 3.6 3.6 0 1 1 1.5 7M8 15l-2 5m7-6-3 8m7-7-2 5',
    'M12 2v20M3.3 7l17.4 10m0-10L3.3 17M9 4l3 3 3-3M9 20l3-3 3 3M4 10l4-.5L7 6m10 12-1-3.5 4-.5M4 14l4 .5L7 18M17 6l-1 3.5 4 .5',
    'M4 8a4 4 0 0 1 4-2 6 6 0 0 1 11 2M3 12h11m4 0h3M6 16h14M3 20h5m4 0h6',
    'M6 14a4 4 0 0 1 0-8 6 6 0 0 1 11 0 4 4 0 1 1 1 8M13 10l-4 6h6l-4 6',
    'M3 7h18M9 7V4h6v3m-9 3 1 11h10l1-11m-8 2v5m4-5v5'
  ];
  const moon = 'M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12Z';
  const icon = path => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"/></svg>';
  function button(name, action) {
    const el = document.createElement('button');
    el.type = 'button';
    el.textContent = name;
    el.onclick = action;
    return el;
  }

  // Mirror the two actual hit targets, including the animated width of the orbit button.
  surfaces.forEach(el => el.classList.add('scene-controls'));
  const photo = document.createElement('div');
  photo.className = 'museum-photo scene-controls';
  photo.hidden = true;
  const save = button('导出 PNG', async () => {
    save.disabled = true;
    try { await exhibit.save(); }
    catch { announce('未能导出，请降低画质后重试'); }
    finally { save.disabled = false; }
  });
  const exit = button('退出摄影模式', () => photography(false));
  for (const [el, path] of [[save, 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5'], [exit, 'M6 6l12 12M6 18 18 6']]) {
    el.title = el.textContent;
    el.setAttribute('aria-label', el.textContent);
    el.innerHTML = icon(path);
    photo.append(el);
  }
  museum.append(photo);
  function photography(active) {
    setState({ photo: active });
    photo.hidden = !active;
    parent.postMessage({ type: 'scene-ui:photo', active }, '*');
    (active ? save : view).focus({ preventScroll: true });
  }
  window.addEventListener('message', event => {
    if (event.source !== parent) return;
    if (event.data === 'scene-ui:photo') photography(!getState().photo);
    if (event.data?.type !== 'scene-ui:surfaces') return;
    surfaces.forEach((el, i) => {
      const box = event.data.surfaces[i];
      el.hidden = !box;
      if (!box) return;
      const [left, top, width, height] = box;
      Object.assign(el.style, { left: left+'px', top: top+'px', width: width+'px', height: height+'px' });
    });
    parent.postMessage('museum:glass', '*');
  });
  window.addEventListener('keydown', event => {
    if (event.key.toLowerCase() !== 'p' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!event.target.closest('input,select')) photography(!getState().photo);
  });

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let resize;
  function fitPanel(update) {
    const animate = !panel.inert && !reduced.matches;
    const from = animate && panel.offsetHeight;
    resize?.cancel();
    update();
    if (!animate) return;
    const to = panel.offsetHeight;
    if (from !== to) {
      resize = panel.animate([{ height: from+'px' }, { height: to+'px' }],
        { duration: 260, easing: 'cubic-bezier(.2,.8,.24,1)' });
    }
  }
  const sections = ['天气', '镜头', '灯光'];
  const tabs = sections.map((name, index) => button(name, () => fitPanel(() => {
    tabs.forEach((tab, i) => tab.setAttribute('aria-pressed', String(i === index)));
    fields.dataset.section = index;
  })));
  tabs[0].setAttribute('aria-pressed', 'true');
  options('设置类别', tabs);
  panel.querySelector('.panel-top strong').replaceWith(fields.lastElementChild);
  fields.dataset.section = '0';

  // Keep controls as direct children so shared scrolling, blur and keyboard handling apply.
  const refresh = [];
  function slider(name, key, min, max, index) {
    const input = document.createElement('input');
    input.type = 'range';
    input.id = 'museum-' + key + (index ?? '');
    input.min = min;
    input.max = max;
    input.step = .01;
    input.oninput = () => {
      const value = input.valueAsNumber;
      setState({ [key]: index == null ? value : getState()[key].map((v,i) => i === index ? value : v) });
    };
    const output = document.createElement('output');
    output.htmlFor.add(input.id);
    row(name, input, output);
    refresh.push(state => {
      const value = index == null ? state[key] : state[key][index];
      if (input.valueAsNumber !== value) input.value = value;
      output.textContent = Math.round(value * 100) + '%';
    });
    return input.closest('label');
  }
  function toggle(name, key, apply = value => setState({ [key]: value })) {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.onchange = () => apply(input.checked);
    row(name, input);
    refresh.push(state => input.checked = state[key]);
    return input.closest('label');
  }
  function menu(name, values, apply) {
    const select = document.createElement('select');
    values.forEach(label => select.add(new Option(label)));
    select.onchange = () => apply(select.selectedIndex);
    row(name, select);
    return select;
  }
  function action(name, key, apply) {
    const el = button(name, apply);
    el.className = 'museum-action';
    const hint = document.createElement('span');
    hint.setAttribute('aria-hidden', 'true');
    if (key) hint.textContent = key;
    else hint.innerHTML = icon('M4 5v6h6M4 11a8.2 8.2 0 1 1 2 7');
    el.append(hint);
    fields.append(el);
    return el;
  }
  function markSection(index) {
    for (const element of fields.children) {
      if (!element.hasAttribute('data-section')) element.dataset.section = index;
    }
  }

  const periods = times.map(time => button(time, () => setState({ time })));
  const selectTime = options('时段', periods);
  const grid = document.createElement('div');
  grid.className = 'museum-weather';
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', '选择天气');
  const choices = weather.map((name, index) => button(name, () => setState({ weather: index })));
  const clear = button('清除', () => {
    exhibit.clear();
    announce('已清除积水与积雪');
  });
  clear.title = '清除积水与积雪';
  clear.setAttribute('aria-label', clear.title);
  [...choices, clear].forEach((el,i) => {
    el.insertAdjacentHTML('afterbegin', icon(glyphs[i]));
    grid.append(el);
  });
  fields.append(grid);
  const strength = slider('强度', 'intensity', .1, 1);
  slider('风速', 'wind', 0, 2);
  const lightning = toggle('闪电', 'lightning');
  const snow = document.createElement('p');
  snow.className = 'museum-hint';
  snow.textContent = '沿工具栏上沿拖动积雪，滚成雪球后向上抛出。';
  fields.append(snow);
  markSection(0);

  function shot(index) {
    camera.selectedIndex = index;
    exhibit.shot(index);
  }
  const camera = menu('镜头预设', views, shot);
  toggle('透视投影', 'perspective');
  toggle('透明屋顶', 'roofTransparent', active => active ? shot(5) : shot(0));
  toggle('景深', 'focus');
  const resolution = menu('画质', quality, quality => setState({ quality }));
  action('摄影模式', 'P', () => photography(true));
  markSection(1);

  slider('曝光', 'exposure', .4, 1.85);
  toggle('自动照明', 'autoLight');
  const lights = ['展厅', '立面', '地灯', '导视'].map((name, i) => slider(name, 'lights', 0, 1.5, i));
  toggle('环境声', 'sound', async active => {
    try {
      if (active) await exhibit.audio.enable();
      setState({ sound: active });
    } catch {
      announce('请检查浏览器声音权限');
      sync(getState());
    }
  });
  action('复位整个场景', null, () => {
    exhibit.reset();
    camera.selectedIndex = 0;
    send('close');
  });
  markSection(2);

  togglePlayback = () => setState({ orbit: !getState().orbit });
  function sync(state, prev = {}) {
    if (state.orbit !== prev.orbit) {
      paused = !state.orbit;
      reportPlayback();
    }
    if (state.time !== prev.time) {
      periods.forEach((el, i) => el.setAttribute('aria-pressed', String(times[i] === state.time)));
      selectTime(times.indexOf(state.time));
      choices[0].querySelector('path').setAttribute('d', state.time === '夜晚' ? moon : glyphs[0]);
    }
    if (state.weather !== prev.weather || state.autoLight !== prev.autoLight) fitPanel(() => {
      const type = state.weather;
      choices.forEach((el,i) => {
        el.setAttribute('aria-pressed', String(i === type));
        el.toggleAttribute('data-chosen', i === type);
      });
      strength.hidden = type === 0;
      strength.firstChild.textContent = type === 4 ? '雪量' : [2,3,6].includes(type) ? '雨量' : '强度';
      lightning.hidden = type !== 6;
      snow.hidden = type !== 4;
      lights.forEach(label => label.hidden = state.autoLight);
    });
    resolution.selectedIndex = state.quality;
    refresh.forEach(update => update(state));
  }
  store.subscribe(sync);
  sync(getState());
  window.addEventListener('message', event => {
    if (event.source === parent && event.data === 'scene-ui:reset') shot(0);
  });
}
