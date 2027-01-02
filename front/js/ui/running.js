// The timer of whoever is signed in, under the top bar of every page but the home (which has its card): the game, the
// clock and the button to stop it. It comes from the same shared state as "playing now" (lib/presence.js), so it costs no request.
import { api } from '../lib/api.js';
import { formatClock, formatDuration } from '../lib/format.js';
import { html, mount } from '../lib/html.js';
import { current, refresh, subscribe } from '../lib/presence.js';
import { iconStop } from './icons.js';
import { toast } from './toast.js';

const secondsOf = (timer) => Math.max(0, (Date.now() - new Date(timer.start_time)) / 1000);

const bar = (timer) => html`
  <div class="running-bar" role="region" aria-label="Tu timer">
    <a class="running-game" href="#"><span class="live-dot" aria-hidden="true"></span><span class="running-name">${timer.game_name}</span><span class="running-clock">${formatClock(secondsOf(timer))}</span></a>
    <button type="button" class="running-stop" data-stop>${iconStop()} Detener</button>
  </div>`;

async function stop(button, timer, userId) {
  button.disabled = true;
  try {
    // the state may be up to a refresh old: the timer to stop is the one the API says is running now
    const active = await api(`/timers/active/${userId}`);
    if (active?.is_active) {
      await api(`/timers/stop/${active.timer.id}?user_id=${userId}`, { method: 'POST' });
      toast(`Sesión guardada: ${formatDuration(secondsOf(active.timer))} a «${active.game_name || timer.game_name}»`);
    } else toast('Ese timer ya estaba parado');
  } catch (err) {
    toast(`Error al detener el timer: ${err.message}`, 'err');
  }
  await refresh();
  button.disabled = false; // still here when it could not be stopped
}

/** Fills `slot` while `user` has a running timer and keeps its clock, until the slot leaves the page. */
export function mountRunning(slot, user) {
  let shown = null;
  let clock = null;
  const tick = () => {
    if (!slot.isConnected) return clearInterval(clock);
    slot.querySelector('.running-clock').textContent = formatClock(secondsOf(shown));
  };
  const draw = (players) => {
    if (!slot.isConnected) {
      clearInterval(clock);
      return unsubscribe();
    }
    const timer = players.find((p) => p.user_id === user.id) ?? null;
    if (timer?.game_id === shown?.game_id && timer?.start_time === shown?.start_time) return;
    clearInterval(clock);
    shown = timer;
    mount(slot, timer ? bar(timer) : html``);
    if (timer) clock = setInterval(tick, 1000);
  };
  const unsubscribe = subscribe(draw);
  slot.addEventListener('click', (e) => {
    const button = e.target.closest('[data-stop]');
    if (button) stop(button, shown, user.id);
  });
  draw(current());
}
