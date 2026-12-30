// The dictionary of the spelling check of names (identifier-spelling.mjs) in node: Windows' spell checker
// through win-spell.ps1. windowsSpell() -> spell(words) -> Map(word -> { known, suggest }), or null where
// there is none (not Windows, no dictionary of the language): the check then judges Latin lookalikes alone.
// A PowerShell start costs ~3 s, so the answers are kept in a file of the temporary folder: a known word
// for good, an unknown one for a day (a word the user adds to the dictionary is known by the next day, at
// once in the native hosts). Words go in batches of BATCH.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const BATCH = 1500;
const UNKNOWN_MS = 24 * 3600 * 1000;

export function windowsSpell({ lang = 'ru-RU', script = path.join(here, 'win-spell.ps1'), cacheFile = path.join(os.tmpdir(), 'bsl-win-spell-' + lang + '.json') } = {}) {
  if (process.platform !== 'win32') return null;
  let cache = null; // word -> [known 0/1, time, ...suggest]
  let broken = false;
  const load = () => {
    if (cache) return;
    try { cache = new Map(Object.entries(JSON.parse(fs.readFileSync(cacheFile, 'utf8')))); } catch { cache = new Map(); }
  };
  const fresh = (x) => x && (x[0] === 1 || Date.now() - x[1] < UNKNOWN_MS);
  return (words) => {
    if (broken) return null;
    load();
    const ask = [...new Set(words)].filter((w) => !fresh(cache.get(w)) && !/[\r\n]/.test(w));
    for (let i = 0; i < ask.length; i += BATCH) {
      const part = ask.slice(i, i + BATCH);
      const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Lang', lang],
        { input: part.join('\n') + '\n', encoding: 'utf8', windowsHide: true, timeout: 300000, maxBuffer: 64 * 1024 * 1024 });
      if (r.status !== 0 || r.error) { broken = true; return null; }
      const lines = r.stdout.split(/\r?\n/);
      part.forEach((w, k) => {
        const [mark, ...suggest] = (lines[k] || '').split('\t');
        if (mark === '+' || mark === '-') cache.set(w, [mark === '+' ? 1 : 0, Date.now(), ...suggest]);
      });
    }
    if (ask.length) {
      try { fs.writeFileSync(cacheFile + '.tmp', JSON.stringify(Object.fromEntries(cache))); fs.renameSync(cacheFile + '.tmp', cacheFile); } catch { /* answers kept for the process */ }
    }
    return new Map(words.filter((w) => cache.has(w)).map((w) => { const x = cache.get(w); return [w, { known: x[0] === 1, suggest: x.slice(2) }]; }));
  };
}
