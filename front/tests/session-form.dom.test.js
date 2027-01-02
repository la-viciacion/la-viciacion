import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { installApi, installDom, installStorage, settle, text } from './dom.js';

installStorage();
const window = installDom();
const { toInputValue } = await import('../js/lib/format.js');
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

test('the minutes fill both times, say what they add up to and save without a second question', async () => {
  await openSessionForm({ game: { id: 'hades', name: 'Hades' } });
  const { start, end, minutes } = form().elements;
  write(minutes, '95');
  assert.equal(new Date(end.value) - new Date(start.value), 95 * 60_000);
  assert.match(text('#sessHowLongHint')[0], /^1 h 35 min, de \d\d:\d\d a \d\d:\d\d$/);
  await submit();
  assert.equal(sent().length, 1);
  assert.equal(sent()[0].body.game_id, 'hades');
});

test('with a start of their own the minutes count from it, whichever is written first', async () => {
  await openSessionForm({ game: { id: 'hades', name: 'Hades' } });
  const { start, end, minutes } = form().elements;
  write(minutes, '60');
  write(start, '2026-06-16T22:30');
  assert.equal(end.value, '2026-06-16T23:30');
  write(minutes, '90');
  assert.equal(end.value, '2026-06-17T00:00');
  write(minutes, ''); // what was typed stays, what was worked out goes
  assert.deepEqual([start.value, end.value], ['2026-06-16T22:30', '']);
});

test('an end written by hand replaces the minutes, and the form asks first', async () => {
  await openSessionForm({ game: { id: 'hades', name: 'Hades' } });
  const { start, end, minutes } = form().elements;
  write(minutes, '60');
  const shorter = new Date(new Date(start.value).getTime() + 30 * 60_000);
  write(end, toInputValue(shorter));
  assert.equal(minutes.value, '');
  await submit();
  assert.equal(sent().length, 0);
  assert.match(text('.sess-confirm')[0], /Vas a añadir 30 min/);
  await submit();
  assert.equal(sent().length, 1);
});

test('minutes that are not valid, or nothing at all, are explained and not sent', async () => {
  await openSessionForm({ game: { id: 'hades', name: 'Hades' } });
  await submit();
  assert.match(text('.sess-error')[0], /Indica los minutos/);
  for (const wrong of ['0', '1,5', 'dos', '1441']) {
    write(form().elements.minutes, wrong);
    await submit();
    assert.match(text('.sess-error')[0], /número entero/, wrong);
  }
  assert.equal(sent().length, 0);
});

test('editing a session has no minutes', async () => {
  await openSessionForm({ game: { id: 'hades', name: 'Hades' }, session: { id: 3, platform: 'pc', start_time: '2026-06-17T10:00:00', end_time: '2026-06-17T11:00:00' } });
  assert.equal(form().elements.minutes, undefined);
});
