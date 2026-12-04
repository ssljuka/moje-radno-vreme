// Import CSV-a stare aplikacije (REQ-16; D-38 – D-43). Čista funkcija: tekst fajla -> nacrti unosa ili izveštaj grešaka.
// Upis radi storage (repo.importEntries), posle potvrde pregleda (AC-16.11).
import { EntryType } from './entries.js';
import { parseIsoDate, DateError, addDays } from './date.js';
import { parseTime } from './time.js';
import { parsePrice } from './money.js';
import { dayType, DayType } from './calendar.js';
import { validateAgainst } from './rules.js';
import { computePeriod } from './calc.js';

// Zaglavlje mora biti identično referentnom fajlu, sa dvostrukim razmakom u „-  RSD“ (AC-16.1)
export const HEADER = Object.freeze([
  'Normal: Begin', 'Normal: End', 'Overtime',
  'Normal hours Hourly cost -  RSD', 'Overtime Hourly cost -  RSD', 'Job',
]);
const FOOTER_TITLE = 'Total';
const FOOTER_HEADER = Object.freeze([
  'Normal hours Duration', 'Normal hours Earning', 'Overtime Duration', 'Overtime Earning',
  'Work hours Duration', 'Work hours Earning', 'Total Duration', 'Total Earning',
]);

export const MAX_LINES = 20_000; // zaštita od ogromnog fajla (zamrzavanje UI-ja)
const MIN_PRICE_PARA = 100; // 1,00 RSD (D-43)

export const ImportError = Object.freeze({
  EMPTY: 'IMPORT_EMPTY', // prazan fajl ili samo zaglavlje (TC-16.3)
  TOO_LARGE: 'IMPORT_TOO_LARGE',
  HEADER: 'IMPORT_HEADER', // nepoznato zaglavlje (AC-16.1)
  QUOTE: 'IMPORT_QUOTE', // navodnik nije zatvoren / tekst posle navodnika
  COLUMNS: 'IMPORT_COLUMNS', // broj kolona ≠ 6
  DATETIME: 'IMPORT_DATETIME', // nije DD/MM/YYYY HH:MM ili datum ne postoji
  DATE_RANGE: 'IMPORT_DATE_RANGE', // van 2000–2099 (D-35)
  DIFFERENT_DATES: 'IMPORT_DIFFERENT_DATES', // Begin i End različitog datuma, osim ponoći (AC-16.4, D-49)
  END_NOT_AFTER_BEGIN: 'IMPORT_END_NOT_AFTER_BEGIN', // trajanje 0 ili negativno (REQ-03)
  OVERTIME_DATE: 'IMPORT_OVERTIME_DATE', // Overtime drugog datuma (D-03)
  OVERTIME_NOT_AFTER_END: 'IMPORT_OVERTIME_NOT_AFTER_END',
  PRICE: 'IMPORT_PRICE', // neispravna cena (TC-16.13, TC-16.14)
  AFTER_DATA: 'IMPORT_AFTER_DATA', // neprazan red posle podataka koji nije podnožje (AC-16.3)
});

export const ImportWarning = Object.freeze({
  PRICE_BELOW_ONE: 'IMPORT_PRICE_BELOW_ONE', // 0 < cena < 1,00 -> 0 (D-43)
});

// Jedan red CSV-a -> polja; navodnici po RFC 4180 ("" unutar navodnika = "). null = neispravni navodnici.
export function splitCsvLine(line) {
  const fields = [];
  let i = 0;
  for (;;) {
    let value = '';
    if (line[i] === '"') {
      i += 1;
      for (;;) {
        if (i >= line.length) return null; // navodnik nije zatvoren
        if (line[i] === '"') {
          if (line[i + 1] === '"') {
            value += '"';
            i += 2;
          } else {
            i += 1;
            break;
          }
        } else {
          value += line[i++];
        }
      }
      if (i < line.length && line[i] !== ',') return null; // tekst posle zatvorenog navodnika
    } else {
      const next = line.indexOf(',', i);
      const end = next === -1 ? line.length : next;
      value = line.slice(i, end);
      if (value.includes('"')) return null;
      i = end;
    }
    fields.push(value);
    if (i >= line.length) return fields;
    i += 1; // zarez
  }
}

const DATETIME_RE = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}:\d{2})$/;

// "DD/MM/YYYY HH:MM" -> { ok, date, minutes } | { ok: false, code }
function parseDateTime(text) {
  const m = DATETIME_RE.exec(text);
  if (!m) return { ok: false, code: ImportError.DATETIME };
  const d = parseIsoDate(`${m[3]}-${m[2]}-${m[1]}`);
  if (!d.ok) return { ok: false, code: d.code === DateError.OUT_OF_RANGE ? ImportError.DATE_RANGE : ImportError.DATETIME };
  const t = parseTime(m[4]);
  if (!t.ok) return { ok: false, code: ImportError.DATETIME };
  return { ok: true, date: d.iso, minutes: t.minutes };
}

