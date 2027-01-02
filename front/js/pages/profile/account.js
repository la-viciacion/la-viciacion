// "Cuenta" and "Seguridad" of Ajustes. The name saves itself; the email and the password do not: they are what the player
// signs in with, and a slip there would lock them out, so each has its own button.
import { api, jsonRequest } from '../../lib/api.js';
import { html, mount } from '../../lib/html.js';
import { PASSWORD_HINT, isValidPassword } from '../../lib/password.js';
import { infoTip } from '../../ui/info-tip.js';
import { autosave, savedField } from './autosave.js';
import { flash } from './flash.js';

const TELEGRAM_INFO = html`El bot te reconoce por este número. No se escribe aquí: se vincula escribiendo <b>/activate</b> al bot en el grupo de Telegram (solo si tu usuario de Telegram es el mismo que tu apodo de la app). Desde aquí puedes probarlo; solo un administrador puede cambiarlo o quitarlo.`;

// `user` is the session user: it is updated in place after saving so the rest of the app sees the change (`onName`, the page's title).
export function initAccount(el, { user, userPath, onName = () => {} }) {
  mount(el, html`
    <div class="pf-card pf-form">
      <label>Usuario (apodo)<input class="adm-input" type="text" value="${user.username}" disabled /></label>
      ${savedField('Nombre', html`<input class="adm-input" type="text" name="name" value="${user.name || ''}" autocomplete="name" />`)}
      <form class="pf-form" data-form="email" novalidate>
        <label>Email (con el que inicias sesión)<input class="adm-input" type="email" name="email" value="${user.email || ''}" autocomplete="email" /></label>
        <div class="pf-row" data-email-actions hidden>
          <button class="pf-btn primary" type="submit">Cambiar email</button>
          <button class="pf-btn" type="button" data-act="keep-email">Cancelar</button>
        </div>
        <div class="pf-msg" role="status"></div>
      </form>
      <div class="pf-form-field">
        <div class="pf-info-head pf-field-head">Telegram ID ${infoTip(TELEGRAM_INFO, 'Cómo se vincula Telegram')}</div>
        <input class="adm-input" type="number" value="${user.telegram_id ?? ''}" placeholder="Sin vincular" aria-label="Telegram ID" readonly />
      </div>
      <div><button class="pf-btn" type="button" data-act="telegram-test">Enviar mensaje de prueba</button></div>
      <div class="pf-msg" data-msg="telegram" role="status"></div>
    </div>`);

  autosave(el.querySelector('[name="name"]'), {
    saved: user.name || null,
    async send(name) {
      const updated = await api(userPath('profile'), jsonRequest('PATCH', { name: name ?? '' }));
      if (!updated) return name;
      user.name = updated.name;
      onName(updated.name || updated.username);
      return updated.name; // without a name the API keeps the nickname
    },
  });

  const form = el.querySelector('[data-form="email"]');
  const email = form.elements.email;
  const actions = form.querySelector('[data-email-actions]');
  const emailMsg = form.querySelector('.pf-msg');
  const showActions = () => { actions.hidden = email.value.trim() === (user.email || ''); };
  email.addEventListener('input', () => { flash(emailMsg, ''); showActions(); });
  form.querySelector('[data-act="keep-email"]').addEventListener('click', () => {
    email.value = user.email || '';
    flash(emailMsg, '');
    showActions();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (email.value.trim() === (user.email || '')) return;
    try {
      const updated = await api(userPath('profile'), jsonRequest('PATCH', { email: email.value }));
      if (!updated) return;
      user.email = updated.email;
      email.value = updated.email || '';
      showActions();
      flash(emailMsg, 'Email cambiado: úsalo la próxima vez que inicies sesión', true);
    } catch (err) {
      flash(emailMsg, err.message);
    }
  });

  el.querySelector('[data-act="telegram-test"]').addEventListener('click', async (e) => {
    const button = e.currentTarget;
    const msg = el.querySelector('[data-msg="telegram"]');
    if (user.telegram_id == null) return flash(msg, 'No tienes ningún Telegram vinculado: escribe /activate al bot en el grupo');
    button.disabled = true;
    try {
      await api(userPath('telegram-test'), { method: 'POST' });
      flash(msg, 'Mensaje enviado: mira tu Telegram', true);
    } catch (err) {
      flash(msg, err.message);
    } finally {
      button.disabled = false;
    }
  });
}

export function initSecurity(el, { userPath, onLogout }) {
  mount(el, html`
    <form class="pf-card pf-form" novalidate>
      <h3>Cambiar contraseña</h3>
      <label>Contraseña actual<input class="adm-input" type="password" name="current" autocomplete="current-password" /></label>
      <label>Nueva contraseña<input class="adm-input" type="password" name="next" autocomplete="new-password" /></label>
      <label>Repite la nueva contraseña<input class="adm-input" type="password" name="again" autocomplete="new-password" /></label>
      <div class="pf-sub">${PASSWORD_HINT}</div>
      <div class="pf-msg" role="status"></div>
      <div><button class="pf-btn primary" type="submit">Cambiar contraseña</button></div>
    </form>
    <div class="pf-card pf-form">
      <h3>Sesión</h3>
      <div class="pf-sub">Cierra la sesión en este dispositivo.</div>
      <div><button class="pf-btn danger" type="button" data-act="logout">Cerrar sesión</button></div>
    </div>`);
  el.querySelector('[data-act="logout"]').addEventListener('click', () => onLogout());

  el.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const msg = form.querySelector('.pf-msg');
    if (!form.current.value) return flash(msg, 'Introduce tu contraseña actual');
    if (!isValidPassword(form.next.value)) return flash(msg, `La contraseña debe tener ${PASSWORD_HINT.toLowerCase()}`);
    if (form.next.value !== form.again.value) return flash(msg, 'Las contraseñas nuevas no coinciden');
    try {
      await api(userPath('password'), jsonRequest('POST', {
        current_password: form.current.value,
        new_password: form.next.value,
      }));
      form.reset();
      flash(msg, 'Contraseña actualizada', true);
    } catch (err) {
      flash(msg, err.message);
    }
  });
}
