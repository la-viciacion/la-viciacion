import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { installApi, installDom, installStorage, json, settle, text } from './dom.js';

installStorage();
installDom('<div id="slot"></div>');
const { refresh } = await import('../js/lib/presence.js');
const { mountRunning } = await import('../js/ui/running.js');

const MINE = { user_id: 7, name: 'Ana', game_id: 'hades', game_name: 'Hades <b>', start_time: new Date(Date.now() - 3_600_000).toISOString(), stale: false };
const OTHER = { ...MINE, user_id: 8, game_name: 'Doom' };
const slot = () => document.getElementById('slot');

afterEach(async () => {
  slot().replaceWith(slot().cloneNode(false)); // a bar whose slot has left the page forgets its clock and stops it
  installApi({ 'GET /timers/now-playing': [] });
  await refresh();
});

test('it shows only the timer of whoever is signed in, its name as text, and nothing without one', async () => {
  mountRunning(slot(), { id: 7 });
  assert.equal(slot().childNodes.length, 0);
  installApi({ 'GET /timers/now-playing': [OTHER] });
  await refresh();
  assert.equal(slot().childNodes.length, 0);
  installApi({ 'GET /timers/now-playing': [OTHER, { ...MINE, stale: true }] }); // a forgotten one most of all
  await refresh();
  assert.equal(text('.running-name')[0], 'Hades <b>');
  assert.match(text('.running-clock')[0], /^0?1:00:0/);
});

test('stopping asks which timer runs now, stops it and takes the bar away', async () => {
  installApi({ 'GET /timers/now-playing': [MINE] });
  await refresh();
  mountRunning(slot(), { id: 7 });
  const calls = installApi({
    'GET /timers/active/7': { is_active: true, game_name: 'Hades', timer: { id: 5, start_time: MINE.start_time } },
    'POST /timers/stop/5?user_id=7': { id: 5 },
    'GET /timers/now-playing': [],
  });
  document.querySelector('[data-stop]').click();
  for (let i = 0; i < 6; i += 1) await settle();
  assert.ok(calls.some((c) => c.method === 'POST'));
  assert.equal(slot().childNodes.length, 0);
  assert.match(text('.toast').at(-1), /Sesión guardada: 1 h a «Hades»/);
});

test('a timer that cannot be stopped stays, and says why', async () => {
  installApi({ 'GET /timers/now-playing': [MINE] });
  await refresh();
  mountRunning(slot(), { id: 7 });
  installApi({ 'GET /timers/active/7': json({ detail: 'caída' }, 500), 'GET /timers/now-playing': [MINE] });
  document.querySelector('[data-stop]').click();
  for (let i = 0; i < 6; i += 1) await settle();
  assert.match(text('.toast').at(-1), /No|caída|Error/);
  assert.equal(document.querySelector('[data-stop]').disabled, false);
});
