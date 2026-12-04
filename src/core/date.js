// Datumi kao ISO string "YYYY-MM-DD" (poređenje stringova = poređenje datuma).
// Aritmetika preko UTC-a: vremenska zona i promena sata ne utiču na rezultat (P-03).
// Dozvoljen opseg unosa: 2000-01-01 – 2099-12-31, uključujući budućnost (D-35).

export const MIN_YEAR = 2000;
export const MAX_YEAR = 2099;

export const DateError = Object.freeze({
  FORMAT: 'DATE_FORMAT', // nije "YYYY-MM-DD"
  INVALID: 'DATE_INVALID', // ne postoji u kalendaru (npr. 2026-02-30)
  OUT_OF_RANGE: 'DATE_OUT_OF_RANGE', // van 2000–2099
});

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year, month) {
  return [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

// Validacija korisničkog ili uvezenog datuma
export function parseIsoDate(value) {
  if (typeof value !== 'string') return { ok: false, code: DateError.FORMAT };
  const m = ISO_RE.exec(value);
  if (!m) return { ok: false, code: DateError.FORMAT };
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    return { ok: false, code: DateError.INVALID };
  }
  if (year < MIN_YEAR || year > MAX_YEAR) return { ok: false, code: DateError.OUT_OF_RANGE };
  return { ok: true, iso: value, year, month, day };
}

// Interno: ISO -> UTC ms; pomoćne funkcije očekuju već validiran datum
function toUtcMs(iso) {
  const m = ISO_RE.exec(iso);
  const year = m && Number(m[1]);
  const month = m && Number(m[2]);
  const day = m && Number(m[3]);
  if (!m || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new TypeError(`Neispravan ISO datum: ${iso}`);
  }
  return Date.UTC(year, month - 1, day);
}

function fromUtcMs(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

// Godina, mesec, dan -> ISO. Mesec/dan van opsega se prelivaju (npr. 31.04. -> 01.05.),
// što koristi računanje Vaskrsa. Godina mora imati 4 cifre (Date.UTC tumači 0–99 kao 1900–1999).
export function isoFromParts(year, month, day) {
  if (![year, month, day].every(Number.isInteger) || year < 1000 || year > 9999) {
    throw new TypeError(`isoFromParts: neispravni delovi datuma: ${year}-${month}-${day}`);
  }
  return fromUtcMs(Date.UTC(year, month - 1, day));
}

// Dodaje n dana (n može biti negativno). Rezultat može izaći iz opsega 2000–2099;
// opseg se proverava samo pri unosu (parseIsoDate).
export function addDays(iso, n) {
  if (!Number.isInteger(n)) throw new TypeError(`addDays: n mora biti ceo broj: ${n}`);
  return fromUtcMs(toUtcMs(iso) + n * MS_PER_DAY);
}

// ISO dan u nedelji: 1 = ponedeljak … 7 = nedelja (D-22)
export function dayOfWeek(iso) {
  const d = new Date(toUtcMs(iso)).getUTCDay(); // 0 = nedelja
  return d === 0 ? 7 : d;
}

// Broj dana od a do b (b − a)
export function daysBetween(a, b) {
  return Math.round((toUtcMs(b) - toUtcMs(a)) / MS_PER_DAY);
}
