// The desktop shell owns the top layer and motion. Each editor owns its data.
window.createComposerDialog = function (dialog, editor, input, toggle, onClosed) {
  const morph = dialog.querySelector('.note-morph');
  let transition = 0;
  function dismiss() {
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
  dialog.oncancel = event => { event.preventDefault(); toggle(false); };
  dialog.onclick = event => {
    if (event.target===dialog || event.target===morph) toggle(!dialog.classList.contains('expanded'));
  };
  return {expand,dismiss,morph};
};
