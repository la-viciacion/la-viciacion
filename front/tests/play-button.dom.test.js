import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { installApi, installDom, installStorage, settle, text } from './dom.js';

installStorage();
const window = installDom('<div id="page"></div><nav id="bar"><a id="tab">Grupo</a><button id="play"></button></nav>', 'http://localhost/');
globalThis.location = window.location;
const { refresh } = await import('../js/lib/presence.js');
const { mountPlayButton } = await import('../js/ui/play-button.js');
const { closeAllModals } = await import('../js/ui/modal.js');

const button = () => document.getElementById('play');
const flow = (id) => document.querySelector(`[data-flow="${id}"]`);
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
  await wait(); // its event comes later, and would close the picker of the next test
});

test('on any page it opens the latest games, one press starts the timer and the button says so', async () => {
  const calls = installApi(ROUTES);
  mountPlayButton(button(), { id: 7 });
  assert.equal(button().textContent, 'Jugar');
  button().click();
  flow('timer').click();
  await wait();
  installApi({ 'GET /timers/now-playing': [{ user_id: 7, game_id: 'hades', game_name: 'Hades', start_time: new Date().toISOString() }], 'POST /timers/start': ({ body }) => { calls.push({ started: body }); return { id: 1 }; } });
  document.querySelector('[data-recent]').click();
  await wait();
  assert.deepEqual(calls.at(-1).started, { user_id: 7, game_id: 'hades', platform: 'pc' });
  assert.match(text('.toast').at(-1), /Timer en marcha/); // there is no card here to show it
  assert.equal(button().textContent, 'Jugando');
  assert.ok(button().classList.contains('playing'));
  window.location.hash = '#/season';
  button().click(); // it leads to the card of the timer, not to another picker
  await wait();
  assert.equal(window.location.hash, '');
  assert.equal(document.querySelector('.play-menu, #gamePickerSearch'), null);
});

test('a session by hand: pick the game, fill the form, and no timer starts; it goes with a change of page', async () => {
  const calls = installApi({ ...ROUTES, 'GET /timers/history/7/platforms/hades': { has_history: true, platforms: ['pc'] } });
  mountPlayButton(button(), { id: 7 });
  button().click();
  assert.deepEqual(text('.play-bubble'), ['Nuevo timer', 'Sesión manual']);
  flow('manual').click();
  assert.equal(document.querySelector('.play-menu'), null); // the bubbles go with the choice
  await wait();
  document.querySelector('[data-recent]').click();
  await wait();
  assert.match(text('.modal-header')[0], /Sesión manual · Hades/);
  assert.ok(!calls.some((c) => c.method === 'POST'));
  window.dispatchEvent(new window.Event('hashchange'));
  assert.equal(document.querySelector('.modal-header'), null);
});

test('the first bubble takes the focus from the keyboard, not from a finger', () => {
  installApi(ROUTES);
  mountPlayButton(button(), { id: 7 });
  button().dispatchEvent(new window.MouseEvent('click', { bubbles: true, detail: 1 }));
  assert.notEqual(document.activeElement, flow('timer'));
  button().click(); // closes
  button().dispatchEvent(new window.MouseEvent('click', { bubbles: true, detail: 0 }));
  assert.equal(document.activeElement, flow('timer'));
  button().click();
});

test('the bubbles close with the button, outside, a tab, Escape, another page and a timer started elsewhere', async () => {
  installApi(ROUTES);
  mountPlayButton(button(), { id: 7 });
  const closes = [
    () => button().click(),
    () => document.querySelector('.play-menu').click(),
    () => document.getElementById('tab').click(),
    () => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' })),
    () => window.dispatchEvent(new window.Event('hashchange')),
  ];
  for (const close of closes) {
    button().click();
    assert.equal(button().getAttribute('aria-expanded'), 'true');
    close();
    assert.equal(document.querySelector('.play-menu'), null);
    assert.equal(button().getAttribute('aria-expanded'), 'false');
  }
  button().click();
  installApi({ ...ROUTES, 'GET /timers/now-playing': [{ user_id: 7, game_id: 'hades', game_name: 'Hades', start_time: new Date().toISOString() }] });
  await refresh();
  assert.equal(document.querySelector('.play-menu'), null);
  assert.equal(button().textContent, 'Jugando');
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
  flow('timer').click();
  await wait();
  document.querySelector('[data-recent]').click();
  await wait();
  assert.equal(drawn, 1);
  delete document.getElementById('page').dataset.timerPage;
});
