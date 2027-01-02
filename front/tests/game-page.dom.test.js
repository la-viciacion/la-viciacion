import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { installApi, installDom, installStorage, json, settle, text } from './dom.js';

installStorage();
const window = installDom('<main id="main"></main>');
globalThis.location = window.location; // the page reads the address
const page = await import('../js/pages/game/index.js');

const OVERVIEW = {
  game: { id: 'celeste', name: 'Celeste <b>', image_url: null, genres: ['Platformer'], tags: ['Singleplayer', 'platformer', 'Pixel <i>'], dev: 'Maddy', slug: 'celeste', links: [{ name: 'IGDB', url: 'https://www.igdb.com/games/celeste' }], release_date: '2018-01-25', avg_time: 30000 },
  summary: { players: 2, played_seconds: 10800, completed_by: 1, score_count: 2, score_mean: 80 },
  players: [
    { user_id: 2, username: 'bea', name: 'Bea', played_seconds: 7200, sessions: 2, last_played: '2026-03-01T20:00:00', seasons: [2026], completed: true, completions: 1, score: 70, playing: true, is_active: true, is_me: false },
    { user_id: 1, username: 'ana', name: 'Ana', played_seconds: 3600, sessions: 1, last_played: null, seasons: [2026, 2025], completed: false, completions: 0, score: null, playing: false, is_active: false, is_me: true },
  ],
  wished: false,
  wanted_by: [],
};

let calls;
const main = () => document.getElementById('main');

beforeEach(async () => {
  window.location.hash = '#/game/celeste';
  calls = installApi({
    'GET /games/celeste/overview': OVERVIEW,
    'GET /users/photo/': json({ detail: 'no' }, 404),
  });
  await page.render({ main: main(), user: { id: 1, username: 'ana' } });
  await settle();
});

test('it asks for the game of the address and shows its name as text', () => {
  assert.equal(calls[0].path, '/games/celeste/overview');
  assert.equal(document.querySelector('h1').textContent, 'Celeste <b>');
  assert.equal(document.querySelectorAll('h1 b').length, 0);
});

test('a game in early access says since when and that its launch is still to come; one that is out says nothing', async () => {
  const game = { ...OVERVIEW.game, early_access: true, early_access_date: '2021-02-02', release_date: '2099-03-01' };
  installApi({ 'GET /games/celeste/overview': { ...OVERVIEW, game }, 'GET /users/photo/': json({ detail: 'no' }, 404) });
  await page.render({ main: main(), user: { id: 1, username: 'ana' } });
  await settle();
  assert.match(main().querySelector('.gm-head .pf-tag.early').textContent, /^Early access desde .*2021/);
  assert.match(main().querySelector('.gm-details').textContent, /lanzamiento oficial el /);
  installApi({ 'GET /games/celeste/overview': { ...OVERVIEW, game: { ...game, early_access: false, release_date: '2024-03-01' } }, 'GET /users/photo/': json({ detail: 'no' }, 404) });
  await page.render({ main: main(), user: { id: 1, username: 'ana' } });
  await settle();
  assert.equal(main().querySelectorAll('.pf-tag.early').length, 0);
  assert.doesNotMatch(main().querySelector('.gm-details').textContent, /lanzamiento oficial/);
});

test('the game links to its IGDB page with a button, in a new tab, and never to RAWG', async () => {
  installApi({ 'GET /games/celeste/overview': { ...OVERVIEW, game: { ...OVERVIEW.game, links: [{ name: 'IGDB', url: 'https://www.igdb.com/games/celeste' }, { name: 'RAWG', url: 'https://rawg.io/games/celeste' }] } }, 'GET /users/photo/': json({ detail: 'no' }, 404) });
  await page.render({ main: main(), user: { id: 1, username: 'ana' } });
  await settle();
  const links = [...main().querySelectorAll('.gm-head a.gm-source-btn')];
  assert.equal(links.length, 1);
  const link = links[0];
  assert.equal(link.getAttribute('href'), 'https://www.igdb.com/games/celeste');
  assert.equal(link.getAttribute('target'), '_blank');
  assert.equal(link.getAttribute('rel'), 'noopener noreferrer');
  assert.match(link.textContent, /Ver en IGDB/);
  assert.ok(link.classList.contains('pf-btn')); // it looks like a button, not like a link in the text
});

