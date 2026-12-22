// The rig paints a small greyscale light map. Only its sampled dots reach the page.
function swallowArtist(surface) {
  const size = 320;
  const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(size, size) : document.createElement('canvas');
  canvas.width = canvas.height = size;
  const view = surface.getContext('2d', { desynchronized: true });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || !view) return null;
  const { PI, cos, sin, hypot } = Math;
  const ink = '#090909', deep = '#383838', mid = '#797979', pale = '#bcbcbc', paper = '#f6f6f6';
  let previous;

  // Screen at 45 degrees. Four samples soften the tips without stroking an outline.
  function print(x, y, scale, zoom, depth, density, dark) {
    const pixels = ctx.getImageData(0, 0, size, size).data;
    const step = Math.max(1.63, 2.12 - scale * .31);
    const unit = density * scale * zoom;
    view.resetTransform();
    if (previous) view.clearRect(...previous);
    const radius = Math.ceil(size / 2 * unit) + 2;
    previous = [Math.floor(x * density) - radius, Math.floor(y * density) - radius, 2 * radius + 1, 2 * radius + 1];
    view.translate(x * density, y * density);
    view.scale(unit, unit);
    view.globalAlpha = Math.min(1, .83 + .21 * depth);
    view.fillStyle = dark ? '#fff' : '#000';
    view.beginPath();
    function tone(i) {
      const light = pixels[i] / 255;
      return pixels[i + 3] / 255 * (dark ? .16 + .84 * light : 1 - .95 * light);
    }
    const rows = Math.floor((size / 2 - 2) / step);
    for (let row = -rows; row <= rows; row++) {
      const cy = row * step;
      for (let col = -rows + (row & 1); col <= rows; col += 2) {
        const cx = col * step;
        const i = ((Math.floor(cy) + size / 2) * size + Math.floor(cx) + size / 2) * 4;
        const value = (tone(i) + tone(i + 4) + tone(i + size * 4) + tone(i + size * 4 + 4)) / 4;
        if (value < .015) continue;
        const r = step * (.11 + .605 * value ** .72);
        view.moveTo(cx + r, cy);
        view.arc(cx, cy, r, 0, 2 * PI);
      }
    }
    view.fill();
  }

  function paint(fill, outline, width = 1.05) {
    if (fill) {
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (outline) {
      ctx.strokeStyle = outline;
      ctx.lineWidth = width;
      ctx.stroke();
    }
  }

  function oval([x, y], rx, ry, fill, outline, width) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, 2 * PI);
    paint(fill, outline, width);
  }

  return function draw(x, y, scale, depth, pose, bank, phase, effort, fan, rudder, density, dark, tilt) {
    const zoom = .8 / (1 - .34 * Math.min(1.11, depth));
    ctx.resetTransform();
    ctx.clearRect(0, 0, size, size);
    ctx.translate(size / 2, size / 2);

    const camera = ([x, y, z]) => [x, y * cos(tilt) - z * sin(tilt), z * cos(tilt) + y * sin(tilt)];
    const [fx, fy, fz] = camera(pose.forward);
    const right = camera(pose.right), up = camera(pose.up);
    const c = cos(bank), s = sin(bank);
    const side = right.map((v, i) => v * c + up[i] * s);
    const back = up.map((v, i) => v * c - right[i] * s);
    function project(a, b, h) {
      const z = a * fz + b * side[2] + h * back[2];
      const perspective = 1 / (1 - z * zoom / 550);
      return [(a * fx + b * side[0] + h * back[0]) * perspective,
              (a * fy + b * side[1] + h * back[1]) * perspective];
    }
    function start(point) { ctx.beginPath(); ctx.moveTo(...point); }
    function curve(a, b, end) { ctx.bezierCurveTo(...a, ...b, ...end); }
    function arc(a, end) { ctx.quadraticCurveTo(...a, ...end); }

    function wing(sign) {
      // The wrist trails the elbow on the power stroke and folds on recovery.
      const beat = phase - .14 * sign * fan;
      const lift = .11 + effort * .61 * sin(beat) - sign * .085 * fan;
      const wrist = lift * .64 + effort * (.53 * sin(beat - .98) - .12);
      const fold = effort * (.5 + .5 * cos(beat - .3));
      const p = (a, b, h = 0) => {
        const inner = Math.min(b, 43), outer = b - inner;
        const span = inner * cos(lift) + outer * cos(wrist) * (1 - .16 * fold);
        const rise = inner * sin(lift) + outer * sin(wrist);
        const twist = (a - 3) * .17 * sin(beat - .85) * effort * b / 98;
        return project(a - fold * outer * .32, sign * (span + 4), 4 + h + rise + twist);
      };
      // Two articulated planes receive light from the upper left. Quantise the
      // visible normal into ink, coarse dots, fine dots and a paper-white rim.
      function light(angle) {
        const [nx, ny, nz] = back.map((v, i) => v * cos(angle) - sign * side[i] * sin(angle));
        return (-.38 * nx - .8 * ny + .46 * nz) * Math.sign(nz);
      }
      const arm = light(lift), hand = light(wrist);
      const lit = arm > .67 ? pale : arm > .15 ? mid : deep;
      const primary = hand > .43 ? mid : deep;
      // Scythe-shaped primaries, broad secondaries and a raised leading edge.
      start(p(13, 0));
      curve(p(17, 15, 3), p(27, 35, 4), p(23, 48, 3));
      curve(p(18, 66, 3), p(0, 87), p(-29, 98, -3));
      const tips = [[-29,98], [-31,91], [-30,83], [-28,75], [-25,68], [-22,61], [-19,55], [-17,49], [-16,43], [-16,37], [-17,31], [-19,25], [-21,19], [-22,13], [-23,7]];
      for (let i = 1; i < tips.length; i++) {
        const [a, b] = tips[i - 1], [next, span] = tips[i];
        const gap = i < 7 ? 7 - i * .54 : 1.9;
        arc(p(a + gap * .5, b - 2, -2), p(a + gap, b - 5.7, -2));
        arc(p(next + 2, span - 1, -2), p(next, span, -2));
      }
      arc(p(-19, 3), p(-13, 0));
      paint(ink);

      for (let i = 0; i < tips.length - 1; i++) {
        const [a, b] = tips[i];
        const root = Math.min(45, b - 2);
        start(p(13, root, 1));
        arc(p(2, (b + root) / 2, 1), p(a + 3, b - 2, -2));
        arc(p(1, (b + root) / 2 - 5), p(10, root - 4, 1));
        paint(i < 6 ? primary : arm > .45 ? mid : deep);
        start(p(9, root - 2));
        arc(p(0, (b + root) / 2 - 2), p(a + 6, b - 3, -2));
        paint(null, i % 3 === 0 ? paper : ink, 1.03);
      }
      start(p(11, 0));
      curve(p(15, 14, 3), p(25, 34, 4), p(21, 47, 3));
      arc(p(17, 59, 2), p(1, 76));
      arc(p(11, 59), p(5, 49));
      for (let b = 49; b > 7; b -= 7) {
        arc(p(-8 + b * .23, b - 3), p(-13 + (b - 7) * .32, b - 7));
      }
      arc(p(-10, 0), p(11, 0));
      paint(lit);
      start(p(12, 4));
      curve(p(13, 19, 3), p(29, 38, 4), p(13, 57, 2));
      arc(p(20, 40, 4), p(4, 26, 3));
      arc(p(0, 16, 2), p(12, 4));
      paint(ink);
      // Broken specular band wraps around the camber and thins in shadow.
      const ridge = 15 + arm * 2.4;
      start(p(14, 11, 3));
      arc(p(26, 38, 4), p(16, 51, 3));
      arc(p(ridge + 4, 36, 4), p(14, 11, 3));
      paint(arm > .08 ? paper : mid);
      start(p(17, 47, 3));
      arc(p(10, 64, 2), p(-15, 87, -1));
      arc(p(8 - hand * 4, 64, 1), p(17, 47, 3));
      paint(hand > .33 ? paper : deep);
      start(p(11, 3, 1));
      arc(p(15, 16, 3), p(18, 24, 4));
      paint(null, paper, .82);
    }

    function tail() {
      const spread = 18 + 11 * fan + 1.5 * sin(phase - 2.1) * effort;
      const trail = 5 * sin(phase - 1.6) * effort;
      for (const sign of [-1, 1]) {
        const p = (x, y, h = 0) => {
          const lag = ((x + 20) / 72) ** 2;
          return project(x, sign * y + lag * rudder, h - lag * (trail + sign * .25 * rudder));
        };
        start(p(-18, 4));
        curve(p(-44, 5), p(-64, spread - 4, 2), p(-92, spread + 5, 5));
        curve(p(-73, spread + 4, 2), p(-58, spread * .49), p(-51, spread * .46));
        arc(p(-55, spread * .41), p(-59, spread * .39));
        arc(p(-47, 1), p(-44, 0));
        ctx.lineTo(...p(-18, 0));
        paint(ink);
        start(p(-32, 4));
        arc(p(-51, 7), p(-74, spread - 1));
        arc(p(-55, 6), p(-34, 1));
        paint(deep);
        for (let i = 0; i < 3; i++) {
          const y = spread * (.48 - i * .145), x = -54 + i * 4;
          start(p(x, y));
          arc(p(x + 2, y + 2), p(x + 8, y - 1));
          arc(p(x + 3, y - 2), p(x, y));
          paint(paper);
        }
      }
    }

    function body() {
      // Project the curved white breast and bib around the long axis.
      ctx.save();
      ctx.rotate(Math.atan2(fy, fx));
      const length = hypot(fx, fy);
      const ventral = -back[2];
      const roll = Math.atan2((fx * back[1] - fy * back[0]) / length, ventral);
      const surface = (a, r, angle) => [
        a * length - r * fz * cos(angle - roll), r * sin(angle - roll)
      ];
      const nose = 24 * length;
      start([-37 * length, 0]);
      curve([-25 * length, -6], [-8 * length, -15], [12 * length, -10.5]);
      curve([nose + 10, -9], [nose + 10, 9], [12 * length, 10.5]);
      curve([-8 * length, 15], [-25 * length, 6], [-37 * length, 0]);
      paint(ink);
      ctx.clip();
      start([-30 * length, 0]);
      arc([0, -19], [nose, -6]);
      arc([2, -8], [-30 * length, 0]);
      paint(back[2] > 0 ? mid : deep);
      const near = Math.max(-PI / 2, -1.32 - roll);
      const far = Math.min(PI / 2, 1.32 - roll);
      if (near < far) {
        const band = (a, b, tone) => {
          start([-32 * length, 0]);
          curve(surface(-15, 10, a), surface(3, 14, a), surface(14, 10, a));
          arc(surface(8, 12, (a + b) / 2), surface(14, 10, b));
          curve(surface(3, 14, b), surface(-15, 10, b), [-32 * length, 0]);
          paint(tone);
        };
        const shadow = .17 + .13 * fx + .055 * sin(phase) * effort;
        const span = far - near;
        band(near + roll, far + roll, deep);
        band(near + roll + .06 * span, far + roll - shadow * span, mid);
        band(near + roll + .11 * span, far + roll - (shadow + .14) * span, paper);
        band(near + roll + .08 * span, near + roll + .32 * span, pale);
        // Hard edge of the moving wing shadow across the breast.
        start(surface(-13, 12, near + roll));
        arc(surface(4, 9, roll), surface(10, 11, far + roll));
        arc(surface(6, 14, roll), surface(-13, 12, near + roll));
        paint(deep);
      }
      ctx.restore();
    }

    function head() {
      const crown = project(24, 0, 2.4);
      oval(crown, 9.5, 9, ink);
      oval([crown[0] - 1.6, crown[1] - 4.6], 6.3, 3.1, mid);
      const sideSign = Math.sign(side[2]) || 1;
      const cheek = (x, y, z) => project(x, y * sideSign, z);
      start(cheek(31, 1, 4));
      arc(cheek(28, 8, 10), cheek(19, 7, 7));
      arc(cheek(23, 9, 6), cheek(31, 1, 4));
      paint(deep);
      start(cheek(31, 4, 1));
      arc(cheek(26, 11, -5), cheek(17, 7, 0));
      arc(cheek(25, 10, -1), cheek(31, 4, 1));
      paint(paper);
      if (fz > -.68) {
        start(cheek(28, 4, 4));
        ctx.lineTo(...cheek(41, 0, 1.3));
        ctx.lineTo(...cheek(29, 4, -.4));
        paint(ink);
      }
      if (Math.abs(side[2]) > .12 || fz > 0) {
        const eye = cheek(27, 7.6, 3.6);
        oval(eye, 1.85, 1.85, ink, paper, .67);
        oval([eye[0] - .35, eye[1] - .55], .7, .7, paper, null);
      }
    }

    const near = side[2] > 0 ? 1 : -1;
    if (fz >= 0) tail();
    wing(-near);
    if (fz < -.46) head();
    body();
    wing(near);
    if (fz < 0) tail();
    if (fz >= -.46) head();

    print(x, y, scale, zoom, depth, density, dark);
  };
}

