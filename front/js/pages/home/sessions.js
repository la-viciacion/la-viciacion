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
const MAX_MINUTES = MAX_MS / 60_000;
const HOW_LONG_HINT = 'Cuenta hasta ahora mismo o, si has puesto el inicio, desde él.';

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

/** What the field of the minutes holds: null when empty, undefined when it is not a whole number of minutes of up to 24 hours. */
export function minutesOf(text) {
  const value = text.trim();
  if (!value) return null;
  const minutes = /^\d+$/.test(value) ? Number(value) : 0;
  return minutes >= 1 && minutes <= MAX_MINUTES ? minutes : undefined;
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
        <div class="sess-how-long">
          <label>¿Cuántos minutos has jugado?
            <input class="sess-input" name="minutes" inputmode="numeric" maxlength="4" placeholder="Por ejemplo, 90" autocomplete="off" aria-describedby="sessHowLongHint" /></label>
          <span class="sess-hint" id="sessHowLongHint" role="status">${HOW_LONG_HINT}</span>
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

  // A new session asks first how much time it adds, and again if a time changes. The minutes already answer that.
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
  let lasting = false; // the times come from the minutes
  if (!session) {
    const { start, end, minutes, platform: platformField } = form.elements;
    const howLong = form.querySelector('#sessHowLongHint');
    form.addEventListener('input', (e) => {
      if (e.target === platformField) return;
      ask(null);
      fail('');
      if (e.target === start) typedStart = start.value;
      if (e.target === end) minutes.value = ''; // the two times say it now
      const lasted = minutesOf(minutes.value);
      if (lasted) [start.value, end.value] = timesOf(lasted, typedStart);
      else if (lasting && e.target !== end) [start.value, end.value] = [typedStart, '']; // what the minutes had filled goes with them
      lasting = Boolean(lasted);
      howLong.textContent = lasted ? `${formatDuration(lasted * 60)}, de ${start.value.slice(11)} a ${end.value.slice(11)}` : HOW_LONG_HINT;
    });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    fail('');
    if (!form.elements.platform.value) return fail('Elige la plataforma');
    if (!session && minutesOf(form.elements.minutes.value) === undefined) return fail(`Los minutos tienen que ser un número entero, del 1 al ${MAX_MINUTES} (24 horas)`);
    if (!session && !form.elements.start.value && !form.elements.end.value) return fail('Indica los minutos, o el inicio y el fin');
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
