// Backup i restore u JSON (REQ-14). Čiste funkcije: podaci -> JSON tekst i JSON tekst -> provereni podaci.
// Zamenu podataka u bazi radi storage (repo.replaceAll), posle potvrde (AC-14.3).
import { EntryType, assertEntryShape } from './entries.js';
import { parseIsoDate, MIN_YEAR, MAX_YEAR } from './date.js';
import { validateLeaveRange } from './leave.js';
import { validateAgainst } from './rules.js';
import { parseBalance, checkBalanceChange } from './dashboard.js';
import { MAX_PRICE_PARA } from './money.js';

export const BACKUP_FORMAT = 'moje-radno-vreme-backup';
export const BACKUP_VERSION = 1; // verzija šeme backup-a; nova verzija = nova migracija ovde
export const MAX_BACKUP_CHARS = 10_000_000; // zaštita od ogromnog fajla
const MAX_ID_LENGTH = 100;

export const BackupError = Object.freeze({
  EMPTY: 'BACKUP_EMPTY',
  TOO_LARGE: 'BACKUP_TOO_LARGE',
  NOT_JSON: 'BACKUP_NOT_JSON', // TC-14.2
  FORMAT: 'BACKUP_FORMAT', // nije naš backup ili pogrešna struktura
  VERSION: 'BACKUP_VERSION', // nepoznata verzija šeme (TC-14.3)
  PRICE: 'BACKUP_PRICE',
  BALANCE: 'BACKUP_BALANCE',
  ENTRY: 'BACKUP_ENTRY', // neispravan oblik ili vrednost unosa
  DUPLICATE_ID: 'BACKUP_DUPLICATE_ID',
  INTERRUPT_PENDING: 'BACKUP_INTERRUPT_PENDING', // bolovanje preko godišnjeg koji nije prekinut (D-27)
});

const PRICE_KEYS = ['regular', 'overtime', 'weekend'];
const WORK_KEYS = ['id', 'type', 'date', 'start', 'end', 'prices'];
const LEAVE_KEYS = ['id', 'type', 'from', 'to', 'prices'];

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isPrice = (v) => v === null || (Number.isInteger(v) && v >= 0 && v <= MAX_PRICE_PARA);
const onlyKeys = (obj, allowed) => Object.keys(obj).every((k) => allowed.includes(k));

// Stabilan redosled unosa: po datumu (rad) / početku (odsustvo), pa po id-ju
const entryKey = (e) => `${e.type === EntryType.WORK ? e.date : e.from}|${String(e.start ?? '').padStart(4, '0')}|${e.id}`;

// Podaci -> objekat backup-a. now: ISO trenutak (injektovan, AC-17.11 važi i ovde).
// data: { entries, prices: { regular, overtime, weekend }, balances: { [godina]: { total, usedBefore } } }
export function createBackup({ entries, prices, balances }, now) {
  entries.forEach(assertEntryShape);
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: now,
    data: {
      prices: Object.fromEntries(PRICE_KEYS.map((k) => [k, prices?.[k] ?? null])),
      balances: Object.entries(balances ?? {})
        .map(([year, b]) => ({ year: Number(year), total: b.total, usedBefore: b.usedBefore }))
        .sort((a, b) => a.year - b.year),
      entries: [...entries].sort((a, b) => (entryKey(a) < entryKey(b) ? -1 : 1)),
    },
  };
}

export const serializeBackup = (backup) => `${JSON.stringify(backup, null, 2)}\n`;
// Ime fajla; date je lokalni datum 'YYYY-MM-DD' (UI prosleđuje „danas“, ne UTC trenutak)
export const backupFileName = (date) => `radno-vreme-backup_${date.slice(0, 10)}.json`;

function checkPrices(prices, errors) {
  if (!isPlainObject(prices) || !onlyKeys(prices, PRICE_KEYS) || !PRICE_KEYS.every((k) => k in prices && isPrice(prices[k]))) {
    errors.push({ path: 'data.prices', code: BackupError.PRICE });
    return null;
  }
  return { regular: prices.regular, overtime: prices.overtime, weekend: prices.weekend };
}

function checkBalances(list, errors) {
  if (!Array.isArray(list)) {
    errors.push({ path: 'data.balances', code: BackupError.FORMAT });
    return {};
  }
  const out = {};
  list.forEach((b, i) => {
    const path = `data.balances[${i}]`;
    const ok = isPlainObject(b) && onlyKeys(b, ['year', 'total', 'usedBefore'])
      && Number.isInteger(b.year) && b.year >= MIN_YEAR && b.year <= MAX_YEAR && !(b.year in out)
      && Number.isInteger(b.total) && Number.isInteger(b.usedBefore) && parseBalance(b.total, b.usedBefore).ok;
    if (!ok) errors.push({ path, code: BackupError.BALANCE });
    else out[b.year] = { total: b.total, usedBefore: b.usedBefore };
  });
  return out;
}

