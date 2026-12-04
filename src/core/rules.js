// Konflikti unosa (REQ-04, REQ-06; D-13, D-21, D-26, D-27, D-29).
// Prekid godišnjeg bolovanjem se ovde samo prijavljuje (interrupts); plan prekida pravi core/leave (T-05).
import { EntryType, isLeave, assertEntryShape } from './entries.js';

export const RuleError = Object.freeze({
  WORK_OVERLAP: 'WORK_OVERLAP', // rad se preklapa sa drugim radom istog dana
  WORK_IN_LEAVE: 'WORK_IN_LEAVE', // rad unutar kalendarskog opsega odsustva
  LEAVE_HAS_WORK: 'LEAVE_HAS_WORK', // opseg odsustva sadrži datum sa radom
  LEAVE_OVERLAP: 'LEAVE_OVERLAP', // dva odsustva istog tipa dele datum
  ANNUAL_OVER_SICK: 'ANNUAL_OVER_SICK', // godišnji preko postojećeg bolovanja
});

// Poluotvoreni intervali [a, b) i [c, d): dodir nije preklapanje
const intervalsOverlap = (a, b, c, d) => a < d && c < b;

// Zatvoreni opsezi datuma [from, to] (ISO stringovi se porede leksikografski)
const rangesOverlap = (a, b) => a.from <= b.to && b.from <= a.to;
const maxIso = (a, b) => (a > b ? a : b);

const fail = (code, details) => ({ ok: false, code, ...details });

function validateWork(work, others) {
  // 1) Rad prema radu istog dana; kao „prvi“ se prijavljuje konflikt sa najranijim početkom
  const overlaps = others
    .filter((o) => o.type === EntryType.WORK && o.date === work.date && intervalsOverlap(work.start, work.end, o.start, o.end))
    .sort((x, y) => x.start - y.start);
  if (overlaps.length > 0) {
    const c = overlaps[0];
    return fail(RuleError.WORK_OVERLAP, { date: work.date, conflict: { id: c.id, start: c.start, end: c.end } });
  }
  // 2) Rad unutar kalendarskog opsega bilo kog odsustva (i vikend / praznik u opsegu, D-26)
  const leave = others.find((o) => isLeave(o) && o.from <= work.date && work.date <= o.to);
  if (leave) {
    return fail(RuleError.WORK_IN_LEAVE, { date: work.date, conflict: { id: leave.id, type: leave.type, from: leave.from, to: leave.to } });
  }
  return { ok: true, interrupts: [] };
}

function validateLeave(leave, others) {
  // 3) Rad u opsegu odsustva: prijavljuje se najraniji datum
  const works = others
    .filter((o) => o.type === EntryType.WORK && leave.from <= o.date && o.date <= leave.to)
    .sort((x, y) => (x.date === y.date ? x.start - y.start : x.date < y.date ? -1 : 1));
  if (works.length > 0) {
    const w = works[0];
    return fail(RuleError.LEAVE_HAS_WORK, { date: w.date, conflict: { id: w.id, date: w.date, start: w.start, end: w.end } });
  }

  // 4) Odsustvo prema odsustvu
  const overlapping = others
    .filter((o) => isLeave(o) && rangesOverlap(leave, o))
    .map((o) => ({ entry: o, firstDate: maxIso(leave.from, o.from) }))
    .sort((x, y) => (x.firstDate < y.firstDate ? -1 : x.firstDate > y.firstDate ? 1 : 0));

  for (const { entry: o, firstDate } of overlapping) {
    const conflict = { id: o.id, type: o.type, from: o.from, to: o.to };
    if (o.type === leave.type) return fail(RuleError.LEAVE_OVERLAP, { date: firstDate, conflict });
    if (leave.type === EntryType.ANNUAL && o.type === EntryType.SICK) {
      return fail(RuleError.ANNUAL_OVER_SICK, { date: firstDate, conflict });
    }
  }

  // Bolovanje preko godišnjeg: dozvoljeno, prekida godišnji (D-27)
  const interrupts = leave.type === EntryType.SICK
    ? overlapping.filter(({ entry: o }) => o.type === EntryType.ANNUAL).map(({ entry: o }) => o.id)
    : [];
  return { ok: true, interrupts };
}

// Provera novog ili izmenjenog unosa prema postojećim.
// Unos sa istim id-jem se preskače (izmena se ne poredi sama sa sobom, AC-04.3).
// Rezultat: { ok: true, interrupts: [id godišnjih koje bolovanje prekida] }
//        ili { ok: false, code, date (prvi konfliktni datum), conflict }
export function validateAgainst(candidate, existing) {
  assertEntryShape(candidate);
  const others = existing.filter((o) => o.id !== candidate.id).map(assertEntryShape);
  return candidate.type === EntryType.WORK ? validateWork(candidate, others) : validateLeave(candidate, others);
}
