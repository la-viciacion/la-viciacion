// The ways to add time to a game from its own page: start a timer (on the platform of the last time with one press) or
// add a session by hand. Nothing shows while a timer runs: the bar under the top bar has it, and the API would refuse both.
import { api } from '../../lib/api.js';
import { html, mount } from '../../lib/html.js';
import { ensurePlatforms, platformName } from '../../lib/platforms.js';
import { current, refresh, subscribe } from '../../lib/presence.js';
import { iconPencil, iconPlay } from '../../ui/icons.js';
import { initGamePicker, openPlatformStep } from '../home/game-picker.js';
import { initSessions, openSessionForm } from '../home/sessions.js';
import { initTimer, startTimer } from '../home/timer.js';

const buttons = (last) => html`
  <button type="button" class="pf-btn primary" data-play>${iconPlay()} ${last ? `Jugar en ${platformName(last)}` : 'Jugar'}</button>
  ${last ? html`<button type="button" class="pf-btn" data-other>Otra plataforma</button>` : ''}
  <button type="button" class="pf-btn" data-manual>${iconPencil()} Sesión manual</button>`;

/** Draws the buttons in `slot`; `reload` draws the page again once the time of the game has changed. */
export async function showPlay(slot, game, user, reload) {
  const onChange = async () => { await Promise.all([refresh(), reload()]); };
  const [info] = await Promise.all([
    api(`/timers/history/${user.id}/platforms/${encodeURIComponent(game.id)}`).catch(() => null), // not knowing the platform only means asking for it
    ensurePlatforms().catch(() => null),
  ]);
  if (!slot.isConnected) return;
  const used = info?.platforms ?? [];
  initTimer({ userId: user.id, onChange });
  initGamePicker(user.id);
  initSessions({ userId: user.id, onChange });
  slot.dataset.timerPage = ''; // the button of the bottom bar uses these too (ui/play-button.js)
  mount(slot, buttons(used[0]));
  const askPlatform = (all) => openPlatformStep(game.id, game.name, used, all, Boolean(info?.has_history));
  slot.addEventListener('click', async (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    if ('manual' in button.dataset) return openSessionForm({ game });
    if ('other' in button.dataset) return askPlatform(true);
    if (!used.length) return askPlatform(false);
    button.disabled = true; // one press, one timer
    await startTimer(game.id, used[0]);
    button.disabled = false;
  });
  const follow = (players) => {
    if (!slot.isConnected) return unsubscribe();
    slot.hidden = players.some((p) => p.user_id === user.id);
  };
  const unsubscribe = subscribe(follow);
  follow(current());
}