// Metres and seconds. Y points down, Z towards the viewer. The bird is drawn
// larger than life for legibility, independently of the size of its circuit.
const gravity = 9.81, radius = 2.64, cruise = 7.7;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const magnitude = v => Math.hypot(...v);

function sample(path, t) {
  const d = .002, p = path(t), left = path(t - d), right = path(t + d);
  const velocity = p.map((_, i) => (right[i] - left[i]) / (2 * d));
  const acceleration = p.map((x, i) => (right[i] + left[i] - 2 * x) / (d * d));
  return { p, velocity, acceleration };
}

function dynamics({ p, velocity, acceleration }) {
  const length = magnitude(velocity);
  const forward = velocity.map(v => v / length);
  const [x, y, z] = forward, level = Math.hypot(x, z);
  const right = [z / level, 0, -x / level];
  const up = [x * y / level, -level, z * y / level];
  // Constant specific mechanical energy between beats, thrust compensates drag.
  const speed = Math.sqrt(cruise ** 2 + 2 * gravity * p[1]);
  const rate = speed / length;
  // Normal components of v² κ. In a level turn tan(bank) = v² / (g R).
  const lateral = -dot(acceleration, right) * rate ** 2;
  const vertical = gravity * level + dot(acceleration, up) * rate ** 2;
  const lean = Math.atan2(lateral, vertical);
  const load = Math.hypot(lateral, vertical) / gravity;
  return { p, forward, right, up, speed, rate, lean, load };
}

