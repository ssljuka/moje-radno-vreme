// Ekran Podešavanja (REQ-01, REQ-17 početno stanje): cene po satu i godišnji odmor po godini.
import { h } from './dom.js';
import { field, confirmDialog } from './components.js';
import { parsePrice, formatRSD } from '../core/money.js';
import { annualSummary, BalanceError } from '../core/dashboard.js';
import { messageFor } from './messages.js';

const PRICE_FIELDS = [
  { key: 'regular', label: 'Redovni sat' },
  { key: 'overtime', label: 'Prekovremeni sat' },
  { key: 'weekend', label: 'Sat vikendom / praznikom' },
];
const PRICE_LABEL_GEN = { regular: 'redovnog sata', overtime: 'prekovremenog sata', weekend: 'sata vikendom / praznikom' };

// Pare -> tekst za polje: bez separatora hiljada, da bi se mogao ponovo snimiti (D-33)
export const paraToInput = (para) => (para === null ? '' : `${Math.floor(para / 100)},${String(para % 100).padStart(2, '0')}`);
const savedText = (para) => (para === null ? 'nije određeno' : formatRSD(para));

export async function renderSettings(root, ctx) {
  const { repo, today, notify, run } = ctx;
  const [prices, balances, entries] = await run(() => Promise.all([repo.getPrices(), repo.getBalances(), repo.listEntries()]));

  // ---- Cene ----
  const priceFields = PRICE_FIELDS.map((f) => ({
    ...f,
    ...field({ id: `price-${f.key}`, label: `${f.label} (RSD)`, value: paraToInput(prices[f.key]), hint: `Sačuvano: ${savedText(prices[f.key])}` }),
  }));

  async function savePrices(event) {
    event.preventDefault();
    const current = await run(() => repo.getPrices());
    const next = {};
    let valid = true;
    for (const f of priceFields) {
      const text = f.input.value.trim();
      if (text === '' && current[f.key] === null) {
        next[f.key] = null; // ostaje „nije određeno“ (AC-01.4)
        f.setError(null);
        continue;
      }
      const p = parsePrice(text);
      if (!p.ok) {
        f.setError(messageFor(p.code));
        valid = false;
      } else {
        next[f.key] = p.para;
        f.setError(null);
      }
    }
    if (!valid) {
      priceFields.find((f) => f.input.getAttribute('aria-invalid') === 'true')?.input.focus();
      return; // sačuvano ostaje nepromenjeno (AC-01.2)
    }
    const res = await run(() => repo.setPrices(next));
    for (const f of priceFields) {
      f.input.value = paraToInput(res.prices[f.key]);
      f.setHint(`Sačuvano: ${savedText(res.prices[f.key])}`);
    }
    notify('Cene su sačuvane.');

    // AC-01.5: ponudi dodelu cena unosima kojima nedostaju
    const missing = Object.entries(res.missing).filter(([, n]) => n > 0);
    if (missing.length > 0) {
      const yes = await confirmDialog({
        title: 'Unosi bez cene',
        body: [
          ...missing.map(([k, n]) => `Cena ${PRICE_LABEL_GEN[k]} nedostaje u ${n} ${n === 1 ? 'unosu' : 'unosa'}.`),
          'Dodeli upisuje sačuvane cene samo tamo gde nedostaju. Postojeće cene se ne menjaju.',
        ],
        primary: 'Dodeli',
        secondary: 'Ne sada',
      });
      if (yes) {
        const r = await run(() => repo.assignMissingPrices());
        notify(`Cene su dodeljene za ${r.updated} ${r.updated === 1 ? 'unos' : 'unosa'}.`);
      }
    }
  }

  const pricesForm = h('form', { class: 'card', attrs: { novalidate: true, 'aria-labelledby': 'prices-title' }, on: { submit: savePrices } },
    h('h2', { id: 'prices-title', text: 'Cene po satu' }),
    h('p', { class: 'muted', text: 'Promena cene važi za nove unose. Postojeći unosi zadržavaju svoje cene.' }),
    ...priceFields.map((f) => f.wrap),
    h('button', { type: 'submit', class: 'primary', text: 'Sačuvaj cene' }),
  );

  // ---- Godišnji odmor po godini ----
  const year = field({ id: 'balance-year', label: 'Godina', value: today.slice(0, 4), inputmode: 'numeric' });
  const total = field({ id: 'balance-total', label: 'Ukupno dana godišnjeg', inputmode: 'numeric' });
  const usedBefore = field({ id: 'balance-used', label: 'Potrošeno pre aplikacije', inputmode: 'numeric', hint: 'Dani koji nisu upisani kao unos godišnjeg.' });
  const list = h('ul', { class: 'balance-list', id: 'balance-list' });
  let saved = balances;

  function fillYear() {
    const b = saved[Number(year.input.value.trim())];
    total.input.value = b ? String(b.total) : '';
    usedBefore.input.value = b ? String(b.usedBefore) : '';
  }

  function renderList(allEntries) {
    list.replaceChildren(...Object.keys(saved).map(Number).sort((a, b) => b - a).map((y) => {
      const s = annualSummary(y, saved[y], allEntries, today);
      return h('li', { attrs: { 'data-year': y } },
        h('strong', { text: `${y}: ` }),
        `ukupno ${s.total}, potrošeno pre ${s.usedBefore}, upisano ${s.used}, preostalo ${s.remaining}`);
    }));
    if (list.children.length === 0) list.append(h('li', { class: 'muted', text: 'Nijedna godina nije podešena.' }));
  }

  async function saveBalance(event) {
    event.preventDefault();
    [year, total, usedBefore].forEach((f) => f.setError(null));
    const y = year.input.value.trim();
    if (!/^\d{4}$/.test(y)) {
      year.setError(messageFor('INVALID_YEAR'));
      year.input.focus();
      return;
    }
    const res = await run(() => repo.setBalance(Number(y), total.input.value, usedBefore.input.value));
    if (!res.ok) {
      if (res.code === 'INVALID_YEAR') year.setError(messageFor(res.code));
      else if (res.code === BalanceError.NEGATIVE_REMAINING) {
        total.setError(`Za ${y}. je već upisano ${res.used} dana godišnjeg. Ukupno minus potrošeno pre mora biti najmanje ${res.used}.`);
      } else if (res.field === 'usedBefore') usedBefore.setError(messageFor(res.code));
      else total.setError(messageFor(res.code));
      return;
    }
    saved = await run(() => repo.getBalances());
    renderList(await run(() => repo.listEntries()));
    notify(`Godišnji za ${y}. je sačuvan.`);
  }

  year.input.addEventListener('change', fillYear);
  fillYear();
  renderList(entries);

  const balanceForm = h('form', { class: 'card', attrs: { novalidate: true, 'aria-labelledby': 'balance-title' }, on: { submit: saveBalance } },
    h('h2', { id: 'balance-title', text: 'Godišnji odmor' }),
    year.wrap, total.wrap, usedBefore.wrap,
    h('button', { type: 'submit', class: 'primary', text: 'Sačuvaj godišnji' }),
    list,
  );

  root.replaceChildren(h('h1', { class: 'screen-title', text: 'Podešavanja' }), pricesForm, balanceForm);
}
