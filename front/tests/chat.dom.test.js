import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { installApi, installDom, installStorage, json, settle, text } from './dom.js';

const window = installDom('<button id="search" data-search>Buscar</button>', 'http://localhost/');
installStorage();
globalThis.location = window.location;
const { mountChat, unmountChat } = await import('../js/ui/chat.js');
const { closeSearch, mountSearch } = await import('../js/ui/search.js');
mountSearch(document, { id: 1, is_admin: false });

afterEach(() => { closeSearch(); unmountChat(); window.location.hash = ''; });

const q = (selector) => document.querySelector(selector);
// the way in: the search, and its row of the assistant
const openChat = () => { q('#search').click(); q('[data-ask]').click(); };
const ask = async (text) => {
  q('.chat-input').value = text;
  q('.chat-form').requestSubmit();
  await settle();
};

test('without the chat on the API the search does not offer it', async () => {
  installApi({ 'GET /chat/status': { available: false } });
  await mountChat({ id: 1 });
  assert.equal(q('#chat-root'), null);
  q('#search').click();
  assert.equal(q('[data-ask]'), null);
});

test('a failing status request leaves the page alone', async () => {
  installApi({ 'GET /chat/status': () => json({ detail: 'x' }, 500) });
  await mountChat({ id: 1 });
  assert.equal(q('#chat-root'), null);
});

test('the search opens the panel with the suggestions and Escape closes it', async () => {
  installApi({ 'GET /chat/status': { available: true } });
  await mountChat({ id: 1 });
  assert.ok(q('.chat-panel').hidden);
  openChat();
  assert.equal(q('.search-panel'), null);
  assert.equal(q('.chat-panel').hidden, false);
  assert.ok(q('.chat-chip'));
  document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }));
  assert.ok(q('.chat-panel').hidden);
  assert.equal(document.activeElement, q('#search'));
});

test('a question goes to the API with the history and the answer is shown, escaped', async () => {
  const calls = installApi({
    'GET /chat/status': { available: true },
    'POST /chat': ({ body }) => ({ answer: body.history.length ? 'Segunda' : '**Ana** va <b>primera</b>', in_scope: true }),
  });
  await mountChat({ id: 1 });
  openChat();
  await ask('¿Quién gana?');
  assert.equal(q('.chat-me').textContent, '¿Quién gana?');
  assert.equal(q('.chat-bot strong').textContent, 'Ana');
  assert.equal(q('.chat-bot b'), null); // the model's markup is text
  assert.equal(q('.chat-bot').textContent, 'Ana va <b>primera</b>');
  await ask('¿Y luego?');
  const posts = calls.filter((c) => c.method === 'POST');
  assert.deepEqual(posts[1].body.history.map((t) => t.role), ['user', 'assistant']);
});

test('a failed question shows the error and is not sent again as history', async () => {
  let fail = true;
  const calls = installApi({
    'GET /chat/status': { available: true },
    'POST /chat': () => (fail ? json({ detail: 'El asistente no ha podido responder' }, 502) : { answer: 'Ya', in_scope: true }),
  });
  await mountChat({ id: 1 });
  openChat();
  await ask('hola');
  assert.match(q('.chat-error').textContent, /^El asistente no ha podido responder/);
  fail = false;
  await ask('otra vez');
  assert.deepEqual(calls.filter((c) => c.method === 'POST')[1].body.history, []);
});

test('three suggestions are offered, and a new conversation offers others', async () => {
  installApi({ 'GET /chat/status': { available: true }, 'POST /chat': { answer: 'ok', in_scope: true } });
  await mountChat({ id: 1 });
  openChat();
  const first = text('.chat-chip');
  assert.equal(first.length, 3);
  assert.equal(new Set(first).size, 3);
  // a conversation started: the chips are gone; reset and they come back, chosen again
  q('.chat-chip').click();
  await settle();
  assert.equal(document.querySelectorAll('.chat-chip').length, 0);
  const seen = new Set(first);
  for (let i = 0; i < 20; i++) {
    q('[data-reset]')?.click();
    text('.chat-chip').forEach((question) => seen.add(question));
    q('.chat-chip').click();
    await settle();
  }
  assert.ok(seen.size > 3, 'each new conversation offers its own questions');
});

test('a suggestion asks it, and the new conversation button empties the chat', async () => {
  installApi({ 'GET /chat/status': { available: true }, 'POST /chat': { answer: 'ok', in_scope: true } });
  await mountChat({ id: 1 });
  openChat();
  q('.chat-chip').click();
  await settle();
  assert.equal(document.querySelectorAll('.chat-msg').length, 2);
  q('[data-reset]').click();
  assert.equal(document.querySelectorAll('.chat-msg').length, 0);
  assert.ok(q('.chat-chip'));
});

