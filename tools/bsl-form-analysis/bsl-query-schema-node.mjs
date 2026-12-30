// In node: the query builder's parser (web/query-builder-core.js, a plain script
// declaring BslQueryBuilderCore) as globalThis.BslQueryBuilderCore for СхемаЗапроса
// (bsl-query-schema.mjs). The browser bundle leaves this module out: a page has
// the script, the worker imports it (browser-api.mjs workerMain).
import fs from 'node:fs';

if (!globalThis.BslQueryBuilderCore) {
  try {
    const file = new URL('../../web/query-builder-core.js', import.meta.url);
    const text = fs.readFileSync(file, 'utf8');
    globalThis.BslQueryBuilderCore = new Function(text + '\nreturn BslQueryBuilderCore;')();
  } catch { /* without it a schema stays unknown */ }
}
