import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installApi, installDom, installStorage, json, settle, text } from './dom.js';
import { current } from '../js/lib/seasons.js';

installStorage();
const window = installDom('<main id="main"></main>', 'http://localhost/');
globalThis.location = window.location;
globalThis.history = window.history;
globalThis.getComputedStyle = window.getComputedStyle.bind(window);
const page = await import('../js/pages/season/index.js');
const main = () => document.getElementById('main');
const freshMain = () => { main().replaceWith(main().cloneNode(false)); return main(); }; // a page listens on its own <main>, as the router gives it

const ANSWER = [
  { type: 'user_hours', data: [{ user_id: 1, name: 'Ana <b>', played_time: 7200 }, { user_id: 2, name: 'Bea', played_time: 3600 }, { user_id: 3, name: 'Cai', played_time: 0 }, { user_id: 4, name: 'Dan', played_time: 0 }] },
  { type: 'user_days', data: [{ user_id: 1, name: 'Ana', played_days: 8 }, { user_id: 2, name: 'Bea', played_days: 2 }] },
  { type: 'user_played_games', data: [{ user_id: 2, name: 'Bea', played_games: 5 }] },
  { type: 'user_ratio', data: [{ user_id: 1, name: 'Ana', ratio: 0.5 }] },
  { type: 'games_most_played', data: [{ game_id: 'hades', name: 'Hades', image_url: 'https://img/hades.jpg', played_time: 5400 }, { game_id: 'x', name: 'Sin portada', image_url: null, played_time: 600 }, { game_id: 'a', name: 'A', image_url: 'https://img/a.jpg', played_time: 500 }, { game_id: 'b', name: 'B', image_url: 'https://img/b.jpg', played_time: 400 }] },
  { type: 'achievements', data: [] },
];

const api = () => installApi({ 'GET /statistics/rankings?': ANSWER, 'GET /users/photo/': json({ detail: 'no' }, 404) });
const open = async (hash, user) => {
  window.location.hash = hash;
  await page.render({ main: freshMain(), user });
  await settle();
};
const go = (id) => document.querySelector(`.ss-go[data-ranking="${id}"]`);

test('it opens on a board: a line per ranking with who leads it, names as text', async () => {
  const calls = api();
  await open('');
  assert.equal(text('h1')[0], `Temporada ${current()}`);
  assert.equal(calls[0].path.startsWith(`/statistics/rankings?only_active=true&season=${current()}&ranking=user_hours`), true);
  assert.equal(document.querySelectorAll('.ss-go').length, 9);
  assert.equal(document.querySelector('.ss-page').classList.contains('open'), false);
  assert.equal(go('hours').querySelector('.ss-go-name').textContent, 'Ana <b>');
  assert.match(go('hours').textContent, /2 h/);
  assert.match(go('achievements').textContent, /Nadie todavía/);
  assert.equal(go('hours').getAttribute('href'), '#/season/hours');
  assert.equal(document.querySelectorAll('.ss-go-me').length, 0); // nobody is looking
});

test('the board says the place of whoever is looking, and that a 0 has none', async () => {
  api();
  await open('', { id: 2 });
  assert.match(go('hours').querySelector('.ss-go-me').textContent, /Tú, 2\.º\s*1 h/);
  assert.match(go('games').querySelector('.ss-go-me').textContent, /Tú, 1\.º/);
  assert.equal(go('ratio').querySelector('.ss-go-me'), null); // not in that ranking at all
  assert.equal(go('most-played').querySelector('.ss-go-me'), null); // games have no "you"
  await open('', { id: 3 });
  assert.match(go('hours').querySelector('.ss-go-me').textContent, /Sin puesto/);
});

test('a ranking is a list with medals, the one looking marked with what separates them from the next, and the zeros apart', async () => {
  api();
  await open('#/season/hours', { id: 2 });
  assert.equal(document.querySelector('.ss-page').classList.contains('open'), true);
  assert.deepEqual(text('#ss-hours .ss-name'), ['Ana <b>', 'Tú']);
  assert.deepEqual(text('#ss-hours .ss-place'), ['🥇', '🥈']);
  assert.equal(text('#ss-hours .me .ss-gap')[0], 'A 1 h de Ana <b>');
  assert.equal(text('#ss-hours .ss-rest')[0], 'Sin nada todavía: Cai, Dan.');
  assert.equal(document.querySelectorAll('.ss-name b').length, 0);
  await open('#/season/achievements');
  assert.match(text('#ss-achievements')[0], /Todavía no hay datos/);
});

