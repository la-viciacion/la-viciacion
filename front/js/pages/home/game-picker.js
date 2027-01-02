// Game picker (own catalogue, or add one found in IGDB or RAWG) shared by two flows:
//   "Nuevo timer": pick a game -> pick a platform -> start the timer
//   "Sesión manual": pick a game -> fill the session form (see sessions.js)
// Before anything is typed it offers the latest games of the player, which a timer starts with one press.
// Each step is a modal; the picker hands the chosen game to `onPick(id, name)`.
import { api, jsonRequest } from '../../lib/api.js';
import { formatRelative } from '../../lib/format.js';
import { html, mount } from '../../lib/html.js';
import { platformList, platformName } from '../../lib/platforms.js';
import { iconPencil, iconPlus } from '../../ui/icons.js';
import { closeAllModals, modalHeader, openModal } from '../../ui/modal.js';
import { startTimer } from './timer.js';

let userId = null;
let searchTimer = null;
let searchCount = 0; // only the answer to the latest search may be drawn: an older one can arrive after it

export const initGamePicker = (id) => { userId = id; };

const hint = (text) => html`<div class="modal-hint">${text}</div>`;
const thumb = (url) => (url
  ? html`<img src="${url}" alt="" class="modal-result-thumb" />`
  : html`<div class="modal-result-thumb-placeholder">🎮</div>`);

// Every step replaces the previous modal; the pending search dies with it.
function openStep(content) {
  closeAllModals();
  return openModal(content, { onClose: () => clearTimeout(searchTimer) });
}

// Debounced search box: calls search(query, isLatest) 250ms after typing stops; isLatest() turns false once
// another search starts.
function bindSearch(modal, inputId, search, delay = 250) {
  const input = modal.el.querySelector(`#${inputId}`);
  let pending; // the request of the search in flight: a newer one makes its answer useless
  input.addEventListener('input', () => {
    clearTimeout(searchTimer);
    const query = input.value.trim();
    searchTimer = setTimeout(() => {
      const mine = ++searchCount;
      pending?.abort();
      pending = new AbortController();
      search(query, () => mine === searchCount, pending.signal);
    }, delay);
  });
  return input;
}

// ── Step 1: choose a game from the user's catalogue ─────────
const RECENT = 6;

/** `onRecent(group)` is told when one of the latest games is pressed (a row of the grouped history); `onPick` by default. `onManual` adds the way to
 * a session by hand, for who opens the picker where there is no button of its own. */
export function openGamePicker(onPick, { onRecent = (group) => onPick(group.game_id, group.game_name), recentHint = 'Tus últimos juegos, o busca otro', onManual = null } = {}) {
  const modal = openStep(html`
    ${modalHeader('Elegir juego')}
    <input type="text" id="gamePickerSearch" class="modal-search-input" placeholder="Buscar en tu catálogo..." autocomplete="off" />
    <div class="modal-results-list" id="gamePickerResults">${hint('Escribe para buscar un juego')}</div>
    <div class="modal-footer">
      <button class="btn-modal-secondary" id="modalAddGameBtn">${iconPlus()} ¿No está? Añadir nuevo juego</button>
      ${onManual ? html`<button class="btn-modal-secondary" id="modalManualBtn">${iconPencil(16)} Ya he jugado: sesión manual</button>` : ''}
    </div>`);
  modal.el.querySelector('#modalManualBtn')?.addEventListener('click', () => onManual());
  modal.el.querySelector('#modalAddGameBtn').addEventListener('click', () => openAddGame(onPick));
  const input = bindSearch(modal, 'gamePickerSearch', (query, isLatest) => (query || !recent.length
    ? searchCatalogue(modal, query, onPick, isLatest)
    : drawRecent(modal, recent, recentHint, onRecent)));
  let recent = [];
  // the keyboard of a phone would cover the latest games: there the field waits to be pressed
  if (!globalThis.matchMedia?.('(pointer: coarse)').matches) input.focus();
  api(`/timers/history/${userId}/grouped?limit=${RECENT}&offset=0&sessions_per_game=1`).then((page) => {
    recent = page?.groups ?? [];
    if (recent.length && modal.el.isConnected && !input.value.trim()) drawRecent(modal, recent, recentHint, onRecent);
  }).catch(() => {}); // the search works without them
}

