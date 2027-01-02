// A field that saves itself: when it is left (or with Enter) what it holds is sent, and the line under it says how it went.
// Nothing else of the form is sent, so a field the API refuses never stops the others.
import { html } from '../../lib/html.js';
import { flash, saveError } from './flash.js';

/** A labelled field with the line where its saving is told. `control` is the input. */
export const savedField = (label, control) => html`
  <div class="pf-field"><label>${label}${control}</label><div class="pf-msg" role="status"></div></div>`;

const text = (input) => input.value.trim() || null;

/**
 * `saved` is what the API has now and `read(input)` the value to send: it throws an Error when it is not valid.
 * `send(value)` saves it and may answer what was really kept, which is then what the field shows.
 */
export function autosave(input, { saved = null, read = text, send }) {
  const msg = input.closest('.pf-field').querySelector('.pf-msg');
  let last = saved;
  let pending = false; // something written is not saved: leaving the field saves it (or tries again)
  let typing = false;
  let queue = Promise.resolve();

  async function save() {
    const typed = input.value;
    try {
      const value = read(input);
      if (value === last) {
        if (pending) flash(msg, '');
        pending = false;
        return;
      }
      flash(msg, 'Guardando…', true);
      const kept = await send(value);
      last = kept === undefined ? value : kept;
      pending = false;
      if (input.value === typed && kept !== undefined) input.value = kept ?? '';
      flash(msg, 'Guardado', true);
    } catch (err) {
      pending = true;
      flash(msg, saveError(err));
    }
  }
  // one at a time and in order, so the last thing typed is the one that stays
  const run = () => { queue = queue.then(save); };

  // A date typed by hand changes with every key, through dates nobody meant: what is typed waits until the field is left.
  // What is picked (a calendar, the arrows of a number) is saved at once.
  input.addEventListener('change', () => {
    if (typing) pending = true;
    else run();
  });
  input.addEventListener('focusout', () => {
    typing = false;
    if (pending) run();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') {
      typing = true;
      return;
    }
    e.preventDefault();
    run();
  });
}
