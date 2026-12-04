// Dashboard (REQ-17; D-44 – D-47, P-12, P-13): preostali godišnji po godini, dani bolovanja i radne subote.
// „Danas“ je uvek parametar (ISO datum, AC-17.11); core ne čita sistemski sat.
import { EntryType, assertEntryShape } from './entries.js';
import { leaveDays } from './leave.js';
import { addDays, dayOfWeek, parseIsoDate } from './date.js';

export const MAX_ANNUAL_DAYS = 60; // P-12

export const BalanceError = Object.freeze({
  EMPTY: 'BALANCE_EMPTY',
  FORMAT: 'BALANCE_FORMAT', // decimale, znak, tekst, vodeće nule
  TOTAL_RANGE: 'BALANCE_TOTAL_RANGE', // ukupno van 0–60
  USED_OVER_TOTAL: 'BALANCE_USED_OVER_TOTAL', // potrošeno pre > ukupno
  NEGATIVE_REMAINING: 'BALANCE_NEGATIVE_REMAINING', // izmena bi dala preostalo < 0 (AC-17.5, AC-17.6)
});

const COUNT_RE = /^(0|[1-9]\d{0,2})$/;

function parseCount(value) {
  const s = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : null;
  if (s === null || s === '') return { ok: false, code: BalanceError.EMPTY };
  if (!COUNT_RE.test(s)) return { ok: false, code: BalanceError.FORMAT };
  return { ok: true, value: Number(s) };
}

// Validacija početnog stanja iz forme (AC-17.1, P-12). Rezultat: { ok, total, usedBefore } | { ok: false, code, field }
export function parseBalance(totalInput, usedBeforeInput) {
  const t = parseCount(totalInput);
  if (!t.ok) return { ok: false, code: t.code, field: 'total' };
  if (t.value > MAX_ANNUAL_DAYS) return { ok: false, code: BalanceError.TOTAL_RANGE, field: 'total' };
  const u = parseCount(usedBeforeInput);
  if (!u.ok) return { ok: false, code: u.code, field: 'usedBefore' };
  if (u.value > t.value) return { ok: false, code: BalanceError.USED_OVER_TOTAL, field: 'usedBefore' };
  return { ok: true, total: t.value, usedBefore: u.value };
}

const yearOf = (iso) => Number(iso.slice(0, 4));
const yearStart = (y) => `${y}-01-01`;
const yearEnd = (y) => `${y}-12-31`;
const maxIso = (a, b) => (a > b ? a : b);
const minIso = (a, b) => (a < b ? a : b);

function assertIso(name, iso) {
  if (!parseIsoDate(iso).ok) throw new TypeError(`${name}: neispravan datum ${JSON.stringify(iso)}`);
}

// Dani odsustva tipa `type` u opsegu [from, to] (vikend i praznik se ne broje, D-18)
function leaveDaysIn(entries, type, from, to) {
  let n = 0;
  for (const e of entries) {
    if (e.type !== type) continue;
    const a = maxIso(e.from, from);
    const b = minIso(e.to, to);
    if (a <= b) n += leaveDays(a, b).length;
  }
  return n;
}

// Dani godišnjeg iz aplikacije u godini `year` (AC-17.3: svaki dan ide u godinu svog datuma)
export function annualDaysInYear(entries, year) {
  return leaveDaysIn(entries, EntryType.ANNUAL, yearStart(year), yearEnd(year));
}

// Stanje godišnjeg za godinu. balance = { total, usedBefore } ili null/undefined (nije podešeno, AC-17.7).
// Rezultat: { year, configured: false } | { year, configured: true, total, usedBefore, used, remaining, planned }
export function annualSummary(year, balance, entries, today) {
  assertIso('today', today);
  entries.forEach(assertEntryShape);
  if (!balance) return { year, configured: false };
  const used = annualDaysInYear(entries, year);
  // Planirano: dani godišnjeg posle današnjeg datuma (AC-17.4); današnji dan nije planiran (TC-17.13)
  // (za prošlu godinu je početak posle kraja, pa je presek prazan i planirano 0)
  const planned = leaveDaysIn(entries, EntryType.ANNUAL, maxIso(addDays(today, 1), yearStart(year)), yearEnd(year));
  return {
    year,
    configured: true,
    total: balance.total,
    usedBefore: balance.usedBefore,
    used,
    remaining: balance.total - balance.usedBefore - used,
    planned,
  };
}

// Tekst pokazatelja godišnjeg (AC-17.4, AC-17.7)
export function annualLabel(summary) {
  if (!summary.configured) return 'Godišnji: nije podešeno';
  const planned = summary.planned > 0 ? ` (planirano ${summary.planned})` : '';
  return `Godišnji: preostalo ${summary.remaining}${planned}`;
}

// Provera novog ili izmenjenog godišnjeg prema početnom stanju (AC-17.5, D-46).
// balances: { [godina]: { total, usedBefore } }; godina bez početnog stanja se ne proverava.
// Unos sa istim id-jem se zamenjuje kandidatom (izmena). Prva godina koja bi pala ispod 0 se prijavljuje,
// sa preostalim bez kandidata: { ok: false, code, year, remaining }.
export function checkAnnualCandidate(candidate, entries, balances) {
  assertEntryShape(candidate);
  if (candidate.type !== EntryType.ANNUAL) return { ok: true };
  const others = entries.filter((e) => e.id !== candidate.id).map(assertEntryShape);
  for (let y = yearOf(candidate.from); y <= yearOf(candidate.to); y++) {
    const b = balances?.[y];
    if (!b) continue;
    const before = b.total - b.usedBefore - annualDaysInYear(others, y);
    const added = annualDaysInYear([candidate], y);
    if (before - added < 0) return { ok: false, code: BalanceError.NEGATIVE_REMAINING, year: y, remaining: before };
  }
  return { ok: true };
}

// Provera izmene početnog stanja za godinu (AC-17.6, P-13): novo stanje ne sme dati preostalo < 0.
export function checkBalanceChange(year, balance, entries) {
  entries.forEach(assertEntryShape);
  const used = annualDaysInYear(entries, year);
  if (balance.total - balance.usedBefore - used < 0) {
    return { ok: false, code: BalanceError.NEGATIVE_REMAINING, year, used };
  }
  return { ok: true };
}

// Dani bolovanja od 1.1. do danas, uključno (AC-17.8)
export function sickDaysToDate(entries, today) {
  assertIso('today', today);
  entries.forEach(assertEntryShape);
  return leaveDaysIn(entries, EntryType.SICK, yearStart(yearOf(today)), today);
}

// Subote od 1.1. do danas, uključno, sa bar jednim unosom rada; subota-praznik se broji (AC-17.9)
export function workedSaturdays(entries, today) {
  assertIso('today', today);
  const from = yearStart(yearOf(today));
  const dates = new Set();
  for (const e of entries) {
    assertEntryShape(e);
    if (e.type === EntryType.WORK && from <= e.date && e.date <= today && dayOfWeek(e.date) === 6) dates.add(e.date);
  }
  return dates.size;
}

// Svi pokazatelji za tekuću godinu (godina današnjeg datuma, TC-17.20)
export function dashboard(entries, balances, today) {
  assertIso('today', today);
  const year = yearOf(today);
  const annual = annualSummary(year, balances?.[year], entries, today);
  return {
    year,
    annual,
    annualLabel: annualLabel(annual),
    sickDays: sickDaysToDate(entries, today),
    saturdays: workedSaturdays(entries, today),
  };
}
