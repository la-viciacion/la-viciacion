// The games of a player's library, as a list of rows with their buttons. Two lists of the profile use it:
//   - Resumen: the games of the season on screen (every season for the total), most recently played first
//   - Mis juegos (`filterable`): every game of every season, with filters and the random rating
// What a row offers:
//   - a pending game of the current season can be marked as completed
//   - any game can be rated (1-100, one rating per game, shown on every entry of it), also right
//     after completing it
//   - a completed game of the current season lets you change the completion date or unmark it;
//     once its season is closed (the one that has just ended, on 5 January) the completion is frozen
//   - a pending game of the current season can be given up (and taken back) with the "Abandonar" (and "Retomar") button of
//     its row. Playing it again resumes it by itself
//   - a game is one row, whatever the platforms (the API groups them) and the seasons it was played in (groupGames): the
//     time is that of all of them, the buttons act on the latest and each season has its line, with its sessions, folded
//   - "Sesiones" lists the sessions of the entry (game and season); those of the current season
//     can be corrected or deleted there
// The API enforces the rules (once per game and season, current season only for completing,
// re-dating and unmarking, date inside the entry's season); the UI only offers what is allowed.
import { api, jsonRequest } from '../../lib/api.js';
import { blockedReason } from '../../lib/completion.js';
import { formatDate, formatDateTime, formatDuration, formatRelative } from '../../lib/format.js';
import { html, mount, raw } from '../../lib/html.js';
import { ALMOST_CAP, ALMOST_SHARE, FORGOTTEN_DAYS, NO_FILTERS, NO_PLATFORM, SHORT_SECONDS, STATES, STATE_HELP, daysSincePlayed, entryPlatforms, entryState, filterGames, nextUp, unratedGames } from '../../lib/library-filter.js';
import { gameHref } from '../../lib/links.js';
import { inputValue, paidText, parseEuros } from '../../lib/money.js';
import { ensurePlatforms, platformName } from '../../lib/platforms.js';
import { SCORE_HINT, SCORE_MAX, SCORE_MIN, parseScore, saveScore } from '../../lib/score.js';
import * as seasons from '../../lib/seasons.js';
import { infoTip } from '../../ui/info-tip.js';
import { iconCalendar, iconCircleCheck, iconClock, iconDots, iconFilter, iconFlag, iconStar, iconUndo } from '../../ui/icons.js';
import { showValue } from '../../ui/library-value.js';
import { scoreBadge } from '../../ui/score-badge.js';
import { toast } from '../../ui/toast.js';
import { initSessions, openSessionForm } from '../home/sessions.js';
import { openRandomRating } from './random-rating.js';

const PAGE = 15;
const PAGE_ALL = 30; // the full list shows more at a time
const MAX = 100; // API limit per request
const CONFIRM_MS = 4000;

// ── Templates that do not depend on the list ────────────────
const thumb = (g) => (g.image_url
  ? html`<img src="${g.image_url}" alt="" class="pf-thumb" loading="lazy" />`
  : html`<div class="pf-thumb pf-thumb-placeholder" aria-hidden="true">🎮</div>`);

// The seasons of a game that were completed before the one its state tells about
function completedBefore(g) {
  const years = g.completed ? [] : g.seasons.filter((entry) => entry.completed).map((entry) => entry.season).reverse();
  return years.length ? html`<span class="pf-tag done">Completado en ${new Intl.ListFormat('es').format(years.map(String))}</span>` : '';
}

function status(g) {
  const state = g.state ?? entryState(g);
  const help = STATE_HELP[state];
  switch (state) {
    case 'completed':
      return html`<span class="pf-tag done" title="${help}">Completado${g.completed_date ? ` el ${formatDate(g.completed_date)}` : ''}</span>`;
    case 'abandoned':
      return html`<span class="pf-tag abandoned" title="${help}">Abandonado</span>`;
    // an unfinished game of a closed season is no longer "in progress"
    case 'unfinished':
      return html`<span class="pf-tag muted" title="${help}">Sin completar</span>`;
    case 'paused':
      return html`<span class="pf-tag muted" title="${help}">Pausado · ${daysSincePlayed(g)} días sin jugar</span>`;
    case 'backlog':
      return html`<span class="pf-tag muted" title="${help}">Pendiente</span>`;
    default:
      return html`<span class="pf-tag" title="${help}">En curso</span>`;
  }
}

