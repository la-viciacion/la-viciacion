// Page shell shared by every logged-in page: navbar + <main>.
import { api, loadAvatarUrl } from '../lib/api.js';
import { html, mount } from '../lib/html.js';
import { skinFor } from '../lib/easter-eggs.js';
import { knownBirthDate } from './birthday.js';
import { startPresence } from '../lib/presence.js';
import { activeItem, bottomTabs, groupTabs, sectionOf } from '../lib/menu.js';
import * as icons from './icons.js';
import { iconBell, iconHome, iconMenu, iconSearch, iconShield } from './icons.js';
import { mountMenu } from './menu.js';
import { mountPlayButton } from './play-button.js';
import { mountPlaying } from './playing.js';
import { mountRunning } from './running.js';
import { mountSearch } from './search.js';

const app = () => document.getElementById('app');

/** Full-screen spinner while a page loads. */
export function showLoading() {
  mount(app(), html`<div id="loading-overlay"><div class="spinner"></div></div>`);
}

/** What a screen shows when it could not load (no connection, the server failing). The session is kept: a
 * passing failure must not log anybody out. Without `container` it takes the whole screen. */
export function showLoadError({ container = app(), onRetry, onLogout }) {
  mount(container, html`
    <div class="load-error" role="alert">
      <span class="load-error-icon" aria-hidden="true">⚠️</span>
      <p>No se ha podido cargar la página. Comprueba la conexión e inténtalo de nuevo.</p>
      <div class="load-error-actions">
        <button type="button" class="primary" data-retry>Reintentar</button>
        <button type="button" data-logout>Cerrar sesión</button>
      </div>
    </div>`);
  container.querySelector('[data-retry]').addEventListener('click', onRetry);
  container.querySelector('[data-logout]').addEventListener('click', onLogout);
}

/** Swap an avatar placeholder (or an older picture) for the picture at `url`, keeping its classes and id. */
export function showAvatar(el, url) {
  if (!el?.isConnected || !url) return;
  const img = document.createElement('img');
  img.src = url;
  img.alt = '';
  img.className = el.className.replace(/\s*(navbar|pf)-avatar-placeholder/, '').trim();
  if (el.id) img.id = el.id;
  el.replaceWith(img);
}

function navbar(user, active) {
  const initial = (user.name?.[0] || user.username[0]).toUpperCase();
  const skin = skinFor(new Date(), knownBirthDate(user));
  // an icon on a phone, the icon and the word on a wide screen; the label is always there for screen readers
  const link = (href, id, label, icon) => html`<a href="${href}" class="navbar-link ${active === id ? 'active' : ''}" aria-label="${label}" title="${label}">${icon}<span class="navbar-link-text">${label}</span></a>`;
  return html`
    <nav class="navbar" role="navigation" aria-label="Navegación principal">
      <div class="navbar-left">
        <button class="menu-btn" id="menuBtn" type="button" aria-label="Abrir el menú" aria-haspopup="dialog" aria-expanded="false" aria-controls="menuPanel">${iconMenu()}</button>
        <a href="#" class="navbar-brand ${skin ? `skin-${skin}` : ''}" aria-label="La Viciación inicio">
          <img src="assets/icons/icon-64.png" alt="" class="navbar-logo" aria-hidden="true" />
          La Viciación
        </a>
      </div>
      <div class="navbar-actions">
        <div class="playing-slot" id="playingSlot"></div>
        <button type="button" class="navbar-link navbar-search" data-search aria-label="Buscar" title="Buscar ( / )">${iconSearch()}<span class="navbar-link-text">Buscar</span></button>
        <span class="navbar-home">${link('#', 'home', 'Inicio', iconHome())}</span>
        <a href="#/notifications" class="navbar-link bell ${active === 'notifications' ? 'active' : ''}" aria-label="Avisos" title="Avisos">${iconBell()}<span class="navbar-link-text">Avisos</span><span class="bell-badge" id="bellBadge" hidden></span></a>
        <a href="#/profile" class="navbar-user ${active === 'profile' ? 'active' : ''}" title="Mi perfil (@${user.username})">
          <div class="navbar-avatar navbar-avatar-placeholder" aria-hidden="true">${initial}</div>
          <span class="navbar-username">${user.name || user.username}</span>
        </a>
        ${user.is_admin ? link('#/admin', 'admin', 'Panel de administración', iconShield()) : ''}
      </div>
    </nav>`;
}

// The bar at the foot of a phone (hidden on a wide screen, where the top bar and the menu do the same): three
// sections, the search and, in the middle, the button to play. A tab leads to the main page of its section and is lit on any of them.
function bottomBar() {
  const current = sectionOf(activeItem(location.hash));
  const tab = (t) => html`<a class="bottom-tab ${current === t.id ? 'active' : ''}" href="${t.href}" ${current === t.id ? html`aria-current="page"` : ''}>${icons[t.icon]()}<span>${t.label}</span></a>`;
  const [home, group, games] = bottomTabs();
  return html`
    <nav class="bottom-bar" aria-label="Secciones">
      ${tab(home)}${tab(group)}
      <button type="button" class="bottom-tab bottom-play" id="playBtn"></button>
      ${tab(games)}
      <button type="button" class="bottom-tab" data-search aria-label="Buscar">${iconSearch()}<span>Buscar</span></button>
    </nav>`;
}

// The pages of the group at the top of each of them, on a phone (a wide screen has the menu).
function groupNav() {
  const tabs = groupTabs(location.hash);
  if (!tabs.length) return '';
  const current = activeItem(location.hash);
  return html`
    <nav class="group-tabs" aria-label="Grupo">${tabs.map((t) => html`<a href="${t.href}" ${current === t.id ? html`aria-current="page"` : ''}>${t.label}</a>`)}</nav>`;
}

/** Show how many notices are unread on the bell (nothing when there are none or the count cannot be read). */
export function setUnread(count) {
  const badge = document.getElementById('bellBadge');
  if (!badge) return;
  badge.hidden = !count;
  badge.textContent = count > 99 ? '99+' : String(count || '');
}

/**
 * Render navbar + main and return the <main> element.
 * `mainClass` adds a page-specific modifier (e.g. "admin-main").
 */
export function renderShell({ user, active, mainClass = '', onLogout }) {
  mount(app(), html`
    <div class="home-page">
      ${navbar(user, active)}
      <div class="running-slot" id="runningSlot"></div>
      <div class="notice-slot" id="noticeSlot"></div>
      ${groupNav()}
      <main class="home-main ${mainClass}"></main>
      ${bottomBar()}
    </div>`);
  mountMenu(document.getElementById('menuBtn'), { user, onLogout });
  mountSearch(app(), user);
  mountPlaying(document.getElementById('playingSlot'), user);
  mountPlayButton(document.getElementById('playBtn'), user);
  if (active !== 'home') mountRunning(document.getElementById('runningSlot'), user);
  startPresence();
  api('/notifications/unread').then((data) => data && setUnread(data.unread)).catch(() => {});
  // the initial first and the picture when it arrives: nothing waits for it (once loaded it comes from memory)
  const placeholder = app().querySelector('.navbar-avatar');
  loadAvatarUrl(user.username).then((url) => showAvatar(placeholder, url));
  return app().querySelector('main');
}
