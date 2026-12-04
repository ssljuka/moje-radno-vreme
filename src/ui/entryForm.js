// Ekran unosa i izmene (REQ-02 – REQ-06, REQ-10, REQ-11): rad i odsustvo, potvrde prekida i brisanja.
import { h } from './dom.js';
import { field, confirmDialog } from './components.js';
import { EntryType } from '../core/entries.js';
import { parseIsoDate, MIN_YEAR, MAX_YEAR } from '../core/date.js';
import { validateShift, formatTime, TimeError } from '../core/time.js';
import { validateLeaveRange, leaveDays, InterruptAction, LeaveError } from '../core/leave.js';
import { RuleError } from '../core/rules.js';
import { BalanceError } from '../core/dashboard.js';
import { computeDay } from '../core/calc.js';
import { unitsToPara, formatRSD } from '../core/money.js';
import { formatDate, weekdayName, formatHours } from '../core/export.js';
import { RepoError } from '../storage/repo.js';

// Podrazumevana smena u novom unosu rada (D-56)
const DEFAULT_SHIFT = { start: '07:00', end: '15:00' };

const TYPE_LABEL = { [EntryType.WORK]: 'Rad', [EntryType.ANNUAL]: 'Godišnji', [EntryType.SICK]: 'Bolovanje' };
const LEAVE_GEN = { [EntryType.ANNUAL]: 'godišnjeg', [EntryType.SICK]: 'bolovanja' };
const days = (n) => `${n} ${n === 1 ? 'dan' : 'dana'}`;
const range = (from, to) => `${formatDate(from)} – ${formatDate(to)}`;

// „0800“ -> „08:00“ (numerička tastatura na iPhone-u nema dvotačku); ostalo ide na validaciju kakvo jeste
export function normalizeTimeText(text) {
  const t = text.trim();
  return /^\d{4}$/.test(t) ? `${t.slice(0, 2)}:${t.slice(2)}` : t;
}

const TIME_MESSAGES = {
  [TimeError.FORMAT]: 'Upiši vreme kao SS:MM, npr. 08:00.',
  [TimeError.RANGE]: 'Vreme mora biti od 00:00 do 24:00.',
  [TimeError.START_IS_24]: 'Početak može biti najkasnije 23:59.',
  [TimeError.END_NOT_AFTER_START]: 'Kraj mora biti posle početka (rad preko ponoći se upisuje kao dva unosa).',
};

function dateError(value) {
  if (value === '') return 'Upiši datum.';
  const p = parseIsoDate(value);
  if (!p.ok) return p.code === 'DATE_OUT_OF_RANGE' ? `Datum mora biti od 01.01.${MIN_YEAR} do 31.12.${MAX_YEAR}.` : 'Neispravan datum.';
  return null;
}

// Poruka za odbijen unos (AC-04.4: vreme konflikta, AC-06.7: prvi konfliktni datum, D-46: preostalo)
export function conflictMessage(res) {
  const c = res.conflict ?? {};
  switch (res.code) {
    case RuleError.WORK_OVERLAP:
      return `Preklapa se sa unosom ${formatTime(c.start)}–${formatTime(c.end)} istog dana.`;
    case RuleError.WORK_IN_LEAVE:
      return `Datum ${formatDate(res.date)} je u opsegu ${LEAVE_GEN[c.type]} ${range(c.from, c.to)}. Rad se tu ne može upisati.`;
    case RuleError.LEAVE_HAS_WORK:
      return `Opseg sadrži rad ${formatDate(res.date)} (${formatTime(c.start)}–${formatTime(c.end)}).`;
    case RuleError.LEAVE_OVERLAP:
      return `Opseg se preklapa sa ${LEAVE_GEN[c.type]} ${range(c.from, c.to)}, od ${formatDate(res.date)}.`;
    case RuleError.ANNUAL_OVER_SICK:
      return `Godišnji ne može obuhvatiti bolovanje ${range(c.from, c.to)} (od ${formatDate(res.date)}).`;
    case BalanceError.NEGATIVE_REMAINING:
      return `Nema dovoljno dana godišnjeg za ${res.year}. Preostalo: ${days(res.remaining)}.`;
    case RepoError.TYPE_CHANGE:
      return 'Vrsta unosa se ne može menjati. Obriši unos i upiši novi.';
    case RepoError.NOT_FOUND:
      return 'Unos više ne postoji (obrisan je u drugoj kartici).';
    default:
      return 'Unos nije snimljen.';
  }
}

