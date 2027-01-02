// What the panel is on a phone: a list of every tab, each tab a screen, and each row of a table a card.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installApi, installDom, installStorage, settle } from './dom.js';

installStorage();
const window = installDom('<main id="main"></main>', 'http://localhost/#/admin/users');
globalThis.location = window.location;
globalThis.history = window.history;
window.scrollTo = () => {};
globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
const admin = await import('../js/pages/admin/index.js');
const { TAB_IDS, HOME, hashFor } = await import('../js/pages/admin/nav.js');

const user = { id: 1, username: 'ana', name: null, email: 'ana@example.com', is_active: true, sessions: 3, library: 2, scores: 0, awards: 1 };
const timer = { id: 9, user: 'ana', user_id: 1, game: 'Hades', game_id: 7, start_time: '2026-11-01T10:00:00', end_time: '2026-11-01T11:00:00', duration_seconds: 3600, season: 2026 };
const main = document.getElementById('main');
const open = async () => {
  window.history.replaceState(null, '', '#/admin/users');
  installApi({
    'GET /utils/platforms': [], 'GET /manage/users': { total: 1, items: [user] }, 'GET /manage/achievements': [], 'GET /manage/timers': { total: 1, items: [timer] },
  });
  await admin.render({ main, user: { id: 1 } });
  await settle();
};
const title = () => main.querySelector('#admTitle .adm-on-phone').textContent;
const go = async (hash) => {
  window.history.pushState(null, '', hash);
  const moved = admin.follow(hash);
  await settle();
  return moved;
};

test('the list has every tab of the panel, by its full name, and only in the home page', async () => {
  await open();
  const list = main.querySelector('#admList');
  assert.deepEqual([...list.querySelectorAll('a')].map((a) => a.getAttribute('href')), TAB_IDS.filter((t) => t !== HOME).map(hashFor));
  const names = [...list.querySelectorAll('a')].map((a) => a.textContent);
  assert.equal(new Set(names).size, names.length, 'no two entries read the same');
  assert.equal(list.hidden, true);
  assert.equal(main.querySelector('.adm-back').hidden, false);
  admin.dispose();
});

test('an address of the panel moves it without rebuilding it; another page is left to the router', async () => {
  await open();
  const shell = main.querySelector('.adm-shell');
  assert.equal(title(), 'Usuarios');
  assert.equal(await go('#/admin/timers'), true);
  assert.equal(title(), 'Sesiones');
  assert.match(main.textContent, /Hades/);
  assert.equal(main.querySelector('.adm-shell'), shell);
  assert.equal(admin.follow('#/games'), false);
  assert.equal(admin.follow('#/administrators'), false);
  admin.dispose();
});

test('"Panel" goes back in the history when the tab was opened from the list', async () => {
  await open();
  let backs = 0;
  window.history.back = () => { backs += 1; };
  const row = main.querySelector('#admList [href="#/admin/timers"]');
  const click = (el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
  await go('#/admin/users');
  main.querySelector('.adm-back').addEventListener('click', (e) => e.preventDefault()); // jsdom would follow it
  click(main.querySelector('.adm-back'));
  assert.equal(backs, 0, 'not from the list: it is a plain link');
  row.addEventListener('click', (e) => e.preventDefault());
  click(row);
  await go('#/admin/timers');
  click(main.querySelector('.adm-back'));
  assert.equal(backs, 1);
  admin.dispose();
});

test('a cell says the name of its column, the title of the card is one of them and the empty ones are marked', async () => {
  await open();
  const cell = (label) => main.querySelector(`tbody td[data-label="${label}"]`);
  assert.ok(cell('Usuario').classList.contains('adm-c-title'));
  assert.ok(cell('Nombre').classList.contains('adm-c-empty'));
  assert.equal(cell('Email').className, '');
  await go('#/admin/timers');
  assert.ok(cell('Juego').classList.contains('adm-c-title'), 'a session is known by its game');
  assert.equal(main.querySelectorAll('tbody .adm-c-title').length, 1);
  const order = main.querySelector('select[data-order]');
  assert.equal(order.value, 'start:desc', 'the cards have no headers: the order is picked here');
  admin.dispose();
});
