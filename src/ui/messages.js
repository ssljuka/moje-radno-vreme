// Poruke za korisnika (srpski, latinica) po kodu greške iz core/storage sloja.
import { PriceError } from '../core/money.js';
import { BalanceError } from '../core/dashboard.js';
import { RepoError } from '../storage/repo.js';
import { ImportError, ImportWarning } from '../core/importCsv.js';
import { BackupError } from '../core/backup.js';
import { ExportError } from '../core/export.js';
import { RuleError } from '../core/rules.js';

const MESSAGES = {
  [PriceError.EMPTY]: 'Upiši cenu. Polje ne može biti prazno kad je cena već određena.',
  [PriceError.NEGATIVE]: 'Cena ne može biti negativna.',
  [PriceError.DECIMALS]: 'Najviše dve decimale (npr. 1250,50).',
  [PriceError.FORMAT]: 'Upiši broj, npr. 1250 ili 1250,50 (bez tačke za hiljade).',
  [PriceError.MAX]: 'Najveća cena je 1.000.000,00.',
  [BalanceError.EMPTY]: 'Upiši broj dana.',
  [BalanceError.FORMAT]: 'Upiši ceo broj dana (bez decimala i znaka).',
  [BalanceError.TOTAL_RANGE]: 'Ukupno može biti od 0 do 60 dana.',
  [BalanceError.USED_OVER_TOTAL]: 'Potrošeno pre aplikacije ne može biti veće od ukupnog broja dana.',
  [RepoError.INVALID_YEAR]: 'Godina mora biti od 2000 do 2099.',
};

export function messageFor(code) {
  return MESSAGES[code] ?? 'Neispravan unos.';
}

// Greške baze (T-08): puna memorija i zatvorena veza posle nadogradnje u drugoj kartici
export function storageErrorMessage(err) {
  if (err?.name === 'QuotaExceededError') return 'Memorija telefona je puna. Napravi backup i oslobodi prostor, pa pokušaj ponovo.';
  if (err?.name === 'InvalidStateError') return 'Aplikacija je ažurirana u drugoj kartici. Osveži stranicu.';
  return 'Greška pri čuvanju podataka. Pokušaj ponovo.';
}

// ---- T-15: import, backup, export ----

const IMPORT_MESSAGES = {
  [ImportError.EMPTY]: 'Fajl nema nijedan unos.',
  [ImportError.TOO_LARGE]: 'Fajl je prevelik.',
  [ImportError.HEADER]: 'Zaglavlje ne odgovara formatu stare aplikacije (Paycheck).',
  [ImportError.QUOTE]: 'Neispravni navodnici.',
  [ImportError.DATETIME]: 'Neispravan datum ili vreme (očekivano DD/MM/YYYY HH:MM).',
  [ImportError.DATE_RANGE]: 'Datum mora biti od 01.01.2000 do 31.12.2099.',
  [ImportError.DIFFERENT_DATES]: 'Početak i kraj nisu istog datuma.',
  [ImportError.END_NOT_AFTER_BEGIN]: 'Kraj nije posle početka.',
  [ImportError.OVERTIME_DATE]: 'Prekovremeno nije istog datuma.',
  [ImportError.OVERTIME_NOT_AFTER_END]: 'Kraj prekovremenog nije posle kraja smene.',
  [ImportError.AFTER_DATA]: 'Neočekivan red posle podataka.',
  [RuleError.WORK_IN_LEAVE]: 'Datum je u opsegu postojećeg godišnjeg ili bolovanja.',
  FILE_TOO_LARGE: 'Fajl je prevelik (najviše 10 MB).',
};

// Jedna greška importa -> „Red N: …“ (AC-16.10)
export function importErrorText(e) {
  let text;
  if (e.code === ImportError.COLUMNS) text = `Red ima ${e.count} kolona umesto 6.`;
  else if (e.code === ImportError.PRICE) text = `Neispravna cena u koloni „${e.column}“.`;
  else if (e.code === RuleError.WORK_OVERLAP) text = e.conflictLine ? `Preklapa se sa redom ${e.conflictLine}.` : 'Preklapa se sa postojećim unosom rada.';
  else text = IMPORT_MESSAGES[e.code] ?? 'Neispravan red.';
  return e.line ? `Red ${e.line}: ${text}` : text;
}

export function importWarningText(w) {
  if (w.code === ImportWarning.PRICE_BELOW_ONE) return `Red ${w.line}: cena ${w.value} je manja od 1,00 i uvezena je kao 0.`;
  return `Red ${w.line}: upozorenje.`;
}

const BACKUP_MESSAGES = {
  [BackupError.EMPTY]: 'Fajl je prazan.',
  [BackupError.TOO_LARGE]: 'Fajl je prevelik.',
  [BackupError.NOT_JSON]: 'Fajl nije backup (nije JSON).',
  [BackupError.FORMAT]: 'Fajl nije backup ove aplikacije.',
  [BackupError.PRICE]: 'Neispravne cene.',
  [BackupError.BALANCE]: 'Neispravno početno stanje godišnjeg.',
  [BackupError.ENTRY]: 'Neispravan unos.',
  [BackupError.DUPLICATE_ID]: 'Dupli unos.',
  [BackupError.INTERRUPT_PENDING]: 'Bolovanje preko godišnjeg koji nije prekinut.',
  [BalanceError.NEGATIVE_REMAINING]: 'Početno stanje godišnjeg je manje od upisanih dana.',
  FILE_TOO_LARGE: 'Fajl je prevelik (najviše 10 MB).',
};

// Putanja „data.entries[3]“ -> „unos br. 4“
const pathText = (path) => {
  const m = /^data\.entries\[(\d+)\]$/.exec(path ?? '');
  return m ? `unos br. ${Number(m[1]) + 1}` : '';
};

export function backupErrorText(e) {
  if (e.code === BackupError.VERSION) return `Nepoznata verzija backup-a (${e.version ?? '?'}). Ažuriraj aplikaciju.`;
  const base = BACKUP_MESSAGES[e.code] ?? 'Unosi u fajlu su u konfliktu.';
  const where = pathText(e.path);
  return where ? `${base} (${where})` : base;
}

export const EXPORT_MESSAGES = {
  [ExportError.NO_ENTRIES]: 'Nema unosa za izabrani period.',
  [ExportError.FROM_AFTER_TO]: 'Datum „od“ je posle datuma „do“.',
  [ExportError.DATE]: 'Datumi moraju biti od 01.01.2000 do 31.12.2099.',
};
