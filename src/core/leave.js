// Odsustvo: dani odsustva i prekid godišnjeg bolovanjem (REQ-05, D-18, D-21, D-27, P-08).
import { EntryType, assertEntryShape } from './entries.js';
import { addDays } from './date.js';
import { dayType, DayType } from './calendar.js';

export const LeaveError = Object.freeze({
  TYPE: 'LEAVE_TYPE', // tip nije godišnji ni bolovanje
  FROM_AFTER_TO: 'LEAVE_FROM_AFTER_TO',
  NO_LEAVE_DAYS: 'LEAVE_NO_DAYS', // opseg ima samo vikend i praznike (AC-05.5)
});

export const InterruptAction = Object.freeze({
  SHORTEN: 'shorten',
  DELETE: 'delete',
});

// Dani odsustva u opsegu [from, to]: radni dani (nisu subota, nedelja ni praznik)
export function leaveDays(from, to) {
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (dayType(d) === DayType.WORK) days.push(d);
  }
  return days;
}

// Validacija opsega odsustva iz forme; datumi su već validirani (T-01)
export function validateLeaveRange(type, from, to) {
  if (type !== EntryType.ANNUAL && type !== EntryType.SICK) return { ok: false, code: LeaveError.TYPE };
  if (from > to) return { ok: false, code: LeaveError.FROM_AFTER_TO };
  const days = leaveDays(from, to);
  if (days.length === 0) return { ok: false, code: LeaveError.NO_LEAVE_DAYS };
  return { ok: true, days, count: days.length };
}

// Plan prekida godišnjih koje bolovanje preklapa (bez izmene ulaznih podataka).
// Godišnji se završava dan pre početka bolovanja; briše se ako počinje istog dana
// ili posle bolovanja, ili ako mu posle skraćenja ne ostane nijedan dan odsustva (P-08).
export function planInterruption(sick, existing) {
  assertEntryShape(sick);
  if (sick.type !== EntryType.SICK) throw new TypeError('planInterruption: očekivano bolovanje');
  const newTo = addDays(sick.from, -1);

  return existing
    .filter((o) => o.type === EntryType.ANNUAL && o.id !== sick.id && o.from <= sick.to && sick.from <= o.to)
    .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
    .map((annual) => {
      const base = { id: annual.id, from: annual.from, oldTo: annual.to };
      if (annual.from >= sick.from) return { ...base, action: InterruptAction.DELETE };
      const days = leaveDays(annual.from, newTo).length;
      if (days === 0) return { ...base, action: InterruptAction.DELETE };
      return { ...base, action: InterruptAction.SHORTEN, newTo, days };
    });
}
