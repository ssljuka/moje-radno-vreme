// Osnova UI-ja (T-12): baza, ruter po hash-u, navigacija, poruke i jedinstveno rukovanje greškama baze.
import { openDb } from '../storage/db.js';
import { createRepository } from '../storage/repo.js';
import { todayIso } from './clock.js';
import { storageErrorMessage } from './messages.js';
import { renderSettings } from './settings.js';
import { renderHome } from './home.js';
import { renderEntryForm } from './entryForm.js';
import { renderData } from './data.js';

// Rute: hash -> ekran i parametri. Naslov dokumenta ostaje „Moje radno vreme“ (iOS ime ikonice).
// nav: koja stavka menija je aktivna
export function parseRoute(hash) {
  const h = hash || '#/';
  let m;
  if (h === '#/' || h === '#') return { name: 'home', params: {}, nav: '#/' };
  if ((m = /^#\/mesec\/(\d{4}-\d{2})$/.exec(h))) return { name: 'home', params: { view: 'month', month: m[1] }, nav: '#/' };
  if ((m = /^#\/nedelja\/(\d{4}-\d{2}-\d{2})$/.exec(h))) return { name: 'home', params: { view: 'week', date: m[1] }, nav: '#/' };
  if ((m = /^#\/dan\/(\d{4}-\d{2}-\d{2})$/.exec(h))) return { name: 'home', params: { view: 'day', date: m[1] }, nav: '#/' };
  if (h === '#/unos') return { name: 'entry', params: {}, nav: '#/unos' };
  if ((m = /^#\/unos\/(\d{4}-\d{2}-\d{2})$/.exec(h))) return { name: 'entry', params: { date: m[1] }, nav: '#/unos' };
  if ((m = /^#\/izmena\/([^/]+)$/.exec(h))) {
    try {
      return { name: 'entry', params: { id: decodeURIComponent(m[1]) }, nav: '#/unos' };
    } catch {
      return { name: 'home', params: {}, nav: '#/' };
    }
  }
  if (h === '#/podesavanja') return { name: 'settings', params: {}, nav: '#/podesavanja' };
  if (h === '#/podaci') return { name: 'data', params: {}, nav: '#/podaci' };
  return { name: 'home', params: {}, nav: '#/' };
}

const SCREENS = { home: renderHome, entry: renderEntryForm, settings: renderSettings, data: renderData };

export async function startApp({ idbFactory = globalThis.indexedDB, document: doc = globalThis.document } = {}) {
  const main = doc.querySelector('#screen');
  const status = doc.querySelector('#status');
  const alertBox = doc.querySelector('#alert');

  const notify = (text) => {
    status.textContent = text;
  };
  const showError = (text) => {
    alertBox.textContent = text;
    alertBox.hidden = !text;
  };

  // Svaki poziv baze ide kroz run: greška baze postaje poruka korisniku, a ekran ostaje upotrebljiv
  const run = async (fn) => {
    try {
      const r = await fn();
      showError('');
      return r;
    } catch (err) {
      showError(storageErrorMessage(err));
      throw err;
    }
  };

  let repo;
  try {
    repo = createRepository(await openDb(idbFactory));
  } catch (err) {
    showError(err?.message?.includes('drugoj kartici') ? err.message : 'Baza podataka nije dostupna. Proveri da li je privatno pregledanje isključeno.');
    return null;
  }

  // Poruka koja se prikazuje posle prelaska na drugi ekran (npr. „Unos je obrisan.“)
  let pending = '';
  const flash = (text) => {
    pending = text;
  };
  const navigate = (hash) => {
    if (location.hash === hash) route();
    else location.hash = hash;
  };

  async function route() {
    const r = parseRoute(location.hash);
    for (const a of doc.querySelectorAll('nav a')) {
      if (a.getAttribute('href') === r.nav) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    notify(pending);
    pending = '';
    try {
      await SCREENS[r.name](main, { repo, today: todayIso(), notify, run, navigate, flash }, r.params);
    } catch (err) {
      // greška baze je već prikazana kroz run; ostale (greške u kodu) moraju biti vidljive
      console.error(err);
    }
    main.focus({ preventScroll: true });
  }

  globalThis.addEventListener('hashchange', route);
  await route();
  return { repo, route };
}
