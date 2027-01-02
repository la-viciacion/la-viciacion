// Profile page: a header (photo and name) and, below it, the layout of the admin panel: a side menu
// (a collapsible bar on a phone) with three sections so nothing needs a long scroll. Resumen is the
// default: the stats of a season (the running one, another one or the total of all, chosen with the
// pills), top games, achievements and, below them, the games of the selected season (see library.js).
// Mis juegos is the whole library with filters and a random rating; it loads the first time it is opened.
// Ajustes is the other: a list of screens, each with its own address (settings.js).
// The layout classes (adm-shell, adm-side, adm-nav...) are the admin's, so both look the same.
// All routes are /api/v1/users/{username}/...
import { api, loadAvatarUrl } from '../../lib/api.js';
import { createFolds, toggleFold } from '../../lib/fold.js';
import { html, mount } from '../../lib/html.js';
import { missingSteps } from '../../lib/profile-completeness.js';
import * as seasons from '../../lib/seasons.js';
import { showChallengesHistory } from '../../ui/challenges-history.js';
import { profileCard } from '../../ui/profile-invite.js';
import { iconChevron } from '../../ui/icons.js';
import { recapCard } from '../../ui/recap-invite.js';
import { achievementsView, sectionTitle, seasonName, seasonPills, seasonSuffix, statsView, titleView, topView } from '../../ui/profile-summary.js';
import { initAvatar } from './avatar.js';
import { flash } from './flash.js';
import { createLibrary } from './library.js';
import { LIST, createSettings, screenFromHash } from './settings.js';

export const active = 'profile';
export const mainClass = 'profile-main';

const TABS = [
  ['resumen', 'Resumen'],
  ['juegos', 'Mis juegos'],
  ['ajustes', 'Ajustes'],
];

const GAMES_FOLD = 'games';
const folds = createFolds('profile-folds'); // the games list the player has folded (remembered in this browser)

let main;
let user;
let tab; // the section on screen
let showSettings; // opens a screen of Ajustes, or its list with null (settings.js)
let avatarUrl;
let missing = []; // what the profile still lacks (lib/profile-completeness.js)
let recapsOpen = false; // the panel keeps the recaps open: the card of the profile is there every day
let opened; // tabs already initialised
let summaryGames; // the list of Resumen (the season on screen)
let myGames; // the list of Mis juegos (every season)
let onLogout;
let shown; // season asked for: a year, or seasons.ALL; null = the running one
let onScreen; // season on screen once resolved: a year, or seasons.ALL

const userPath = (suffix) => `/users/${encodeURIComponent(user.username)}/${suffix}`;

export async function render(ctx) {
  main = ctx.main;
  user = ctx.user;
  onLogout = ctx.onLogout;
  tab = null; // nothing is on screen until it has loaded
  await load();
}

const recapsAreOpen = () => api('/statistics/recap-access').then((access) => Boolean(access?.selectable), () => false);

async function load() {
  let data;
  let settings;
  [data, avatarUrl, recapsOpen, settings] = await Promise.all([api(userPath('profile')), loadAvatarUrl(user.username), recapsAreOpen(), api(userPath('settings'))]);
  if (!data) return;
  missing = missingSteps({ hasAvatar: Boolean(avatarUrl), settings });
  shown = null;
  onScreen = data.season;
  draw(data);
  opened = new Set();
  summaryGames = null;
  myGames = null;
  showSettings = null;
  showTab(tabFromHash());
}

const tabFromHash = () => {
  const id = location.hash.split('/')[2];
  return TABS.some(([tab]) => tab === id) ? id : TABS[0][0];
};

// Another address of the profile while it is on screen (js/main.js): inside Ajustes the page moves by itself, so opening a
// screen and going back need no reload. Anything else is drawn again.
export function follow(hash) {
  if (tab !== 'ajustes' || !hash.startsWith(LIST)) return false;
  openSettings(screenFromHash(hash));
  return true;
}

/** What was being typed is saved (the fields of Ajustes save when they are left). */
export function dispose() {
  if (main?.contains(document.activeElement)) document.activeElement.blur();
}

function openSettings(screen) {
  // on a phone a screen has its own way back: the bar of the sections is only over the list
  main.querySelector('.pf-shell').classList.toggle('pf-in-screen', screen !== null);
  showSettings(screen);
}

