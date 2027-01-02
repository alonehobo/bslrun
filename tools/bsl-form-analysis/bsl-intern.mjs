// ЗначениеВСтрокуВнутр and ЗначениеИзСтрокиВнутр of plain values, arrays, structures, maps,
// value tables and lists, as 1C 8.3.27 writes them (bsl-host.1c.json).
import { numberIn } from './bsl-builtins.mjs';
import { mapFields } from './bsl-map-order.mjs';

const INTERN = { array: '51e7a0d2-530b-11d4-b98a-008048da3034', struct: '4238019d-7e49-4fc9-91db-b6b951d5cf8e', map: '3d48feae-a9c6-4c5a-a099-9eb6477630c6',
  fixedArray: '4500381b-db30-4a10-9db4-990038032acf', fixedStruct: '3ee983d7-ace7-40f9-bb7e-2e916fcddd56', uuid: 'fc01b5df-97fe-449b-83d4-218a090e681e',
  binary: '87126200-3e98-44e0-b931-ccb1d7edc497', table: 'acf6192e-81ca-46ef-93a6-5a6968b78663', list: '4772b3b4-f4a3-49c0-a1a5-8cb5961511a3' };
const INTERN_LIST_ITEM = '1e512aab-1b41-4ef6-9375-f0137be9dd91';
const INTERN_TYPES = { 'строка': '9b6abf8b-0173-48e5-b0a0-83b21fcf63c5', 'число': 'b0be78f2-0ee6-4d31-a3bb-77dd32ba5bec', 'дата': 'aae38c48-a877-411c-a6d3-fbaa1f83c4bd', 'булево': '5d4125ad-f6e7-4313-be32-f71d0ab60915' };
const INTERN_PATTERN = { 'строка': 'S', 'число': 'N', 'дата': 'D', 'булево': 'B' };

