// Kalendar: pravoslavni Vaskrs, neradni praznici Srbije, tip dana, ISO nedelja (REQ-07, D-22, D-31).
// Izvor pravila: Zakon o državnim i drugim praznicima u RS (čl. 1, 1a, 2, 3, 3a).
import { MIN_YEAR, MAX_YEAR, isoFromParts, addDays, dayOfWeek, daysBetween } from './date.js';

export const DayType = Object.freeze({
  WORK: 'radni',
  WEEKEND: 'vikend',
  HOLIDAY: 'praznik',
});

export const HolidayKind = Object.freeze({
  STATE: 'drzavni', // pomera se sa nedelje (čl. 3a)
  RELIGIOUS: 'verski', // ne pomera se
  MOVED: 'preneti', // neradni dan nastao pomeranjem državnog praznika
});

function assertYear(year) {
  if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) {
    throw new RangeError(`Godina van podržanog opsega ${MIN_YEAR}–${MAX_YEAR}: ${year}`);
  }
}

// Pravoslavni Vaskrs (gregorijanski datum): Meeus-ov julijanski algoritam + 13 dana.
// Razlika julijanskog i gregorijanskog kalendara je 13 dana za 1900–2099.
export function orthodoxEaster(year) {
  assertYear(year);
  const a = year % 4;
  const b = year % 7;
  const c = year % 19;
  const d = (19 * c + 15) % 30;
  const e = (2 * a + 4 * b - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31); // 3 = mart, 4 = april (julijanski)
  const day = ((d + e + 114) % 31) + 1;
  return addDays(isoFromParts(year, month, day), 13);
}

// Osnovni praznici bez pomeranja, redosledom kojim se obrađuje pomeranje
function baseHolidays(year) {
  const easter = orthodoxEaster(year);
  const d = (m, day) => isoFromParts(year, m, day);
  return [
    { iso: d(1, 1), name: 'Nova godina', kind: HolidayKind.STATE },
    { iso: d(1, 2), name: 'Nova godina', kind: HolidayKind.STATE },
    { iso: d(1, 7), name: 'Božić', kind: HolidayKind.RELIGIOUS },
    { iso: d(2, 15), name: 'Sretenje – Dan državnosti', kind: HolidayKind.STATE },
    { iso: d(2, 16), name: 'Sretenje – Dan državnosti', kind: HolidayKind.STATE },
    { iso: addDays(easter, -2), name: 'Veliki petak', kind: HolidayKind.RELIGIOUS },
    { iso: addDays(easter, -1), name: 'Velika subota', kind: HolidayKind.RELIGIOUS },
    { iso: easter, name: 'Vaskrs', kind: HolidayKind.RELIGIOUS },
    { iso: addDays(easter, 1), name: 'Vaskršnji ponedeljak', kind: HolidayKind.RELIGIOUS },
    { iso: d(5, 1), name: 'Praznik rada', kind: HolidayKind.STATE },
    { iso: d(5, 2), name: 'Praznik rada', kind: HolidayKind.STATE },
    { iso: d(11, 11), name: 'Dan primirja', kind: HolidayKind.STATE },
  ];
}

const cache = new Map();

// Svi neradni praznici godine: Map<iso, { name, kind }>, sortirano po datumu.
// Kada se dva praznika poklope (npr. Vaskrs i Praznik rada 2016), čuva se prvi naziv,
// a ostali se dodaju u `alsoNames`.
export function holidaysOfYear(year) {
  assertYear(year);
  if (cache.has(year)) return cache.get(year);

  const map = new Map();
  const add = (iso, name, kind) => {
    const existing = map.get(iso);
    if (existing) existing.alsoNames.push(name);
    else map.set(iso, { name, kind, alsoNames: [] });
  };

  const base = baseHolidays(year);
  for (const h of base) add(h.iso, h.name, h.kind);

  // Čl. 3a: državni praznik u nedelju -> neradni je prvi naredni radni dan
  for (const h of base) {
    if (h.kind !== HolidayKind.STATE || dayOfWeek(h.iso) !== 7) continue;
    let candidate = addDays(h.iso, 1);
    while (dayOfWeek(candidate) >= 6 || map.has(candidate)) candidate = addDays(candidate, 1);
    add(candidate, `${h.name} (preneto)`, HolidayKind.MOVED);
  }

  const sorted = new Map([...map.entries()].sort(([a], [b]) => (a < b ? -1 : 1)));
  for (const v of sorted.values()) Object.freeze(v.alsoNames);
  cache.set(year, sorted);
  return sorted;
}

function yearOf(iso) {
  return Number(iso.slice(0, 4));
}

export function getHoliday(iso) {
  return holidaysOfYear(yearOf(iso)).get(iso) ?? null;
}

export function isHoliday(iso) {
  return getHoliday(iso) !== null;
}

export function isWeekend(iso) {
  return dayOfWeek(iso) >= 6;
}

// Tip dana; praznik ima prednost nad vikendom (subota-praznik je „praznik“)
export function dayType(iso) {
  if (isHoliday(iso)) return DayType.HOLIDAY;
  if (isWeekend(iso)) return DayType.WEEKEND;
  return DayType.WORK;
}

// Neradni dan: subota, nedelja ili praznik (cena vikend/praznik, D-19; preskače se u odsustvu, D-18)
export function isNonWorkingDay(iso) {
  return dayType(iso) !== DayType.WORK;
}

// Ponedeljak ISO nedelje kojoj datum pripada
export function weekStart(iso) {
  return addDays(iso, 1 - dayOfWeek(iso));
}

// ISO 8601 nedelja: godinu nedelje određuje četvrtak te nedelje
export function isoWeek(iso) {
  const thursday = addDays(iso, 4 - dayOfWeek(iso));
  const weekYear = yearOf(thursday);
  const jan4 = isoFromParts(weekYear, 1, 4);
  const firstThursday = addDays(jan4, 4 - dayOfWeek(jan4));
  return { year: weekYear, week: daysBetween(firstThursday, thursday) / 7 + 1 };
}
