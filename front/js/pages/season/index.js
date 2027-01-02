// Season page (#/season[/<year>]): the rankings of a season (the active players for the running one, everybody who took part for an older one), the running one by default, with a pill
// per season to look at the older ones. One request (GET /statistics/rankings?season=); everything is derived from the
// sessions, the library and the achievements: nothing is stored. Each ranking is a card: a small podium with
// the first three and the others as bars under it.
import { api } from '../../lib/api.js';
import { html, mount } from '../../lib/html.js';
import { gameHref } from '../../lib/links.js';
import { FAME } from '../../lib/hall-of-fame.js';
import { barWidths, isFameHash, participantsOf, podiumOrder, rankingsOf, rankingsPath, rowsOf, seasonFromHash, splitRows, TOTAL } from '../../lib/season-stats.js';
import { available, current } from '../../lib/seasons.js';
import { hydratePhotos, playerAvatar } from '../../ui/avatar.js';
import { infoTip } from '../../ui/info-tip.js';
import { fameView } from './fame.js';

export const active = null; // it belongs to no item of the top bar

const MEDALS = ['🥇', '🥈', '🥉'];
const isGames = (ranking) => ranking.rows === 'games';

// What stands beside a name: the cover of a game, the avatar of a player.
const lead = (ranking, e) => {
  if (!isGames(ranking)) return playerAvatar(e);
  return e.image_url
    ? html`<img class="ss-cover" src="${e.image_url}" alt="" loading="lazy" />`
    : html`<div class="ss-cover ss-cover-empty" aria-hidden="true">🎮</div>`;
};

const isMe = (ranking, e, myId) => !isGames(ranking) && e.user_id === myId;
const nameOf = (ranking, e, myId) => (isGames(ranking)
  ? html`<a class="game-link ss-name" href="${gameHref(e.game_id)}">${e.name}</a>`
  : html`<span class="ss-name">${isMe(ranking, e, myId) ? 'Tú' : e.name}</span>`);

// The first three: second, first, third. The medal hangs from the picture, so each step is only as tall as it needs.
const podium = (ranking, rows, myId) => html`
  <div class="ss-podium">
    ${podiumOrder(rows).map((i) => html`
      <div class="ss-step place-${i + 1} ${isMe(ranking, rows[i], myId) ? 'me' : ''}">
        <span class="ss-pic">${lead(ranking, rows[i])}<span class="ss-medal" role="img" aria-label="Puesto ${i + 1}">${MEDALS[i]}</span></span>
        ${nameOf(ranking, rows[i], myId)}
        <strong class="ss-value">${ranking.text(rows[i])}</strong>
        <div class="ss-pedestal" aria-hidden="true"></div>
      </div>`)}
  </div>`;

const line = (ranking, e, place, width, myId) => html`
  <li class="ss-row ${isMe(ranking, e, myId) ? 'me' : ''}">
    <span class="ss-place" aria-label="Puesto ${place}">${place}</span>
    ${lead(ranking, e)}
    <div class="ss-main">
      <div class="ss-line">${nameOf(ranking, e, myId)}<strong class="ss-value">${ranking.text(e)}</strong></div>
      <div class="ss-bar" aria-hidden="true"><div class="ss-fill" style="width: ${width}%"></div></div>
    </div>
  </li>`;

const card = (ranking, answer, players, season, myId) => {
  const { placed, rest } = splitRows(rowsOf(answer, ranking, players), ranking);
  const widths = barWidths(placed, ranking);
  return html`
    <section class="pf-card ss-card" id="ss-${ranking.id}" aria-label="${ranking.title}">
      ${ranking.info
        ? html`<div class="pf-info-head pf-info-title"><h2 class="ss-title">${ranking.title}</h2>${infoTip(ranking.info, `Más información: ${ranking.title}`)}</div>`
        : html`<h2 class="ss-title">${ranking.title}</h2>`}
      ${placed.length ? podium(ranking, placed, myId) : html`<div class="pf-empty">Todavía no hay datos.</div>`}
      ${placed.length > 3 ? html`<ol class="ss-list" start="4">${placed.slice(3).map((e, i) => line(ranking, e, i + 4, widths[i + 3], myId))}</ol>` : ''}
      ${placed.length && rest.length ? html`<p class="ss-rest">${season === current() ? 'Sin nada todavía' : 'Sin nada'}: ${rest.map((e) => (e.user_id === myId ? 'tú' : e.name)).join(', ')}.</p>` : ''}
    </section>`;
};

const header = (season) => html`
  <h1 class="pf-title pg-title">${season === FAME ? 'Salón de la fama' : season === TOTAL ? 'Total de todas las temporadas' : `Temporada ${season}`}</h1>
  <div class="pf-season" role="group" aria-label="Temporada">${available().map((year) => html`
    <button type="button" class="pf-season-badge" data-season="${year}" aria-pressed="${String(year === season)}">${year}</button>`)}
    <button type="button" class="pf-season-badge" data-season="${TOTAL}" aria-pressed="${String(season === TOTAL)}">Total</button>
    <button type="button" class="pf-season-badge" data-season="${FAME}" aria-pressed="${String(season === FAME)}">Salón de la fama</button>
  </div>`;

export async function render({ main, user }) {
  let latest = 0; // an answer to a season left meanwhile must not replace the one on screen

  async function show(season) {
    const mine = ++latest;
    mount(main, html`${header(season)}<div class="pf-empty">Cargando…</div>`);
    let answer;
    try {
      answer = await api(season === FAME ? '/statistics/hall-of-fame' : rankingsPath(season));
    } catch {
      if (mine === latest) mount(main, html`${header(season)}<div class="pf-empty">No se han podido cargar los rankings.</div>`);
      return;
    }
    if (mine !== latest) return;
    if (season === FAME) {
      mount(main, html`${header(FAME)}${fameView(answer)}`);
      hydratePhotos(main);
      return;
    }
    const rankings = rankingsOf(season);
    // an older season lists everybody who took part, active today or not
    const players = season === current() ? null : participantsOf(answer, rankings);
    mount(main, html`
      ${header(season)}
      <div class="ss-grid">${rankings.map((ranking) => card(ranking, answer, players, season, user?.id))}</div>`);
    hydratePhotos(main);
  }

  main.addEventListener('click', (e) => {
    const pill = e.target.closest('[data-season]');
    if (!pill || pill.getAttribute('aria-pressed') === 'true') return;
    const season = pill.dataset.season === FAME ? FAME : Number(pill.dataset.season);
    // the address follows the pill (so it can be shared) without going through the router again
    history.replaceState(null, '', season === current() ? '#/season' : season === TOTAL ? '#/season/total' : `#/season/${season}`);
    show(season);
  });
  await show(isFameHash(location.hash) ? FAME : seasonFromHash(location.hash));
}
