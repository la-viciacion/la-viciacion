// The "back" of the phone closes what is open (a modal, the menu, the search, the chat) instead of leaving the page.
// It is the browser's CloseWatcher: nothing is added to the history, so there is nothing to undo when it is closed any
// other way. A browser without it (Safari) keeps its own "back".

/** Call `close` when the device asks to close (back gesture or button). Returns what to call once it is closed by other means. */
export function closeOnBack(close) {
  if (typeof globalThis.CloseWatcher !== 'function') return () => {};
  const watcher = new globalThis.CloseWatcher();
  watcher.onclose = close;
  return () => {
    watcher.onclose = null;
    watcher.destroy();
  };
}
