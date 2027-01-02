/** What to tell when a change could not be saved: the API's words, or that there is no connection (fetch only says it in English). */
export const saveError = (err) => (err instanceof TypeError ? 'No se ha guardado: comprueba tu conexión' : err.message);

// Status line under a form or button (`.pf-msg`): green when `ok`, red otherwise, hidden when empty.
export function flash(el, message, ok = false) {
  el.textContent = message;
  el.className = `pf-msg ${message ? (ok ? 'ok' : 'err') : ''}`;
}
