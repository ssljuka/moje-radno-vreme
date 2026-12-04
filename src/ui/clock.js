// Jedini izvor „danas“ za UI (AC-17.11). Zidni datum telefona (P-03), ne UTC.
// Testovi ga zamenjuju preko globalThis.__MRV_TODAY__ = 'YYYY-MM-DD' (Playwright addInitScript).
export function todayIso(now = new Date()) {
  const override = globalThis.__MRV_TODAY__;
  if (typeof override === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(override)) return override;
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// ISO trenutak za backup (createdAt)
export function nowIso(now = new Date()) {
  return now.toISOString();
}