// Tabs do not touch the router: replaceState changes the URL without a hashchange.
function showTab(id) {
  tab = id;
  main.querySelectorAll('.pf-tab').forEach((button) => {
    const on = button.dataset.tab === id;
    button.classList.toggle('active', on);
    button.setAttribute('aria-selected', String(on));
    button.tabIndex = on ? 0 : -1;
    if (on) main.querySelector('#pfNavCurrent').textContent = button.textContent;
  });
  closeNav();
  main.querySelectorAll('.pf-panel').forEach((panel) => { panel.hidden = panel.id !== `pfPanel-${id}`; });
  if (id === 'ajustes') {
    showSettings ??= createSettings(main.querySelector('#pfPanel-ajustes'), { user, userPath, onLogout, onName: showName, onSaved: () => refreshCompleteness().catch(() => {}) });
    const screen = opened.has(id) ? null : screenFromHash(location.hash); // the section's button always leads to the list
    openSettings(screen);
    replaceHash(screen ? `${LIST}/${screen}` : LIST);
  } else {
    main.querySelector('.pf-shell').classList.remove('pf-in-screen');
    replaceHash(`#/profile/${id}`);
  }
  if (opened.has(id)) return;
  opened.add(id);
  if (id === 'resumen') showChallengesHistory(main.querySelector('#pfChallenges'), user.id, true);
  if (id === 'resumen') {
    summaryGames = createLibrary(main.querySelector('#pfLibrary'), { username: user.username, userId: user.id, season: onScreen, onChange: () => gamesChanged(summaryGames) });
    summaryGames.init();
  }
  if (id === 'juegos') {
    myGames = createLibrary(main.querySelector('#pfMyGames'), { username: user.username, userId: user.id, season: seasons.ALL, filterable: true, onChange: () => gamesChanged(myGames) });
    myGames.init();
  }
}

// the entry keeps what it knows (where it came from) when the address is already the right one
const replaceHash = (hash) => { if (location.hash !== hash) history.replaceState(null, '', hash); };

// The name was changed in Ajustes: the header and the top bar follow
function showName(name) {
  main.querySelector('#pfName').textContent = name;
  const navName = document.querySelector('.navbar-username');
  if (navName) navName.textContent = name;
}

function closeNav() {
  main.querySelector('.adm-side').classList.remove('open');
  main.querySelector('#pfSideToggle').setAttribute('aria-expanded', 'false');
}

function onTabKey(e) {
  const move = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
  if (!move) return;
  e.preventDefault();
  const tabs = [...main.querySelectorAll('.pf-tab')];
  const next = tabs[(tabs.indexOf(document.activeElement) + move + tabs.length) % tabs.length];
  showTab(next.dataset.tab);
  next.focus();
}

// Show another season (or the total) or, with no argument, refresh the one on screen after a change:
// only the numbers are redrawn, not the whole page.
async function refreshSummary(season = shown) {
  const data = await api(`${userPath('profile')}${season == null ? '' : `?season=${season}`}`);
  if (!data) return;
  const changed = data.season !== onScreen;
  shown = season;
  onScreen = data.season;
  mount(main.querySelector('#pfSeasons'), seasonPills(data));
  main.querySelector('#pfStats').setAttribute('aria-label', `Estadísticas: ${seasonName(data)}`);
  mount(main.querySelector('#pfStats'), statsView(data));
  mount(main.querySelector('#pfTopTitle'), titleView(`Más jugados ${seasonSuffix(data)}`));
  mount(main.querySelector('#pfTop'), topView(data));
  mount(main.querySelector('#pfAchTitle'), titleView(`Últimos logros ${seasonSuffix(data)}`));
  mount(main.querySelector('#pfAchievements'), achievementsView(data));
  mount(main.querySelector('#pfGamesTitle'), gamesTitle(data));
  if (changed && summaryGames) await summaryGames.showSeason(data.season);
}

// The photo or the city or birth date were saved: the card follows (the photo is known to be there, the rest is asked).
async function refreshCompleteness({ photo = false } = {}) {
  const settings = await api(userPath('settings'));
  missing = missingSteps({ hasAvatar: photo || !missing.includes('photo'), settings });
  mount(main.querySelector('#pfCompleteness'), profileCard(missing));
}

// A game changed in one of the two lists: the numbers of the summary and the other list follow.
async function gamesChanged(source) {
  await refreshSummary();
  const other = source === myGames ? summaryGames : myGames;
  if (other) await other.reload();
}

async function onSeason(e) {
  const pill = e.target.closest('[data-season]');
  if (!pill || pill.getAttribute('aria-pressed') === 'true') return;
  const value = pill.dataset.season === seasons.ALL ? seasons.ALL : Number(pill.dataset.season);
  try {
    await refreshSummary(value);
  } catch (err) {
    flash(main.querySelector('#pfAvatarMsg'), err.message);
  }
}

// ── Templates ───────────────────────────────────────────────
const gamesTitle = (d) => html`${titleView(`Juegos ${seasonSuffix(d)}`)}<span class="ach-chevron" aria-hidden="true">${iconChevron()}</span>`;

