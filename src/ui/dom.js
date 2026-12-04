// Mali DOM pomoćnici. Tekst se postavlja samo preko textContent (nikad innerHTML), pa korisnički
// i uvezeni podaci ne mogu ubaciti HTML/skriptu (XSS).

// h('p', { class: 'x', id: 'y', text: 'z', attrs: { 'aria-live': 'polite' }, on: { click: fn } }, ...deca)
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  const { text, class: cls, attrs, on, ...rest } = props;
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  for (const [k, v] of Object.entries(rest)) {
    if (v !== undefined && v !== null) el[k] = v;
  }
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const [ev, fn] of Object.entries(on ?? {})) el.addEventListener(ev, fn);
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function clear(el) {
  while (el.firstChild) el.firstChild.remove();
}
