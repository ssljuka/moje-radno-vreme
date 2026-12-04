// PWA (T-16): registracija Service Worker-a, obaveštenje o novoj verziji, trajno čuvanje podataka.
import { h } from './dom.js';

// Registracija; nova verzija se ne aktivira sama (unos u toku bi se izgubio) nego posle „Osveži“
export async function registerServiceWorker({ banner, env = globalThis } = {}) {
  const sw = env.navigator?.serviceWorker;
  if (!sw || !env.isSecureContext) return null; // SW radi samo preko HTTPS-a / localhost-a
  const reg = await sw.register('./sw.js', { scope: './' });

  let accepted = false; // stranica se ponovo učitava samo kad je korisnik sam tražio novu verziju
  // isUpdate se određuje po aktivnoj verziji u trenutku kad je nova primećena. Sam controller nije dovoljan:
  // pri prvoj instalaciji clients.claim() može da ga postavi pre nego što stranica obradi stanje „installed“.
  const offer = (worker, isUpdate) => {
    if (!worker || !isUpdate || !sw.controller) return; // prva instalacija: nema stare verzije, ništa se ne nudi
    banner.replaceChildren(
      h('span', { text: 'Dostupna je nova verzija aplikacije.' }),
      h('button', { type: 'button', class: 'primary', text: 'Osveži', on: { click: () => {
        accepted = true;
        worker.postMessage('SKIP_WAITING');
      } } }));
    banner.hidden = false;
  };
  if (reg.waiting) offer(reg.waiting, Boolean(reg.active));
  reg.addEventListener('updatefound', () => {
    const isUpdate = Boolean(reg.active);
    const w = reg.installing;
    w?.addEventListener('statechange', () => {
      if (w.state === 'installed') offer(w, isUpdate);
    });
  });
  sw.addEventListener('controllerchange', () => {
    if (!accepted) return;
    accepted = false;
    env.location.reload();
  });
  return reg;
}

// Trajno čuvanje (Safari može obrisati podatke sajta koji se dugo ne koristi).
// Rezultat: 'persisted' | 'denied' | 'unsupported'
export async function requestPersistence(env = globalThis) {
  const storage = env.navigator?.storage;
  if (typeof storage?.persist !== 'function') return 'unsupported'; // npr. http:// bez HTTPS-a
  try {
    if (await storage.persisted()) return 'persisted';
    return (await storage.persist()) ? 'persisted' : 'denied';
  } catch {
    return 'denied';
  }
}

export const PERSISTENCE_TEXT = {
  persisted: 'Podaci su zaštićeni od automatskog brisanja.',
  denied: 'Telefon nije potvrdio trajno čuvanje. Dodaj aplikaciju na početni ekran i redovno pravi backup.',
  unsupported: 'Trajno čuvanje nije dostupno (potreban je HTTPS). Redovno pravi backup.',
};
