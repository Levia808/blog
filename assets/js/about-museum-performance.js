// AUREUM's GLB contains 481 shrubs and 881 grasses. Reuse their original vertices,
// normals, instancing and wind shader. Only the index ranges differ between passes.
window.museumBudget = (() => {
  let exact = false, near = false, fading = false;
  const batches = [];
  let frustum, projection;
  function plant(mesh, view) {
    const geometry = mesh.geometry;
    const original = geometry.index.count;
    const twig = mesh.material.name === 'Twig';
    let compact = 0;
    if (!twig) {
      // Each blade has six quads. Join the base, two outer shoulders and tip.
      const vertices = geometry.attributes.position.count;
      if (vertices % 24 || original !== vertices * 1.5) return;
      const indices = Array.from(geometry.index.array);
      for (let i = 0; i < vertices; i += 24) {
        indices.push(i + 3, i + 1, i + 18, i + 3, i + 18, i + 6);
      }
      geometry.setIndex(indices);
      compact = indices.length - original;
    }
    // Partition only when zoomed in. Reflections still see the entire garden.
    frustum = view;
    projection = mesh.matrix.clone();
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    const matrix = mesh.matrix.clone(), total = mesh.count;
    const instances = Array.from({length: total}, (_, i) => {
      mesh.getMatrixAt(i, matrix);
      const bounds = geometry.boundingSphere.clone().applyMatrix4(matrix);
      bounds.radius += .5; // wind displacement
      return {bounds, transform: matrix.clone(), slot: i};
    });
    let visible = total;
    batches.push(() => {
      let front = 0, back = total;
      let changed = false;
      for (const item of instances) {
        const slot = frustum.intersectsSphere(item.bounds) ? front++ : --back;
        if (item.slot === slot) continue;
        item.slot = slot;
        mesh.setMatrixAt(slot, item.transform);
        changed = true;
      }
      visible = front;
      if (changed) mesh.instanceMatrix.needsUpdate = true;
    });
    mesh.onBeforeRender = renderer => {
      // Only the main HDR pass has a depth texture. The other cameras draw
      // refraction, reflections and the low-resolution environment probe.
      const direct = renderer.getRenderTarget()?.depthTexture;
      if ((near || fading) && direct && !exact) mesh.count = visible;
      if (exact || (direct && (near || twig))) geometry.setDrawRange(0, original);
      else if (twig) geometry.setDrawRange(0, 0);
      else geometry.setDrawRange(original, direct ? compact : Math.floor(compact / 24) * 6);
    };
    mesh.onAfterRender = () => { mesh.count = total; };
  }

  let scale = 1, frames = 0, seconds = 0;
  function ratio(width, height, quality, level, reveal) {
    fading = reveal > 0 && reveal < 1;
    const native = Math.min(devicePixelRatio, 1.7) * [.68, .88, 1, 1.37][level];
    if (quality) return native;
    // The roof transition blends two complete HDR scenes. Share the pixel budget.
    const pixels = fading ? 620000 : 1250000;
    return Math.min(native, Math.sqrt(pixels / (width * height))) * scale;
  }
  function sample(dt) {
    // Ignore shader compilation, tab suspension and the loading transition.
    if (fading || dt <= 0 || dt > .2) return;
    seconds += dt;
    frames++;
    if (seconds < 1 || frames < 10) return;
    const fps = frames / seconds;
    if (fps < 47) scale = Math.max(.68, scale - (fps < 34 ? .18 : .1));
    else if (fps > 58 && seconds > 5) scale = Math.min(1, scale + .05);
    else if (fps > 58 && scale < 1) return;
    frames = seconds = 0;
  }
  function detail(camera, controls, full) {
    const magnification = camera.zoom * (camera.isPerspectiveCamera ? 42 / camera.position.distanceTo(controls.target) : 1);
    near = !full && !fading && magnification > (near ? 2 : 2.3);
    exact = full;
    if ((near || fading) && !full && frustum) {
      frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      for (const update of batches) update();
    }
  }

  // Camera motion doesn't change the stationary glass probe. Refresh it for
  // light changes and meaningful weather shifts, never on every slider input.
  let cloud = 0, frost = 0, wet = 0, lights = null;
  function refresh(weather, state, elapsed) {
    const next = state.autoLight ? null : state.lights;
    const dirty = Math.abs(weather.cloud - cloud) > .24 || Math.abs(weather.frost - frost) > .22 ||
      Math.abs(weather.wet - wet) > .35 || next !== lights;
    if (elapsed < 1 || !dirty) return false;
    cloud = weather.cloud;
    frost = weather.frost;
    wet = weather.wet;
    lights = next;
    return true;
  }
  return { plant, detail, ratio, sample, refresh };
})();
