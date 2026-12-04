// Obračun jednog dana: sati, prekovremeno, zarada (REQ-08, REQ-09; D-17, D-19, D-30, P-01, P-05).
// Iznosi su tačni celi brojevi u jedinici 1/6000 pare (AC-09.6); zaokruživanje radi pozivalac (D-28).
import { EntryType, isLeave, assertEntryShape, entryPrices } from './entries.js';
import { dayType, DayType, weekStart } from './calendar.js';
import { workUnits, leaveDayUnits, sumUnits, unitsToPara } from './money.js';
import { addDays, parseIsoDate, isoFromParts, daysInMonth, MIN_YEAR, MAX_YEAR } from './date.js';

export const REGULAR_DAY_MINUTES = 480; // 8h; preko toga je prekovremeno (AC-08.2)
export const LEAVE_DAY_MINUTES = 480; // dan odsustva se prikazuje kao 8h (P-05)

// Procenat redovne cene po tipu odsustva, fiksno u v1 (D-17)
export const LEAVE_PERCENT = Object.freeze({
  [EntryType.ANNUAL]: 100,
  [EntryType.SICK]: 65,
});

// Obračun dana `date` iz liste unosa (lista može sadržati i unose drugih dana; oni se ignorišu).
// Rezultat:
//   { date, dayType, workMinutes, regularMinutes, overtimeMinutes,
//     leave: null | { type, minutes },   // samo na danu odsustva (radni dan u opsegu, D-18)
//     units: ceo broj | null,             // null = zarada „—“ jer nedostaje potrebna cena (AC-09.7)
//     missingPrice: boolean }
export function computeDay(date, entries) {
  const type = dayType(date);
  const nonWorking = type !== DayType.WORK;

  const works = [];
  let leaveEntry = null;
  for (const e of entries) {
    assertEntryShape(e);
    if (e.type === EntryType.WORK) {
      if (e.date === date) works.push(e);
    } else if (isLeave(e) && e.from <= date && date <= e.to) {
      // Pravila (T-04) ne dozvoljavaju dva odsustva istog dana; ako se ipak desi, bolovanje ima prednost (D-27)
      if (!leaveEntry || e.type === EntryType.SICK) leaveEntry = e;
    }
  }
  // Hronološki po početku (P-01)
  works.sort((a, b) => a.start - b.start);

  const parts = [];
  let missingPrice = false;
  let used = 0; // minuti rada pre tekućeg unosa
  let regularMinutes = 0;
  let overtimeMinutes = 0;

  for (const w of works) {
    const duration = w.end - w.start;
    const regular = Math.min(duration, Math.max(0, REGULAR_DAY_MINUTES - used));
    const overtime = duration - regular;
    used += duration;
    regularMinutes += regular;
    overtimeMinutes += overtime;

    const p = entryPrices(w);
    if (nonWorking) {
      // Neradni dan: svi minuti po ceni vikend/praznik; prekovremeno se samo prikazuje (D-19)
      if (p.weekend === null) missingPrice = true;
      else parts.push(workUnits(duration, p.weekend));
    } else {
      // Cena je potrebna samo ako postoje minuti te vrste (TC-09.15, TC-09.16)
      if (regular > 0) {
        if (p.regular === null) missingPrice = true;
        else parts.push(workUnits(regular, p.regular));
      }
      if (overtime > 0) {
        if (p.overtime === null) missingPrice = true;
        else parts.push(workUnits(overtime, p.overtime));
      }
    }
  }

  // Odsustvo važi samo na radnom danu u opsegu; vikend i praznik u opsegu nemaju zaradu (D-18)
  let leave = null;
  if (leaveEntry && !nonWorking) {
    leave = { type: leaveEntry.type, minutes: LEAVE_DAY_MINUTES };
    const { regular } = entryPrices(leaveEntry);
    if (regular === null) missingPrice = true;
    else parts.push(leaveDayUnits(regular, LEAVE_PERCENT[leaveEntry.type]));
  }

  return {
    date,
    dayType: type,
    workMinutes: used,
    regularMinutes,
    overtimeMinutes,
    leave,
    units: missingPrice ? null : sumUnits(parts),
    missingPrice,
  };
}

