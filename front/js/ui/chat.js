// The floating chat: a round button at the bottom right that opens a panel (a full-screen sheet on a phone).
//
// It lives outside #app, so changing page does not close it nor lose the conversation; it goes away with the
// session (unmountChat). The conversation is kept in memory only: the API stores nothing of it.
import { api, jsonRequest } from '../lib/api.js';
import { MAX_QUESTION, parseAnswer, pickSuggestions, toRequest } from '../lib/chat.js';
import { DRAG_THRESHOLD, FAB_MARGIN, FAB_SIZE, parseFabPosition, snapFab } from '../lib/chat-fab.js';
import { closeOnBack } from '../lib/close-on-back.js';
import { html, mount } from '../lib/html.js';
import { iconClose } from './icons.js';

const ID = 'chat-root';
const ICON_CHAT = html`<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><circle cx="9" cy="10" r="0.6" fill="currentColor"/><circle cx="13" cy="10" r="0.6" fill="currentColor"/><circle cx="17" cy="10" r="0.6" fill="currentColor"/></svg>`;

let turns = []; // { role: 'user' | 'assistant' | 'error', content, failed? }
let suggestions = pickSuggestions(); // the questions offered while the conversation is empty: others each time one starts
let open = false;
let busy = false;
let abort = null;
let cleanup = null;
let unfollowViewport = null;
let switchedOff = false; // the API said the chat is off (503): the button goes when the panel is closed

const root = () => document.getElementById(ID);

function part(p) {
  if (p.code) return html`<code>${p.text}</code>`;
  if (p.bold) return html`<strong>${p.text}</strong>`;
  if (p.italic) return html`<em>${p.text}</em>`;
  return p.text;
}

function answerMarkup(text) {
  return parseAnswer(text).map((b) => {
    const items = (list) => list.map((item) => html`<li>${item.map(part)}</li>`);
    if (b.type === 'ul') return html`<ul>${items(b.items)}</ul>`;
    if (b.type === 'ol') return html`<ol>${items(b.items)}</ol>`;
    return html`<p>${b.parts.map(part)}</p>`;
  });
}

function bubble(turn) {
  if (turn.role === 'user') return html`<div class="chat-msg chat-me">${turn.content}</div>`;
  if (turn.role === 'error') return html`<div class="chat-msg chat-error" role="alert">${turn.content}</div>`;
  return html`<div class="chat-msg chat-bot">${answerMarkup(turn.content)}</div>`;
}

function welcome() {
  return html`
    <div class="chat-welcome">
      <p><strong>¡Hola!</strong> Pregúntame por juegos, horas, rankings, rachas o logros del grupo.</p>
      <div class="chat-suggestions">
        ${suggestions.map((s) => html`<button type="button" class="chat-chip" data-suggestion="${s}">${s}</button>`)}
      </div>
    </div>`;
}

function panel() {
  return html`
    <section class="chat-panel" role="dialog" aria-label="Asistente de La Viciación" ${open ? '' : 'hidden'}>
      <header class="chat-head">
        <strong>Asistente</strong>
        <span class="chat-head-actions">
          <button type="button" class="chat-icon-btn" data-reset aria-label="Empezar una conversación nueva" title="Conversación nueva" ${turns.length ? '' : 'hidden'}>↺</button>
          <button type="button" class="chat-icon-btn" data-close aria-label="Cerrar el chat">${iconClose()}</button>
        </span>
      </header>
      <div class="chat-log" role="log" aria-live="polite" tabindex="-1">
        ${turns.length ? turns.map(bubble) : welcome()}
        ${busy ? html`<div class="chat-msg chat-bot chat-typing" aria-label="Escribiendo"><span></span><span></span><span></span></div>` : ''}
      </div>
      <form class="chat-form" autocomplete="off">
        <textarea class="chat-input" rows="1" maxlength="${MAX_QUESTION}" placeholder="Pregunta algo…" aria-label="Tu pregunta" ${busy ? 'disabled' : ''}></textarea>
        <button type="submit" class="chat-send" aria-label="Enviar" ${busy ? 'disabled' : ''}>➤</button>
      </form>
    </section>`;
}

