// Declarative description of every admin section (its place in the sidebar is in nav.js). The generic controller in
// index.js renders the toolbar, table, pager, forms and delete flow from this.
//
// Entity: { label, nav? (shorter name for its tab), description? (line under the title), endpoint, search?, filters?, columns, fields, createFields?,
//           createLabel?, creates? (several ways to create: [{ label, choose?, fields | async () => fields, body }]; with more than one, a single createLabel button opens a form that chooses the type by `choose`), name(row), actions?, toolbarActions?, canDelete, deleteLabel?, deleteNote?,
//           selects?, orders?, defaultSort?, readOnly? (no edit button),
//           bulk? ({ noun, nouns }: rows can be ticked and edited together, see bulk.js; the API takes PATCH <endpoint> with the ids) }
//         or a custom page: { label, custom (module in this folder exporting render(panel, { entity, admin })) }
// Column: { label, render(row) -> html``, filter?(row) -> filters to apply on click, sort? (API sort key) }
// Select: { key, label, options: [[value, label], ...] | () => [...] }   sent to the API as ?key=value
// Orders: [['key:dir', label], ...]   a dropdown that sets the sort (key and dir are the API's sort and order)
// Action: { label, show?(row), run(row, admin) }   admin = { jumpTo, open, reload }
import { api } from '../../lib/api.js';
import { hoursLabel, themeLabel } from '../../lib/challenges.js';
import { formatDate, formatDuration, formatTimestamp } from '../../lib/format.js';
import { html } from '../../lib/html.js';
import { gameHref } from '../../lib/links.js';
import { euros } from '../../lib/money.js';
import { platformList, platformName } from '../../lib/platforms.js';
import { SPECIAL_NAMES, specialClass } from '../../lib/special.js';
import { badge, seasonYears, store } from './components.js';
import { ENTITY_OPTIONS, describe, detailParts } from './audit-labels.js';
import { approveProposal, rejectProposal } from './challenge-decisions.js';
import { closePoll } from './poll-actions.js';
import { closeTimerNow } from './dialogs.js';

const platformField = { key: 'platform', label: 'Plataforma', type: 'platform' };
/** A count of people that opens who they are (admin.js handles `game-people`); a zero has nobody to show. */
const peopleCount = (r, list) => (r[list] ? html`<button class="adm-link" data-act="game-people" data-list="${list}" data-game="${r.id}">${r[list]}</button>` : r[list]);
const duration = (sec) => (sec == null ? '—' : formatDuration(sec));
const platform = (id) => platformName(id) || '—';

// Filters shared by the tables that have seasons / platforms (options are read when the toolbar is drawn)
const seasonSelect = {
  key: 'season',
  label: 'Temporada',
  options: () => [['', 'Temporada: todas'], ...seasonYears().map((y) => [String(y), y])],
};
const platformSelect = { key: 'platform', label: 'Plataforma', options: () => [['', 'Plataforma: todas'], ...platformList().map((p) => [p.id, p.name])] };

// How long a group challenge lasts: a month, a week or free dates (it may begin later, and a voluntary one can be joined meanwhile)
const PERIOD_FIELD = { key: 'period', type: 'period' };
// ...and for a game or a themed challenge, a month may also repeat every month (a schedule: it needs a name to be listed)
const REPEATING_PERIOD_FIELD = { ...PERIOD_FIELD, repeatable: true };
// a challenge that repeats does not tell the group every month unless the admin says so
const ANNOUNCE_REPEAT = { key: 'period', values: { repeat: false } };
// Recurrence is built (the `repeat` types, the schedules, the second table) but not offered for now: this is the switch
const OFFER_RECURRENCE = false;
const SCHEDULABLE_PERIOD_FIELD = OFFER_RECURRENCE ? REPEATING_PERIOD_FIELD : PERIOD_FIELD; // the period of a game and a themed challenge
const REPEAT_NAME_FIELD = { key: 'label', label: 'Nombre (con el que se verá en la lista de los que se lanzan solos)', type: 'text', required: true, when: { key: 'period', is: 'repeat' } };
const WHEN = { type: 'heading', label: 'Cuándo' };
const WHAT = { type: 'heading', label: 'Qué' }; // the game comes after the period: a repeating challenge picks it another way
const GOAL = { type: 'heading', label: 'Objetivo' };
const WHO = { type: 'heading', label: 'Quién y aviso' };
const PARTICIPATION_FIELD = { key: 'participation', label: 'Quién participa', type: 'choice', default: 'auto', options: [['auto', 'Todos (pueden salirse)'], ['opt_in', 'Voluntario (hay que apuntarse)']] };

const COST_KINDS = { server: 'Servidor', domain: 'Dominio', other: 'Otro' };
const COST_PERIODS = { month: 'al mes', year: 'al año', once: 'una vez' };
const COST_FIELDS = [
  { key: 'name', label: 'Concepto', type: 'text', required: true },
  { key: 'kind', label: 'Tipo', type: 'choice', default: 'other', options: Object.entries(COST_KINDS) },
  { key: 'amount', label: 'Importe en euros (con IVA)', type: 'number', step: '0.01', required: true },
  { key: 'period', label: 'Cada cuánto', type: 'choice', default: 'month', options: Object.entries(COST_PERIODS) },
  { key: 'starts_on', label: 'Desde (el día de pago, si es una sola vez)', type: 'date', required: true },
  { key: 'ends_on', label: 'Hasta (opcional: el último día que vale)', type: 'date' },
  { key: 'note', label: 'Nota', type: 'text' },
];

// What sort of achievement it is: secret, special (its level) and once in a lifetime
const kindBadges = (r) => {
  const kinds = [r.secret ? badge('Secreto', 'ink') : '', SPECIAL_NAMES[r.special] ? badge(`Nivel ${r.special}`, specialClass(r.special).trim()) : '', r.lifetime ? badge('Único', 'gray') : ''];
  return kinds.some((k) => k !== '') ? html`<div class="adm-badges">${kinds}</div>` : '—';
};

