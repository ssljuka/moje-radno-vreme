// Dashboard i pregledi dan / nedelja / mesec (REQ-12, REQ-17).
import { h } from './dom.js';
import { dashboard } from '../core/dashboard.js';
import { computeDay, computeWeek, computeMonth } from '../core/calc.js';
import { unitsToPara, formatRSD } from '../core/money.js';
import { isoWeek, getHoliday, DayType } from '../core/calendar.js';
import { addDays } from '../core/date.js';
import { EntryType } from '../core/entries.js';
import { formatTime } from '../core/time.js';
import { formatDate, weekdayName, monthName, formatHours } from '../core/export.js';

const FIRST = '2000-01-01';
const LAST = '2099-12-31';
const DAY_TYPE_LABEL = { [DayType.WORK]: 'radni dan', [DayType.WEEKEND]: 'vikend', [DayType.HOLIDAY]: 'praznik' };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// ---- Dashboard (REQ-17): tri pokazatelja za tekuću godinu ----
export function renderDashboard(entries, balances, today) {
  const d = dashboard(entries, balances, today);
  const annual = d.annual.configured
    ? h('span', { text: d.annualLabel })
    : h('span', {}, 'Godišnji: nije podešeno · ', h('a', { href: '#/podesavanja', text: 'Podesi' })); // AC-17.7
  return h('section', { class: 'dashboard', id: 'dashboard', attrs: { 'aria-label': `Pregled za ${d.year}.` } },
    h('p', { class: 'dash-item', id: 'dash-annual' }, annual),
    h('p', { class: 'dash-item', id: 'dash-sick', text: `Bolovanje: ${plural(d.sickDays, 'dan', 'dana')}` }),
    h('p', { class: 'dash-item', id: 'dash-saturdays', text: `Radne subote: ${d.saturdays}` }));
}

// ---- Zbirovi (AC-12.1) ----
function totalsList(t, { monthly = false } = {}) {
  const rows = [
    ['Sati rada', formatHours(t.workMinutes)],
    ['Prekovremeno', formatHours(t.overtimeMinutes)],
  ];
  if (t.annualDays > 0) rows.push(['Godišnji', `${plural(t.annualDays, 'dan', 'dana')} (${formatHours(t.annualMinutes)} h)`]);
  if (t.sickDays > 0) rows.push(['Bolovanje', `${plural(t.sickDays, 'dan', 'dana')} (${formatHours(t.sickMinutes)} h)`]);
  rows.push(['Zarada', formatRSD(t.para)]);
  const notes = [];
  if (monthly) notes.push('Zarada je zaokružena na mesečnom nivou.'); // AC-12.4
  if (t.incomplete) notes.push(`Nepotpuno: ${plural(t.missingPriceDays, 'dan', 'dana')} bez cene.`); // AC-09.7
  return [
    h('dl', { class: 'totals', id: 'totals' }, rows.flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })])),
    ...notes.map((n) => h('p', { class: 'muted totals-note', text: n })),
  ];
}

// Zbir jednog dana u istom obliku kao zbir perioda
function dayTotals(d) {
  return {
    workMinutes: d.workMinutes,
    overtimeMinutes: d.overtimeMinutes,
    annualDays: d.leave?.type === EntryType.ANNUAL ? 1 : 0,
    annualMinutes: d.leave?.type === EntryType.ANNUAL ? d.leave.minutes : 0,
    sickDays: d.leave?.type === EntryType.SICK ? 1 : 0,
    sickMinutes: d.leave?.type === EntryType.SICK ? d.leave.minutes : 0,
    para: d.units === null ? 0 : unitsToPara(d.units),
    incomplete: d.missingPrice,
    missingPriceDays: d.missingPrice ? 1 : 0,
  };
}

function periodNav({ prevHref, nextHref, label, labelId }) {
  return h('div', { class: 'month-nav' },
    prevHref ? h('a', { href: prevHref, class: 'button-link secondary', text: '‹', attrs: { 'aria-label': 'Prethodni' } }) : h('span'),
    h('h2', { id: labelId, text: label }),
    nextHref ? h('a', { href: nextHref, class: 'button-link secondary', text: '›', attrs: { 'aria-label': 'Sledeći' } }) : h('span'));
}