// Nested lists as text: a list inside a list starts a line, so does the bracket after one.
function internText(list) {
  let out = '{';
  list.forEach((x, i) => { out += (i ? ',' : '') + (Array.isArray(x) ? '\n' + internText(x) : x); });
  return out + (Array.isArray(list[list.length - 1]) ? '\n' : '') + '}';
}
const internQuote = (s) => '"' + s.replace(/"/g, '""') + '"';

// The list of a value, or null when a part of it is not followed.
function internList(h, value) {
  const v = h.force(value);
  const all = (items) => { const out = items.map((x) => internList(h, x)); return out.includes(null) ? null : out; };
  switch (v.k) {
    case 'num': return ['"N"', h.numText(v)];
    case 'str': return ['"S"', internQuote(v.v)];
    case 'bool': return ['"B"', v.v ? '1' : '0'];
    case 'date': return ['"D"', v.v];
    case 'null': return ['"L"'];
    case 'undef': return v.mock || v.empty ? null : ['"U"'];
    case 'typedesc': {
      const types = h.a.typesOf(v).map((x) => INTERN_PATTERN[String(x).toLowerCase()]);
      return types.some((x) => !x) || /\(/.test(v.text || '') ? null : ['"#"', 'f5c65050-3bbb-11d5-b988-0050bae0a95d', ['"Pattern"', ...types.map((x) => ['"' + x + '"'])]];
    }
    case 'type': { const t = INTERN_TYPES[String(v.name).toLowerCase()]; return t ? ['"T"', t] : null; }
    case 'rec':
      if (v.uuid) return ['"#"', INTERN.uuid, v.uuid];
      if (v.bytes && !v.buffer) return ['"#"', INTERN.binary, ['1', ['#base64:' + h.base64(v.bytes)]]];
      return null;
    case 'array': {
      if (v.conds.some(Boolean) || v.openList || v.treeRows || v.ofItem || v.dcsItems) return null;
      if (v.valueTable) return internTable(h, v);
      if (v.valueList) return internValueList(h, v);
      if (v.tabular) return null;
      const items = all(v.items);
      return items && ['"#"', v.fixed ? INTERN.fixedArray : INTERN.array, [String(items.length), ...items]];
    }
    case 'struct': {
      if (v.open || v.columns || v.dcsType || v.ofData || v.listItem || (v.isMap && v.fixed)) return null;
      // The order 1C keeps the keys of a map in is its own.
      if (v.isMap && v.map.size > 1 && !v.map.orderKnown) return null;
      const pairs = [];
      for (const f of mapFields(v)) { const p = all([f.key && v.isMap ? f.key : h.str(f.name), f.value]); if (!p) return null; pairs.push(p); }
      return ['"#"', v.isMap ? INTERN.map : v.fixed ? INTERN.fixedStruct : INTERN.struct, [String(pairs.length), ...pairs]];
    }
    default: return null;
  }
}
function internTable(h, t) {
  const keys = [...t.columns.keys()];
  if (keys.includes('*')) return null;
  const heads = keys.map((c, i) => {
    const td = t.columnTypes && t.columnTypes.get(c);
    const types = td ? td.types.map((x) => INTERN_PATTERN[String(x).toLowerCase()]) : [];
    // Qualifiers of a type are not followed.
    if (types.some((x) => !x) || (td && /\(/.test(td.text || ''))) return null;
    return [String(i), internQuote((t.columnNames && t.columnNames.get(c)) || c), ['"Pattern"', ...types.map((x) => ['"' + x + '"'])], internQuote((t.columnTitles && t.columnTitles.get(c)) || ''), '0'];
  });
  if (heads.includes(null)) return null;
  const rows = [];
  for (const [i, row] of t.items.entries()) {
    const cells = keys.map((c) => { const f = row.map && row.map.get(c); return f ? h.force(f.value) : h.UNDEF; });
    if (cells.some((x, n) => x.k === 'undef' && t.columnTypes && t.columnTypes.get(keys[n]))) return null;
    while (cells.length && cells[cells.length - 1].k === 'undef') cells.pop();
    const lists = cells.map((x) => internList(h, x));
    if (lists.includes(null)) return null;
    rows.push(['2', String(i), String(lists.length), ...lists, '0']);
  }
  return ['"#"', INTERN.table, ['9', [String(heads.length), ...heads], ['2', String(heads.length), ...heads.flatMap((_, i) => [String(i), String(i)]), ['1', String(rows.length), ...rows], String(heads.length - 1), String(rows.length - 1)], ['0', '0']]];
}
function internValueList(h, v) {
  const items = v.items.map((x, i) => {
    const f = (k) => (x.map.get(k) ? h.force(x.map.get(k).value) : null);
    const value = internList(h, f('значение') || h.UNDEF), text = f('представление'), mark = f('пометка');
    if (!value || (text && text.k !== 'str') || (mark && mark.k !== 'bool' && mark.k !== 'undef')) return null;
    return [INTERN_LIST_ITEM, [internQuote(text ? text.v : ''), mark && mark.v ? '1' : '0', value, ['4', '0', ['0'], '""', '-1', '-1', '0', '0', '""'], String(i), '0', '""']];
  });
  if (items.includes(null)) return null;
  return ['"#"', INTERN.list, ['6', INTERN_LIST_ITEM, '0', '0', [String(items.length), ...items], ['"Pattern"'], '0', String(items.length - 1)]];
}
// ХранилищеЗначения as XML keeps it: 01 01, the length of the text in eight bytes, the text of
// ЗначениеВСтрокуВнутр in UTF-8 with its BOM. A compressed one is not written here (null).
export function storageBytes(h, rec) {
  const text = rec.stored && !rec.packed ? internString(h, h.force(rec.stored)) : null;
  if (text == null) return null;
  const body = new TextEncoder().encode('\uFEFF' + text.replace(/\r?\n/g, '\r\n')), out = new Uint8Array(10 + body.length);
  out[0] = 1; out[1] = 1;
  new DataView(out.buffer).setUint32(2, body.length, true);
  out.set(body, 10);
  return out;
}
// The value of such bytes; undefined — not read here.
export function storageValue(h, bytes) {
  if (bytes.length < 13 || bytes[0] !== 1 || bytes[1] !== 1) return undefined;
  return internValue(h, new TextDecoder().decode(bytes.subarray(10)).replace(/^\uFEFF/, ''));
}
export function internString(h, value) { const l = internList(h, value); return l && internText(l); }

// ---------- reading ----------
function internParse(s) {
  let i = 0;
  const ws = () => { while (/\s/.test(s[i] || '')) i++; };
  const item = () => {
    ws();
    if (s[i] === '{') {
      const out = [];
      i++;
      ws();
      if (s[i] === '}') { i++; return out; }
      for (;;) {
        const x = item();
        if (x === undefined) return undefined;
        out.push(x);
        ws();
        if (s[i] === ',') { i++; continue; }
        if (s[i] === '}') { i++; return out; }
        return undefined;
      }
    }
    if (s[i] === '"') {
      let j = i + 1, text = '';
      for (;; j++) { if (j >= s.length) return undefined; if (s[j] === '"') { if (s[j + 1] !== '"') break; j++; } text += s[j]; }
      i = j + 1;
      return { text };
    }
    const m = /^[^,{}"\s]+/.exec(s.slice(i, i + 5000000));
    if (!m) return undefined;
    i += m[0].length;
    return m[0];
  };
  const out = item();
  ws();
  return Array.isArray(out) && i === s.length ? out : undefined;
}
// The value; undefined — no such format (1C fails), null — not followed.
export function internValue(h, text) {
  const top = internParse(text);
  if (!top) return undefined;
  const value = (l) => {
    const kind = Array.isArray(l) && l[0] && l[0].text;
    switch (kind) {
      case 'N': return /^-?[\d.]+(e[-+]?\d+)?$/i.test(l[1]) ? numberIn(l[1]) : undefined;
      case 'S': return l[1] && l[1].text !== undefined ? h.str(l[1].text) : undefined;
      case 'B': return h.bool(l[1] === '1');
      case 'D': return /^\d{8,14}$/.test(l[1]) ? { k: 'date', v: l[1].padEnd(14, '0') } : undefined;
      case 'U': return h.UNDEF;
      case 'L': return { k: 'null' };
      case 'T': { const t = Object.entries(INTERN_TYPES).find(([, id]) => id === l[1]); return t ? { k: 'type', name: t[0][0].toUpperCase() + t[0].slice(1) } : null; }
      case '#': break;
      default: return undefined;
    }
    const id = String(l[1]).toLowerCase(), body = l[2];
    if (id === INTERN.uuid) return h.uuidOf(l[2]);
    if (id === INTERN.binary) return body && body[1] && /^#base64:/.test(body[1][0]) ? h.fromBase64(body[1][0].slice(8)) : null;
    const many = (list) => { const out = list.map(value); return out.some((x) => x === undefined) ? undefined : out.includes(null) ? null : out; };
    if (id === INTERN.array || id === INTERN.fixedArray) {
      const items = many(body.slice(1));
      if (!items) return items;
      return id === INTERN.array ? h.array(items) : Object.assign(h.array(items), { fixed: true });
    }
    if (id === INTERN.struct || id === INTERN.fixedStruct || id === INTERN.map) {
      const pairs = body.slice(1).map(many);
      if (pairs.some((x) => !x)) return pairs.includes(undefined) ? undefined : null;
      const s = h.structOf(pairs, id === INTERN.map);
      if (s && id === INTERN.fixedStruct) s.fixed = true;
      return s;
    }
    if (id === INTERN.table) {
      const heads = body[1].slice(1), rows = body[2].find((x, i) => i > 1 && Array.isArray(x));
      if (heads.some((c) => c[2].length > 1)) return null;
      const list = rows.slice(2).map((r) => many(r.slice(3, 3 + Number(r[2]))));
      return list.includes(null) || list.includes(undefined) ? null : h.table(heads.map((c) => [c[1].text, c[3].text]), list);
    }
    if (id === INTERN.list) {
      const items = body[4].slice(1).map((x) => [value(x[1][2]), x[1][0].text, x[1][1] === '1']);
      return items.some((x) => !x[0]) ? null : h.valueList(items);
    }
    return null;
  };
  return value(top);
}