// Kraj (End / Overtime) na dan `date` u minutima; ponoć zapisana kao sledeći dan 00:00 je 24:00 (D-49).
// null = drugi datum.
function endMinutesOn(dt, date) {
  if (dt.date === date) return dt.minutes;
  if (dt.minutes === 0 && dt.date === addDays(date, 1)) return 1440;
  return null;
}

// Cena iz fajla: decimalna tačka (zarez nije dozvoljen, TC-16.13); "-" je dozvoljena samo ako allowDash
function parseFilePrice(text, allowDash) {
  if (allowDash && text === '-') return { ok: true, para: null };
  if (text.includes(',')) return { ok: false };
  const p = parsePrice(text);
  if (!p.ok) return { ok: false, reason: p.code };
  if (p.para > 0 && p.para < MIN_PRICE_PARA) return { ok: true, para: 0, belowOne: true };
  return p;
}

// Red podataka -> nacrti unosa (1 ili 2) ili greške
function parseRow(fields, line) {
  const errors = [];
  const err = (code, column, extra = {}) => errors.push({ line, code, column, ...extra });
  const warnings = [];

  const begin = parseDateTime(fields[0]);
  if (!begin.ok) err(begin.code, HEADER[0]);
  const end = parseDateTime(fields[1]);
  if (!end.ok) err(end.code, HEADER[1]);
  const overtime = fields[2] === '-' ? null : parseDateTime(fields[2]);
  if (overtime && !overtime.ok) err(overtime.code, HEADER[2]);

  const normal = parseFilePrice(fields[3], false);
  if (!normal.ok) err(ImportError.PRICE, HEADER[3]);
  else if (normal.belowOne) warnings.push({ line, code: ImportWarning.PRICE_BELOW_ONE, column: HEADER[3], value: fields[3] });
  const otPrice = parseFilePrice(fields[4], true);
  if (!otPrice.ok) err(ImportError.PRICE, HEADER[4]);
  else if (otPrice.belowOne) warnings.push({ line, code: ImportWarning.PRICE_BELOW_ONE, column: HEADER[4], value: fields[4] });

  if (errors.length > 0) return { errors, warnings, drafts: [] };

  const date = begin.date;
  const endMin = endMinutesOn(end, date);
  if (endMin === null) return { errors: [{ line, code: ImportError.DIFFERENT_DATES, column: HEADER[1] }], warnings, drafts: [] };

  const intervals = [];
  if (overtime) {
    const otMin = endMinutesOn(overtime, date);
    if (otMin === null) return { errors: [{ line, code: ImportError.OVERTIME_DATE, column: HEADER[2] }], warnings, drafts: [] };
    if (otMin <= endMin) {
      return { errors: [{ line, code: ImportError.OVERTIME_NOT_AFTER_END, column: HEADER[2] }], warnings, drafts: [] };
    }
    if (endMin < begin.minutes) {
      return { errors: [{ line, code: ImportError.END_NOT_AFTER_BEGIN, column: HEADER[1] }], warnings, drafts: [] };
    }
    if (endMin > begin.minutes) intervals.push([begin.minutes, endMin]); // AC-16.5
    intervals.push([endMin, otMin]);
  } else {
    if (endMin <= begin.minutes) {
      return { errors: [{ line, code: ImportError.END_NOT_AFTER_BEGIN, column: HEADER[1] }], warnings, drafts: [] };
    }
    intervals.push([begin.minutes, endMin]); // AC-16.4
  }

  // D-41: cena iz „Normal hours“ je redovna na radni dan, a vikend/praznik na neradni; D-42: prekovremena kako piše
  const working = dayType(date) === DayType.WORK;
  const prices = {
    regular: working ? normal.para : null,
    overtime: otPrice.para,
    weekend: working ? null : normal.para,
  };
  const drafts = intervals.map(([start, stop]) => ({ type: EntryType.WORK, date, start, end: stop, prices, line }));
  return { errors, warnings, drafts };
}

