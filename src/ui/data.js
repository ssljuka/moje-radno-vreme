// Ekran Podaci (T-15): export CSV / XLSX (REQ-13), backup i restore (REQ-14), import CSV stare aplikacije (REQ-16).
import { h } from './dom.js';
import { field, confirmDialog } from './components.js';
import { deliverFile, readTextFile } from './files.js';
import { importErrorText, importWarningText, backupErrorText, EXPORT_MESSAGES } from './messages.js';
import { nowIso } from './clock.js';
import { requestPersistence, PERSISTENCE_TEXT } from './pwa.js';
import { buildExport, toCsv, toXlsx, exportFileName, formatDate, formatHours } from '../core/export.js';
import { createBackup, serializeBackup, parseBackup, backupFileName } from '../core/backup.js';
import { parsePaycheck } from '../core/importCsv.js';
import { formatRSD } from '../core/money.js';
import { daysInMonth } from '../core/date.js';
import { RepoError } from '../storage/repo.js';

const MAX_SHOWN = 20; // najviše toliko grešaka u listi; ostatak se samo broji
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const plural = (n, one, few, many) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? few : many}`;

// Lista poruka (greške ili upozorenja), najviše MAX_SHOWN
function messageList(id, items, toText, cls) {
  const shown = items.slice(0, MAX_SHOWN).map((x) => h('li', { text: toText(x) }));
  const more = items.length > MAX_SHOWN ? [h('li', { text: `… i još ${items.length - MAX_SHOWN}.` })] : [];
  return h('ul', { id, class: cls }, shown, more);
}

const DELIVERED = { shared: 'Fajl je spreman.', downloaded: 'Fajl je preuzet.', cancelled: 'Snimanje fajla je otkazano.' };

export async function renderData(root, ctx) {
  const { repo, today, notify, run, navigate, flash } = ctx;

  // ---- Export (REQ-13) ----
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const from = field({ id: 'export-from', label: 'Od', type: 'date', value: `${today.slice(0, 7)}-01`, inputmode: null });
  const to = field({ id: 'export-to', label: 'Do', type: 'date', value: `${today.slice(0, 7)}-${String(daysInMonth(y, m)).padStart(2, '0')}`, inputmode: null });
  const exportError = h('p', { class: 'form-error', id: 'export-error', hidden: true, attrs: { role: 'alert' } });

  async function doExport(kind) {
    exportError.hidden = true;
    const entries = await run(() => repo.listEntries());
    const data = buildExport(from.input.value, to.input.value, entries);
    if (!data.ok) {
      exportError.textContent = EXPORT_MESSAGES[data.code]; // AC-13.1d / 13.1e: fajl se ne pravi
      exportError.hidden = false;
      return;
    }
    const file = kind === 'csv'
      ? { name: exportFileName(data, 'csv'), type: 'text/csv;charset=utf-8', data: toCsv(data) }
      : { name: exportFileName(data, 'xlsx'), type: XLSX_TYPE, data: toXlsx(data) };
    notify(DELIVERED[await deliverFile(file)]);
  }

  const exportCard = h('section', { class: 'card', attrs: { 'aria-labelledby': 'export-title' } },
    h('h2', { id: 'export-title', text: 'Export' }),
    h('p', { class: 'muted', text: 'Jedan red za svaki dan perioda i zbir za svaki mesec.' }),
    h('div', { class: 'row' }, from.wrap, to.wrap), exportError,
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'secondary', text: 'Izvezi CSV', on: { click: () => doExport('csv') } }),
      h('button', { type: 'button', class: 'primary', text: 'Izvezi XLSX', on: { click: () => doExport('xlsx') } })));

  // ---- Backup (REQ-14) ----
  async function doBackup() {
    const now = nowIso();
    const data = await run(() => repo.exportAll());
    const text = serializeBackup(createBackup(data, now));
    // Ime fajla po lokalnom datumu („danas“), ne po UTC-u: posle ponoći UTC je još prethodni dan
    notify(DELIVERED[await deliverFile({ name: backupFileName(today), type: 'application/json', data: text })]);
  }

  // ---- Restore (REQ-14) ----
  const restoreInput = h('input', { type: 'file', id: 'restore-file', accept: '.json,application/json', class: 'visually-hidden', tabIndex: -1, attrs: { 'aria-label': 'Backup fajl' } });
  const restoreResult = h('div', { id: 'restore-result', attrs: { 'aria-live': 'polite' } });

  restoreInput.addEventListener('change', async () => {
    const file = restoreInput.files?.[0];
    restoreInput.value = ''; // isti fajl se može izabrati ponovo
    restoreResult.replaceChildren();
    const read = await readTextFile(file);
    if (!read.ok) {
      if (read.code !== 'FILE_NONE') restoreResult.replaceChildren(h('p', { class: 'form-error', text: backupErrorText({ code: read.code }) }));
      return;
    }
    const parsed = parseBackup(read.text); // AC-14.2: provera pre bilo kakve izmene
    if (!parsed.ok) {
      restoreResult.replaceChildren(
        h('p', { class: 'form-error', attrs: { role: 'alert' }, text: 'Fajl nije učitan. Postojeći podaci nisu promenjeni.' }), // AC-14.4
        messageList('restore-errors', parsed.errors, backupErrorText, 'error-list'));
      return;
    }
    const s = parsed.summary;
    const yes = await confirmDialog({
      title: 'Zameni sve podatke?',
      body: [
        `Backup${s.createdAt ? ` od ${formatDate(s.createdAt.slice(0, 10))}` : ''}: ${plural(s.entries, 'unos', 'unosa', 'unosa')} `
          + `(rad ${s.work}, godišnji ${s.annual}, bolovanje ${s.sick})${s.from ? `, ${formatDate(s.from)} – ${formatDate(s.to)}` : ''}.`,
        'Svi postojeći unosi, cene i početna stanja godišnjeg biće zamenjeni podacima iz backup-a.',
      ],
      primary: 'Zameni',
      secondary: 'Otkaži',
      danger: true,
    });
    if (!yes) {
      notify('Ništa nije promenjeno.'); // TC-14.5
      return;
    }
    await run(() => repo.replaceAll(parsed.data)); // AC-14.3
    flash(`Podaci su vraćeni iz backup-a (${plural(s.entries, 'unos', 'unosa', 'unosa')}).`);
    navigate('#/');
  });

  const backupCard = h('section', { class: 'card', attrs: { 'aria-labelledby': 'backup-title' } },
    h('h2', { id: 'backup-title', text: 'Backup i vraćanje' }),
    h('p', { class: 'muted', text: 'Backup čuva sve unose i podešavanja u jedan JSON fajl. Sačuvaj ga van telefona (Fajlovi / iCloud).' }),
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'primary', text: 'Napravi backup', on: { click: doBackup } }),
      h('button', { type: 'button', class: 'secondary', text: 'Vrati iz backup-a…', on: { click: () => restoreInput.click() } })),
    restoreInput, restoreResult);

  // ---- Import CSV (REQ-16) ----
  const importInput = h('input', { type: 'file', id: 'import-file', accept: '.csv,text/csv', class: 'visually-hidden', tabIndex: -1, attrs: { 'aria-label': 'CSV fajl' } });
  const importResult = h('div', { id: 'import-result', attrs: { 'aria-live': 'polite' } });

  importInput.addEventListener('change', async () => {
    const file = importInput.files?.[0];
    importInput.value = '';
    importResult.replaceChildren();
    const read = await readTextFile(file);
    if (!read.ok) {
      if (read.code !== 'FILE_NONE') importResult.replaceChildren(h('p', { class: 'form-error', text: importErrorText({ code: read.code }) }));
      return;
    }
    const existing = await run(() => repo.listEntries());
    const parsed = parsePaycheck(read.text, existing);
    if (!parsed.ok) {
      importResult.replaceChildren( // AC-16.10: ništa nije uvezeno, svaka greška sa brojem reda
        h('p', { class: 'form-error', attrs: { role: 'alert' }, text: `Ništa nije uvezeno: ${plural(parsed.errors.length, 'greška', 'greške', 'grešaka')}.` }),
        messageList('import-errors', parsed.errors, importErrorText, 'error-list'));
      return;
    }
    const s = parsed.summary;
    const lines = [ // AC-16.11: pregled pre upisa
      `${plural(s.entries, 'unos', 'unosa', 'unosa')} rada, ${formatDate(s.from)} – ${formatDate(s.to)}.`,
      `Sati: ${formatHours(s.workMinutes)}, prekovremeno: ${formatHours(s.overtimeMinutes)}.`,
      `Zarada: ${formatRSD(s.para)}${s.incomplete ? ` (nepotpuno: ${plural(s.missingPriceDays, 'dan', 'dana', 'dana')} bez cene)` : ''}.`,
    ];
    if (s.warnings > 0) lines.push(`Upozorenja: ${s.warnings}.`);
    importResult.replaceChildren(
      h('div', { id: 'import-preview', class: 'preview' }, lines.map((t) => h('p', { text: t }))),
      parsed.warnings.length > 0 ? messageList('import-warnings', parsed.warnings, importWarningText, 'warning-list') : null);
    const yes = await confirmDialog({ title: 'Uvezi podatke?', body: [...lines, 'Postojeći podaci se ne menjaju.'], primary: 'Uvezi', secondary: 'Otkaži' });
    if (!yes) {
      importResult.replaceChildren();
      notify('Ništa nije uvezeno.'); // TC-16.23
      return;
    }
    const res = await run(() => repo.importEntries(parsed.drafts));
    if (!res.ok) {
      const errors = res.code === RepoError.IMPORT_CONFLICT ? res.errors : [];
      importResult.replaceChildren(
        h('p', { class: 'form-error', attrs: { role: 'alert' }, text: 'Ništa nije uvezeno: podaci su se u međuvremenu promenili.' }),
        messageList('import-errors', errors, importErrorText, 'error-list'));
      return;
    }
    flash(`Uvezeno: ${plural(res.count, 'unos', 'unosa', 'unosa')}.`);
    navigate(`#/mesec/${s.to.slice(0, 7)}`);
  });

  const importCard = h('section', { class: 'card', attrs: { 'aria-labelledby': 'import-title' } },
    h('h2', { id: 'import-title', text: 'Import iz stare aplikacije' }),
    h('p', { class: 'muted', text: 'CSV fajl iz aplikacije Paycheck. Uvozi se sve ili ništa; postojeći podaci se ne menjaju.' }),
    h('button', { type: 'button', class: 'secondary', text: 'Izaberi CSV fajl…', on: { click: () => importInput.click() } }),
    importInput, importResult);

  // Status trajnog čuvanja (T-16): uz backup, jer od njega zavisi koliko je backup važan
  const persistence = await requestPersistence();
  backupCard.insertBefore(h('p', { id: 'persistence', class: persistence === 'persisted' ? 'muted' : 'form-error', text: PERSISTENCE_TEXT[persistence] }), backupCard.children[2]);

  root.replaceChildren(h('h1', { class: 'screen-title', text: 'Podaci' }), exportCard, backupCard, importCard);
}
