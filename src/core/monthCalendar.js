// Mesečni kalendar na početnoj (REQ-18; D-57 – D-59): mreža meseca i status svakog dana, bez prikaza.
// „Danas“ je uvek parametar (AC-18.9); core ne čita sistemski sat.
import { EntryType } from './entries.js';
import { computeDay, indexByDate } from './calc.js';
import { getHoliday } from './calendar.js';
import { dayOfWeek, daysInMonth, isoFromParts, parseIsoDate, MIN_YEAR, MAX_YEAR } from './date.js';

// Gde vodi dodir na dan (AC-18.11)
export const DayTarget = Object.freeze({ NEW: 'new', DAY: 'day' });

function dayCell(date, day, entries, today) {
  const d = computeDay(date, entries);
  const holiday = getHoliday(date);
  const inLeaveRange = entries.some((e) => e.type !== EntryType.WORK); // i vikend / praznik unutar opsega
  return {
    date,
    day,
    dayType: d.dayType,
    holiday: holiday ? [holiday.name, ...holiday.alsoNames].join(', ') : null,
    isToday: date === today,
    work: d.workMinutes > 0 ? { minutes: d.workMinutes, overtimeMinutes: d.overtimeMinutes } : null,
    // Samo dan odsustva koji se broji (AC-18.5, AC-18.7); „planiran“ je godišnji posle danas (AC-18.6)
    leave: d.leave ? { type: d.leave.type, planned: d.leave.type === EntryType.ANNUAL && date > today } : null,
    target: d.workMinutes > 0 || inLeaveRange ? DayTarget.DAY : DayTarget.NEW,
  };
}

// Rezultat: { year, month, weeks: [[ćelija | null × 7]] }; nedelja počinje ponedeljkom (AC-18.1),
// null = polje pre prvog ili posle poslednjeg dana meseca.
export function monthCalendar(year, month, entries, today) {
  if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError(`monthCalendar: neispravan mesec ${year}-${month}`);
  }
  if (!parseIsoDate(today).ok) throw new TypeError(`monthCalendar: neispravan datum today: ${JSON.stringify(today)}`);

  const length = daysInMonth(year, month);
  const first = isoFromParts(year, month, 1);
  const byDate = indexByDate(first, isoFromParts(year, month, length), entries);

  const cells = Array(dayOfWeek(first) - 1).fill(null);
  for (let day = 1; day <= length; day++) {
    const date = isoFromParts(year, month, day);
    cells.push(dayCell(date, day, byDate.get(date) ?? [], today));
  }
  while (cells.length % 7 !== 0) cells.push(null);

  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return { year, month, weeks };
}
