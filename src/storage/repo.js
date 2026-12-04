// Repozitorijum: unosi, cene i početno stanje godišnjeg (T-08; D-12, D-27, D-30, D-46, P-04, P-09, P-13).
// Svaka operacija koja menja podatke je jedna transakcija: provera i upis se ne mogu razdvojiti.
import { Store, request, runTx } from './db.js';
import { EntryType, assertEntryShape, entryPrices } from '../core/entries.js';
import { validateAgainst } from '../core/rules.js';
import { validateLeaveRange, planInterruption, InterruptAction } from '../core/leave.js';
import { checkAnnualCandidate, checkBalanceChange, parseBalance } from '../core/dashboard.js';
import { parseIsoDate, MIN_YEAR, MAX_YEAR } from '../core/date.js';
import { MAX_PRICE_PARA } from '../core/money.js';
import { findConflicts } from '../core/importCsv.js';

export const RepoError = Object.freeze({
  NOT_FOUND: 'NOT_FOUND',
  TYPE_CHANGE: 'TYPE_CHANGE', // tip unosa se ne menja izmenom (AC-10.4, P-04)
  INVALID: 'INVALID', // neispravan nacrt (datum, vreme, opseg)
  NEEDS_CONFIRMATION: 'NEEDS_CONFIRMATION', // bolovanje prekida godišnji: potrebna potvrda (D-27)
  INVALID_PRICE: 'INVALID_PRICE',
  INVALID_YEAR: 'INVALID_YEAR',
  IMPORT_CONFLICT: 'IMPORT_CONFLICT', // podaci su se promenili između pregleda i potvrde importa
});

const PRICE_KEYS = Object.freeze(['regular', 'overtime', 'weekend']);
const NO_PRICES = Object.freeze({ regular: null, overtime: null, weekend: null }); // AC-01.4, TC-01.9

const fail = (code, details = {}) => ({ ok: false, code, ...details });
const isPrice = (v) => v === null || (Number.isInteger(v) && v >= 0 && v <= MAX_PRICE_PARA);

// UUID v4. randomUUID postoji samo u secure context-u (HTTPS / localhost);
// getRandomValues radi i preko http:// na lokalnoj mreži (npr. test na iPhone-u pre T-16).
export function defaultId(cryptoImpl = globalThis.crypto) {
  if (typeof cryptoImpl.randomUUID === 'function') return cryptoImpl.randomUUID();
  const b = cryptoImpl.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; // verzija 4
  b[8] = (b[8] & 0x3f) | 0x80; // varijanta RFC 4122
  const hex = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// Nacrt iz forme -> unos bez id-ja i cena; samo poznata polja se prenose
function normalizeDraft(draft) {
  if (!draft || typeof draft !== 'object') return fail(RepoError.INVALID, { reason: 'draft' });
  if (draft.type === EntryType.WORK) {
    if (!parseIsoDate(draft.date).ok) return fail(RepoError.INVALID, { reason: 'date' });
    const { start, end } = draft;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > 1440 || end <= start) {
      return fail(RepoError.INVALID, { reason: 'time' });
    }
    return { ok: true, value: { type: draft.type, date: draft.date, start, end } };
  }
  if (draft.type === EntryType.ANNUAL || draft.type === EntryType.SICK) {
    if (!parseIsoDate(draft.from).ok || !parseIsoDate(draft.to).ok) return fail(RepoError.INVALID, { reason: 'date' });
    const r = validateLeaveRange(draft.type, draft.from, draft.to);
    if (!r.ok) return fail(RepoError.INVALID, { reason: r.code });
    return { ok: true, value: { type: draft.type, from: draft.from, to: draft.to } };
  }
  return fail(RepoError.INVALID, { reason: 'type' });
}

// Snimak cena za tip unosa (D-12): rad pamti sve tri, odsustvo samo redovnu
function snapshotPrices(type, prices) {
  return type === EntryType.WORK
    ? { regular: prices.regular, overtime: prices.overtime, weekend: prices.weekend }
    : { regular: prices.regular };
}

const pricesOf = (record) => ({ ...NO_PRICES, ...(record ? record.value : {}) });
const balancesObject = (rows) => Object.fromEntries(rows.map((r) => [r.year, { total: r.total, usedBefore: r.usedBefore }]));