test('the story closes it, and logging out takes it away with its conversation', async () => {
  installApi({ 'GET /chat/status': { available: true }, 'POST /chat': { answer: 'ok', in_scope: true } });
  await mountChat({ id: 1 });
  openChat();
  await ask('hola');
  window.location.hash = '#/story';
  window.dispatchEvent(new window.HashChangeEvent('hashchange'));
  assert.ok(q('.chat-panel').hidden);
  unmountChat();
  assert.equal(q('#chat-root'), null);
  assert.equal(sessionStorage.getItem('lv-chat'), null);
  q('#search').click();
  assert.equal(q('[data-ask]'), null);
});

test('what is typed in the search is asked at once', async () => {
  const calls = installApi({ 'GET /chat/status': { available: true }, 'POST /chat': { answer: 'Ana', in_scope: true } });
  await mountChat({ id: 1 });
  q('#search').click();
  q('#searchInput').value = '¿quién va primero?';
  q('#searchInput').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await settle();
  assert.equal(q('.search-panel'), null);
  assert.deepEqual(calls.find((c) => c.method === 'POST').body, { message: '¿quién va primero?', history: [] });
  assert.equal(q('.chat-bot').textContent, 'Ana');
});

test('a question that failed is asked again with Reintentar, once in the conversation', async () => {
  let fail = true;
  const calls = installApi({
    'GET /chat/status': { available: true },
    'POST /chat': () => (fail ? json({ detail: 'Ha tardado demasiado' }, 504) : { answer: 'Ya', in_scope: true }),
  });
  await mountChat({ id: 1 });
  openChat();
  await ask('hola');
  fail = false;
  q('[data-retry]').click();
  await settle();
  assert.deepEqual(text('.chat-msg'), ['hola', 'Ya']);
  assert.deepEqual(calls.filter((c) => c.method === 'POST').map((c) => c.body), [{ message: 'hola', history: [] }, { message: 'hola', history: [] }]);
});

test('a reload keeps the conversation, for the same player only', async () => {
  installApi({ 'GET /chat/status': { available: true }, 'POST /chat': { answer: 'ok', in_scope: true } });
  await mountChat({ id: 1 });
  openChat();
  await ask('hola');
  const kept = sessionStorage.getItem('lv-chat');
  unmountChat();
  sessionStorage.setItem('lv-chat', kept); // what the tab has after a reload
  await mountChat({ id: 1 });
  q('#search').click();
  assert.match(q('[data-ask]').textContent, /Seguir la conversación/);
  q('[data-ask]').click();
  assert.deepEqual(text('.chat-msg'), ['hola', 'ok']);
  unmountChat();
  sessionStorage.setItem('lv-chat', kept);
  await mountChat({ id: 2 });
  assert.equal(document.querySelectorAll('.chat-msg').length, 0);
});

test('when the admin has switched the chat off the question says so, with nothing to retry, and the assistant goes when it is closed', async () => {
  installApi({ 'GET /chat/status': { available: true }, 'POST /chat': () => json({ detail: 'El chat no está disponible ahora mismo' }, 503) });
  await mountChat({ id: 1 });
  openChat();
  await ask('hola');
  assert.equal(q('.chat-error').textContent, 'El chat no está disponible ahora mismo');
  assert.ok(q('#chat-root'));
  q('[data-close]').click();
  assert.equal(q('#chat-root'), null);
});

// A phone's keyboard shrinks the visual viewport and the browser scrolls the page: the panel follows the visual viewport
function fakeViewport(height, offsetTop = 0) {
  const viewport = new window.EventTarget();
  Object.assign(viewport, { height, offsetTop });
  window.visualViewport = viewport;
  return viewport;
}
const root = () => document.getElementById('chat-root');

test('on a phone the open panel takes the position and the height of the visual viewport and follows the keyboard', async () => {
  const viewport = fakeViewport(800);
  installApi({ 'GET /chat/status': { available: true }, 'POST /chat': { answer: 'ok', in_scope: true } });
  await mountChat({ id: 1 });
  assert.equal(root().style.getPropertyValue('--chat-height'), ''); // closed: nothing to follow
  openChat();
  assert.equal(root().style.getPropertyValue('--chat-height'), '800px');
  assert.equal(root().style.getPropertyValue('--chat-top'), '0px');
  assert.ok(document.body.classList.contains('chat-open'));
  // the keyboard opens: the visual viewport is shorter and the browser has scrolled the page under it
  Object.assign(viewport, { height: 420, offsetTop: 133.4 });
  viewport.dispatchEvent(new window.Event('resize'));
  assert.equal(root().style.getPropertyValue('--chat-height'), '420px');
  assert.equal(root().style.getPropertyValue('--chat-top'), '133px');
  Object.assign(viewport, { offsetTop: 0 });
  viewport.dispatchEvent(new window.Event('scroll'));
  assert.equal(root().style.getPropertyValue('--chat-top'), '0px');
  // a re-render (an answer arrives) must not lose it: it lives on the container, which is not replaced
  await ask('hola');
  assert.equal(root().style.getPropertyValue('--chat-height'), '420px');
});