function drawRecent(modal, recent, recentHint, onRecent) {
  const results = modal.el.querySelector('#gamePickerResults');
  mount(results, html`${hint(recentHint)}${recent.map((group, i) => html`
    <button class="modal-result-row" data-recent="${i}">
      ${thumb(group.image_url)}
      <span class="modal-result-name">${group.game_name || group.game_id}
        <span class="modal-result-sub">${group.platform ? `${platformName(group.platform)} · ` : ''}${formatRelative(group.last_played)}</span></span>
    </button>`)}`);
  results.onclick = (e) => {
    const row = e.target.closest('[data-recent]');
    if (!row) return;
    closeAllModals();
    onRecent(recent[Number(row.dataset.recent)]);
  };
}

/** "Nuevo timer": pick a game, then its platform, then start. One of the latest games starts at once, where it was last played. */
export const startTimerFlow = ({ onManual = null } = {}) => openGamePicker(chooseTimerPlatform, {
  onManual,
  onRecent: (group) => (group.platform ? startTimer(group.game_id, group.platform) : chooseTimerPlatform(group.game_id, group.game_name)),
  recentHint: 'Pulsa uno de tus últimos juegos para empezar ya, o busca otro',
});

async function searchCatalogue(modal, query, onPick, isLatest = () => true) {
  const results = modal.el.querySelector('#gamePickerResults');
  if (query.length < 2) return mount(results, hint('Escribe al menos 2 caracteres'));
  mount(results, hint('Buscando...'));
  try {
    const games = await api(`/games/?name=${encodeURIComponent(query)}`);
    if (!results.isConnected || !isLatest()) return; // modal closed, or a newer search, while awaiting
    if (!games?.length) return mount(results, hint('Sin resultados en tu catálogo'));
    mount(results, html`${games.map((g) => html`
      <button class="modal-result-row" data-game-id="${g.id}">
        ${thumb(g.image_url)}<span class="modal-result-name">${g.name}</span>
      </button>`)}`);
    results.onclick = (e) => {
      const row = e.target.closest('.modal-result-row');
      if (!row) return;
      const game = games.find((g) => String(g.id) === row.dataset.gameId);
      closeAllModals();
      onPick(row.dataset.gameId, game?.name);
    };
  } catch (err) {
    if (results.isConnected && isLatest()) mount(results, hint(`Error buscando: ${err.message}`));
  }
}

// ── Step 1b: add a game from IGDB or RAWG ───────────────────────────
export function openAddGame(onPick) {
  const modal = openStep(html`
    ${modalHeader('Añadir juego nuevo')}
    <input type="text" id="addGameSearch" class="modal-search-input" placeholder="Buscar un juego..." autocomplete="off" />
    <div class="modal-results-list" id="addGameResults">${hint('Escribe el nombre del juego')}</div>
    <div class="modal-footer">
      <button class="btn-modal-secondary" id="manualGameBtn">${iconPlus()} ¿No aparece? Crearlo a mano</button>
    </div>`);
  const input = modal.el.querySelector('#addGameSearch');
  modal.el.querySelector('#manualGameBtn').addEventListener('click', () => openManualGame(onPick, input.value.trim()));
  bindSearch(modal, 'addGameSearch', (query, isLatest, signal) => searchGames(modal, query, onPick, isLatest, signal), 300).focus();
}

// ── Step 1c: create a game neither source has ───────────────
// Only the name is required (it is all a session needs); the rest can be edited later from the admin panel.
// It can be marked as a DLC, optionally saying which catalogue game it belongs to.
function openManualGame(onPick, name = '') {
  const modal = openStep(html`
    ${modalHeader('Crear juego a mano')}
    <form class="sess-form" novalidate>
      <label>Nombre <input class="sess-input" name="game" value="${name}" maxlength="255" autocomplete="off" required /></label>
      <label>Lanzamiento (opcional) <input class="sess-input" type="date" name="release_date" /></label>
      <label>Desarrolladora (opcional) <input class="sess-input" name="dev" maxlength="255" autocomplete="off" /></label>
      <label class="sess-check"><input type="checkbox" name="is_dlc" /> Es un DLC o una expansión</label>
      <div class="dlc-base" hidden>
        <input class="sess-input" id="dlcBaseSearch" placeholder="Juego base (opcional): buscar en el catálogo..." autocomplete="off" />
        <div class="dlc-base-chosen"></div>
        <div class="modal-results-list dlc-base-results"></div>
      </div>
      <div class="sess-hint">Quedará disponible para todos. Comprueba antes que el juego no esté ya en el catálogo.</div>
      <div class="sess-error" role="alert"></div>
      <div class="sess-actions">
        <span class="sess-spacer"></span>
        <button type="button" class="sess-btn" data-back>Volver</button>
        <button type="submit" class="sess-btn primary">Crear juego</button>
      </div>
    </form>`);
  const form = modal.el.querySelector('form');
  const error = form.querySelector('.sess-error');
  form.querySelector('[data-back]').addEventListener('click', () => openAddGame(onPick));
  const base = bindBaseGame(modal, form);
  form.elements.game.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const typed = form.elements.game.value.trim();
    if (!typed) { error.textContent = 'Escribe el nombre del juego'; return; }
    error.textContent = '';
    try {
      const dlc = form.elements.is_dlc.checked;
      const game = await api('/games/', jsonRequest('POST', {
        name: typed,
        release_date: form.elements.release_date.value || null,
        dev: form.elements.dev.value.trim() || null,
        ...(dlc ? { is_dlc: true, parent_game_id: base.chosen()?.id ?? null } : {}),
      }));
      closeAllModals();
      onPick(game.id, game.name);
    } catch (err) {
      if (form.isConnected) error.textContent = `Error: ${err.message}`;
    }
  });
}

