// УдалитьОбласть and ВставитьОбласть of a spreadsheet document: what goes with the rows, the columns (each row is of one of
// the sets a document has) and the cells — merges, names, pictures — as 1C 8.3.27 left a made-up template
// (bsl-tabdoc-draw.test.mjs). Shifts: v, h or '' — in place: only what the area holds goes.
import { hostRaw, hRaw, hSet, hKnown } from './bsl-host.mjs';
import { lookRow } from './bsl-tabdoc-look.mjs';
import { drawList } from './bsl-tabdoc-draw.mjs';

const EDIT_KEY = /^(?:c:|mr:|lr:)/;
// The document as rows { cells: Map(column -> cell), look } (1-based), merges, names and pictures.
function editModel(doc) {
  const m = { h: hKnown(doc, 'h'), w: hKnown(doc, 'w'), rows: [], merges: [], names: hRaw(doc, 'names'), drawn: drawList(doc).slice(), wide: false };
  const row = (r) => (m.rows[r] ||= { cells: new Map(), look: null });
  for (let r = 1; r <= m.h; r++) row(r);
  for (const [k, x] of doc.state) {
    if (!EDIT_KEY.test(k)) continue;
    const [kind, r, c] = k.split(':'), at = row(Number(r));
    if (kind === 'c') at.cells.set(Number(c), x); else if (kind === 'lr') { at.look = x.v; m.wide = true; }
    else for (const [c1, c2, up, n] of x.v) if (!up) m.merges.push({ r: Number(r), c: c1, h: n, w: c2 - c1 + 1 });
  }
  // Those of whole columns are only in the look.
  m.rows.forEach((x, r) => { if (x.look) for (const [c, q] of x.look.cells) if ((q.rs > 1 || q.cs > 1) && !m.merges.some((y) => y.r === r && y.c === c)) m.merges.push({ r, c, h: q.rs || 1, w: q.cs || 1 }); });
  return m;
}
function editSave(h, doc, m) {
  for (const k of [...doc.state.keys()]) if (EDIT_KEY.test(k)) h.jdelete(doc.state, k);
  const merges = m.merges.filter((x) => x.h > 0 && x.w > 0 && (x.h > 1 || x.w > 1)), joined = [];
  let wide = 0;
  for (const x of merges) for (let i = 0; i < x.h; i++) (joined[x.r + i] ||= []).push([x.c, x.c + x.w - 1, i, x.h]);
  m.rows.forEach((row, r) => {
    for (const [c, cell] of row.cells) { hSet(h, doc, 'c:' + r + ':' + c, cell); wide = Math.max(wide, c); }
    if (!row.look) return;
    const cells = new Map([...row.look.cells].map(([c, { rs, cs, ...x }]) => [c, x]));
    for (const x of merges) if (x.r === r) cells.set(x.c, { ...cells.get(x.c), rs: x.h, cs: x.w });
    wide = Math.max(wide, row.look.cols.length - 1);
    hSet(h, doc, 'lr:' + r, hostRaw({ ...row.look, cells }));
  });
  joined.forEach((list, r) => hSet(h, doc, 'mr:' + r, hostRaw(list)));
  hSet(h, doc, 'h', { k: 'num', v: m.h });
  hSet(h, doc, 'w', { k: 'num', v: m.w === null ? wide : m.w });
  hSet(h, doc, 'names', hostRaw(m.names));
  hSet(h, doc, 'dr', hostRaw(m.drawn));
  hSet(h, doc, 'last', hostRaw(null));
  return true;
}
// A merge that is cut is no more, and the cells it covered are empty.
function editBreak(m, x) {
  for (let r = x.r; r < x.r + x.h; r++) { const row = m.rows[r]; if (row) { const own = (map) => new Map([...map].filter(([c]) => c < x.c || c >= x.c + x.w || (r === x.r && c === x.c))); m.rows[r] = { cells: own(row.cells), look: row.look && { ...row.look, cells: own(row.look.cells) } }; } }
  return [];
}
// A row past the last one is of the set the document itself has.
const editBlank = (doc, m, r) => { if (!m.wide) return { cells: new Map(), look: null }; const own = m.rows.find((x) => x && x.look && !x.look.id); return { cells: new Map(), look: { ...lookRow(doc, r), ...(own ? { id: own.look.id, cols: own.look.cols } : {}) } }; };
const setOfRow = (row) => (row && row.look && row.look.id) || '';
// The last of the rows from r on that are of its set of columns.
function editBand(m, r) { let last = r; while (last < m.h && setOfRow(m.rows[last + 1]) === setOfRow(m.rows[r])) last++; return last; }
// The cells of c1..c2 in the rows from..last take what is n rows below (n < 0 — above) them; nothing comes from outside.
function editColumn(m, from, last, c1, c2, n) {
  const was = m.rows.slice(), swap = (own, given) => new Map([...[...own].filter(([c]) => c < c1 || c > c2), ...[...given].filter(([c]) => c >= c1 && c <= c2)]);
  for (let r = from; r <= last; r++) {
    const row = was[r], src = r + n >= from && r + n <= last ? was[r + n] : null;
    if (row) m.rows[r] = { cells: swap(row.cells, src ? src.cells : []), look: row.look && { ...row.look, cells: swap(row.look.cells, src && src.look ? src.look.cells : []) } };
  }
}
// What is left of a stretch (1-based ends, 0 — unbounded) when a..b go: null — nothing.
function editCut(from, to, a, b) {
  if (!from) return [from, to];
  const n = b - a + 1, lost = Math.max(0, Math.min(to, b) - Math.max(from, a) + 1);
  if (lost === to - from + 1) return null;
  const start = from > b ? from - n : from >= a ? a : from;
  return [start, start + to - from - lost];
}
// The same when n of them come before the place at.
const editPush = (from, to, at, n) => (!from ? [from, to] : [from >= at ? from + n : from, to >= at ? to + n : to]);
const mapKeys = (map, f) => new Map([...map].map(([c, x]) => [f(c), x]).filter(([c]) => c));
// The ends of a picture: 0-based cells; one in what goes comes to the edge before it.
const endCut = (r, off, a, b) => (r > b - 1 ? [r - (b - a + 1), off] : r >= a - 1 ? [a - 1, 0] : [r, off]);
const inside = (x, a, set, m) => {
  const rows = !a.r1 || (x.r1 >= a.r1 - 1 && (x.r2 < a.r2 || (x.r2 === a.r2 && !x.o2))), cols = !a.c1 || (x.c1 >= a.c1 - 1 && (x.c2 < a.c2 || (x.c2 === a.c2 && !x.p2)));
  return rows && cols && (a.r1 || !a.c1 || setOfRow(m.rows[x.r1 + 1]) === set);
};
const nameOver = (x, a) => (!a.r1 || (x.r1 && x.r1 >= a.r1 && x.r2 <= a.r2)) && (!a.c1 || (x.c1 && x.c1 >= a.c1 && x.c2 <= a.c2));
const meets = (x, r1, r2, c1, c2) => x.r <= r2 && x.r + x.h - 1 >= r1 && x.c <= c2 && x.c + x.w - 1 >= c1;

