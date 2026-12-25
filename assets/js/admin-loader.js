// Inline the LEVIA animation from design-admin-loader.html before deferred admin scripts run.
(() => {
  const loading = document.getElementById('adminLoading');
  const byId = id => document.getElementById('loader-' + id);
  const [l, bar, v, i, a, bridge, ball] = ['l', 'bar', 'v', 'i', 'a', 'bridge', 'ball'].map(byId);
  const setPath = (el, d) => {
    if (el.getAttribute('d') !== d) el.setAttribute('d', d);
  };
  const R = 32, cycle = 5.13, duration = 4400;
  const mix = (a, b, u) => a + (b - a) * u;
  const smooth = u => u * u * (3 - 2 * u);
  const phase = (t, a, b) => Math.max(0, Math.min(1, (t - a) / (b - a)));
  const quarter = u => Math.sin(u * Math.PI / 2);
  const arc = (y0, y1, h, u) => mix(y0, y1, u) - 4 * h * u * (1 - u);

  // 按笔画从上到下的方向取法线。回程沿 L 上行时反向取样。
  function roll(x0, y0, cx, cy, x1, y1, u) {
    const ax = mix(x0, cx, u), ay = mix(y0, cy, u);
    const bx = mix(cx, x1, u), by = mix(cy, y1, u);
    const k = R / Math.hypot(bx - ax, by - ay);
    return [mix(ax, bx, u) + (by - ay) * k, mix(ay, by, u) - (bx - ax) * k];
  }
  const onStem = u => roll(107, 0, 43, 138, 43, 276, u);
  const [launchX, launchY] = onStem(0);

  function draw(t) {
    const progress = (a, b) => phase(t, a, b);
    const ease = (a, b) => smooth(progress(a, b));
    const spring = (hit, low, release, depth, lift) => {
      if (t < low) return depth * quarter(progress(hit, low));
      if (t < release) return mix(-lift, depth, quarter(1 - progress(low, release)));
      const u = progress(release, release + .32);
      return -lift * (1 - u) ** 3 * (1 + 10 * u);
    };

    // 回程时，L 的直角展开成接球的弯道。
    const bend = ease(4.12, 4.60) + 1 - ease(0, .41);
    const lip = 64 * (ease(4.61, 4.86) + 1 - ease(0, .30));
    const y = 327 + 135 * bend, radius = 186 * bend;
    const cx = 43 + radius, cy = y - radius;
    setPath(l, `M${lip} 0 h43 Q43 ${cy / 2} 43 ${cy}
      A${radius} ${radius} 0 0 0 ${cx} ${y} H229 v40 H${229 * bend}
      A${229 * bend} ${226 * bend} 0 0 1 0 ${y + 40 - 226 * bend} Q0 ${cy / 2} ${lip} 0Z`);

    // 三条横画复用同一路径，形变时也保持等宽、等距。
    const e = spring(.50, .64, .82, 84, 40);
    setPath(bar, `M260 0 C346 0 366 ${e} 423 ${e} H488 v40 H423 C366 ${e + 40} 346 40 260 40Z`);

    // V 承重时两腰向外弯，底部由尖角拉成弧线。
    const s = t < 1.60 ? quarter(progress(1.44, 1.60)) : quarter(1 - progress(1.60, 1.78));
    const top = 26 * s, base = 340.5 + 58 * s, toe = 3.25 + 9 * s;
    const vx = 53.625 + 45 * s, vy = base * (.5 + .5 * s);
    const outer = 149 + 2 * s, inner = outer - 45;
    const ox = 93.5 + 42 * s, oy = (base + 26.5) * (.5 + .5 * s);
    setPath(v, `M${-outer} ${top} h45 Q${-vx} ${vy} ${-toe} ${base} h${2 * toe}
      Q${vx} ${vy} ${inner} ${top} h45 Q${ox} ${oy} 38 ${base + 26.5}
      h-76 Q${-ox} ${oy} ${-outer} ${top}Z`);

    // I 压缩时，小球短暂成为小写 i 的点。
    const cap = spring(2.51, 2.66, 2.87, 138, 40);
    const half = 22 + cap * .08, ix = 850 + 27 * (ease(2.68, 2.87) - ease(2.87, 3.18));
    setPath(i, `M${ix - half} ${cap} h${2 * half} Q${872 + cap * .13} 190 872 367 H828
      Q${828 - cap * .13} 190 ${ix - half} ${cap}Z`);

    // A 的右腿展开为滑道，横画跟随拱顶下沉。
    const arch = quarter(progress(3.32, 3.47)) - ease(3.97, 4.36);
    const roof = 64 * arch, ax = 1148.5 + 56.5 * arch, ay = mix((roof + 367) / 2, roof, arch);
    setPath(a, `M901 367 L1013 ${roof} H1092 Q${ax} ${ay} 1205 367 H1160
      Q${1108 + 52 * arch} ${ay + 13.25} 1056 ${roof + 26.5} H1049 L946 367Z`);
    const cross = 234 + 21 * arch, end = 1143 + 40 * arch;
    setPath(bridge, `M964 ${cross} Q1053 ${cross + 72 * arch} ${end} ${cross}
      v40 Q1053 ${cross + 40 + 72 * arch} 964 ${cross + 40}Z`);

    let x, yBall, tail = 0, r = R;
    if (t < .50) {
      const u = progress(0, .50);
      x = mix(launchX, 423, u);
      yBall = arc(launchY, -R, 146, u);
    } else if (t < .82) {
      x = mix(423, 462, progress(.50, .82));
      yBall = e - R;
    } else if (t < 1.44) {
      const u = progress(.82, 1.44);
      x = mix(462, 650, u * (2 - u));
      yBall = arc(-40 - R, 239, 242, u);
    } else if (t < 1.78) {
      x = 650;
      yBall = base - R;
      // 在内缘上取样求相切高度，避免球穿过正在弯曲的 V。
      for (let n = 0; n <= 32; n++) {
        const u = n / 96;
        const dx = mix(mix(toe, vx, u), mix(vx, inner, u), u);
        if (dx >= R) break;
        const dy = mix(mix(base, vy, u), mix(vy, top, u), u);
        yBall = Math.min(yBall, dy - Math.sqrt(R * R - dx * dx));
      }
    } else if (t < 2.51) {
      const u = progress(1.78, 2.51);
      x = mix(650, 850, u * u * (2 - u));
      yBall = arc(239, -R, 230, u);
    } else if (t < 2.87) {
      x = ix;
      yBall = cap - R - 36 * Math.sin(Math.PI * progress(2.51, 2.87)) ** 2;
    } else if (t < 3.32) {
      const u = progress(2.87, 3.32);
      x = mix(877, 1040, u);
      yBall = arc(-40 - R, -R, 112, u);
    } else if (t < 3.47) {
      x = mix(1040, 1092, progress(3.32, 3.47));
      yBall = roof - R;
    } else if (t < 3.97) {
      [x, yBall] = roll(1092, roof, ax, ay, 1205, 367, progress(3.47, 3.97));
    } else if (t < 4.07) {
      const u = progress(3.97, 4.07);
      x = 1174 + 63 * quarter(1 - u);
      yBall = 367 + 63 * quarter(u);
    } else if (t < 4.64) {
      const u = progress(4.07, 4.64);
      const stretch = Math.sin(Math.PI * u) ** 2;
      tail = 338 * stretch;
      x = mix(1174, 229, mix(u, smooth(u), .34)) - tail / 2;
      yBall = 430;
      r -= 25 * stretch;
    } else if (t < 4.86) {
      const u = progress(4.64, 4.86);
      x = 229 - 154 * quarter(u);
      yBall = 276 + 154 * quarter(1 - u);
    } else {
      [x, yBall] = onStem(1 - progress(4.86, cycle));
    }
    setPath(ball, `M${x} ${yBall}h${tail}`);
    ball.setAttribute('stroke-width', 2 * r);
  }

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let frame, last, time = .23;
  function tick(now) {
    if (last !== undefined) time = (time + (now - last) * cycle / duration) % cycle;
    last = now;
    draw(time);
    frame = requestAnimationFrame(tick);
  }
  function play() {
    cancelAnimationFrame(frame);
    last = undefined;
    if (reduced.matches) draw(2.51);
    else if (!document.hidden) frame = requestAnimationFrame(tick);
  }
  reduced.addEventListener('change', play);
  document.addEventListener('visibilitychange', play);
  // Stop rendering as soon as authentication hands off to any of the admin views.
  const observer = new MutationObserver(() => {
    if (!loading.hidden) return;
    cancelAnimationFrame(frame);
    reduced.removeEventListener('change', play);
    document.removeEventListener('visibilitychange', play);
    observer.disconnect();
  });
  observer.observe(loading, { attributes: true, attributeFilter: ['hidden'] });
  play();
})();
