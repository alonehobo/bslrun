// The look of a spreadsheet document, kept only when a run shows its result (options.look): what the
// template and the code gave each row. It changes nothing the code reads.
// «lr:<row>» raw { h: px | null, max, cols: [px], cells: Map(col -> { f, rs, cs }), all }, 1-based columns,
// immutable; «lw» raw { cols, base, all } — whole columns set by the code. A format f: { font, l, t, r, b,
// border, bg, fg, ha, va, wrap, indent, rot }; a colour — «#RRGGBB», «web:Red», «style:…» or «ru:WebЦвета.Красный».
import { hostRaw, hRaw, hSet, hKnown } from './bsl-host.mjs';
import { parseXml } from './form-overlay.mjs';

const LOOK_WIDTH = 7 / 8, LOOK_HEIGHT = 96 / 288;
const lookOn = (h) => !!h.a.options.look;
const lookKept = new Map();

// ---------- a template ----------
function lookTemplate(xml) {
  const kept = lookKept.get(xml);
  if (kept) return kept;
  const doc = parseXml(xml).children.find((x) => x.type === 'el');
  const all = (n, name) => (n ? n.children.filter((x) => x.type === 'el' && x.name.replace(/^.*:/, '') === name) : []);
  const one = (n, name) => all(n, name)[0];
  const text = (n) => (n ? n.children.map((x) => (x.type === 'text' ? x.value : '')).join('').trim() : '');
  const num = (n, name, d = 0) => { const x = one(n, name); return x && text(x) !== '' ? Number(text(x)) : d; };
  const attr = (n, name) => { const a = n.attrs.find((x) => x[0] === name); return a ? a[1] : ''; };
  const lines = all(doc, 'line').map((n) => ({ w: Number(attr(n, 'width')) || 1, s: text(one(n, 'style')) || 'Solid' }));
  const fonts = all(doc, 'font').map((n) => ({ name: attr(n, 'faceName') || 'Arial', size: Number(attr(n, 'height')) || 8, b: attr(n, 'bold') === 'true', i: attr(n, 'italic') === 'true', u: attr(n, 'underline') === 'true', x: attr(n, 'strikeout') === 'true', ...(attr(n, 'ref') ? { ref: attr(n, 'ref') } : {}) }));
  const pictures = new Map(all(doc, 'picture').map((n) => { const own = one(n, 'picture'), ref = own ? attr(own, 'ref') : ''; return [num(n, 'index'), ref ? { ref: 'v8ui:' + ref.replace(/^\w+:/, '') } : { data: text(own).replace(/\s+/g, '') }]; }));
  const formats = all(doc, 'format').map((n) => {
    const f = {};
    const line = (v) => lines[Number(v)] || null;
    for (const c of n.children) {
      if (c.type !== 'el') continue;
      const v = text(c);
      if (v === '') continue;
      switch (c.name.replace(/^.*:/, '')) {
        case 'font': f.font = fonts[Number(v)]; break;
        case 'border': f.l = f.t = f.r = f.b = line(v); break;
        case 'leftBorder': f.l = line(v); break;
        case 'topBorder': f.t = line(v); break;
        case 'rightBorder': f.r = line(v); break;
        case 'bottomBorder': f.b = line(v); break;
        case 'borderColor': f.border = v; break;
        case 'drawingBorder': f.edge = line(v); break;
        case 'backColor': f.bg = v; break;
        case 'textColor': f.fg = v; break;
        case 'horizontalAlignment': f.ha = v; break;
        case 'verticalAlignment': f.va = v; break;
        case 'textPlacement': f.wrap = v; break;
        case 'picIndex': if (pictures.get(Number(v) - 1)) f.pic = { ...pictures.get(Number(v) - 1), ...(f.pic && f.pic.mode ? { mode: f.pic.mode } : {}) }; break;
        case 'pictureSizeMode': if (f.pic) f.pic = { ...f.pic, mode: v }; break;
        case 'picHorizontalAlignment': f.picH = v; break;
        case 'picVerticalAlignment': f.picV = v; break;
        case 'indent': f.indent = Number(v) || 0; break;
        case 'bySelectedColumns': f.joined = v === 'true'; break;
        case 'textOrientation': f.rot = Number(v) || 0; break;
        case 'width': f.width = Number(v); break;
        case 'height': f.height = Number(v); break;
        case 'hidden': f.hidden = v === 'true'; break;
        default:
      }
    }
    return f;
  });
  const at = (i) => formats[i - 1] || null;
  const sheet = at(num(doc, 'defaultFormatIndex'));
  const layered = new Map();
  // The sheet, the column, the row, the cell: each over the ones before it.
  const layer = (c, r, own) => {
    const key = c + '|' + r + '|' + own;
    if (!layered.has(key)) { const f = { ...sheet, ...at(c), ...at(r), ...at(own) }; delete f.width; delete f.height; delete f.hidden; layered.set(key, f); }
    return layered.get(key);
  };
  const sets = new Map(all(doc, 'columns').map((n) => {
    const set = at(num(n, 'formatIndex')), index = [], cols = [];
    for (const it of all(n, 'columnsItem')) index[num(it, 'index')] = num(one(it, 'column'), 'formatIndex');
    for (let c = 0; c < Math.max(num(n, 'size'), index.length); c++) {
      const own = at(index[c]);
      const w = [own, set, sheet].map((f) => f && f.width).find((x) => x > 0);
      cols[c + 1] = own && own.hidden ? 0 : (w || 72) * LOOK_WIDTH;
    }
    return [text(one(n, 'id')), { index, cols }];
  }));
  const none = { index: [], cols: [] };
  const rows = [];
  for (const it of all(doc, 'rowsItem')) {
    const from = num(it, 'index'), to = num(it, 'indexTo', from), row = one(it, 'row');
    if (!row) continue;
    const id = text(one(row, 'columnsID')), set = sets.get(id) || none, format = num(row, 'formatIndex'), rf = at(format);
    const own = new Map();
    let col = 0;
    for (const c of all(row, 'c')) { if (one(c, 'i')) col = num(c, 'i'); own.set(col, num(one(c, 'c'), 'f')); col++; }
    const cells = new Map();
    for (let c = 0; c < Math.max(set.cols.length - 1, col); c++) if (own.has(c) || set.index[c] || format) cells.set(c + 1, { f: layer(set.index[c] || 0, format, own.get(c) || 0) });
    const height = rf && rf.height;
    const made = { id, h: rf && rf.hidden ? 0 : height > 0 ? height * LOOK_HEIGHT : null, max: height < 0 ? -height * LOOK_HEIGHT : 0, cols: set.cols, cells };
    for (let r = from; r <= to; r++) rows[r + 1] = { ...made, cells: new Map(cells) };
  }
  // Merges: of a cell, or of whole columns (row -1) but where they are parted; the first one over a cell wins.
  const area = (n) => ({ r: num(n, 'r') + 1, c: num(n, 'c') + 1, h: num(n, 'h'), w: num(n, 'w'), id: text(one(n, 'columnsID')) });
  const parted = all(doc, 'verticalUnmerge').map(area), under = new Set();
  const join = (m, r) => {
    const row = rows[r];
    if (!row || m.c < 1 || (m.id && m.id !== row.id) || under.has(r + ':' + m.c)) return;
    row.cells.set(m.c, { ...row.cells.get(m.c), rs: m.h + 1, cs: m.w + 1 });
    for (let y = r; y <= r + m.h; y++) for (let x = m.c; x <= m.c + m.w; x++) under.add(y + ':' + x);
  };
  for (const m of all(doc, 'merge').map(area)) {
    if (m.r > 0) join(m, m.r);
    else rows.forEach((row, r) => { if ((m.id || !row.id) && !parted.some((u) => u.r === r && m.c <= u.c + u.w && u.c <= m.c + m.w)) join({ ...m, h: 0 }, r); });
  }
  // The pictures over the cells, with their names.
  const named = new Map(all(doc, 'namedItem').filter((n) => one(n, 'drawingID')).map((n) => [num(n, 'drawingID'), text(one(n, 'name'))]));
  rows.drawn = all(doc, 'drawing').map((n) => ({ id: num(n, 'id'), name: named.get(num(n, 'id')) || '', type: text(one(n, 'drawingType')) || 'Picture', r1: num(n, 'beginRow'), o1: num(n, 'beginRowOffset'), r2: num(n, 'endRow'), o2: num(n, 'endRowOffset'),
    c1: num(n, 'beginColumn'), p1: num(n, 'beginColumnOffset'), c2: num(n, 'endColumn'), p2: num(n, 'endColumnOffset'), auto: text(one(n, 'autoSize')) === 'true', size: text(one(n, 'pictureSize')) || 'Stretch', z: num(n, 'zOrder'), pic: pictures.get(num(n, 'pictureIndex') - 1) || null, f: at(num(n, 'formatIndex')) || {} }))
    .sort((x, y) => x.z - y.z);
  if (lookKept.size > 30) lookKept.clear();
  lookKept.set(xml, rows);
  return rows;
}
export function lookOfTemplate(h, doc, xml) {
  if (!lookOn(h) && !/<(?:\w+:)?drawing>/.test(xml)) return;
  const rows = lookTemplate(xml);
  if (lookOn(h)) rows.forEach((row, r) => doc.state.set('lr:' + r, hostRaw(row)));
  if (rows.drawn.length) doc.state.set('dr', hostRaw(rows.drawn));
}