test('pressing a ranking and going back redraw the page without asking again, and leave other addresses to the router', async () => {
  const calls = api();
  await open('');
  const asked = calls.filter((c) => c.path.startsWith('/statistics')).length;
  go('days').click();
  window.location.hash = '#/season/days';
  assert.equal(page.follow('#/season/days'), true);
  assert.deepEqual(text('#ss-days .ss-value'), ['8 días', '2 días']);
  assert.equal(go('days').getAttribute('aria-current'), 'true');
  assert.equal(history.state.fromBoard, true); // "back" is the browser's own
  assert.equal(page.follow('#/season'), true);
  assert.equal(document.querySelector('.ss-page').classList.contains('open'), false);
  assert.equal(calls.filter((c) => c.path.startsWith('/statistics')).length, asked);
  assert.equal(page.follow('#/players'), false);
  page.dispose();
  assert.equal(page.follow('#/season'), false);
});

test('the ranking that is open stays open in another season, if it has it', async () => {
  api();
  await open('#/season/days');
  document.querySelector(`[data-season="${current() - 1}"]`).click();
  assert.equal(window.location.hash, `#/season/${current() - 1}/days`);
  await settle();
  assert.ok(document.querySelector('#ss-days'));
  await open('#/season/current-streak');
  document.querySelector(`[data-season="${current() - 1}"]`).click();
  assert.equal(window.location.hash, `#/season/${current() - 1}`);
  await settle();
});

test('the most played games show their cover, or a placeholder, and link to the game', async () => {
  api();
  await open('#/season/most-played');
  const covers = document.querySelectorAll('#ss-most-played .ss-cover');
  assert.equal(covers.length, 4);
  assert.equal(covers[0].getAttribute('src'), 'https://img/hades.jpg');
  assert.equal(covers[1].tagName, 'SPAN');
  assert.equal(document.querySelector('#ss-most-played .game-link').getAttribute('href'), '#/game/hades');
});

test('it says so when the rankings cannot be loaded', async () => {
  installApi({ 'GET /statistics/rankings?': json({ detail: 'no' }, 500) });
  await page.render({ main: main() });
  await settle();
  assert.match(text('.pf-empty')[0], /No se han podido cargar/);
});

test('there is a pill per season, the running one pressed, and the address picks another', async () => {
  const calls = installApi({ 'GET /statistics/rankings?': ANSWER, 'GET /users/photo/': json({ detail: 'no' }, 404) });
  window.location.hash = '#/season/' + (current() - 1);
  await page.render({ main: freshMain() });
  await settle();
  assert.equal(text('h1')[0], `Temporada ${current() - 1}`);
  assert.match(calls[0].path, new RegExp(`season=${current() - 1}&`));
  assert.equal(document.querySelectorAll('#main [data-season]').length, current() - 2023 + 3); // a pill per season, the total and the hall of fame
  assert.equal(document.querySelector('[data-season][aria-pressed="true"]').textContent, String(current() - 1));
  assert.equal(document.querySelectorAll('.ss-go').length, 8); // no current streak in an old season
  assert.deepEqual(text('#ss-hours .ss-name'), ['Ana <b>', 'Bea']);
  assert.equal(document.querySelector('.ss-rest'), null); // Cai and Dan did nothing that season: they are not listed, however they are today
  assert.match(calls[0].path, /only_active=false/);
  window.location.hash = '';
});

test('pressing a season loads it, follows it in the address and the last answer wins', async () => {
  const calls = installApi({ 'GET /statistics/rankings?': ANSWER, 'GET /users/photo/': json({ detail: 'no' }, 404) });
  await page.render({ main: freshMain() });
  await settle();
  document.querySelector(`[data-season="${current() - 1}"]`).click();
  assert.equal(window.location.hash, `#/season/${current() - 1}`);
  document.querySelector(`[data-season="${current()}"]`).click(); // pressed before the older one answered
  assert.equal(window.location.hash, '#/season');
  await settle();
  assert.equal(text('h1')[0], `Temporada ${current()}`);
  assert.equal(document.querySelectorAll('.ss-go').length, 9);
  assert.equal(calls.filter((c) => c.path.startsWith('/statistics/rankings')).length, 3);
});