/** УдалитьОбласть; false — not followed. a — { r1, r2, c1, c2, set }, zeros — every one. */
export function editDelete(h, doc, a, shift) {
  const m = editModel(doc), set = a.set || '';
  const whole = !a.r1 || !a.c1, cols = whole && !!a.c1;
  if (!a.r1 && !a.c1) return false;
  // Without the look the sets of columns are not known.
  if (cols && !m.wide && h.a.options.look !== true && [...doc.state.keys()].length && a.set) return false;
  const ours = (r) => (a.r1 ? r >= a.r1 && r <= a.r2 : setOfRow(m.rows[r]) === set);
  m.drawn = m.drawn.filter((x) => !inside(x, a, set, m));
  if (!shift) {
    m.rows.forEach((row, r) => {
      if (!ours(r)) return;
      const gone = (c) => !a.c1 || (c >= a.c1 && c <= a.c2), look = row.look;
      m.rows[r] = { cells: new Map([...row.cells].filter(([c]) => !gone(c))), look: !look ? null : { ...look, ...(a.c1 ? {} : { h: null, max: 0 }), cells: new Map([...look.cells].filter(([c]) => !gone(c))), cols: cols ? look.cols.map((w, c) => (gone(c) ? 63 : w)) : look.cols } };
    });
    return editSave(h, doc, m);
  }
  if (!cols && whole) {
    const n = a.r2 - a.r1 + 1;
    m.rows.splice(a.r1, n);
    m.h = Math.max(0, m.h - Math.max(0, Math.min(a.r2, m.h) - a.r1 + 1));
    m.merges = m.merges.flatMap((x) => { const at = editCut(x.r, x.r + x.h - 1, a.r1, a.r2); return at ? [{ ...x, r: at[0], h: at[1] - at[0] + 1 }] : []; });
    m.names = m.names.flatMap((x) => { const at = editCut(x.r1, x.r2, a.r1, a.r2); return at ? [{ ...x, r1: at[0], r2: at[1] }] : []; });
    m.drawn = m.drawn.map((x) => { const [r1, o1] = endCut(x.r1, x.o1, a.r1, a.r2), [r2, o2] = endCut(x.r2, x.o2, a.r1, a.r2); return { ...x, r1, o1, r2, o2 }; });
    const folds = hRaw(doc, 'folds');
    if (folds) hSet(h, doc, 'folds', hostRaw({ ...folds, rows: folds.rows.flatMap(([x, y, side]) => { const at = editCut(x + 1, y + 1, a.r1, a.r2); return at ? [[at[0] - 1, at[1] - 1, side]] : []; }) }));
    return editSave(h, doc, m);
  }
  if (cols || shift === 'h') {
    const at = (c) => (c > a.c2 ? c - (a.c2 - a.c1 + 1) : c >= a.c1 ? 0 : c);
    m.merges = m.merges.flatMap((x) => {
      let all = true, any = false;
      for (let i = 0; i < x.h; i++) if (ours(x.r + i)) any = true; else all = false;
      if (!any || x.c + x.w - 1 < a.c1) return [x];
      const left = all && (cols || x.c > a.c2) && editCut(x.c, x.c + x.w - 1, a.c1, a.c2);
      return left ? [{ ...x, c: left[0], w: left[1] - left[0] + 1 }] : left === null ? [] : editBreak(m, x);
    });
    m.rows.forEach((row, r) => { if (ours(r)) m.rows[r] = { cells: mapKeys(row.cells, at), look: row.look && { ...row.look, cells: mapKeys(row.look.cells, at), cols: cols ? Array.from(row.look.cols).filter((w, c) => c < a.c1 || c > a.c2) : row.look.cols } }; });
    m.names = m.names.flatMap((x) => {
      if (!x.c1 || (a.r1 ? !x.r1 || x.r1 < a.r1 || x.r2 > a.r2 : (x.set || '') !== set)) return [x];
      const left = editCut(x.c1, x.c2, a.c1, a.c2); return left ? [{ ...x, c1: left[0], c2: left[1] }] : [];
    });
    // Whole columns move the pictures of every row, whatever set it is of.
    m.drawn = m.drawn.map((x) => { if (a.r1 && (x.r1 < a.r1 - 1 || x.r2 > a.r2 - 1)) return x; if (x.c1 >= a.c1 - 1 && x.c2 < a.c2) return x; const [c1, p1] = endCut(x.c1, x.p1, a.c1, a.c2), [c2, p2] = endCut(x.c2, x.p2, a.c1, a.c2); return { ...x, c1, p1, c2, p2 }; });
    if (cols) m.w = null;
    return editSave(h, doc, m);
  }
  // Cells, those under them come up — as far as the rows are of the same set of columns.
  const n = a.r2 - a.r1 + 1, last = editBand(m, a.r1), within = (x) => x.c >= a.c1 && x.c + x.w - 1 <= a.c2;
  m.merges = m.merges.flatMap((x) => (x.r + x.h - 1 < a.r1 || x.r > last ? [x] : within(x) ? (x.r > a.r2 ? [{ ...x, r: x.r - n }] : x.r >= a.r1 && x.r + x.h - 1 <= a.r2 ? [] : editBreak(m, x)) : x.r <= a.r2 || meets(x, a.r1, last, a.c1, a.c2) ? editBreak(m, x) : [x]));
  editColumn(m, a.r1, last, a.c1, a.c2, n);
  m.names = m.names.flatMap((x) => { if (!x.r1 || !x.c1 || x.c1 < a.c1 || x.c2 > a.c2 || x.r1 > last) return [x]; const left = editCut(x.r1, x.r2, a.r1, a.r2); return left ? [{ ...x, r1: left[0], r2: left[1] }] : []; });
  m.drawn = m.drawn.map((x) => { if (x.c1 < a.c1 - 1 || x.c2 > a.c2 - 1 || x.r1 >= last) return x; const [r1, o1] = endCut(x.r1, x.o1, a.r1, a.r2), [r2, o2] = endCut(x.r2, x.o2, a.r1, a.r2); return { ...x, r1, o1, r2, o2 }; });
  return editSave(h, doc, m);
}

