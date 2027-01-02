// Game page (#/game/<id>): what the group has done with a game. Who has it, their hours, completions and
// ratings, and your own rating. GET /games/{id}/overview; everything is derived, nothing is stored.
import { api } from '../../lib/api.js';
import { formatDate, formatDuration, formatRelative } from '../../lib/format.js';
import { html, mount } from '../../lib/html.js';
import { paceLines } from '../../lib/pace.js';
import { perHour } from '../../lib/money.js';
import { wantedBy } from '../../lib/wishlist.js';
import { setPageSubject } from '../../lib/page-subject.js';
import { hydratePhotos, playerAvatar } from '../../ui/avatar.js';
import { scoreBadge } from '../../ui/score-badge.js';
import { showExtras } from '../../ui/game-extras.js';
import { showGuide } from '../../ui/game-guide.js';
import { showSaga } from '../../ui/game-saga.js';
import { toast } from '../../ui/toast.js';
import { openRating } from '../home/rating.js';
import { showPlay } from './play.js';

export const active = null; // it belongs to no item of the navbar

let main;
let user;

const gameId = () => decodeURIComponent(location.hash.split('/')[2] || '');

const back = () => (history.length > 1 ? history.back() : (location.hash = '#'));

const tile = (label, value) => html`<div class="pf-stat"><div class="pf-stat-value">${value}</div><div class="pf-stat-label">${label}</div></div>`;

function playerRow(p) {
  const seasons = p.seasons.length > 1 ? `temporadas ${p.seasons.join(', ')}` : `temporada ${p.seasons[0]}`;
  return html`
    <li class="gm-player ${p.is_me ? 'me' : ''}">
      ${playerAvatar(p, p.playing ? 'live' : '')}
      <div class="gm-player-main">
        <div class="gm-player-name">${p.name}${p.is_me ? ' (tú)' : ''}
          ${p.is_active ? '' : html`<span class="pf-tag muted">Inactivo</span>`}
          ${p.playing ? html`<span class="pf-tag live">Jugando ahora</span>` : ''}
          ${p.completed ? html`<span class="pf-tag done">Completado${p.completions > 1 ? ` ×${p.completions}` : ''}</span>` : ''}
        </div>
        <div class="pf-sub">
          ${formatDuration(p.played_seconds)} · ${p.sessions} ${p.sessions === 1 ? 'sesión' : 'sesiones'} · ${seasons}${p.last_played ? ` · última: ${formatRelative(p.last_played)}` : ''}
        </div>
      </div>
      ${scoreBadge(p.score)}
    </li>`;
}

// RAWG gives dozens of tags, the most popular first: a few say what the game is, the rest are one press away
const TAGS_SHOWN = 6;
const tagPills = (list) => list.map((tag) => html`<span class="pf-tag muted">${tag}</span>`);

