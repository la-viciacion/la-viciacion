// "Notificaciones" of Ajustes: one block per private notice with a switch per channel (Telegram, push to the user's devices).
// A notice with neither on is simply not sent. The forgotten timer also has its hours, shown while any of its channels is on.
// Everything saves itself (PATCH /users/{username}/settings). The next notices are one more entry in NOTICES.
import { api, jsonRequest } from '../../lib/api.js';
import { HOURS_HINT, MAX_HOURS, MIN_HOURS, parseHours } from '../../lib/hours.js';
import { html, mount } from '../../lib/html.js';
import { infoTip } from '../../ui/info-tip.js';
import { autosave, savedField } from './autosave.js';
import { flash, saveError } from './flash.js';

const NOTICES = [
  { id: 'forgotten_timer', name: 'Timer olvidado', hint: 'Un recordatorio si dejas un timer activo demasiado tiempo', options: true },
  { id: 'wishlist_release', name: 'Sale un juego deseado', hint: 'Te avisamos el día que sale un juego de tu lista de deseados' },
  { id: 'challenge_notices', name: 'Tus retos', hint: 'Te retan a un duelo, te contestan una propuesta o terminan retos en los que participas (un solo mensaje al día)' },
  { id: 'challenge_reminders', name: 'Recordatorio de retos', hint: 'Cuando a un reto tuyo le quedan 2 días y aún no lo has cumplido (viene desactivado)' },
];

export async function initNotifications(el, { path }) {
  const settings = await api(path);
  if (!settings) return;
  const hoursDefault = settings.defaults.forgotten_timer_hours;
  const channel = (notice, name) => settings[`${notice}_${name}`] ?? settings.defaults[`${notice}_${name}`];

  const toggle = (notice, name, label) => html`
    <label class="pf-channel">${label}<input class="pf-switch" type="checkbox" name="${notice.id}_${name}" ${channel(notice.id, name) ? 'checked' : ''} aria-label="${notice.name} por ${label}" /></label>`;

  mount(el, html`
    <div class="pf-card pf-notices">
      <div class="pf-info-head pf-info-title"><h3>Tus avisos</h3>${infoTip('Telegram solo llega si has vinculado tu cuenta; push, si has activado los avisos en algún dispositivo.', 'Más información: tus avisos')}</div>
      ${NOTICES.map((notice) => html`
        <div class="pf-notice-item" data-notice="${notice.id}">
          <div class="pf-notice-name">${notice.name}<div class="pf-sub">${notice.hint}</div></div>
          <div class="pf-channels">${toggle(notice, 'telegram', 'Telegram')}${toggle(notice, 'push', 'Push')}</div>
          ${notice.options ? html`
            <div class="pf-notice-options pf-form" data-options="${notice.id}">
              ${savedField('Avisarme si un timer lleva activo más de (horas)', html`
                <input class="adm-input" type="number" name="hours" inputmode="numeric" step="1" min="${MIN_HOURS}" max="${MAX_HOURS}" value="${settings.forgotten_timer_hours ?? ''}" placeholder="${hoursDefault}" />`)}
              <div class="pf-sub">${HOURS_HINT} Vacío, ${hoursDefault} horas. Se comprueba cada hora, así que puede llegar hasta una hora después.</div>
            </div>` : ''}
          <div class="pf-msg" data-msg role="status"></div>
        </div>`)}
    </div>`);

  for (const notice of NOTICES) {
    const item = el.querySelector(`[data-notice="${notice.id}"]`);
    const msg = item.querySelector('[data-msg]');
    const boxes = [...item.querySelectorAll('.pf-channel input')];
    const options = el.querySelector(`[data-options="${notice.id}"]`);
    const sync = () => { if (options) options.hidden = !boxes.some((box) => box.checked); };
    sync();
    for (const box of boxes) {
      box.addEventListener('change', async () => {
        sync();
        const [telegram, push] = boxes;
        try {
          await api(path, jsonRequest('PATCH', { [`${notice.id}_telegram`]: telegram.checked, [`${notice.id}_push`]: push.checked }));
          flash(msg, telegram.checked || push.checked ? 'Guardado' : 'Guardado: no te enviaremos este aviso', true);
        } catch (err) {
          box.checked = !box.checked;
          sync();
          flash(msg, saveError(err));
        }
      });
    }
  }

  autosave(el.querySelector('[name="hours"]'), {
    saved: settings.forgotten_timer_hours ?? null,
    read(input) {
      const hours = input.validity?.badInput ? undefined : parseHours(input.value); // letters in a number field read as empty
      if (hours === undefined) throw new Error(`Las horas deben ser un número entero entre ${MIN_HOURS} y ${MAX_HOURS}`);
      return hours;
    },
    send: async (value) => { await api(path, jsonRequest('PATCH', { forgotten_timer_hours: value })); },
  });
}