function render() {
  const el = root();
  if (!el) return;
  const draft = el.querySelector('.chat-input')?.value ?? '';
  mount(el, html`
    <button type="button" class="chat-fab" data-toggle aria-label="${open ? 'Cerrar el chat' : 'Abrir el chat'}" aria-expanded="${open}" ${open ? 'hidden' : ''}>${ICON_CHAT}</button>
    ${panel()}`);
  const input = el.querySelector('.chat-input');
  input.value = draft;
  const log = el.querySelector('.chat-log');
  log.scrollTop = log.scrollHeight;
  if (open && !busy) input.focus();
}

async function send(text) {
  const question = text.trim();
  if (!question || busy) return;
  const body = toRequest(turns, question);
  turns.push({ role: 'user', content: body.message });
  busy = true;
  const mine = new AbortController();
  abort = mine;
  render();
  try {
    const answer = await api('/chat', { ...jsonRequest('POST', body), signal: mine.signal });
    if (!answer) return; // 401: the session ended and the widget with it
    turns.push({ role: 'assistant', content: answer.answer });
  } catch (err) {
    if (err.name === 'AbortError') return;
    if (err.status === 503) switchedOff = true;
    turns[turns.length - 1].failed = true;
    turns.push({ role: 'error', content: err.message || 'No he podido responder. Inténtalo de nuevo' });
  } finally {
    // a reset (or a new question after it) may have taken over while this one was in flight
    if (abort === mine) {
      busy = false;
      abort = null;
      render();
    }
  }
}

// On a phone the on-screen keyboard shrinks the *visual* viewport but not the layout one, and the browser scrolls the
// page to show the box being typed in: a panel that is `fixed` to the layout viewport slides up with it and the header
// and the messages go out of sight. So, while the panel is open, it takes the position and the height of the visual
// viewport (CSS variables on the container, which render() does not replace; only the phone layout reads them).
function fitToViewport(scroll) {
  const viewport = window.visualViewport;
  const el = root();
  if (!viewport || !el) return;
  el.style.setProperty('--chat-top', `${Math.round(viewport.offsetTop)}px`);
  el.style.setProperty('--chat-height', `${Math.round(viewport.height)}px`);
  const log = scroll && el.querySelector('.chat-log');
  if (log) log.scrollTop = log.scrollHeight; // the last message stays in sight above the keyboard
}

function followViewport(on) {
  unfollowViewport?.();
  unfollowViewport = null;
  document.body.classList.toggle('chat-open', on); // the page behind does not scroll under the sheet
  const viewport = window.visualViewport;
  if (!on || !viewport) return;
  const onResize = () => fitToViewport(true);
  const onScroll = () => fitToViewport(false);
  viewport.addEventListener('resize', onResize);
  viewport.addEventListener('scroll', onScroll);
  fitToViewport(false);
  unfollowViewport = () => {
    viewport.removeEventListener('resize', onResize);
    viewport.removeEventListener('scroll', onScroll);
    root()?.style.removeProperty('--chat-top');
    root()?.style.removeProperty('--chat-height');
  };
}

let release = null; // the phone's back closes the panel (lib/close-on-back.js)

function setOpen(value) {
  open = value;
  release?.();
  release = open ? closeOnBack(() => setOpen(false)) : null;
  if (!open && switchedOff) return unmountChat();
  render();
  followViewport(open);
  if (!open) root()?.querySelector('.chat-fab')?.focus();
}

function reset() {
  abort?.abort();
  abort = null;
  turns = [];
  suggestions = pickSuggestions();
  busy = false;
  render();
}

function onClick(e) {
  const target = e.target.closest('button');
  if (!target) return;
  if (swallowClick && target.matches('[data-toggle]')) return;
  if (target.matches('[data-toggle]')) setOpen(true);
  else if (target.matches('[data-close]')) setOpen(false);
  else if (target.matches('[data-reset]')) reset();
  else if (target.matches('[data-suggestion]')) send(target.dataset.suggestion);
}

function onSubmit(e) {
  e.preventDefault();
  const input = e.target.querySelector('.chat-input');
  const text = input.value;
  input.value = '';
  send(text);
}

// Enter sends, Shift+Enter breaks the line; the box grows with the text up to a few lines
function onKeydown(e) {
  if (!e.target.matches('.chat-input')) return;
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    e.target.form.requestSubmit();
  }
}

function onInput(e) {
  if (!e.target.matches('.chat-input')) return;
  e.target.style.height = 'auto';
  e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
}

// Dragging the button: it follows the finger and, on release, sticks to the nearest side edge at that height. The
// position is a per-device convenience kept in localStorage (it may be unavailable: the default spot is used then).
const FAB_KEY = 'lv-chat-fab';
let drag = null; // { id, dx, dy, startX, startY, moved }
let swallowClick = false; // the click that ends a drag must not open the chat