test('the Total has the two cards of the cost per hour of the games, and no other season has them', async () => {
  const value = [
    { game_id: 'hades', name: 'Hades', image_url: null, per_hour_cents: 150, contributors: 4 },
    { game_id: 'doom', name: 'Doom', image_url: null, per_hour_cents: 900, contributors: 3 },
  ];
  const calls = installApi({
    'GET /statistics/rankings?': [...ANSWER, { type: 'games_value_cheapest', data: value }, { type: 'games_value_priciest', data: [...value].reverse() }],
    'GET /users/photo/': json({ detail: 'no' }, 404),
  });
  await page.render({ main: freshMain() });
  await settle();
  assert.equal(document.querySelectorAll('[data-ranking="cheapest"], [data-ranking="priciest"]').length, 0);
  document.querySelector('[data-season="0"]').click();
  await settle();
  assert.match(calls.at(-1).path, /season=0&ranking=.*games_value_cheapest,games_value_priciest/);
  assert.match(document.querySelector('[data-ranking="cheapest"]').textContent, /Hades.*1,50/s);
  page.follow('#/season/total/priciest');
  assert.deepEqual(text('#ss-priciest .ss-name'), ['Doom', 'Hades']);
  window.location.hash = '';
});

const FAME = {
  seasons: [
    { season: 2025, champions: { hours: [{ user_id: 2, name: 'Bea', value: 7200 }, { user_id: 3, name: 'Cai <i>', value: 7200 }], days: [{ user_id: 2, name: 'Bea', value: 1 }], games: [], completed: [], achievements: [], streak: [{ user_id: 2, name: 'Bea', value: 1 }] } },
    { season: 2024, champions: { hours: [], days: [], games: [], completed: [], achievements: [], streak: [] } },
    { season: 2023, champions: { hours: [{ user_id: 3, name: 'Cai <i>', value: 600 }], days: [], games: [], completed: [], achievements: [], streak: [] } },
  ],
  titles: [{ user_id: 2, name: 'Bea', titles: 3 }, { user_id: 3, name: 'Cai <i>', titles: 2 }],
};
const fameApi = () => installApi({ 'GET /statistics/hall-of-fame': FAME, 'GET /users/photo/': json({ detail: 'no' }, 404) });

test('the hall of fame is a timeline: the grand champion of each season large and a cell per category, a tie showing both champions', async () => {
  const calls = fameApi();
  window.location.hash = '#/season/fame';
  await page.render({ main: freshMain() });
  await settle();
  assert.equal(calls[0].path, '/statistics/hall-of-fame');
  assert.equal(text('h1')[0], 'Salón de la fama');
  assert.equal(document.querySelector('[data-season="fame"]').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(text('.hf-chip .hf-count'), ['3', '2']); // who has most titles
  assert.deepEqual(text('.hf-step .hf-year'), ['2025', '2023']); // newest first, 2024 had nobody
  assert.deepEqual(text('[aria-label="Temporada 2025"] .hf-hero-name .ss-name'), ['👑 Bea']);
  assert.deepEqual(text('[aria-label="Temporada 2025"] .hf-hero-name .pf-sub'), ['3 de 3 categorías']);
  const cells = document.querySelectorAll('[aria-label="Temporada 2025"] .hf-others li');
  assert.deepEqual([...cells].map((c) => c.querySelector('.hf-label').textContent), ['Tiempo', 'Días', 'Jugados', 'Completados', 'Logros', 'Racha']); // one line each, so they line up
  assert.deepEqual([...cells[0].querySelectorAll('.ss-name')].map((n) => n.textContent), ['Bea', 'Cai <i>']);
  assert.equal(cells[0].querySelector('.hf-figure').textContent, '2 h'); // a tie shares one figure
  assert.equal(cells[3].querySelector('.pf-sub').textContent, '—'); // nobody won it
  assert.equal(document.querySelectorAll('.hf-timeline i').length, 0); // names are text
  window.location.hash = '';
});

test('a colour per player, by their place in the titles, in the chips and in the cells', async () => {
  fameApi();
  window.location.hash = '#/season/fame';
  await page.render({ main: freshMain() });
  await settle();
  assert.equal(document.querySelector('.hf-chip.hf-h0 b').textContent, 'Bea');
  assert.equal(document.querySelector('.hf-chip.hf-h1 b').textContent, 'Cai <i>');
  assert.equal(document.querySelectorAll('.hf-others .hf-h1').length > 0, true);
  window.location.hash = '';
});

test('the hall of fame can be reached from the pills and says so when no season is over', async () => {
  installApi({ 'GET /statistics/rankings?': ANSWER, 'GET /statistics/hall-of-fame': { seasons: [], titles: [] }, 'GET /users/photo/': json({ detail: 'no' }, 404) });
  await page.render({ main: freshMain() });
  await settle();
  document.querySelector('[data-season="fame"]').click();
  assert.equal(window.location.hash, '#/season/fame');
  await settle();
  assert.match(text('.pf-empty')[0], /ninguna temporada/);
  window.location.hash = '';
});