export function createRepository(db, { newId = defaultId } = {}) {
  const ro = (stores, fn) => runTx(db, stores, 'readonly', fn);
  const rw = (stores, fn) => runTx(db, stores, 'readwrite', fn);

  return {
    async listEntries() {
      return ro([Store.ENTRIES], (tx) => request(tx.objectStore(Store.ENTRIES).getAll()));
    },

    async getEntry(id) {
      return ro([Store.ENTRIES], (tx) => request(tx.objectStore(Store.ENTRIES).get(id)));
    },

    async getPrices() {
      return ro([Store.SETTINGS], async (tx) => pricesOf(await request(tx.objectStore(Store.SETTINGS).get('prices'))));
    },

    // Upis cena iz Podešavanja (prices u parama ili null). Postojeći unosi se ne menjaju (AC-01.3).
    // Rezultat sadrži broj unosa kojima nedostaje svaka upisana cena, za potvrdu „Dodeli“ (AC-01.5).
    async setPrices(prices) {
      const valid = prices && typeof prices === 'object'
        && PRICE_KEYS.every((k) => isPrice(prices[k]))
        && Object.keys(prices).every((k) => PRICE_KEYS.includes(k));
      if (!valid) return fail(RepoError.INVALID_PRICE);
      return rw([Store.SETTINGS, Store.ENTRIES], async (tx) => {
        const value = Object.fromEntries(PRICE_KEYS.map((k) => [k, prices[k]]));
        tx.objectStore(Store.SETTINGS).put({ key: 'prices', value });
        const entries = await request(tx.objectStore(Store.ENTRIES).getAll());
        const missing = {};
        for (const k of PRICE_KEYS) {
          if (value[k] !== null) missing[k] = entries.filter((e) => entryPrices(e)[k] === null).length;
        }
        return { ok: true, prices: value, missing };
      });
    },

    // „Dodeli“ (AC-01.5, D-30): trenutne cene iz Podešavanja upisuju se samo u polja koja nedostaju.
    // Rezultat: broj izmenjenih unosa. „Ne sada“ = ova funkcija se ne poziva.
    async assignMissingPrices() {
      return rw([Store.SETTINGS, Store.ENTRIES], async (tx) => {
        const current = pricesOf(await request(tx.objectStore(Store.SETTINGS).get('prices')));
        const store = tx.objectStore(Store.ENTRIES);
        const entries = await request(store.getAll());
        let updated = 0;
        for (const e of entries) {
          const p = entryPrices(e);
          let changed = false;
          for (const k of Object.keys(p)) {
            if (p[k] === null && current[k] !== null) {
              p[k] = current[k];
              changed = true;
            }
          }
          if (changed) {
            store.put({ ...e, prices: p });
            updated += 1;
          }
        }
        return { ok: true, updated };
      });
    },

    // Novi unos (draft bez id-ja) ili izmena (draft.id postojećeg unosa).
    // options.confirmInterruption: korisnik je potvrdio skraćenje/brisanje godišnjih (D-27, AC-06.x).
    // Rezultat: { ok: true, entry, interrupted: plan } | { ok: false, code, ... }
    async saveEntry(draft, { confirmInterruption = false } = {}) {
      const norm = normalizeDraft(draft);
      if (!norm.ok) return norm;

      return rw([Store.ENTRIES, Store.SETTINGS, Store.BALANCES], async (tx) => {
        const entries = tx.objectStore(Store.ENTRIES);
        const [all, priceRec, balanceRows] = await Promise.all([
          request(entries.getAll()),
          request(tx.objectStore(Store.SETTINGS).get('prices')),
          request(tx.objectStore(Store.BALANCES).getAll()),
        ]);

        let entry;
        if (draft.id !== undefined) {
          const old = all.find((e) => e.id === draft.id);
          if (!old) return fail(RepoError.NOT_FOUND, { id: draft.id });
          if (old.type !== norm.value.type) return fail(RepoError.TYPE_CHANGE); // AC-10.4
          entry = { id: old.id, ...norm.value, prices: entryPrices(old) }; // AC-10.2: cene unosa ostaju
        } else {
          entry = { id: newId(), ...norm.value, prices: snapshotPrices(norm.value.type, pricesOf(priceRec)) }; // D-12
        }
        assertEntryShape(entry);

        const rule = validateAgainst(entry, all);
        if (!rule.ok) return rule;
        const balance = checkAnnualCandidate(entry, all, balancesObject(balanceRows));
        if (!balance.ok) return balance;

        const plan = entry.type === EntryType.SICK && rule.interrupts.length > 0 ? planInterruption(entry, all) : [];
        if (plan.length > 0 && !confirmInterruption) return fail(RepoError.NEEDS_CONFIRMATION, { plan });

        // Upis bolovanja i prekid godišnjih u istoj transakciji (atomski, D-27)
        entries.put(entry);
        for (const p of plan) {
          if (p.action === InterruptAction.DELETE) entries.delete(p.id);
          else entries.put({ ...all.find((e) => e.id === p.id), to: p.newTo });
        }
        return { ok: true, entry, interrupted: plan };
      });
    },

    // Import posle potvrde pregleda (AC-16.11): sve ili ništa (D-39). Konflikti se proveravaju ponovo,
    // u istoj transakciji, jer su se podaci mogli promeniti posle pregleda. Cene dolaze iz fajla (D-40).
    async importEntries(drafts) {
      if (!Array.isArray(drafts) || drafts.length === 0) return fail(RepoError.INVALID, { reason: 'drafts' });
      const entries = drafts.map((d) => {
        if (d?.type !== EntryType.WORK) throw new TypeError('importEntries: očekivan unos rada');
        return assertEntryShape({ id: newId(), type: d.type, date: d.date, start: d.start, end: d.end, prices: d.prices });
      });
      return rw([Store.ENTRIES], async (tx) => {
        const store = tx.objectStore(Store.ENTRIES);
        const all = await request(store.getAll());
        const errors = findConflicts(drafts, all);
        if (errors.length > 0) return fail(RepoError.IMPORT_CONFLICT, { errors });
        for (const e of entries) store.add(e);
        return { ok: true, count: entries.length };
      });
    },

    // Konzistentan snimak svih podataka za backup (AC-14.1): jedna readonly transakcija
    async exportAll() {
      return ro([Store.ENTRIES, Store.SETTINGS, Store.BALANCES], async (tx) => {
        const [entries, priceRec, balanceRows] = await Promise.all([
          request(tx.objectStore(Store.ENTRIES).getAll()),
          request(tx.objectStore(Store.SETTINGS).get('prices')),
          request(tx.objectStore(Store.BALANCES).getAll()),
        ]);
        return { entries, prices: pricesOf(priceRec), balances: balancesObject(balanceRows) };
      });
    },

    // Restore posle potvrde (AC-14.3): sve postojeće se zamenjuje u jednoj transakciji.
    // data mora biti rezultat core/backup.parseBackup (već proveren); oblik se ovde proverava ponovo.
    async replaceAll({ entries, prices, balances }) {
      entries.forEach(assertEntryShape);
      const valid = prices && PRICE_KEYS.every((k) => isPrice(prices[k]));
      if (!valid) return fail(RepoError.INVALID_PRICE);
      return rw([Store.ENTRIES, Store.SETTINGS, Store.BALANCES], async (tx) => {
        const es = tx.objectStore(Store.ENTRIES);
        const ss = tx.objectStore(Store.SETTINGS);
        const bs = tx.objectStore(Store.BALANCES);
        es.clear();
        ss.clear();
        bs.clear();
        for (const e of entries) es.add(e);
        ss.put({ key: 'prices', value: { regular: prices.regular, overtime: prices.overtime, weekend: prices.weekend } });
        for (const [year, b] of Object.entries(balances ?? {})) bs.put({ year: Number(year), total: b.total, usedBefore: b.usedBefore });
        return { ok: true, entries: entries.length };
      });
    },

    // Brisanje unosa; odsustvo se briše celo (AC-11.3). Obrisani deo godišnjeg se ne vraća (P-09).
    async deleteEntry(id) {
      return rw([Store.ENTRIES], async (tx) => {
        const store = tx.objectStore(Store.ENTRIES);
        const old = await request(store.get(id));
        if (!old) return fail(RepoError.NOT_FOUND, { id });
        store.delete(id);
        return { ok: true, entry: old };
      });
    },

    // Početno stanje godišnjeg po godini: { [godina]: { total, usedBefore } }
    async getBalances() {
      return ro([Store.BALANCES], async (tx) => balancesObject(await request(tx.objectStore(Store.BALANCES).getAll())));
    },

    // Upis početnog stanja (AC-17.1, P-12); stanje koje bi dalo preostalo < 0 se odbija (AC-17.6, P-13)
    async setBalance(year, totalInput, usedBeforeInput) {
      if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) return fail(RepoError.INVALID_YEAR);
      const parsed = parseBalance(totalInput, usedBeforeInput);
      if (!parsed.ok) return parsed;
      const balance = { total: parsed.total, usedBefore: parsed.usedBefore };
      return rw([Store.BALANCES, Store.ENTRIES], async (tx) => {
        const all = await request(tx.objectStore(Store.ENTRIES).getAll());
        const check = checkBalanceChange(year, balance, all);
        if (!check.ok) return check;
        tx.objectStore(Store.BALANCES).put({ year, ...balance });
        return { ok: true, year, ...balance };
      });
    },
  };
}
