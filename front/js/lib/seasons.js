// A season is a calendar year (the API derives it from each row's date).

/** The running season. */
export const current = (now = new Date()) => now.getFullYear();

/** Does this date fall in the running season? */
export const isCurrent = (date, now = new Date()) => date.getFullYear() === current(now);

/** The first days of January in which the sessions of the season that has just ended can still be corrected (GRACE_DAYS of the API). */
export const GRACE_DAYS = 5;

/** May the player still change the sessions of this season? The running one, and the one before it in the first days of January. */
export const isOpen = (season, now = new Date()) => season === current(now)
  || (season === current(now) - 1 && now.getMonth() === 0 && now.getDate() <= GRACE_DAYS);

/** The seasons whose sessions can be changed now, oldest first: usually one, two in the first days of January. */
export const open = (now = new Date()) => [current(now) - 1, current(now)].filter((season) => isOpen(season, now));

/** The first season of the app (2023): the oldest one the achievements page offers. */
export const FIRST = 2023;

/** Every season from the first to the running one, newest first (the pills of the achievements page). */
export const available = (now = new Date()) => Array.from({ length: current(now) - FIRST + 1 }, (_, i) => current(now) - i);

/** What the profile asks the API for to see every season at once. */
export const ALL = 'all';

/** The choices of the season selector: the seasons newest first, then the total. */
export const choices = (years) => [...years.map((year) => ({ value: year, label: String(year) })), { value: ALL, label: 'Total' }];
