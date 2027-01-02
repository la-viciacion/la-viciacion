// Games page (#/games): the whole catalog, with search, filters and order, as the way into each game's page.
// GET /games/catalog (derived, nothing stored); a game can also be added from RAWG here.
import { api } from '../../lib/api.js';
import { formatDate, formatDuration, formatRelative } from '../../lib/format.js';
import { html, mount } from '../../lib/html.js';
import { gameHref } from '../../lib/links.js';
import { iconPlus } from '../../ui/icons.js';
import { scoreBadge } from '../../ui/score-badge.js';
import { openAddGame } from '../home/game-picker.js';

export const active = null; // it belongs to no item of the top bar

const PAGE = 24;
const SEARCH_DELAY = 300;

export const SORTS = [
  ['activity', 'Actividad reciente'],
  ['played', 'Más jugados'],
  ['rated', 'Mejor valorados'],
  ['players', 'Más jugadores'],
  ['release', 'Fecha de salida'],
  ['name', 'Nombre'],
];

// The toggle filters: [API key, label]
const TOGGLES = [
  ['playing', 'Jugándose ahora'],
  ['with_players', 'Con jugadores'],
  ['early_access', 'En early access'],
  ['completed', 'Completados por mí'],
  ['rated', 'Puntuados por mí'],
];

// The toggles that are on screen, next to the sort; the rest of TOGGLES stays hidden (a row of five would crowd a phone)
const SHOWN_TOGGLES = ['early_access'];
const toggleButton = ([key, label]) => html`<button type="button" class="gc-toggle" data-toggle="${key}" aria-pressed="false">${label}</button>`;

let main;
let items = [];
let total = 0;
let genres = [];
let timer = null;
let latest = 0; // an answer to an older request must not replace a newer one
const NO_FILTERS = { q: '', genre: '', library: '', sort: 'activity', playing: false, with_players: false, early_access: false, completed: false, rated: false };
const filters = { ...NO_FILTERS };

/** The query string of the API for some filters (only what is set). */
export function catalogQuery(f, offset = 0) {
  const params = new URLSearchParams({ limit: String(PAGE), offset: String(offset), sort: f.sort });
  for (const key of ['q', 'genre', 'library']) if (f[key]) params.set(key, f[key]);
  for (const [key] of TOGGLES) if (f[key]) params.set(key, 'true');
  return params.toString();
}

const card = (g) => html`
  <a class="gc-card" href="${gameHref(g.id)}">
    ${g.image_url
      ? html`<img src="${g.image_url}" alt="" class="gc-cover" loading="lazy" />`
      : html`<div class="gc-cover gc-cover-placeholder" aria-hidden="true">🎮</div>`}
    <div class="gc-body">
      <div class="gc-name">${g.name}</div>
      <div class="gc-tags">
        ${g.playing_now ? html`<span class="pf-tag live">Jugándose</span>` : ''}
        ${g.is_dlc ? html`<span class="pf-tag dlc">DLC</span>` : ''}
        ${g.early_access ? html`<span class="pf-tag early" title="En early access desde ${formatDate(g.early_access_date)}">Early access</span>` : ''}
        ${g.have ? html`<span class="pf-tag done">En tu biblioteca</span>` : ''}
        ${g.wished ? html`<span class="pf-tag wish">En tu lista</span>` : ''}
        ${g.genres.slice(0, 2).map((genre) => html`<span class="pf-tag muted">${genre}</span>`)}
      </div>
    </div>
    <div class="gc-meta">
      <span>${g.players === 1 ? '1 jugador' : `${g.players} jugadores`}${g.played_seconds ? ` · ${formatDuration(g.played_seconds)}` : ''}${g.last_played ? ` · ${formatRelative(g.last_played)}` : ''}</span>
      ${g.score_mean == null ? '' : html`<span class="gc-score" title="Nota media del grupo (${g.score_count})">${scoreBadge(Math.round(g.score_mean))}</span>`}
    </div>
  </a>`;

function drawResults() {
  const remaining = total - items.length;
  mount(main.querySelector('#gcResults'), items.length
    ? html`<div class="gc-grid">${items.map(card)}</div>
        ${remaining > 0 ? html`<button class="pf-btn" type="button" id="gcMore">Mostrar más (${remaining})</button>` : ''}`
    : html`<div class="pf-empty">Ningún juego coincide con estos filtros.</div>`);
  main.querySelector('#gcMore')?.addEventListener('click', loadMore);
  main.querySelector('#gcCount').textContent = total === 1 ? '1 juego' : `${total} juegos`;
}

