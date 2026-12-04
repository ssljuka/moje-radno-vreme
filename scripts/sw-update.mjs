// Upisuje u src/sw.js spisak datoteka za keš i verziju (SHA-256 njihovog sadržaja).
// node scripts/sw-update.mjs          -> ažurira sw.js
// node scripts/sw-update.mjs --check  -> izlaz 1 ako sw.js nije ažuran (koristi ga i unit test)
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const SW = join(SRC, 'sw.js');
const SKIP = new Set(['sw.js']); // SW sam sebe ne kešira (browser ga proverava zasebno)

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

export function precacheList() {
  const files = walk(SRC)
    .map((p) => relative(SRC, p).split(sep).join('/'))
    .filter((p) => !SKIP.has(p) && !p.startsWith('.'))
    .sort();
  const hash = createHash('sha256');
  for (const f of files) hash.update(`${f}\n`).update(readFileSync(join(SRC, f)));
  // './' je stranica za navigaciju (index.html na adresi direktorijuma)
  return { version: hash.digest('hex').slice(0, 12), files: ['./', ...files] };
}

export function renderBlock({ version, files }) {
  return `// <precache>\nconst CACHE_VERSION = '${version}';\nconst PRECACHE = [\n${files.map((f) => `  '${f}',`).join('\n')}\n];\n// </precache>`;
}

const BLOCK_RE = /\/\/ <precache>[\s\S]*?\/\/ <\/precache>/;

export function swIsCurrent() {
  return readFileSync(SW, 'utf8').match(BLOCK_RE)?.[0] === renderBlock(precacheList());
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    if (!swIsCurrent()) {
      console.error('src/sw.js nije ažuran: pokreni `npm run sw:update`.');
      process.exit(1);
    }
    console.log('src/sw.js je ažuran.');
  } else {
    const text = readFileSync(SW, 'utf8');
    writeFileSync(SW, text.replace(BLOCK_RE, renderBlock(precacheList())));
    console.log(`src/sw.js: verzija ${precacheList().version}, ${precacheList().files.length} datoteka.`);
  }
}
