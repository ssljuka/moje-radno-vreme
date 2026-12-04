// IndexedDB: otvaranje baze, šema i transakcije (T-08, D-10).
// idbFactory se prosleđuje (u aplikaciji globalThis.indexedDB, u testovima fake-indexeddb).

export const DB_NAME = 'moje-radno-vreme';
export const DB_VERSION = 1;

export const Store = Object.freeze({
  ENTRIES: 'entries', // unosi rada i odsustva, ključ id
  SETTINGS: 'settings', // podešavanja, ključ key (npr. 'prices')
  BALANCES: 'balances', // početno stanje godišnjeg po godini, ključ year (REQ-17)
});

// Migracije po verziji; svaka se izvršava jednom, redom
const MIGRATIONS = {
  1(db) {
    db.createObjectStore(Store.ENTRIES, { keyPath: 'id' });
    db.createObjectStore(Store.SETTINGS, { keyPath: 'key' });
    db.createObjectStore(Store.BALANCES, { keyPath: 'year' });
  },
};

// IDBRequest -> Promise
export function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function openDb(idbFactory, name = DB_NAME) {
  if (!idbFactory || typeof idbFactory.open !== 'function') throw new TypeError('openDb: nedostaje IndexedDB');
  return new Promise((resolve, reject) => {
    const req = idbFactory.open(name, DB_VERSION);
    req.onupgradeneeded = (event) => {
      for (let v = event.oldVersion + 1; v <= DB_VERSION; v++) MIGRATIONS[v](req.result);
    };
    req.onsuccess = () => {
      const db = req.result;
      // Druga kartica sa novijom verzijom: zatvori, da ne blokira nadogradnju
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Baza je zauzeta u drugoj kartici; zatvori je i pokušaj ponovo'));
  });
}

// Transakcija „sve ili ništa“: fn sme da čeka samo IDB zahteve iste transakcije.
// Greška u fn poništava sve upise (abort); rezultat se vraća tek posle commit-a.
export async function runTx(db, stores, mode, fn) {
  const tx = db.transaction(stores, mode);
  const completion = new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new DOMException('Transakcija je prekinuta', 'AbortError'));
  });
  // Odbijanje može stići pre nego što fn završi (greške zahteva stižu u odvojenim taskovima);
  // handler se dodaje odmah, a greška se i dalje prijavljuje preko await ispod
  completion.catch(() => {});
  try {
    const result = await fn(tx);
    await completion;
    return result;
  } catch (err) {
    // Ako je baza sama prekinula transakciju (npr. QuotaExceededError), uzrok je u tx.error;
    // err je tada samo posledica (AbortError / TransactionInactiveError) i ne sme sakriti uzrok.
    const cause = tx.error ?? err;
    try {
      tx.abort();
    } catch {
      // transakcija je već završena ili prekinuta
    }
    throw cause;
  }
}