test('a game only IGDB knows links to its page in IGDB', async () => {
  installApi({ 'GET /games/celeste/overview': { ...OVERVIEW, game: { ...OVERVIEW.game, links: [{ name: 'IGDB', url: 'https://www.igdb.com/games/celeste' }] } }, 'GET /users/photo/': json({ detail: 'no' }, 404) });
  await page.render({ main: main(), user: { id: 1, username: 'ana' } });
  await settle();
  const link = main().querySelector('.gm-head a.gm-source-btn');
  assert.equal(link.getAttribute('href'), 'https://www.igdb.com/games/celeste');
  assert.match(link.textContent, /Ver en IGDB/);
});

test('a game whose IGDB link is not stored gets its button once IGDB answers, and none for RAWG', async () => {
  installApi({
    'GET /games/celeste/extras': { available: true, igdb_url: 'https://www.igdb.com/games/celeste', description: null, trailer: null, screenshots: [], metacritic: null, esrb: null },
    'GET /games/celeste/overview': OVERVIEW,
    'GET /users/photo/': json({ detail: 'no' }, 404),
  });
  await page.render({ main: main(), user: { id: 1, username: 'ana' } });
  await settle();
  const buttons = [...main().querySelectorAll('.gm-head a.gm-source-btn')];
  assert.deepEqual(buttons.map((a) => [a.textContent.trim(), a.getAttribute('href')]), [
    ['Ver en IGDB ↗', 'https://www.igdb.com/games/celeste'],
  ]);
});

test('IGDB\'s button is not added twice, nor for an address that is not IGDB\'s', async () => {
  const open = async (links, igdbUrl) => {
    installApi({
      'GET /games/celeste/extras': { available: true, igdb_url: igdbUrl, description: null, trailer: null, screenshots: [], metacritic: null, esrb: null },
      'GET /games/celeste/overview': { ...OVERVIEW, game: { ...OVERVIEW.game, links } },
      'GET /users/photo/': json({ detail: 'no' }, 404),
    });
    await page.render({ main: main(), user: { id: 1, username: 'ana' } });
    await settle();
    return main().querySelectorAll('.gm-head a.gm-source-btn').length;
  };
  assert.equal(await open([{ name: 'IGDB', url: 'https://www.igdb.com/games/celeste' }], 'https://www.igdb.com/games/celeste'), 1);
  assert.equal(await open([{ name: 'RAWG', url: 'https://rawg.io/games/celeste' }], 'https://evil.example/games/celeste'), 0); // RAWG's link is never a button
});

test('without a slug there is no RAWG button', async () => {
  installApi({ 'GET /games/celeste/overview': { ...OVERVIEW, game: { ...OVERVIEW.game, slug: null, links: [] } }, 'GET /users/photo/': json({ detail: 'no' }, 404) });
  await page.render({ main: main(), user: { id: 1, username: 'ana' } });
  await settle();
  assert.equal(main().querySelector('.gm-source-btn'), null);
});

test('the figures of the group and the players, the most played first, with who plays now', () => {
  assert.equal(document.querySelector('.gm-group-title .section-title').textContent, 'En el grupo');
  assert.deepEqual(text('.gm-col-group .pf-stat-label'), ['Jugadores', 'Horas del grupo', 'Completados', 'Nota del grupo (2)']);
  assert.deepEqual(text('.gm-player-name').map((t) => t.split('\n')[0].trim().replace(/\s+/g, ' ')).map((t) => t.split(' ')[0]), ['Bea', 'Ana']);
  assert.ok(document.querySelector('.gm-player .pl-avatar.live'));
  assert.equal(document.querySelectorAll('.gm-player .pl-avatar.live').length, 1);
  assert.match(text('.gm-player.me')[0], /\(tú\)/);
});