// ---------- the rows ----------
const lookWide = (doc) => hRaw(doc, 'lw') || { cols: [], base: [], all: null };
export function lookRow(doc, r) {
  const own = hRaw(doc, 'lr:' + r);
  if (own) return own;
  const wide = lookWide(doc), cells = new Map();
  wide.base.forEach((f, c) => cells.set(c, { f: { ...wide.all, ...f } }));
  return { h: null, max: 0, cols: wide.cols, cells, all: wide.all };
}
const lookSetRow = (h, doc, r, row) => hSet(h, doc, 'lr:' + r, hostRaw(row));

const LOOK_KEYS = { 'цветфона': 'bg', 'цветтекста': 'fg', 'цветрамки': 'border', 'шрифт': 'font', 'границаслева': 'l', 'границасверху': 't', 'границасправа': 'r', 'границаснизу': 'b',
  'горизонтальноеположение': 'ha', 'вертикальноеположение': 'va', 'размещениетекста': 'wrap', 'отступ': 'indent', 'ориентациятекста': 'rot' };
const LOOK_WORDS = { 'лево': 'Left', 'центр': 'Center', 'право': 'Right', 'поширине': 'Justify', 'авто': 'Auto', 'верх': 'Top', 'низ': 'Bottom', 'переносить': 'Wrap', 'обрезать': 'Cut', 'забивать': 'Block' };
// A value of the code as a part of a format; undefined — not known.
function lookValue(key, v) {
  if (v.k === 'num') return v.v;
  if (v.k === 'enum') { const name = String(v.text).replace(/^.*\./, ''); return ['bg', 'fg', 'border'].includes(key) ? 'ru:' + v.text : LOOK_WORDS[name.toLowerCase()] || name; }
  if (v.k !== 'rec' || !v.props) return undefined;
  const p = (name) => { const x = v.props.get(name); return x && (x.k === 'num' || x.k === 'str' || x.k === 'bool') ? x.v : undefined; };
  if (v.type === 'Цвет') { const c = ['красный', 'зеленый', 'синий'].map(p); return c.some((x) => x === undefined) ? undefined : c[0] < 0 ? '' : '#' + c.map((x) => Math.min(255, x).toString(16).padStart(2, '0')).join(''); }
  if (v.type === 'Шрифт') return v.fontOf ? { name: p('имя') || 'Arial', size: p('размер') > 0 ? p('размер') : 8, b: !!p('жирный'), i: !!p('наклонный'), u: !!p('подчеркивание'), x: !!p('зачеркивание') } : undefined;
  if (v.type === 'Линия') { const t = v.props.get('типлинии'); return t ? (/НетЛинии$/.test(t.text) ? null : { w: p('толщина') || 1, s: t.text.replace(/^.*\./, '') }) : undefined; }
  return undefined;
}
/** A colour, a font or a line of the code as an appearance of a report writes it; undefined — not known. */
export function lookPart(name, v) {
  if (/^Цвет/.test(name)) { const c = lookValue('bg', v); return c === undefined || typeof c === 'number' ? undefined : /^ru:(WebЦвета|WebColors)\./i.test(c) && lookWebName(c) ? 'web:' + lookWebName(c) : c; }
  if (name === 'Картинка') { const l = v.k === 'enum' && /^(БиблиотекаКартинок|PictureLib)\.(.+)$/i.exec(v.text || ''), names = ((globalThis.BslFormItemNames || {}).enums || {})['библиотекакартинок'] || {}; return !l ? undefined : /^(ПустаяКартинка|EmptyPicture)$/i.test(l[2]) ? null : { picture: true, ref: 'v8ui:' + (names[l[2].toLowerCase()] || l[2]), data: '' }; }
  if (name === 'Шрифт') { if (v.k === 'enum') return { font: true, ref: 'style:' + String(v.text).replace(/^.*\./, ''), size: 0 }; const f = lookValue('font', v); return f && typeof f === 'object' ? { font: true, ...f } : undefined; }
  if (/^СтильГраницы|ЛинииШкал$/.test(name)) { const l = lookValue('l', v); return l === null ? { line: 'None', w: 0 } : l && typeof l === 'object' ? { line: LOOK_LINES[l.s.toLowerCase()] || l.s, w: l.w } : undefined; }
  return undefined;
}
/** A property the code gave an area (0 — whole rows or columns). */
export function lookSet(h, doc, prop, a, value) {
  if (!lookOn(h)) return;
  const size = prop === 'ширинаколонки' ? 'w' : prop === 'высотастроки' ? 'h' : null;
  const key = LOOK_KEYS[prop];
  if (!size && !key) return;
  const v = lookValue(key, value);
  if (v === undefined) return;
  const rows = hKnown(doc, 'h') || 0, from = a.r1 || 1, to = a.r1 ? a.r2 : rows;
  if (to - from > 20000) return;
  if (size === 'h') { for (let r = from; r <= to; r++) lookSetRow(h, doc, r, { ...lookRow(doc, r), h: v > 0 ? v * 96 / 72 : null }); return; }
  if (size === 'w') {
    const put = (was) => { const cols = was.slice(); for (let c = a.c1 || 1; c <= (a.c1 ? a.c2 : 50); c++) cols[c] = v * 7; return cols; };
    const wide = lookWide(doc);
    // The columns of a named area are of its own set.
    for (let r = 1; r <= rows; r++) { const own = hRaw(doc, 'lr:' + r); if (own && (!a.set || own.id === a.set)) lookSetRow(h, doc, r, { ...own, cols: put(own.cols) }); }
    if (a.set) return;
    hSet(h, doc, 'lw', hostRaw({ ...wide, cols: put(wide.cols) }));
    return;
  }
  for (let r = from; r <= to; r++) {
    if (!a.r1 && !hRaw(doc, 'lr:' + r)) continue;
    const row = lookRow(doc, r), cells = new Map(row.cells);
    const paint = (c) => { const x = cells.get(c); cells.set(c, { ...x, f: { ...row.all, ...(x && x.f), [key]: v } }); };
    if (a.c1) for (let c = a.c1; c <= a.c2; c++) paint(c); else for (const c of cells.keys()) paint(c);
    lookSetRow(h, doc, r, { ...row, cells, all: a.c1 ? row.all : { ...row.all, [key]: v } });
  }
  // The far borders of a merged area are drawn by its first cell.
  if (a.r1 && a.c1 && (key === 'r' || key === 'b')) {
    for (let r = Math.max(1, from - 60); r <= to; r++) {
      const row = hRaw(doc, 'lr:' + r);
      const joined = row ? [...row.cells].filter(([c, x]) => (x.rs || x.cs) && (key === 'r' ? r >= from && c + (x.cs || 1) - 1 >= a.c1 && c + (x.cs || 1) - 1 <= a.c2 : c >= a.c1 && c <= a.c2 && r + (x.rs || 1) - 1 >= from && r + (x.rs || 1) - 1 <= to)) : [];
      if (joined.length) lookSetRow(h, doc, r, { ...row, cells: new Map([...row.cells, ...joined.map(([c, x]) => [c, { ...x, f: { ...x.f, [key]: v } }])]) });
    }
  }
  if (a.r1) return;
  const wide = lookWide(doc), base = wide.base.slice();
  if (a.c1) for (let c = a.c1; c <= a.c2; c++) base[c] = { ...base[c], [key]: v }; else base.forEach((f, c) => { base[c] = { ...f, [key]: v }; });
  hSet(h, doc, 'lw', hostRaw({ ...wide, base, all: a.c1 ? wide.all : { ...wide.all, [key]: v } }));
}
/** ШиринаКолонки (in characters) and ВысотаСтроки (in points) of an area as its template gives them: 0 — its own in
 *  its parts, or a height by the text; undefined — not known. */
