// Fajlovi: predaja korisniku (iOS share sheet ili preuzimanje) i čitanje izabranog fajla.

export const MAX_FILE_BYTES = 10 * 1024 * 1024; // isto ograničenje kao za backup (10 MB)

// AC-13.2: na iPhone-u Web Share API sa fajlom otvara share sheet („Sačuvaj u Fajlove“, AirDrop, mejl).
// Gde ga nema (desktop), fajl se preuzima preko privremenog linka.
// Rezultat: 'shared' | 'downloaded' | 'cancelled'
export async function deliverFile({ name, type, data }, env = globalThis) {
  const file = new File([data], name, { type });
  const nav = env.navigator;
  if (typeof nav?.canShare === 'function' && typeof nav.share === 'function' && nav.canShare({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: name });
      return 'shared';
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancelled'; // korisnik je zatvorio share sheet
      // NotAllowedError i sl.: pređi na preuzimanje
    }
  }
  const url = env.URL.createObjectURL(file);
  const a = env.document.createElement('a');
  a.href = url;
  a.download = name;
  a.hidden = true;
  env.document.body.append(a);
  a.click();
  a.remove();
  env.setTimeout(() => env.URL.revokeObjectURL(url), 60_000);
  return 'downloaded';
}

// Izabrani fajl -> tekst (UTF-8). Prevelik fajl se odbija pre čitanja.
export async function readTextFile(file) {
  if (!file) return { ok: false, code: 'FILE_NONE' };
  if (file.size > MAX_FILE_BYTES) return { ok: false, code: 'FILE_TOO_LARGE' };
  return { ok: true, text: await file.text() };
}