function avatar(d) {
  const initial = (d.user.name || d.user.username)[0].toUpperCase();
  return avatarUrl
    ? html`<img src="${avatarUrl}" alt="" class="pf-avatar" id="pfAvatar" />`
    : html`<div class="pf-avatar pf-avatar-placeholder" id="pfAvatar" aria-hidden="true">${initial}</div>`;
}

function draw(d) {
  mount(main, html`
    <div class="adm-shell pf-shell">
    <aside class="adm-side">
      <button class="adm-side-toggle" type="button" id="pfSideToggle" aria-expanded="false" aria-controls="pfNav">
        <span class="adm-side-burger" aria-hidden="true"></span>
        <span class="adm-side-text"><strong id="pfNavCurrent"></strong></span>
        <span class="adm-side-caret" aria-hidden="true"></span>
      </button>
      <nav class="adm-nav pf-tabs" id="pfNav" role="tablist" aria-orientation="vertical" aria-label="Secciones del perfil">
        ${TABS.map(([id, label]) => html`<button class="adm-nav-item pf-tab" role="tab" type="button" id="pfTab-${id}" aria-controls="pfPanel-${id}" data-tab="${id}">${label}</button>`)}
      </nav>
    </aside>

    <div class="pf-content">
    <section class="pf-panel" role="tabpanel" id="pfPanel-resumen" aria-labelledby="pfTab-resumen">
      <div class="pf-head">
        ${avatar(d)}
        <div class="pf-head-text">
          <h1 class="pf-title" id="pfName">${d.user.name || d.user.username}</h1>
          <div class="pf-sub">@${d.user.username}</div>
          <div class="pf-avatar-actions">
            <label class="pf-btn">Cambiar foto<input type="file" id="pfAvatarInput" accept="image/png,image/jpeg" hidden /></label>
            <span class="pf-msg" id="pfAvatarMsg" role="status"></span>
          </div>
        </div>
      </div>
      ${recapCard(new Date(), recapsOpen)}
      <div id="pfCompleteness">${profileCard(missing)}</div>
      <div class="pf-season" id="pfSeasons" role="group" aria-label="Temporada">${seasonPills(d)}</div>
      <section class="pf-stats" id="pfStats" aria-label="Estadísticas: ${seasonName(d)}">${statsView(d)}</section>
      <div class="pf-cols">
        <div>
          ${sectionTitle(`Más jugados ${seasonSuffix(d)}`, 'pfTopTitle')}
          <div class="pf-card" id="pfTop">${topView(d)}</div>
        </div>
        <div>
          ${sectionTitle(`Últimos logros ${seasonSuffix(d)}`, 'pfAchTitle')}
          <div class="pf-card" id="pfAchievements">${achievementsView(d)}</div>
        </div>
      </div>
      <section class="ach-block pf-games ${folds.has(GAMES_FOLD) ? 'folded' : ''}">
        <button type="button" class="section-header ach-fold" id="pfGamesTitle" data-fold="${GAMES_FOLD}" aria-expanded="${String(!folds.has(GAMES_FOLD))}">${gamesTitle(d)}</button>
        <div class="ach-content" id="pfLibrary"></div>
      </section>
      ${sectionTitle('Retos')}
      <div class="pf-card" id="pfChallenges"></div>
    </section>

    <section class="pf-panel" role="tabpanel" id="pfPanel-juegos" aria-labelledby="pfTab-juegos" hidden>
      ${sectionTitle('Mis juegos')}
      <div id="pfMyGames"></div>
    </section>

    <section class="pf-panel" role="tabpanel" id="pfPanel-ajustes" aria-labelledby="pfTab-ajustes" hidden></section>
    </div>
    </div>`);

  main.querySelector('#pfSideToggle').addEventListener('click', (e) => {
    const open = main.querySelector('.adm-side').classList.toggle('open');
    e.currentTarget.setAttribute('aria-expanded', String(open));
  });
  main.querySelector('.pf-tabs').addEventListener('click', (e) => {
    const button = e.target.closest('.pf-tab');
    if (button) showTab(button.dataset.tab);
  });
  main.querySelector('.pf-tabs').addEventListener('keydown', onTabKey);
  main.querySelector('#pfSeasons').addEventListener('click', onSeason);
  main.querySelector('#pfGamesTitle').addEventListener('click', (e) => toggleFold(folds, GAMES_FOLD, e.currentTarget.closest('.ach-block'), e.currentTarget));
  main.querySelector('#pfCompleteness').addEventListener('click', (e) => {
    if (!e.target.closest('[data-go]')) return;
    location.hash = `${LIST}/sobre-mi`;
  });
  initAvatar(main, { path: userPath('avatar'), onChange: () => refreshCompleteness({ photo: true }) });
}
