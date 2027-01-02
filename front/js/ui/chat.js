// The assistant: a panel at the bottom right (a full-screen sheet on a phone) that is opened from the search (ui/search.js).
//
// It lives outside #app, so changing page does not close it nor lose the conversation; it goes away with the session
// (unmountChat). The conversation is kept in the tab (lib/chat.js), so a reload keeps it: the API stores nothing of it.
import { api, jsonRequest } from '../lib/api.js';
import { CONVERSATION_KEY, MAX_QUESTION, SUGGESTION_COUNT, answerLinks, packConversation, pageQuestions, parseAnswer, pickSuggestions, toRequest, unpackConversation } from '../lib/chat.js';
import { closeOnBack } from '../lib/close-on-back.js';
import { html, mount } from '../lib/html.js';
import { pageSubject } from '../lib/page-subject.js';
import { iconChart, iconClose, iconGamepad, iconPerson, iconPlus, iconSend, iconUndo } from './icons.js';
import { offerAssistant } from './search.js';

const ID = 'chat-root';

let turns = []; // { role: 'user' | 'assistant' | 'error', content, failed? }
let suggestions = []; // the questions offered while the conversation is empty: of the page, and others each time one starts
let open = false;
let busy = false;
let abort = null;
let cleanup = null;
let unfollowViewport = null;
let switchedOff = false; // the API said the chat is off (503): the assistant goes when the panel is closed

let userId = null; // whose conversation it is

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

const LINK_ICONS = { player: iconPerson, game: iconGamepad, page: iconChart };

// what the answer names and the page it comes from: the API works them out (api/src/chat/links.py), never the model
function linksMarkup(links) {
  const list = answerLinks(links);
  return list.length ? html`<div class="chat-links">${list.map((l) => html`<a class="chat-link" href="${l.href}">${LINK_ICONS[l.kind]()}<span>${l.label}</span></a>`)}</div>` : '';
}

const newSuggestions = () => pickSuggestions(SUGGESTION_COUNT, Math.random, pageQuestions(location.hash, pageSubject()));

// the storage may be blocked: the conversation is only not kept then
function stored(action) {
  try {
    return action();
  } catch {
    return null;
  }
}

// a question that failed can be asked again with a press, unless the chat itself is off
function bubble(turn, i) {
  if (turn.role === 'user') return html`<div class="chat-msg chat-me">${turn.content}</div>`;
  if (turn.role === 'error') return html`<div class="chat-msg chat-error" role="alert">${turn.content}${i === turns.length - 1 && !switchedOff ? html`<button type="button" class="chat-retry" data-retry>${iconUndo()} Reintentar</button>` : ''}</div>`;
  return html`<div class="chat-msg chat-bot">${answerMarkup(turn.content)}</div>${linksMarkup(turn.links)}`;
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
          <button type="button" class="chat-new" data-reset aria-label="Empezar una conversación nueva" ${turns.length ? '' : 'hidden'}>${iconPlus()} Nueva</button>
          <button type="button" class="chat-icon-btn" data-close aria-label="Cerrar el chat">${iconClose()}</button>
        </span>
      </header>
      <div class="chat-log" role="log" aria-live="polite" tabindex="-1">
        ${turns.length ? turns.map(bubble) : welcome()}
        ${busy ? html`<div class="chat-msg chat-bot chat-typing" aria-label="Escribiendo"><span></span><span></span><span></span></div>` : ''}
      </div>
      <form class="chat-form" autocomplete="off">
        <textarea class="chat-input" rows="1" maxlength="${MAX_QUESTION}" placeholder="Pregunta algo…" aria-label="Tu pregunta" ${busy ? 'disabled' : ''}></textarea>
        <button type="submit" class="chat-send" aria-label="Enviar" ${busy ? 'disabled' : ''}>${iconSend()}</button>
      </form>
    </section>`;
}

function render() {
  const el = root();
  if (!el) return;
  const draft = el.querySelector('.chat-input')?.value ?? '';
  mount(el, html`${panel()}`);
  stored(() => sessionStorage.setItem(CONVERSATION_KEY, packConversation(userId, turns)));
  const input = el.querySelector('.chat-input');
  input.value = draft;
  const log = el.querySelector('.chat-log');
  log.scrollTop = log.scrollHeight;
  if (open && !busy && !touch()) input.focus(); // on a phone the keyboard would cover the answer that has just arrived
}

const touch = () => Boolean(window.matchMedia?.('(pointer: coarse)').matches);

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
    turns.push({ role: 'assistant', content: answer.answer, links: answer.links });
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
  if (open && !turns.length) suggestions = newSuggestions();
  render();
  followViewport(open);
  if (!open) document.querySelectorAll('[data-search]').forEach((el) => el.focus({ preventScroll: true })); // back to where it was opened: only the one on screen takes it
}

/** Asks the last question again: the failed one and its error leave the conversation first. */
function retry() {
  const [question] = turns.splice(-2);
  send(question.content);
}

function reset() {
  abort?.abort();
  abort = null;
  turns = [];
  suggestions = newSuggestions();
  busy = false;
  render();
}

const fullScreen = () => Boolean(window.matchMedia?.('(max-width: 599px)').matches); // css/chat.css

function onClick(e) {
  if (e.target.closest('.chat-link') && fullScreen()) return setOpen(false); // on a phone it would cover the page it leads to
  const target = e.target.closest('button');
  if (!target) return;
  if (target.matches('[data-close]')) setOpen(false);
  else if (target.matches('[data-reset]')) reset();
  else if (target.matches('[data-retry]')) retry();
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

// The story player is full screen: the panel does not stay over it
function onNavigate() {
  if (open && location.hash.startsWith('#/story')) setOpen(false);
}

/** Opens the assistant, asking `question` at once when there is one. */
function openChat(question = '') {
  setOpen(true);
  if (question) send(question);
}

/** Offers the assistant in the search if the API says it can answer (once per session; calling it again does nothing).
 * `user` is who is logged in: the conversation kept in the tab is only theirs. */
export async function mountChat(user) {
  if (root()) return;
  let status;
  try {
    status = await api('/chat/status');
  } catch {
    return; // optional: a failure here must never show on any page
  }
  if (!status?.available || root()) return;
  const el = document.createElement('div');
  el.id = ID;
  document.body.append(el);
  userId = user?.id ?? null;
  turns = stored(() => unpackConversation(sessionStorage.getItem(CONVERSATION_KEY), userId)) ?? [];
  render();
  const onEscape = (e) => { if (e.key === 'Escape' && open) setOpen(false); };
  el.addEventListener('click', onClick);
  el.addEventListener('submit', onSubmit);
  el.addEventListener('keydown', onKeydown);
  el.addEventListener('input', onInput);
  document.addEventListener('keydown', onEscape);
  window.addEventListener('hashchange', onNavigate);
  cleanup = () => {
    document.removeEventListener('keydown', onEscape);
    window.removeEventListener('hashchange', onNavigate);
  };
  offerAssistant({ ask: openChat, talking: () => turns.length > 0 });
}

/** Takes the assistant away and forgets the conversation (the session ended, or the chat was switched off). */
export function unmountChat() {
  abort?.abort();
  abort = null;
  offerAssistant(null);
  followViewport(false);
  cleanup?.();
  release?.();
  release = null;
  root()?.remove();
  turns = [];
  stored(() => sessionStorage.removeItem(CONVERSATION_KEY));
  suggestions = [];
  open = false;
  busy = false;
  cleanup = null;
  switchedOff = false;
  userId = null;
}