function route(edge) {
  const seed = Math.random() * Math.PI * 2, drift = Math.random() * Math.PI * 2;
  const { sin, cos } = Math;
  function orbit(a) {
    const r = 1 + .11 * sin(.76 * a + seed);
    return [
      .18 * sin(.43 * a + drift) - r * sin(a),
      .061 * cos(1.34 * a + drift) + .02 * sin(1.95 * a + seed),
      .11 * sin(.51 * a + seed) + (r + .055 * cos(.63 * a + drift)) * cos(a)
    ].map(n => n * radius);
  }
  // Match position, tangent and curvature. Taper the turn out to straight flight.
  function extension(angle, goal) {
    const { p, velocity, acceleration } = sample(orbit, angle);
    const span = (goal - p[0]) / velocity[0];
    const end = [goal, goal < 0 ? -.66 : .15, 1.15];
    const curve = a => {
      const t = a - angle, u = t / span;
      const bend = .5 * t * t / (1 + t * t / .84) * (1 - u * u) ** 2;
      const blend = u ** 3 * (10 + u * (6 * u - 15));
      return p.map((x, i) => x + acceleration[i] * bend + velocity[i] * t * (i ? (1 - u * u) ** 2 / (1 + t * t / 4) : 1)
        + (i ? (end[i] - x) * blend : 0));
    };
    return { angle, curve, end: angle + span };
  }
  const inbound = extension(0, edge);
  let outbound, angle = inbound.end;
  const path = a => a < 0 ? inbound.curve(a) : outbound && a > outbound.angle ? outbound.curve(a) : orbit(a);
  const at = a => dynamics(sample(path, a));
  return (dt, ready) => {
    // Midpoint integration by arc length. Small steps keep turns stable after a missed frame.
    for (let remaining = dt; remaining > 0; remaining -= 1 / 120) {
      const h = Math.min(remaining, 1 / 120);
      angle += h * at(angle + .5 * h * at(angle).rate).rate;
    }
    const pose = at(angle);
    if (!outbound && ready && angle > 5.94 && cos(angle) > .94) {
      outbound = extension(angle, -edge);
      // Integrate ds/v along the actual departing arc to time the fade.
      const step = (outbound.end - angle) / 32;
      let duration = 0;
      for (let i = 0; i < 32; i++) duration += step / at(angle + (i + .5) * step).rate;
      pose.departure = duration;
    }
    pose.finished = outbound && angle >= outbound.end;
    return pose;
  };
}