const userColumn = { label: 'Usuario', sort: 'user', render: (r) => r.user || r.user_id, filter: (r) => ({ user_id: r.user_id }) };
const gameColumn = { label: 'Juego', card: 'title', sort: 'game', render: (r) => r.game || r.game_id, filter: (r) => ({ game_id: r.game_id, game_name: r.game }) };

export const ENTITIES = {
  users: {
    label: 'Usuarios',
    description: 'Cuentas de los jugadores. Las crea un administrador; no hay registro público.',
    endpoint: '/manage/users',
    search: true,
    columns: [
      { label: 'Usuario', render: (r) => r.username },
      { label: 'Nombre', render: (r) => r.name || '—' },
      { label: 'Email', render: (r) => r.email || '—' },
      { label: 'Estado', render: (r) => html`<div class="adm-badges nowrap">${r.is_admin ? badge('Admin', 'purple') : ''}${badge(r.is_active ? 'Activo' : 'Inactivo', r.is_active ? 'green' : 'red')}</div>` },
      { label: 'Sesiones', render: (r) => r.sessions },
      { label: 'Biblioteca', render: (r) => r.library },
      { label: 'Notas', render: (r) => r.scores },
      { label: 'Logros', render: (r) => r.awards },
    ],
    fields: [
      { key: 'email', label: 'Email (inicio de sesión)', type: 'text' },
      { key: 'username', label: 'Usuario (apodo)', type: 'text', required: true },
      { key: 'name', label: 'Nombre', type: 'text' },
      { key: 'telegram_id', label: 'Telegram ID (el bot lo usa para escribirle)', type: 'number' },
      { key: 'is_admin', label: 'Administrador', type: 'checkbox' },
      { key: 'is_active', label: 'Activo', type: 'checkbox' },
      { key: 'new_password', label: 'Nueva contraseña (dejar vacío para no cambiarla)', type: 'password' },
    ],
    createFields: [
      { key: 'email', label: 'Email (inicio de sesión)', type: 'text', required: true },
      { key: 'username', label: 'Usuario (apodo)', type: 'text', required: true },
      { key: 'name', label: 'Nombre', type: 'text' },
      { key: 'telegram_id', label: 'Telegram ID (opcional)', type: 'number' },
      { key: 'password', label: 'Contraseña (compártela con el usuario)', type: 'password', required: true },
      { key: 'is_admin', label: 'Administrador', type: 'checkbox' },
      { key: 'is_active', label: 'Activo', type: 'checkbox', default: true },
    ],
    createLabel: 'Nuevo usuario',
    name: (r) => r.username,
    actions: [
      { label: 'Sesiones', run: (r, admin) => admin.jumpTo('timers', { user_id: r.id }) },
      { label: 'Biblioteca', run: (r, admin) => admin.jumpTo('library', { user_id: r.id }) },
      { label: 'Puntuaciones', run: (r, admin) => admin.jumpTo('scores', { user_id: r.id }) },
      { label: 'Logros', run: (r, admin) => admin.jumpTo('awards', { user_id: r.id }) },
    ],
    canDelete: true,
    deleteNote: 'Se borrarán también sus sesiones, biblioteca y logros.',
  },

  games: {
    label: 'Juegos',
    description: 'Catálogo de juegos compartido por todos. Los metadatos y portadas vienen de IGDB.',
    endpoint: '/manage/games',
    search: true,
    selects: [
      { key: 'data', label: 'Datos', options: [['', 'Datos: todos'], ['pending', 'Incompletos'], ['unlinked', 'Sin ID de IGDB']] },
      { key: 'usage', label: 'Uso', options: [['', 'Uso: todos'], ['unused', 'Sin uso (nadie lo quiere)'], ['wished', 'Solo deseados (sin sesiones ni jugadores)'], ['unplayed', 'Sin sesiones ni jugadores']] },
    ],
    defaultSort: { key: 'name', dir: 'asc' },
    orders: [['name:asc', 'Orden: alfabético'], ['release_date:desc', 'Más nuevos'], ['wishes:desc', 'Más deseados']],
    columns: [
      {
        label: 'Juego',
        sort: 'name',
        render: (r) => html`<div class="adm-game">
          ${r.image_url ? html`<img src="${r.image_url}" alt="" loading="lazy" />` : html`<span>🎮</span>`}
          <div><a class="adm-link" href="${gameHref(r.id)}"><strong>${r.name}</strong></a>${r.is_dlc ? badge('DLC', 'purple') : ''}<div class="adm-sub">${r.dev || ''}</div></div>
        </div>`,
      },
      {
        label: 'Lanzamiento',
        sort: 'release_date',
        render: (r) => html`${r.release_date || '—'}${r.upcoming ? badge('Sin salir', 'orange') : ''}${r.early_access ? badge('Early access', 'orange') : ''}`,
      },
      { label: 'Sesiones', sort: 'sessions', render: (r) => r.sessions },
      { label: 'Jugadores', sort: 'players', render: (r) => peopleCount(r, 'players') },
      { label: 'Deseado por', sort: 'wishes', render: (r) => peopleCount(r, 'wishes') },
      { label: 'Uso', render: (r) => (r.unused ? badge('Sin uso', 'red') : r.sessions || r.players ? '' : r.wishes ? badge('Solo deseado', 'orange') : badge('Sin sesiones', 'gray')) },
    ],
    fields: [
      { key: 'name', label: 'Nombre', type: 'text', required: true },
      { key: 'dev', label: 'Desarrolladora', type: 'text' },
      { key: 'release_date', label: 'Lanzamiento oficial', type: 'date' },
      { key: 'early_access_date', label: 'Entró en early access (vacío: no lo ha tenido)', type: 'date' },
      { key: 'genres', label: 'Géneros (coma)', type: 'text' },
      { key: 'tags', label: 'Etiquetas (coma)', type: 'text' },
      { key: 'avg_time', label: 'Tiempo medio, historia principal (s)', type: 'number' },
      { key: 'time_extra', label: 'Tiempo historia + extras (s)', type: 'number' },
      { key: 'time_100', label: 'Tiempo completista (s)', type: 'number' },
      { key: 'time_all', label: 'Tiempo de todos los estilos (s)', type: 'number' },
      { key: 'image_url', label: 'Imagen (URL)', type: 'text' },
      { key: 'steam_id', label: 'Steam ID', type: 'text' },
      { key: 'igdb_id', label: 'IGDB ID', type: 'number' },
      { key: 'igdb_slug', label: 'Dirección en IGDB (slug)', type: 'text' },
      { key: 'themes', label: 'Temas de IGDB (coma)', type: 'text' },
      { key: 'franchises', label: 'Franquicias de IGDB (coma)', type: 'text' },
      { key: 'collections', label: 'Colecciones de IGDB (coma)', type: 'text' },
      { key: 'slug', label: 'Slug', type: 'text' },
      { key: 'is_dlc', label: 'Es un DLC o una expansión', type: 'checkbox' },
      { key: 'parent_game_id', label: 'Juego base (opcional)', type: 'game', nameKey: 'parent_name', clearable: true, checks: 'is_dlc' },
    ],
    name: (r) => r.name,
    actions: [
      { label: 'Sesiones', run: (r, admin) => admin.jumpTo('timers', { game_id: r.id, game_name: r.name }) },
      { label: 'Biblioteca', run: (r, admin) => admin.jumpTo('library', { game_id: r.id, game_name: r.name }) },
      { label: 'Puntuaciones', run: (r, admin) => admin.jumpTo('scores', { game_id: r.id, game_name: r.name }) },
      { label: 'Logros', run: (r, admin) => admin.jumpTo('awards', { game_id: r.id, game_name: r.name }) },
      { label: 'Resincronizar (IGDB y HLTB)…', run: async (r, admin) => (await import('./resync.js')).resyncGame(r, admin) },
    ],
    toolbarActions: [{ act: 'hltb-sync', label: 'Sincronizar tiempos (HLTB)…' }, { act: 'igdb-sync', label: 'Enlazar con IGDB…' }, { act: 'early-access-scan', label: 'Detectar early access (IGDB)…' }],
    canDelete: true,
    deleteNote: 'Se borrarán también sus sesiones, entradas de biblioteca y logros.',
  },

  platforms: {
    label: 'Plataformas',
    description: 'Plataformas que se pueden elegir en sesiones y biblioteca.',
    endpoint: '/manage/platforms',
    paged: false,
    defaultSort: { key: 'name', dir: 'asc' },
    columns: [
      { label: 'Plataforma', sort: 'name', render: (r) => html`<strong>${r.name}</strong><div class="adm-sub">${r.id}</div>` },
      { label: 'Sesiones', sort: 'sessions', render: (r) => r.sessions },
      { label: 'Biblioteca', sort: 'library', render: (r) => r.library },
    ],
    fields: [{ key: 'name', label: 'Nombre', type: 'text', required: true }],
    createFields: [{ key: 'name', label: 'Nombre', type: 'text', required: true }],
    createLabel: 'Nueva plataforma',
    name: (r) => r.name,
    actions: [
      { label: 'Sesiones', show: (r) => r.sessions > 0, run: (r, admin) => admin.jumpTo('timers', { platform: r.id }) },
      { label: 'Biblioteca', show: (r) => r.library > 0, run: (r, admin) => admin.jumpTo('library', { platform: r.id }) },
    ],
    canDelete: true,
    deleteNote: 'Solo se puede borrar una plataforma que ninguna sesión ni entrada de biblioteca use. Renombrarla no afecta a lo que ya la tiene.',
  },

  costs: {
    label: 'Gastos',
    description: 'Lo que cuesta mantener la app, como tarifas con los días en que valen. El servidor se apunta solo desde Hetzner cuando cambia su precio; el dominio y lo demás se añaden aquí.',
    endpoint: '/manage/costs',
    paged: false,
    columns: [
      { label: 'Concepto', render: (r) => html`<strong>${r.name}</strong><div class="adm-sub">${COST_KINDS[r.kind]}${r.source === 'hetzner' ? ' · desde Hetzner' : ''}${r.note ? ` · ${r.note}` : ''}</div>` },
      { label: 'Importe', render: (r) => `${euros(Math.round(r.amount * 100))} ${COST_PERIODS[r.period]}` },
      { label: 'Desde', render: (r) => formatDate(r.starts_on) },
      { label: 'Hasta', render: (r) => (r.period === 'once' ? '—' : r.ends_on ? formatDate(r.ends_on) : badge('Vigente', 'green')) },
    ],
    fields: COST_FIELDS,
    createFields: COST_FIELDS,
    createLabel: 'Nuevo gasto',
    name: (r) => r.name,
    canDelete: true,
    deleteNote: 'Si borras la tarifa abierta del servidor, el aviso diario de Hetzner la vuelve a abrir desde el día en que se creó. Para dejar de contar un servidor que ya no existe, ponle una fecha de fin.',
  },

  timers: {
    label: 'Sesiones',
    description: 'Todas las sesiones de juego, en curso o cerradas. La temporada sale de la fecha de inicio.',
    endpoint: '/manage/timers',
    filters: ['user', 'game', 'active'],
    selects: [seasonSelect, platformSelect],
    defaultSort: { key: 'start', dir: 'desc' },
    columns: [
      userColumn,
      gameColumn,
      { label: 'Inicio', sort: 'start', render: (r) => formatTimestamp(r.start_time) },
      { label: 'Fin', sort: 'end', render: (r) => (r.is_active ? badge('En curso', 'orange') : formatTimestamp(r.end_time)) },
      { label: 'Duración', sort: 'duration', render: (r) => duration(r.duration_seconds) },
      { label: 'Plataforma', sort: 'platform', render: (r) => platform(r.platform) },
      { label: 'Temp.', sort: 'season', render: (r) => r.season ?? '—' },
    ],
    fields: [
      { key: 'game_id', label: 'Juego (cámbialo si se registró en otro por error)', type: 'game', nameKey: 'game' },
      { key: 'start_time', label: 'Inicio', type: 'datetime', required: true },
      { key: 'end_time', label: 'Fin', type: 'datetime', omitEmpty: true },
      platformField,
      { key: 'notes', label: 'Notas', type: 'text' },
    ],
    createFields: [
      { key: 'user_id', label: 'Usuario', type: 'user', required: true },
      { key: 'game_id', label: 'Juego', type: 'game', required: true },
      { key: 'start_time', label: 'Inicio', type: 'datetime', required: true },
      { key: 'end_time', label: 'Fin', type: 'datetime', required: true },
      platformField,
      { key: 'notes', label: 'Notas', type: 'text' },
    ],
    createLabel: 'Nueva sesión',
    bulk: { noun: 'sesión', nouns: 'sesiones' },
    name: (r) => `${r.game || r.game_id} · ${formatTimestamp(r.start_time)}`,
    actions: [
      { label: 'Cerrar ahora', show: (r) => r.is_active, run: (r, admin) => closeTimerNow(r, admin) },
    ],
    canDelete: true,
  },

  library: {
    label: 'Biblioteca',
    description: 'Juegos de la biblioteca de cada jugador por temporada, con su estado.',
    endpoint: '/manage/library',
    filters: ['user', 'game'],
    selects: [
      seasonSelect,
      platformSelect,
      { key: 'completed', label: 'Completado', options: [['', 'Completado: todos'], ['yes', 'Completados'], ['no', 'Sin completar']] },
    ],
    defaultSort: { key: 'season', dir: 'desc' },
    columns: [
      userColumn,
      gameColumn,
      { label: 'Plataforma', sort: 'platform', render: (r) => platform(r.platform) },
      { label: 'Temp.', sort: 'season', render: (r) => r.season ?? '—' },
      { label: 'Inicio', sort: 'started', render: (r) => r.started_date || '—' },
      { label: 'Completado', sort: 'completed', render: (r) => (r.completed ? badge(`Sí ${r.completed_date || ''}`, 'green') : badge('No', 'gray')) },
      { label: 'Abandonado', render: (r) => (r.abandoned_at ? badge(formatTimestamp(r.abandoned_at), 'orange') : '—') },
    ],
    fields: [
      platformField,
      { key: 'started_date', label: 'Fecha de inicio (su año es la temporada)', type: 'date', required: true },
      { key: 'completed', label: 'Completado', type: 'checkbox' },
      { key: 'completed_date', label: 'Fecha de completado', type: 'date' },
      { key: 'abandoned_at', label: 'Abandonado el (vacío = no; una sesión posterior lo retoma)', type: 'datetime' },
    ],
    createFields: [
      { key: 'user_id', label: 'Usuario', type: 'user', required: true },
      { key: 'game_id', label: 'Juego', type: 'game', required: true },
      platformField,
      { key: 'started_date', label: 'Fecha de inicio (vacío = hoy; su año es la temporada)', type: 'date' },
    ],
    createLabel: 'Nueva entrada',
    name: (r) => `${r.user} · ${r.game}`,
    canDelete: true,
  },

  scores: {
    label: 'Puntuaciones',
    description: 'La nota (1-100) que cada jugador ha dado a un juego: una por jugador y juego, sea cual sea la temporada.',
    endpoint: '/manage/scores',
    filters: ['user', 'game'],
    defaultSort: { key: 'updated', dir: 'desc' },
    columns: [
      userColumn,
      gameColumn,
      { label: 'Nota', sort: 'score', render: (r) => r.score },
      { label: 'Cambiada', sort: 'updated', render: (r) => formatTimestamp(r.updated_at) },
    ],
    fields: [{ key: 'score', label: 'Nota (1-100)', type: 'number', required: true }],
    createFields: [
      { key: 'user_id', label: 'Usuario', type: 'user', required: true },
      { key: 'game_id', label: 'Juego', type: 'game', required: true },
      { key: 'score', label: 'Nota (1-100)', type: 'number', required: true },
    ],
    createLabel: 'Nueva puntuación',
    name: (r) => `${r.user} · ${r.game}`,
    canDelete: true,
  },

  challenges: {
    label: 'Retos',
    description: 'Los retos del grupo se lanzan y se borran aquí, y solo aquí: son de la app, no de un jugador. Los jugadores lanzan los suyos, personales, desde la página Retos; aquí se ven todos.',
    endpoint: '/manage/challenges',
    companion: 'schedules',
    paged: false,
    readOnly: true,
    columns: [
      { label: 'Reto', render: (r) => html`<strong>${r.title}</strong><div class="adm-sub">${r.label} · ${r.scope === 'group' ? 'de grupo' : `de ${r.owner ?? '—'}`}</div>` },
      { label: 'Periodo', render: (r) => html`${formatDate(r.starts_on)} – ${formatDate(r.ends_on)}` },
      { label: 'Estado', render: (r) => ({ active: badge('En marcha', 'green'), upcoming: badge('Próximo', 'orange'), finished: badge('Terminado', 'gray') })[r.status] },
      { label: 'Participan', render: (r) => `${r.players} (${r.accumulated_seconds != null ? `${hoursLabel(r.accumulated_seconds)} en total` : `${r.done_players} cumplen`})${r.participation === 'opt_in' ? ' · voluntario' : ''}` },
      { label: 'Total', render: (r) => (r.total_done ? badge(r.notified ? 'Alcanzado, avisado' : 'Alcanzado', 'green') : '—') },
      { label: 'Lanzado por', render: (r) => r.created_by ?? '—' },
    ],
    // one type per template of the group (the personal ones are the players'): a single button, the type is chosen in the form;
    // a month that repeats is scheduled instead of launched (`repeat`: where that goes)
    createLabel: 'Lanzar reto',
    confirmCreate: true, // a summary and a second "yes" before launching: a group challenge is announced and cannot be edited
    creates: [
      {
        label: 'Lanzar reto de juego',
        choose: 'Reto de juego',
        body: { kind: 'game' },
        repeat: '/manage/challenge-schedules',
        fields: [
          WHEN,
          SCHEDULABLE_PERIOD_FIELD,
          REPEAT_NAME_FIELD,
          WHAT,
          { key: 'game_id', label: 'Juego', type: 'game', required: true, when: { key: 'period', not: 'repeat' } },
          { key: 'games', label: 'Juegos de la rotación (en este orden; al acabar la lista vuelve a empezar; con uno solo se repite siempre)', type: 'games', required: true, when: { key: 'period', is: 'repeat' } },
          GOAL,
          { key: 'min_hours_each', label: 'Horas mínimas por jugador', type: 'number', step: '0.5', default: 5, required: true },
          { key: 'min_hours_total', label: 'Horas mínimas entre todos', type: 'number', step: '0.5', default: 20, required: true },
          { key: 'versus', label: 'Además es una competición (gana quien más avance)', type: 'checkbox', default: false },
          WHO,
          PARTICIPATION_FIELD,
          { key: 'announce', label: 'Avisar al grupo (Telegram y notificaciones)', type: 'checkbox', default: false, defaultBy: ANNOUNCE_REPEAT },
          { key: 'notice_title', label: 'Título del aviso (opcional)', hint: 'Solo para el mensaje que se envía al grupo; el reto no lo guarda. Se le añade el juego o la temática: «Juego del fin de semana» sale como «Juego del fin de semana: Hades».', placeholder: 'Juego del fin de semana', maxLength: 80, type: 'text', when: { key: 'announce', is: true } },
        ],
      },
      {
        label: 'Lanzar horas entre todos',
        choose: 'Horas entre todos',
        body: { kind: 'group_hours' },
        fields: [
          WHEN,
          PERIOD_FIELD,
          GOAL,
          { key: 'min_hours_total', label: 'Horas entre todos (de cualquier juego)', type: 'number', step: '0.5', default: 40, required: true },
          { key: 'versus', label: 'Además es una competición (gana quien más aporte)', type: 'checkbox', default: false },
          WHO,
          PARTICIPATION_FIELD,
          { key: 'announce', label: 'Avisar al grupo (Telegram y notificaciones)', type: 'checkbox', default: false },
          { key: 'notice_title', label: 'Título del aviso (opcional)', hint: 'Solo para el mensaje que se envía al grupo; el reto no lo guarda. Se le añade el juego o la temática: «Juego del fin de semana» sale como «Juego del fin de semana: Hades».', placeholder: 'Juego del fin de semana', maxLength: 80, type: 'text', when: { key: 'announce', is: true } },
        ],
      },
      {
        label: 'Lanzar horas en un juego',
        choose: 'Horas en un juego',
        body: { kind: 'game_hours' },
        // only counts: no minimum and no total, and the group hears how many were put in when it ends
        fields: [
          WHEN,
          PERIOD_FIELD,
          WHAT,
          { key: 'game_id', label: 'Juego', type: 'game', required: true },
          { key: 'versus', label: 'Además es una competición (gana quien más juegue)', type: 'checkbox', default: false },
          WHO,
          PARTICIPATION_FIELD,
          { key: 'announce', label: 'Avisar al grupo (Telegram y notificaciones)', type: 'checkbox', default: false },
          { key: 'notice_title', label: 'Título del aviso (opcional)', hint: 'Solo para el mensaje que se envía al grupo; el reto no lo guarda. Se le añade el juego o la temática: «Juego del fin de semana» sale como «Juego del fin de semana: Hades».', placeholder: 'Juego del fin de semana', maxLength: 80, type: 'text', when: { key: 'announce', is: true } },
        ],
      },
      {
        label: 'Lanzar reto temático',
        choose: 'Reto temático',
        body: { kind: 'themed' },
        repeat: '/manage/challenge-schedules',
        // the themes that have games in the database: loaded when the form opens
        fields: async () => {
          const themes = await api('/manage/challenges/themes');
          return [
            WHEN,
            SCHEDULABLE_PERIOD_FIELD,
            REPEAT_NAME_FIELD,
            WHAT,
            { key: 'theme', label: 'Temática', type: 'choice', required: true, options: themes.length ? themes.map((t) => [t.theme, themeLabel(t)]) : [['', 'No hay temáticas']] },
            GOAL,
            { key: 'mode', label: 'Objetivo de cada jugador', type: 'choice', required: true, default: 'play', options: [['play', 'Jugar unas horas'], ['complete', 'Completar al menos un juego']] },
            { key: 'min_hours_each', label: 'Horas mínimas por jugador (si hay que jugar)', type: 'number', step: '0.5', default: 2 },
            { key: 'min_hours_total', label: 'Horas entre todos (opcional, si hay que jugar)', type: 'number', step: '0.5' },
            { key: 'min_games_total', label: 'Juegos completados entre todos (opcional, si hay que completar)', type: 'number', step: '1' },
            { key: 'versus', label: 'Además es una competición (gana quien más avance)', type: 'checkbox', default: false },
            WHO,
            PARTICIPATION_FIELD,
            { key: 'announce', label: 'Avisar al grupo (Telegram y notificaciones)', type: 'checkbox', default: false, defaultBy: ANNOUNCE_REPEAT },
            { key: 'notice_title', label: 'Título del aviso (opcional)', hint: 'Solo para el mensaje que se envía al grupo; el reto no lo guarda. Se le añade el juego o la temática: «Juego del fin de semana» sale como «Juego del fin de semana: Hades».', placeholder: 'Juego del fin de semana', maxLength: 80, type: 'text', when: { key: 'announce', is: true } },
          ];
        },
      },
    ],
    name: (r) => r.title,
    canDelete: true,
    deleteNote: 'Se borra el reto y quién se salió de él. Los resultados dejan de salir en los perfiles.',
  },

  proposals: {
    label: 'Propuestas de retos',
    nav: 'Propuestas',
    description: 'Retos del grupo que proponen los jugadores desde la página Retos (de juego o temático). Aprobar una la lanza como un reto del grupo, con las opciones que eligieron; rechazarla deja una nota que ve quien la propuso. Si el mes ya pasó no se puede aprobar: recházala.',
    endpoint: '/manage/challenge-proposals',
    paged: false,
    readOnly: true,
    columns: [
      { label: 'Propuesta', render: (r) => html`<strong>${r.title}</strong><div class="adm-sub">${r.label}</div>` },
      { label: 'Propuesta por', render: (r) => r.proposer?.name ?? '—' },
      { label: 'Estado', render: (r) => ({ pending: badge('Esperando', 'orange'), approved: badge('Aprobada', 'green'), rejected: badge('Rechazada', 'gray') })[r.status] },
      { label: 'Cuándo', render: (r) => formatTimestamp(r.created_at) },
      { label: 'Decisión', card: 'full', render: (r) => (r.status === 'pending' ? '—' : html`${r.decided_by ?? '—'}${r.decision_note ? html`<div class="adm-sub">${r.decision_note}</div>` : ''}`) },
    ],
    actions: [
      { label: 'Aprobar y lanzar…', show: (r) => r.status === 'pending', run: (r, admin) => approveProposal(r, admin) },
      { label: 'Rechazar…', show: (r) => r.status === 'pending', run: (r, admin) => rejectProposal(r, admin) },
    ],
    name: (r) => r.title,
    canDelete: true,
    deleteNote: 'Se borra la propuesta; el reto que lanzó, si lo hizo, sigue.',
  },

  polls: {
    label: 'Encuestas',
    description: 'Encuestas al grupo de Telegram, de una en una (no se puede lanzar otra mientras haya una abierta): no anónimas, así que aquí se ve quién votó qué. Se cierran a mano o al llegar su fecha límite; al cerrarlas se avisa al grupo de la opción ganadora. Si Telegram no deja pararla, la encuesta queda cerrada aquí igualmente (ya no cuentan los votos) y se vuelve a intentar sola durante un día.',
    endpoint: '/manage/polls',
    paged: false,
    readOnly: true,
    columns: [
      { label: 'Encuesta', render: (r) => html`<strong>${r.question}</strong><div class="adm-sub">${r.multiple ? 'Varias respuestas' : 'Una respuesta'}${r.allow_adding_options ? ' · el grupo puede añadir opciones' : ''} · ${r.voters} ${r.voters === 1 ? 'votante' : 'votantes'}</div>` },
      {
        label: 'Resultado',
        card: 'full',
        render: (r) => html`<ul class="adm-list">${r.options.map((o, i) => html`<li>${r.winners.includes(i) ? '🏆 ' : ''}${o.text} <span class="adm-sub">· ${o.votes} ${o.votes === 1 ? 'voto' : 'votos'}</span>${o.voters.length ? html`<div class="adm-sub">${o.voters.map((v) => v.name ?? 'sin cuenta').join(', ')}</div>` : ''}</li>`)}</ul>`,
      },
      {
        label: 'Estado',
        render: (r) => html`${r.status === 'open' ? badge('Abierta', 'green') : badge('Cerrada', 'gray')}${r.status === 'closed' && !r.telegram_stopped ? badge('Sigue abierta en Telegram', 'orange') : ''}${r.missed_votes ? badge('Faltan votos', 'orange') : ''}`,
      },
      { label: 'Límite', render: (r) => (r.closed_at ? html`Cerrada ${formatTimestamp(r.closed_at)}` : r.closes_at ? formatTimestamp(r.closes_at) : 'A mano') },
    ],
    confirmCreate: 'Encuesta', // it is published in the Telegram group
    confirmNote: 'Se publicará en el grupo de Telegram.',
    creates: [
      {
        label: 'Lanzar encuesta',
        body: {},
        fields: [
          { key: 'question', label: 'Pregunta (hasta 300 caracteres)', type: 'textarea', grow: true, maxLength: 300, required: true },
          { key: 'options', label: 'Opciones de respuesta (de 2 a 10)', type: 'options', min: 2, max: 10, maxLength: 100, required: true },
          { key: 'multiple', label: 'Se pueden elegir varias opciones', type: 'checkbox', default: false },
          { key: 'allow_adding_options', label: 'Cualquiera del grupo puede añadir opciones nuevas', type: 'checkbox', default: false },
          { key: 'closes_at', label: 'Fecha límite (opcional; sin ella se cierra a mano)', type: 'datetime' },
        ],
      },
    ],
    actions: [
      { label: 'Cerrar…', show: (r) => r.status === 'open', run: (r, admin) => closePoll(r, admin) },
      { label: 'Cerrar en Telegram', show: (r) => r.status === 'closed' && !r.telegram_stopped, run: (r, admin) => closePoll(r, admin) },
    ],
    name: (r) => r.question,
    canDelete: true,
    deleteNote: 'Se borra la encuesta con sus votos; el mensaje se queda en el grupo. Solo se puede borrar una encuesta cerrada.',
  },

  // Not a tab of its own: it is the second table of Retos (`companion`), and its forms are types of the launch form
  schedules: {
    label: 'Se lanzan solos cada mes',
    description: 'Retos del grupo que se lanzan solos el primer día de cada mes (a las 06:00): un temático con las mismas opciones, o un reto de juego cuyo juego rota por una lista. Cada mes se lanza una sola vez; si no se puede lanzar, aquí se ve por qué. No avisan al grupo salvo que lo marques.',
    endpoint: '/manage/challenge-schedules',
    paged: false,
    columns: [
      { label: 'Reto', render: (r) => html`<strong>${r.label}</strong><div class="adm-sub">${r.kind_label}${r.kind === 'themed' ? ` · ${r.options.theme ?? r.options.tag}` : ''}</div>` },
      {
        label: 'Lanza',
        render: (r) => (r.games
          ? html`<div>Este mes: ${r.this_month ?? 'aún no empieza'}</div><div class="adm-sub">Próximo: ${r.next_month} · rota por ${r.games.length}</div>`
          : html`Cada mes, desde ${formatDate(r.first_month)}`),
      },
      { label: 'Estado', render: (r) => html`${r.active ? badge('Activo', 'green') : badge('Parado', 'gray')}${r.participation === 'opt_in' ? badge('Voluntario', 'ink') : ''}${r.announce ? badge('Avisa', 'orange') : ''}` },
      { label: 'Último mes', card: 'full', render: (r) => (r.last_status ? html`<div class="adm-sub">${r.last_status}</div>` : '—') },
    ],
    fields: [
      { key: 'label', label: 'Nombre', type: 'text', required: true },
      { key: 'active', label: 'Activo (parado, no lanza nada)', type: 'checkbox' },
      { key: 'announce', label: 'Avisar al grupo cuando se lance (Telegram y notificaciones)', type: 'checkbox' },
      PARTICIPATION_FIELD,
      { key: 'games', label: 'Juegos de la rotación (en este orden; cambiar la lista cambia el juego de los próximos meses)', type: 'games' },
    ],
    name: (r) => r.label,
    canDelete: true,
    deleteNote: 'Se borra la programación; los retos que ya lanzó siguen.',
  },

  achievements: {
    label: 'Logros',
    nav: 'Logros',
    description: 'Logros que se pueden conseguir: su título, descripción (cómo se consigue), mensaje del aviso e imagen, y si están activos, son secretos o especiales (aura plateada, dorada o morada). Uno inactivo no lo consigue nadie, no se anuncia, no se recalcula y no aparece en la página de logros; los nuevos empiezan inactivos hasta que los actives (y luego puedes recalcularlos).',
    toolbarActions: [{ act: 'recalculate-achievements', label: 'Recalcular logros…' }],
    endpoint: '/manage/achievements',
    paged: false,
    columns: [
      { label: 'Imagen', card: 'image', render: (r) => (r.has_image ? html`<img class="adm-ach" src="/api/v1/utils/achievement-image/${r.key}?v=${Date.now()}" alt="" />` : '—') },
      { label: 'Logro', card: 'title', render: (r) => html`<strong>${r.title}</strong><div class="adm-sub">${r.key}</div>` },
      { label: 'Estado', render: (r) => (r.active ? badge('Activo', 'green') : badge('Inactivo', 'orange')) },
      { label: 'Tipo', render: kindBadges },
      { label: 'Desde', render: (r) => r.valid_from_season },
      { label: 'Concedido', render: (r) => r.awarded },
    ],
    fields: [
      { key: 'title', label: 'Título', type: 'text', required: true },
      { key: 'description', label: 'Descripción (cómo se consigue; la ven todos menos en los secretos que aún no tienen)', type: 'textarea', rows: 3 },
      { key: 'message', label: 'Mensaje del aviso ({} = usuario / juego)', type: 'textarea', rows: 8 },
      { key: 'active', label: 'Activo', type: 'checkbox' },
      { key: 'secret', label: 'Secreto (oculto para quien no lo tiene; se anuncia sin decir cuál y el jugador lo recibe en privado). Los especiales siempre lo son', type: 'checkbox' },
      {
        key: 'special',
        label: 'Especial (aura de su color; el aviso dice que es especial)',
        type: 'select',
        options: [[0, 'Ninguno'], ...Object.entries(SPECIAL_NAMES).map(([level, name]) => [Number(level), `${name} (nivel ${level})`])],
      },
      { key: 'valid_from_season', label: 'Válido desde la temporada (antes de ella nadie lo consigue ni cuenta)', type: 'number', required: true },
      {
        key: 'image',
        label: 'Imagen (PNG o JPG; sin elegir se queda la actual)',
        type: 'image',
        current: (r) => (r.has_image ? `/api/v1/utils/achievement-image/${r.key}` : null),
        upload: (r) => `/utils/achievement-image/${encodeURIComponent(r.key)}`,
      },
    ],
    name: (r) => r.title,
    actions: [{ label: 'Quién lo tiene', show: (r) => r.awarded > 0, run: (r, admin) => admin.jumpTo('awards', { achievement_id: String(r.id) }) }],
    canDelete: false,
  },

  awards: {
    label: 'Logros concedidos',
    nav: 'Logros',
    description: 'Lo que ha desbloqueado cada jugador, secretos incluidos. Se puede cambiar la fecha (su año es la temporada) y el juego, o revocarlo; nada de esto avisa por Telegram. Un logro revocado vuelve a concederse en la siguiente comprobación si el jugador aún cumple la condición: corrige antes los datos que lo provocaron.',
    endpoint: '/manage/user-achievements',
    filters: ['user', 'game'],
    selects: [
      { key: 'achievement_id', label: 'Logro', options: () => [['', 'Logro: todos'], ...store.achievements.map((a) => [String(a.id), a.title])] },
      seasonSelect,
    ],
    defaultSort: { key: 'date', dir: 'desc' },
    columns: [
      userColumn,
      {
        label: 'Logro',
        card: 'title',
        sort: 'achievement',
        render: (r) => html`<strong>${r.title || r.key}</strong><div class="adm-sub">${r.key}</div>`,
        filter: (r) => ({ achievement_id: String(r.achievement_id) }),
      },
      { label: 'Tipo', render: kindBadges },
      { ...gameColumn, card: null, render: (r) => r.game || '—', filter: (r) => (r.game_id ? { game_id: r.game_id, game_name: r.game } : {}) },
      { label: 'Fecha', sort: 'date', render: (r) => html`<span class="adm-nowrap">${formatDate(r.date)}</span>` },
      { label: 'Temp.', sort: 'season', render: (r) => r.season ?? '—' },
    ],
    fields: [
      { key: 'date', label: 'Fecha en la que se obtuvo (su año es la temporada)', type: 'date', required: true },
      { key: 'game_id', label: 'Juego con el que se obtuvo', type: 'game', nameKey: 'game', clearable: true },
    ],
    name: (r) => `${r.user || r.user_id} · ${r.title || r.key}`,
    canDelete: true,
    deleteLabel: 'Revocar',
    deleteNote: 'El logro se revoca sin avisar por Telegram. Si el jugador sigue cumpliendo la condición, la próxima comprobación lo volverá a conceder: corrige antes los datos que lo provocaron.',
  },
};

