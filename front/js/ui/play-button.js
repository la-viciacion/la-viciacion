// The button in the middle of the bottom bar of a phone: what the app is for, from any page. It opens two bubbles over it,
// a new timer and a session by hand; while a timer of yours runs (the API allows one) it says so and leads to its card on
// the home. The state is the shared one of "playing now" (lib/presence.js), so it costs no request.
import { closeOnBack } from '../lib/close-on-back.js';
import { html, mount } from '../lib/html.js';
import { ensurePlatforms } from '../lib/platforms.js';
import { current, refresh, subscribe } from '../lib/presence.js';
import { iconClose, iconGamepad, iconPencil, iconPlay } from './icons.js';
import { closeAllModals } from './modal.js';
import { toast } from './toast.js';

const face = (icon, label) => html`<span class="bottom-play-ico">${icon}</span><span>${label}</span>`;

const bubbles = () => html`
  <button type="button" class="play-bubble" data-flow="timer"><span class="play-bubble-ico">${iconPlay()}</span>Nuevo timer</button>
  <button type="button" class="play-bubble" data-flow="manual"><span class="play-bubble-ico">${iconPencil()}</span>Sesión manual</button>`;

// Loaded when the bubbles open: most pages do not need the home's flows
const loadFlows = () => Promise.all([
  import('../pages/home/game-picker.js'), import('../pages/home/sessions.js'), import('../pages/home/timer.js'), ensurePlatforms().catch(() => null),
]);

async function start(flow, user) {
  const [picker, sessions, timer] = await loadFlows();
  // the home and the page of a game have set these up with what has to be drawn again there; elsewhere the bar of the timer is all
  if (!document.querySelector('[data-timer-page]')) {
    timer.initTimer({ userId: user.id, onChange: refresh });
    picker.initGamePicker(user.id);
    sessions.initSessions({ userId: user.id, onChange: refresh });
  }
  window.addEventListener('hashchange', closeAllModals, { once: true }); // the picker does not stay over another page
  if (flow === 'manual') sessions.openManualSession();
  else picker.startTimerFlow();
}

export function mountPlayButton(button, user) {
  let playing = null;
  let close = null; // what closes the bubbles, while they are open

  const paint = () => {
    button.classList.toggle('playing', playing);
    button.setAttribute('aria-label', playing ? 'Ver tu timer en marcha' : 'Jugar: nuevo timer o sesión manual');
    mount(button, playing ? face(iconGamepad(), 'Jugando') : face(close ? iconClose() : iconPlay(), 'Jugar'));
    if (playing) button.removeAttribute('aria-expanded');
    else button.setAttribute('aria-expanded', String(Boolean(close)));
  };

  const open = (byKeyboard) => {
    const menu = document.createElement('div');
    menu.className = 'play-menu';
    mount(menu, bubbles());
    button.parentElement.before(menu); // under the bar, which stays lit, and over everything else
    // pressing anywhere else closes them: the veil, which takes the press, or a tab, which also does its own
    const onPress = (e) => { if (!button.contains(e.target) && !e.target.closest('.play-bubble')) close?.(); };
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      close?.();
      button.focus();
    };
    const release = closeOnBack(() => close?.());
    close = () => {
      close = null;
      release();
      menu.remove();
      document.removeEventListener('click', onPress, true);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('hashchange', onLeave);
      paint();
    };
    const onLeave = () => close?.();
    document.addEventListener('click', onPress, true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('hashchange', onLeave);
    menu.addEventListener('click', async (e) => {
      const bubble = e.target.closest('[data-flow]');
      if (!bubble) return;
      close?.();
      try {
        await start(bubble.dataset.flow, user);
      } catch {
        toast('No se ha podido abrir. Comprueba la conexión e inténtalo de nuevo', 'err');
      }
    });
    paint();
    if (byKeyboard) menu.querySelector('.play-bubble').focus({ preventScroll: true }); // a finger needs no focus ring
    loadFlows().catch(() => {}); // so they are ready for the press; if they fail, the press says it
  };

  const draw = (players) => {
    if (!button.isConnected) {
      close?.();
      return unsubscribe();
    }
    const now = players.some((p) => p.user_id === user.id);
    if (now === playing) return;
    playing = now;
    close?.();
    paint();
  };
  const unsubscribe = subscribe(draw);
  button.addEventListener('click', (e) => {
    if (close) close();
    else if (!playing) open(e.detail === 0); // a click of the keyboard or of a screen reader has no count
    else if (document.getElementById('timerSection')) scrollTo({ top: 0, behavior: 'smooth' });
    else location.hash = '#';
  });
  draw(current());
}