// Tekst plana prekida za potvrdu (AC-06.6)
export function interruptionLines(plan) {
  return plan.map((p) => (p.action === InterruptAction.DELETE
    ? `Godišnji ${range(p.from, p.oldTo)} se briše.`
    : `Godišnji ${range(p.from, p.oldTo)} se skraćuje na ${range(p.from, p.newTo)} (${days(p.days)}).`));
}

// Opis unosa za potvrdu brisanja (AC-11.1)
export function describeEntry(e) {
  if (e.type === EntryType.WORK) return `Rad, ${weekdayName(e.date)} ${formatDate(e.date)}, ${formatTime(e.start)}–${formatTime(e.end)}`;
  return `${TYPE_LABEL[e.type]} ${range(e.from, e.to)} (${days(leaveDays(e.from, e.to).length)})`;
}

function daySummary(date, entries) {
  const d = computeDay(date, entries);
  const pay = d.units === null ? '—' : formatRSD(unitsToPara(d.units));
  return `${weekdayName(date)} ${formatDate(date)}: ${formatHours(d.workMinutes)} h, prekovremeno ${formatHours(d.overtimeMinutes)}, zarada ${pay}`;
}

const monthHash = (iso) => `#/mesec/${iso.slice(0, 7)}`;

export async function renderEntryForm(root, ctx, params = {}) {
  const { repo, today, notify, run, navigate, flash } = ctx;
  const editing = params.id ? await run(() => repo.getEntry(params.id)) : null;
  if (params.id && !editing) {
    root.replaceChildren(
      h('h1', { class: 'screen-title', text: 'Izmena' }),
      h('p', { text: 'Unos ne postoji.' }),
      h('a', { href: '#/', class: 'button-link', text: 'Nazad na početnu' }),
    );
    return;
  }

  let type = editing?.type ?? EntryType.WORK;
  // Novi unos za izabrani dan (#/unos/YYYY-MM-DD): datum iz pregleda dana, inače danas
  const startDate = params.date && parseIsoDate(params.date).ok ? params.date : today;
  const formError = h('p', { class: 'form-error', id: 'form-error', hidden: true, attrs: { role: 'alert' } });
  const setFormError = (msg) => {
    formError.textContent = msg ?? '';
    formError.hidden = !msg;
  };

  // Rad
  const date = field({ id: 'work-date', label: 'Datum', type: 'date', value: editing?.date ?? startDate, inputmode: null,
    attrs: { min: `${MIN_YEAR}-01-01`, max: `${MAX_YEAR}-12-31`, required: true } });
  const start = field({ id: 'work-start', label: 'Početak', value: editing?.start !== undefined ? formatTime(editing.start) : '', inputmode: 'numeric',
    attrs: { placeholder: '08:00', required: true } });
  const end = field({ id: 'work-end', label: 'Kraj', value: editing?.end !== undefined ? formatTime(editing.end) : '', inputmode: 'numeric',
    hint: 'Kraj može biti 24:00 (ponoć).', attrs: { placeholder: '16:00', required: true } });
  const workBox = h('div', { id: 'work-fields' }, date.wrap, h('div', { class: 'row' }, start.wrap, end.wrap));

  // Popunjavanje podrazumevane smene (AC-02.5 – AC-02.8): samo nov unos i dok korisnik nije menjao vremena
  let timesTouched = false;
  const setTimes = (s, e) => {
    start.input.value = s;
    end.input.value = e;
  };
  async function applyDefaultShift() {
    if (editing || timesTouched) return;
    const day = date.input.value;
    setTimes('', ''); // dok se baza čita, ne ostaju vremena od prethodnog datuma
    if (dateError(day)) return;
    const entries = await run(() => repo.listEntries());
    // U međuvremenu je promenjen datum ili je korisnik počeo da kuca: odgovor više ne važi
    if (timesTouched || date.input.value !== day) return;
    if (!entries.some((e) => e.type === EntryType.WORK && e.date === day)) setTimes(DEFAULT_SHIFT.start, DEFAULT_SHIFT.end);
  }
  for (const f of [start, end]) f.input.addEventListener('input', () => { timesTouched = true; });
  date.input.addEventListener('input', applyDefaultShift);

  // Odsustvo
  const from = field({ id: 'leave-from', label: 'Od', type: 'date', value: editing?.from ?? startDate, inputmode: null,
    attrs: { min: `${MIN_YEAR}-01-01`, max: `${MAX_YEAR}-12-31`, required: true } });
  const to = field({ id: 'leave-to', label: 'Do', type: 'date', value: editing?.to ?? startDate, inputmode: null,
    attrs: { min: `${MIN_YEAR}-01-01`, max: `${MAX_YEAR}-12-31`, required: true } });
  const leaveInfo = h('p', { id: 'leave-days', class: 'muted', attrs: { 'aria-live': 'polite' } });
  const leaveBox = h('div', { id: 'leave-fields' }, h('div', { class: 'row' }, from.wrap, to.wrap), leaveInfo);

  // Broj dana odsustva uživo (AC-05.6)
  function updateLeaveInfo() {
    const f = from.input.value;
    const t = to.input.value;
    if (dateError(f) || dateError(t)) {
      leaveInfo.textContent = '';
      return;
    }
    const r = validateLeaveRange(type === EntryType.WORK ? EntryType.ANNUAL : type, f, t);
    if (r.ok) leaveInfo.textContent = `Dana odsustva: ${r.count} (subota, nedelja i praznici se ne broje).`;
    else if (r.code === LeaveError.FROM_AFTER_TO) leaveInfo.textContent = 'Datum „od“ je posle datuma „do“.';
    else leaveInfo.textContent = 'U opsegu nema nijednog radnog dana.';
  }
  from.input.addEventListener('input', updateLeaveInfo);
  to.input.addEventListener('input', updateLeaveInfo);

  function showType() {
    workBox.hidden = type !== EntryType.WORK;
    leaveBox.hidden = type === EntryType.WORK;
    updateLeaveInfo();
  }

  // Izbor vrste; pri izmeni je vrsta zaključana (AC-10.4)
  const typePicker = editing
    ? h('p', { class: 'type-fixed', id: 'entry-type', text: `Vrsta: ${TYPE_LABEL[type]}` })
    : h('fieldset', { class: 'segmented' },
      h('legend', { text: 'Vrsta unosa' }),
      ...Object.entries(TYPE_LABEL).map(([value, label]) => h('label', {},
        h('input', { type: 'radio', name: 'entry-type', value, checked: value === type,
          on: { change: () => { type = value; setFormError(null); showType(); } } }),
        h('span', { text: label }))));

  const all = [date, start, end, from, to];
  const clearErrors = () => {
    all.forEach((f) => f.setError(null));
    setFormError(null);
  };

  // Validacija forme -> nacrt ili null (greške su prikazane uz polja)
  function readDraft() {
    clearErrors();
    if (type === EntryType.WORK) {
      start.input.value = normalizeTimeText(start.input.value);
      end.input.value = normalizeTimeText(end.input.value);
      let ok = true;
      const de = dateError(date.input.value);
      if (de) {
        date.setError(de);
        ok = false;
      }
      if (start.input.value === '') {
        start.setError('Upiši početak.');
        ok = false;
      }
      if (end.input.value === '') {
        end.setError('Upiši kraj.');
        ok = false;
      }
      if (!ok) return null;
      const s = validateShift(start.input.value, end.input.value);
      if (!s.ok) {
        (s.field === 'start' ? start : end).setError(TIME_MESSAGES[s.code]);
        return null;
      }
      return { type, date: date.input.value, start: s.start, end: s.end };
    }
    const fe = dateError(from.input.value);
    const te = dateError(to.input.value);
    if (fe) from.setError(fe);
    if (te) to.setError(te);
    if (fe || te) return null;
    const r = validateLeaveRange(type, from.input.value, to.input.value);
    if (!r.ok) {
      if (r.code === LeaveError.FROM_AFTER_TO) to.setError('Datum „do“ ne može biti pre datuma „od“.');
      else setFormError('U opsegu nema nijednog radnog dana (subota, nedelja i praznici se ne broje).');
      return null;
    }
    return { type, from: from.input.value, to: to.input.value };
  }

  function focusFirstError() {
    const bad = all.find((f) => f.input.getAttribute('aria-invalid') === 'true');
    (bad?.input ?? formError).focus?.();
  }

  async function save(event) {
    event.preventDefault();
    const draft = readDraft();
    if (!draft) {
      focusFirstError();
      return;
    }
    if (editing) draft.id = editing.id;

    let res = await run(() => repo.saveEntry(draft));
    if (!res.ok && res.code === RepoError.NEEDS_CONFIRMATION) {
      const yes = await confirmDialog({
        title: 'Bolovanje prekida godišnji',
        body: [...interruptionLines(res.plan), 'Obrisani dani godišnjeg se ne vraćaju ako kasnije izmeniš ili obrišeš bolovanje.'],
        primary: 'Snimi bolovanje',
        secondary: 'Otkaži',
      });
      if (!yes) {
        notify('Ništa nije promenjeno.');
        return; // AC-06.6: Otkaži ne menja ništa
      }
      res = await run(() => repo.saveEntry(draft, { confirmInterruption: true }));
    }
    if (!res.ok) {
      if (res.code === RepoError.INVALID) setFormError('Neispravan unos.');
      else setFormError(conflictMessage(res));
      formError.focus?.();
      return;
    }

    const entries = await run(() => repo.listEntries());
    const e = res.entry;
    const extra = res.interrupted?.length ? ` ${interruptionLines(res.interrupted).join(' ')}` : '';
    const msg = e.type === EntryType.WORK
      ? `Snimljeno. ${daySummary(e.date, entries)}`
      : `Snimljeno: ${describeEntry(e)}.${extra}`;

    if (editing) {
      flash(msg);
      navigate(monthHash(e.type === EntryType.WORK ? e.date : e.from));
      return;
    }
    notify(msg);
    // Novi unos: forma ostaje za sledeći unos istog dana
    if (type === EntryType.WORK) {
      setTimes('', ''); // dan sada ima rad (AC-02.6)
      timesTouched = false;
      start.input.focus();
    }
  }

  async function remove() {
    const yes = await confirmDialog({
      title: 'Obriši unos?',
      body: [describeEntry(editing), 'Brisanje je trajno.'],
      primary: 'Obriši',
      secondary: 'Otkaži',
      danger: true,
    });
    if (!yes) return; // TC-11.1
    const res = await run(() => repo.deleteEntry(editing.id));
    flash(res.ok ? 'Unos je obrisan.' : conflictMessage(res));
    navigate(monthHash(editing.type === EntryType.WORK ? editing.date : editing.from));
  }

  const form = h('form', { class: 'card', attrs: { novalidate: true, 'aria-labelledby': 'entry-title' }, on: { submit: save } },
    typePicker, workBox, leaveBox, formError,
    h('div', { class: 'actions' },
      editing ? h('button', { type: 'button', class: 'danger', text: 'Obriši', on: { click: remove } }) : null,
      editing ? h('a', { href: monthHash(editing.date ?? editing.from), class: 'button-link secondary', text: 'Otkaži' }) : null,
      h('button', { type: 'submit', class: 'primary', text: 'Sačuvaj' })),
  );
  formError.tabIndex = -1;
  await applyDefaultShift(); // pre prikaza, da polja ne „skoče“

  root.replaceChildren(h('h1', { class: 'screen-title', id: 'entry-title', text: editing ? 'Izmena unosa' : 'Novi unos' }), form);
  showType();
}
