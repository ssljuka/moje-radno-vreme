// Novac bez float-a (AC-09.6, D-28, D-32 – D-34).
// - cena: ceo broj PARA (1.250,50 RSD -> 125050)
// - tačan iznos: ceo broj JEDINICA = 1/6000 pare, pa su rad i odsustvo uvek celi brojevi:
//     rad      = minuti × cena[para] / 60          -> jedinice = minuti × cena × 100
//     odsustvo = 8h × cena[para] × procenat / 100  -> jedinice = 480 × cena × procenat
// - zaokruživanje half-up na pare tek pri prikazu ili na zbiru meseca (D-28)

export const UNITS_PER_PARA = 6000;
export const MAX_PRICE_PARA = 100_000_000; // 1.000.000,00 RSD (D-34)
const LEAVE_MINUTES = 480; // dan odsustva = 8h (D-17)

export const PriceError = Object.freeze({
  EMPTY: 'PRICE_EMPTY',
  NEGATIVE: 'PRICE_NEGATIVE',
  DECIMALS: 'PRICE_DECIMALS', // više od 2 decimale
  FORMAT: 'PRICE_FORMAT', // slova, separator hiljada, eksponent, vodeće nule …
  MAX: 'PRICE_MAX', // > 1.000.000,00
});

// Ceo deo bez vodećih nula (osim same 0), najviše 7 cifara; decimalni separator , ili . (D-33)
const PRICE_RE = /^(0|[1-9]\d{0,6})(?:[.,](\d+))?$/;

// Unos cene (string iz forme ili CSV-a) -> { ok, para } ili { ok: false, code }
export function parsePrice(value) {
  if (typeof value !== 'string') return { ok: false, code: PriceError.FORMAT };
  const text = value.trim();
  if (text === '') return { ok: false, code: PriceError.EMPTY };
  if (/^-\s*\d/.test(text)) return { ok: false, code: PriceError.NEGATIVE };
  const m = PRICE_RE.exec(text);
  if (!m) {
    // Ceo deo je predugačak (npr. 10000000) -> prekoračenje, ne format
    if (/^[1-9]\d{7,}(?:[.,]\d*)?$/.test(text)) return { ok: false, code: PriceError.MAX };
    return { ok: false, code: PriceError.FORMAT };
  }
  const decimals = m[2] ?? '';
  if (decimals.length > 2) return { ok: false, code: PriceError.DECIMALS };
  const para = Number(m[1]) * 100 + Number(decimals.padEnd(2, '0'));
  if (para > MAX_PRICE_PARA) return { ok: false, code: PriceError.MAX };
  return { ok: true, para };
}

function assertNonNegativeInt(name, v) {
  if (!Number.isSafeInteger(v) || v < 0) throw new RangeError(`${name} mora biti nenegativan ceo broj: ${v}`);
}

function checkedProduct(...factors) {
  const result = factors.reduce((a, b) => a * b, 1);
  if (!Number.isSafeInteger(result)) throw new RangeError(`Prekoračenje celobrojnog opsega: ${factors.join(' × ')}`);
  return result;
}

// Tačan iznos rada u jedinicama
export function workUnits(minutes, pricePara) {
  assertNonNegativeInt('minutes', minutes);
  assertNonNegativeInt('pricePara', pricePara);
  return checkedProduct(minutes, pricePara, 100);
}

// Tačan iznos jednog dana odsustva u jedinicama; procenat je ceo broj 0–100 (100 godišnji, 65 bolovanje)
export function leaveDayUnits(pricePara, percent) {
  assertNonNegativeInt('pricePara', pricePara);
  if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
    throw new RangeError(`percent mora biti ceo broj 0–100: ${percent}`);
  }
  return checkedProduct(LEAVE_MINUTES, pricePara, percent);
}

// Zbir tačnih iznosa (npr. svih dana meseca), uz proveru opsega
export function sumUnits(list) {
  let total = 0;
  for (const u of list) {
    assertNonNegativeInt('units', u);
    total += u;
    if (!Number.isSafeInteger(total)) throw new RangeError('Prekoračenje celobrojnog opsega u zbiru');
  }
  return total;
}

// Jedinice -> pare, half-up (iznosi nikad nisu negativni)
export function unitsToPara(units) {
  assertNonNegativeInt('units', units);
  return Math.floor((units + UNITS_PER_PARA / 2) / UNITS_PER_PARA);
}

// Pare -> "11.000,00" (tačka za hiljade, zarez za decimale, D-32)
export function formatPara(para) {
  assertNonNegativeInt('para', para);
  const whole = String(Math.floor(para / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const cents = String(para % 100).padStart(2, '0');
  return `${whole},${cents}`;
}

export function formatRSD(para) {
  return `${formatPara(para)} RSD`;
}
