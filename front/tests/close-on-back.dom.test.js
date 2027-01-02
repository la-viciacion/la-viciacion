import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { installDom } from './dom.js';

installDom();
const { closeOnBack } = await import('../js/lib/close-on-back.js');
const { openModal } = await import('../js/ui/modal.js');
const { html } = await import('../js/lib/html.js');

let watchers = [];
class FakeWatcher {
  constructor() { watchers.push(this); }
  destroy() { this.destroyed = true; }
}
afterEach(() => { delete globalThis.CloseWatcher; watchers = []; });
const overlays = () => document.querySelectorAll('.modal-overlay').length;

test('the back of the phone closes the modal, once', () => {
  globalThis.CloseWatcher = FakeWatcher;
  let closed = 0;
  openModal(html`<p>hola</p>`, { onClose: () => closed++ });
  watchers[0].onclose();
  assert.equal(overlays(), 0);
  assert.equal(closed, 1);
});

test('a modal closed any other way stops listening to the back', () => {
  globalThis.CloseWatcher = FakeWatcher;
  openModal(html`<button data-close>x</button>`).el.querySelector('button').click();
  assert.equal(watchers[0].destroyed, true);
  assert.equal(watchers[0].onclose, null);
});

test('a browser without it works the same', () => {
  closeOnBack(() => assert.fail())();
  openModal(html`<p>hola</p>`).close();
  assert.equal(overlays(), 0);
});
