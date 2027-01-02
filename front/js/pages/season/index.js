// Season page (#/season[/<year>|/total][/<ranking>]): the rankings of a season (the active players for the running one,
// everybody who took part for an older one), with a pill per season. It opens on a board with one line per ranking (who leads
// it and the place of whoever is looking) and each line opens its whole list: beside the board on a wide screen, in its
// place on a narrow one. One request (GET /statistics/rankings?season=) has them all, so moving between rankings asks
// nothing. Everything is derived from the sessions, the library and the achievements: nothing is stored.
import { api } from '../../lib/api.js';
import { html, mount } from '../../lib/html.js';
import { gameHref } from '../../lib/links.js';
import { FAME } from '../../lib/hall-of-fame.js';
import { barWidths, behind, isFameHash, participantsOf, rankingFromHash, rankingsOf, rankingsPath, rowsOf, seasonFromHash, seasonHref, splitRows, TOTAL } from '../../lib/season-stats.js';
import { available, current } from '../../lib/seasons.js';
import { hydratePhotos, playerAvatar } from '../../ui/avatar.js';
import { iconChevron } from '../../ui/icons.js';
import { infoTip } from '../../ui/info-tip.js';
import { fameView } from './fame.js';

export const active = null; // it belongs to no item of the top bar

const MEDALS = ['🥇', '🥈', '🥉'];
const medal = (place) => MEDALS[place - 1] ?? place;
const isGames = (ranking) => ranking.rows === 'games';

const cover = (e) => (e.image_url
  ? html`<img class="ss-cover" src="${e.image_url}" alt="" loading="lazy" />`
  : html`<span class="ss-cover ss-cover-empty" aria-hidden="true">🎮</span>`);

// What stands at the left of a name: the cover of a game, the avatar of a player.
const lead = (ranking, e) => (isGames(ranking) ? cover(e) : playerAvatar(e));

const titleOf = (season) => (season === FAME ? 'Salón de la fama' : season === TOTAL ? 'Total de todas las temporadas' : `Temporada ${season}`);

// A line of the board: the leader of a ranking and the place of whoever is looking (a ranking of games has none).
const boardLine = (ranking, { placed, rest }, season, myId, selected) => {
  const first = placed[0];
  const mine = isGames(ranking) ? -1 : placed.findIndex((e) => e.user_id === myId);
  const listed = mine >= 0 || rest.some((e) => e.user_id === myId);
  return html`
    <li><a class="ss-go" href="${seasonHref(season, ranking.id)}" data-ranking="${ranking.id}" ${selected ? html`aria-current="true"` : ''}>
      ${first ? lead(ranking, first) : html`<span class="ss-nobody" aria-hidden="true">–</span>`}
      <span class="ss-go-main">
        <span class="ss-go-title">${ranking.title}</span>
        <span class="ss-go-sub">${first ? html`<span class="ss-go-name">${first.name}</span><span class="ss-go-value"> · ${ranking.text(first)}</span>` : 'Nadie todavía'}</span>
      </span>
      ${listed ? html`
        <span class="ss-go-me">
          <span class="ss-go-place ${mine < 0 ? 'none' : ''}">${mine < 0 ? 'Sin puesto' : html`Tú, ${mine + 1}.º`}</span>
          ${mine < 0 ? '' : html`<span class="ss-go-sub">${ranking.text(placed[mine])}</span>`}
        </span>` : ''}
      <span class="ss-go-chevron" aria-hidden="true">${iconChevron()}</span>
    </a></li>`;
};

const line = (ranking, placed, i, width, myId) => {
  const e = placed[i];
  const me = !isGames(ranking) && e.user_id === myId;
  return html`
    <li class="ss-row ${me ? 'me' : ''}">
      <span class="ss-place" aria-label="Puesto ${i + 1}">${medal(i + 1)}</span>
      ${lead(ranking, e)}
      <div class="ss-main">
        <div class="ss-line">
          ${isGames(ranking)
            ? html`<a class="game-link ss-name" href="${gameHref(e.game_id)}">${e.name}</a>`
            : html`<span class="ss-name">${me ? 'Tú' : e.name}</span>`}
          <strong class="ss-value">${ranking.text(e)}</strong>
        </div>
        <div class="ss-bar" aria-hidden="true"><div class="ss-fill place-${Math.min(i + 1, 4)}" style="width: ${width}%"></div></div>
        ${me && i > 0 ? html`<span class="ss-gap">${behind(ranking, placed[i - 1], e)}</span>` : ''}
      </div>
    </li>`;
};