function swallowFlight(canvas) {
  const draw = swallowArtist(canvas);
  let fly, phase = Math.random() * Math.PI * 2, bank = .25, fan = .24, rudder = 0, effort = .74;
  return (dt, view) => {
    const { w, h, density, dark, ready, reduced } = view;
    if (!draw) return { finished: ready, departure: ready ? .18 : 0 };
    const scale = Math.min(1.54, .52 + w / 1080, h / 470);
    const rx = Math.min(w * .206, h * .37, 335);
    const tilt = Math.asin(Math.min(.51, .133 * h / rx));
    if (reduced) {
      draw(w / 2, h / 2, scale, .87, { forward: [-1, 0, 0], right: [0, 0, 1], up: [0, -1, 0] },
        .69, .45, .34, .6, 1, density, dark, .23);
      return { finished: true, departure: ready ? .01 : 0 };
    }
    fly ??= route((w / 2 + 134 * scale) * radius / rx);
    const pose = fly(dt, ready);
    const { p, lean, load, speed, forward } = pose;
    // Roll, tail spread and the streamers respond on different time scales.
    const follow = (value, target, tau) => value + (target - value) * -Math.expm1(-dt / tau);
    bank = follow(bank, lean, .085);
    fan = follow(fan, Math.min(1, .17 + .51 * (load - 1)), .13);
    rudder = follow(rudder, 10 * fan + 14 * (lean - bank), .18);
    // Flutter on the climb, glide downhill. Strouhal number f A / v ≈ 0.24
    // for a 0.26 m wingtip excursion during powered flight.
    const climb = -speed * forward[1];
    effort = follow(effort, Math.max(.07, Math.min(.95, .38 + .47 * climb + .12 * (load - 1))), .09);
    phase += dt * Math.PI * 2 * (.24 * speed / .26) * (.66 + .34 * effort);
    const y = (p[1] * Math.cos(tilt) - p[2] * Math.sin(tilt)) * rx / radius;
    const depth = (p[1] * Math.sin(tilt) + p[2] * Math.cos(tilt)) / radius;
    draw(w / 2 + rx * p[0] / radius, h / 2 + y + 1.7 * effort * Math.sin(phase - .54),
      scale, depth, pose, bank, phase, effort, fan, rudder, density, dark, tilt);
    return pose;
  };
}