test('your own rating can be set from the page', () => {
  assert.equal(document.querySelector('#gmRate .pf-stat-value').textContent, 'Puntuar');
});

test('a game of your library has no wish button', () => {
  assert.equal(document.querySelector('#gmWish'), null);
});

test('you can wish a game you do not have, and the others who want it are named', async () => {
  const notMine = { ...OVERVIEW, players: OVERVIEW.players.filter((p) => !p.is_me), wanted_by: [{ user_id: 3, username: 'cai', name: 'Cai' }] };
  let overview = notMine;
  const log = installApi({
    'GET /games/celeste/overview': () => overview,
    'PUT /users/ana/wishlist/celeste': () => { overview = { ...notMine, wished: true }; return { game_id: 'celeste', wished: true }; },
    'DELETE /users/ana/wishlist/celeste': () => { overview = notMine; return { game_id: 'celeste', wished: false }; },
    'GET /users/photo/': json({ detail: 'no' }, 404),
  });
  await page.render({ main: main(), user: { id: 1, username: 'ana' } });
  await settle();
  assert.equal(document.querySelector('#gmRate'), null);
  assert.equal(text('.gm-wanted')[0], 'Lo quiere Cai');
  assert.equal(document.querySelector('#gmWish').textContent, 'Añadir a mi lista');

  document.querySelector('#gmWish').click();
  await settle();
  assert.deepEqual(log.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`), ['PUT /users/ana/wishlist/celeste']);
  assert.equal(document.querySelector('#gmWish').textContent, 'Quitar de mi lista');

  document.querySelector('#gmWish').click();
  await settle();
  assert.equal(log.filter((c) => c.method !== 'GET').at(-1).method, 'DELETE');
  assert.equal(document.querySelector('#gmWish').textContent, 'Añadir a mi lista');
});

test('an unknown game says so', async () => {
  installApi({ 'GET /games/celeste/overview': json({ detail: 'Game not exists' }, 404) });
  await page.render({ main: main(), user: { id: 1, username: 'ana' } });
  assert.match(main().textContent, /Este juego no existe/);
});

test('a game that is not a DLC has no mark', () => {
  assert.equal(document.querySelector('.gm-dlc'), null);
});

test('a DLC is marked and links to its base game, escaped; without the base game in the catalogue only the mark', async () => {
  const dlc = (parent) => ({ ...OVERVIEW, game: { ...OVERVIEW.game, is_dlc: true, parent } });
  installApi({ 'GET /games/celeste/overview': dlc({ id: 'base 1', name: 'Base <b>' }), 'GET /users/photo/': json({ detail: 'no' }, 404) });
  await page.render({ main: main(), user: { id: 1, username: 'ana' } });
  assert.deepEqual(text('.gm-dlc .pf-tag'), ['DLC']);
  const link = document.querySelector('.gm-dlc a');
  assert.equal(link.getAttribute('href'), '#/game/base%201');
  assert.equal(link.textContent, 'Base <b>');
  assert.equal(document.querySelectorAll('.gm-dlc b').length, 0);

  installApi({ 'GET /games/celeste/overview': dlc(null), 'GET /users/photo/': json({ detail: 'no' }, 404) });
  await page.render({ main: main(), user: { id: 1, username: 'ana' } });
  assert.deepEqual(text('.gm-dlc .pf-tag'), ['DLC']);
  assert.equal(document.querySelector('.gm-dlc a'), null);
});

test('it shows the genres and the tags, without repeating a genre among the tags and escaping them', () => {
  assert.deepEqual(text('.gm-genres:not(.gm-tags) .pf-tag'), ['Platformer']);
  assert.deepEqual(text('.gm-tags .pf-tag'), ['Singleplayer', 'Pixel <i>']);
  assert.equal(document.querySelectorAll('.gm-tags i').length, 0);
});

test('the pace card tells the time of the viewer against the group and HowLongToBeat, and is absent without a pace', async () => {
  installApi({
    'GET /games/celeste/overview': { ...OVERVIEW, pace: { seconds: 3600, completed: false, group_mean: 7200, group_count: 1, group_share: 50, avg_time: 30000, avg_share: 12 } },
    'GET /users/photo/': json({ detail: 'no' }, 404),
  });
  await page.render({ main: main(), user: { id: 1, username: 'ana' } });
  await settle();
  assert.deepEqual(text('.gm-you-stats .pf-stat-label'), ['Tu tiempo', 'Tu nota ✎']);
  assert.equal(text('.gm-you-stats .pf-stat-value')[0], '1 h');
  assert.match(document.querySelector('#gmPace').textContent, /Es el 50 % de lo que ha tardado el resto del grupo/);
  installApi({ 'GET /games/celeste/overview': { ...OVERVIEW, pace: null }, 'GET /users/photo/': json({ detail: 'no' }, 404) });
  await page.render({ main: main(), user: { id: 1, username: 'ana' } });
  await settle();
  assert.equal(document.querySelector('#gmPace'), null);
});

const SAGA = {
  available: true,
  games: [
    { rawg_id: 100, name: 'Celeste <b>', slug: 'celeste', image_url: null, released: '2018-01-25', game_id: 'celeste', current: true, next: false, mine: { has: true, completed: true, seconds: 7200 }, players: 2 },
    { rawg_id: 300, name: 'Celeste Remix', slug: 'celeste-remix', url: 'https://rawg.io/games/celeste-remix', image_url: null, released: '2020-01-01', game_id: null, current: false, next: true, mine: null, players: 0 },
    { rawg_id: 400, name: 'Celeste 2', slug: null, image_url: null, released: null, game_id: 'celeste-2', current: false, next: false, mine: null, players: 1 },
  ],
};

test('the saga card lists the games from the newest, with what you have, links the catalogue and RAWG, and flags the next one', async () => {
  installApi({ 'GET /games/celeste/series': SAGA, 'GET /games/celeste/overview': OVERVIEW, 'GET /users/photo/': json({ detail: 'no' }, 404) });
  await page.render({ main: main(), user: { id: 1, username: 'ana' } });
  await settle();
  const rows = [...document.querySelectorAll('#gmSaga .sg-game')];
  assert.equal(rows.length, 3);
  assert.match(document.querySelector('#gmSaga').textContent, /Has completado 1 de 3\. Siguiente: Celeste Remix\./);
  // the newest first (2020, then 2018), the one without a date last
  assert.deepEqual(rows.map((r) => r.dataset.sourceId), ['300', '100', '400']);
  assert.equal(rows[1].classList.contains('current'), true);
  assert.equal(rows[1].querySelectorAll('b').length, 0); // text, never markup
  assert.match(rows[1].textContent, /2018.*Esta página.*Completado.*2 jugadores lo tienen/s);
  assert.equal(rows[0].querySelector('a').getAttribute('href'), 'https://rawg.io/games/celeste-remix');
  assert.equal(rows[0].querySelector('a').getAttribute('target'), '_blank');
  assert.match(rows[0].textContent, /Siguiente.*No está en la biblioteca del grupo/s);
  assert.equal(rows[2].querySelector('a').getAttribute('href'), '#/game/celeste-2');
  assert.match(rows[2].textContent, /—.*No lo tienes.*1 jugador lo tiene/s);
});

test('with no saga, or RAWG not available, the card is not there and the page works the same', async () => {
  for (const answer of [{ available: false, games: [] }, { available: true, games: [] }, () => { throw new Error('boom'); }]) {
    installApi({ 'GET /games/celeste/series': answer, 'GET /games/celeste/overview': OVERVIEW, 'GET /users/photo/': json({ detail: 'no' }, 404) });
    await page.render({ main: main(), user: { id: 1, username: 'ana' } });
    await settle();
    assert.equal(document.querySelector('#gmSaga').children.length, 0);
    assert.equal(document.querySelector('h1').textContent, 'Celeste <b>');
  }
});

test('the saga comes after who plays the game, so a long one does not push them down', async () => {
  installApi({ 'GET /games/celeste/series': SAGA, 'GET /games/celeste/overview': OVERVIEW, 'GET /users/photo/': json({ detail: 'no' }, 404) });
  await page.render({ main: main(), user: { id: 1, username: 'ana' } });
  await settle();
  const players = document.querySelector('.gm-players');
  const saga = document.querySelector('#gmSaga');
  assert.ok(players.compareDocumentPosition(saga) & window.Node.DOCUMENT_POSITION_FOLLOWING);
});

test('a saga gives the lower part of the page two columns, and no saga leaves it as it was', async () => {
  installApi({ 'GET /games/celeste/series': SAGA, 'GET /games/celeste/overview': OVERVIEW, 'GET /users/photo/': json({ detail: 'no' }, 404) });
  await page.render({ main: main(), user: { id: 1, username: 'ana' } });
  await settle();
  assert.equal(document.querySelector('.gm-lower').classList.contains('has-saga'), true);
  installApi({ 'GET /games/celeste/series': { available: false, games: [] }, 'GET /games/celeste/overview': OVERVIEW, 'GET /users/photo/': json({ detail: 'no' }, 404) });
  await page.render({ main: main(), user: { id: 1, username: 'ana' } });
  await settle();
  assert.equal(document.querySelector('.gm-lower').classList.contains('has-saga'), false);
});

test('the saga folds, says how many games it has and remembers it', async () => {
  localStorage.removeItem('gm-saga-folded');
  const open = async () => {
    installApi({ 'GET /games/celeste/series': SAGA, 'GET /games/celeste/overview': OVERVIEW, 'GET /users/photo/': json({ detail: 'no' }, 404) });
    await page.render({ main: main(), user: { id: 1, username: 'ana' } });
    await settle();
  };
  await open();
  const block = () => document.querySelector('#gmSagaBlock');
  assert.equal(document.querySelector('#gmSaga .sg-count').textContent, '3');
  assert.equal(block().classList.contains('folded'), false);
  document.querySelector('#gmSaga [data-fold]').click();
  assert.equal(block().classList.contains('folded'), true);
  assert.equal(document.querySelector('#gmSaga [data-fold]').getAttribute('aria-expanded'), 'false');
  await open();
  assert.equal(block().classList.contains('folded'), true); // remembered
  document.querySelector('#gmSaga [data-fold]').click();
  assert.equal(block().classList.contains('folded'), false);
  assert.deepEqual(JSON.parse(localStorage.getItem('gm-saga-folded')), []);
});

test('the cost per hour of the group is a figure of the game when the API gives it, and not otherwise', async () => {
  installApi({ 'GET /games/celeste/overview': { ...OVERVIEW, cost_per_hour: { per_hour_cents: 275, contributors: 3 } }, 'GET /users/photo/': json({ detail: 'no' }, 404) });
  await page.render({ main: main(), user: { id: 1, username: 'ana' } });
  await settle();
  assert.ok(text('.gm-col-group .pf-stat-label').includes('Coste por hora (3)'));
  assert.match(document.querySelector('.gm-col-group .pf-stats').textContent.replace(/\u00a0/g, ' '), /2,75 €\/h/);
  installApi({ 'GET /games/celeste/overview': { ...OVERVIEW, cost_per_hour: null }, 'GET /users/photo/': json({ detail: 'no' }, 404) });
  await page.render({ main: main(), user: { id: 1, username: 'ana' } });
  await settle();
  assert.deepEqual(text('.gm-col-group .pf-stat-label'), ['Jugadores', 'Horas del grupo', 'Completados', 'Nota del grupo (2)']);
});

const EXTRAS = {
  available: true,
  description: 'Un plataformas <b>duro</b>.',
  trailer: { url: 'https://video.fastly.steamstatic.com/t.mp4', poster: 'https://video.fastly.steamstatic.com/p.jpg' },
  screenshots: [{ thumb: 'https://shared.steamstatic.com/t.jpg', full: 'https://shared.steamstatic.com/f.jpg' }, { thumb: 'https://shared.steamstatic.com/t2.jpg', full: 'javascript:alert(1)' }],
  metacritic: 92,
  esrb: 'Everyone 10+',
  publishers: ['Extremely OK Games', 'maddy'],
  platforms: ['PC', 'Nintendo Switch'],
};

const openWithExtras = async (extras) => {
  installApi({ 'GET /games/celeste/extras': extras, 'GET /games/celeste/overview': OVERVIEW, 'GET /users/photo/': json({ detail: 'no' }, 404) });
  await page.render({ main: main(), user: { id: 1, username: 'ana' } });
  await settle();
};

test('the outside facts go under the title and the Multimedia card starts open and folds', async () => {
  await openWithExtras(EXTRAS);
  const facts = document.querySelector('#gmOutside').textContent;
  assert.match(facts, /92Metacritic/);
  assert.match(facts, /Everyone 10\+/);
  assert.equal(document.querySelector('#gmOutside .gm-badge.good').textContent, '92'); // 75 and up is green
  assert.equal(document.querySelector('#gmOutside .gm-badge.age').textContent, 'E10+');
  // the facts and the IGDB button share one row
  assert.equal(document.querySelector('#gmOutside').parentElement.querySelector('.gm-source-btn') !== null, true);
  const block = document.querySelector('#gmMediaBlock');
  assert.equal(block.classList.contains('folded'), false);
  assert.equal(document.querySelector('#gmMedia [data-fold]').getAttribute('aria-expanded'), 'true');
  document.querySelector('#gmMedia [data-fold]').click();
  assert.equal(block.classList.contains('folded'), true);
  document.querySelector('#gmMedia [data-fold]').click();
  assert.equal(block.classList.contains('folded'), false);
  assert.equal(document.querySelector('.gm-desc').querySelectorAll('b').length, 0); // text, never markup
  assert.deepEqual([...document.querySelectorAll('.gm-shots a')].map((a) => a.getAttribute('href')), ['https://shared.steamstatic.com/f.jpg']); // an unsafe link is left out
});

test('the trailer is only loaded when it is played', async () => {
  await openWithExtras(EXTRAS);
  assert.equal(document.querySelector('#gmMedia video'), null);
  document.querySelector('#gmMedia [data-trailer]').click();
  const video = document.querySelector('#gmMedia video');
  assert.equal(video.getAttribute('src'), 'https://video.fastly.steamstatic.com/t.mp4');
  assert.equal(document.querySelector('#gmMedia [data-trailer]'), null);
});

const IGDB_EXTRAS = {
  ...EXTRAS,
  trailer: { url: null, youtube: 'abcdefghijk', poster: 'https://images.igdb.com/igdb/image/upload/t_1080p/a.jpg' },
  screenshots: [{ thumb: 'https://images.igdb.com/igdb/image/upload/t_screenshot_med/a.jpg', full: 'https://images.igdb.com/igdb/image/upload/t_1080p/a.jpg' }],
  critic_source: 'igdb',
  user_rating: 81,
};

test('IGDB gives a YouTube trailer, played in an embedded player only when asked, and the critics score with its source', async () => {
  await openWithExtras(IGDB_EXTRAS);
  assert.match(document.querySelector('#gmOutside').textContent, /92Crítica/);
  assert.match(document.querySelector('#gmOutside').textContent, /81Usuarios/);
  assert.equal(document.querySelector('#gmMedia .gm-credit'), null);
  assert.equal(document.querySelector('#gmMedia iframe'), null);
  document.querySelector('#gmMedia [data-trailer]').click();
  const frame = document.querySelector('#gmMedia iframe');
  assert.equal(frame.getAttribute('src'), 'https://www.youtube-nocookie.com/embed/abcdefghijk?autoplay=1&rel=0');
  assert.equal(document.querySelector('#gmMedia [data-trailer]'), null);
});

test('a trailer that is neither a trusted file nor a YouTube id is not shown', async () => {
  await openWithExtras({ ...IGDB_EXTRAS, trailer: { url: null, youtube: '"><script>', poster: null }, screenshots: [] });
  assert.equal(document.querySelector('#gmMedia').children.length, 0);
});

test('with nothing to say, or Steam and RAWG not available, nothing is added and the page works the same', async () => {
  for (const answer of [{ available: false }, { available: true, description: null, trailer: null, screenshots: [], metacritic: null, esrb: null }, () => { throw new Error('boom'); }]) {
    await openWithExtras(answer);
    assert.equal(document.querySelector('#gmOutside').children.length, 0);
    assert.equal(document.querySelector('#gmMedia').children.length, 0);
    assert.equal(document.querySelector('#gmDesc').children.length, 0);
    assert.equal(document.querySelector('h1').textContent, 'Celeste <b>');
  }
});

test('the card only shows what there is: a game with just a Metacritic score has no Multimedia card', async () => {
  await openWithExtras({ available: true, description: null, trailer: null, screenshots: [], metacritic: 80, esrb: null });
  assert.match(document.querySelector('#gmOutside').textContent, /Metacritic/);
  assert.equal(document.querySelector('#gmOutside .gm-badge.good').textContent, '80');
  assert.equal(document.querySelector('#gmMedia').children.length, 0);
});

test('the description goes under the name even with no trailer or screenshots, and then there is no Multimedia card', async () => {
  await openWithExtras({ available: true, description: 'Solo texto.', trailer: null, screenshots: [], metacritic: null, esrb: null });
  assert.equal(document.querySelector('#gmDesc .gm-desc').textContent, 'Solo texto.');
  document.querySelector('#gmDesc').click(); // on a phone it is clamped until tapped
  assert.equal(document.querySelector('#gmDesc .gm-desc').classList.contains('open'), true);
  assert.equal(document.querySelector('#gmMedia').children.length, 0);
});

test('the screenshots are a carousel whose arrows scroll the row', async () => {
  await openWithExtras(EXTRAS);
  const row = document.querySelector('#gmMedia .gm-shots');
  const scrolls = [];
  row.scrollBy = (options) => scrolls.push(options.left);
  Object.defineProperty(row, 'clientWidth', { value: 500 });
  document.querySelector('#gmMedia [data-shots="1"]').click();
  document.querySelector('#gmMedia [data-shots="-1"]').click();
  assert.deepEqual(scrolls, [400, -400]);
});

test('only the first tags are shown and the rest are one press away', async () => {
  const tags = Array.from({ length: 10 }, (_, i) => `Etiqueta ${i}`);
  installApi({ 'GET /games/celeste/overview': { ...OVERVIEW, game: { ...OVERVIEW.game, tags } }, 'GET /users/photo/': json({ detail: 'no' }, 404) });
  await page.render({ main: main(), user: { id: 1, username: 'ana' } });
  await settle();
  assert.equal(document.querySelectorAll('.gm-tags .pf-tag').length, 7); // 6 and the "+4" button
  assert.equal(document.querySelector('#gmMoreTags').textContent, '+4');
  document.querySelector('#gmMoreTags').click();
  assert.equal(document.querySelectorAll('.gm-tags .pf-tag').length, 10);
  assert.equal(document.querySelector('#gmMoreTags'), null);
});

test('Metacritic is green from 75, yellow from 50 and red below, and an unknown age rating still shows', async () => {
  for (const [score, tone] of [[75, 'good'], [74, 'mid'], [50, 'mid'], [49, 'bad']]) {
    await openWithExtras({ available: true, description: null, trailer: null, screenshots: [], metacritic: score, esrb: 'Algo raro' });
    assert.equal(document.querySelector('#gmOutside .gm-badge:not(.age)').className, `gm-badge ${tone}`);
  }
  assert.equal(document.querySelector('#gmOutside .gm-badge.age').textContent, '?');
  assert.match(document.querySelector('#gmOutside').textContent, /Algo raro/);
});

test('the publisher (unless it is the developer) is a line and the platforms are small pills under the details', async () => {
  await openWithExtras(EXTRAS);
  assert.equal(document.querySelector('#gmMeta').textContent, 'Editor: Extremely OK Games'); // "maddy" is the developer ("Maddy")
  assert.deepEqual([...document.querySelectorAll('#gmPlatforms .gm-platform')].map((p) => p.textContent), ['PC', 'Nintendo Switch']);
  await openWithExtras({ ...EXTRAS, publishers: [], platforms: [] });
  assert.equal(document.querySelector('#gmMeta').children.length, 0);
  assert.equal(document.querySelector('#gmPlatforms').children.length, 0);
});

test('a description carries no mark of its language or its source', async () => {
  await openWithExtras(EXTRAS);
  assert.doesNotMatch(document.querySelector('#gmDesc').textContent, /En inglés/);
  assert.equal(document.querySelector('#gmDesc .pf-tag'), null);
});

const PLAY = { 'GET /games/celeste/overview': OVERVIEW, 'GET /users/photo/': json({ detail: 'no' }, 404), 'GET /utils/platforms': [{ id: 'pc', name: 'PC' }, { id: 'switch', name: 'Switch' }], 'POST /timers/start': { id: 1 } };
const openWith = async (routes) => {
  const requests = installApi({ ...PLAY, ...routes });
  await page.render({ main: main(), user: { id: 1, username: 'ana' } });
  for (let i = 0; i < 4; i += 1) await settle();
  return requests;
};

test('a game played before starts with one press on its last platform, and its buttons leave while the timer runs', async () => {
  let playing = [];
  const requests = await openWith({ 'GET /timers/history/1/platforms/celeste': { has_history: true, platforms: ['switch'] }, 'GET /timers/now-playing': () => playing });
  assert.deepEqual(text('#gmPlay button'), ['Jugar en Switch', 'Otra plataforma', 'Sesión manual']);
  playing = [{ user_id: 1, game_id: 'celeste', game_name: 'Celeste', start_time: new Date().toISOString(), stale: false }];
  document.querySelector('[data-play]').click();
  for (let i = 0; i < 8; i += 1) await settle();
  assert.deepEqual(requests.find((c) => c.method === 'POST').body, { user_id: 1, game_id: 'celeste', platform: 'switch' });
  assert.equal(document.querySelector('#gmPlay').hidden, true);
  const { refresh } = await import('../js/lib/presence.js');
  playing = [];
  await refresh();
  assert.equal(document.querySelector('#gmPlay').hidden, false);
});

test('a game never played asks for the platform', async () => {
  await openWith({ 'GET /timers/history/1/platforms/celeste': { has_history: false, platforms: [] }, 'GET /timers/now-playing': [] });
  assert.deepEqual(text('#gmPlay button'), ['Jugar', 'Sesión manual']);
  document.querySelector('[data-play]').click();
  assert.deepEqual(text('[data-platform]'), ['PC', 'Switch']);
  document.querySelector('[data-close]').click();
});
