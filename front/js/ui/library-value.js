// "Lo que has gastado" of Mis juegos: what the player paid for their games and what it comes to per hour, in total and
// game by game (the cheapest and the dearest per hour). GET /users/{username}/value: derived from the prices the player
// noted and their hours, and only theirs (the group sees a mean cost per hour of a game, never anybody's price).
import { api } from '../lib/api.js';
import { formatDuration } from '../lib/format.js';
import { html, mount } from '../lib/html.js';
import { gameHref } from '../lib/links.js';
import { euros, perHour } from '../lib/money.js';
import { iconChevron } from './icons.js';

const SHOWN = 5;

const tile = (label, value) => html`<div class="pf-stat"><div class="pf-stat-value">${value}</div><div class="pf-stat-label">${label}</div></div>`;

function list(title, games) {
  if (!games.length) return '';
  return html`
    <div class="pv-list">
      <h3>${title}</h3>
      ${games.map((g) => html`
        <div class="pv-item"><a class="game-link" href="${gameHref(g.game_id)}">${g.game_name}</a>
          <div class="pf-sub">${perHour(g.per_hour_cents)} · ${euros(g.price_cents)} por ${formatDuration(g.seconds)}</div></div>`)}
    </div>`;
}

/** Put the total in `button` (shown only for a player who noted some price) and its breakdown in `panel`, which the
 * button opens. Asked again after a change, what was open stays open. */
export async function showValue(button, panel, username) {
  let data;
  try {
    data = await api(`/users/${encodeURIComponent(username)}/value`);
  } catch {
    return;
  }
  button.hidden = !data?.priced_games;
  if (button.hidden) {
    panel.hidden = true;
    return;
  }
  const counted = data.games.filter((g) => g.per_hour_cents != null);
  mount(button, html`<span>Gastado: <strong>${euros(data.spent_cents)}</strong></span>${iconChevron()}`);
  mount(panel, html`
    <div><strong>Lo que has gastado</strong> <span class="pf-sub">En todos tus juegos. Solo lo ves tú</span></div>
    <section class="pf-stats" aria-label="Lo que has gastado">
      ${tile('Gastado', euros(data.spent_cents))}
      ${tile(`Juegos con precio (${data.counted_games} con tiempo)`, data.priced_games)}
      ${tile('Coste medio por hora', data.per_hour_cents == null ? '—' : perHour(data.per_hour_cents))}
    </section>
    <div class="pv-lists">
      ${list('Más rentables', counted.slice(0, SHOWN))}
      ${counted.length > SHOWN ? list('Menos rentables', [...counted].reverse().slice(0, SHOWN)) : ''}
    </div>
    <div class="pf-sub">El coste por hora cuenta los juegos con al menos media hora jugada.</div>`);
}
