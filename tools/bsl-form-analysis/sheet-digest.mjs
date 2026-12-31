// A spreadsheet document in short, for the tests that compare one with what 1C put out: the looks of the cells, merges and widths.
import { parseXml } from './form-overlay.mjs';

const local = (n) => n.name.replace(/^.*:/, '');
const all = (n, name) => (n ? n.children.filter((c) => c.type === 'el' && local(c) === name) : []);
const one = (n, name) => all(n, name)[0];
const deep = (n) => (n ? n.children.map((c) => (c.type === 'text' ? c.value.trim() : local(c) === 'lang' ? '' : deep(c))).join('') : '');
const num = (n, name, other = 0) => (one(n, name) ? Number(deep(one(n, name))) : other);
const LOOK = { backColor: 'bg', textColor: 'fg', borderColor: 'line', horizontalAlignment: 'h', verticalAlignment: 'v', textPlacement: 'place', font: 'font', indent: 'indent' };

/** -> { looks: [text], rows: [[column, look], …] by rows, merges: [r,c,h,w], widths: by rows, the ones of the row above left out }. */
export function sheetDigest(xml) {
  const d = parseXml(xml.replace(/^\uFEFF/, '')).children.find((x) => x.type === 'el');
  const at = (n, name) => (n.attrs.find((x) => x[0] === name) || [])[1];
  const fonts = all(d, 'font').map((n) => [at(n, 'faceName') || at(n, 'ref'), at(n, 'height'), ...['bold', 'italic', 'underline'].filter((k) => at(n, k) === 'true')].filter(Boolean).join(' '));
  const formats = all(d, 'format').map((n) => Object.fromEntries(n.children.filter((c) => c.type === 'el').map((c) => [local(c), deep(c)])));
  const look = (i) => {
    const f = formats[i - 1] || {}, out = [];
    for (const [k, short] of Object.entries(LOOK)) {
      let v = k === 'font' && f.font !== undefined ? fonts[f.font] : f[k];
      if (v === undefined || (k === 'horizontalAlignment' && v === 'Auto') || (k === 'indent' && !Number(v))) continue;
      v = v.replace(/^d\d+p\d+:/, 'web:');
      out.push(short + '=' + (v[0] === '#' ? v.toUpperCase() : v));
    }
    return out.join('; ');
  };
  const columns = new Map(all(d, 'columns').map((s) => [deep(one(s, 'id')), all(s, 'columnsItem').map((i) => [num(i, 'index'), Number((formats[num(one(i, 'column'), 'formatIndex') - 1] || {}).width || 0)])]));
  const looks = [], rows = [], widths = [];
  let last;
  for (const item of all(d, 'rowsItem')) {
    const row = one(item, 'row'), cells = [], set = columns.get(deep(one(row, 'columnsID'))) || columns.get('') || [...columns.values()][0];
    let c = 0;
    for (const x of all(row, 'c')) {
      c = num(x, 'i', c);
      const text = look(num(one(x, 'c'), 'f')), id = looks.indexOf(text);
      cells.push([c++, id < 0 ? looks.push(text) - 1 : id]);
    }
    rows.push(cells);
    widths.push(set === last ? 0 : set);
    last = set;
  }
  return { looks, rows, widths, merges: all(d, 'merge').map((m) => ['r', 'c', 'h', 'w'].map((k) => num(m, k)).join(',')).sort() };
}
