// Početna: dashboard na vrhu (REQ-17), izbor pregleda dan / nedelja / mesec (REQ-12), kalendar (REQ-18) i lista unosa meseca.
import { h } from './dom.js';
import { renderCalendar } from './calendarView.js';
import { EntryType } from '../core/entries.js';
import { formatTime } from '../core/time.js';
import { leaveDays } from '../core/leave.js';
import { formatDate, weekdayName } from '../core/export.js';
import { daysInMonth, parseIsoDate } from '../core/date.js';
import { renderDashboard, renderWeekView, renderDayView, renderMonthTotals, monthLabel } from './overview.js';

const MONTH_RE = /^(\d{4})-(\d{2})$/;

// 'YYYY-MM' -> { year, month } ili null; godine 2000–2099
export function parseMonth(text) {
  const m = MONTH_RE.exec(text ?? '');
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (year < 2000 || year > 2099 || month < 1 || month > 12) return null;
  return { year, month };
}

export function shiftMonth({ year, month }, delta) {
  const idx = year * 12 + (month - 1) + delta;
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
}

const ym = ({ year, month }) => `${year}-${String(month).padStart(2, '0')}`;

// Unosi koji dodiruju mesec, najnoviji prvi (odsustvo po početku)
export function entriesOfMonth(entries, { year, month }) {
  const first = `${ym({ year, month })}-01`;
  const last = `${ym({ year, month })}-${String(daysInMonth(year, month)).padStart(2, '0')}`;
  const key = (e) => (e.type === EntryType.WORK ? `${e.date}|${String(e.start).padStart(4, '0')}` : `${e.from}|0000`);
  return entries
    .filter((e) => (e.type === EntryType.WORK ? first <= e.date && e.date <= last : e.from <= last && first <= e.to))
    .sort((a, b) => (key(a) < key(b) ? 1 : -1));
}

function entryRow(e) {
  const isWork = e.type === EntryType.WORK;
  const when = isWork ? `${weekdayName(e.date)} ${formatDate(e.date)}` : `${formatDate(e.from)} – ${formatDate(e.to)}`;
  const what = isWork
    ? `Rad ${formatTime(e.start)}–${formatTime(e.end)}`
    : `${e.type === EntryType.ANNUAL ? 'Godišnji' : 'Bolovanje'}, ${leaveDays(e.from, e.to).length} d`;
  return h('li', { class: `entry entry-${e.type}`, attrs: { 'data-id': e.id } },
    h('div', {}, h('div', { class: 'entry-when', text: when }), h('div', { class: 'entry-what', text: what })),
    h('a', { href: `#/izmena/${encodeURIComponent(e.id)}`, class: 'entry-edit', text: 'Izmeni', attrs: { 'aria-label': `Izmeni: ${what}, ${when}` } }));
}

// Pregled: 'month' (podrazumevano), 'week', 'day'. params: { view, month: 'YYYY-MM', date: 'YYYY-MM-DD' }
export async function renderHome(root, ctx, params = {}) {
  const { repo, today, run } = ctx;
  const [entries, balances] = await run(() => Promise.all([repo.listEntries(), repo.getBalances()]));
  const view = params.view ?? 'month';
  const date = params.date && parseIsoDate(params.date).ok ? params.date : today;
  const current = parseMonth(params.month) ?? parseMonth(date.slice(0, 7));
  // Sidro za prelaz između pregleda: izabrani dan, ili današnji / prvi dan prikazanog meseca
  const anchor = view === 'month' ? (today.startsWith(ym(current)) ? today : `${ym(current)}-01`) : date;

  const switcher = h('nav', { class: 'view-switch', attrs: { 'aria-label': 'Pregled' } },
    [['day', 'Dan', `#/dan/${anchor}`], ['week', 'Nedelja', `#/nedelja/${anchor}`], ['month', 'Mesec', `#/mesec/${anchor.slice(0, 7)}`]]
      .map(([v, label, href]) => h('a', { href, text: label, attrs: { 'aria-current': v === view ? 'page' : null } })));

  let body;
  if (view === 'week') body = renderWeekView(date, entries);
  else if (view === 'day') body = renderDayView(date, entries);
  else {
    const list = entriesOfMonth(entries, current);
    const prev = shiftMonth(current, -1);
    const next = shiftMonth(current, 1);
    body = h('section', { class: 'card', attrs: { 'aria-labelledby': 'month-label' } },
      h('div', { class: 'month-nav' },
        current.year > 2000 || current.month > 1 ? h('a', { href: `#/mesec/${ym(prev)}`, class: 'button-link secondary', text: '‹', attrs: { 'aria-label': 'Prethodni mesec' } }) : h('span'),
        h('h2', { id: 'month-label', text: monthLabel(current) }),
        current.year < 2099 || current.month < 12 ? h('a', { href: `#/mesec/${ym(next)}`, class: 'button-link secondary', text: '›', attrs: { 'aria-label': 'Sledeći mesec' } }) : h('span')),
      renderCalendar(current, entries, today), // REQ-18
      ...renderMonthTotals(current, entries),
      list.length > 0
        ? h('ul', { class: 'entry-list', id: 'entry-list' }, list.map(entryRow))
        : h('p', { class: 'muted', id: 'entry-list-empty', text: 'Nema unosa u ovom mesecu.' }));
  }

  root.replaceChildren(
    h('h1', { class: 'visually-hidden', text: 'Početna' }), // naslov za VoiceOver; vizuelno je dashboard na vrhu
    renderDashboard(entries, balances, today), // AC-17: na vrhu, iznad liste (TC-17.21)
    h('div', { class: 'home-actions' }, switcher, h('a', { href: '#/unos', class: 'button-link', text: '+ Novi unos' })),
    body,
  );
}
