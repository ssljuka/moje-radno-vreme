// T-16: PWA — keš Service Worker-a, manifest, ikonice, CSP, relativne putanje (GitHub Pages podputanja),
// trajno čuvanje i ponuda nove verzije. Tehnike: statička provera (scan izvornog koda), EP (podrška API-ja),
// ST (instalacija → nova verzija → Osveži → reload), BVA (prva instalacija bez kontrolera).
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { precacheList, swIsCurrent } from '../../scripts/sw-update.mjs';
import { requestPersistence, registerServiceWorker, PERSISTENCE_TEXT } from '../../src/ui/pwa.js';

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const walk = (dir) => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));

describe('Service Worker keš (AC-15.1)', () => {
  it('src/sw.js je ažuran (inače: npm run sw:update)', () => {
    expect(swIsCurrent()).toBe(true);
  });

  it('keš sadrži stranicu i sve datoteke aplikacije, bez samog sw.js', () => {
    const { files } = precacheList();
    expect(files[0]).toBe('./');
    for (const f of ['index.html', 'main.js', 'styles.css', 'manifest.webmanifest', 'icons/apple-touch-icon.png', 'ui/app.js', 'core/calc.js', 'storage/repo.js']) {
      expect(files).toContain(f);
    }
    expect(files).not.toContain('sw.js');
    const all = walk(SRC).map((p) => p.slice(SRC.length)).filter((p) => p !== 'sw.js');
    expect(files.slice(1).sort()).toEqual(all.sort());
  });

  it('verzija se menja kad se promeni sadržaj (12 hex znakova)', () => {
    expect(precacheList().version).toMatch(/^[0-9a-f]{12}$/);
  });
});

describe('manifest i ikonice', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  const pngSize = (p) => {
    const b = readFileSync(join(SRC, p));
    expect(b.subarray(1, 4).toString()).toBe('PNG');
    return [b.readUInt32BE(16), b.readUInt32BE(20)];
  };

  it('osnovna polja; start_url i scope relativni (rad sa podputanje /moje-radno-vreme/)', () => {
    expect(manifest).toMatchObject({ name: 'Moje radno vreme', short_name: 'Radno vreme', start_url: './', scope: './', display: 'standalone', lang: 'sr-Latn' });
  });

  it('ikonice postoje i imaju navedene dimenzije; postoji maskable', () => {
    for (const icon of manifest.icons) {
      const [w, hgt] = icon.sizes.split('x').map(Number);
      expect(pngSize(icon.src)).toEqual([w, hgt]);
    }
    expect(manifest.icons.some((i) => i.purpose === 'maskable')).toBe(true);
    expect(pngSize('icons/apple-touch-icon.png')).toEqual([180, 180]);
  });
});

