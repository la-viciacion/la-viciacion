// Manual sessions: add one by hand (game, platform, start, end) or correct /
// delete one of your finished sessions. The API enforces the rules (current
// season, or the one before until 5 January, no overlaps, under 24 h, not in the future); the form checks the same
// things first so mistakes are explained before sending.
import { api, jsonRequest } from '../../lib/api.js';
import { formatDuration, fromInputValue, toInputValue } from '../../lib/format.js';
import { html } from '../../lib/html.js';
import { platformList } from '../../lib/platforms.js';
import * as seasons from '../../lib/seasons.js';
import { modalHeader, openModal } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { openGamePicker } from './game-picker.js';

const MAX_MS = 24 * 3600 * 1000;
const CONFIRM_MS = 4000;
const DURATIONS = [30, 60, 90, 120, 180]; // minutes

let userId = null;
let onChange = () => {};

/** onChange runs after a session was created, edited or deleted. */
export function initSessions(options) {
  ({ userId, onChange } = options);
}

/** "+ Sesión manual": pick the game, then fill the form. */
export function openManualSession() {
  openGamePicker((id, name) => openSessionForm({ game: { id, name } }), { title: 'Sesión manual' });
}

/** What is wrong with these times (message), or null. Mirrors the API rules. */
export function sessionProblem(start, end, now = new Date()) {
  if (!start || !end) return 'Indica el inicio y el fin';
  const s = new Date(start);
  const e = new Date(end);
  if (e <= s) return 'El fin debe ser posterior al inicio';
  if (e > now) return 'La sesión no puede terminar en el futuro';
  if (e - s > MAX_MS) return 'Una sesión no puede durar más de 24 horas';
  if (![s, e].every((day) => seasons.isOpen(day.getFullYear(), now))) return `Solo puedes registrar sesiones de la temporada actual (${seasons.current(now)})`;
  return null;
}

/** The question before adding a manual session: how much time goes into the game. */
export function confirmQuestion(gameName, start, end) {
  return `Vas a añadir ${formatDuration((new Date(end) - new Date(start)) / 1000)} a «${gameName}». ¿Es correcto?`;
}

/** The start and end (input values) of a session of `minutes`: from `start` when the player has written one, else up to now. */
export function timesOf(minutes, start = '', now = new Date()) {
  const ms = minutes * 60_000;
  if (start) return [start, toInputValue(new Date(new Date(start).getTime() + ms))];
  const end = toInputValue(now); // to the minute, so it is never in the future
  return [toInputValue(new Date(new Date(end).getTime() - ms)), end];
}

const platformOptions = (selected) => platformList().map((p) => html`<option value="${p.id}" ${p.id === selected ? html`selected` : ''}>${p.name}</option>`);

/**
 * Form modal. `session` given = edit that session (the game cannot change:
 * for a wrong game, delete the session and add it again).
 */
