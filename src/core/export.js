// Export perioda u CSV i XLSX (REQ-13; D-28, D-30, D-32, D-36, D-37).
// Jedan red po danu, posle svakog meseca red zbira; vrednosti kao na ekranu (AC-13.3).
import { EntryType, assertEntryShape } from './entries.js';
import { parseIsoDate, addDays, daysInMonth, daysBetween, dayOfWeek, isoFromParts } from './date.js';
import { getHoliday } from './calendar.js';
import { computePeriod } from './calc.js';
import { unitsToPara, formatPara } from './money.js';
import { formatTime } from './time.js';
import { buildXlsx } from './xlsx.js';

export const ExportError = Object.freeze({
  DATE: 'EXPORT_DATE', // neispravan datum
  FROM_AFTER_TO: 'EXPORT_FROM_AFTER_TO', // AC-13.1e
  NO_ENTRIES: 'EXPORT_NO_ENTRIES', // „Nema unosa za izabrani period“ (AC-13.1d)
});

export const COLUMNS = Object.freeze([
  'Datum', 'Dan', 'Tip dana', 'Vreme rada', 'Sati rada', 'Prekovremeno', 'Odsustvo', 'Zarada (RSD)', 'Napomena',
]);
const WIDTHS = [16, 12, 9, 26, 10, 13, 22, 14, 44];

const WEEKDAYS = ['ponedeljak', 'utorak', 'sreda', 'četvrtak', 'petak', 'subota', 'nedelja'];
const MONTHS = ['januar', 'februar', 'mart', 'april', 'maj', 'jun', 'jul', 'avgust', 'septembar', 'oktobar', 'novembar', 'decembar'];
const LEAVE_LABEL = { [EntryType.ANNUAL]: 'godišnji', [EntryType.SICK]: 'bolovanje' };

const yearOf = (iso) => Number(iso.slice(0, 4));
const monthOf = (iso) => Number(iso.slice(5, 7));
export const formatDate = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
export const weekdayName = (iso) => WEEKDAYS[dayOfWeek(iso) - 1];
export const monthName = (month) => MONTHS[month - 1];
export const formatHours = (minutes) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
const NO_PRICE = '—';

// Period -> model redova. Rezultat: { ok: true, from, to, rows } | { ok: false, code }
// rows: { kind: 'day', date, weekday, dayType, holiday, times, workMinutes, overtimeMinutes, leave, para }
//     | { kind: 'month', year, month, from, to, workMinutes, overtimeMinutes, annualDays, sickDays, para, missingPriceDays }
export function buildExport(from, to, entries) {
  if (!parseIsoDate(from).ok || !parseIsoDate(to).ok) return { ok: false, code: ExportError.DATE };
  if (from > to) return { ok: false, code: ExportError.FROM_AFTER_TO };
  entries.forEach(assertEntryShape);

  const inPeriod = entries.filter((e) => (e.type === EntryType.WORK ? from <= e.date && e.date <= to : e.from <= to && from <= e.to));
  if (inPeriod.length === 0) return { ok: false, code: ExportError.NO_ENTRIES };

  // Vremena rada po datumu, hronološki
  const times = new Map();
  for (const e of inPeriod) {
    if (e.type !== EntryType.WORK) continue;
    if (!times.has(e.date)) times.set(e.date, []);
    times.get(e.date).push(e);
  }
  for (const list of times.values()) list.sort((a, b) => a.start - b.start);

  const rows = [];
  // Delovi perioda po mesecima: zbir meseca samo za dane iz perioda (AC-13.1c)
  for (let segFrom = from; segFrom <= to;) {
    const y = yearOf(segFrom);
    const m = monthOf(segFrom);
    const monthEnd = isoFromParts(y, m, daysInMonth(y, m));
    const segTo = monthEnd < to ? monthEnd : to;
    const { days, totals } = computePeriod(segFrom, segTo, inPeriod);

    for (const d of days) {
      rows.push({
        kind: 'day',
        date: d.date,
        weekday: weekdayName(d.date),
        dayType: d.dayType,
        holiday: getHoliday(d.date)?.name ?? null,
        times: (times.get(d.date) ?? []).map((w) => `${formatTime(w.start)}–${formatTime(w.end)}`).join(', '),
        workMinutes: d.workMinutes,
        overtimeMinutes: d.overtimeMinutes,
        leave: d.leave ? d.leave.type : null,
        para: d.units === null ? null : unitsToPara(d.units), // prikaz dana: zaokružen dan
      });
    }
    rows.push({
      kind: 'month',
      year: y,
      month: m,
      from: segFrom,
      to: segTo,
      workMinutes: totals.workMinutes,
      overtimeMinutes: totals.overtimeMinutes,
      annualDays: totals.annualDays,
      sickDays: totals.sickDays,
      para: totals.para, // zbir iz tačnih iznosa, zaokružen jednom (D-28)
      missingPriceDays: totals.missingPriceDays,
    });
    segFrom = addDays(segTo, 1);
  }
  return { ok: true, from, to, rows };
}

