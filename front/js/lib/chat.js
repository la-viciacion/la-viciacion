// The chat's pure logic: what goes to the API and how an answer is split for display. The widget is ui/chat.js.

import { gameHref } from './links.js';

export const MAX_TURNS = 10; // the API keeps the last 10 messages of the history (api/src/chat/agent.py MAX_HISTORY)
export const MAX_QUESTION = 500;
const MAX_TURN_TEXT = 2000;

// Questions the chat's tools can answer (api/src/chat/tools.py): the group's rankings and activity, one's own figures, the
// wishlist, the catalog and how the app and the chat work. A few of them are offered each time a conversation starts (pickSuggestions), so the list can be
// long: it is how people find out what to ask. Keep each one a question of the user's own words and under MAX_QUESTION,
// and one that one or two calls of the tools answer: a question that needs a call per player, or that leaves the model
// to decide what to look at, can run out of the limits of a question (api/src/chat/agent.py LIMITS).
export const SUGGESTION_COUNT = 3;
// By subject, so a page can offer the ones that go with it (PAGE_TOPICS).
const TOPICS = {
  rankings: [
    '¿Quién lleva más horas este año?',
    '¿Quién ha jugado más horas en total?',
    '¿Cuál es el top 5 de jugadores por horas?',
    '¿Quién tiene la mejor racha de días seguidos?',
    '¿Quién tiene ahora mismo la racha más larga?',
    '¿Quién ha jugado más días distintos este año?',
    '¿Quién ha completado más juegos este año?',
    '¿Quién ha desbloqueado más logros este año?',
    '¿Quién ha jugado a más juegos distintos este año?',
    '¿Quién tiene mejor proporción de juegos completados?',
    '¿Quién ganó el ranking de horas el año pasado?',
    '¿Quién desbloqueó más logros el año pasado?',
  ],
  groupGames: [
    '¿Cuáles son los juegos más jugados del grupo este año?',
    '¿Cuáles son los juegos más jugados de toda la historia?',
  ],
  activity: [
    '¿Alguien está jugando ahora mismo?',
    '¿Qué ha estado jugando el grupo últimamente?',
    '¿Quién ha jugado más recientemente?',
    '¿Qué juegos se han completado en los últimos días?',
    '¿Qué logros se han desbloqueado últimamente?',
    '¿Cuántos jugadores somos y cuántas horas llevamos entre todos?',
  ],
  mine: [
    '¿Cuál es mi racha actual?',
    '¿Cuál es mi mejor racha de siempre?',
    '¿Cuántas horas llevo este año?',
    '¿Cuántas horas he jugado en total?',
    '¿Cuáles son mis juegos más jugados?',
    '¿Cuántos juegos he completado este año?',
    '¿Cuántos logros tengo?',
    '¿Qué logros he conseguido últimamente?',
    '¿En qué puesto voy en horas este año?',
    '¿Cuánto me falta para alcanzar al primero en horas?',
    '¿Con quién tengo más afinidad de gustos?',
  ],
  app: [
    '¿Cómo funcionan las temporadas?',
    '¿Cómo se cuentan los días de la racha?',
    '¿Cómo registro una sesión que se me olvidó?',
    '¿Cómo funcionan los retos?',
    '¿Cómo recibo los avisos en el móvil?',
    '¿Quién puede ver mis datos?',
    '¿Cómo puedo exportar mis datos?',
    '¿Qué logros me faltan por conseguir?',
    '¿Cuántas preguntas me quedan en el chat?',
    '¿Qué límites tiene el chat?',
  ],
  wishlist: [
    '¿Qué juegos tengo en mi lista de deseados?',
    '¿A qué estoy esperando que salga?',
    '¿Cuándo sale el próximo juego de mi lista de deseados?',
    '¿Para qué sirve la lista de deseados?',
    '¿Alguien más del grupo quiere los mismos juegos que yo?',
  ],
  catalog: [
    '¿Qué juegos de terror tenemos?',
    '¿Qué juegos de rol hay en el catálogo?',
    '¿Qué juegos de plataformas tenemos?',
    '¿Qué juegos cooperativos hay?',
    '¿Qué juegos de mundo abierto tenemos?',
    '¿Qué juegos de carreras hay en el catálogo?',
    '¿Qué juegos de estrategia tenemos?',
    '¿Qué juegos indie hay en el catálogo?',
    '¿Qué juegos de puzles tenemos?',
    '¿Qué juegos de lucha hay?',
  ],
};
export const SUGGESTIONS = Object.values(TOPICS).flat();