ENTITIES.audit = {
  label: 'Registro',
  description: 'Qué ha cambiado cada administrador desde el panel y cómo estaba antes (solo los cambios que salieron bien), y los accesos y cambios de contraseña de todas las cuentas, con la dirección desde la que se hicieron.',
  endpoint: '/manage/audit',
  filters: ['user'],
  selects: [
    { key: 'events', label: 'Tipo', options: [['', 'Tipo: todos'], ['false', 'Cambios del panel'], ['true', 'Accesos, seguridad e IA']] },
    { key: 'entity', label: 'Sección', options: [['', 'Sección: todas'], ...ENTITY_OPTIONS] },
    { key: 'method', label: 'Acción', options: [['', 'Acción: todas'], ['POST', 'Creaciones'], ['PATCH', 'Ediciones'], ['PUT', 'Cambios de ajustes'], ['DELETE', 'Borrados']] },
  ],
  readOnly: true,
  columns: [
    { label: 'Cuándo', render: (r) => formatTimestamp(r.created_at) },
    { label: 'Usuario', render: (r) => r.username },
    { label: 'Acción', card: 'title', render: (r) => html`<strong>${describe(r)}</strong><div class="adm-sub">${r.method} ${r.path.replace(/^.*?\/manage/, '')}</div>` },
    {
      label: 'Detalle',
      card: 'full',
      render: (r) => {
        const parts = detailParts(r);
        return parts.length
          ? html`<details class="adm-audit"><summary>Ver</summary>${parts.map(([title, text]) => html`<div class="adm-sub">${title}</div><pre>${text}</pre>`)}</details>`
          : '—';
      },
    },
  ],
  name: (r) => describe(r),
  canDelete: false,
};

