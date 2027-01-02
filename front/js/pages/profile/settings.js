// The Ajustes tab: a list, like the settings of a phone, where each row opens its own screen (#/profile/ajustes/<screen>).
// What is changed in a screen is saved by itself; only what the player signs in with and the AI keys have a button.
// A screen is loaded the first time it is opened.
import { html, mount } from '../../lib/html.js';
import { iconBell, iconBulb, iconChevron, iconGamepad, iconLock, iconPerson, iconProfile } from '../../ui/icons.js';
import { initAbout } from './about.js';
import { initAccount, initSecurity } from './account.js';
import { initAi } from './ai.js';
import { initChatBubble } from './chat-bubble.js';
import { initData } from './data.js';
import { initGameIds } from './game-ids.js';
import { initNotifications } from './notifications.js';
import { initPreferences } from './preferences.js';
import { initPush } from './push.js';

// Off: the "Jugando ahora" preference is not offered in the profile. Its form (preferences.js), the API
// setting and the filter on the navbar chip stay, so turning this on brings the option back.
const SHOW_PLAYING_OPTION = false;

export const LIST = '#/profile/ajustes';

export const SCREENS = [
  { id: 'cuenta', title: 'Cuenta', hint: 'Nombre, email, Telegram y tus datos', icon: iconProfile },
  { id: 'sobre-mi', title: 'Sobre mí', hint: 'Ciudad y fecha de nacimiento', icon: iconPerson },
  { id: 'ids', title: 'IDs de juego', hint: 'Nintendo, Xbox, PlayStation, Steam y Discord', icon: iconGamepad },
  { id: 'avisos', title: 'Notificaciones', hint: 'Qué avisos recibes y por dónde', icon: iconBell },
  { id: 'ia', title: 'Mi IA', tag: 'beta', hint: 'Tus claves, el botón del chat y tu gasto', icon: iconBulb },
  { id: 'seguridad', title: 'Seguridad', hint: 'Contraseña y cerrar sesión', icon: iconLock },
];

// addresses of when these were the tabs of one page: links that are around still open something
const MOVED = { perfil: 'cuenta', datos: 'cuenta' };

/** The screen an address asks for, or null for the list. */
export function screenFromHash(hash) {
  const id = hash.split('/')[3];
  return SCREENS.find((s) => s.id === (MOVED[id] ?? id))?.id ?? null;
}

/** Draws the list into `el` and returns `show(screen)`, which opens a screen, or the list with null. */
export function createSettings(el, { user, userPath, onLogout, onName, onSaved }) {
  const path = userPath('settings');
  const opened = new Set();

  // each part of a screen has its own element; one that fails to load leaves the others alone
  const parts = (panel, ...inits) => inits.forEach((init) => {
    const part = document.createElement('div');
    part.className = 'pf-set-part';
    panel.append(part);
    Promise.resolve().then(() => init(part)).catch((err) => mount(part, html`<div class="pf-msg err">${err.message}</div>`));
  });
  const LOAD = {
    cuenta: (panel) => parts(panel, (p) => initAccount(p, { user, userPath, onName }), (p) => initData(p, { username: user.username })),
    'sobre-mi': (panel) => parts(panel, (p) => initAbout(p, { path, onSaved }), ...(SHOW_PLAYING_OPTION ? [(p) => initPreferences(p, { path })] : [])),
    ids: (panel) => parts(panel, (p) => initGameIds(p, { path })),
    avisos: (panel) => parts(panel, (p) => initNotifications(p, { path }), initPush),
    ia: (panel) => parts(panel, (p) => {
      const chatBubble = document.createElement('div');
      initChatBubble(chatBubble, { path }).catch(() => {});
      return initAi(p, { username: user.username, chatBubble });
    }),
    seguridad: (panel) => parts(panel, (p) => initSecurity(p, { userPath, onLogout })),
  };

  const tag = (s) => (s.tag ? html` <span class="pf-set-tag">${s.tag}</span>` : '');
  mount(el, html`
    <div data-list>
      <h1 class="pf-title">Ajustes</h1>
      <nav class="pf-set-list" aria-label="Ajustes">
        ${SCREENS.map((s) => html`
          <a class="pf-set-row" href="${LIST}/${s.id}">
            <span class="pf-set-icon" aria-hidden="true">${s.icon()}</span>
            <span class="pf-set-text"><strong>${s.title}${tag(s)}</strong><span class="pf-sub">${s.hint}</span></span>
            <span class="pf-set-go" aria-hidden="true">${iconChevron()}</span>
          </a>`)}
      </nav>
    </div>
    ${SCREENS.map((s) => html`
      <section data-screen="${s.id}" aria-labelledby="pfSet-${s.id}" hidden>
        <a class="pf-set-back" href="${LIST}"><span aria-hidden="true">${iconChevron()}</span>Ajustes</a>
        <h1 class="pf-title" id="pfSet-${s.id}" tabindex="-1">${s.title}${tag(s)}</h1>
        <div data-body></div>
      </section>`)}`);

  // Coming from the list, "Ajustes" is the same as the phone's back: the history does not grow with each visit
  let fromRow = false;
  el.addEventListener('click', (e) => {
    if (e.target.closest('.pf-set-row')) fromRow = !(e.ctrlKey || e.metaKey || e.shiftKey); // those open it somewhere else
    if (!e.target.closest('.pf-set-back') || !history.state?.fromList) return;
    e.preventDefault();
    history.back();
  });

  let shown;
  return function show(screen) {
    if (el.contains(document.activeElement)) document.activeElement.blur(); // what was being typed is saved
    const from = shown;
    shown = screen;
    if (screen && fromRow) history.replaceState({ ...history.state, fromList: true }, '');
    fromRow = false;
    el.querySelector('[data-list]').hidden = screen !== null;
    el.querySelectorAll('[data-screen]').forEach((panel) => { panel.hidden = panel.dataset.screen !== screen; });
    if (screen && !opened.has(screen)) {
      opened.add(screen);
      LOAD[screen](el.querySelector(`[data-screen="${screen}"] [data-body]`));
    }
    if (from === undefined || from === screen) return;
    if (screen) el.querySelector(`#pfSet-${screen}`).focus({ preventScroll: true });
    else el.querySelector(`[href="${LIST}/${from}"]`).focus({ preventScroll: true });
  };
}