// The "DLC" part of the manual form: the box shows when the check is on; the base game is looked up in the catalogue,
// picked from the results and can be taken off again. `chosen()` is the picked game, or null.
function bindBaseGame(modal, form) {
  const box = form.querySelector('.dlc-base');
  const chosenLine = box.querySelector('.dlc-base-chosen');
  const results = box.querySelector('.dlc-base-results');
  let chosen = null;
  const draw = () => {
    mount(chosenLine, chosen
      ? html`<span class="pf-tag dlc">Juego base: ${chosen.name}</span> <button type="button" class="sess-btn" data-clear>Quitar</button>`
      : html``);
  };
  form.elements.is_dlc.addEventListener('change', () => { box.hidden = !form.elements.is_dlc.checked; });
  chosenLine.addEventListener('click', (e) => {
    if (e.target.closest('[data-clear]')) { chosen = null; draw(); }
  });
  bindSearch(modal, 'dlcBaseSearch', async (query, isLatest) => {
    if (query.length < 2) return mount(results, html``);
    try {
      const games = await api(`/games/?name=${encodeURIComponent(query)}`);
      if (!results.isConnected || !isLatest()) return;
      mount(results, games?.length
        ? html`${games.map((g) => html`<button type="button" class="modal-result-row" data-game-id="${g.id}">${thumb(g.image_url)}<span class="modal-result-name">${g.name}</span></button>`)}`
        : hint('Sin resultados en tu catálogo'));
      results.onclick = (e) => {
        const row = e.target.closest('.modal-result-row');
        if (!row) return;
        chosen = games.find((g) => String(g.id) === row.dataset.gameId);
        mount(results, html``);
        modal.el.querySelector('#dlcBaseSearch').value = '';
        draw();
      };
    } catch (err) {
      if (results.isConnected && isLatest()) mount(results, hint(`Error buscando: ${err.message}`));
    }
  });
  return { chosen: () => chosen };
}

async function searchGames(modal, query, onPick, isLatest = () => true, signal) {
  const results = modal.el.querySelector('#addGameResults');
  if (query.length < 2) return mount(results, hint('Escribe al menos 2 caracteres'));
  mount(results, hint('Buscando...'));
  try {
    const candidates = await api(`/games/search?query=${encodeURIComponent(query)}`, { signal });
    if (!results.isConnected || !isLatest()) return;
    if (!candidates?.length) return mount(results, hint('Sin resultados'));
    const showList = () => {
      mount(results, html`${candidates.map((c, i) => html`
        <button class="modal-result-row" data-index="${i}">
          ${thumb(c.image_url)}
          <span class="modal-result-name">
            ${c.name}${c.released ? html` <span class="modal-result-year">(${c.released.slice(0, 4)})</span>` : ''}
            ${c.exists_in_db ? html`<span class="modal-result-badge">Ya en tu catálogo</span>` : ''}
          </span>
        </button>`)}`);
      results.onclick = (e) => {
        const row = e.target.closest('.modal-result-row');
        if (row) pickCandidate(results, candidates[Number(row.dataset.index)], onPick, showList);
      };
    };
    showList();
  } catch (err) {
    if (results.isConnected && isLatest()) mount(results, hint(`Error buscando: ${err.message}`));
  }
}

