// The original select is the live readout. Several scenes set its value without firing change.
function scenePicker(panel) {
  const main = panel.querySelector('.panel-main');
  const layer = panel.querySelector('.panel-submenu');
  const list = layer.querySelector('[role=listbox]');
  const title = layer.querySelector('#picker-title');
  let trigger;

  function close(restore = true) {
    if (!trigger) return;
    const button = trigger;
    trigger = null;
    button.setAttribute('aria-expanded', 'false');
    layer.inert = true;
    main.inert = false;
    if (restore) button.focus({ preventScroll: true });
  }

  function focusOption(button) {
    if (!button) return;
    for (const item of list.children) item.tabIndex = item === button ? 0 : -1;
    button.focus({ preventScroll: true });
    button.scrollIntoView({ block: 'nearest' });
  }

  function open(button, select, name) {
    trigger = button;
    title.textContent = name;
    list.replaceChildren();
    for (const option of select.options) {
      const item = document.createElement('button');
      item.type = 'button';
      item.textContent = option.label;
      item.disabled = option.disabled;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(option.selected));
      item.onclick = () => {
        if (select.selectedIndex !== option.index) {
          select.selectedIndex = option.index;
          select.dispatchEvent(new Event('input', { bubbles: true }));
          select.dispatchEvent(new Event('change', { bubbles: true }));
        }
        close();
      };
      list.append(item);
    }
    button.setAttribute('aria-expanded', 'true');
    main.inert = true;
    layer.inert = false;
    list.scrollTop = 0;
    focusOption(list.querySelector('[aria-selected=true]:enabled') || list.querySelector(':enabled'));
  }

  for (const [index, select] of main.querySelectorAll('select').entries()) {
    const label = select.closest('label');
    const name = label.firstChild.textContent.trim();
    const row = document.createElement('div');
    row.className = 'panel-choice';
    const button = document.createElement('button');
    button.type = 'button';
    select.id ||= 'picker-value-' + index;
    button.setAttribute('aria-label', name);
    button.setAttribute('aria-describedby', select.id);
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-controls', list.id);
    button.setAttribute('aria-expanded', 'false');
    const syncDisabled = () => button.disabled = select.disabled;
    syncDisabled();
    new MutationObserver(syncDisabled).observe(select, { attributeFilter: ['disabled'] });
    button.onclick = () => open(button, select, name);
    label.inert = true;
    label.replaceWith(row);
    row.append(label, button);
  }

  layer.querySelector('.picker-back').onclick = () => close();
  layer.addEventListener('click', event => {
    if (event.target === layer) close();
  });
  function handleKey(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return false;
    if (!trigger) {
      if (event.key !== 'ArrowDown' || !event.target.matches('.panel-choice button')) return false;
      event.target.click();
    } else if (event.key === 'Escape' || event.key === 'ArrowLeft') {
      close();
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      const items = Array.from(list.querySelectorAll(':enabled'));
      const index = items.indexOf(event.target);
      const last = items.length - 1;
      const target = { ArrowDown: Math.min(index + 1, last), ArrowUp: Math.max(index - 1, 0), Home: 0, End: last };
      focusOption(items[target[event.key]]);
    } else {
      return false;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    return true;
  }
  return { close, handleKey };
}