function placeFab(position) {
  const el = root();
  if (!el || !position) return;
  el.dataset.side = position.side;
  el.style.setProperty('--fab-bottom', `${position.bottom}px`);
}

function onPointerDown(e) {
  const fab = e.target.closest('.chat-fab');
  if (!fab || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const rect = fab.getBoundingClientRect();
  drag = { id: e.pointerId, dx: e.clientX - rect.left, dy: e.clientY - rect.top, startX: e.clientX, startY: e.clientY, moved: false };
  fab.setPointerCapture?.(e.pointerId);
}

function onPointerMove(e) {
  const fab = root()?.querySelector('.chat-fab');
  if (!drag || e.pointerId !== drag.id || !fab) return;
  if (!drag.moved) {
    if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < DRAG_THRESHOLD) return;
    drag.moved = true;
    fab.classList.add('dragging');
  }
  const top = Math.min(Math.max(e.clientY - drag.dy, FAB_MARGIN), window.innerHeight - FAB_SIZE - FAB_MARGIN);
  const left = Math.min(Math.max(e.clientX - drag.dx, 0), window.innerWidth - FAB_SIZE);
  Object.assign(fab.style, { left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto' });
}

function onPointerEnd(e) {
  const fab = root()?.querySelector('.chat-fab');
  if (!drag || e.pointerId !== drag.id) return;
  const { moved } = drag;
  drag = null;
  if (!fab) return;
  fab.classList.remove('dragging');
  if (!moved) return;
  swallowClick = true;
  setTimeout(() => { swallowClick = false; }, 0);
  const rect = fab.getBoundingClientRect();
  fab.removeAttribute('style');
  root().style.removeProperty('--fab-bottom');
  const minBottom = parseFloat(getComputedStyle(fab).bottom); // the lowest the CSS lets it rest (bar and safe area included)
  placeFab(snapFab({ left: rect.left, top: rect.top, width: window.innerWidth, height: window.innerHeight, minBottom }));
  try {
    localStorage.setItem(FAB_KEY, JSON.stringify({ side: root().dataset.side, bottom: parseFloat(root().style.getPropertyValue('--fab-bottom')) }));
  } catch { /* the position is only not remembered */ }
}

// The story player is full screen: the button would sit on top of it
const hiddenHere = () => location.hash.startsWith('#/story');

function syncVisibility() {
  const el = root();
  if (el) el.hidden = hiddenHere();
}

/** Puts the button on the page if the API says the chat can answer and the player has not hidden it (once per session;
 * calling it again does nothing). */
export async function mountChat() {
  if (root()) return;
  let status;
  try {
    status = await api('/chat/status');
  } catch {
    return; // optional: a failure here must never show on any page
  }
  if (!status?.available || status.bubble === false || root()) return; // bubble: the player chose to hide the button
  const el = document.createElement('div');
  el.id = ID;
  document.body.append(el);
  document.body.classList.add('has-chat'); // the pages leave room for the button at the end of their content
  try {
    placeFab(parseFabPosition(localStorage.getItem(FAB_KEY)));
  } catch { /* default spot */ }
  render();
  const onEscape = (e) => { if (e.key === 'Escape' && open) setOpen(false); };
  el.addEventListener('click', onClick);
  el.addEventListener('submit', onSubmit);
  el.addEventListener('keydown', onKeydown);
  el.addEventListener('input', onInput);
  el.addEventListener('pointerdown', onPointerDown);
  el.addEventListener('pointermove', onPointerMove);
  el.addEventListener('pointerup', onPointerEnd);
  el.addEventListener('pointercancel', onPointerEnd);
  document.addEventListener('keydown', onEscape);
  window.addEventListener('hashchange', syncVisibility);
  cleanup = () => {
    document.removeEventListener('keydown', onEscape);
    window.removeEventListener('hashchange', syncVisibility);
  };
  syncVisibility();
}

/** Takes the button away and forgets the conversation (the session ended). */
export function unmountChat() {
  abort?.abort();
  followViewport(false);
  cleanup?.();
  release?.();
  release = null;
  document.body.classList.remove('has-chat');
  root()?.remove();
  turns = [];
  suggestions = pickSuggestions();
  open = false;
  busy = false;
  cleanup = null;
  switchedOff = false;
}
