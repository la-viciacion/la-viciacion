// Global search: a panel to reach a page, a player or a game from anywhere. Opened by the magnifier of the top bar,
// the tab of the bottom bar of a phone, or "/" and Ctrl+K. The pages and the players are matched in the browser
// (lib/search.js), the games are asked to the API (GET /games/catalog?q=, derived, nothing stored). It is also the way
// into the assistant (ui/chat.js), which says so with offerAssistant() while it can answer.
import { api } from '../lib/api.js';
import { closeOnBack } from '../lib/close-on-back.js';
import { html, mount } from '../lib/html.js';
import { gameHref } from '../lib/links.js';
import { menuPages } from '../lib/menu.js';
import { isQuestion, matchPages, matchPlayers } from '../lib/search.js';
import { hydratePhotos, playerAvatar } from './avatar.js';
import * as icons from './icons.js';

const DELAY = 250;
const GAMES = 8;

let open = null; // the close function of the panel that is on screen
let user = null;
let shortcut = false;
let players = null; // the group, asked the first time somebody types and kept while the app is open

let assistant = null; // { ask(question), talking() } while the chat can answer

let redraw = null; // draws the open panel again

/** The chat offers itself here while it works for this player; null takes it away. A search already open shows it too. */
export const offerAssistant = (chat) => { assistant = chat; redraw?.(); };

const pageRow = (p) => html`<a class="search-item" href="${p.href}"><span class="search-ico">${icons[p.icon]()}</span><span class="search-name">${p.label}</span></a>`;

const playerRow = (p) => html`
  <a class="search-item" href="#/player/${p.user_id}">${playerAvatar(p)}<span class="search-name">${p.name}</span>${p.playing ? html`<span class="pf-tag live">Jugando</span>` : ''}</a>`;

const gameRow = (g) => html`
  <a class="search-item" href="${gameHref(g.id)}">
    ${g.image_url ? html`<img class="search-cover" src="${g.image_url}" alt="" loading="lazy" />` : html`<span class="search-cover search-cover-empty" aria-hidden="true">🎮</span>`}
    <span class="search-name">${g.name}</span>${g.have ? html`<span class="pf-tag done">En tu biblioteca</span>` : ''}
  </a>`;

const assistantRow = ({ query, talking }) => html`
  <button class="search-item search-ask" type="button" data-ask>
    <span class="search-ico">${icons.iconChat()}</span>
    <span class="search-name">${query ? html`Preguntar: «${query}»` : talking ? 'Seguir la conversación' : 'Preguntar al asistente'}
      ${query ? '' : html`<small>Horas, rankings, logros o cómo funciona la app</small>`}</span>
  </button>`;

const group = (title, rows) => (rows.length ? html`<div class="search-group">${title}</div>${rows}` : '');

/** What the panel shows for `query`: the matching pages, players and games; the pages to go to when it is empty.
 * `chat` ({ talking }) adds the way to ask the assistant: first for a question, else after what was found. */
export function resultsView({ query, pages, found, games, loading, chat = null }) {
  const ask = chat ? group('Asistente', [assistantRow({ query: query.trim(), talking: chat.talking })]) : '';
  if (!query.trim()) return html`${ask}${group('Ir a', pages.map(pageRow))}`;
  const rows = [group('Páginas', found.pages.map(pageRow)), group('Jugadores', found.players.map(playerRow)), group('Juegos', games.map(gameRow))];
  if (found.pages.length || found.players.length || games.length) return isQuestion(query) ? html`${ask}${rows}` : html`${rows}${ask}`;
  if (ask && isQuestion(query)) return ask;
  return html`<div class="search-empty">${loading ? 'Buscando...' : 'No hay nada que coincida.'}</div>${ask}`;
}