function draw(data) {
  const { game, summary, players } = data;
  setPageSubject(game.name);
  // RAWG repeats some genres among its tags (Indie, Action...): showing them twice says nothing more
  const known = new Set(game.genres.map((genre) => genre.toLowerCase()));
  const tags = (game.tags || []).filter((tag) => !known.has(tag.toLowerCase()));
  const mine = players.find((p) => p.is_me);
  // in early access its official launch (when it has one) is still to come: the date says so; the day it went in is the tag's
  const launch = game.release_date ? (game.early_access ? `lanzamiento oficial el ${formatDate(game.release_date)}` : formatDate(game.release_date)) : null;
  const details = [game.dev, launch,
    game.avg_time ? `se completa en unas ${formatDuration(game.avg_time)}` : null].filter(Boolean).join(' · ');

  mount(main, html`
    <button class="pf-btn gm-back" type="button" id="gmBack">← Volver</button>
    <div class="gm-top">
      <div class="gm-head">
        ${game.image_url
          ? html`<img src="${game.image_url}" alt="" class="gm-cover" />`
          : html`<div class="gm-cover gm-cover-placeholder" aria-hidden="true">🎮</div>`}
        <div>
          <h1 class="pf-title">${game.name}</h1>
          <div id="gmDesc"></div>
          ${game.is_dlc ? html`
            <div class="gm-dlc">
              <span class="pf-tag dlc">DLC</span>
              ${game.parent ? html`<span class="pf-sub">Contenido adicional de <a href="#/game/${encodeURIComponent(game.parent.id)}">${game.parent.name}</a></span>` : ''}
            </div>` : ''}
          <div class="gm-pills">
            <div class="gm-genres">${game.early_access ? html`<span class="pf-tag early" title="Aún sin lanzamiento oficial">Early access desde ${formatDate(game.early_access_date)}</span>` : ''}${game.genres.map((genre) => html`<span class="pf-tag muted">${genre}</span>`)}</div>
            ${tags.length ? html`<div class="gm-genres gm-tags" aria-label="Etiquetas">${tagPills(tags.slice(0, TAGS_SHOWN))}${tags.length > TAGS_SHOWN
              ? html`<button type="button" class="pf-tag muted gm-more" id="gmMoreTags" title="Ver todas las etiquetas">+${tags.length - TAGS_SHOWN}</button>` : ''}</div>` : ''}
          </div>
          ${details ? html`<div class="pf-sub gm-details">${details}</div>` : ''}
          <div id="gmMeta"></div>
          <div id="gmPlatforms"></div>
          <div class="gm-start" id="gmPlay"></div>
          <div class="gm-actions" id="gmActions">
            <span id="gmOutside" class="gm-outside"></span>
            ${(game.links || []).filter((link) => link.name === 'IGDB').map((link) => html`<a class="pf-btn gm-source-btn" href="${link.url}" target="_blank" rel="noopener noreferrer">Ver en ${link.name} <span aria-hidden="true">↗</span></a>`)}
          </div>
        </div>
      </div>
      <div id="gmMedia"></div>
    </div>

    <div id="gmGuide"></div>

    <div class="gm-body">
    <div class="gm-col-you">
    <div class="section-header gm-you-title"><h2 class="section-title">Tu partida</h2><div class="section-line"></div></div>
    ${mine ? html`
      <section class="pf-stats gm-you-stats" aria-label="Tu partida">
        ${data.pace ? tile('Tu tiempo', formatDuration(data.pace.seconds)) : ''}
        <button class="pf-stat gm-rate" type="button" id="gmRate" title="${mine.score == null ? 'Puntuar este juego' : 'Cambiar tu nota'}">
          <div class="pf-stat-value">${mine.score == null ? 'Puntuar' : scoreBadge(mine.score)}</div>
          <div class="pf-stat-label">Tu nota <span aria-hidden="true">✎</span></div>
        </button>
      </section>
      ${paceLines(data.pace).length > 1 ? html`
        <div class="gm-pace" id="gmPace">${paceLines(data.pace).slice(1).map((line) => html`<span class="pf-sub">${line}</span>`)}</div>` : ''}` : html`
      <div class="pf-card gm-you-row">
        <div>${data.wished ? 'Está en tu lista de deseados.' : html`<span class="pf-sub">No lo tienes en tu biblioteca.</span>`}</div>
        <button class="pf-btn" type="button" id="gmWish">${data.wished ? 'Quitar de mi lista' : 'Añadir a mi lista'}</button>
      </div>`}
    </div>

    <div class="gm-col-group">
    <div class="section-header gm-group-title"><h2 class="section-title">En el grupo</h2><div class="section-line"></div></div>
    <section class="pf-stats" aria-label="El grupo y este juego">
      ${tile('Jugadores', summary.players)}
      ${tile('Horas del grupo', formatDuration(summary.played_seconds))}
      ${tile('Completados', summary.completed_by)}
      ${tile(summary.score_count ? `Nota del grupo (${summary.score_count})` : 'Nota del grupo', summary.score_count ? scoreBadge(Math.round(summary.score_mean)) : '—')}
      ${data.cost_per_hour ? tile(`Coste por hora (${data.cost_per_hour.contributors})`, perHour(data.cost_per_hour.per_hour_cents)) : ''}
    </section>
    ${data.wanted_by.length ? html`<div class="gm-wanted">${wantedBy(data.wanted_by)}</div>` : ''}

    <div class="gm-lower">
      <div>
        <div class="section-header"><h2 class="section-title">Quién lo juega</h2><div class="section-line"></div></div>
        ${players.length
          ? html`<ul class="gm-players pf-card">${players.map(playerRow)}</ul>`
          : html`<div class="pf-empty">Nadie del grupo lo tiene todavía.</div>`}
      </div>
      <div id="gmSaga"></div>
    </div>
    </div>
    </div>`); // wide screen: yours on the left, the group on the right; on a phone one column, the guide first, full width, right after the media

  hydratePhotos(main);
  main.querySelector('#gmMoreTags')?.addEventListener('click', () => mount(main.querySelector('.gm-tags'), html`${tagPills(tags)}`));
  showExtras({ head: main.querySelector('#gmOutside'), desc: main.querySelector('#gmDesc'), meta: main.querySelector('#gmMeta'), platforms: main.querySelector('#gmPlatforms'), media: main.querySelector('#gmMedia') }, game); // Steam and RAWG too
  showPlay(main.querySelector('#gmPlay'), { id: game.id, name: game.name }, user, load);
  showGuide(main.querySelector('#gmGuide'), game); // only if the API says the guide is on
  showSaga(main.querySelector('#gmSaga'), game.id); // the sources may take a while: the page does not wait for them
  main.querySelector('#gmBack').addEventListener('click', back);
  main.querySelector('#gmWish')?.addEventListener('click', () => toggleWish(game.id, data.wished));
  main.querySelector('#gmRate')?.addEventListener('click', () => openRating({
    username: user.username, game: { id: game.id, name: game.name }, current: mine.score, onSaved: load,
  }));
}

async function toggleWish(id, wished) {
  try {
    const [username, game] = [user.username, id].map(encodeURIComponent);
    if (wished) await api(`/users/${username}/wishlist/${game}`, { method: 'DELETE' });
    else await api(`/users/${username}/wishlist/${game}`, { method: 'PUT' });
    await load();
  } catch (err) {
    toast(err.message, 'err');
  }
}

async function load() {
  try {
    const data = await api(`/games/${encodeURIComponent(gameId())}/overview`);
    if (data) draw(data);
  } catch (err) {
    mount(main, html`<button class="pf-btn gm-back" type="button" id="gmBack">← Volver</button><div class="pf-empty">${err.status === 404 ? 'Este juego no existe.' : err.message}</div>`);
    main.querySelector('#gmBack').addEventListener('click', back);
  }
}

export async function render(ctx) {
  main = ctx.main;
  user = ctx.user;
  await load();
}
