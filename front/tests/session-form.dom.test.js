import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { installApi, installDom, installStorage, settle, text } from './dom.js';

installStorage();
const window = installDom();
const { loadPlatforms } = await import('../js/lib/platforms.js');
const { closeAllModals } = await import('../js/ui/modal.js');
const { initSessions, openSessionForm } = await import('../js/pages/home/sessions.js');

let calls;
beforeEach(async () => {
  calls = installApi({ 'GET /utils/platforms': [{ id: 'pc', name: 'PC' }], 'GET /timers/history/7/platforms/': { has_history: true, platforms: ['pc'] }, 'POST /timers/manual': { id: 1 } });
  await loadPlatforms();
  initSessions({ userId: 7, onChange: async () => {} });
});
afterEach(closeAllModals);

const form = () => document.querySelector('.sess-form');
const write = (field, value) => { field.value = value; field.dispatchEvent(new window.Event('input', { bubbles: true })); };
const submit = async () => { form().dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); await settle(); };
const sent = () => calls.filter((c) => c.method === 'POST');

test('picking how long fills both times and saves without a second question', async () => {
  await openSessionForm({ game: { id: 'hades', name: 'Hades' } });
  assert.deepEqual(text('[data-minutes]'), ['30 min', '1 h', '1 h 30 min', '2 h', '3 h']);
  form().querySelector('[data-minutes="60"]').click();
  assert.equal(new Date(form().elements.end.value) - new Date(form().elements.start.value), 3_600_000);
  assert.equal(form().querySelector('[data-minutes="60"]').getAttribute('aria-pressed'), 'true');
  await submit();
  assert.equal(sent().length, 1);
  assert.equal(sent()[0].body.game_id, 'hades');
});

test('times written by hand, or changed after picking how long, still ask first', async () => {
  await openSessionForm({ game: { id: 'hades', name: 'Hades' } });
  form().querySelector('[data-minutes="60"]').click();
  const start = form().elements.start.value;
  write(form().elements.start, `${start.slice(0, 14)}${start.slice(14) === '00' ? '01' : '00'}`);
  assert.equal(form().querySelector('[aria-pressed="true"]'), null);
  await submit();
  assert.equal(sent().length, 0);
  assert.match(text('.sess-confirm')[0], /Vas a añadir/);
  await submit();
  assert.equal(sent().length, 1);
});

test('editing a session has no durations', async () => {
  await openSessionForm({ game: { id: 'hades', name: 'Hades' }, session: { id: 3, platform: 'pc', start_time: '2026-06-17T10:00:00', end_time: '2026-06-17T11:00:00' } });
  assert.equal(document.querySelector('.sess-durations'), null);
});
