// "IDs de juego" of Ajustes: the ids the player has on each service (PATCH /users/{username}/settings). All are optional
// and, unlike the rest of their data, the whole group sees them on the player page: the screen says so. Each one saves itself.
import { api, jsonRequest } from '../../lib/api.js';
import { GAME_IDS } from '../../lib/game-ids.js';
import { html, mount } from '../../lib/html.js';
import { autosave, savedField } from './autosave.js';

export async function initGameIds(el, { path }) {
  const saved = await api(path);
  if (!saved) return;
  mount(el, html`
    <div class="pf-card pf-form">
      <div class="pf-sub">Los ven todos los jugadores en tu página, para que puedan añadirte.</div>
      ${GAME_IDS.map(([column, label, hint]) => savedField(label, html`
        <input class="adm-input" type="text" name="${column}" value="${saved[column] ?? ''}" placeholder="${hint}" maxlength="64" autocomplete="off" />`))}
    </div>`);
  for (const [column] of GAME_IDS) {
    autosave(el.querySelector(`[name="${column}"]`), {
      saved: saved[column] ?? null,
      send: async (value) => (await api(path, jsonRequest('PATCH', { [column]: value })))?.[column],
    });
  }
}
