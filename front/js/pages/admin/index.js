// Admin panel (admins only). All data goes through /api/v1/manage/*, which the
// API restricts to admins. A sidebar (nav.js) picks the section, whose address is
// #/admin/<section>; on a phone there is no sidebar: the home page lists every tab, and a tab is a screen with the way
// back to that list (the sidebar or the list is a matter of CSS: both are drawn). One generic controller renders the toolbar, table and pager of
// a data section, described in entities.js, and custom sections draw themselves.
import { api } from '../../lib/api.js';
import { append, html, mount } from '../../lib/html.js';
import { loadPlatforms } from '../../lib/platforms.js';
import { iconChevron } from '../../ui/icons.js';
import { infoTip } from '../../ui/info-tip.js';
import { closeAllModals } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { errorState, store } from './components.js';
import { bulkBarView, openBulkEdit, refreshBulk, selectAllMatching } from './bulk.js';
import { deleteRow, pickGame, showGamePeople } from './dialogs.js';
import { ENTITIES, TABS } from './entities.js';
import { openCreateForm, openForm } from './form.js';
import { HOME, SECTIONS, TAB_IDS, hashFor, sectionOf, tabFromHash } from './nav.js';

export const active = 'admin';
export const mainClass = 'admin-main';
export const adminOnly = true;

const PAGE = 25;

const state = Object.fromEntries(TABS.map((t) => [t, { filters: {}, search: '', offset: 0, data: null, selected: new Set(), selectedFor: null, sort: ENTITIES[t].defaultSort ? { ...ENTITIES[t].defaultSort } : null }]));
let root;
let current = HOME;
let fromRow = false; // the tab being opened was picked in the phone's list
const lastTab = new Map(); // section -> the tab it was left on
let searchTimer;

// What entities/dialogs may call back into.
const admin = {
  jumpTo,
  open(tab) {
    return jumpTo(tab, state[tab].filters);
  },
  async create(tab) {
    await jumpTo(tab, {});
    return openForm(ENTITIES[tab], null, admin);
  },
  async reload() {
    // the platform lists of the forms and filters are cached: a rename or a new platform must show up
    await loadPlatforms();
    await load();
  },
};

function jumpTo(tab, filters) {
  state[tab].filters = { ...filters };
  state[tab].offset = 0;
  return setTab(tab);
}

export function dispose() {
  window.removeEventListener('scroll', closeMenus, true);
  window.removeEventListener('resize', closeMenus);
}

export async function render({ main, user }) {
  root = main;
  store.me = user.id;
  current = tabFromHash(location.hash, TAB_IDS);
  mount(root, html`<div class="loading-spinner">Cargando panel...</div>`);

  try {
    await loadPlatforms();
    const [users, achievements] = await Promise.all([api('/manage/users?limit=200'), api('/manage/achievements')]);
    store.achievements = (achievements || []).map((a) => ({ id: a.id, key: a.key, title: a.title, active: a.active }));
    store.users = (users?.items || []).map((u) => ({ id: u.id, username: u.username, name: u.name, telegram_id: u.telegram_id }));
  } catch (err) {
    mount(root, errorState(err.message));
    return;
  }

  root.addEventListener('click', onClick);
  root.addEventListener('input', onInput);
  root.addEventListener('change', onChange);
  window.addEventListener('scroll', closeMenus, true);
  window.addEventListener('resize', closeMenus);
  drawLayout();
  await load();
}

// ── Layout ──────────────────────────────────────────────────
const tabLabel = (tab) => ENTITIES[tab].nav || ENTITIES[tab].label;

function navView() {
  return SECTIONS.map((section, i) => html`<button class="adm-nav-item" data-section="${i}">${section.label}</button>`);
}

// Phones: every tab of every section in sight, under the name of its section
function listView() {
  return SECTIONS.filter((section) => section.tabs[0] !== HOME).map((section) => html`
    <section class="adm-list-group">
      <h2><span aria-hidden="true">${section.icon()}</span>${section.label}</h2>
      <div>${section.tabs.map((tab) => html`<a class="adm-list-item" href="${hashFor(tab)}">${ENTITIES[tab].label}</a>`)}</div>
    </section>`);
}