export function lookSize(h, doc, dim, a) {
  if (!lookOn(h)) return undefined;
  const rows = hKnown(doc, 'h') || 0, near = (x) => Number(x.toFixed(3));
  if (dim === 'r') {
    if (!a.r1) return 0;
    const all = []; for (let r = a.r1; r <= Math.min(a.r2, a.r1 + 5000); r++) all.push(lookRow(doc, r).h || 0);
    return all.every((x) => x === all[0]) ? near(all[0] * 0.75) : 0;
  }
  let at = a.r1;
  for (let r = 1; !at && r <= rows; r++) { const own = hRaw(doc, 'lr:' + r); if (own && (own.id || '') === (a.set || '')) at = r; }
  if (!a.c1) return 0;
  if (!at) return undefined;
  const cols = lookRow(doc, at).cols, all = [];
  for (let c = a.c1; c <= Math.min(a.c2, a.c1 + 1000); c++) all.push(cols[c] ?? 63);
  return all.every((x) => x === all[0]) ? near(all[0] / 7) : 0;
}
export function lookMerge(h, doc, a, on) {
  if (!lookOn(h) || !a.r1 || !a.c1) return;
  const row = lookRow(doc, a.r1), cells = new Map(row.cells);
  const { rs, cs, ...x } = cells.get(a.c1) || {};
  cells.set(a.c1, on ? { ...x, rs: a.r2 - a.r1 + 1, cs: a.c2 - a.c1 + 1 } : x);
  lookSetRow(h, doc, a.r1, { ...row, cells });
}
/** ПолучитьОбласть: the rows of an area as those of its own document. */
export function lookSlice(h, doc, out, a, rows) {
  if (!lookOn(h)) return;
  const first = a.r1 || 1;
  for (let r = 1; r <= rows; r++) {
    const row = lookRow(doc, first + r - 1), cells = new Map();
    for (const [c, x] of row.cells) {
      if (a.c1 && (c < a.c1 || c > a.c2)) continue;
      cells.set(a.c1 ? c - a.c1 + 1 : c, x.rs || x.cs ? { ...x, rs: Math.min(x.rs || 1, rows - r + 1), cs: a.c1 ? Math.min(x.cs || 1, a.c2 - c + 1) : x.cs } : x);
    }
    let cols = row.cols;
    if (a.c1) { cols = []; for (let c = a.c1; c <= a.c2; c++) cols[c - a.c1 + 1] = row.cols[c] ?? 63; }
    out.state.set('lr:' + r, hostRaw({ ...row, cols, cells }));
  }
}
/** Вывести, Присоединить: the rows of src from row, col on. */
export function lookPut(h, doc, src, row, col, rows) {
  if (!lookOn(h)) return;
  for (let r = 1; r <= rows; r++) {
    const from = lookRow(src, r);
    if (col === 1) { lookSetRow(h, doc, row + r - 1, from); continue; }
    const to = lookRow(doc, row + r - 1), cells = new Map(to.cells), cols = to.cols.slice(0, col);
    for (let c = 1; c < col; c++) cols[c] ??= 63;
    for (const [c, x] of from.cells) cells.set(col + c - 1, x);
    for (let c = 1; c < from.cols.length; c++) cols[col + c - 1] = from.cols[c] ?? 63;
    lookSetRow(h, doc, row + r - 1, { ...to, cells, cols, h: to.h == null ? from.h : from.h == null ? to.h : Math.max(to.h, from.h) });
  }
}

