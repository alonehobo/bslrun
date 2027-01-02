// Mocks laid one over another: the data of the system made once, the document of a case over them. Unlike the mocks of
// a case (code-run.mjs: a table given again replaces the table), the rows of a table are joined:
//   — an object (Ссылка): the fields given change, the others stay;
//   — the lines of a tabular section and the records of a recorder: all of that owner's are replaced;
//   — Константы: by constant; rows with neither key: added when there is no such row yet.
// The other sections are joined by key, the upper one wins. What was read of a base ($read) is what both have read.
// A file of answers of the base ({ filled }, mock-fill.mjs) is added to what is under it.
import { fillLayer } from './mock-fill.mjs';
import { canonRef, mockKey, unpackMocks } from './mocks.mjs';

const plainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const refOf = (v) => (typeof v === 'string' ? canonRef(v).toLowerCase() : JSON.stringify(v));
const field = (row, name) => Object.keys(row).find((k) => k.toLowerCase() === name);

// What the row is of: { own: the object itself } | { part: the owner of the line or of the record } | null.
function rowKey(row) {
  const ref = field(row, 'ссылка'), line = field(row, 'номерстроки'), recorder = field(row, 'регистратор');
  if (recorder && row[recorder] != null) return { part: refOf(row[recorder]) };
  if (ref && row[ref] != null) return line ? { part: refOf(row[ref]) } : { own: refOf(row[ref]) };
  return null;
}

function overFields(under, over) {
  const out = { ...under };
  for (const [k, v] of Object.entries(over)) out[field(out, k.toLowerCase()) ?? k] = v;
  return out;
}

function layerRows(name, under, over) {
  if (/^константы$|^constants$/i.test(name)) return [Object.assign({}, overFields(Object.assign({}, ...under), Object.assign({}, ...over)))];
  const replaced = new Set(), out = [], at = new Map(), seen = new Set();
  for (const row of over) { const k = plainObject(row) && rowKey(row); if (k && k.part) replaced.add(k.part); }
  for (const row of under) {
    const k = plainObject(row) ? rowKey(row) : null;
    if (k && k.part && replaced.has(k.part)) continue;
    if (k && k.own) at.set(k.own, out.length); else if (!k) seen.add(JSON.stringify(row));
    out.push(row);
  }
  for (const row of over) {
    const k = plainObject(row) ? rowKey(row) : null;
    if (k && k.own && at.has(k.own)) { out[at.get(k.own)] = overFields(out[at.get(k.own)], row); continue; }
    if (k && k.own) at.set(k.own, out.length);
    if (!k) { const text = JSON.stringify(row); if (seen.has(text)) continue; seen.add(text); }
    out.push(row);
  }
  return out;
}

function joinRead(a, b) {
  const out = {};
  for (const k of ['objects', 'names', 'rows']) if (a[k] || b[k]) out[k] = [...new Set([...(a[k] || []), ...(b[k] || [])])];
  const some = { ...(a.some || {}) };
  for (const [t, fields] of Object.entries(b.some || {})) some[t] = some[t] ? some[t].filter((f) => fields.includes(f)) : fields;
  return Object.keys(some).length ? { ...out, some } : out;
}
function layerTwo(under, over) {
  const out = { ...under };
  for (const [section, value] of Object.entries(over)) {
    const was = out[section];
    if (section === '$read' && was && value) { out[section] = joinRead(was, value); continue; }
    if (!plainObject(value) || !plainObject(was)) { out[section] = value; continue; }
    const merged = { ...was }, names = new Map(Object.keys(was).map((k) => [mockKey(k), k]));
    for (const [k, v] of Object.entries(value)) {
      const own = names.get(mockKey(k)) ?? k;
      merged[own] = section === 'tables' && Array.isArray(v) && Array.isArray(merged[own]) ? layerRows(own, merged[own], v) : v;
    }
    out[section] = merged;
  }
  return out;
}

/** One mocks object of several, each over those before it. */
export function layerMocks(list) {
  return list.filter((x) => x != null).reduce((under, over) => {
    if (!plainObject(over)) throw new Error('мок: ожидается объект JSON с разделами tables, values, options…');
    return Array.isArray(over.filled) ? fillLayer(under, over.filled) : layerTwo(unpackMocks(under), unpackMocks(over));
  }, {});
}