function monthLabel(r) {
  return `Ukupno ${monthName(r.month)} ${r.year}`;
}

function leaveSummary(r) {
  const parts = [];
  if (r.annualDays > 0) parts.push(`godišnji: ${r.annualDays} d`);
  if (r.sickDays > 0) parts.push(`bolovanje: ${r.sickDays} d`);
  return parts.join(', ');
}

function note(r) {
  if (r.kind === 'day') {
    const parts = [];
    if (r.holiday) parts.push(r.holiday);
    if (r.para === null) parts.push('bez cene');
    return parts.join('; ');
  }
  const parts = ['zarada zaokružena na mesečnom nivou']; // AC-12.4
  if (r.missingPriceDays > 0) parts.push(`nepotpuno: ${r.missingPriceDays} ${r.missingPriceDays === 1 ? 'dan' : 'dana'} bez cene`); // AC-09.7
  return parts.join('; ');
}

// Tekstualne vrednosti reda, iste kao na ekranu (D-32)
export function rowTexts(r) {
  if (r.kind === 'day') {
    return [
      formatDate(r.date), r.weekday, r.dayType, r.times, formatHours(r.workMinutes), formatHours(r.overtimeMinutes),
      r.leave ? LEAVE_LABEL[r.leave] : '', r.para === null ? NO_PRICE : formatPara(r.para), note(r),
    ];
  }
  return [monthLabel(r), '', '', '', formatHours(r.workMinutes), formatHours(r.overtimeMinutes), leaveSummary(r), formatPara(r.para), note(r)];
}

// CSV polje: navodnici ako sadrži separator, navodnik ili novi red (RFC 4180)
const csvField = (v) => (/[;"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

// CSV: UTF-8 sa BOM-om (da Excel prepozna kodiranje, AC-13.4), separator „;“ (decimalni zarez, D-32), CRLF
export function toCsv(data) {
  const lines = [COLUMNS, ...data.rows.map(rowTexts)].map((cells) => cells.map(csvField).join(';'));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

// Excel datum: broj dana od 30.12.1899
export const excelDate = (iso) => daysBetween('1899-12-30', iso);

// XLSX: brojevi su numeričke ćelije (TC-13.4); zbir meseca je vrednost, ne formula (AC-13.3)
export function toXlsx(data) {
  const s = (v) => ({ t: 's', v });
  const hours = (minutes, bold) => ({ t: 'n', v: minutes / 1440, fmt: 'hours', bold });
  const money = (para, bold) => (para === null ? s(NO_PRICE) : { t: 'n', v: para / 100, fmt: 'money', bold });
  const rows = data.rows.map((r) => {
    const [, weekday, dayType, times, , , leave, , n] = rowTexts(r);
    if (r.kind === 'day') {
      return [
        { t: 'n', v: excelDate(r.date), fmt: 'date' }, s(weekday), s(dayType), s(times),
        hours(r.workMinutes), hours(r.overtimeMinutes), s(leave), money(r.para), s(n),
      ];
    }
    return [
      { t: 's', v: monthLabel(r), bold: true }, null, null, null,
      hours(r.workMinutes, true), hours(r.overtimeMinutes, true), s(leave), money(r.para, true), s(n),
    ];
  });
  return buildXlsx({
    sheetName: `${formatDate(data.from)} - ${formatDate(data.to)}`,
    columns: COLUMNS.map((header, i) => ({ header, width: WIDTHS[i] })),
    rows,
  });
}

// Ime fajla za share sheet (AC-13.2)
export const exportFileName = (data, ext) => `radno-vreme_${data.from}_${data.to}.${ext}`;