// The six states in one place: the only spot where the player sees together which ones they set and which follow from
// the sessions.
const statesLegend = () => html`<div class="pf-info-head pf-info-title"><span class="pf-sub">Estados</span>${infoTip(html`${STATES.map(([key, label]) => html`<p><strong>${label}:</strong> ${STATE_HELP[key]}</p>`)}`, 'Qué significa cada estado')}</div>`;

function scoreForm(g) {
  return html`
    <form class="pf-date-form" data-score-form data-id="${g.id}">
      <input class="adm-input pf-score-input" type="number" name="score" value="${g.score ?? ''}" min="${SCORE_MIN}" max="${SCORE_MAX}" step="1" placeholder="1-${SCORE_MAX}" aria-label="Nota de ${g.game_name}" title="${SCORE_HINT}" />
      <button class="pf-btn primary" type="submit">Guardar nota</button>
      ${g.score == null ? '' : html`<button class="pf-btn" type="button" data-action="clear-score" data-id="${g.id}">Quitar nota</button>`}
      <button class="pf-btn" type="button" data-action="cancel-rate">Ahora no</button>
    </form>`;
}

// A row button: an icon plus its label. On a phone they are folded behind the "..." of the row. A button that asks to
// confirm names the action in its question.
function act(action, id, icon, label, { primary = false, title = label, extra = '', confirm = '' } = {}) {
  return html`<button class="pf-btn ${primary ? 'primary' : ''}" data-action="${action}" data-id="${id}" data-label="${label}" data-confirm="${confirm}" title="${title}" aria-label="${title}" ${raw(extra)}>${icon()}<span class="pf-label">${label}</span></button>`;
}

// Abandoning a game (or taking it back) is one more button of the row, with the others.
function abandonButtons(g) {
  return html`${g.can_abandon ? act('abandon', g.id, iconFlag, 'Abandonar', { confirm: '¿Abandonar?' }) : ''}${g.can_resume ? act('resume', g.id, iconUndo, 'Retomar', { confirm: '¿Retomar?' }) : ''}`;
}

// Destructive/announcing buttons: first click asks, second (within 4s) confirms.
const setLabel = (button, text) => { (button.querySelector('.pf-label') || button).textContent = text; };

function armed(button, label) {
  if (button.dataset.armed) return true;
  button.dataset.armed = '1';
  setLabel(button, button.dataset.confirm || '¿Seguro?');
  setTimeout(() => {
    if (button.isConnected && button.dataset.armed) {
      delete button.dataset.armed;
      setLabel(button, label);
    }
  }, CONFIRM_MS);
  return false;
}

const select = (key, label, options, value, all = 'todas') => html`
  <select class="adm-input" data-filter="${key}" aria-label="${label}">
    <option value="">${label}: ${all}</option>
    ${options.map(([v, text]) => html`<option value="${v}" ${String(v) === String(value) ? 'selected' : ''}>${text}</option>`)}
  </select>`;

// The price of a game: one box per platform the player has it on (a game bought twice is two prices). An empty box takes
// the price off. Only the owner sees it (and an administrator, like the rest of their library).
const euroIcon = () => html`<span aria-hidden="true">€</span>`;