// Keep the flight ticking while a scene parses, compiles shaders or builds its geometry.
function animate(surface, departing) {
  const tick = swallowFlight(surface);
  let frame, last, view, sent = false;
  const worker = typeof document === 'undefined';
  let due = 0;
  function schedule() {
    if (!worker) return requestAnimationFrame(paint);
    // Worker RAF shares the compositor's stalls during WebGL shader compilation.
    const now = performance.now();
    due = Math.max(due + 1000 / 60, now);
    return setTimeout(() => paint(performance.now()), due - now);
  }
  function paint(time) {
    frame = 0;
    const dt = last ? Math.min(.05, (time - last) / 1000) : 0;
    last = time;
    const { departure, finished } = tick(dt, view);
    if (departure && !sent) {
      sent = true;
      departing(departure * 1000);
    }
    if (!finished) frame = schedule();
  }
  return data => {
    if (!data || data.hidden || !data.w || !data.h) {
      if (worker) clearTimeout(frame);
      else cancelAnimationFrame(frame);
      frame = last = due = 0;
      return;
    }
    view = data;
    const width = Math.ceil(view.w * view.density), height = Math.ceil(view.h * view.density);
    if (surface.width !== width || surface.height !== height) {
      surface.width = width;
      surface.height = height;
    }
    if (!frame) frame = schedule();
  };
}

if (typeof document === 'undefined') {
  self.onmessage = ({ data }) => {
    const update = animate(data, duration => self.postMessage(duration));
    self.onmessage = event => update(event.data);
  };
}

export function startSwallow(layer, reduced, departing) {
  let canvas = document.createElement('canvas');
  layer.append(canvas);
  let update, worker, ready = false, stopped = false;
  function sync() {
    if (stopped) return;
    const w = layer.clientWidth, h = layer.clientHeight;
    const density = Math.min(2, Math.max(1, devicePixelRatio), Math.sqrt(2200000 / (w * h)));
    update({ w, h, density, ready, hidden: document.hidden, reduced: reduced.matches, dark: document.documentElement.dataset.theme === 'dark' });
  }
  function fallback() {
    if (stopped) return;
    worker?.terminate();
    worker = null;
    const replacement = document.createElement('canvas');
    canvas.replaceWith(replacement);
    canvas = replacement;
    update = animate(canvas, departing);
    sync();
  }
  if (canvas.transferControlToOffscreen && window.Worker && !reduced.matches) {
    try {
      worker = new Worker(import.meta.url, { type: 'module' });
      worker.onmessage = event => departing(event.data);
      worker.onerror = fallback;
      const surface = canvas.transferControlToOffscreen();
      worker.postMessage(surface, [surface]);
      update = data => worker.postMessage(data);
    } catch { fallback(); }
  } else {
    update = animate(canvas, departing);
  }
  const resize = new ResizeObserver(sync);
  resize.observe(layer);
  const theme = new MutationObserver(sync);
  theme.observe(document.documentElement, { attributeFilter: ['data-theme'] });
  reduced.addEventListener('change', sync);
  document.addEventListener('visibilitychange', sync);
  sync();
  return {
    ready() { ready = true; sync(); },
    stop() {
      stopped = true;
      resize.disconnect();
      theme.disconnect();
      reduced.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
      if (worker) worker.terminate();
      else update(null);
      canvas.remove();
    }
  };
}
