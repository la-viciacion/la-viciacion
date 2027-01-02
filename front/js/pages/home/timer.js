// Timer card: shows the running timer (live clock) or the "start one" prompt, and starts/stops timers through the API.
// Under the card of a timer that is not running there is a row with the two ways to add time: a new timer and a manual session.
import { api, jsonRequest } from '../../lib/api.js';
import { formatClock, formatDuration, formatRelative, fromInputValue, toInputValue } from '../../lib/format.js';
import { html, mount } from '../../lib/html.js';
import { auraColor } from '../../lib/timer-aura.js';
import { iconBulb, iconPencil, iconPlay, iconPlus, iconStop } from '../../ui/icons.js';
import { modalHeader, openModal } from '../../ui/modal.js';
import { scoreBadge } from '../../ui/score-badge.js';
import { toast } from '../../ui/toast.js';
import { sessionProblem } from './sessions.js';

let userId = null;
let onChange = () => {};
let onChoose = () => {};
let onContinue = () => {};
let onManual = () => {};
let clock = null;
let loadedAt = 0;
let listening = false;
const REFRESH_AFTER_MS = 20_000; // coming back to the tab after longer than this asks the server again

/** True while the user has a running timer (the history disables "Seguir"). */
export let hasActive = false;

/** onChange: a timer was started/stopped; onChoose: "Nuevo timer" was pressed; onContinue(group): "Continuar" on the last game;
 * onManual: "Sesión manual" was pressed. */
export function initTimer(options) {
  ({ userId, onChange, onChoose, onContinue, onManual } = options);
  hasActive = false;
  if (!listening) {
    listening = true;
    // the timer may have been stopped from another device while this tab slept or sat in the background
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && document.getElementById('timerSection') && Date.now() - loadedAt > REFRESH_AFTER_MS) onChange();
    });
  }
}

export function stopClock() {
  if (clock) clearInterval(clock);
  clock = null;
}

function startClock(startTime) {
  stopClock();
  const tick = () => {
    const el = document.getElementById('timerDuration');
    const seconds = (Date.now() - new Date(startTime)) / 1000;
    if (el) el.textContent = formatClock(seconds);
    document.querySelector('.timer-active')?.style.setProperty('--aura', auraColor(seconds));
  };
  tick();
  clock = setInterval(tick, 1000);
}

const activeCard = (timer, gameName, score) => html`
  <div class="timer-active">
    <div class="timer-info">
      <div class="timer-label"><span class="live-dot"></span> Jugando ahora</div>
      <div class="timer-game">${gameName || timer.game_id} ${scoreBadge(score)}</div>
      <div class="timer-duration" id="timerDuration">00:00:00</div>
      <button class="timer-start-edit" id="editStartBtn" title="Cambiar la hora de inicio" aria-label="Cambiar la hora de inicio">Empezó a las ${toInputValue(timer.start_time).slice(11)} ${iconPencil()}</button>
      <button class="timer-guide-btn" id="timerGuideBtn" title="Una guía para desatascarte en este juego, sin destripes de más" hidden>${iconBulb()} ¿Atascado? Pide ayuda</button>
    </div>
    <div class="timer-actions">
      <button class="btn-cancel-timer" id="cancelTimerBtn" data-timer-id="${timer.id}">Cancelar</button>
      <button class="btn-stop-timer" id="stopTimerBtn" data-timer-id="${timer.id}">${iconStop()} Detener</button>
    </div>
  </div>`;

const unknownCard = () => html`
  <div class="timer-idle">
    <div class="timer-idle-text">
      <div class="timer-idle-title">No se ha podido comprobar tu timer</div>
      <div class="timer-idle-sub">Si tienes uno en marcha, sigue contando. Vuelve a intentarlo.</div>
    </div>
    <button class="btn-start-timer" id="retryTimerBtn">Reintentar</button>
  </div>`;

