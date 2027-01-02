import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { installApi, installDom, installStorage, settle, text } from './dom.js';

installStorage();
const window = installDom('<div id="page"></div><button id="play"></button>', 'http://localhost/');
globalThis.location = window.location;
const { refresh } = await import('../js/lib/presence.js');
const { mountPlayButton } = await import('../js/ui/play-button.js');
const { closeAllModals } = await import('../js/ui/modal.js');

const button = () => document.getElementById('play');
const wait = async () => { for (let i = 0; i < 10; i += 1) await settle(); };
const ROUTES = {
  'GET /utils/platforms': [{ id: 'pc', name: 'PC' }],
  'GET /timers/history/7/grouped': { groups: [{ game_id: 'hades', game_name: 'Hades', platform: 'pc', last_played: new Date().toISOString() }] },
  'GET /timers/now-playing': [],
  'POST /timers/start': { id: 1 },
};

afterEach(async () => {
  closeAllModals();
  button().replaceWith(button().cloneNode(false)); // one that left the page forgets the state
  installApi({ 'GET /timers/now-playing': [] });
  await refresh();
  window.location.hash = '';
});

test('on any page it opens the latest games, one press starts the timer and the button says so', async () => {
  const calls = installApi(ROUTES);
  mountPlayButton(button(), { id: 7 });
  assert.equal(button().textContent, 'Jugar');
  button().click();
  await wait();
  installApi({ 'GET /timers/now-playing': [{ user_id: 7, game_id: 'hades', game_name: 'Hades', start_time: new Date().toISOString() }], 'POST /timers/start': ({ body }) => { calls.push({ started: body }); return { id: 1 }; } });
  document.querySelector('[data-recent]').click();
  await wait();
  assert.deepEqual(calls.at(-1).started, { user_id: 7, game_id: 'hades', platform: 'pc' });
  assert.equal(button().textContent, 'Jugando');
  window.location.hash = '#/season';
  button().click(); // it leads to the card of the timer, not to another picker
  await wait();
  assert.equal(window.location.hash, '');
  assert.equal(document.querySelector('#gamePickerSearch'), null);
});

test('it offers a session by hand, and the picker goes with a change of page', async () => {
  installApi(ROUTES);
  mountPlayButton(button(), { id: 7 });
  button().click();
  await wait();
  assert.match(text('#modalManualBtn')[0], /sesión manual/);
  document.querySelector('#modalManualBtn').click();
  await wait();
  assert.ok(document.querySelector('#gamePickerSearch'));
  assert.equal(document.querySelector('#modalManualBtn'), null);
  window.dispatchEvent(new window.Event('hashchange'));
  assert.equal(document.querySelector('#gamePickerSearch'), null);
});

test('the home keeps its own way to draw itself again', async () => {
  const { initGamePicker } = await import('../js/pages/home/game-picker.js');
  const { initTimer } = await import('../js/pages/home/timer.js');
  let drawn = 0;
  initTimer({ userId: 7, onChange: () => { drawn += 1; } });
  initGamePicker(7);
  document.getElementById('page').dataset.timerPage = '';
  installApi(ROUTES);
  mountPlayButton(button(), { id: 7 });
  button().click();
  await wait();
  document.querySelector('[data-recent]').click();
  await wait();
  assert.equal(drawn, 1);
  delete document.getElementById('page').dataset.timerPage;
});