function drawLayout() {
  mount(root, html`
    <div class="adm-shell">
      <aside class="adm-side">
        <nav class="adm-nav" aria-label="Secciones del panel">${navView()}</nav>
      </aside>
      <section class="adm-content">
        <a class="pf-set-back adm-back" href="${hashFor(HOME)}"><span aria-hidden="true">${iconChevron()}</span>Panel</a>
        <header class="adm-page-head">
          <div class="pf-info-head">
            <h1 class="adm-title" id="admTitle" tabindex="-1"></h1>
            <div class="adm-on-phone" id="admTip"></div>
          </div>
          <p class="adm-desc" id="admDesc"></p>
        </header>
        <div class="adm-tabs" id="admTabs" role="tablist"></div>
        <nav class="adm-sections" id="admList" aria-label="Secciones del panel">${listView()}</nav>
        <div id="admPanel"></div>
      </section>
    </div>`);
  drawHeading();
}

function drawHeading() {
  const section = sectionOf(current);
  const home = current === HOME;
  // the sidebar and the tabs say where one is on a computer; on a phone only the title does
  mount(document.getElementById('admTitle'), html`<span class="adm-on-wide">${section.label}</span><span class="adm-on-phone">${home ? 'Panel' : ENTITIES[current].label}</span>`);
  root.querySelector('.adm-back').hidden = home;
  document.getElementById('admList').hidden = !home;
  // a phone has no room for the description over the data: it goes behind an "i"
  const description = ENTITIES[current].description || '';
  document.getElementById('admDesc').textContent = description;
  mount(document.getElementById('admTip'), home || !description ? html`` : infoTip(description));
  const tabs = document.getElementById('admTabs');
  tabs.hidden = section.tabs.length < 2;
  mount(tabs, html`${section.tabs.map((t) => html`<button class="adm-tab ${t === current ? 'active' : ''}" role="tab" aria-selected="${String(t === current)}" data-tab="${t}">${tabLabel(t)}</button>`)}`);
  root.querySelectorAll('.adm-nav-item').forEach((b) => {
    const on = SECTIONS[Number(b.dataset.section)] === section;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
}

// Moving inside the panel adds a history entry without a hashchange, so the page is not rebuilt.
function setTab(tab) {
  if (location.hash !== hashFor(tab)) history.pushState(null, '', hashFor(tab));
  window.scrollTo(0, 0);
  return showTab(tab);
}

function showTab(tab) {
  clearTimeout(searchTimer);
  closeMenus();
  current = tab;
  lastTab.set(sectionOf(tab), tab);
  drawHeading();
  return load();
}

/** The list of the phone, "Panel" and the phone's own back change the address: the panel moves without being rebuilt. */
export function follow(hash) {
  if (!/^#\/admin(\/|$)/.test(hash) || !root?.querySelector('.adm-shell')) return false;
  const from = current;
  const tab = tabFromHash(hash, TAB_IDS);
  if (fromRow) history.replaceState({ ...history.state, fromList: true }, '');
  fromRow = false;
  closeAllModals();
  showTab(tab);
  if (tab === HOME) root.querySelector(`#admList [href="${hashFor(from)}"]`)?.focus({ preventScroll: true });
  else document.getElementById('admTitle').focus({ preventScroll: true });
  return true;
}

// Row menus ("⋯") are placed over the page, since the table scrolls on its own.
function closeMenus() {
  document.querySelectorAll('.adm-menu[open]').forEach((m) => { m.open = false; });
}

function toggleMenu(menu) {
  const wasOpen = menu.open;
  closeMenus();
  if (wasOpen) return;
  menu.open = true;
  const button = menu.querySelector('summary').getBoundingClientRect();
  const list = menu.querySelector('.adm-menu-list');
  const below = button.bottom + 4;
  list.style.top = `${below + list.offsetHeight > window.innerHeight ? Math.max(4, button.top - list.offsetHeight - 4) : below}px`;
  list.style.right = `${window.innerWidth - button.right}px`;
}

// ── Load & render the current tab ───────────────────────────
function queryFor(entity, st) {
  const params = new URLSearchParams();
  if (entity.paged !== false) {
    params.set('limit', PAGE);
    params.set('offset', st.offset);
  }
  if (entity.search && st.search) params.set('search', st.search);
  const f = st.filters;
  if (entity.filters?.includes('user') && f.user_id) params.set('user_id', f.user_id);
  if (entity.filters?.includes('game') && f.game_id) params.set('game_id', f.game_id);
  if (entity.filters?.includes('active') && f.active) params.set('active', 'true');
  for (const select of entity.selects || []) if (f[select.key]) params.set(select.key, f[select.key]);
  if (st.sort) {
    params.set('sort', st.sort.key);
    params.set('order', st.sort.dir);
  }
  return params;
}

// Draws the panel. While the search box has the focus only what is under the toolbar is redrawn: replacing the box
// itself drops the focus (and folds the keyboard on a phone) every time the results of what was typed arrive.
function paint(panel, entity, st, loading) {
  const toolbar = panel.querySelector('.adm-toolbar');
  if (toolbar && toolbar.contains(document.activeElement) && document.activeElement.id === 'admSearch') {
    while (toolbar.nextSibling) toolbar.nextSibling.remove();
    return append(panel, contentView(entity, st, loading));
  }
  mount(panel, panelView(entity, st, loading));
}

async function load() {
  const entity = ENTITIES[current];
  const st = state[current];
  const tab = current;
  const panel = document.getElementById('admPanel');
  if (entity.custom) {
    mount(panel, html`<div class="loading-spinner">Cargando...</div>`);
    const { render: renderCustom } = await import(`./${entity.custom}.js`);
    if (tab === current) await renderCustom(panel, { entity, admin });
    return;
  }
  // what is ticked belongs to what is being looked at: other filters or another search drop it (paging and sorting keep it)
  const looking = JSON.stringify([st.search, st.filters]);
  if (looking !== st.selectedFor) {
    st.selected.clear();
    st.selectedFor = looking;
  }
  paint(panel, entity, st, true);
  try {
    const result = await api(`${entity.endpoint}?${queryFor(entity, st)}`);
    if (tab !== current) return; // user switched tab meanwhile
    st.data = Array.isArray(result) ? { total: result.length, items: result } : result;
    if (entity.companion) st.companionFailed = await loadCompanion(entity);
  } catch (err) {
    if (tab !== current) return;
    st.data = null;
    mount(panel, errorState(err.message));
    return;
  }
  paint(panel, entity, st, false);
}

// The second table under an entity's (Retos: the ones that launch themselves); true when it could not be loaded.
async function loadCompanion(entity) {
  const other = state[entity.companion];
  try {
    const result = await api(`${ENTITIES[entity.companion].endpoint}?${queryFor(ENTITIES[entity.companion], other)}`);
    other.data = Array.isArray(result) ? { total: result.length, items: result } : result;
    return false;
  } catch {
    other.data = null;
    return true;
  }
}

// Nothing at all while there are none (they are not offered for now), so the page does not talk about what it cannot do.
function companionView(entity, st) {
  const other = ENTITIES[entity.companion];
  const items = state[entity.companion].data?.items;
  if (!st.companionFailed && !items?.length) return '';
  return html`
    <h2 class="adm-subtitle">${other.label}</h2>
    <p class="adm-sub">${other.description}</p>
    ${st.companionFailed ? html`<div class="adm-error">No se han podido cargar.</div>` : tableView(other, items, true)}`;
}

// The cards of a phone have no headers to sort by: the same orders, in a select
function phoneOrderView(entity, st) {
  const options = entity.columns.filter((c) => c.sort).flatMap((c) => [[`${c.sort}:asc`, `${c.label} ▲`], [`${c.sort}:desc`, `${c.label} ▼`]]);
  return options.length ? html`
    <select class="adm-input adm-on-phone" data-order aria-label="Orden">
      ${options.map(([value, label]) => html`<option value="${value}" ${value === `${st.sort?.key}:${st.sort?.dir}` ? html`selected` : ''}>Orden: ${label}</option>`)}
    </select>` : '';
}

function toolbarView(entity, st) {
  const f = st.filters;
  return html`
    <div class="adm-toolbar">
      ${entity.search ? html`<input type="search" class="adm-input" id="admSearch" placeholder="Buscar..." value="${st.search}" />` : ''}
      ${entity.filters?.includes('user') ? html`
        <select class="adm-input" id="admFilterUser">
          <option value="">Todos los usuarios</option>
          ${store.users.map((u) => html`<option value="${u.id}" ${String(f.user_id) === String(u.id) ? html`selected` : ''}>${u.username}</option>`)}
        </select>` : ''}
      ${entity.filters?.includes('game')
        ? (f.game_id
          ? html`<span class="adm-chip">Juego: ${f.game_name || f.game_id} <button data-act="clear-game" aria-label="Quitar filtro">&times;</button></span>`
          : html`<button class="adm-btn" data-act="filter-game">Filtrar por juego…</button>`)
        : ''}
      ${entity.filters?.includes('active') ? html`<label class="adm-check"><input type="checkbox" id="admFilterActive" ${f.active ? html`checked` : ''} /> Solo en curso</label>` : ''}
      ${entity.orders ? html`
        <select class="adm-input" data-order aria-label="Orden">
          ${entity.orders.map(([value, label]) => html`<option value="${value}" ${value === `${st.sort?.key}:${st.sort?.dir}` ? html`selected` : ''}>${label}</option>`)}
        </select>` : ''}
      ${entity.orders ? '' : phoneOrderView(entity, st)}
      ${(entity.selects || []).map((s) => html`
        <select class="adm-input" data-filter="${s.key}" aria-label="${s.label}">
          ${(typeof s.options === 'function' ? s.options() : s.options).map(([value, label]) => html`<option value="${value}" ${(f[s.key] || '') === value ? html`selected` : ''}>${label}</option>`)}
        </select>`)}
      <span class="adm-spacer"></span>
      ${entity.toolbarActions?.length || entity.creates || entity.createFields ? html`<div class="adm-toolbar-actions">
        ${(entity.toolbarActions || []).map((a) => html`<button class="adm-btn" data-act="${a.act}">${a.label}</button>`)}
        ${entity.creates?.length > 1
          ? html`<button class="adm-btn primary" data-act="create">+ ${entity.createLabel}</button>`
          : entity.creates
          ? entity.creates.map((c, i) => html`<button class="adm-btn primary" data-act="create" data-create="${i}">+ ${c.label}</button>`)
          : (entity.createFields ? html`<button class="adm-btn primary" data-act="create">+ ${entity.createLabel}</button>` : '')}
      </div>` : ''}
    </div>`;
}

function rowView(entity, r, i, companion = false, ticked = null) {
  const mark = companion ? html` data-c="1"` : ''; // a row of the companion table: its buttons act on that entity
  // on a phone a row is a card: one column is its title, the others carry their own name and the empty ones are left out
  const title = Math.max(0, entity.columns.findIndex((c) => c.card === 'title'));
  const cells = entity.columns.map((c, col) => {
    const value = c.render(r);
    const role = col === title ? 'adm-c-title' : value === '' || value === '—' ? 'adm-c-empty' : c.card ? `adm-c-${c.card}` : '';
    return html`<td class="${role}" data-label="${c.label}">${c.filter
      ? html`<button class="adm-link" data-act="cell-filter" data-col="${col}" data-i="${i}"${mark} title="Filtrar">${value}</button>`
      : value}</td>`;
  });
  const extras = (entity.actions || []).map((a, index) => (!a.show || a.show(r)
    ? html`<button class="adm-menu-item" data-act="row-action" data-a="${index}" data-i="${i}"${mark}>${a.label}</button>`
    : ''));
  if (entity.canDelete) extras.push(html`<button class="adm-menu-item danger" data-act="delete" data-i="${i}"${mark}>${entity.deleteLabel || 'Borrar'}</button>`);
  return html`
    <tr>
      ${ticked === null ? '' : html`<td class="adm-tick"><input type="checkbox" data-tick="${i}" aria-label="Seleccionar" ${ticked ? html`checked` : ''} /></td>`}
      ${cells}
      <td class="adm-c-actions">
        <div class="adm-row-actions">
          ${entity.readOnly ? '' : html`<button class="adm-btn sm" data-act="edit" data-i="${i}"${mark}>Editar</button>`}
          ${extras.some((x) => x !== '') ? html`
            <details class="adm-menu">
              <summary class="adm-btn sm" aria-label="Más acciones">⋯</summary>
              <div class="adm-menu-list">${extras}</div>
            </details>` : ''}
        </div>
      </td>
    </tr>`;
}

function headerView(column, st) {
  if (!column.sort || !st) return html`<th>${column.label}</th>`;
  const on = st.sort?.key === column.sort;
  const arrow = on ? (st.sort.dir === 'asc' ? ' ▲' : ' ▼') : '';
  const ariaSort = on ? (st.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none';
  return html`<th aria-sort="${ariaSort}"><button class="adm-sort" data-act="sort" data-key="${column.sort}">${column.label}${arrow}</button></th>`;
}

function panelView(entity, st, loading) {
  return html`${toolbarView(entity, st)}${contentView(entity, st, loading)}`;
}

// What goes under the toolbar: the table with its pager, or a spinner / empty state.
function contentView(entity, st, loading) {
  if (loading || !st.data) return html`<div class="loading-spinner">Cargando...</div>`;

  const { items, total } = st.data;
  const companion = entity.companion ? companionView(entity, st) : '';
  if (!items.length) return html`<div class="empty-state"><span>🗂️</span>Sin resultados</div>${companion}`;

  const to = st.offset + items.length;
  const pager = entity.paged !== false ? html`
    <div class="adm-pager">
      <span>${st.offset + 1}–${to} de ${total}</span>
      <button class="adm-btn sm" data-act="prev" ${st.offset === 0 ? html`disabled` : ''}>← Anterior</button>
      <button class="adm-btn sm" data-act="next" ${to >= total ? html`disabled` : ''}>Siguiente →</button>
    </div>` : '';

  return html`${entity.bulk ? html`<div id="admBulkBar">${bulkBarView(entity, st)}</div>` : ''}${tableView(entity, items, false, st)}${pager}${companion}`;
}

function tableView(entity, items, companion, st) {
  const ticks = entity.bulk && !companion; // a column of boxes to tick rows for the bulk edit
  const ticked = ticks ? items.filter((r) => st.selected.has(r.id)).length : 0;
  return html`
    <div class="adm-table-wrap">
      <table class="adm-table adm-cards ${entity.readOnly ? 'adm-cards-ro' : ''}">
        <thead><tr>
          ${ticks ? html`<th class="adm-tick"><input type="checkbox" id="admBulkAll" aria-label="Seleccionar las de esta página" ${items.length && ticked === items.length ? html`checked` : ''} /><label class="adm-on-phone" for="admBulkAll">Seleccionar las de esta página</label></th>` : ''}
          ${entity.columns.map((c) => headerView(c, st))}<th></th></tr></thead>
        <tbody>${items.map((r, i) => rowView(entity, r, i, companion, ticks && st.selected.has(r.id)))}</tbody>
      </table>
    </div>`;
}

// ── Events ──────────────────────────────────────────────────
function onInput(e) {
  if (e.target.id !== 'admSearch') return;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state[current].search = e.target.value.trim();
    state[current].offset = 0;
    load();
  }, 300);
}

function onChange(e) {
  const st = state[current];
  const entity = ENTITIES[current];
  if (entity.bulk && (e.target.dataset.tick != null || e.target.id === 'admBulkAll')) {
    const items = st.data?.items || [];
    if (e.target.id === 'admBulkAll') {
      items.forEach((r) => (e.target.checked ? st.selected.add(r.id) : st.selected.delete(r.id)));
      root.querySelectorAll('[data-tick]').forEach((box) => { box.checked = e.target.checked; });
    } else {
      const id = items[Number(e.target.dataset.tick)].id;
      if (e.target.checked) st.selected.add(id);
      else st.selected.delete(id);
    }
    return refreshBulk(entity, st);
  }
  if (e.target.id === 'admFilterUser') {
    st.filters.user_id = e.target.value || undefined;
  } else if (e.target.id === 'admFilterActive') {
    st.filters.active = e.target.checked || undefined;
  } else if (e.target.dataset.order != null) {
    const [key, dir] = e.target.value.split(':');
    st.sort = { key, dir };
  } else if (e.target.dataset.filter) {
    st.filters[e.target.dataset.filter] = e.target.value || undefined;
  } else {
    return;
  }
  st.offset = 0;
  load();
}

async function onClick(e) {
  const summary = e.target.closest('.adm-menu > summary');
  if (summary) {
    e.preventDefault(); // toggled by hand, to place the list
    return toggleMenu(summary.parentElement);
  }
  closeMenus();
  if (e.target.closest('.adm-list-item')) fromRow = !(e.ctrlKey || e.metaKey || e.shiftKey); // those open it somewhere else
  // coming from the list, "Panel" is the same as the phone's back: the history does not grow with each visit
  if (e.target.closest('.adm-back') && history.state?.fromList) {
    e.preventDefault();
    return history.back();
  }
  const tabButton = e.target.closest('[data-tab]');
  if (tabButton) return setTab(tabButton.dataset.tab);
  const sectionButton = e.target.closest('[data-section]');
  if (sectionButton) {
    const section = SECTIONS[Number(sectionButton.dataset.section)];
    return setTab(lastTab.get(section) || section.tabs[0]);
  }
  const button = e.target.closest('[data-act]');
  if (!button) return;

  const entity = ENTITIES[current];
  const st = state[current];
  const target = button.dataset.c ? ENTITIES[entity.companion] : entity; // a row of the second table belongs to that entity
  const row = button.dataset.i != null ? (button.dataset.c ? state[entity.companion] : st).data?.items?.[Number(button.dataset.i)] : null;
  try {
    switch (button.dataset.act) {
      case 'sort': {
        const key = button.dataset.key;
        st.sort = { key, dir: st.sort?.key === key && st.sort.dir === 'asc' ? 'desc' : 'asc' };
        st.offset = 0;
        return load();
      }
      case 'prev': st.offset = Math.max(0, st.offset - PAGE); return load();
      case 'next': st.offset += PAGE; return load();
      case 'recalculate-achievements': {
        const { recalculateAchievementsFlow } = await import('./recalculate-achievements.js');
        return recalculateAchievementsFlow({ onDone: admin.reload });
      }
      case 'rawg-sync': {
        const { rawgSyncFlow } = await import('./rawg-sync.js');
        return rawgSyncFlow({ onDone: admin.reload });
      }
      case 'igdb-sync': {
        const { igdbSyncFlow } = await import('./igdb-sync.js');
        return igdbSyncFlow({ onDone: admin.reload });
      }
      case 'early-access-scan': {
        const { earlyAccessScanFlow } = await import('./early-access-scan.js');
        return earlyAccessScanFlow({ onDone: admin.reload });
      }
      case 'hltb-sync': {
        const { hltbSyncFlow } = await import('./hltb-sync.js');
        return hltbSyncFlow({ onDone: admin.reload });
      }
      case 'create': {
        if (entity.creates?.length > 1) return openCreateForm(entity, admin); // several types: one button, the type is chosen in the form
        const variant = entity.creates?.[Number(button.dataset.create)];
        // the fields of a variant may need data from the API (the themes of the games): they are loaded when it is opened
        return openForm(entity, null, admin, variant ? { ...variant, fields: typeof variant.fields === 'function' ? await variant.fields() : variant.fields } : null);
      }
      case 'bulk-edit': return openBulkEdit(entity, st, admin);
      case 'bulk-clear':
        st.selected.clear();
        return paint(document.getElementById('admPanel'), entity, st, false);
      case 'bulk-all':
        await selectAllMatching(entity, st, queryFor(entity, st));
        return paint(document.getElementById('admPanel'), entity, st, false);
      case 'edit': return openForm(target, row, admin);
      case 'delete': return deleteRow(target, row, admin);
      case 'game-people': {
        const game = st.data?.items?.find((g) => g.id === button.dataset.game);
        return game && showGamePeople(game, button.dataset.list);
      }
      case 'row-action': return target.actions[Number(button.dataset.a)].run(row, admin);
      case 'clear-game':
        delete st.filters.game_id;
        delete st.filters.game_name;
        st.offset = 0;
        return load();
      case 'filter-game': {
        const game = await pickGame('Filtrar por juego');
        if (game) {
          st.filters.game_id = game.id;
          st.filters.game_name = game.name;
          st.offset = 0;
          load();
        }
        return;
      }
      case 'cell-filter':
        Object.assign(st.filters, entity.columns[Number(button.dataset.col)].filter(row));
        st.offset = 0;
        return load();
    }
  } catch (err) {
    toast(err.message, 'err');
  }
}
