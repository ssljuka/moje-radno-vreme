// Model unosa (D-01, D-23). Vrednosti su već validirane (T-01); ovde se proverava samo oblik.
//   rad:      { id, type: 'rad', date: 'YYYY-MM-DD', start: min, end: min, prices }   interval [start, end)
//             prices = { regular, overtime, weekend }
//   odsustvo: { id, type: 'godisnji' | 'bolovanje', from: 'YYYY-MM-DD', to: 'YYYY-MM-DD', prices }  uključno
//             prices = { regular }
// Snimak cena (D-12): svaka cena je ceo broj para 0 – MAX_PRICE_PARA ili null = „nije određeno“ (D-30).
// prices koji nedostaje znači da nijedna cena nije određena.
import { MAX_PRICE_PARA } from './money.js';

export const EntryType = Object.freeze({
  WORK: 'rad',
  ANNUAL: 'godisnji',
  SICK: 'bolovanje',
});

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

// Ključevi cena po tipu unosa
const PRICE_KEYS = Object.freeze({
  [EntryType.WORK]: Object.freeze(['regular', 'overtime', 'weekend']),
  [EntryType.ANNUAL]: Object.freeze(['regular']),
  [EntryType.SICK]: Object.freeze(['regular']),
});

const isPriceValue = (v) => v === null || (Number.isInteger(v) && v >= 0 && v <= MAX_PRICE_PARA);

// Snimak cena unosa; cena koja nije određena je null (D-30)
export function entryPrices(entry) {
  const keys = PRICE_KEYS[entry.type];
  if (!keys) throw new TypeError(`entryPrices: nepoznat tip ${JSON.stringify(entry.type)}`);
  const src = entry.prices ?? {};
  return Object.fromEntries(keys.map((k) => [k, src[k] ?? null]));
}

export function isLeave(entry) {
  return entry.type === EntryType.ANNUAL || entry.type === EntryType.SICK;
}

// Programska provera oblika: pogrešan oblik znači grešku u pozivajućem kodu, ne u korisničkom unosu
export function assertEntryShape(entry) {
  const bad = (why) => {
    throw new TypeError(`Neispravan unos (${why}): ${JSON.stringify(entry)}`);
  };
  if (!entry || typeof entry !== 'object') bad('nije objekat');
  if (entry.type === EntryType.WORK) {
    if (!ISO_RE.test(entry.date)) bad('date');
    if (!Number.isInteger(entry.start) || !Number.isInteger(entry.end)) bad('start/end');
    if (entry.start < 0 || entry.end > 1440 || entry.end <= entry.start) bad('start < end');
  } else if (isLeave(entry)) {
    if (!ISO_RE.test(entry.from) || !ISO_RE.test(entry.to)) bad('from/to');
    if (entry.from > entry.to) bad('from > to');
  } else {
    bad('type');
  }
  if (entry.prices !== undefined) {
    const p = entry.prices;
    if (!p || typeof p !== 'object' || Array.isArray(p)) bad('prices');
    const keys = PRICE_KEYS[entry.type];
    for (const k of Object.keys(p)) if (!keys.includes(k)) bad(`prices.${k} nije dozvoljen`);
    for (const k of keys) if (p[k] !== undefined && !isPriceValue(p[k])) bad(`prices.${k}`);
  }
  return entry;
}