const idleCard = () => html`
  <div class="timer-idle">
    <div class="timer-idle-text">
      <div class="timer-idle-title">¿A qué toca jugar?</div>
      <div class="timer-idle-sub">Inicia un timer y registra tu sesión.</div>
    </div>
    <button class="btn-start-timer" id="chooseGameBtn">${iconPlay()} Nuevo timer</button>
  </div>`;

// With a latest game, "Continuar" is the only action of the card; "Nuevo timer" is in the row under it.
const resumeCard = (last) => html`
  <div class="timer-idle timer-resume">
    ${last.image_url
      ? html`<img src="${last.image_url}" alt="" class="timer-resume-cover" />`
      : html`<div class="timer-resume-cover timer-resume-placeholder" aria-hidden="true">🎮</div>`}
    <div class="timer-idle-text">
      <div class="timer-resume-label">Seguir donde lo dejaste</div>
      <div class="timer-idle-title">${last.game_name || last.game_id} ${scoreBadge(last.score)}</div>
      <div class="timer-idle-sub">${formatRelative(last.last_played)} · ${formatDuration(last.total_seconds)}${last.session_count > 1 ? ' en total' : ''}</div>
    </div>
    <div class="timer-resume-actions">
      <button class="btn-start-timer" id="continueGameBtn">${iconPlay()} Continuar</button>
    </div>
  </div>`;

// The two ways to add time that are not "go on with the last game". Without a latest game the card itself is the "Nuevo timer" button.
const actions = (withNew) => html`
  <div class="home-actions">
    ${withNew ? html`<button class="btn-action" id="chooseGameBtn">${iconPlus()} Nuevo timer</button>` : ''}
    <button class="btn-action" id="manualSessionBtn">${iconPencil(16)} Sesión manual</button>
  </div>`;

/** The game played last (the first of the grouped history), or null when there is none or it can't be fetched. */
async function fetchLastGame() {
  try {
    const page = await api(`/timers/history/${userId}/grouped?limit=1&offset=0`);
    return page?.groups?.[0] || null;
  } catch (err) {
    console.error('Error fetching the last game:', err);
    return null;
  }
}

// The guide is optional: its button shows only when the API says it can answer, and a failure here never shows. Its code is
// loaded when it is needed, so the home page does not carry it.
async function offerGuide(game) {
  try {
    const { guideAvailable } = await import('../../lib/guide.js');
    const available = await guideAvailable();
    const button = document.getElementById('timerGuideBtn');
    if (!available || !button) return;
    button.hidden = false;
    button.addEventListener('click', () => import('../../ui/game-guide.js').then((guide) => guide.openGuide(game)));
  } catch (err) {
    console.error('Error offering the guide:', err);
  }
}

export async function loadTimerCard() {
  const section = document.getElementById('timerSection');
  if (!section) return;

  const hadActive = hasActive;
  loadedAt = Date.now();
  let active;
  try {
    active = await api(`/timers/active/${userId}`);
  } catch (err) {
    console.error('Error fetching timer:', err);
    // not knowing is not "no timer": a card that offers a new one over a running one would be wrong
    if (hadActive) return;
    if (!section.isConnected) return;
    mount(section, unknownCard());
    document.getElementById('retryTimerBtn').addEventListener('click', () => onChange());
    return;
  }
  hasActive = false;
  if (active?.is_active && active.timer) {
    hasActive = true;
    if (!section.isConnected) return; // page was re-rendered meanwhile
    mount(section, activeCard(active.timer, active.game_name, active.score));
    document.getElementById('stopTimerBtn').addEventListener('click', (e) => stopTimer(e.currentTarget.dataset.timerId));
    document.getElementById('cancelTimerBtn').addEventListener('click', (e) => cancelTimer(e.currentTarget.dataset.timerId));
    document.getElementById('editStartBtn').addEventListener('click', () => editStart(active.timer));
    startClock(active.timer.start_time);
    offerGuide({ id: active.timer.game_id, name: active.game_name || active.timer.game_id });
    return;
  }
  stopClock();
  const last = await fetchLastGame();
  if (!section.isConnected) return;
  mount(section, html`${last ? resumeCard(last) : idleCard()}${actions(Boolean(last))}`);
  document.getElementById('chooseGameBtn').addEventListener('click', () => onChoose());
  document.getElementById('continueGameBtn')?.addEventListener('click', () => onContinue(last));
  document.getElementById('manualSessionBtn').addEventListener('click', () => onManual());
}