describe('index.html: CSP i putanje', () => {
  const html = read('index.html');

  it('CSP: samo isti sajt, bez inline skripti i eval-a, bez objekata i promene base-a', () => {
    const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1];
    expect(csp).toBeDefined();
    const d = Object.fromEntries(csp.split(';').map((x) => x.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
    expect(d['default-src']).toEqual(["'self'"]);
    expect(d['script-src']).toEqual(["'self'"]);
    expect(d['object-src']).toEqual(["'none'"]);
    expect(d['base-uri']).toEqual(["'none'"]);
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|https?:/);
  });

  it('nema inline skripti ni on*= atributa', () => {
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
    expect(html).not.toMatch(/\son[a-z]+=/i);
  });

  it('sve href / src adrese su relativne (./ ili #fragment)', () => {
    for (const [, url] of html.matchAll(/\b(?:href|src)="([^"]+)"/g)) expect(url).toMatch(/^(\.\/|#)/);
  });

  it('izvorni kod: importi i fetch samo relativno (bez „/…“ i spoljnih adresa)', () => {
    for (const file of walk(SRC).filter((p) => p.endsWith('.js'))) {
      const text = readFileSync(file, 'utf8');
      for (const [, spec] of text.matchAll(/(?:from\s+|import\()\s*['"]([^'"]+)['"]/g)) expect(spec, file).toMatch(/^\.\.?\//);
      expect(text, file).not.toMatch(/\bfetch\(\s*['"]https?:/);
      expect(text, file).not.toMatch(/\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML|\beval\(|new Function\(/); // stvarna upotreba, ne komentar
    }
  });
});

describe('requestPersistence', () => {
  const env = (storage) => ({ navigator: { storage } });

  it.each([
    ['EP nema storage API (http://)', undefined, 'unsupported'],
    ['EP već trajno', { persisted: async () => true, persist: async () => { throw new Error('ne sme'); } }, 'persisted'],
    ['EP odobreno', { persisted: async () => false, persist: async () => true }, 'persisted'],
    ['EP odbijeno', { persisted: async () => false, persist: async () => false }, 'denied'],
    ['EP greška', { persisted: async () => { throw new Error('x'); }, persist: async () => true }, 'denied'],
  ])('%s -> %s', async (_d, storage, out) => {
    expect(await requestPersistence(env(storage))).toBe(out);
  });

  it('svaki ishod ima tekst za korisnika', () => {
    expect(Object.keys(PERSISTENCE_TEXT).sort()).toEqual(['denied', 'persisted', 'unsupported']);
  });
});

// ---- registracija i ponuda nove verzije, uz minimalan lažni DOM ----
class FakeTarget {
  constructor() {
    this.listeners = {};
  }

  addEventListener(type, fn) {
    (this.listeners[type] ??= []).push(fn);
  }

  emit(type) {
    for (const fn of this.listeners[type] ?? []) fn({ type });
  }
}

class FakeEl extends FakeTarget {
  constructor(tag) {
    super();
    this.tag = tag;
    this.children = [];
    this.hidden = true;
    this.attrs = {};
    this.textContent = '';
  }

  setAttribute(k, v) {
    this.attrs[k] = v;
  }

  append(...c) {
    this.children.push(...c);
  }

  replaceChildren(...c) {
    this.children = c;
  }

  click() {
    this.emit('click');
  }
}

function setup({ secure = true, controller = true, active = controller, waiting = null } = {}) {
  globalThis.document = { createElement: (t) => new FakeEl(t), createTextNode: (t) => ({ text: t }) };
  globalThis.Node = FakeEl;
  const reg = new FakeTarget();
  reg.waiting = waiting;
  reg.active = active ? {} : null;
  const sw = new FakeTarget();
  sw.controller = controller ? {} : null;
  sw.register = async (url, opts) => {
    sw.registered = [url, opts];
    return reg;
  };
  const env = { isSecureContext: secure, navigator: { serviceWorker: sw }, location: { reload: () => { env.reloaded = (env.reloaded ?? 0) + 1; } } };
  const banner = new FakeEl('div');
  return { env, sw, reg, banner };
}

const worker = () => Object.assign(new FakeTarget(), { messages: [], postMessage(m) { this.messages.push(m); } });

afterEach(() => {
  delete globalThis.document;
  delete globalThis.Node;
});

describe('registerServiceWorker', () => {
  it('EP nema SW ili nije HTTPS -> ništa se ne registruje', async () => {
    expect(await registerServiceWorker({ banner: null, env: { navigator: {}, isSecureContext: true } })).toBeNull();
    const { env, sw, banner } = setup({ secure: false });
    expect(await registerServiceWorker({ banner, env })).toBeNull();
    expect(sw.registered).toBeUndefined();
  });

  it('registracija relativne adrese ./sw.js sa scope ./ (GitHub Pages podputanja)', async () => {
    const { env, sw, banner } = setup();
    await registerServiceWorker({ banner, env });
    expect(sw.registered).toEqual(['./sw.js', { scope: './' }]);
    expect(banner.hidden).toBe(true);
  });

  it('ST nova verzija čeka -> traka „Osveži“ -> SKIP_WAITING -> controllerchange -> jedan reload', async () => {
    const w = worker();
    const { env, sw, banner } = setup({ waiting: w });
    await registerServiceWorker({ banner, env });
    expect(banner.hidden).toBe(false);
    const button = banner.children.find((c) => c.tag === 'button');
    expect(button.textContent).toBe('Osveži');
    button.click();
    expect(w.messages).toEqual(['SKIP_WAITING']);
    sw.emit('controllerchange');
    sw.emit('controllerchange');
    expect(env.reloaded).toBe(1);
  });

  it('ST nova verzija instalirana dok aplikacija radi (updatefound -> installed) -> traka', async () => {
    const { env, reg, banner } = setup();
    await registerServiceWorker({ banner, env });
    const w = worker();
    reg.installing = w;
    reg.emit('updatefound');
    w.state = 'installing';
    w.emit('statechange');
    expect(banner.hidden).toBe(true);
    w.state = 'installed';
    w.emit('statechange');
    expect(banner.hidden).toBe(false);
  });

  it('BVA prva instalacija (nema kontrolera) -> bez trake; controllerchange bez „Osveži“ -> bez reload-a', async () => {
    const { env, sw, banner } = setup({ controller: false, waiting: worker() });
    await registerServiceWorker({ banner, env });
    expect(banner.hidden).toBe(true);
    sw.emit('controllerchange');
    expect(env.reloaded).toBeUndefined();
  });

  // Redosled zabeležen u WebKit-u pod opterećenjem: clients.claim() postavi controller pre nego što stranica
  // obradi stanje „installed“, a registracija još nema aktivnu verziju
  it('ST prva instalacija, controller postavljen pre obrade „installed“ -> bez trake', async () => {
    const { env, sw, reg, banner } = setup({ controller: false });
    await registerServiceWorker({ banner, env });
    const w = worker();
    reg.installing = w;
    reg.emit('updatefound');
    sw.controller = w;
    reg.waiting = w;
    w.state = 'installed';
    w.emit('statechange');
    expect(banner.hidden).toBe(true);
  });

  it('DT prva instalacija: pri registraciji već „waiting“ i controller, bez aktivne verzije -> bez trake', async () => {
    const w = worker();
    const { env, banner } = setup({ controller: true, active: false, waiting: w });
    await registerServiceWorker({ banner, env });
    expect(banner.hidden).toBe(true);
  });
});