function openSearch() {
  if (open) return open();
  const pages = menuPages(user);
  const overlay = document.createElement('div');
  overlay.className = 'search-overlay';
  mount(overlay, html`
    <div class="search-panel" role="dialog" aria-modal="true" aria-label="Buscar">
      <div class="search-bar">
        ${icons.iconSearch()}
        <input id="searchInput" type="search" placeholder="${assistant ? 'Buscar o preguntar algo' : 'Buscar juegos, jugadores o páginas'}" autocomplete="off" enterkeyhint="go" aria-label="Buscar" />
        <button class="menu-close" type="button" data-close aria-label="Cerrar la búsqueda">${icons.iconClose()}</button>
      </div>
      <div class="search-results" id="searchResults" aria-live="polite"></div>
    </div>`);
  const input = overlay.querySelector('#searchInput');
  const box = overlay.querySelector('#searchResults');
  let timer = null;
  let drawn = ''; // the query the list on screen is for
  let settled = null; // the last query whose results are all on screen
  let latest = 0; // an answer to an older query must not replace a newer one

  const draw = (state) => {
    drawn = state.query;
    redraw = () => draw(state);
    mount(box, resultsView({ pages, chat: assistant && { talking: assistant.talking() }, ...state }));
    hydratePhotos(box);
  };
  const showPages = () => draw({ query: '', found: { pages: [], players: [] }, games: [] });
  showPages();

  async function search() {
    const query = input.value.trim();
    const mine = ++latest;
    if (!query) return showPages();
    const found = { pages: matchPages(query, pages), players: [] };
    draw({ query, found, games: [], loading: true });
    const [list, page] = await Promise.all([
      (players ??= api('/group/players').catch(() => { players = null; return []; })),
      api(`/games/catalog?limit=${GAMES}&sort=played&q=${encodeURIComponent(query)}`).catch(() => null),
    ]);
    if (mine !== latest) return;
    found.players = matchPlayers(query, list ?? []);
    draw({ query, found, games: page?.items ?? [] });
    settled = query;
  }

  function ask() {
    const chat = assistant;
    const query = input.value.trim();
    close();
    chat.ask(query);
  }

  function close() {
    if (open !== close) return;
    open = null;
    redraw = null;
    clearTimeout(timer);
    latest++;
    document.removeEventListener('keydown', onKey);
    release();
    overlay.remove();
  }
  function onKey(e) {
    if (e.key === 'Escape') return close();
    if (e.key === 'Enter' && document.activeElement === input) {
      const query = input.value.trim();
      const first = box.querySelector('a.search-item');
      // a question goes to the assistant at once; a name only when nothing was found, never while it is still being looked for
      if (assistant && query && (isQuestion(query) || (!first && settled === query))) { e.preventDefault(); return ask(); }
      if (drawn === query) first?.click(); // typed and entered before the list caught up: not the first of the old one
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const links = [...box.querySelectorAll('.search-item')];
    const at = links.indexOf(document.activeElement);
    const next = e.key === 'ArrowDown' ? at + 1 : at - 1;
    e.preventDefault();
    if (next < 0) input.focus();
    else links[Math.min(next, links.length - 1)]?.focus();
  }

  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, DELAY); });
  overlay.addEventListener('click', (e) => {
    if (e.target.closest('[data-ask]')) return ask();
    if (e.target === overlay || e.target.closest('[data-close]') || e.target.closest('a.search-item')) close();
  });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(overlay);
  input.focus();
  open = close;
  const release = closeOnBack(close);
  return close;
}

const typing = (el) => el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

/** Wires every control marked `data-search` (the magnifier, the tab of the bottom bar) and the shortcuts "/" and Ctrl+K. */
export function mountSearch(root, currentUser) {
  user = currentUser;
  root.querySelectorAll('[data-search]').forEach((el) => el.addEventListener('click', openSearch));
  if (shortcut) return;
  shortcut = true;
  document.addEventListener('keydown', (e) => {
    const slash = e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !typing(document.activeElement);
    const ctrlK = e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey);
    if (!open && user && (slash || ctrlK)) { e.preventDefault(); openSearch(); }
  });
}

/** Closes the search if it is open (a page is leaving, or the session ends). */
export const closeSearch = () => open?.();
