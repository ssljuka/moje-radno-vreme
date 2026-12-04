// Vreme smene: zidno vreme "HH:MM", korak 1 min, opseg 00:00–24:00 (REQ-03, D-14, P-03).
// Interval smene je poluotvoren [početak, kraj).

export const MINUTES_PER_DAY = 1440;

export const TimeError = Object.freeze({
  FORMAT: 'TIME_FORMAT', // nije tačno "HH:MM" (dve cifre, dvotačka, dve cifre)
  RANGE: 'TIME_RANGE', // sati > 24, minuti > 59 ili 24:xx osim 24:00
  START_IS_24: 'START_IS_24', // početak ne može biti 24:00
  END_NOT_AFTER_START: 'END_NOT_AFTER_START', // kraj mora biti strogo posle početka
});

// Samo ASCII cifre (\d u JS regex-u bez /u je [0-9])
const TIME_RE = /^(\d{2}):(\d{2})$/;

const fail = (code, field) => (field ? { ok: false, code, field } : { ok: false, code });

// "HH:MM" -> broj minuta od ponoći (0–1440)
export function parseTime(value) {
  if (typeof value !== 'string') return fail(TimeError.FORMAT);
  const m = TIME_RE.exec(value);
  if (!m) return fail(TimeError.FORMAT);
  const hours = Number(m[1]);
  const minutes = Number(m[2]);
  if (minutes > 59 || hours > 24 || (hours === 24 && minutes !== 0)) {
    return fail(TimeError.RANGE);
  }
  return { ok: true, minutes: hours * 60 + minutes };
}

// Validacija smene: početak 00:00–23:59, kraj 00:01–24:00, kraj > početak (AC-03.1, AC-03.2)
export function validateShift(start, end) {
  const s = parseTime(start);
  if (!s.ok) return fail(s.code, 'start');
  const e = parseTime(end);
  if (!e.ok) return fail(e.code, 'end');
  if (s.minutes === MINUTES_PER_DAY) return fail(TimeError.START_IS_24, 'start');
  if (e.minutes <= s.minutes) return fail(TimeError.END_NOT_AFTER_START, 'end');
  return { ok: true, start: s.minutes, end: e.minutes, duration: e.minutes - s.minutes };
}

// Broj minuta (0–1440) -> "HH:MM"; neispravan ulaz je programska greška
export function formatTime(minutes) {
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > MINUTES_PER_DAY) {
    throw new RangeError(`formatTime: neispravan broj minuta: ${minutes}`);
  }
  const h = String(Math.floor(minutes / 60)).padStart(2, '0');
  const m = String(minutes % 60).padStart(2, '0');
  return `${h}:${m}`;
}
