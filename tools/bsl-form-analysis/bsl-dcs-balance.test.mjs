// Balances by periods, tables with no columns, folders of fields: what 1C 8.3.27 gave on a made-up table of values.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openCode, run } from '../bslrun/api.mjs';

const REC = JSON.parse(fs.readFileSync(new URL('./bsl-dcs-balance.1c.json', import.meta.url), 'utf8'));
const opened = openCode(REC.code);
const parts = (text) => Object.fromEntries([...text.matchAll(/=== (\w\d)\n([\s\S]*?)(?=\n=== |\n*$)/g)].map((m) => [m[1], m[2].replace(/\n+$/, '')]));
const made = (method, key) => {
  let text;
  const r = run(opened, { method, args: { Ключ_: { $qfcTyped: 'string', value: key }, Схема_: { $qfcTyped: 'string', value: REC.schemes[key] } }, limits: { seconds: 60 }, view: (_, v) => { text = v.v; return ''; } });
  assert.equal(r.status, 'done', JSON.stringify(r).slice(0, 600));
  return parts(text);
};
const same = (ours, wanted, key) => { for (const [name, text] of Object.entries(wanted)) if (name[0] === key) assert.equal(ours[name], text, name); };

for (const key of Object.keys(REC.schemes)) test(`the sheet of the scheme «${key}» is that of 1C`, () => same(made('Лист', key), REC.sheet, key));
test('the tree of values has the same balances', () => same(made('Дерево', 'a'), REC.tree, 'a'));