// Not tables: custom pages, each one a module exporting render(panel, { entity, admin }).
ENTITIES.home = { label: 'Inicio', description: 'Resumen de la aplicación y lo que necesita atención.', custom: 'home' };
ENTITIES.announce = { label: 'Redactar aviso', description: 'Escribe un aviso y envíalo a los dispositivos de la app.', custom: 'announce' };
ENTITIES.recap = { label: 'Probar resumen', description: 'Mira el resumen de cualquier mes o temporada, con el aviso que se enviaría, y mándalo ahora.', custom: 'recap' };
ENTITIES.sends = {
  label: 'Envíos',
  description: 'Interruptor general de notificaciones y cuándo se envían el resumen semanal, el aviso de estrenos, el mensual y el anual.',
  custom: 'settings',
  sections: ['notifications', 'inbox', 'challenges', 'wishlist', 'weekly', 'monthly', 'annual', 'access'],
};
ENTITIES.channels = {
  label: 'Canales',
  description: 'Por dónde salen los avisos y lo que cada canal necesita: Telegram, las notificaciones de la app y el correo.',
  custom: 'settings',
  sections: ['telegram', 'push', 'mail'],
};
ENTITIES.ai = {
  label: 'Avisos con IA',
  description: 'Inteligencia artificial que redacta algunos avisos: el interruptor, la prueba, el proveedor y el modelo y cuáles la usan.',
  custom: 'settings',
  sections: ['ai', 'aiuses'],
};
ENTITIES.chat = {
  label: 'Chat y guía',
  description: 'Asistente de la app y guía de juego: interruptores, proveedor, modelo, instrucciones y si los jugadores los tienen disponibles.',
  custom: 'settings',
  sections: ['chat', 'guide'],
};
ENTITIES.ailimits = {
  label: 'Límites',
  description: 'Todo lo que limita el uso de la IA, junto: quién asume el coste, los límites de preguntas, y el monedero con lo que aporta y gasta cada jugador.',
  custom: 'settings',
  sections: ['ailimitkeys', 'ailimitq', 'aiwallet'],
};
ENTITIES.aiusage = {
  label: 'Uso y coste',
  description: 'Qué ha usado la IA de la app y cuánto ha costado (estimado, por jugador, función y tipo de pregunta), lo que ha facturado OpenAI en el último año y cómo se calcula y cuánto se conserva.',
  custom: 'ai-usage',
};
ENTITIES.performance = {
  label: 'Rendimiento',
  description: 'Cómo va la API: peticiones, tiempo de respuesta, errores y las rutas más lentas y más pedidas, de lo que la propia API cuenta a Prometheus.',
  custom: 'performance',
};
ENTITIES.backup = {
  label: 'Copia de seguridad',
  description: 'Descarga de toda la base de datos.',
  custom: 'settings',
  sections: ['backup'],
};

export const TABS = Object.keys(ENTITIES);