/** ВставитьОбласть: an area of this or another document at the first cell of another; false — not followed. */
export function editInsert(h, doc, a, from, to, shift, withNames) {
  const m = editModel(doc), s = from === doc ? editModel(doc) : editModel(from), set = a.set || '', rows = !a.c1, cols = !a.r1;
  if ((rows && cols) || (rows ? !to.r1 : cols ? !to.c1 : !to.r1 || !to.c1) ) return false;
  const nr = cols ? 0 : a.r2 - a.r1 + 1, nc = rows ? 0 : a.c2 - a.c1 + 1, dr = cols ? 0 : to.r1 - a.r1, dc = rows ? 0 : to.c1 - a.c1, into = to.set || '';
  const ours = (r) => setOfRow(m.rows[r]) === into, theirs = (r) => (cols ? setOfRow(s.rows[r]) === set : r >= a.r1 && r <= a.r2);
  if (shift && rows) {
    for (let r = m.rows.length; r < to.r1; r++) m.rows[r] = editBlank(doc, m, r);
    m.merges = m.merges.flatMap((x) => (x.r >= to.r1 ? [{ ...x, r: x.r + nr }] : x.r + x.h - 1 < to.r1 ? [x] : editBreak(m, x)));
    m.rows.splice(to.r1, 0, ...Array.from({ length: nr }, () => ({ cells: new Map(), look: null })));
    m.h = Math.max(m.h + nr, to.r1 + nr - 1);
    
    m.names = m.names.map((x) => { const [r1, r2] = editPush(x.r1, x.r2, to.r1, nr); return { ...x, r1, r2 }; });
    m.drawn = m.drawn.map((x) => ({ ...x, r1: x.r1 >= to.r1 - 1 ? x.r1 + nr : x.r1, r2: x.r2 >= to.r1 - 1 ? x.r2 + nr : x.r2 }));
    const folds = hRaw(doc, 'folds');
    if (folds) hSet(h, doc, 'folds', hostRaw({ ...folds, rows: folds.rows.map(([x, y, side]) => { const [p, q] = editPush(x + 1, y + 1, to.r1, nr); return [p - 1, q - 1, side]; }) }));
  } else if (shift === 'v' && !cols) {
    const last = editBand(m, to.r1), end = last === m.h ? last + nr : last, c2 = to.c1 + nc - 1, within = (x) => x.c >= to.c1 && x.c + x.w - 1 <= c2;
    for (; m.h < end; m.h++) m.rows[m.h + 1] ||= { ...editBlank(doc, m, m.h + 1) };
    // The rows of another set below stay, but a merge of theirs that the columns cut is no more.
    m.merges = m.merges.flatMap((x) => (!meets(x, to.r1, m.h, to.c1, c2) || (x.r > last && within(x)) ? [x] : within(x) && x.r >= to.r1 && x.r + x.h - 1 + nr <= end ? [{ ...x, r: x.r + nr }] : editBreak(m, x)));
    editColumn(m, to.r1, end, to.c1, c2, -nr);
    m.names = m.names.map((x) => { if (!x.r1 || !x.c1 || x.c1 < to.c1 || x.c2 > c2 || x.r1 > last) return x; const [r1, r2] = editPush(x.r1, x.r2, to.r1, nr); return { ...x, r1, r2 }; });
    m.drawn = m.drawn.map((x) => (x.c1 < to.c1 - 1 || x.c2 > c2 - 1 || x.r1 >= last ? x : { ...x, r1: x.r1 >= to.r1 - 1 ? x.r1 + nr : x.r1, r2: x.r2 >= to.r1 - 1 ? x.r2 + nr : x.r2 }));
  } else if (shift && !cols) {
    const r2 = to.r1 + nr - 1, on = (c) => (c >= to.c1 ? c + nc : c);
    m.merges = m.merges.flatMap((x) => (x.r > r2 || x.r + x.h - 1 < to.r1 || x.c + x.w - 1 < to.c1 ? [x] : x.c >= to.c1 && x.r >= to.r1 && x.r + x.h - 1 <= r2 ? [{ ...x, c: x.c + nc }] : editBreak(m, x)));
    for (let r = to.r1; r <= r2 && r <= m.h; r++) { const row = m.rows[r]; m.rows[r] = { cells: mapKeys(row.cells, on), look: row.look && { ...row.look, cells: mapKeys(row.look.cells, on) } }; }
    m.names = m.names.map((x) => { if (!x.c1 || !x.r1 || x.r1 < to.r1 || x.r2 > r2) return x; const [c1, c2] = editPush(x.c1, x.c2, to.c1, nc); return { ...x, c1, c2 }; });
    m.drawn = m.drawn.map((x) => (x.r1 < to.r1 - 1 || x.r2 > r2 - 1 ? x : { ...x, c1: x.c1 >= to.c1 - 1 ? x.c1 + nc : x.c1, c2: x.c2 >= to.c1 - 1 ? x.c2 + nc : x.c2 }));
  } else if (shift) {
    m.merges = m.merges.flatMap((x) => (!ours(x.r) || x.c + x.w - 1 < to.c1 ? [x] : x.c >= to.c1 ? [{ ...x, c: x.c + nc }] : editBreak(m, x)));
    m.names = m.names.map((x) => { if (!x.c1 || (x.set || '') !== into) return x; const [c1, c2] = editPush(x.c1, x.c2, to.c1, nc); return { ...x, c1, c2 }; });
    m.drawn = m.drawn.map((x) => ({ ...x, c1: x.c1 >= to.c1 - 1 ? x.c1 + nc : x.c1, c2: x.c2 >= to.c1 - 1 ? x.c2 + nc : x.c2 }));
    m.rows.forEach((row, r) => { if (ours(r)) { const on = (c) => (c >= to.c1 ? c + nc : c), wide = row.look && Array.from({ length: Math.max(row.look.cols.length, to.c1) }, (_, c) => row.look.cols[c]); if (wide) wide.splice(to.c1, 0, ...Array.from({ length: nc }, () => 63)); m.rows[r] = { cells: mapKeys(row.cells, on), look: row.look && { ...row.look, cells: mapKeys(row.look.cells, on), cols: wide } }; } });
  } else m.merges = m.merges.flatMap((x) => (!meets(x, cols ? 1 : to.r1, cols ? m.h : to.r1 + nr - 1, rows ? 1 : to.c1, rows ? 1e9 : to.c1 + nc - 1) || (cols && !ours(x.r)) ? [x] : editBreak(m, x)));
  // The cells themselves, with the parameters they hold.
  s.rows.forEach((row, r) => {
    if (!theirs(r) || (cols && !ours(r))) return;
    const at = r + dr, was = m.rows[at] || editBlank(doc, m, at), over = (c) => rows || (c >= a.c1 && c <= a.c2);
    const put = (own, given) => new Map([...[...own].filter(([c]) => !(rows || (c >= to.c1 && c < to.c1 + nc))), ...[...given].filter(([c]) => over(c)).map(([c, x]) => [c + dc, x])]);
    const look = !row.look ? was.look : rows ? { ...row.look } : { ...(was.look || lookRow(doc, at)), cells: put(was.look ? was.look.cells : [], row.look.cells) };
    if (look && cols) { look.cols = look.cols.slice(); for (let c = a.c1; c <= a.c2; c++) look.cols[c + dc] = row.look ? row.look.cols[c] ?? 63 : 63; }
    m.rows[at] = { cells: put(was.cells, row.cells), look };
    m.h = Math.max(m.h, at);
  });
  for (let r = 1; r <= m.h; r++) m.rows[r] ||= editBlank(doc, m, r);
  m.merges.push(...s.merges.filter((x) => theirs(x.r) && (!cols || ours(x.r)) && (cols || x.r + x.h - 1 <= a.r2) && (rows || (x.c >= a.c1 && x.c + x.w - 1 <= a.c2))).map((x) => ({ ...x, r: x.r + dr, c: x.c + dc })));
  if (withNames) {
    const own = s.names.filter((x) => nameOver(x, a) && (!cols || (x.set || '') === set)).map((x) => { const { set: was, ...y } = x; return { ...y, r1: x.r1 && x.r1 + dr, r2: x.r2 && x.r2 + dr, c1: x.c1 && x.c1 + dc, c2: x.c2 && x.c2 + dc, ...(cols ? (into ? { set: into } : {}) : was ? { set: was } : {}) }; });
    m.names = [...m.names.filter((x) => !own.some((y) => y.name.toLowerCase() === x.name.toLowerCase())), ...own];
  }
  let id = Math.max(0, ...m.drawn.map((x) => x.id)) + 1;
  const taken = new Set(m.drawn.map((x) => x.name.toLowerCase()));
  for (const x of s.drawn) if (inside(x, a, set, s)) m.drawn.push({ ...x, id: id++, name: taken.has(x.name.toLowerCase()) ? '' : x.name, r1: x.r1 + dr, r2: x.r2 + dr, c1: x.c1 + dc, c2: x.c2 + dc });
  m.w = null;
  const wide = hKnown(doc, 'w') || 0;
  editSave(h, doc, m);
  if (hKnown(doc, 'w') < wide) hSet(h, doc, 'w', { k: 'num', v: wide });
  return true;
}
