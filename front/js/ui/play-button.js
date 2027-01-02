// The button in the middle of the bottom bar of a phone: what the app is for, from any page. It opens the picker of a new
// timer, with the way to add a session by hand; while a timer of yours runs (the API allows one) it says so and leads to
// its card on the home. The state is the shared one of "playing now" (lib/presence.js), so it costs no request.
import { html, mount } from '../lib/html.js';
import { ensurePlatforms } from '../lib/platforms.js';
import { current, refresh, subscribe } from '../lib/presence.js';
import { iconGamepad, iconPlay } from './icons.js';
import { closeAllModals } from './modal.js';
import { toast } from './toast.js';

const face = (playing) => html`<span class="bottom-play-ico">${playing ? iconGamepad() : iconPlay()}</span><span>${playing ? 'Jugando' : 'Jugar'}</span>`;

// Loaded on the first press: most pages do not need the home's flows
async function play(user) {
  const [picker, sessions, timer] = await Promise.all([
    import('../pages/home/game-picker.js'), import('../pages/home/sessions.js'), import('../pages/home/timer.js'), ensurePlatforms().catch(() => null),
  ]);
  // the home and the page of a game have set these up with what has to be drawn again there; elsewhere the bar of the timer is all
  if (!document.querySelector('[data-timer-page]')) {
    timer.initTimer({ userId: user.id, onChange: refresh });
    picker.initGamePicker(user.id);
    sessions.initSessions({ userId: user.id, onChange: refresh });
  }
  window.addEventListener('hashchange', closeAllModals, { once: true }); // the picker does not stay over another page
  picker.startTimerFlow({ onManual: sessions.openManualSession });
}

export function mountPlayButton(button, user) {
  let playing = null;
  const draw = (players) => {
    if (!button.isConnected) return unsubscribe();
    const now = players.some((p) => p.user_id === user.id);
    if (now === playing) return;
    playing = now;
    button.classList.toggle('playing', now);
    button.setAttribute('aria-label', now ? 'Ver tu timer en marcha' : 'Empezar a jugar');
    mount(button, face(now));
  };
  const unsubscribe = subscribe(draw);
  button.addEventListener('click', async () => {
    if (playing) {
      if (document.getElementById('timerSection')) scrollTo({ top: 0, behavior: 'smooth' });
      else location.hash = '#';
      return;
    }
    button.disabled = true;
    try {
      await play(user);
    } catch {
      toast('No se ha podido abrir. Comprueba la conexión e inténtalo de nuevo', 'err');
    }
    button.disabled = false;
  });
  draw(current());
}
