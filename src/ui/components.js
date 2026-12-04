// Zajedničke UI komponente: polje forme sa greškom i potvrda u aplikaciji (<dialog>).
import { h } from './dom.js';

// Polje sa labelom, porukom greške i opisom; greška je povezana preko aria-describedby
export function field({ id, label, value = '', hint, inputmode = 'decimal', type = 'text', attrs = {} }) {
  const error = h('p', { class: 'field-error', id: `${id}-error`, hidden: true, attrs: { role: 'alert' } });
  const desc = hint ? h('p', { class: 'field-hint', id: `${id}-hint`, text: hint }) : null;
  const input = h('input', {
    id, value, type,
    attrs: { inputmode, autocomplete: 'off', 'aria-describedby': [desc && `${id}-hint`, `${id}-error`].filter(Boolean).join(' '), ...attrs },
  });
  const wrap = h('div', { class: 'field' }, h('label', { text: label, attrs: { for: id } }), input, desc, error);
  const setError = (msg) => {
    error.textContent = msg ?? '';
    error.hidden = !msg;
    input.setAttribute('aria-invalid', msg ? 'true' : 'false');
  };
  const setHint = (text) => {
    if (desc) desc.textContent = text;
  };
  return { wrap, input, setError, setHint };
}

// Potvrda u aplikaciji (<dialog>): vraća true za „primary“, false za „Ne sada“ / Esc
export function confirmDialog({ title, body, primary, secondary, danger = false }) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'dialog', attrs: { 'aria-labelledby': 'dlg-title' } },
      h('h2', { id: 'dlg-title', text: title }),
      ...body.map((t) => h('p', { text: t })),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'secondary', text: secondary, on: { click: () => dlg.close('no') } }),
        h('button', { type: 'button', class: danger ? 'danger' : 'primary', text: primary, on: { click: () => dlg.close('yes') } }),
      ));
    dlg.addEventListener('close', () => {
      dlg.remove();
      resolve(dlg.returnValue === 'yes');
    });
    document.body.append(dlg);
    dlg.showModal();
  });
}