const maxIso = (a, b) => (a > b ? a : b);
const minIso = (a, b) => (a < b ? a : b);

function assertIso(name, iso) {
  if (!parseIsoDate(iso).ok) throw new TypeError(`${name}: neispravan datum ${JSON.stringify(iso)}`);
}

// Unosi po datumu u opsegu [from, to]; odsustvo se razlaže samo na dane preseka sa opsegom
// (izvezeno radi testa: ključevi van opsega bi značili nepotreban rad za duga odsustva)
export function indexByDate(from, to, entries) {
  const byDate = new Map();
  const add = (date, e) => {
    const list = byDate.get(date);
    if (list) list.push(e);
    else byDate.set(date, [e]);
  };
  for (const e of entries) {
    assertEntryShape(e);
    if (e.type === EntryType.WORK) {
      if (from <= e.date && e.date <= to) add(e.date, e);
    } else if (e.from <= to && from <= e.to) {
      const last = minIso(e.to, to);
      for (let d = maxIso(e.from, from); d <= last; d = addDays(d, 1)) add(d, e);
    }
  }
  return byDate;
}

// Zbir perioda [from, to] (uključno), dan po dan (AC-12.1).
// Zarada se sabira iz tačnih dnevnih iznosa i zaokružuje jednom (AC-12.3, D-28);
// dani bez potrebne cene se ne sabiraju, a zbir je označen kao nepotpun (AC-09.7).
export function computePeriod(from, to, entries) {
  assertIso('from', from);
  assertIso('to', to);
  if (from > to) throw new RangeError(`computePeriod: from > to (${from} > ${to})`);

  const byDate = indexByDate(from, to, entries);
  const days = [];
  const known = [];
  const totals = {
    workMinutes: 0, regularMinutes: 0, overtimeMinutes: 0,
    annualDays: 0, annualMinutes: 0, sickDays: 0, sickMinutes: 0,
    missingPriceDays: 0,
  };

  for (let d = from; d <= to; d = addDays(d, 1)) {
    const day = computeDay(d, byDate.get(d) ?? []);
    days.push(day);
    totals.workMinutes += day.workMinutes;
    totals.regularMinutes += day.regularMinutes;
    totals.overtimeMinutes += day.overtimeMinutes; // AC-08.3: zbir dnevnih vrednosti
    if (day.leave?.type === EntryType.ANNUAL) {
      totals.annualDays += 1;
      totals.annualMinutes += day.leave.minutes;
    } else if (day.leave?.type === EntryType.SICK) {
      totals.sickDays += 1;
      totals.sickMinutes += day.leave.minutes;
    }
    if (day.missingPrice) totals.missingPriceDays += 1;
    else known.push(day.units);
  }

  const units = sumUnits(known);
  return {
    from,
    to,
    days,
    totals: { ...totals, units, para: unitsToPara(units), incomplete: totals.missingPriceDays > 0 },
  };
}

const FIRST_DAY = `${MIN_YEAR}-01-01`;
const LAST_DAY = `${MAX_YEAR}-12-31`;

// Cela ISO nedelja (pon–ned) kojoj datum pripada, i kad prelazi granicu meseca ili godine (AC-12.2).
// Izuzetak: prva i poslednja nedelja opsega 2000–2099 se seku na opseg (D-35, D-48).
export function computeWeek(iso, entries) {
  assertIso('iso', iso);
  const monday = weekStart(iso);
  return computePeriod(maxIso(monday, FIRST_DAY), minIso(addDays(monday, 6), LAST_DAY), entries);
}

// Kalendarski mesec: samo dani tog meseca (AC-12.2); month je 1–12
export function computeMonth(year, month, entries) {
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new RangeError(`month mora biti 1–12: ${month}`);
  const first = isoFromParts(year, month, 1);
  return computePeriod(first, isoFromParts(year, month, daysInMonth(year, month)), entries);
}
