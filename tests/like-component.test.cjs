const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const source = readFileSync(join(__dirname, '../static/js/moments.js'), 'utf8');
const functions = source.slice(source.indexOf('  function likeDigits('), source.indexOf('  function commentMarkup(')) +
  source.slice(source.indexOf('  function applyLikeUI('), source.indexOf('  function reapplyPendingLikes('));

function fixture(initial, reduce) {
  const motions = [];
  function node(textContent) {
    return {
      textContent, children: [], dataset: {}, attributes: {},
      get firstChild() { return this.children[0]; },
      appendChild(el) { el.parent = this; this.children.push(el); },
      prepend(el) { el.parent = this; this.children.unshift(el); },
      replaceChildren(el) { this.children = []; this.appendChild(el); },
      remove() { this.parent.children = this.parent.children.filter(el => el !== this); },
      animate(frames, options) { motions.push({ el: this, frames, options }); return { finished: Promise.resolve() }; },
      setAttribute(k, v) { this.attributes[k] = v; },
      removeAttribute(k) { delete this.attributes[k]; },
      hasAttribute(k) { return k in this.attributes; },
      toggleAttribute(k, yes) { if (yes) this.setAttribute(k, ''); else this.removeAttribute(k); }
    };
  }
  const glyph = node(), count = node(), button = node();
  count.dataset.count = String(initial);
  for (const digit of initial.toLocaleString('en-US')) {
    const wheel = node(); wheel.appendChild(node(digit)); count.appendChild(wheel);
  }
  button.classList = { toggle() {} };
  button.querySelector = selector => selector === '.lk-count' ? count : glyph;
  const render = vm.runInNewContext(functions + '\napplyLikeUI', {
    window: { matchMedia: () => ({ matches: reduce }) }, document: { createElement: () => node() }
  });
  return { render, button, count, glyph, motions };
}

test('Bencho Like rolls only changed digits on press and restores the count silently on rollback', async () => {
  const { render, button, count, glyph, motions } = fixture(1299, false);
  const leading = count.children[0].firstChild;
  render(button, true, 1300, true, true);
  assert.equal(count.children[0].firstChild, leading);
  assert.equal(motions.length, 6);
  assert.equal(motions.at(-2).frames[0].transform, 'translateY(100%)');
  assert.equal(button.attributes['aria-pressed'], 'true');
  assert.equal(button.dataset.likePending, 'true');
  assert.ok(glyph.hasAttribute('data-on'));
  await Promise.resolve();
  assert.equal(count.children.map(wheel => wheel.children.map(digit => digit.textContent).join('')).join(''), '1,300');
  render(button, false, 1299, false);
  assert.equal(count.dataset.count, '1299');
  assert.equal(motions.length, 6);
  assert.equal(button.attributes['aria-pressed'], 'false');
  assert.equal(button.dataset.likePending, undefined);
});

test('reduced motion still updates counts and accessible state, including grouping changes', () => {
  const { render, button, count, motions } = fixture(999, true);
  render(button, true, 1000, true, true);
  assert.equal(count.children.map(wheel => wheel.firstChild.textContent).join(''), '1,000');
  render(button, false, 999, false, true);
  assert.equal(count.children.map(wheel => wheel.firstChild.textContent).join(''), '999');
  assert.match(button.attributes['aria-label'], /999 个赞/);
  assert.equal(motions.length, 0);
});