// What each page is about, by the start of its address: its questions are offered first
const PAGE_TOPICS = [
  ['#/season', ['rankings']],
  ['#/players', ['rankings', 'activity']],
  ['#/activity', ['activity']],
  ['#/games', ['catalog', 'groupGames']],
  ['#/library', ['groupGames', 'catalog']],
  ['#/recommendations', ['catalog']],
  ['#/wishlist', ['wishlist']],
  ['#/calendar', ['wishlist']],
  ['#/profile/ajustes', ['app']],
  ['#/profile', ['mine']],
];
const PAGE_QUESTIONS = [
  ['#/achievements', ['¿Qué logros me faltan por conseguir?', '¿Cuántos logros tengo?', '¿Qué logros se han desbloqueado últimamente?', '¿Quién ha desbloqueado más logros este año?']],
  ['#/challenges', ['¿Cómo funcionan los retos?', '¿Qué ha estado jugando el grupo últimamente?', '¿Cuál es mi racha actual?']],
];

// The page of a game or of a player: about the one on it
const ABOUT = {
  '#/game/': (name) => [`¿Quién ha jugado más a ${name}?`, `¿Cuánto se tarda en terminar ${name}?`, `¿Quién ha completado ${name}?`, `¿Qué nota le da el grupo a ${name}?`],
  '#/player/': (name) => [`¿A qué ha jugado más ${name} este año?`, `¿Cuántas horas ha jugado ${name} en total?`, `¿Qué logros ha conseguido ${name} últimamente?`, `¿Qué afinidad tengo con ${name}?`],
};

/** The questions that go with a page: `hash` is its address and `subject` the game or the player it is about, if any. */
export function pageQuestions(hash = '', subject = '') {
  const at = (list) => list.find(([prefix]) => hash.startsWith(prefix))?.[1];
  const about = Object.keys(ABOUT).find((prefix) => hash.startsWith(prefix));
  if (about) return subject ? ABOUT[about](subject) : [];
  return at(PAGE_QUESTIONS) ?? (at(PAGE_TOPICS) ?? []).flatMap((topic) => TOPICS[topic]);
}

/** `count` different questions at random: the ones that go with the page (`first`) and, if they are not enough, others of the
 * list (both are left as they are). */
export function pickSuggestions(count = SUGGESTION_COUNT, random = Math.random, first = []) {
  const picked = [];
  for (const pool of [[...first], SUGGESTIONS.filter((question) => !first.includes(question))]) {
    while (picked.length < count && pool.length) picked.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
  }
  return picked;
}

// The pages of the app an answer can lead to, by the name the API gives them (api/src/chat/links.py)
const PAGES = {
  season: { label: 'Temporada', href: '#/season' },
  players: { label: 'Jugadores', href: '#/players' },
  activity: { label: 'Actividad', href: '#/activity' },
  achievements: { label: 'Logros', href: '#/achievements' },
  wishlist: { label: 'Deseados', href: '#/wishlist' },
};

/** The links of an answer as { kind, label, href }: what is not a player, a game or a page known here is left out. */
export function answerLinks(links) {
  return (Array.isArray(links) ? links : []).map((link) => {
    if (link?.kind === 'player' && link.label) return { kind: 'player', label: link.label, href: `#/player/${encodeURIComponent(link.id)}` };
    if (link?.kind === 'game' && link.label) return { kind: 'game', label: link.label, href: gameHref(link.id) };
    const page = link?.kind === 'page' && Object.hasOwn(PAGES, link.id) ? PAGES[link.id] : null;
    if (!page) return null;
    if (link.id !== 'season' || !Number.isInteger(link.season)) return { kind: 'page', ...page };
    return link.season === 0
      ? { kind: 'page', label: 'Rankings del total', href: '#/season/total' }
      : { kind: 'page', label: `Temporada ${link.season}`, href: `#/season/${link.season}` };
  }).filter(Boolean);
}