function priceForm(g) {
  return html`
    <form class="pf-date-form pf-price-form" data-price-form data-id="${g.id}">
      ${(g.platforms ?? []).map((p) => html`
        <label class="pf-price-field"><span>${p.name}</span>
          <span class="pf-price-box"><input class="adm-input pf-price-input" type="text" inputmode="decimal" name="price" data-platform="${p.id}" data-was="${p.price_cents ?? ''}" value="${inputValue(p.price_cents)}" placeholder="—" aria-label="Precio en ${p.name}" /><span aria-hidden="true">€</span></span>
        </label>`)}
      <div class="pf-price-actions">
        <button class="pf-btn primary" type="submit">Guardar precio</button>
        <button class="pf-btn" type="button" data-action="cancel-price">Ahora no</button>
      </div>
    </form>`;
}

// "¿Qué juego sigo?": three short lists of the games worth going back to (see nextUp in lib/library-filter.js)
const ONLY_OPEN = ' Solo cuentan los juegos pendientes de esta temporada, y cada uno sale en la primera lista que le encaja.';
const NEXT_UP = [
  ['almost', 'Casi terminados', `Llevas entre el ${ALMOST_SHARE * 100} % y el ${ALMOST_CAP * 100} % del tiempo medio de HowLongToBeat. Los más cerca del final, primero.${ONLY_OPEN}`, (g) => `Llevas ${formatDuration(g.played_time)} de unas ${formatDuration(g.avg_time)}${g.left > 0 ? ` · te quedan ${formatDuration(g.left)}` : ''}`],
  ['forgotten', 'Olvidados', `Los has jugado, pero hace más de ${FORGOTTEN_DAYS} días que no los tocas. Primero los que más horas llevan.${ONLY_OPEN}`, (g) => `Sin tocar ${formatRelative(g.last_played)} · llevas ${formatDuration(g.played_time)}`],
  ['short', 'Cortos', `Duran menos de ${SHORT_SECONDS / 3600} horas de media según HowLongToBeat. Primero los más breves.${ONLY_OPEN}`, (g) => `Duran unas ${formatDuration(g.avg_time)} según HowLongToBeat${g.played_time ? ` · llevas ${formatDuration(g.played_time)}` : ''}`],
];
const NEXT_UP_SHOWN = 4;

function nextUpCard(entries) {
  const found = nextUp(entries);
  const lists = NEXT_UP.filter(([key]) => found[key].length);
  if (!lists.length) return html``;
  return html`
    <details class="pf-card pf-next">
      <summary><strong>¿Qué juego sigo?</strong> <span class="pf-sub">Juegos que merece la pena retomar</span></summary>
      <div class="pf-next-lists">
        ${lists.map(([key, title, hint, detail]) => html`
          <div class="pf-next-list" data-next="${key}">
            <div class="pf-info-head">
              <h3>${title}</h3>
              ${infoTip(hint, `Cómo se elige: ${title}`)}
            </div>
            ${found[key].slice(0, NEXT_UP_SHOWN).map((g) => html`
              <div class="pf-next-item"><a class="game-link" href="${gameHref(g.game_id)}">${g.game_name}</a><div class="pf-sub">${detail(g)}</div></div>`)}
            ${found[key].length > NEXT_UP_SHOWN ? html`<div class="pf-sub">y ${found[key].length - NEXT_UP_SHOWN} más</div>` : ''}
          </div>`)}
      </div>
    </details>`;
}

/**
 * A list of the library of `username`. Options: season (a year, or seasons.ALL), filterable, userId,
 * onChange (runs after a completion or a session changed: the page refreshes its stats).
 * Returns { init, showSeason, reload }.
 */