// ---- Nedelja (AC-12.2: cela ISO nedelja; D-48 na granici opsega) ----
export function renderWeekView(dateIso, entries) {
  const r = computeWeek(dateIso, entries);
  const { year, week } = isoWeek(r.from);
  const label = `Nedelja ${week}/${year}: ${formatDate(r.from)} – ${formatDate(r.to)}`;
  const rows = r.days.map((d) => {
    const pay = d.units === null ? '—' : formatRSD(unitsToPara(d.units));
    const leave = d.leave ? (d.leave.type === EntryType.ANNUAL ? 'godišnji' : 'bolovanje') : '';
    const detail = [d.workMinutes > 0 ? `${formatHours(d.workMinutes)} h` : '', d.overtimeMinutes > 0 ? `prekovremeno ${formatHours(d.overtimeMinutes)}` : '', leave]
      .filter(Boolean).join(', ') || (d.dayType === DayType.WORK ? '—' : DAY_TYPE_LABEL[d.dayType]);
    return h('li', { class: 'day-row', attrs: { 'data-date': d.date } },
      h('a', { href: `#/dan/${d.date}`, class: 'day-link' },
        h('span', { class: 'entry-when', text: `${weekdayName(d.date)} ${formatDate(d.date)}` }),
        h('span', { class: 'entry-what', text: detail })),
      h('span', { class: 'day-pay', text: pay }));
  });
  return h('section', { class: 'card', attrs: { 'aria-labelledby': 'period-label' } },
    periodNav({
      prevHref: r.from > FIRST ? `#/nedelja/${addDays(r.from, -7)}` : null,
      nextHref: r.to < LAST ? `#/nedelja/${addDays(r.to, 1)}` : null,
      label, labelId: 'period-label',
    }),
    ...totalsList(r.totals),
    h('ul', { class: 'entry-list', id: 'week-days' }, rows));
}

// ---- Dan ----
export function renderDayView(dateIso, entries) {
  const d = computeDay(dateIso, entries);
  const holiday = getHoliday(dateIso);
  const typeText = holiday ? `praznik: ${holiday.name}` : DAY_TYPE_LABEL[d.dayType];
  const works = entries.filter((e) => e.type === EntryType.WORK && e.date === dateIso).sort((a, b) => a.start - b.start);
  const leave = entries.find((e) => e.type !== EntryType.WORK && e.from <= dateIso && dateIso <= e.to);
  const items = [
    ...works.map((e) => h('li', { class: 'entry' },
      h('div', { class: 'entry-what', text: `Rad ${formatTime(e.start)}–${formatTime(e.end)}` }),
      h('a', { href: `#/izmena/${encodeURIComponent(e.id)}`, class: 'entry-edit', text: 'Izmeni' }))),
    ...(leave ? [h('li', { class: 'entry' },
      h('div', { class: 'entry-what', text: `${leave.type === EntryType.ANNUAL ? 'Godišnji' : 'Bolovanje'} ${formatDate(leave.from)} – ${formatDate(leave.to)}` }),
      h('a', { href: `#/izmena/${encodeURIComponent(leave.id)}`, class: 'entry-edit', text: 'Izmeni' }))] : []),
  ];
  return h('section', { class: 'card', attrs: { 'aria-labelledby': 'period-label' } },
    periodNav({
      prevHref: dateIso > FIRST ? `#/dan/${addDays(dateIso, -1)}` : null,
      nextHref: dateIso < LAST ? `#/dan/${addDays(dateIso, 1)}` : null,
      label: `${weekdayName(dateIso)} ${formatDate(dateIso)}`, labelId: 'period-label',
    }),
    h('p', { class: 'muted', id: 'day-type', text: typeText }),
    ...totalsList(dayTotals(d)),
    items.length > 0 ? h('ul', { class: 'entry-list', id: 'day-entries' }, items) : h('p', { class: 'muted', text: 'Nema unosa za ovaj dan.' }),
    leave ? null : h('a', { href: `#/unos/${dateIso}`, class: 'button-link secondary', text: '+ Dodaj unos za ovaj dan' }));
}

// ---- Mesec: zbir meseca (mesečno zaokružen) ----
export function renderMonthTotals({ year, month }, entries) {
  return totalsList(computeMonth(year, month, entries).totals, { monthly: true });
}

export const monthLabel = ({ year, month }) => `${monthName(month)} ${year}`;