// Jedan unos: samo poznata polja, ispravne vrednosti; vraća čist objekat ili null
function checkEntry(e, path, errors) {
  const bad = (reason) => {
    errors.push({ path, code: BackupError.ENTRY, reason });
    return null;
  };
  if (!isPlainObject(e)) return bad('object');
  if (typeof e.id !== 'string' || e.id === '' || e.id.length > MAX_ID_LENGTH) return bad('id');
  if (e.type === EntryType.WORK) {
    if (!onlyKeys(e, WORK_KEYS)) return bad('keys');
    if (!parseIsoDate(e.date).ok) return bad('date');
  } else if (e.type === EntryType.ANNUAL || e.type === EntryType.SICK) {
    if (!onlyKeys(e, LEAVE_KEYS)) return bad('keys');
    if (!parseIsoDate(e.from).ok || !parseIsoDate(e.to).ok) return bad('date');
    const r = validateLeaveRange(e.type, e.from, e.to);
    if (!r.ok) return bad(r.code);
  } else {
    return bad('type');
  }
  const clean = e.type === EntryType.WORK
    ? { id: e.id, type: e.type, date: e.date, start: e.start, end: e.end }
    : { id: e.id, type: e.type, from: e.from, to: e.to };
  if (e.prices !== undefined) clean.prices = isPlainObject(e.prices) ? { ...e.prices } : e.prices;
  try {
    assertEntryShape(clean); // vreme [start, end) i cene po tipu unosa
  } catch {
    return bad('shape');
  }
  return clean;
}

// JSON tekst -> { ok: true, data, summary } | { ok: false, errors: [{ path, code, ... }] }
// Ništa se ne menja; prijavljuju se sve greške koje se mogu utvrditi (AC-14.2, AC-14.4).
export function parseBackup(text) {
  if (typeof text !== 'string') throw new TypeError('parseBackup: očekivan tekst');
  const fail = (code, path = '') => ({ ok: false, errors: [{ path, code }] });
  if (text.length > MAX_BACKUP_CHARS) return fail(BackupError.TOO_LARGE);
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  if (body.trim() === '') return fail(BackupError.EMPTY);

  let doc;
  try {
    doc = JSON.parse(body);
  } catch {
    return fail(BackupError.NOT_JSON);
  }
  if (!isPlainObject(doc) || doc.format !== BACKUP_FORMAT) return fail(BackupError.FORMAT);
  if (doc.version !== BACKUP_VERSION) return { ok: false, errors: [{ path: 'version', code: BackupError.VERSION, version: doc.version }] };
  if (!isPlainObject(doc.data) || !Array.isArray(doc.data.entries)) return fail(BackupError.FORMAT, 'data');

  const errors = [];
  const prices = checkPrices(doc.data.prices, errors);
  const balances = checkBalances(doc.data.balances, errors);

  const entries = [];
  const ids = new Set();
  doc.data.entries.forEach((raw, i) => {
    const path = `data.entries[${i}]`;
    const e = checkEntry(raw, path, errors);
    if (!e) return;
    if (ids.has(e.id)) {
      errors.push({ path, code: BackupError.DUPLICATE_ID, id: e.id });
      return;
    }
    ids.add(e.id);
    // Pravila REQ-04 – REQ-06 između unosa iz fajla (TC-14.4)
    const r = validateAgainst(e, entries);
    if (!r.ok) errors.push({ path, code: r.code, date: r.date, conflictId: r.conflict?.id });
    else if (r.interrupts.length > 0) errors.push({ path, code: BackupError.INTERRUPT_PENDING, conflictId: r.interrupts[0] });
    else entries.push(e);
  });

  // Početno stanje ne sme dati preostalo < 0 (P-13). Proverava se i kad ima drugih grešaka (AC-14.4: sve greške),
  // nad prihvaćenim unosima: odbijeni unosi samo smanjuju iskorišćeno, pa greška ovde nije lažna.
  for (const [year, b] of Object.entries(balances)) {
    const c = checkBalanceChange(Number(year), b, entries);
    if (!c.ok) errors.push({ path: `data.balances[year=${year}]`, code: c.code, used: c.used });
  }
  if (errors.length > 0) return { ok: false, errors };

  const dates = entries.flatMap((e) => (e.type === EntryType.WORK ? [e.date] : [e.from, e.to])).sort();
  return {
    ok: true,
    data: { entries, prices, balances },
    summary: {
      createdAt: typeof doc.createdAt === 'string' ? doc.createdAt : null,
      entries: entries.length,
      work: entries.filter((e) => e.type === EntryType.WORK).length,
      annual: entries.filter((e) => e.type === EntryType.ANNUAL).length,
      sick: entries.filter((e) => e.type === EntryType.SICK).length,
      from: dates[0] ?? null,
      to: dates.at(-1) ?? null,
      balanceYears: Object.keys(balances).map(Number),
    },
  };
}
