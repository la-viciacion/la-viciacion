// The pieces of a player's summary shared by the profile and the public player page: the season pills, the figures,
// the most played games and the latest achievements. `d` is what GET .../profile answers.
import { formatDate, formatDuration } from '../lib/format.js';
import { html } from '../lib/html.js';
import { DAY_RULE } from '../lib/day-rule.js';
import { gameHref } from '../lib/links.js';
import { infoTip } from './info-tip.js';
import { specialClass, specialTag } from '../lib/special.js';
import * as seasons from '../lib/seasons.js';
import { scoreBadge } from './score-badge.js';

// With `info`, an "i" sits beside the label; its popover opens under the whole row of tiles (css: .pf-stats)
export const statTile = (label, value, info) => html`
  <div class="pf-stat"><div class="pf-stat-label">${info ? html`<span class="pf-info-head">${label}${infoTip(info, `Más información: ${label}`)}</span>` : label}</div><div class="pf-stat-value">${value}</div></div>`;

// seconds -> hours with one decimal ("12,5"), enough for a tile
const hours = (seconds) => (seconds / 3600).toLocaleString('es-ES', { maximumFractionDigits: 1 });

// With `info`, an "i" sits beside the title and opens the explanation that would otherwise be a paragraph under it
export const titleView = (title, info) => (info
  ? html`<div class="pf-info-head pf-info-title"><h2 class="section-title">${title}</h2>${infoTip(info, `Más información: ${title}`)}</div><div class="section-line"></div>`
  : html`<h2 class="section-title">${title}</h2><div class="section-line"></div>`);
export const sectionTitle = (title, id, info) => html`<div class="section-header" ${id ? html`id="${id}"` : ''}>${titleView(title, info)}</div>`;

export const seasonName = (d) => (d.season === seasons.ALL ? 'todas las temporadas' : `temporada ${d.season}`);
export const seasonSuffix = (d) => (d.season === seasons.ALL ? '(total)' : `en ${d.season}`);

export function seasonPills(d) {
  return html`${seasons.choices(d.seasons).map(({ value, label }) => html`
    <button type="button" class="pf-season-badge" data-season="${value}" aria-pressed="${String(value === d.season)}">${value === seasons.ALL ? '' : html`<span class="pf-season-word">Temporada </span>`}${label}</button>`)}`;
}

export function statsView(d) {
  const s = d.stats;
  // a streak that is still running only makes sense for the running season or the total. It shares the tile of the best
  // one, so the figures are always six, in the same places
  const running = d.season === seasons.ALL || d.season === d.seasons[0];
  return html`
    ${statTile('Horas', hours(s.played_time))}
    ${statTile('Días', s.played_days, DAY_RULE)}
    ${statTile('Juegos', s.played_games)}
    ${statTile('Completados', s.completed_games)}
    ${running ? statTile('Racha actual', html`${s.current_streak} d <small>mejor ${s.best_streak} d</small>`, DAY_RULE) : statTile('Mejor racha', `${s.best_streak} d`, DAY_RULE)}
    ${statTile('Logros', s.achievements)}`;
}

function topGameRow(g, max) {
  const width = Math.max(3, Math.round((g.played_time / max) * 100));
  return html`
    <div class="pf-bar-row">
      <div class="pf-bar-label"><span><a class="game-link" href="${gameHref(g.game_id)}">${g.game_name}</a> ${scoreBadge(g.score)}</span><span>${formatDuration(g.played_time)}</span></div>
      <div class="pf-bar"><div style="width:${width}%"></div></div>
    </div>`;
}

export function topView(d) {
  const max = Math.max(1, ...d.top_games.map((g) => g.played_time));
  return d.top_games.length
    ? html`${d.top_games.map((g) => topGameRow(g, max))}`
    : html`<div class="pf-empty">Aún no hay tiempo registrado.</div>`;
}

/** `own`: it is the viewer's own profile ("no has conseguido") and not somebody else's. */
export function achievementsView(d, own = true) {
  // somebody else's secret ones that you lack are only counted, with no date, so nobody can tell who unlocked which
  const hidden = d.hidden_achievements || 0;
  const more = hidden ? html`<div class="pf-row"><div class="pf-row-main"><em>${hidden === 1 ? '+1 logro oculto' : `+${hidden} logros ocultos`}</em></div></div>` : '';
  return d.achievements.length || hidden
    ? html`${d.achievements.map((a) => html`<div class="pf-row${specialClass(a.special)}"><div class="pf-row-main"><strong>${a.title}</strong>${a.secret ? html` <span class="pf-tag secret">Secreto</span>` : ''}${specialTag(a.special) ? html` ${specialTag(a.special)}` : ''}</div><div class="pf-sub">${formatDate(a.date)}</div></div>`)}${more}`
    : html`<div class="pf-empty">${own ? 'Todavía no has conseguido logros.' : 'Todavía no ha conseguido logros.'}</div>`;
}
