// "Sobre mí" of Ajustes: the city and the birth date of the player (PATCH /users/{username}/settings). Both are optional and
// private, and nothing here says what they are for. Everything saves itself.
//  - The city is searched by name (GET /users/places/search, Open-Meteo's geocoding) and picked from the answers:
//    what is saved is the name and the coordinates of the city's centre, never a GPS fix.
// `onSaved` runs after each save, so the card of what the profile lacks can follow.
import { api, jsonRequest } from '../../lib/api.js';
import { html, mount } from '../../lib/html.js';
import { autosave, savedField } from './autosave.js';
import { flash, saveError } from './flash.js';

const today = () => new Date().toLocaleDateString('sv-SE');

const HELP = 'Busca tu ciudad y elígela de la lista. Solo se guarda su nombre y su centro, nunca tu ubicación exacta.';

function readDate(input) {
  if (!input.checkValidity()) throw new Error('Escribe una fecha completa, desde 1900 hasta hoy');
  return input.value || null;
}

export async function initAbout(el, { path, onSaved = () => {} }) {
  const saved = await api(path);
  if (!saved) return;
  let place = saved.place_name;
  let found = [];

  mount(el, html`
    <div class="pf-card pf-form">
      <div class="pf-sub">Solo lo ven tú y los administradores.</div>
      <div class="pf-field">
        <label>Ciudad
          <span class="pf-place-current" data-current></span>
          <span class="pf-place-search">
            <input class="adm-input" type="search" name="place_query" placeholder="Busca tu ciudad" autocomplete="off" aria-label="Buscar ciudad" />
            <button class="pf-btn" type="button" data-search>Buscar</button>
            <button class="pf-btn" type="button" data-remove>Quitar</button>
          </span>
        </label>
        <ul class="pf-place-results" data-results></ul>
        <div class="pf-sub" data-help>${HELP}</div>
        <div class="pf-msg" data-place-msg role="status"></div>
      </div>
      ${savedField('Fecha de nacimiento', html`<input class="adm-input" type="date" name="birth_date" min="1900-01-01" max="${today()}" value="${saved.birth_date ?? ''}" />`)}
    </div>`);

  const current = el.querySelector('[data-current]');
  const results = el.querySelector('[data-results]');
  const help = el.querySelector('[data-help]');
  const query = el.querySelector('[name="place_query"]');
  const remove = el.querySelector('[data-remove]');
  const msg = el.querySelector('[data-place-msg]');

  const patch = async (changes) => {
    const answer = await api(path, jsonRequest('PATCH', changes));
    onSaved();
    return answer;
  };

  const showCurrent = () => {
    current.textContent = place ?? 'Sin ciudad';
    remove.hidden = !place;
  };
  const showResults = () => mount(results, html`${found.map((item, index) => html`
    <li><button class="pf-btn" type="button" data-pick="${index}">${item.name}</button></li>`)}`);
  showCurrent();

  async function savePlace(next) {
    try {
      await patch({ place_name: next?.name ?? null, place_latitude: next?.latitude ?? null, place_longitude: next?.longitude ?? null });
      place = next?.name ?? null;
      found = [];
      query.value = '';
      showResults();
      showCurrent();
      help.textContent = HELP;
      flash(msg, 'Guardado', true);
    } catch (err) {
      flash(msg, saveError(err));
    }
  }

  async function search() {
    const text = query.value.trim();
    flash(msg, '');
    if (text.length < 2) return void (help.textContent = 'Escribe al menos dos letras');
    try {
      found = await api(`/users/places/search?q=${encodeURIComponent(text)}`) ?? [];
      showResults();
      help.textContent = found.length ? 'Elige tu ciudad de la lista.' : 'No he encontrado esa ciudad';
    } catch (err) {
      help.textContent = err.message;
    }
  }

  el.querySelector('[data-search]').addEventListener('click', search);
  query.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    search();
  });
  results.addEventListener('click', (e) => {
    const button = e.target.closest('[data-pick]');
    if (button) savePlace(found[Number(button.dataset.pick)]);
  });
  remove.addEventListener('click', () => savePlace(null));

  autosave(el.querySelector('[name="birth_date"]'), {
    saved: saved.birth_date,
    read: readDate,
    send: async (value) => (await patch({ birth_date: value }))?.birth_date,
  });
}
