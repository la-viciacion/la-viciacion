// Structure and addresses of the admin panel. Pure: no DOM, so it can be tested.
// The sidebar lists SECTIONS; a section with several tabs shows them under its title. A phone lists them all in the home page.
// Every tab id is a key of ENTITIES (entities.js) and its address is #/admin/<id> (an entity that is a `companion` of another has no tab).

import { iconBell, iconBulb, iconFlag, iconGamepad, iconHome, iconPerson, iconServer } from '../../ui/icons.js';

export const HOME = 'home';

export const SECTIONS = [
  { label: 'Inicio', icon: iconHome, tabs: [HOME] },
  { label: 'Catálogo', icon: iconGamepad, tabs: ['games', 'platforms', 'achievements'] },
  { label: 'Jugadores', icon: iconPerson, tabs: ['users', 'timers', 'library', 'scores', 'awards'] },
  { label: 'Comunidad', icon: iconFlag, tabs: ['challenges', 'proposals', 'polls', 'announce'] },
  { label: 'Notificaciones', icon: iconBell, tabs: ['sends', 'channels', 'recap'] },
  { label: 'IA', icon: iconBulb, tabs: ['ai', 'chat', 'ailimits', 'aiusage'] },
  { label: 'Sistema', icon: iconServer, tabs: ['costs', 'performance', 'backup', 'audit'] },
];

// Tabs that no longer exist and the one that took their content, so an old link or bookmark still lands somewhere useful.
export const MOVED = { services: 'channels' };

export const TAB_IDS = SECTIONS.flatMap((section) => section.tabs);

export const sectionOf = (tab) => SECTIONS.find((section) => section.tabs.includes(tab));

export const hashFor = (tab) => (tab === HOME ? '#/admin' : `#/admin/${tab}`);

/** The tab an address points at; a tab that was folded into another goes to that one, anything unknown (or no tab) is the home page. */
export function tabFromHash(hash, valid = TAB_IDS) {
  const match = /^#\/admin\/([a-z]+)\/?$/.exec(hash);
  const id = match && (MOVED[match[1]] ?? match[1]);
  return id && valid.includes(id) ? id : HOME;
}
