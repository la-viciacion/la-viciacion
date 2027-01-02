import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { installApi, installDom, installStorage, json, settle, text } from './dom.js';

installStorage();
const window = installDom('<div id="el"></div>', 'http://localhost/#/profile/ajustes');
Object.assign(globalThis, { location: window.location, history: window.history });
const { LIST, SCREENS, createSettings, screenFromHash } = await import('../js/pages/profile/settings.js');

const el = () => document.querySelector('#el');
const $ = (selector) => el().querySelector(selector);
let calls;
let user;
let names;
let show;

beforeEach(() => {
  calls = installApi({
    'GET /users/ana/settings': { defaults: {} },
    'PATCH /users/ana/profile': ({ body }) => (body.email === 'mal' ? json({ detail: 'Email no válido' }, 400) : { username: 'ana', name: user.name, email: user.email, ...body, ...(body.name === '' ? { name: 'ana' } : {}) }),
  });
  user = { username: 'ana', name: 'Ana', email: 'ana@example.com', telegram_id: null };
  names = [];
  el().replaceWith(Object.assign(document.createElement('div'), { id: 'el' }));
  show = createSettings(el(), { user, userPath: (s) => `/users/ana/${s}`, onLogout() {}, onName: (n) => names.push(n), onSaved() {} });
  show(null);
});
const open = async (screen) => { show(screen); await settle(); };
const visible = () => [...el().querySelectorAll('[data-screen]')].filter((s) => !s.hidden).map((s) => s.dataset.screen);

test('the list has a row per screen and loads nothing until one is opened', async () => {
  assert.deepEqual([...el().querySelectorAll('.pf-set-row')].map((a) => a.getAttribute('href')), SCREENS.map((s) => `${LIST}/${s.id}`));
  assert.deepEqual(visible(), []);
  await settle();
  assert.equal(calls.length, 0);
});

test('opening a screen hides the list, and going back shows it with the focus on its row', async () => {
  await open('sobre-mi');
  assert.deepEqual(visible(), ['sobre-mi']);
  assert.equal($('[data-list]').hidden, true);
  await open(null);
  assert.equal($('[data-list]').hidden, false);
  assert.equal(document.activeElement.getAttribute('href'), `${LIST}/sobre-mi`);
  await open('sobre-mi');
  assert.equal(calls.length, 1, 'a screen is loaded once');
});

test('the addresses of the old groups still open something, and an unknown one the list', () => {
  assert.equal(screenFromHash(`${LIST}/perfil`), 'cuenta');
  assert.equal(screenFromHash(`${LIST}/datos`), 'cuenta');
  assert.equal(screenFromHash(`${LIST}/ia`), 'ia');
  assert.equal(screenFromHash(`${LIST}/nada`), null);
  assert.equal(screenFromHash(LIST), null);
});

test('the name saves itself and the rest of the app is told; without one the nickname stays', async () => {
  await open('cuenta');
  const name = $('[name="name"]');
  const write = async (value) => { name.value = value; name.dispatchEvent(new window.Event('change')); await settle(); };
  await write('Ana B');
  assert.deepEqual(calls.at(-1).body, { name: 'Ana B' });
  assert.equal(user.name, 'Ana B');
  await write('');
  assert.equal(name.value, 'ana');
  assert.deepEqual(names, ['Ana B', 'ana']);
});

test('the email is only changed with its button, which appears when it is edited', async () => {
  await open('cuenta');
  const email = $('[name="email"]');
  const form = email.form;
  const write = (value) => { email.value = value; for (const type of ['input', 'change']) email.dispatchEvent(new window.Event(type, { bubbles: true })); };
  const submit = async () => { form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); await settle(); };
  assert.equal($('[data-email-actions]').hidden, true);
  write('mal');
  await settle();
  assert.equal(calls.length, 0);
  assert.equal($('[data-email-actions]').hidden, false);
  await submit();
  assert.equal(text('.pf-msg', form)[0], 'Email no válido');
  assert.equal(user.email, 'ana@example.com');
  write('nueva@example.com');
  await submit();
  assert.equal(user.email, 'nueva@example.com');
  assert.equal($('[data-email-actions]').hidden, true);
});

test('a screen left half typed saves what was written', async () => {
  await open('cuenta');
  const name = $('[name="name"]');
  name.focus();
  let left = 0;
  name.addEventListener('blur', () => { left += 1; });
  await open(null);
  assert.equal(left, 1); // the browser sends "change" with it
});