test('closing the panel stops following the viewport and lets the page scroll again', async () => {
  const viewport = fakeViewport(700);
  installApi({ 'GET /chat/status': { available: true } });
  await mountChat({ id: 1 });
  openChat();
  q('[data-close]').click();
  assert.equal(root().style.getPropertyValue('--chat-height'), '');
  assert.equal(document.body.classList.contains('chat-open'), false);
  viewport.height = 300;
  viewport.dispatchEvent(new window.Event('resize'));
  assert.equal(root().style.getPropertyValue('--chat-height'), '');
});

test('a browser without a visual viewport still opens and closes the chat', async () => {
  delete window.visualViewport;
  installApi({ 'GET /chat/status': { available: true } });
  await mountChat({ id: 1 });
  openChat();
  assert.equal(q('.chat-panel').hidden, false);
  assert.equal(root().style.getPropertyValue('--chat-height'), '');
  q('[data-close]').click();
  assert.equal(q('.chat-panel').hidden, true);
});

test('logging out while it is open leaves the page scrollable', async () => {
  fakeViewport(700);
  installApi({ 'GET /chat/status': { available: true } });
  await mountChat({ id: 1 });
  openChat();
  unmountChat();
  assert.equal(document.body.classList.contains('chat-open'), false);
});

test('the answer is drawn with its italics, bold, code and lists, and its markup stays text', async () => {
  installApi({
    'GET /chat/status': { available: true },
    'POST /chat': { answer: 'Tienes *Zelda* y **GTA** (`id`).\n1. Uno\n2. Dos\n- <b>x</b>\n# Título', in_scope: true },
  });
  await mountChat({ id: 1 });
  openChat();
  await ask('hola');
  const bot = q('.chat-bot');
  assert.equal(bot.querySelector('em').textContent, 'Zelda');
  assert.equal(bot.querySelector('p strong').textContent, 'GTA');
  assert.equal(bot.querySelector('code').textContent, 'id');
  assert.deepEqual(text('ol li', bot), ['Uno', 'Dos']);
  assert.deepEqual(text('ul li', bot), ['<b>x</b>']);
  assert.equal(bot.querySelector('b'), null);
  assert.equal(bot.querySelectorAll('p strong').length, 2); // the bold word and the heading
  assert.doesNotMatch(bot.textContent, /\*|`|#/);
});

// The dots of the typing indicator are children of a `.chat-bot` bubble like the paragraphs of an answer: a rule for the spacing between
// the blocks of an answer once put 6 px above the second and the third dot, and the first one looked higher than the others
test('the three dots of the typing indicator sit on the same line whatever the rules for the blocks of an answer', async () => {
  const { readFileSync } = await import('node:fs');
  const style = document.createElement('style');
  style.textContent = readFileSync(new URL('../css/chat.css', import.meta.url), 'utf8');
  document.head.append(style);
  installApi({ 'GET /chat/status': { available: true }, 'POST /chat': () => new Promise(() => {}) });
  await mountChat({ id: 1 });
  openChat();
  q('.chat-chip').click(); // the answer never arrives: the indicator stays
  await settle();
  const dots = [...document.querySelectorAll('.chat-typing span')];
  assert.equal(dots.length, 3);
  for (const dot of dots) assert.equal(parseFloat(window.getComputedStyle(dot).marginTop || '0'), 0, `margin-top ${window.getComputedStyle(dot).marginTop}`);
  style.remove();
});

test('an answer leads to what it names; on a phone following a link closes the panel, and a reload keeps the links', async () => {
  const links = [{ kind: 'player', id: '2', label: '<b>Ana</b>', season: null }, { kind: 'page', id: 'season', label: null, season: 2026 }];
  installApi({ 'GET /chat/status': { available: true }, 'POST /chat': { answer: 'Ana', in_scope: true, links } });
  await mountChat({ id: 1 });
  openChat();
  await ask('¿quién?');
  assert.deepEqual(text('.chat-link'), ['<b>Ana</b>', 'Temporada 2026']);
  assert.equal(q('.chat-link').getAttribute('href'), '#/player/2');
  assert.deepEqual(JSON.parse(sessionStorage.getItem('lv-chat')).turns[1].links, links);
  q('.chat-link').click();
  assert.equal(q('.chat-panel').hidden, false); // a wide screen: the page is beside it
  window.matchMedia = (query) => ({ matches: query.includes('max-width') });
  q('.chat-link').click();
  assert.ok(q('.chat-panel').hidden);
  delete window.matchMedia;
});

test('opened on the page of a game it offers questions about that game', async () => {
  const { setPageSubject } = await import('../js/lib/page-subject.js');
  installApi({ 'GET /chat/status': { available: true } });
  await mountChat({ id: 1 });
  window.location.hash = '#/game/hades';
  setPageSubject('Hades');
  openChat();
  assert.ok(text('.chat-chip').every((question) => question.includes('Hades')));
  q('[data-close]').click();
  window.location.hash = '#/games';
  openChat();
  assert.ok(text('.chat-chip').every((question) => !question.includes('Hades')));
});
