(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const root = $('#journal'), lock = $('#habit-lock'), table = $('#journal table');
  const reveal = $('#habit-reveal');
  const scroll = $('.habit-scroll'), editor = $('#habit-editor'), form = $('#habit-editor form');
  const status = $('#habit-status'), error = $('#habit-editor p');
  const chart = $('#trend'), label = $('#trend-label'), count = $('#day-count');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const ease = 'cubic-bezier(.2,.8,.2,1)';
  const weekdays = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const icons = ['Sun','Brain','Dumbbell','Droplets','Focus','BookOpen','GraduationCap','Moon','Footprints','Coffee','Music','Heart'];
  const glyph = name => `<svg aria-hidden="true"><use href="#habit-${name}"/></svg>`;
  const pad = n => String(n).padStart(2, '0');
  const dateKey = date => `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}`;
  const midnight = (d, offset = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate()+offset);
  const dayTitle = new Intl.DateTimeFormat('en', {month:'short', day:'numeric', year:'numeric'});
  const monthTitle = new Intl.DateTimeFormat('en', {month:'long', year:'numeric'});
  const shortDate = new Intl.DateTimeFormat('en', {month:'short', day:'numeric'});
  let anchor = midnight(new Date()), view = 'month', today = dateKey(new Date()), habits = [], revision = 0;
  let sessionId = null, epoch = 0, saving = false, editing = -1;
  let displayed = [], pending = null, chartFrame = 0;

  // Keep at most one arrival per surface. A new destination takes over mid-flight.
  function arrive(el, x, y, duration = 250, delay = 0) {
    if (reduced.matches || root.inert || !el) return;
    const previous = el.getAnimations().find(a => a.id === 'habit-arrival');
    let from = {transform:`translate(${x}px,${y}px)`, opacity:0.4};
    if (previous) {
      const style = getComputedStyle(el);
      from = {transform:style.transform, opacity:style.opacity};
      previous.cancel();
      delay = 0;
    }
    el.animate([from, {transform:'none',opacity:1}],
      {id:'habit-arrival', duration, delay, fill:'backwards', easing:ease});
  }

  function stopMotion() {
    for (const animation of root.getAnimations({subtree:true})) animation.cancel();
    if (chartFrame && !root.inert) drawTrend(displayed);
  }
  reduced.addEventListener('change', () => { if (reduced.matches) stopMotion(); });

  const quick = $('#habit-quick'), quickStatus = $('#quick-status');
  const shortcuts = [...quick.querySelectorAll('button')].map(button => ({
    button, name:button.querySelector('span').textContent, output:button.querySelector('output')
  }));
  const closeQuick = habitConfirm({shortcuts,record:item=>timeline.withDraft(note=>recordQuick(item,note)),reduced});
  const timeline = habitTimeline({dateKey, midnight, arrive, reset, checkins, closeQuick});
  function shortcutFor(habit) {
    return shortcuts.find(({name,button})=>habit.name===button.dataset.alias || habit.name.toLowerCase()===name.toLowerCase());
  }

  // A matrix check counts once per day. Keep the individual times alongside it.
  function updateQuick() {
    quick.hidden = root.inert;
    for (const shortcut of shortcuts) {
      const {button,name,output} = shortcut;
      const habit = habits.find(h => shortcutFor(h)?.name===name);
      const last = habit?.times?.[today]?.at(-1);
      shortcut.last = last?.stamp || last;
      const total = habit?.times?.[today]?.length || (habit?.checks.includes(today) ? 1 : 0);
      const value = total ? String(total) : '';
      if (output.value !== value) {
        output.value = value;
        arrive(output,0,5,180);
      }
      button.title = name+' · '+total+' today';
      button.setAttribute('aria-label',button.title);
    }
  }

  function recordQuick({button,name},note) {
    if (root.inert) return;
    if (saving) {
      quickStatus.textContent = 'Still saving changes. Please slide again in a moment.';
      return;
    }
    const now = new Date(), key = dateKey(now);
    if (key!==today) {
      if (dateKey(anchor)===today) anchor = midnight(now);
      today = key;
    }
    const next = habits.slice();
    let index = next.findIndex(h => shortcutFor(h)?.name===name);
    if (index<0) index = next.length;
    const habit = next[index] || {name,icon:button.dataset.icon,start:key,days:[1,2,3,4,5,6,0],checks:[]};
    const done = habit.checks.includes(key);
    // A previous manual check has no timestamp. Undoing a shortcut must preserve it.
    const times = habit.times?.[key] || (done ? [null] : []);
    // Bare timestamps stay compatible. Rich entries share the same private revision.
    const stamp = now.toISOString();
    next[index] = {...habit, checks:done ? habit.checks : [...habit.checks,key],
      times:{...habit.times,[key]:[...times,note ? {stamp,...note} : stamp]}};
    const saved = save(next);
    if (done) {
      updateQuick();
      if (view==='day') timeline.show(anchor,sessionId);
    } else {
      render();
      arrive(table.tBodies[0].rows[index],0,6,200);
    }
    return saved;
  }

  function undoCheckin(habit,key,i) {
    const index = habits.indexOf(habit);
    if (root.inert || index<0 || saving) return;
    const next = habits.slice(), remaining = habit.times[key].filter((_,j)=>j!==i);
    const updated = {...habit,times:{...habit.times}};
    if (remaining.some(Boolean)) updated.times[key] = remaining;
    else delete updated.times[key];
    if (!remaining.length) updated.checks = habit.checks.filter(day=>day!==key);
    next[index] = updated;
    const saved = save(next);
    render();
    return saved;
  }

  function checkins(key) {
    const entries = [];
    for (const habit of habits) {
      habit.times?.[key]?.forEach((entry,i) => {
        if (entry) entries.push({stamp:entry.stamp || entry, content:entry.content,media:entry.media,
          name:shortcutFor(habit)?.name || habit.name,undo:()=>undoCheckin(habit,key,i)});
      });
    }
    return entries.sort((a,b)=>a.stamp.localeCompare(b.stamp));
  }
  function calendar() {
    const year = anchor.getFullYear(), m = anchor.getMonth();
    const start = view==='month' ? new Date(year,m,1) : view==='week' ? midnight(anchor,-((anchor.getDay()+6)%7)) : anchor;
    const length = view==='month' ? new Date(year,m+1,0).getDate() : view==='week' ? 7 : 1;
    return Array.from({length}, (_,i) => {
      const date = midnight(start,i);
      return {date, key:dateKey(date), weekday:date.getDay(), total:0, done:0};
    });
  }

  // Only public placeholders are rendered while locked, even if CSS is removed.
  function sample() {
    return icons.slice(0,7).map((icon,i) => ({
      icon, name:['Wake up early','Meditation','Gym','Cold shower','Deep work','Reading','Study'][i],
      start:'1900-01-01', days:i%2 ? [1,2,3,4,5] : [0,1,2,3,4,5,6],
      checks:calendar().filter((d,j) => d.key <= today && (j*7+i*3+j*i)%11 < 6).map(d=>d.key)
    }));
  }

  // Keep the whole month in the table for date indexing and trend totals.
  // Measure the stationary journal, not the tray while its width is animating.
  let rangeStart = 0, rangeSize = 0;
  function showRange(index) {
    if (view!=='month' || !table.rows.length) return;
    const heading = table.rows[0].cells[0];
    const padding = parseFloat(getComputedStyle($('#matrix-panel')).paddingLeft);
    const available = root.clientWidth - 2*(padding+1) - heading.offsetWidth;
    const count = displayed.length;
    const min = matchMedia('(max-width:768px)').matches ? 44 : 32;
    const capacity = Math.max(1,Math.floor(available/min));
    const pages = Math.ceil(count/capacity);
    const page = Math.floor(Math.min(count-1,Math.max(0,index))*pages/count);
    const start = Math.ceil(page*count/pages);
    const size = Math.ceil((page+1)*count/pages)-start;
    rangeStart = start;
    rangeSize = size;
    if (size<count) {
      if (!heading.querySelector('.habit-range')) {
        heading.innerHTML = '<div class="habit-range"><button data-range="-1" aria-label="Earlier days">'+glyph('ChevronLeft')+'</button><span aria-live="polite"></span><button data-range="1" aria-label="Later days">'+glyph('ChevronRight')+'</button></div>';
      }
      heading.querySelector('span').textContent = (start+1)+'–'+Math.min(start+size,count);
      heading.querySelector('[data-range="-1"]').disabled = !start;
      heading.querySelector('[data-range="1"]').disabled = start+size>=count;
    } else if (heading.firstElementChild) heading.textContent = 'My habits';
    for (const row of table.rows) {
      for (let i=0;i<count;i++) row.cells[i+1].hidden = i<start || i>=start+size;
      const buttons = row.querySelectorAll('[data-day]');
      for (const button of buttons) button.tabIndex = -1;
      const last = row.querySelectorAll('td:not([hidden]) [data-day]');
      if (last.length) last[last.length-1].tabIndex = 0;
    }
  }
  let journalWidth;
  const resize = new ResizeObserver(([entry]) => {
    if (entry.contentRect.width===journalWidth) return;
    journalWidth = entry.contentRect.width;
    if (view==='month') {
      const selected = table.querySelector(':focus')?.closest('td,th')?.cellIndex;
      const todayIndex = displayed.findIndex(day=>day.key===today);
      const keepToday = todayIndex>=rangeStart && todayIndex<rangeStart+rangeSize;
      showRange(selected ? selected-1 : keepToday ? todayIndex : rangeStart);
    }
  });
  resize.observe(root);

  function render(center = false) {
    for (const animation of scroll.getAnimations()) {
      if (animation.id === 'habit-size') animation.cancel();
    }
    const days = calendar(), current = days.find(d => d.key === today);
    displayed = days;
    const rows = root.inert ? sample() : habits;
    const focus = document.activeElement;
    root.dataset.view = view;
    $('#matrix-panel h1').textContent = view==='day' ? 'Daily habits' : 'Habit matrix';
    $('#trend-panel').hidden = view==='day';
    $('#day-panel').hidden = view!=='day';
    root.querySelectorAll('[data-view]').forEach(button => button.setAttribute('aria-pressed',String(button.dataset.view===view)));
    const first = days[0], last = days.at(-1);
    const heading = $('#month');
    const period = view==='month' ? monthTitle.format(anchor) : view==='week'
      ? dayTitle.formatRange(first.date,last.date) : dayTitle.format(anchor);
    // Keep long cross-month ranges inside the same space between the arrows.
    heading.textContent = view==='week' && first.date.getMonth()!==last.date.getMonth()
      ? shortDate.format(first.date)+' – '+shortDate.format(last.date) : period;
    heading.title = period;
    heading.setAttribute('aria-label',period);
    heading.dateTime = first.key;
    for (const button of root.querySelectorAll('[data-move]')) {
      button.setAttribute('aria-label',(button.dataset.move==='1'?'Next ':'Previous ')+view);
    }
    $('[data-move="-1"]').disabled = first.key <= '1900-01-01';
    scroll.setAttribute('aria-label',view+' habits');
    table.innerHTML = `<thead><tr><th scope="col">My habits</th>${days.map(d =>
      `<th scope="col" ${d===current?'aria-current="date"':''}><button data-open-day="${d.key}" aria-label="View ${dayTitle.format(d.date)}"><span>${weekdays[d.weekday].slice(0,view==='month'?1:3)}</span>${d.date.getDate()}</button></th>`
    ).join('')}</tr></thead><tbody></tbody>`;
    const body = table.tBodies[0];
    rows.forEach((habit,index) => {
      const row = body.insertRow(), checks = new Set(habit.checks);
      row.innerHTML = `<th scope="row"><button data-edit="${index}">${glyph(icons.includes(habit.icon)?habit.icon:'Sun')}<span></span>${glyph('Pencil')}</button></th>`;
      const edit = row.querySelector('button');
      const name = shortcutFor(habit)?.name || habit.name;
      edit.querySelector('span').textContent = name;
      edit.title = 'Edit ' + name;
      edit.setAttribute('aria-label', edit.title);
      for (const day of days) {
        const done = checks.has(day.key);
        const planned = day.key >= habit.start && habit.days.includes(day.weekday);
        const state = done ? 'done' : !planned ? 'off' : day.key > today ? 'upcoming' : day === current ? 'due' : 'missed';
        if (planned || done) day.total++;
        if (done) day.done++;
        const cell = row.insertCell();
        const label = name + ' · ' + shortDate.format(day.date);
        if (state === 'off' || state === 'upcoming') {
          cell.innerHTML = `<i class="${state}"></i>`;
          cell.title = label + (planned ? ' · Upcoming' : ' · Not scheduled');
          continue;
        }
        cell.innerHTML = `<button data-day="${day.key}" data-row="${index}" aria-pressed="${done}" tabindex="-1"><i class="${state}">${glyph('Check')}</i></button>`;
        const button = cell.firstChild;
        button.setAttribute('aria-label', label);
        button.title = label;
      }
      const last = Array.from(row.querySelectorAll('[data-day]')).at(-1);
      if (last) last.tabIndex = 0;
    });
    $('#habit-empty').hidden = rows.length > 0;
    count.textContent = current ? `Today  ${current.done} / ${current.total}` : view==='day' ? `${first.done} / ${first.total}` : '';
    drawTrend(days);
    updateQuick();
    if (!root.inert) timeline.show(view==='day' ? anchor : null, sessionId);
    if (view==='month') showRange(center ? (current ? days.indexOf(current) : 0) : rangeStart);
    if (focus?.dataset.day) table.querySelector(`[data-day="${focus.dataset.day}"][data-row="${focus.dataset.row}"]`)?.focus({preventScroll:true});
    if (focus?.dataset.edit) (body.rows[focus.dataset.edit]?.querySelector('button') || $('#add-habit')).focus({preventScroll:true});
  }

  const line = HabitShapes.line().defined(Boolean);
  const area = HabitShapes.area().defined(Boolean).y0(150);
  function drawTrend(days, update = false) {
    cancelAnimationFrame(chartFrame);
    chartFrame = 0;
    if (view==='day') {
      chart.replaceChildren();
      label.textContent = '';
      return;
    }
    const x = i => 100*i/(days.length-1);
    const points = days.map((d,i) => d.key<=today && d.total ? [10*x(i), 150*(1-d.done/d.total)] : null);
    const valid = days.filter((d,i) => points[i]);
    const sum = key => valid.reduce((total,d) => total+d[key],0);
    const summary = valid.length ? Math.round(100*sum('done')/sum('total')) + '% completed' : '';
    label.textContent = summary;
    label.dataset.summary = summary;
    if (!update) chart.innerHTML = [100,50,0].map(n => `<span style="top:${100-n}%">${n}%</span>`).join('') +
      (valid.length ? '<svg viewBox="0 0 1000 150" preserveAspectRatio="none" aria-hidden="true"><path fill="currentColor" opacity=".065"/><path fill="none" stroke="currentColor" stroke-width="1.8" vector-effect="non-scaling-stroke"/></svg>' : '<p>No scheduled days yet</p>');
    days.forEach((d,i) => {
      if (!update && (view==='week' || !i || i===days.length-1 || ((i+1)%5===0 && i<days.length-4))) {
        const tick = document.createElement('small');
        tick.style.left = x(i)+'%';
        tick.textContent = d.date.getDate();
        chart.append(tick);
      }
      if (!points[i]) return;
      if (!update) {
        const dot = d.dot = document.createElement('b');
        dot.style.left = x(i)+'%';
        dot.setAttribute('role','img');
        dot.onpointerenter = () => label.textContent = dot.getAttribute('aria-label');
        dot.onpointerleave = () => label.textContent = label.dataset.summary;
        chart.append(dot);
      }
      d.dot.setAttribute('aria-label',shortDate.format(d.date)+' · '+d.done+' / '+d.total);
    });
    if (!valid.length) return;
    const [fill, stroke] = chart.querySelectorAll('path');
    // All three marks share one interpolated value. Reversals start at the last painted point.
    const from = days.map(d => d.y);
    const start = performance.now();
    function paint(now) {
      const t = update && !reduced.matches ? Math.min(1, Math.max(0,(now-start)/280)) : 1;
      const frame = points.map((point,i) => {
        if (!point) return null;
        const d = days[i], target = point[1];
        const y = t === 1 ? target : target + (from[i]-target)*(1-t)**3;
        if (y !== d.y || !update) d.dot.style.top = y/1.5+'%';
        d.y = y;
        return [point[0],y];
      });
      fill.setAttribute('d',area(frame));
      stroke.setAttribute('d',line(frame));
      chartFrame = t < 1 ? requestAnimationFrame(paint) : 0;
    }
    paint(start);
  }

  function reset(message = 'This page is private.') {
    epoch++;
    root.inert = true;
    stopMotion();
    pending = null;
    root.removeAttribute('aria-busy');
    lock.textContent = message;
    lock.hidden = false;
    reveal.hidden = true;
    reveal.disabled = false;
    reveal.querySelector('span').textContent = '查看追踪';
    editor.close();
    form.reset();
    form.querySelectorAll('input, button').forEach(el => el.disabled = false);
    error.textContent = status.textContent = quickStatus.textContent = '';
    habits = [];
    revision = 0;
    saving = false;
    sessionId = null;
    view = 'month';
    anchor = midnight(new Date());
    timeline.clear();
    render(true);
  }

  // Check access without fetching any journal entries, including on direct day links.
  async function checkAccess(session) {
    const id = session.user.id;
    if (sessionId === id) return;
    sessionId = id;
    const request = epoch;
    try {
      const {data, error} = await window.blogSupabase.rpc('is_habit_owner');
      if (request !== epoch || error?.code === '42501') return;
      if (error) throw error;
      if (data !== true) return;
      lock.hidden = true;
      reveal.hidden = false;
    } catch {
      if (request === epoch) reset('Tracker unavailable. Please reload.');
    }
  }

  reveal.addEventListener('click', async () => {
    if (reveal.hidden || reveal.disabled || !sessionId) return;
    const request = epoch;
    reveal.disabled = true;
    reveal.querySelector('span').textContent = '加载中…';
    try {
      const {data, error, status} = await window.blogSupabase.rpc('habit_journal');
      if (request !== epoch) return;
      if (error?.code === '42501' || status === 401) return reset();
      if (error || !Array.isArray(data?.habits)) throw error;
      habits = data.habits;
      revision = data.revision;
      root.inert = false;
      render(true);
      reveal.hidden = true;
      $('.habit-views [aria-pressed="true"]').focus({preventScroll:true});
      arrive($('.habit-bar'), 0, 5, 240);
      root.querySelectorAll('.habit-panel').forEach((panel,i) => arrive(panel,0,10,330,35+i*45));
      if (!reduced.matches && chart.querySelector('path')) {
        chart.animate([{clipPath:'inset(-12px 100% -40px -60px)'},{clipPath:'inset(-12px -12px -40px -60px)'}],
          {id:'habit-plot',duration:480,easing:ease});
      }
    } catch {
      if (request === epoch) reset('Tracker unavailable. Please reload.');
    }
  });

  function showEdit(next, center) {
    const before = scroll.offsetHeight, oldCount = habits.length;
    habits = next;
    editor.close();
    render(center);
    if (reduced.matches) return;
    const rows = table.tBodies[0].rows;
    if (oldCount > next.length) {
      for (let i = editing; i < rows.length; i++) arrive(rows[i],0,view==='day'?6:44,220);
      if (!rows.length) arrive($('#habit-empty'),0,8);
    } else {
      arrive(rows[editing],0,center ? 12 : 0);
    }
    const after = scroll.offsetHeight;
    if (before !== after) {
      scroll.animate([{height:before+'px'}, {height:after+'px'}], {duration:240,easing:ease,id:'habit-size'});
    }
    arrive(chart,0,6);
  }

  // Serialize revisioned snapshots. While a request is in flight, only the latest intent is needed.
  async function save(next, center = false) {
    if (root.inert) return;
    const edit = editor.open;
    if (edit) form.querySelectorAll('input, button').forEach(el => el.disabled = true);
    pending = {next,center,edit};
    let confirmed = habits;
    if (!edit) habits = next;
    if (saving) return;
    saving = true;
    const request = epoch;
    status.textContent = error.textContent = quickStatus.textContent = '';
    root.setAttribute('aria-busy','true');
    try {
      while (pending) {
        const change = pending;
        pending = null;
        const response = await window.blogSupabase.rpc('habit_journal', {p_revision:revision,p_habits:change.next});
        if (request !== epoch) return;
        if (response.error?.code === '42501' || response.status === 401) return reset();
        if (response.error) throw response.error;
        revision = response.data.revision;
        timeline.cleanupRemoved(confirmed,response.data.habits);
        confirmed = response.data.habits;
        if (change.edit) showEdit(confirmed, change.center);
      }
      return true;
    } catch (e) {
      if (request !== epoch) return;
      pending = null;
      habits = confirmed;
      render();
      const message = editor.open ? error : $('#note-dialog').open ? quickStatus : status;
      message.textContent = e?.code === '40001'
        ? 'Another session changed your habits. Reload before saving.'
        : 'Could not confirm the save. Reload to check your changes.';
      if (!reduced.matches) message.animate([{opacity:0},{opacity:1}],{duration:150});
    } finally {
      if (request === epoch) {
        saving = false;
        form.querySelectorAll('input, button').forEach(el => el.disabled = false);
        root.removeAttribute('aria-busy');
      }
    }
  }

  $('#habit-icons').insertAdjacentHTML('beforeend', icons.map(icon =>
    `<label><input type="radio" name="icon" value="${icon}" aria-label="${icon}">${glyph(icon)}</label>`).join(''));
  $('#habit-days').insertAdjacentHTML('beforeend', [1,2,3,4,5,6,0].map(i =>
    `<label><input type="checkbox" name="days" value="${i}" aria-label="${weekdays[i]}">${weekdays[i][0]}</label>`).join(''));

  function openEditor(index) {
    editing = index;
    const habit = habits[index];
    $('#habit-title').textContent = habit ? 'Edit habit' : 'Add habit';
    $('#remove-habit').hidden = !habit;
    error.textContent = '';
    form.elements.title.value = habit?.name || '';
    form.elements.icon.value = habit?.icon || icons[0];
    form.elements.start.value = habit?.start || (displayed.some(d => d.key===today) ? today : displayed[0].key);
    for (const input of form.elements.days) input.checked = !habit || habit.days.includes(+input.value);
    editor.showModal();
  }
  form.onsubmit = event => {
    event.preventDefault();
    const fields = new FormData(form);
    const name = fields.get('title').trim(), days = fields.getAll('days').map(Number);
    if (!name || !days.length) {
      error.textContent = name ? 'Choose at least one day.' : 'Enter a habit name.';
      return;
    }
    const next = habits.slice();
    next[editing] = {...habits[editing],name, days, icon:fields.get('icon'), start:fields.get('start'), checks:habits[editing]?.checks || []};
    save(next, editing===habits.length);
  };
  editor.oncancel = event => { if ($('#dismiss').disabled) event.preventDefault(); };
  $('#dismiss').onclick = () => editor.close();
  $('#remove-habit').onclick = async () => {
    const target = habits[editing];
    const confirmed = await window.BlogDialog.confirm({
      title:'Delete habit?', confirmText:'Delete', cancelText:'Cancel', danger:true,
      message:'Delete this habit and all its check-ins?'
    });
    if (confirmed && editor.open && target && habits[editing]===target) save(habits.filter(habit=>habit!==target));
  };
  $('#add-habit').onclick = () => openEditor(habits.length);
  table.onclick = async event => {
    const button = event.target.closest('button');
    if (!button || root.inert) return;
    const {edit,day,row,openDay} = button.dataset;
    if (button.dataset.range) {
      const step = Number(button.dataset.range);
      showRange(step<0 ? rangeStart-1 : rangeStart+rangeSize);
      arrive(table.tBodies[0],step*10,0,210);
      if (button.disabled) table.querySelector('[data-range]:enabled')?.focus({preventScroll:true});
      return;
    }
    if (openDay) return navigate(new Date(openDay+'T00:00:00'),'day');
    if (edit !== undefined) return openEditor(+edit);
    const next = habits.slice(), {checks} = habits[row];
    const done = !checks.includes(day);
    next[row] = {...habits[row], checks: done ? [...checks,day] : checks.filter(key=>key!==day)};
    if (done && day===today && shortcutFor(habits[row])) {
      next[row].times = {...next[row].times,[day]:[new Date().toISOString()]};
    }
    if (!done && next[row].times?.[day]) {
      const times = next[row].times[day];
      if (times.length>1 || times.some(t=>t?.stamp)) {
        const previous = habits;
        const confirmed = await window.BlogDialog.confirm({
          title:'Clear this day?', confirmText:'Clear', cancelText:'Cancel', danger:true,
          message:'Remove all check-ins and attachments for this day? You can undo individual entries in the day view.'
        });
        if (!confirmed || previous!==habits || root.inert) return;
      }
      next[row].times = {...next[row].times};
      delete next[row].times[day];
      save(next);
      return render();
    }
    const date = displayed[button.closest('td').cellIndex-1];
    save(next);
    if (day===today) updateQuick();
    if (view==='day' && next[row].times?.[day]) timeline.show(anchor,sessionId);
    // An old check can outlive a schedule edit. Removing it may remove a point altogether.
    if (day < next[row].start || !next[row].days.includes(date.weekday)) return render();
    button.setAttribute('aria-pressed',String(done));
    button.firstElementChild.className = done ? 'done' : day === today ? 'due' : 'missed';
    date.done += done ? 1 : -1;
    if (day === today || view==='day') {
      count.textContent = (day===today?'Today  ':'')+`${date.done} / ${date.total}`;
      arrive(count,0,done ? 4 : -4,180);
    }
    drawTrend(displayed,true);
    arrive(label,0,done ? 4 : -4,180);
  };
  table.onkeydown = event => {
    const button = event.target.closest('[data-day]');
    if (!button || !['ArrowLeft','ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const buttons = [...button.closest('tr').querySelectorAll('[data-day]')];
    const next = buttons[buttons.indexOf(button)+(event.key==='ArrowRight'?1:-1)];
    if (next) {
      if (next.closest('td').hidden) showRange(next.closest('td').cellIndex-1);
      next.focus();
      next.scrollIntoView({block:'nearest',inline:'nearest',behavior:reduced.matches?'instant':'smooth'});
    }
  };
  const views = ['month','week','day'];
  function navigate(destination, mode = view) {
    const direction = Math.sign(views.indexOf(mode)-views.indexOf(view) || destination-anchor);
    if (!direction) {
      const col = table.querySelector('[aria-current]');
      if (col?.hidden) showRange(col.cellIndex-1);
      col?.scrollIntoView({block:'nearest',inline:'center',behavior:reduced.matches?'instant':'smooth'});
      arrive(col,0,0,220);
      if (view==='day') timeline.refresh();
      return;
    }
    const switching = mode!==view;
    view = mode;
    anchor = destination;
    render(true);
    if (!switching) arrive($('#month'),direction*8,0,200);
    else $('#month').getAnimations().find(a=>a.id==='habit-arrival')?.cancel();
    arrive(scroll,direction*15,0,260);
    arrive(view==='day' ? $('#day-panel') : chart,switching ? 0 : direction*9,0,300);
    if (view!=='day') arrive(label,0,4,200);
  }
  for (const button of root.querySelectorAll('[data-move]')) button.onclick = () => {
    const step = Number(button.dataset.move);
    if (view!=='month') return navigate(midnight(anchor, step*(view==='week'?7:1)));
    const year = anchor.getFullYear(), m = anchor.getMonth()+step;
    navigate(new Date(year,m,Math.min(anchor.getDate(),new Date(year,m+1,0).getDate())));
  };
  for (const button of root.querySelectorAll('.habit-views button')) button.onclick = () => {
    if (button.dataset.view!==view) navigate(anchor,button.dataset.view);
  };
  $('#current').onclick = () => navigate(midnight(new Date()));

  // Never keep the chart masked after the owner has started interacting.
  root.addEventListener('click', () => {
    for (const animation of chart.getAnimations()) {
      if (animation.id === 'habit-plot') animation.finish();
    }
  }, {capture:true});

  window.addEventListener('beforeunload', event => {
    if (saving || timeline.hasDraft()) { event.preventDefault(); event.returnValue = true; }
  });
  reset();
  if (['#day','#week'].includes(location.hash)) view = location.hash.slice(1);
  // Supabase emits INITIAL_SESSION as well as subsequent account changes.
  window.Auth?.onAuthChange((event, session) => {
    if (!session || event === 'SIGNED_OUT') return reset();
    if (sessionId && session.user.id !== sessionId) reset();
    const request = epoch;
    setTimeout(() => { if (request === epoch) checkAccess(session); },0);
  });
  window.addEventListener('pagehide', () => reset());
  window.addEventListener('pageshow', event => {
    if (event.persisted) location.reload();
  });
  setInterval(() => {
    const now = dateKey(new Date());
    if (today !== now) {
      if (dateKey(anchor)===today) anchor = midnight(new Date());
      today = now;
      render(true);
    }
  },30000);
})();