// A game that is already in the catalogue is used at once; a fresh one from RAWG is only created after a confirmation.
async function pickCandidate(results, candidate, onPick, back) {
  if (candidate.exists_in_db && candidate.db_game_id) {
    closeAllModals();
    return onPick(candidate.db_game_id, candidate.name);
  }
  mount(results, html`
    <div class="modal-confirm">
      ${thumb(candidate.image_url)}
      <div class="modal-confirm-text">
        <strong>${candidate.name}${candidate.released ? ` (${candidate.released.slice(0, 4)})` : ''}</strong>
        <span>Este juego no está en tu catálogo. ¿Añadirlo? Quedará disponible para todos.</span>
        <span class="modal-dlc-note" role="status"></span>
      </div>
      <div class="sess-actions">
        <button type="button" class="sess-btn" data-back>Volver</button>
        <button type="button" class="sess-btn primary" data-confirm>Añadir juego</button>
      </div>
    </div>`);
  results.onclick = (e) => {
    if (e.target.closest('[data-back]')) back();
    else if (e.target.closest('[data-confirm]')) addCandidateGame(results, candidate, onPick);
  };
  showDlcNote(results, candidate);
}

// RAWG's search does not say which results are DLCs; the base game is asked for the one about to be added. It only
// informs: failing or not answering leaves the confirmation as it is.
async function showDlcNote(results, candidate) {
  const path = candidate.igdb_id ? `/games/igdb-parent/${candidate.igdb_id}` : candidate.rawg_id ? `/games/rawg-parent/${candidate.rawg_id}` : null;
  if (!path) return;
  try {
    const parent = await api(path);
    const note = results.querySelector('.modal-dlc-note');
    if (!parent || !note) return; // a game of its own, or the confirmation was left meanwhile
    note.textContent = parent.exists_in_db
      ? `Es un DLC o expansión de «${parent.name}», que ya está en el catálogo.`
      : `Es un DLC o expansión de «${parent.name}», que se añadirá también al catálogo.`;
  } catch (err) {
    console.error('Error fetching the base game:', err);
  }
}

async function addCandidateGame(results, candidate, onPick) {
  try {
    mount(results, hint('Añadiendo juego...'));
    const game = await api('/games/', jsonRequest('POST', {
      name: candidate.name,
      rawg_id: candidate.rawg_id,
      ...(candidate.igdb_id ? { igdb_id: candidate.igdb_id } : {}),
      release_date: candidate.released || null,
      image_url: candidate.image_url || null,
      genres: (candidate.genres || []).join(','),
      slug: candidate.slug || null,
      ...(candidate.dev ? { dev: candidate.dev } : {}),
    }));
    closeAllModals();
    onPick(game.id, game.name);
  } catch (err) {
    if (results.isConnected) mount(results, hint(`Error: ${err.message}`));
  }
}

// ── Step 2: platform ────────────────────────────────────────
// Never played -> ask the platform; played before -> same platform or another one.
async function chooseTimerPlatform(gameId, gameName) {
  let info = { has_history: false, platforms: [] };
  try {
    info = (await api(`/timers/history/${userId}/platforms/${encodeURIComponent(gameId)}`)) || info;
  } catch (err) {
    console.error('Error fetching game platforms:', err);
  }
  openPlatformStep(gameId, gameName, info.platforms, false, info.has_history);
}

function platformRow(id, badge) {
  return html`
    <button class="modal-result-row" data-platform="${id}">
      <span class="modal-result-name">${platformName(id)}${badge ? html` <span class="modal-result-badge">${badge}</span>` : ''}</span>
    </button>`;
}

export function openPlatformStep(gameId, gameName, used, forceAll = false, hasHistory = used.length > 0) {
  const showAll = forceAll || used.length === 0; // no known platform to offer as "same"
  let content;

  if (showAll) {
    const message = forceAll
      ? 'Elige la nueva plataforma'
      : hasHistory
        ? 'Ya has jugado a este juego, pero no consta la plataforma. ¿En cuál juegas?'
        : 'Este juego es nuevo para ti. ¿En qué plataforma juegas?';
    const rows = platformList().map((p) => platformRow(p.id, used.includes(p.id) ? 'Ya usada' : ''));
    content = html`${hint(message)}<div class="modal-results-list">${rows.length ? rows : hint('No hay plataformas disponibles')}</div>`;
  } else {
    content = html`
      ${hint('Ya has jugado a este juego. ¿En qué plataforma?')}
      <div class="modal-results-list">${used.map((id, i) => platformRow(id, i === 0 ? 'Misma que la última vez' : ''))}</div>
      <div class="modal-footer">
        <button class="btn-modal-secondary" id="otherPlatformBtn">${iconPlus()} Otra plataforma</button>
      </div>`;
  }

  const modal = openStep(html`${modalHeader(gameName || 'Plataforma')}${content}`);
  modal.el.querySelectorAll('[data-platform]').forEach((btn) => btn.addEventListener('click', () => {
    closeAllModals();
    startTimer(gameId, btn.dataset.platform);
  }));
  modal.el.querySelector('#otherPlatformBtn')?.addEventListener('click', () => openPlatformStep(gameId, gameName, used, true, hasHistory));
}