export async function startTimer(gameId, platform = null) {
  try {
    const started = await api('/timers/start', jsonRequest('POST', {
      user_id: userId,
      game_id: gameId,
      platform,
    }));
    if (!started) return;
    if (!document.getElementById('timerSection')) toast('Timer en marcha. Para detenerlo, ve a Inicio'); // the home has its card
    await onChange();
  } catch (err) {
    console.error('Error starting timer:', err);
    toast(`Error al iniciar el timer: ${err.message}`, 'err');
  }
}

// Cancelling deletes the timer for good: the first click asks, the second (within 4 s) confirms.
async function cancelTimer(timerId) {
  const button = document.getElementById('cancelTimerBtn');
  if (!button.dataset.armed) {
    button.dataset.armed = '1';
    button.textContent = '¿Seguro? Pulsa otra vez';
    setTimeout(() => {
      if (button.isConnected) { delete button.dataset.armed; button.textContent = 'Cancelar'; }
    }, 4000);
    return;
  }
  try {
    const cancelled = await api(`/timers/cancel/${timerId}?user_id=${userId}`, { method: 'DELETE' });
    if (cancelled) {
      toast('Timer cancelado');
      await onChange();
    }
  } catch (err) {
    console.error('Error cancelling timer:', err);
    toast(`Error al cancelar el timer: ${err.message}`, 'err');
    if (err.status === 404) await onChange(); // already gone (another device): show what is true now
  }
}

async function stopTimer(timerId) {
  try {
    const stopped = await api(`/timers/stop/${timerId}?user_id=${userId}`, { method: 'POST' });
    if (stopped) await onChange();
  } catch (err) {
    console.error('Error stopping timer:', err);
    toast(`Error al detener el timer: ${err.message}`, 'err');
    if (err.status === 404) await onChange(); // already stopped (another device): show what is true now
  }
}

/** The start of a running timer, moved back for a game that was started late. */
function editStart(timer) {
  const now = toInputValue(new Date());
  const modal = openModal(html`
    ${modalHeader('¿A qué hora empezaste?')}
    <form class="sess-form" novalidate>
      <label>Inicio <input class="sess-input" type="datetime-local" name="start" step="60" max="${now}" value="${toInputValue(timer.start_time)}" required /></label>
      <div class="sess-hint">El timer sigue en marcha: solo cambia desde cuándo cuenta. No puede solaparse con otra sesión tuya ni pasar de 24 horas.</div>
      <div class="sess-error" role="alert"></div>
      <div class="sess-actions">
        <span class="sess-spacer"></span>
        <button type="button" class="sess-btn" data-close>Cancelar</button>
        <button type="submit" class="sess-btn primary">Guardar</button>
      </div>
    </form>`);
  const form = modal.el.querySelector('form');
  const fail = (message) => { form.querySelector('.sess-error').textContent = message; };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    fail('');
    const start = form.elements.start.value;
    if (!start || new Date(start) >= new Date()) return fail('El inicio debe ser anterior a ahora');
    const problem = sessionProblem(start, toInputValue(new Date()));
    if (problem) return fail(problem);
    try {
      await api(`/timers/${timer.id}/start`, jsonRequest('PATCH', { start_time: fromInputValue(start) }));
      modal.close();
      toast('Inicio del timer actualizado');
      await onChange();
    } catch (err) {
      fail(err.message);
      if (err.status === 404) await onChange(); // already stopped (another device): show what is true now
    }
  });
}