export async function openSessionForm({ game, session = null }) {
  let platform = session?.platform || '';
  if (!session) {
    // the platform this user used last time for that game
    const info = await api(`/timers/history/${userId}/platforms/${encodeURIComponent(game.id)}`).catch(() => null);
    platform = info?.platforms?.[0] || '';
  }
  const now = toInputValue(new Date());
  const open = seasons.open();

  const modal = openModal(html`
    ${modalHeader(session ? `Editar sesión · ${game.name}` : `Sesión manual · ${game.name}`)}
    <form class="sess-form" novalidate>
      <label>Plataforma
        <select class="sess-input" name="platform" required>
          <option value="">Elegir…</option>${platformOptions(platform)}
        </select>
      </label>
      ${session ? '' : html`
        <div class="sess-durations" role="group" aria-labelledby="sessHowLong">
          <span id="sessHowLong">¿Cuánto has jugado?</span>
          <div>${DURATIONS.map((minutes) => html`<button type="button" class="sess-btn" data-minutes="${minutes}" aria-pressed="false">${formatDuration(minutes * 60)}</button>`)}</div>
          <span class="sess-hint">Cuenta hasta ahora mismo o, si has puesto el inicio, desde él.</span>
        </div>`}
      <label>Inicio <input class="sess-input" type="datetime-local" name="start" step="60" max="${now}" value="${session ? toInputValue(session.start_time) : ''}" required /></label>
      <label>Fin <input class="sess-input" type="datetime-local" name="end" step="60" max="${now}" value="${session ? toInputValue(session.end_time) : ''}" required /></label>
      <div class="sess-hint">${open.length > 1 ? `Sesiones de ${open.join(' o ')} (las de ${open[0]}, hasta el ${seasons.GRACE_DAYS} de enero)` : `Solo sesiones de esta temporada (${open[0]})`}, de menos de 24 horas y que no se solapen con otras tuyas.</div>
      <div class="sess-confirm" role="status" hidden></div>
      <div class="sess-error" role="alert"></div>
      <div class="sess-actions">
        ${session ? html`<button type="button" class="sess-btn danger" data-delete>Eliminar sesión</button>` : ''}
        <span class="sess-spacer"></span>
        <button type="button" class="sess-btn" data-close>Cancelar</button>
        <button type="submit" class="sess-btn primary">${session ? 'Guardar' : 'Añadir'}</button>
      </div>
    </form>`);

  const form = modal.el.querySelector('form');
  const error = form.querySelector('.sess-error');
  const fail = (message) => { error.textContent = message; };

  // A new session asks first how much time it adds, and again if a time changes. Picking how long already answers that.
  const confirm = form.querySelector('.sess-confirm');
  const submit = form.querySelector('[type=submit]');
  let confirmed = false;
  const ask = (question) => {
    confirmed = question !== null;
    confirm.hidden = !confirmed;
    confirm.textContent = question || '';
    submit.textContent = confirmed ? 'Sí, añadir' : 'Añadir';
  };
  let typedStart = '';
  let lasting = false; // the times come from one of the durations
  const press = (chosen) => form.querySelectorAll('[data-minutes]').forEach((b) => b.setAttribute('aria-pressed', String(b === chosen)));
  if (!session) {
    form.addEventListener('input', (e) => {
      ask(null);
      if (e.target === form.elements.platform) return;
      if (e.target === form.elements.start) typedStart = form.elements.start.value;
      lasting = false;
      press(null);
    });
    form.querySelector('.sess-durations').addEventListener('click', (e) => {
      const button = e.target.closest('[data-minutes]');
      if (!button) return;
      [form.elements.start.value, form.elements.end.value] = timesOf(Number(button.dataset.minutes), typedStart);
      ask(null);
      fail('');
      lasting = true;
      press(button);
    });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    fail('');
    if (!form.elements.platform.value) return fail('Elige la plataforma');
    const problem = sessionProblem(form.elements.start.value, form.elements.end.value);
    if (problem) return fail(problem);
    if (!session && !confirmed && !lasting) return ask(confirmQuestion(game.name, form.elements.start.value, form.elements.end.value));
    const body = {
      platform: form.elements.platform.value,
      start_time: fromInputValue(form.elements.start.value),
      end_time: fromInputValue(form.elements.end.value),
    };
    try {
      if (session) await api(`/timers/${session.id}`, jsonRequest('PATCH', body));
      else await api('/timers/manual', jsonRequest('POST', { ...body, game_id: game.id }));
      modal.close();
      const start = new Date(form.elements.start.value);
      const end = new Date(form.elements.end.value);
      toast(`${session ? 'Sesión actualizada' : 'Sesión añadida'} (${formatDuration((end - start) / 1000)})`);
      await onChange();
    } catch (err) {
      fail(err.message);
    }
  });

  const remove = form.querySelector('[data-delete]');
  remove?.addEventListener('click', async () => {
    if (!remove.dataset.armed) {
      remove.dataset.armed = '1';
      remove.textContent = '¿Seguro? Pulsa otra vez';
      setTimeout(() => {
        if (remove.isConnected) { delete remove.dataset.armed; remove.textContent = 'Eliminar sesión'; }
      }, CONFIRM_MS);
      return;
    }
    try {
      await api(`/timers/${session.id}`, { method: 'DELETE' });
      modal.close();
      toast('Sesión eliminada');
      await onChange();
    } catch (err) {
      fail(err.message);
    }
  });
}
