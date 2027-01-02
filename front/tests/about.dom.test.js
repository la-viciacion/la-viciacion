import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installApi, installDom, installStorage, json, settle } from './dom.js';

installStorage();
installDom('<div id="el"></div>');
const { initAbout } = await import('../js/pages/profile/about.js');
const { initGameIds } = await import('../js/pages/profile/game-ids.js');

const MADRID = { name: 'Madrid, Comunidad de Madrid, España', latitude: 40.4165, longitude: -3.70256 };
const settings = (own = {}) => ({ place_name: null, place_latitude: null, place_longitude: null, birth_date: null, nintendo_id: null, xbox_id: null, playstation_id: null, steam_id: null, discord_id: null, ...own });

const show = async (own, extra = {}, init = initAbout) => {
  const calls = installApi({
    'GET /users/ana/settings': settings(own),
    'GET /users/places/search': [MADRID],
    'PATCH /users/ana/settings': ({ body }) => settings({ ...own, ...body }),
    ...extra,
  });
  const el = document.querySelector('#el');
  let told = 0;
  await init(el, { path: '/users/ana/settings', onSaved: () => { told += 1; } });
  const $ = (selector) => el.querySelector(selector);
  return { calls, el, told: () => told, current: $('[data-current]'), remove: $('[data-remove]'), birth: $('[name="birth_date"]'), help: $('[data-help]'), msg: $('[data-place-msg]') };
};
const patches = (calls) => calls.filter((call) => call.method === 'PATCH').map((call) => call.body);
const refuse = () => json({ detail: 'No se pudo guardar' }, 400);

const search = async (el, query) => {
  el.querySelector('[name="place_query"]').value = query;
  el.querySelector('[data-search]').click();
  await settle();
};
const write = async (input, value) => {
  input.value = value;
  input.dispatchEvent(new window.Event('change', { bubbles: true }));
  await settle();
};
const leave = async (input) => { input.focus(); input.blur(); await settle(); };
const said = (input) => input.closest('.pf-field').querySelector('.pf-msg').textContent;

test('without a city it says so and offers no way to remove one', async () => {
  const { current, remove } = await show();
  assert.equal(current.textContent, 'Sin ciudad');
  assert.equal(remove.hidden, true);
});

test('nothing it shows says what the city and the birth date are for', async () => {
  const { el } = await show();
  assert.doesNotMatch(el.textContent, /logro|tiempo|clima|cumplea/i);
});

test('searching lists the cities and picking one saves it', async () => {
  const { calls, el, current, remove, msg, told } = await show();
  await search(el, 'Madrid');
  assert.deepEqual(calls.at(-1), { method: 'GET', path: '/users/places/search?q=Madrid', body: undefined });
  const pick = el.querySelector('[data-pick="0"]');
  assert.equal(pick.textContent.trim(), MADRID.name);
  pick.click();
  await settle();
  assert.deepEqual(patches(calls), [{ place_name: MADRID.name, place_latitude: MADRID.latitude, place_longitude: MADRID.longitude }]);
  assert.equal(current.textContent, MADRID.name);
  assert.equal(remove.hidden, false);
  assert.equal(el.querySelectorAll('[data-pick]').length, 0);
  assert.equal(msg.textContent, 'Guardado');
  assert.equal(told(), 1);
});

test('a city the API refuses is not shown as saved and can be picked again', async () => {
  const { el, current, msg, told } = await show({}, { 'PATCH /users/ana/settings': refuse });
  await search(el, 'Madrid');
  el.querySelector('[data-pick="0"]').click();
  await settle();
  assert.equal(current.textContent, 'Sin ciudad');
  assert.equal(msg.textContent, 'No se pudo guardar');
  assert.ok(el.querySelector('[data-pick="0"]'));
  assert.equal(told(), 0);
});

test('Enter in the search box searches', async () => {
  const { calls, el } = await show();
  const input = el.querySelector('[name="place_query"]');
  input.value = 'Madrid';
  const enter = new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  input.dispatchEvent(enter);
  await settle();
  assert.equal(enter.defaultPrevented, true);
  assert.equal(calls.at(-1).path, '/users/places/search?q=Madrid');
});

test('a search that is too short asks for more letters without calling the API', async () => {
  const { calls, el, help } = await show();
  const before = calls.length;
  await search(el, 'M');
  assert.equal(calls.length, before);
  assert.match(help.textContent, /al menos dos letras/);
});

test('removing the city clears the three values together', async () => {
  const { calls, remove, current } = await show({ place_name: MADRID.name, place_latitude: 40.4, place_longitude: -3.7 });
  assert.equal(current.textContent, MADRID.name);
  remove.click();
  await settle();
  assert.equal(current.textContent, 'Sin ciudad');
  assert.deepEqual(patches(calls), [{ place_name: null, place_latitude: null, place_longitude: null }]);
});

test('the birth date saves itself, once per change, and emptying it removes it', async () => {
  const { calls, birth } = await show({ birth_date: '1990-02-28' });
  assert.equal(birth.value, '1990-02-28');
  await write(birth, '1990-02-28');
  assert.deepEqual(patches(calls), []);
  await write(birth, '1991-03-04');
  await leave(birth);
  await write(birth, '');
  assert.deepEqual(patches(calls), [{ birth_date: '1991-03-04' }, { birth_date: null }]);
  assert.equal(said(birth), 'Guardado');
});

test('a date still being typed is neither sent nor called wrong until the field is left', async () => {
  const { calls, birth } = await show();
  birth.focus();
  birth.dispatchEvent(new window.KeyboardEvent('keydown', { key: '1', bubbles: true }));
  await write(birth, '0019-03-04'); // the year half way
  await write(birth, '1984-03-04'); // a date of its own, but not the one meant
  assert.deepEqual(patches(calls), []);
  await write(birth, '0019-03-04');
  assert.equal(said(birth), '');
  await leave(birth);
  assert.match(said(birth), /fecha completa/);
  assert.deepEqual(patches(calls), []);
});

test('an error of the search is shown, not swallowed', async () => {
  const { el, help } = await show({}, { 'GET /users/places/search': () => json({ detail: 'No se pueden buscar ciudades ahora mismo, inténtalo más tarde' }, 503) });
  await search(el, 'Madrid');
  assert.match(help.textContent, /No se pueden buscar ciudades/);
});

test('each game id saves itself, alone and trimmed; empty removes it', async () => {
  const { calls, el } = await show({ steam_id: 'ana_steam', xbox_id: 'AnaX' }, {}, initGameIds);
  const field = (name) => el.querySelector(`[name="${name}"]`);
  assert.equal(field('steam_id').value, 'ana_steam');
  assert.equal(field('nintendo_id').value, '');
  await write(field('discord_id'), '  ana#1  ');
  await write(field('xbox_id'), '   ');
  assert.deepEqual(patches(calls), [{ discord_id: 'ana#1' }, { xbox_id: null }]);
  assert.equal(field('discord_id').value, 'ana#1');
  assert.match(el.textContent, /todos los jugadores/);
});

test('what could not be saved stays written and is tried again when the field is left', async () => {
  let down = true;
  const { calls, el } = await show({}, { 'PATCH /users/ana/settings': ({ body }) => (down ? refuse() : settings(body)) }, initGameIds);
  const steam = el.querySelector('[name="steam_id"]');
  await write(steam, 'ana');
  assert.equal(said(steam), 'No se pudo guardar');
  assert.equal(steam.value, 'ana');
  down = false;
  await leave(steam);
  assert.equal(said(steam), 'Guardado');
  assert.equal(patches(calls).length, 2);
});