async function load() {
  const mine = ++latest;
  try {
    const page = await api(`/games/catalog?${catalogQuery(filters)}`);
    if (!page || mine !== latest) return;
    ({ items, total } = page);
    if (!genres.length) {
      genres = page.genres;
      mount(main.querySelector('#gcGenre'), html`<option value="">Todos los géneros</option>${genres.map((g) => html`<option value="${g}">${g}</option>`)}`);
      main.querySelector('#gcGenre').value = filters.genre;
    }
    drawResults();
  } catch (err) {
    mount(main.querySelector('#gcResults'), html`<div class="pf-empty">Error cargando los juegos: ${err.message}</div>`);
  }
}

async function loadMore() {
  const mine = latest; // a change of filters meanwhile makes this page belong to the old list
  const page = await api(`/games/catalog?${catalogQuery(filters, items.length)}`);
  if (!page || mine !== latest) return;
  items = items.concat(page.items);
  total = page.total;
  drawResults();
}

// Leaving for a game's page: what is on screen goes with this entry of the history, so "back" finds it again.
const remember = () => window.history.replaceState({ ...window.history.state, games: { filters: { ...filters }, count: items.length } }, '');

// The controls say what the filters are (they may come from `remember`).
function showFilters() {
  main.querySelector('#gcSearch').value = filters.q;
  main.querySelector('#gcSort').value = filters.sort;
  main.querySelector('#gcLibrary').value = filters.library;
  main.querySelectorAll('[data-toggle]').forEach((button) => button.setAttribute('aria-pressed', String(filters[button.dataset.toggle])));
}

function bind() {
  main.querySelector('#gcResults').addEventListener('click', (e) => { if (e.target.closest('.gc-card')) remember(); });
  const search = main.querySelector('#gcSearch');
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { filters.q = search.value.trim(); load(); }, SEARCH_DELAY);
  });
  const select = (id, key) => main.querySelector(id).addEventListener('change', (e) => { filters[key] = e.target.value; load(); });
  select('#gcSort', 'sort');
  select('#gcGenre', 'genre');
  select('#gcLibrary', 'library');
  const onToggle = (e) => {
    const button = e.target.closest('[data-toggle]');
    if (!button) return;
    const key = button.dataset.toggle;
    filters[key] = !filters[key];
    button.setAttribute('aria-pressed', String(filters[key]));
    load();
  };
  main.querySelector('#gcOptions').addEventListener('click', onToggle);
  main.querySelector('#gcToggles').addEventListener('click', onToggle);
  // a game added here has nobody yet: go to its page, where it can be rated or played
  main.querySelector('#gcAdd').addEventListener('click', () => openAddGame((id) => { location.hash = gameHref(id); }));
}

export async function render(ctx) {
  main = ctx.main;
  clearTimeout(timer);
  genres = [];
  items = [];
  // back from a game: the list as it was left (kept in this entry of the history by `remember`)
  const left = window.history?.state?.games;
  Object.assign(filters, NO_FILTERS, left?.filters);

  mount(main, html`
    <h1 class="pf-title pg-title">Juegos</h1>
    <div class="gc-toolbar">
      <input class="adm-input gc-search" id="gcSearch" type="search" placeholder="Buscar un juego…" autocomplete="off" aria-label="Buscar un juego" />
      <button class="pf-btn primary" type="button" id="gcAdd">${iconPlus()} Añadir juego</button>
    </div>
    <div class="gc-toolbar" id="gcOptions">
      <select class="adm-input" id="gcSort" aria-label="Ordenar por">${SORTS.map(([value, label]) => html`<option value="${value}">${label}</option>`)}</select>
      ${TOGGLES.filter(([key]) => SHOWN_TOGGLES.includes(key)).map(toggleButton)}
      <select class="adm-input" id="gcGenre" aria-label="Género" hidden><option value="">Todos los géneros</option></select>
      <select class="adm-input" id="gcLibrary" aria-label="Tu biblioteca" hidden>
        <option value="">Toda la base de datos</option><option value="have">Los que tengo</option><option value="not">Los que no tengo</option>
      </select>
    </div>
    <div class="gc-toggles" id="gcToggles" role="group" aria-label="Filtros" hidden>
      ${TOGGLES.filter(([key]) => !SHOWN_TOGGLES.includes(key)).map(toggleButton)}
    </div>
    <div class="pf-sub gc-count" id="gcCount" role="status"></div>
    <div id="gcResults"><div class="loading-spinner">Cargando juegos...</div></div>`);
  bind();
  showFilters();
  await load();
  while (left && items.length < Math.min(left.count, total)) {
    const had = items.length;
    await loadMore();
    if (items.length === had) break; // nothing came: the page was left, or the list is shorter now
  }
}

export function dispose() {
  clearTimeout(timer);
}