const list = (ranking, { placed, rest }, season, myId) => {
  const widths = barWidths(placed, ranking);
  return html`
    <section class="pf-card ss-detail" id="ss-${ranking.id}" aria-label="${ranking.title}">
      <a class="pf-set-back ss-back" href="${seasonHref(season)}"><span aria-hidden="true">${iconChevron()}</span>${titleOf(season)}</a>
      <div class="pf-info-head pf-info-title"><h2 class="ss-title" tabindex="-1">${ranking.title}</h2>${ranking.info ? infoTip(ranking.info, `Más información: ${ranking.title}`) : ''}</div>
      ${placed.length
        ? html`<ol class="ss-list">${placed.map((_, i) => line(ranking, placed, i, widths[i], myId))}</ol>`
        : html`<div class="pf-empty">Todavía no hay datos.</div>`}
      ${placed.length && rest.length ? html`<p class="ss-rest">${season === current() ? 'Sin nada todavía' : 'Sin nada'}: ${rest.map((e) => (e.user_id === myId ? 'tú' : e.name)).join(', ')}.</p>` : ''}
    </section>`;
};

const header = (season) => html`
  <h1 class="pf-title pg-title">${titleOf(season)}</h1>
  <div class="pf-season" role="group" aria-label="Temporada">${available().map((year) => html`
    <button type="button" class="pf-season-badge" data-season="${year}" aria-pressed="${String(year === season)}">${year}</button>`)}
    <button type="button" class="pf-season-badge" data-season="${TOTAL}" aria-pressed="${String(season === TOTAL)}">Total</button>
    <button type="button" class="pf-season-badge" data-season="${FAME}" aria-pressed="${String(season === FAME)}">Salón de la fama</button>
  </div>`;

let screen = null; // what answers to the address while the page is on screen

export function dispose() {
  screen = null;
}

/** The router offers a change of address first: the page takes the ones of its own, without being drawn again. */
export const follow = (hash) => screen?.(hash) ?? false;

export async function render({ main, user }) {
  const myId = user?.id;
  let latest = 0; // an answer to a season left meanwhile must not replace the one on screen
  let shown = null; // { season, sections } of the answer on screen; null while there is none

  function draw(hash) {
    const { season, sections } = shown;
    const open = rankingFromHash(hash, season);
    const selected = sections.find((s) => s.ranking.id === open) ?? sections[0]; // a wide screen always has one beside the board
    mount(main, html`
      <div class="ss-page ${open ? 'open' : ''}">
        <div class="ss-head">${header(season)}</div>
        <div class="ss-split">
          <ul class="pf-card ss-board">${sections.map((s) => boardLine(s.ranking, s.rows, season, myId, s === selected))}</ul>
          ${list(selected.ranking, selected.rows, season, myId)}
        </div>
      </div>`);
    hydratePhotos(main);
  }

  async function show(season) {
    const mine = ++latest;
    shown = null;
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
    shown = { season, sections: rankings.map((ranking) => ({ ranking, rows: splitRows(rowsOf(answer, ranking, players), ranking) })) };
    draw(location.hash);
  }

  const seasonAt = (hash) => (isFameHash(hash) ? FAME : seasonFromHash(hash));

  let fromBoard = false; // the ranking being opened was pressed on the board: going back is the browser's own "back"
  screen = (hash) => {
    if (!/^#\/season(\/|$)/.test(hash)) return false;
    const pressed = fromBoard;
    fromBoard = false;
    if (shown?.season !== seasonAt(hash)) {
      show(seasonAt(hash));
      return true;
    }
    draw(hash);
    if (pressed) {
      history.replaceState({ ...history.state, fromBoard: true }, '');
      // the line that had the focus is gone: it goes to what it opened, or stays on the board of a wide screen
      const board = main.querySelector('.ss-board');
      const target = getComputedStyle(board).display === 'none' ? main.querySelector('.ss-detail .ss-title') : board.querySelector('[aria-current]');
      target.focus({ preventScroll: true });
    }
    return true;
  };

  main.addEventListener('click', (e) => {
    if (e.target.closest('.ss-go')) {
      fromBoard = true;
      return;
    }
    if (e.target.closest('.ss-back') && history.state?.fromBoard) {
      e.preventDefault();
      history.back();
      return;
    }
    const pill = e.target.closest('[data-season]');
    if (!pill || pill.getAttribute('aria-pressed') === 'true') return;
    const season = pill.dataset.season === FAME ? FAME : Number(pill.dataset.season);
    // the address follows the pill (so it can be shared) without going through the router again; the ranking open stays open
    const open = rankingFromHash(location.hash, season);
    history.replaceState(null, '', seasonHref(season, open));
    show(season);
  });
  await show(seasonAt(location.hash));
}
