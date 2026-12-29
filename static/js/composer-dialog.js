// The shared shell owns the top layer and motion. Each editor owns its data.
window.createComposerDialog = function (dialog, editor, input, toggle, onClosed) {
  const morph = dialog.querySelector('.note-morph');
  let transition = 0;
  // The soft keyboard can shrink the visible area without changing 100dvh.
  function fitKeyboard() {
    const viewport = window.visualViewport;
    if (viewport) dialog.style.setProperty('--visible-height',viewport.height+'px');
  }
  function dismiss() {
    window.visualViewport?.removeEventListener('resize',fitKeyboard);
    ++transition;
    dialog.close();
    morph.style.height = '';
    dialog.classList.remove('expanded');
    editor.inert = false;
    onClosed?.();
  }
  function expand(open) {
    const ticket = ++transition;
    if (open && !dialog.open) {
      fitKeyboard();
      window.visualViewport?.addEventListener('resize',fitKeyboard);
      dialog.showModal();
      morph.getBoundingClientRect();
    }
    dialog.classList.toggle('expanded',open);
    editor.inert = !open;
    if (open) {
      morph.style.height = '';
      input.focus({preventScroll:true});
      return;
    }
    // Keep the backdrop modal until the return finishes, even on a reversal.
    const flight = morph.getAnimations().find(a => a.transitionProperty==='transform');
    const finish = () => { if (ticket === transition) dismiss(); };
    if (flight) flight.finished.then(finish,finish);
    else finish();
  }
  dialog.oncancel = event => {
    // A file picker's cancel event bubbles up from its input.
    if (event.target !== dialog) return;
    event.preventDefault();
    toggle(false);
  };
  dialog.onclick = event => {
    if (event.target===dialog || event.target===morph) toggle(!dialog.classList.contains('expanded'));
  };
  return {expand,dismiss,morph};
};
