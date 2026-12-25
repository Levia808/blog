// A browser can send contextmenu on either press or release. Let the scene
// receive the entire pointer stream and decide on release, without a timer.
function bindSceneMenu(isScene, open, dismiss) {
  let press, ownsRightClick = false;
  function track(event) {
    if (!press || event.pointerId !== press.id) return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > 4) press.dragged = true;
  }
  window.addEventListener('pointerdown', event => {
    press = null;
    ownsRightClick = event.button === 2 && event.pointerType !== 'touch' && isScene(event);
    if (!ownsRightClick) return;
    press = { id: event.pointerId, x: event.clientX, y: event.clientY };
    dismiss();
  }, true);
  window.addEventListener('pointermove', track, true);
  window.addEventListener('pointerup', event => {
    if (!press || event.pointerId !== press.id) return;
    track(event);
    const click = !press.dragged && event.button === 2 && isScene(event);
    press = null;
    if (click) open(event);
  }, true);
  window.addEventListener('pointercancel', () => { press = null; }, true);
  window.addEventListener('blur', () => { press = null; });
  // A late native menu may target a different element after a drag.
  window.addEventListener('keydown', () => { if (!press) ownsRightClick = false; }, true);
  window.addEventListener('contextmenu', event => {
    if (!ownsRightClick || event.button !== 2 || event.pointerType === 'touch') return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
}
