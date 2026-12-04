// Prikaz mesečnog kalendara na početnoj (REQ-18; D-57, D-58). Statusi dana dolaze iz core/monthCalendar.js.
// Značenje ne zavisi samo od boje: slova „B“ / „G“, „+“ i tekstualni opis svakog dana (AC-18.12).
import { h } from './dom.js';
import { monthCalendar, DayTarget } from '../core/monthCalendar.js';
import { EntryType } from '../core/entries.js';
import { formatDate, weekdayName, formatHours } from '../core/export.js';

const WEEKDAYS = [['Po', 'ponedeljak'], ['Ut', 'utorak'], ['Sr', 'sreda'], ['Če', 'četvrtak'], ['Pe', 'petak'], ['Su', 'subota'], ['Ne', 'nedelja']];
const LEAVE_MARK = { [EntryType.ANNUAL]: 'G', [EntryType.SICK]: 'B' };

// Opis dana za VoiceOver (AC-18.12)
export function describeDay(c) {
  const parts = [`${weekdayName(c.date)} ${formatDate(c.date)}`];
  if (c.isToday) parts.push('danas');
  if (c.holiday) parts.push(`praznik: ${c.holiday}`);
  if (c.work) {
    parts.push(`rad ${formatHours(c.work.minutes)} h`);
    if (c.work.overtimeMinutes > 0) parts.push(`prekovremeno ${formatHours(c.work.overtimeMinutes)}`);
  }
  if (c.leave?.type === EntryType.SICK) parts.push('bolovanje');
  if (c.leave?.type === EntryType.ANNUAL) parts.push(c.leave.planned ? 'planiran godišnji' : 'godišnji');
  return parts.join(', ');
}

function dayClass(c) {
  return [
    'cal-day',
    c.work && 'is-work',
    c.leave?.type === EntryType.SICK && 'is-sick',
    c.leave?.type === EntryType.ANNUAL && (c.leave.planned ? 'is-planned' : 'is-annual'),
    c.holiday && 'is-holiday',
    c.isToday && 'is-today',
  ].filter(Boolean).join(' ');
}

// Dodir na dan (AC-18.11): prazan dan -> novi unos za taj datum, inače pregled dana
function dayLink(c) {
  const mark = c.leave ? LEAVE_MARK[c.leave.type] : c.work?.overtimeMinutes > 0 ? '+' : '';
  const href = c.target === DayTarget.NEW ? `#/unos/${c.date}` : `#/dan/${c.date}`;
  return h('a', { href, class: dayClass(c), attrs: { 'data-date': c.date, 'aria-current': c.isToday ? 'date' : null } },
    h('span', { class: 'cal-num', text: String(c.day), attrs: { 'aria-hidden': 'true' } }),
    h('span', { class: 'cal-mark', text: mark, attrs: { 'aria-hidden': 'true' } }),
    h('span', { class: 'visually-hidden', text: describeDay(c) }));
}

const LEGEND = [
  ['is-work', '', 'rad'], ['is-sick', 'B', 'bolovanje'], ['is-annual', 'G', 'godišnji'],
  ['is-planned', 'G', 'planiran godišnji'], ['is-holiday', '1', 'praznik'], ['', '+', 'prekovremeno'],
];

function legend() {
  return h('ul', { class: 'cal-legend', attrs: { 'aria-label': 'Legenda' } }, LEGEND.map(([cls, mark, label]) => h('li', {},
    h('span', { class: `cal-key ${cls}`.trim(), attrs: { 'aria-hidden': 'true' } }, h('span', { class: 'cal-num', text: mark })),
    label)));
}

export function renderCalendar({ year, month }, entries, today) {
  const { weeks } = monthCalendar(year, month, entries, today);
  return h('div', { class: 'calendar' },
    h('table', { class: 'cal-table', id: 'calendar', attrs: { 'aria-labelledby': 'month-label' } },
      h('thead', {}, h('tr', {}, WEEKDAYS.map(([short, full]) => h('th', { text: short, attrs: { scope: 'col', abbr: full } })))),
      h('tbody', {}, weeks.map((week) => h('tr', {}, week.map((c) => h('td', {}, c ? dayLink(c) : null)))))),
    legend());
}