export function createLibrary(el, options) {
  const { username, userId, onChange, filterable = false } = options;
  const step = filterable ? PAGE_ALL : PAGE;
  let season = new Date().getFullYear(); // the running one (what can be completed)
  let shown = options.season; // the one on screen: a year, or seasons.ALL
  let items = [];
  let total = 0;
  let visible = step; // how many rows of the (filtered) list are drawn
  let filters = { ...NO_FILTERS };
  let editing = null; // id of the entry whose date is being edited
  let rating = null; // id of the entry whose rating is being edited
  let pricing = null; // id of the entry whose price is being edited
  let sessions = new Map(); // entry id -> its sessions, for the entries that are expanded
  const unfolded = new Set(); // ids of the entries whose buttons are out (on a phone: css)
  let filtersOut = false; // the filters are unfolded (on a phone)
  let list = el; // where the rows go: the whole element, or below the filters

  const path = (suffix = '') => `/users/${encodeURIComponent(username)}/library${suffix}`;
  // the total is put together from every season, so it needs them all (and pages by itself)
  const whole = () => filterable || shown === seasons.ALL;
  const seasonQuery = () => (shown === seasons.ALL ? '' : `&season=${shown}`);

  // the row may be anywhere in a long list: a line above or below it would go unseen
  const flash = (message, ok = false) => toast(message, ok ? 'ok' : 'err');

  function reset() {
    items = [];
    total = 0;
    visible = step;
    editing = null;
    rating = null;
    pricing = null;
    sessions = new Map();
    unfolded.clear();
  }

  // The first `count` entries (all of them for the full list), fetched page by page.
  async function fetchEntries(count) {
    const out = [];
    let page;
    do {
      page = await api(`${path()}?limit=${Math.min(count - out.length, MAX)}&offset=${out.length}${seasonQuery()}`);
      if (!page) return null;
      out.push(...page.items);
    } while (out.length < Math.min(count, page.total) && page.items.length);
    return { ...page, items: out };
  }

  // Fetch the first `count` entries again (keeps what was already shown).
  async function load(count = whole() ? Infinity : Math.max(PAGE, items.length)) {
    try {
      const page = await fetchEntries(count);
      if (!page) return;
      ({ season, total, items } = page);
      if (filterable) {
        drawBar();
        mount(el.querySelector('.pf-lib-next'), nextUpCard(items));
        showValue(el.querySelector('.pf-spent'), el.querySelector('.pf-value'), username); // its own request: the list does not wait for it
      }
      draw();
    } catch (err) {
      mount(list, html`<div class="pf-empty">Error cargando tus juegos: ${err.message}</div>`);
    }
  }

  async function init() {
    if (filterable) {
      mount(el, html`
        <div class="pf-lib-next"></div>
        <div class="adm-toolbar pf-lib-bar"></div>
        <div class="pf-lib-head">
          <span class="pf-sub pf-lib-count" role="status"></span>
          <button class="pf-spent" type="button" data-action="spent" aria-expanded="false" aria-controls="pfValue" hidden></button>
        </div>
        <div class="pf-card pf-value" id="pfValue" hidden></div>
        <div class="pf-lib-list"></div>`);
      list = el.querySelector('.pf-lib-list');
      el.addEventListener('input', onFilter);
    }
    el.addEventListener('click', onClick);
    el.addEventListener('submit', onSubmit);
    await load();
  }

  /** The summary moved to another season (or to the total): list its games. */
  async function showSeason(value) {
    shown = value;
    reset();
    await load();
  }

  /** Another list changed something: fetch again, keeping what is open. */
  const reload = () => load();

  // ── Filters (the full list) ───────────────────────────────
  const filtersLabel = () => {
    const on = ['season', 'state', 'rated', 'platform'].filter((key) => filters[key]).length;
    return on ? `Filtros (${on})` : 'Filtros';
  };

  function drawBar() {
    const years = [...new Set(items.map((g) => g.season))].sort((a, b) => b - a);
    const platforms = new Map(items.flatMap((g) => (entryPlatforms(g).length ? entryPlatforms(g) : [{ id: NO_PLATFORM, name: 'Sin plataforma' }])
      .map((p) => [String(p.id), p.name])));
    const pending = unratedGames(items).length;
    mount(el.querySelector('.pf-lib-bar'), html`
      <input class="adm-input" type="search" data-filter="q" value="${filters.q}" placeholder="Buscar juego" aria-label="Buscar juego" />
      <button class="pf-btn pf-lib-filters" type="button" data-action="filters" aria-expanded="${String(filtersOut)}">${iconFilter()}<span>${filtersLabel()}</span></button>
      ${select('season', 'Temporada', years.map((y) => [y, y]), filters.season)}
      ${select('state', 'Estado', STATES, filters.state, 'todos')}${statesLegend()}
      ${select('rated', 'Nota', [['yes', 'Puntuados'], ['no', 'Sin puntuar']], filters.rated)}
      ${select('platform', 'Plataforma', [...platforms], filters.platform)}
      ${pending ? html`<button class="pf-btn primary pf-rate-random" type="button" data-action="random-rate">${iconStar()}<span>Puntuar al azar (${pending})</span></button>` : ''}`);
  }

  function onFilter(e) {
    const key = e.target.dataset?.filter;
    if (!key) return;
    filters = { ...filters, [key]: e.target.value };
    visible = step;
    el.querySelector('.pf-lib-filters span').textContent = filtersLabel();
    draw();
  }

  // ── Templates ─────────────────────────────────────────────
  // Latest day a completion may be dated: today, or the end of a past season.
  const maxDate = (g) => {
    const today = new Date().toLocaleDateString('sv-SE');
    return g.season === season ? today : `${g.season}-12-31`;
  };

  function dateForm(g) {
    const min = g.started_date && g.started_date.startsWith(String(g.season)) ? g.started_date : `${g.season}-01-01`;
    return html`
      <form class="pf-date-form" data-id="${g.id}">
        <input class="adm-input" type="date" name="date" value="${g.completed_date || ''}" min="${min}" max="${maxDate(g)}" required />
        <button class="pf-btn primary" type="submit">Guardar</button>
        <button class="pf-btn" type="button" data-action="cancel-date">Cancelar</button>
      </form>`;
  }

  const sessionsButton = (g) => act('sessions', g.id, iconClock, 'Sesiones', { extra: `aria-expanded="${sessions.has(g.id)}"` });

  // What can be done with an entry: completing it, giving it up and the way back from both
  function completionActions(g) {
    if (g.can_complete) {
      return html`${act('complete', g.id, () => iconCircleCheck(18), 'Marcar completado', { confirm: '¿Completar?' })}${abandonButtons(g)}`;
    }
    if (!g.completed) {
      return html`<button class="pf-btn" disabled title="${blockedReason(g, season)}" aria-label="Marcar completado: ${blockedReason(g, season)}">${iconCircleCheck(18)}<span class="pf-label">Marcar completado</span></button>${abandonButtons(g)}`;
    }
    if (g.complete_blocked === 'closed_season') return '';
    return html`${act('edit-date', g.id, iconCalendar, 'Cambiar fecha')}${act('uncomplete', g.id, iconUndo, 'Desmarcar', { confirm: '¿Desmarcar?' })}`;
  }

  function actions(g) {
    const bySeason = html`<button class="pf-btn pf-by-season" type="button" data-action="unfold" data-id="${g.id}" aria-expanded="${String(unfolded.has(g.id))}">${iconClock()}<span class="pf-label">Por temporada (${g.seasons.length})</span></button>`;
    return html`${g.seasons.length > 1 ? bySeason : sessionsButton(g)}${act('rate', g.id, iconStar, g.score == null ? 'Puntuar' : 'Cambiar nota')}${completionActions(g)}`;
  }

  // A game played in several seasons: what was done in each. The one before the running one can still be changed in the
  // first days of January, and its buttons are here: those of the row are the latest season's.
  const pastTag = (entry) => (entry.completed || entry.abandoned ? status(entry) : html`<span class="pf-tag muted" title="Se quedó a medias en esa temporada.">Sin completar</span>`);

  function seasonLines(g) {
    if (g.seasons.length < 2) return '';
    return html`
      <ul class="pf-by-seasons">
        ${g.seasons.map((entry, i) => html`
          <li>
            <div class="pf-by-season-text"><strong>${entry.season}</strong> <span>${formatDuration(entry.played_time)}</span> ${entry.season < season ? pastTag(entry) : status(entry)}</div>
            <div class="pf-by-season-actions">${sessionsButton(entry)}${i && entry.complete_blocked !== 'closed_season' ? completionActions(entry) : ''}</div>
            ${i && entry.can_complete ? html`<div class="pf-sub pf-by-season-note">Puedes completarlo en ${entry.season} hasta el ${seasons.GRACE_DAYS} de enero.</div>` : ''}
            ${i && editing === entry.id ? dateForm(entry) : ''}
            ${sessionList(entry)}
          </li>`)}
      </ul>`;
  }

  // The sessions of an entry; the API only lets you change those of an open season (seasons.isOpen).
  function sessionList(g) {
    const entrySessions = sessions.get(g.id);
    if (!entrySessions) return '';
    if (!entrySessions.length) return html`<div class="pf-sub">Sin sesiones registradas.</div>`;
    return html`
      <ul class="pf-sessions">
        ${entrySessions.map((s) => html`
          <li>
            <span>${formatDateTime(s.start_time)}${s.platform ? ` · ${platformName(s.platform)}` : ''}</span>
            <span class="session-end">
              <span class="session-duration">${formatDuration(s.duration_seconds || 0)}</span>
              ${seasons.isOpen(g.season) ? html`<button class="btn-session" data-action="edit-session" data-id="${g.id}" data-timer-id="${s.id}" aria-label="Editar sesión">Editar</button>` : ''}
            </span>
          </li>`)}
      </ul>`;
  }

  function row(g) {
    const ratingIt = g.seasons.some((entry) => entry.id === rating);
    return html`
      <div class="pf-game ${g.complete_blocked ? 'locked' : ''} ${unfolded.has(g.id) ? 'unfolded' : ''}" data-id="${g.id}">
        ${thumb(g)}
        <div class="pf-row-main">
          <div class="pf-game-title"><strong><a class="game-link" href="${gameHref(g.game_id)}">${g.game_name}</a></strong> ${scoreBadge(g.score)} ${status(g)} ${completedBefore(g)}</div>
          <div class="pf-platforms">${entryPlatforms(g).length ? entryPlatforms(g).map((p) => html`<span class="pf-chip">${p.name}</span>`) : html`<span class="pf-chip muted">Sin plataforma</span>`}</div>
          <dl class="pf-meta">
            <div><dt>Tiempo</dt><dd>${formatDuration(g.played_time)}</dd></div>
            ${g.last_played ? html`<div><dt>Última sesión</dt><dd>${formatRelative(g.last_played)}</dd></div>` : ''}
            ${paidText(g.platforms) ? html`<div><dt>Pagado</dt><dd>${paidText(g.platforms)}</dd></div>` : ''}
          </dl>
          ${g.complete_blocked ? html`<div class="pf-lock">🔒 ${blockedReason(g, season)}</div>` : ''}
          ${editing === g.id ? dateForm(g) : ''}
          ${ratingIt ? scoreForm(g) : ''}
        </div>
        <button class="pf-btn pf-game-more" type="button" data-action="unfold" data-id="${g.id}" aria-expanded="${String(unfolded.has(g.id))}" aria-label="Opciones de ${g.game_name}">${iconDots()}</button>
        <div class="pf-game-actions">${editing === g.id || ratingIt ? '' : html`${actions(g)}${filterable && (g.platforms ?? []).length ? act('price', g.id, euroIcon, 'Precio', { extra: `aria-expanded="${pricing === g.id}"` }) : ''}`}</div>
        ${g.seasons.length > 1 ? seasonLines(g) : sessionList(g)}
        ${pricing === g.id ? priceForm(g) : ''}
      </div>`;
  }

  function draw() {
    const matching = filterGames(items, filters);
    const remaining = whole() ? matching.length - Math.min(visible, matching.length) : total - items.length;
    const games = new Set(items.map((g) => g.game_id)).size;
    if (filterable) el.querySelector('.pf-lib-count').textContent = matching.length === games ? `${games} juegos` : `${matching.length} de ${games} juegos`;
    mount(list, html`
      <div class="pf-card">
        ${matching.length ? matching.slice(0, whole() ? visible : matching.length).map(row) : html`<div class="pf-empty">No hay juegos en esta selección.</div>`}
        ${remaining > 0 ? html`<button class="pf-btn" data-action="more">Mostrar más (${remaining})</button>` : ''}
      </div>`);
  }

  // Folding the buttons of a row also puts away what they opened under it.
  function unfold(id, button) {
    const out = !unfolded.has(id);
    if (out) unfolded.add(id);
    else unfolded.delete(id);
    const game = items.find((g) => g.id === id).game_id;
    const shut = out ? [] : items.filter((g) => g.game_id === game && sessions.delete(g.id));
    if (shut.length || (!out && pricing === id)) {
      if (pricing === id) pricing = null;
      return draw();
    }
    const line = button.closest('.pf-game');
    line.classList.toggle('unfolded', out);
    line.querySelectorAll('[data-action="unfold"]').forEach((b) => b.setAttribute('aria-expanded', String(out)));
  }

  async function loadMore() {
    if (whole()) {
      visible += step;
      return draw();
    }
    const page = await api(`${path()}?limit=${PAGE}&offset=${items.length}${seasonQuery()}`);
    if (!page) return;
    items = items.concat(page.items);
    total = page.total;
    draw();
  }

  // ── Actions ───────────────────────────────────────────────
  // `askRating`: a game just completed offers to rate it (the form opens on its row).
  async function setCompletion(id, body, doneMessage, askRating = false) {
    try {
      await api(`${path(`/${id}/completion`)}`, jsonRequest('PATCH', body));
      editing = null;
      rating = askRating ? id : null;
      await load();
      flash(doneMessage, true);
      await onChange();
    } catch (err) {
      await load(); // re-sync with the server, then say what went wrong
      flash(err.message);
    }
  }

  async function loadSessions(entry) {
    const [all] = await Promise.all([
      api(`/timers/history/${userId}?game_id=${encodeURIComponent(entry.game_id)}&limit=500`),
      ensurePlatforms(), // their names: a session only carries the id
    ]);
    sessions.set(entry.id, (all || []).filter((s) => !s.is_active && s.season === entry.season));
  }

  // A session was edited, added or deleted: reload the open lists and the numbers of the entries.
  async function afterSessionChange() {
    await Promise.all([...sessions.keys()].map((id) => loadSessions(items.find((g) => g.id === id))));
    await load();
    await onChange();
  }

  async function toggleSessions(entry) {
    if (sessions.has(entry.id)) sessions.delete(entry.id);
    else await loadSessions(entry);
    draw();
  }

  async function setAbandoned(id, abandoned) {
    const name = items.find((g) => g.id === id)?.game_name;
    try {
      await api(path(`/${id}/abandoned`), jsonRequest('PATCH', { abandoned }));
      await load();
      flash(abandoned ? `«${name}» marcado como abandonado. Si vuelves a jugarlo, se retoma solo` : `«${name}» retomado`, true);
    } catch (err) {
      await load();
      flash(err.message);
    }
  }

  async function rate(id, score) {
    const entry = items.find((g) => g.id === id);
    try {
      await saveScore(username, entry.game_id, score);
      rating = null;
      await load();
      flash(score == null ? 'Nota quitada' : `Nota guardada: ${score}`, true);
    } catch (err) {
      flash(err.message);
    }
  }

  // Save the prices of a game: only the boxes that changed are sent, an empty one takes its price off.
  async function savePrices(id, form) {
    const entry = items.find((g) => g.id === id);
    const changes = [];
    for (const box of form.querySelectorAll('input[data-platform]')) {
      const typed = parseEuros(box.value);
      if (Number.isNaN(typed)) return flash('El precio debe ser un número, por ejemplo 29,99');
      const was = box.dataset.was === '' ? null : Number(box.dataset.was);
      const cents = typed == null ? null : Math.round(typed * 100);
      if (cents !== was) changes.push({ platform: box.dataset.platform, amount: typed });
    }
    try {
      for (const { platform, amount } of changes) {
        await api(`/users/${encodeURIComponent(username)}/games/${encodeURIComponent(entry.game_id)}/price`, jsonRequest('PUT', { platform, amount }));
      }
      pricing = null;
      await load();
      flash(changes.length ? 'Precio guardado' : 'Nada que guardar', true);
    } catch (err) {
      flash(err.message);
    }
  }

  // The random rating: the games without a rating, one after another; the list is refreshed when it closes.
  function rateAtRandom() {
    openRandomRating({
      username,
      games: unratedGames(items),
      onClose: async (rated) => {
        if (!rated) return;
        await load();
        await onChange();
      },
    });
  }

  async function onClick(e) {
    const button = e.target.closest('[data-action]');
    if (!button) return;
    const id = Number(button.dataset.id);

    switch (button.dataset.action) {
      case 'unfold':
        return unfold(id, button);
      case 'spent': {
        const panel = el.querySelector('.pf-value');
        panel.hidden = !panel.hidden;
        return button.setAttribute('aria-expanded', String(!panel.hidden));
      }
      case 'filters':
        filtersOut = !filtersOut;
        return button.setAttribute('aria-expanded', String(filtersOut));
      case 'more':
        button.disabled = true;
        return loadMore().catch((err) => { button.disabled = false; flash(err.message); });
      case 'random-rate':
        return rateAtRandom();
      case 'complete':
        if (!armed(button, button.dataset.label)) return;
        button.disabled = true;
        setLabel(button, 'Completando…');
        return setCompletion(id, { completed: true }, `«${items.find((g) => g.id === id)?.game_name}» marcado como completado`, true);
      case 'uncomplete':
        if (!armed(button, button.dataset.label)) return;
        button.disabled = true;
        return setCompletion(id, { completed: false }, 'Marcado como no completado');
      case 'abandon':
        if (!armed(button, button.dataset.label)) return;
        button.disabled = true;
        return setAbandoned(id, true);
      case 'resume':
        if (!armed(button, button.dataset.label)) return;
        button.disabled = true;
        return setAbandoned(id, false);
      case 'sessions':
        return toggleSessions(items.find((g) => g.id === id)).catch((err) => flash(err.message));
      case 'edit-session': {
        const entry = items.find((g) => g.id === id);
        const session = sessions.get(id)?.find((s) => String(s.id) === button.dataset.timerId);
        // the session form reports to whoever asked last, and two lists share it
        initSessions({ userId, onChange: afterSessionChange });
        if (entry && session) openSessionForm({ game: { id: entry.game_id, name: entry.game_name }, session });
        return;
      }
      case 'edit-date':
        editing = id;
        rating = null;
        return draw();
      case 'cancel-date':
        editing = null;
        return draw();
      case 'rate':
        rating = id;
        editing = null;
        pricing = null;
        return draw();
      case 'price':
        pricing = pricing === id ? null : id;
        editing = null;
        rating = null;
        return draw();
      case 'cancel-price':
        pricing = null;
        return draw();
      case 'cancel-rate':
        rating = null;
        return draw();
      case 'clear-score':
        return rate(id, null);
    }
  }

  function onSubmit(e) {
    const form = e.target.closest('.pf-date-form');
    if (!form) return;
    e.preventDefault();
    if (form.dataset.priceForm !== undefined) return savePrices(Number(form.dataset.id), form);
    if (form.dataset.scoreForm !== undefined) {
      const score = parseScore(form.score.value);
      if (score == null || Number.isNaN(score)) return flash(SCORE_HINT);
      return rate(Number(form.dataset.id), score);
    }
    const date = form.date.value;
    if (!date) return flash('Elige una fecha');
    return setCompletion(Number(form.dataset.id), { completed: true, completed_date: date }, 'Fecha actualizada');
  }

  return { init, showSeason, reload };
}