// ---------- the document as Template.xml, for the viewer of templates ----------
const LOOK_WEB = { 'красный': 'Red', 'синий': 'Blue', 'зеленый': 'Green', 'белый': 'White', 'черный': 'Black', 'желтый': 'Yellow', 'серый': 'Gray', 'светлосерый': 'LightGray', 'темносерый': 'DarkGray' };
const lookWebName = (text) => {
  const name = text.replace(/^.*\./, ''), names = ((globalThis.BslFormItemNames || {}).enums || {})['webцвета'] || LOOK_WEB;
  return names[name.toLowerCase()] || (/^[a-z]+$/i.test(name) ? name : '');
};
const lookColor = (v) => (/^ru:/.test(v || '') ? (/^ru:(WebЦвета|WebColors)\./i.test(v) && lookWebName(v) ? 'web:' + lookWebName(v) : '') : String(v || '').replace(/^d\d+p\d+:/, 'web:'));
const LOOK_LINES = { 'сплошная': 'Solid', 'точечная': 'Dotted', 'двойная': 'Double', 'пунктир': 'Dashed', 'редкийпунктир': 'ThinDashed', 'частыйпунктир': 'ThinDashed', 'большойпунктир': 'LargeDashed' };
/** Template.xml of a document as the run left it; null — its cells are not known. */
export function lookXml(doc) {
  const h = hKnown(doc, 'h');
  if (h === undefined || hRaw(doc, 'lost')) return null;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const list = () => { const at = new Map(); return { at, of: (x) => { if (!at.has(x)) at.set(x, at.size); return at.get(x); } }; };
  const lines = list(), fonts = list(), formats = list(), sets = list(), pictures = list();
  const line = (l) => lines.of(`<line width="${l ? l.w : 0}" gap="false"><v8ui:style xsi:type="v8ui:SpreadsheetDocumentCellLineType">${esc(l ? LOOK_LINES[l.s.toLowerCase()] || l.s : 'None')}</v8ui:style></line>`);
  // A font of a style item is written by it as long as the code left it alone.
  const font = (f) => fonts.of(f.ref ? `<font ref="${esc(f.ref)}" kind="StyleItem"/>` : `<font faceName="${esc(f.name)}" height="${f.size}" bold="${!!f.b}" italic="${!!f.i}" underline="${!!f.u}" strikeout="${!!f.x}"/>`);
  const tag = (name, v) => (v === undefined || v === '' || v === null ? '' : `<${name}>${esc(v)}</${name}>`);
  const format = (f, param) => {
    const xml = tag('font', f.font && font(f.font)) + ['l', 't', 'r', 'b'].map((s, i) => tag(['leftBorder', 'topBorder', 'rightBorder', 'bottomBorder'][i], f[s] === undefined ? undefined : line(f[s]))).join('')
      + tag('borderColor', lookColor(f.border)) + tag('backColor', lookColor(f.bg)) + tag('textColor', lookColor(f.fg)) + tag('horizontalAlignment', f.ha) + tag('verticalAlignment', f.va)
      + tag('textPlacement', f.wrap) + tag('indent', f.indent || undefined) + tag('textOrientation', f.rot || undefined) + (f.joined ? '<bySelectedColumns>true</bySelectedColumns>' : '') + tag('drawingBorder', f.edge === undefined ? undefined : line(f.edge)) + (param ? '<fillType>Parameter</fillType>' : '')
      + (f.pic ? `<picIndex>${pictures.of(f.pic.ref ? `<picture ref="${esc(f.pic.ref)}"/>` : `<picture>${esc(f.pic.data)}</picture>`) + 1}</picIndex>` + tag('pictureSizeMode', f.pic.mode) : '') + tag('picHorizontalAlignment', f.picH) + tag('picVerticalAlignment', f.picV);
    return xml ? formats.of(xml) + 1 : 0;
  };
  const texts = new Map();
  for (const [k, x] of doc.state) if (k.startsWith('c:')) { const [, r, c] = k.split(':').map(Number); if (!texts.has(r)) texts.set(r, new Map()); texts.get(r).set(c, x.k === 'raw' ? x.v : { text: null }); }
  const w = hKnown(doc, 'w') || 0;
  let rows = '', merges = '', across = '';
  const folds = hRaw(doc, 'folds') || { rows: [], columns: [] }, fold = (tagName, id, [a, b, side]) => `<${tagName}>${id}<b>${a}</b>${b > a ? `<e>${b}</e>` : ''}<g>${side}</g></${tagName}>`;
  // The first set of columns has no id: the rows without columns of their own take it.
  const setOf = (cols, last) => sets.of(Array.from({ length: last }, (_, i) => Math.round((cols[i + 1] ?? 63) / LOOK_WIDTH)).join(' '));
  for (let r = 1; r <= h; r++) {
    const row = lookRow(doc, r), own = texts.get(r) || new Map();
    const last = Math.max(1, w, row.cols.length - 1, ...own.keys(), ...[...row.cells].map(([c, x]) => c + (x.cs || 1) - 1));
    const set = setOf(row.cols, last);
    for (const q of folds.columns) if (q[3] === r - 1) across += fold('hg', set ? `<columnsID>s${set}</columnsID>` : '', q);
    let cells = '';
    for (const c of [...new Set([...own.keys(), ...row.cells.keys()])].sort((a, b) => a - b)) {
      const cell = own.get(c), x = row.cells.get(c) || {}, param = cell && cell.kind === 'param', f = { ...row.all, ...x.f };
      if (!f.ha && cell && (cell.num || (cell.value && cell.value.k === 'num'))) f.ha = 'Right';
      const text = !cell || param ? '' : cell.text == null ? '?' : cell.text;
      cells += `<c><i>${c - 1}</i><c><f>${format(f, param)}</f>${param ? tag('parameter', cell.name) : text ? `<tl><v8:item><v8:lang>ru</v8:lang><v8:content>${esc(text)}</v8:content></v8:item></tl>` : ''}</c></c>`;
      if (x.rs > 1 || x.cs > 1) merges += `<merge><r>${r - 1}</r><c>${c - 1}</c><h>${(x.rs || 1) - 1}</h><w>${(x.cs || 1) - 1}</w></merge>`;
    }
    const size = row.h === 0 ? '<hidden>true</hidden>' : row.h ? tag('height', Math.round(row.h / LOOK_HEIGHT)) : row.max ? tag('height', -Math.round(row.max / LOOK_HEIGHT)) : '';
    rows += `<rowsItem><index>${r - 1}</index><row>${set ? `<columnsID>s${set}</columnsID>` : ''}${size ? `<formatIndex>${formats.of(size) + 1}</formatIndex>` : ''}${cells}</row></rowsItem>`;
  }
  if (!sets.at.size) setOf([], Math.max(1, w));
  // A picture not known is an empty one.
  const drawn = (hRaw(doc, 'dr') || []).map((x, i) => `<drawing><drawingType>${esc(x.type)}</drawingType><id>${x.id}</id><formatIndex>${format(x.f || {}, false)}</formatIndex><beginRow>${x.r1}</beginRow><beginRowOffset>${x.o1}</beginRowOffset><endRow>${x.r2}</endRow><endRowOffset>${x.o2}</endRowOffset><beginColumn>${x.c1}</beginColumn><beginColumnOffset>${x.p1}</beginColumnOffset><endColumn>${x.c2}</endColumn><endColumnOffset>${x.p2}</endColumnOffset><autoSize>${!!x.auto}</autoSize><pictureSize>${esc(x.size)}</pictureSize><zOrder>${i + 1}</zOrder>${x.type === 'Picture' ? `<pictureIndex>${pictures.of(!x.pic ? '<picture t="false"/>' : x.pic.ref ? `<picture ref="${esc(x.pic.ref)}"/>` : `<picture>${esc(x.pic.data)}</picture>`) + 1}</pictureIndex>` : ''}</drawing>`).join('');
  const columns = [...sets.at].map(([key, id]) => { const all = key.split(' '); return `<columns>${id ? `<id>s${id}</id>` : ''}<size>${all.length}</size>` + all.map((x, i) => `<columnsItem><index>${i}</index><column><formatIndex>${formats.of(x === '0' ? '<hidden>true</hidden>' : `<width>${x}</width>`) + 1}</formatIndex></column></columnsItem>`).join('') + '</columns>'; }).join('');
  return '<?xml version="1.0" encoding="UTF-8"?><document xmlns="http://v8.1c.ru/8.2/data/spreadsheet" xmlns:v8="http://v8.1c.ru/8.1/data/core" xmlns:v8ui="http://v8.1c.ru/8.1/data/ui" xmlns:web="http://v8.1c.ru/8.1/data/ui/colors/web" xmlns:style="http://v8.1c.ru/8.1/data/ui/style" xmlns:win="http://v8.1c.ru/8.1/data/ui/colors/windows" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
    + columns + rows + drawn + `<templateMode>false</templateMode><height>${h}</height><vgRows>${h}</vgRows>` + folds.rows.map((q) => fold('vg', '', q)).join('') + across + merges + [...lines.at.keys()].join('') + [...fonts.at.keys()].join('') + [...formats.at.keys()].map((x) => `<format>${x}</format>`).join('') + [...pictures.at.keys()].map((x, i) => `<picture><index>${i}</index>${x}</picture>`).join('') + '</document>';
}