// Podnožje posle prvog praznog reda: "Total", zaglavlje zbirova, red zbirova; ostalo mora biti prazno (AC-16.3)
function checkFooter(lines, startIndex) {
  const rest = [];
  for (let i = startIndex; i < lines.length; i++) if (lines[i].trim() !== '') rest.push(i);
  if (rest.length === 0) return [];
  const expect = [
    (l) => l.trim() === FOOTER_TITLE,
    (l) => {
      const f = splitCsvLine(l);
      return f !== null && f.length === FOOTER_HEADER.length && f.every((x, k) => x === FOOTER_HEADER[k]);
    },
    (l) => {
      const f = splitCsvLine(l);
      return f !== null && f.length === FOOTER_HEADER.length;
    },
  ];
  const errors = [];
  rest.forEach((idx, k) => {
    if (k >= expect.length || !expect[k](lines[idx])) errors.push({ line: idx + 1, code: ImportError.AFTER_DATA });
  });
  return errors;
}

// Glavna funkcija. existing: postojeći unosi (provera konflikata, AC-16.9).
// Rezultat: { ok: true, drafts, warnings, summary } | { ok: false, errors, warnings }
// drafts: { type, date, start, end, prices, line } — bez id-ja; line je broj reda u fajlu (zaglavlje = 1).
export function parsePaycheck(text, existing = []) {
  if (typeof text !== 'string') throw new TypeError('parsePaycheck: očekivan tekst');
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text; // UTF-8 BOM (AC-16.2)
  const lines = body.split(/\r?\n/);
  if (lines.length > MAX_LINES) return { ok: false, errors: [{ line: null, code: ImportError.TOO_LARGE }], warnings: [] };
  if (body.trim() === '') return { ok: false, errors: [{ line: null, code: ImportError.EMPTY }], warnings: [] };

  const header = splitCsvLine(lines[0]);
  if (!header || header.length !== HEADER.length || header.some((h, i) => h !== HEADER[i])) {
    return { ok: false, errors: [{ line: 1, code: ImportError.HEADER }], warnings: [] };
  }

  const errors = [];
  const warnings = [];
  const drafts = [];
  let i = 1;
  for (; i < lines.length && lines[i].trim() !== ''; i++) {
    const line = i + 1;
    const fields = splitCsvLine(lines[i]);
    if (fields === null) {
      errors.push({ line, code: ImportError.QUOTE });
      continue;
    }
    if (fields.length !== HEADER.length) {
      errors.push({ line, code: ImportError.COLUMNS, count: fields.length });
      continue;
    }
    const r = parseRow(fields.map((f) => f.trim()), line);
    errors.push(...r.errors);
    warnings.push(...r.warnings);
    drafts.push(...r.drafts);
  }
  errors.push(...checkFooter(lines, i));

  if (errors.length === 0 && drafts.length === 0) return { ok: false, errors: [{ line: null, code: ImportError.EMPTY }], warnings };

  // Konflikti unutar fajla i prema postojećim podacima (AC-16.9); privremeni id nosi broj reda
  errors.push(...findConflicts(drafts, existing));
  if (errors.length > 0) {
    errors.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
    return { ok: false, errors, warnings };
  }
  return { ok: true, drafts, warnings, summary: summarize(drafts, warnings) };
}

// Pravila iz T-04 za svaki nacrt prema postojećim i prethodno prihvaćenim nacrtima iz fajla.
// Konflikt unutar fajla navodi oba broja reda (TC-16.18).
export function findConflicts(drafts, existing) {
  const errors = [];
  const accepted = [...existing];
  drafts.forEach((d, k) => {
    const candidate = { id: `import-${k}`, type: d.type, date: d.date, start: d.start, end: d.end, prices: d.prices };
    const r = validateAgainst(candidate, accepted);
    if (!r.ok) {
      const other = r.conflict?.id?.startsWith?.('import-') ? drafts[Number(r.conflict.id.slice(7))] : null;
      errors.push(other
        ? { line: d.line, code: r.code, date: r.date, conflictLine: other.line }
        : { line: d.line, code: r.code, date: r.date, conflictId: r.conflict?.id });
    } else {
      accepted.push(candidate);
    }
  });
  return errors;
}

// Pregled pre potvrde (AC-16.11): broj unosa, period, sati, prekovremeno, zarada (zaokružena jednom), upozorenja
function summarize(drafts, warnings) {
  const entries = drafts.map((d, k) => ({ id: `import-${k}`, type: d.type, date: d.date, start: d.start, end: d.end, prices: d.prices }));
  const dates = drafts.map((d) => d.date).sort();
  const from = dates[0];
  const to = dates[dates.length - 1];
  const { totals } = computePeriod(from, to, entries);
  return {
    entries: drafts.length,
    from,
    to,
    workMinutes: totals.workMinutes,
    overtimeMinutes: totals.overtimeMinutes,
    para: totals.para,
    incomplete: totals.incomplete,
    missingPriceDays: totals.missingPriceDays,
    warnings: warnings.length,
  };
}