/** The body of POST /chat: the question and the last turns before it. A turn that failed never got an answer, so it
 * is left out; the history starts with a question (a provider may refuse one that starts with an answer). */
export function toRequest(turns, text) {
  const history = turns
    .filter((t) => !t.failed && (t.role === 'user' || t.role === 'assistant'))
    .slice(-MAX_TURNS);
  while (history.length && history[0].role !== 'user') history.shift();
  return {
    message: text.trim().slice(0, MAX_QUESTION),
    history: history.map((t) => ({ role: t.role, content: t.content.slice(0, MAX_TURN_TEXT) })),
  };
}

// The conversation survives a reload in the session storage of the tab: it is the player's own, goes with the tab or the
// session, and the API still stores nothing of it.
export const CONVERSATION_KEY = 'lv-chat';
const KEPT_TURNS = 40;
const ROLES = ['user', 'assistant', 'error'];
const INTERRUPTED = 'La pregunta se quedó a medias al recargar la página';

export const packConversation = (userId, turns) => JSON.stringify({ user: userId, turns: turns.slice(-KEPT_TURNS) });

/** The turns kept for this user, or none (another user's, or a storage that holds anything else). A question the reload
 * caught without its answer is a failed one, so it can be asked again. */
export function unpackConversation(raw, userId) {
  let kept;
  try {
    kept = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!kept || kept.user !== userId || !Array.isArray(kept.turns)) return [];
  const turns = kept.turns
    .filter((t) => ROLES.includes(t?.role) && typeof t.content === 'string')
    .map((t) => ({ role: t.role, content: t.content, ...(t.failed ? { failed: true } : {}), ...(Array.isArray(t.links) ? { links: t.links } : {}) }));
  const last = turns.at(-1);
  if (last?.role === 'user') {
    last.failed = true;
    turns.push({ role: 'error', content: INTERRUPTED });
  }
  return turns;
}

// What an answer may carry of Markdown: `code`, **bold**, *italic* inside a line, headings, bulleted and numbered lists.
// Everything else (links, tables, HTML...) stays plain text, and none of it is ever turned into markup: ui/chat.js builds the
// elements from these parts, so what the model writes cannot add a tag, an attribute or a link.
const INLINE = /(`[^`\s](?:[^`]*[^`\s])?`|\*\*[^*]+\*\*|\*[^*\s](?:[^*]*[^*\s])?\*)/;

function token(text) {
  if (text.startsWith('`')) return { code: true, text: text.slice(1, -1) };
  if (text.startsWith('**')) return { bold: true, text: text.slice(2, -2) };
  return { italic: true, text: text.slice(1, -1) };
}

// split() with a group keeps what matched at the odd positions, so a stray asterisk in the plain text is never taken for one
function inline(line) {
  return line.split(INLINE).map((text, i) => (i % 2 ? token(text) : { text })).filter((part) => part.text);
}

const HEADING = /^\s{0,3}#{1,6}\s+(.*)$/;
const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;

/** An answer as blocks: { type: 'p', parts }, { type: 'ul' | 'ol', items: [parts] }; a heading is a paragraph in bold. */
export function parseAnswer(text) {
  const blocks = [];
  const item = (type, parts) => {
    const last = blocks[blocks.length - 1];
    if (last?.type === type) last.items.push(parts);
    else blocks.push({ type, items: [parts] });
  };
  for (const line of String(text ?? '').split('\n')) {
    if (!line.trim()) continue;
    const heading = line.match(HEADING);
    const bullet = line.match(BULLET);
    const numbered = line.match(NUMBERED);
    if (heading) blocks.push({ type: 'p', parts: inline(heading[1].trim()).map((p) => (p.code ? p : { ...p, bold: true })) });
    else if (bullet) item('ul', inline(bullet[1]));
    else if (numbered) item('ol', inline(numbered[1]));
    else blocks.push({ type: 'p', parts: inline(line.trim()) });
  }
  return blocks;
}
