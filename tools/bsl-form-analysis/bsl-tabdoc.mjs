// ТабличныйДокумент as text: cells, named areas, parameters, ПолучитьОбласть, Вывести and
// Присоединить — what a print form shows; its look for a viewer is in bsl-tabdoc-look.mjs. As 1C 8.3.27 (bsl-host.1c.json).
// The state: «c:<row>:<col>» raw { kind: text | param | template, text, name, fmt }, 1-based;
// h, w — the size; names — raw [{ name, r1, r2, c1, c2 }] (0 — a whole row or column);
// «p:<name>» — a parameter's value; last — raw { row, col, cols, full } of the last output.
// A text the analysis does not know is null; a document changed in a way not followed has
// lost: true and reads as unknown.
import { hostRec, hostRaw, hRaw, hSet, hKnown, hStr, hNum, hOk } from './bsl-host.mjs';
import { parseXml } from './form-overlay.mjs';
import { textParameters } from './bsl-objects.mjs';
import { dcUnknown } from './bsl-dcs.mjs';
import { drawSlice, drawPut, drawList, drawRec, drawNamed, TAB_DRAWS, PAGE_MM, pageFits } from './bsl-tabdoc-draw.mjs';
import { editDelete, editInsert } from './bsl-tabdoc-edit.mjs';
import { lookOfTemplate, lookSet, lookSize, lookMerge, lookSlice, lookPut } from './bsl-tabdoc-look.mjs';

export function newTabDoc(h, type) {
  return hostRec(h, type || 'ТабличныйДокумент', TAB_DOC, { h: hNum(0), w: hNum(0), names: hostRaw([]), last: hostRaw(null), lost: hostRaw(false), fmt: hostRaw([]) });
}
const tabLost = (h, rec) => { hSet(h, rec, 'lost', hostRaw(true)); return h.UNDEF; };
const tabOk = (rec) => hRaw(rec, 'lost') === false && hKnown(rec, 'h') !== undefined && hKnown(rec, 'w') !== undefined && !!hRaw(rec, 'names') && hRaw(rec, 'last') !== undefined;
const tabCell = (rec, r, c) => { const x = rec.state.get('c:' + r + ':' + c); return !x ? { kind: 'text', text: '' } : x.k === 'raw' ? x.v || { kind: 'text', text: '' } : null; };
function tabPut(h, rec, r, c, cell) {
  hSet(h, rec, 'c:' + r + ':' + c, hostRaw(cell));
  if (r > hKnown(rec, 'h')) hSet(h, rec, 'h', hNum(r));
  if (c > hKnown(rec, 'w')) hSet(h, rec, 'w', hNum(c));
}
function* tabCells(rec) {
  for (const [k, x] of rec.state) if (k.startsWith('c:')) { const [, r, c] = k.split(':'); yield [Number(r), Number(c), x.k === 'raw' ? x.v : { kind: 'text', text: null }]; }
}

// ---------- merged cells ----------
// «mr:<row>» raw [[first column, last column, rows over this one, rows in all]]: a cell of a merged area is that area.
const tabJoined = (doc, r) => hRaw(doc, 'mr:' + r) || [];
function tabJoin(h, doc, a, on) {
  if (!a.r1 || !a.c1 || a.r2 - a.r1 > 5000) return;
  for (let r = a.r1; r <= a.r2; r++) {
    const was = tabJoined(doc, r), left = was.filter(([c1, c2]) => c2 < a.c1 || c1 > a.c2);
    if (on || left.length !== was.length) hSet(h, doc, 'mr:' + r, hostRaw(on ? [...left, [a.c1, a.c2, r - a.r1, a.r2 - a.r1 + 1]] : left));
  }
}
// The merged area over a single cell; null — none.
function tabJoinedArea(doc, a) {
  if (!a.r1 || !a.c1 || a.r1 !== a.r2 || a.c1 !== a.c2) return null;
  const x = tabJoined(doc, a.r1).find(([c1, c2]) => c1 <= a.c1 && a.c1 <= c2);
  return x ? { r1: a.r1 - x[2], r2: a.r1 - x[2] + x[3] - 1, c1: x[0], c2: x[1] } : null;
}

// ---------- a template of the configuration ----------
const tabTemplates = new Map();
function tabTemplate(xml) {
  const kept = tabTemplates.get(xml);
  if (kept) return kept;
  const doc = parseXml(xml).children.find((x) => x.type === 'el');
  const el = (n, name) => (n ? n.children.filter((x) => x.type === 'el' && x.name.replace(/^.*:/, '') === name) : []);
  const plain = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#x?([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, /&#x/i.test(m) ? 16 : 10))).replace(/&amp;/g, '&');
  const text = (n) => (n ? plain(n.children.map((x) => (x.type === 'text' ? x.value : '')).join('')) : null);
  const one = (n, name) => el(n, name)[0];
  const num = (n, name, d) => { const x = one(n, name); return x ? Number(text(x)) : d; };
  // A text by languages: the document's default one, else the first.
  const lang = text(one(one(doc, 'languageSettings'), 'defaultLanguage')) || 'ru';
  const local = (n) => { const items = el(n, 'item'); const own = items.find((x) => text(one(x, 'lang')) === lang) || items[0]; return own ? text(one(own, 'content')) || '' : ''; };
  const formats = el(doc, 'format').map((f) => ({ fill: text(one(f, 'fillType')) || 'Text', fmt: one(f, 'format') ? local(one(f, 'format')) : '' }));
  const out = { cells: [], names: [], h: 0, w: num(el(doc, 'columns')[0], 'size', 0) };
  for (const item of el(doc, 'rowsItem')) {
    const from = num(item, 'index', 0), to = num(item, 'indexTo', from);
    const row = one(item, 'row');
    let col = 0;
    const cells = [];
    for (const c of el(row, 'c')) {
      col = one(c, 'i') ? num(c, 'i', 0) : col;
      const body = one(c, 'c');
      const f = formats[num(body, 'f', 0) - 1] || { fill: 'Text', fmt: '' };
      const parameter = text(one(body, 'parameter'));
      const shown = one(body, 'tl') ? local(one(body, 'tl')) : '';
      const cell = parameter && f.fill === 'Parameter' ? { kind: 'param', name: parameter, text: '', fmt: f.fmt } : f.fill === 'Template' ? { kind: 'template', text: shown, fmt: f.fmt } : { kind: 'text', text: shown };
      // The parameter of its details is a parameter of the area too.
      const detail = text(one(body, 'detailParameter')), held = one(body, 'v');
      // A cell with a value shows it.
      if (held && cell.kind === 'text') {
        const v = text(held) || '', type = String((held.attrs.find((x) => /(^|:)type$/.test(x[0])) || [])[1] || '').replace(/^.*:/, ''), at = /^(\d{4})-(\d\d)-(\d\d)T(.*)$/.exec(v);
        cell.text = type === 'boolean' ? (v === 'true' ? 'Да' : 'Нет') : type === 'decimal' ? v.replace('.', ',') : type === 'dateTime' && at ? (v.startsWith('0001-01-01T00') ? '' : `${at[3]}.${at[2]}.${at[1]} ${at[4].replace(/^0/, '')}`) : v;
        if (type === 'string') cell.value = { k: 'str', v };
      }
      if (detail) cell.detail = detail;
      if (cell.kind !== 'text' || cell.text || detail) cells.push([col + 1, cell]);
      col++;
    }
    if (col && !(one(row, 'empty') && text(one(row, 'empty')) === 'true')) out.h = Math.max(out.h, to + 1);
    for (let r = from; r <= to; r++) for (const [c, cell] of cells) out.cells.push([r + 1, c, cell]);
  }
  for (const n of el(doc, 'namedItem')) {
    const a = one(n, 'area');
    if (!a) continue;
    // The ends come in any order.
    const pair = (from, to) => [num(a, from, -1) + 1, num(a, to, -1) + 1].sort((x, y) => x - y);
    const [r1, r2] = pair('beginRow', 'endRow'), [c1, c2] = pair('beginColumn', 'endColumn');
    // Columns are of one of the sets a template has.
    const set = text(one(a, 'columnsID'));
    out.names.push({ name: text(one(n, 'name')), r1, r2, c1, c2, ...(set ? { set } : {}) });
  }
  // Merges of cells; those of whole columns are only a look.
  out.joined = el(doc, 'merge').map((m) => ({ r1: num(m, 'r', 0) + 1, c1: num(m, 'c', 0) + 1, h: num(m, 'h', 0), w: num(m, 'w', 0) })).filter((m) => m.r1 > 0 && m.c1 > 0);
  // The page it is printed on: margins in hundredths of a millimetre, the paper by the numbers of Windows.
  const print = one(doc, 'printSettings'), said = (n) => text(one(print, n));
  if (print) {
    out.print = [['ориентациястраницы pageorientation', tabEnum('ОриентацияСтраницы.' + (said('pageOrientation') === 'Landscape' ? 'Ландшафт' : 'Портрет'))], ['масштабпечати printscale', hNum(num(print, 'scale', 0) || 100)], ['автомасштаб fittopage', { k: 'bool', v: said('fitToPage') === 'true' }]];
    for (const [names, n] of [['полесверху topmargin', 'topMargin'], ['полеснизу bottommargin', 'bottomMargin'], ['полеслева leftmargin', 'leftMargin'], ['полесправа rightmargin', 'rightMargin'], ['размерколонтитуласверху headersize', 'headerSize'], ['размерколонтитуласнизу footersize', 'footerSize']]) if (one(print, n)) out.print.push([names, hNum(num(print, n, 1000) / 100)]);
    const paper = { 8: 'A3', 9: 'A4', 11: 'A5' }[num(print, 'paper', 0)];
    if (paper) out.print.push(['размерстраницы pagesize', { k: 'str', v: paper }]);
  }
  if (tabTemplates.size > 30) tabTemplates.clear();
  tabTemplates.set(xml, out);
  return out;
}
export function tabDocOfTemplate(h, xml) {
  const t = tabTemplate(xml);
  const rec = newTabDoc(h);
  for (const [r, c, cell] of t.cells) rec.state.set('c:' + r + ':' + c, hostRaw(cell));
  rec.state.set('h', hNum(t.h));
  rec.state.set('w', hNum(t.w));
  rec.state.set('names', hostRaw(t.names));
  rec.state.set('fmt', hostRaw([{ p: '*', a: TAB_ANY }]));
  for (const m of t.joined) for (let r = 0; r <= m.h; r++) { const k = 'mr:' + (m.r1 + r), own = [m.c1, m.c1 + m.w, r, m.h + 1], was = rec.state.get(k); rec.state.set(k, hostRaw(was ? [...was.v, own] : [own])); }
  for (const [names, v] of t.print || []) for (const n of names.split(' ')) rec.props.set(n, v);
  lookOfTemplate(h, rec, xml);
  return rec;
}

/** What a data composition gives (dcsSheetOf) put out at the end of a document, as Вывести does. */
export function tabOfSheet(h, doc, sheet) {
  if (!tabIs(doc) || !tabOk(doc)) return dcUnknown('документ, в который выводится отчёт');
  const src = tabDocOfTemplate(h, sheet.xml), from = hKnown(doc, 'h');
  let r = 0, w = 0;
  // The groups of rows and columns: a group of columns is one of the columns of its row.
  const folds = { rows: (sheet.outline || []).map(([a, b, side]) => [from + a, from + b, side]), columns: [] };
  for (const b of sheet.blocks) {
    const start = from + r;
    for (const [x, y, side] of [...(b.hidden || []), ...b.rows.flatMap((row) => (row.group ? [row.group] : []))]) folds.rows.push([start + x, start + y, side || 'Begin']);
    for (const [x, y, side] of b.across || []) folds.columns.push([x, y, side, start]);
    w = Math.max(w, b.widths.length);
    for (const row of b.rows) {
      r++;
      // The cells of values hold identifiers of the details, which nothing here opens.
      for (const c of row.cells) if (c.chart) src.state.set('c:' + r + ':1', hostRaw({ kind: 'text', text: '', chart: c.chart }));
      else if (c.field && c.part !== 'head' && c.part !== 'name') { const key = 'c:' + r + ':' + ((c.at || 0) + 1), own = src.state.get(key); src.state.set(key, hostRaw({ ...(own ? own.v : { kind: 'text', text: '' }), details: TAB_DETAILS })); }
    }
  }
  src.state.set('w', hNum(w));
  TAB_DOC.method(h, doc, 'вывести', [src]);
  hSet(h, doc, 'last', hostRaw(null));
  { const was = hRaw(doc, 'folds') || { rows: [], columns: [] }; hSet(h, doc, 'folds', hostRaw({ rows: [...was.rows, ...folds.rows], columns: [...was.columns, ...folds.columns] })); }
  if (sheet.fixed) for (const name of ['фиксациясверху', 'fixedtop']) doc.props.set(name, hNum(from + sheet.fixed));
  if (sheet.fixedColumns) for (const name of ['фиксацияслева', 'fixedleft']) doc.props.set(name, hNum(sheet.fixedColumns));
  if (sheet.notes.length) hSet(h, doc, 'notes', hostRaw([...new Set([...(hRaw(doc, 'notes') || []), ...sheet.notes])]));
  return doc;
}
const TAB_DETAILS = { k: 'unknown', text: 'расшифровка отчёта СКД' };

// ---------- areas ----------
const tabAreaName = (a) => a.name || (!a.r1 && !a.c1 ? 'T' : !a.c1 ? 'R' + a.r1 + (a.r2 !== a.r1 ? ':R' + a.r2 : '') : !a.r1 ? 'C' + a.c1 + (a.c2 !== a.c1 ? ':C' + a.c2 : '')
  : 'R' + a.r1 + 'C' + a.c1 + (a.r2 !== a.r1 || a.c2 !== a.c1 ? ':R' + a.r2 + 'C' + a.c2 : ''));
// The area of the arguments: a name, «Строка|Колонка», R1C1 notation or numbers; undefined — no such area, null — not known.
function tabArea(rec, args) {
  if (hStr(args[0]) != null && !hOk(args[1])) {
    const name = args[0].v.trim();
    const parts = name.split('|');
    if (parts.length === 2) {
      const [a, b] = parts.map((p) => tabArea(rec, [{ k: 'str', v: p }]));
      if (!a || !b) return a && b;
      const rows = a.r1 ? a : b, cols = a.r1 ? b : a;
      return { r1: rows.r1, r2: rows.r2, c1: cols.c1, c2: cols.c2 };
    }
    const own = hRaw(rec, 'names').find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (own) return own;
    const m = /^(?:R(\d+))?(?:C(\d+))?(?::(?:R(\d+))?(?:C(\d+))?)?$/i.exec(name);
    if (!name || !m) return undefined;
    const [r1, c1, r2, c2] = m.slice(1).map((x) => Number(x || 0));
    return { r1, c1, r2: r2 || r1, c2: c2 || c1 };
  }
  const n = args.slice(0, 4).map((x) => (!hOk(x) ? 0 : x.k === 'num' ? Math.trunc(x.v) : null));
  if (n.includes(null)) return null;
  const [r1 = 0, c1 = 0, r2 = 0, c2 = 0] = n;
  return { r1, c1, r2: r2 || r1, c2: c2 || c1 };
}
function tabFold(h, doc, side, list) { const was = hRaw(doc, 'folds') || { rows: [], columns: [] }; if (list.length) hSet(h, doc, 'folds', hostRaw({ ...was, [side]: [...was[side], ...list] })); }
function tabAreaRec(h, doc, a) { const rec = hostRec(h, 'ОбластьЯчеекТабличногоДокумента', TAB_AREA, {}); rec.doc = doc; rec.area = a; return rec; }
function* tabIn(a) { for (let r = a.r1; r <= a.r2; r++) for (let c = a.c1; c <= a.c2; c++) yield [r, c]; }

// ---------- formats ----------
// What the code set, in its order: { p — the property, a — its cells (0 — every row or column), v }; the last
// one over a cell holds. «*» — formats not known (a template's own, those of columns put out). dim: the
// property belongs to whole columns (c) or rows (r).
const tabEnum = (text) => ({ k: 'enum', text });
const TAB_FORMAT = (() => {
  const made = new Map();
  const def = (ru, en, kind, value, dim) => { const x = { p: ru.toLowerCase(), kind, value, dim }; made.set(ru.toLowerCase(), x); made.set(en.toLowerCase(), x); };
  const no = { k: 'bool', v: false }, yes = { k: 'bool', v: true };
  def('ШиринаКолонки', 'ColumnWidth', 'num', hNum(9), 'c'); def('ВысотаСтроки', 'RowHeight', 'num', hNum(0), 'r');
  for (const [ru, en] of [['Отступ', 'Indent'], ['АвтоОтступ', 'AutoIndent'], ['ОриентацияТекста', 'TextOrientation']]) def(ru, en, 'num', hNum(0));
  for (const [ru, en, v] of [['ПоВыделеннымКолонкам', 'BySelectedColumns', no], ['Защита', 'Protection', yes], ['Гиперссылка', 'Hyperlink', no], ['ВыделятьОтрицательные', 'MarkNegatives', no], ['СодержитЗначение', 'ContainsValue', no], ['Видимость', 'Visible', yes]]) def(ru, en, 'bool', v);
  def('АвтоВысотаСтроки', 'AutoRowHeight', 'bool', yes, 'r');
  for (const [ru, en] of [['Формат', 'Format'], ['Маска', 'Mask']]) def(ru, en, 'str', { k: 'str', v: '' });
  for (const [ru, en] of [['ЦветФона', 'BackColor'], ['ЦветТекста', 'TextColor'], ['ЦветРамки', 'BorderColor'], ['ЦветУзора', 'PatternColor']]) def(ru, en, 'object', (h) => h.look('Цвет', []));
  def('Шрифт', 'Font', 'object', (h) => h.look('Шрифт', [{ k: 'str', v: 'Arial' }, hNum(8)]));
  for (const [ru, en] of [['ГраницаСлева', 'LeftBorder'], ['ГраницаСверху', 'TopBorder'], ['ГраницаСправа', 'RightBorder'], ['ГраницаСнизу', 'BottomBorder']]) def(ru, en, 'object', (h) => h.look('Линия', [tabEnum('ТипЛинииЯчейкиТабличногоДокумента.НетЛинии'), hNum(0)]));
  def('ГоризонтальноеПоложение', 'HorizontalAlign', 'object', tabEnum('ГоризонтальноеПоложение.Авто')); def('ВертикальноеПоложение', 'VerticalAlign', 'object', tabEnum('ВертикальноеПоложение.Низ'));
  def('РазмещениеТекста', 'TextPlacement', 'object', tabEnum('ТипРазмещенияТекстаТабличногоДокумента.Авто')); def('Узор', 'Pattern', 'object', tabEnum('ТипУзораТабличногоДокумента.БезУзора'));
  def('ИспользованиеРасшифровки', 'DetailsUse', 'object', tabEnum('ИспользованиеРасшифровкиТабличногоДокумента.Ячейка')); def('РазмерКартинки', 'PictureSize', 'object', tabEnum('РазмерКартинки.Пропорционально'));
  return made;
})();
const TAB_ANY = { r1: 0, r2: 0, c1: 0, c2: 0 };
const tabFmtSpan = (f, a) => ({ r1: f.dim === 'c' ? 0 : a.r1, r2: f.dim === 'c' ? 0 : a.r2, c1: f.dim === 'r' ? 0 : a.c1, c2: f.dim === 'r' ? 0 : a.c2 });
const tabMeets = (a, b) => (!a.r1 || !b.r1 || (a.r1 <= b.r2 && b.r1 <= a.r2)) && (!a.c1 || !b.c1 || (a.c1 <= b.c2 && b.c1 <= a.c2));
const tabCovers = (a, b) => (!a.r1 || (b.r1 && a.r1 <= b.r1 && b.r2 <= a.r2)) && (!a.c1 || (b.c1 && a.c1 <= b.c1 && b.c2 <= a.c2));
function tabFmtAdd(h, doc, list) {
  const was = hRaw(doc, 'fmt');
  if (!was || (list.every((x) => x.p === '*') && was.length && was[was.length - 1].p === '*')) return;
  const all = [...was, ...list];
  hSet(h, doc, 'fmt', hostRaw(all.length > 1500 ? [{ p: '*', a: TAB_ANY }] : all));
}
const tabFmtLost = (h, doc) => { const was = hRaw(doc, 'fmt'); if (was && was.length) tabFmtAdd(h, doc, [{ p: '*', a: TAB_ANY }]); };
// The value over an area: undefined — not set there, null — not known; mixed — another in its parts.
function tabFmtOf(doc, f, a) {
  const list = hRaw(doc, 'fmt');
  if (!list) return null;
  const at = tabFmtSpan(f, a);
  for (let i = list.length - 1; i >= 0; i--) {
    const x = list[i];
    if ((x.p !== f.p && x.p !== '*') || !tabMeets(x.a, at)) continue;
    if (x.p === '*') return null;
    return tabCovers(x.a, at) ? x.v : 'mixed';
  }
  return undefined;
}
const tabFmtDefault = (h, f) => (typeof f.value === 'function' ? f.value(h) : f.value);
function tabFmtGet(h, doc, f, a) {
  const v = tabFmtOf(doc, f, a);
  if (v === null && f.dim && /^(ширинаколонки|высотастроки)$/.test(f.p)) { const size = lookSize(h, doc, f.dim, a); if (size !== undefined) return hNum(size); }
  // A number put out into a cell of automatic alignment stands at the right (checked in 1C 8.5.4).
  if (f.p === 'горизонтальноеположение' && a.r1 && a.r1 === a.r2 && a.c1 && a.c1 === a.c2 && (v === undefined || (v && v.k === 'enum' && /\.авто$/i.test(v.text)))) { const x = tabCell(doc, a.r1, a.c1); if (x && x.num) return tabEnum('ГоризонтальноеПоложение.Право'); }
  if (v !== 'mixed') return v === undefined ? tabFmtDefault(h, f) : v && v.k === 'unknown' ? null : v;
  if (!a.r1 || !a.c1 || (a.r2 - a.r1 + 1) * (a.c2 - a.c1 + 1) > 1000) return null;
  const all = [...tabIn(a)].map(([r, c]) => tabFmtGet(h, doc, f, { r1: r, r2: r, c1: c, c2: c }));
  if (all.includes(null)) return null;
  const same = (x, y) => x === y || (x.k === y.k && ['num', 'str', 'bool'].includes(x.k) ? x.v === y.v : x.k === 'enum' && y.k === 'enum' && x.text === y.text);
  if (all.every((x) => same(x, all[0]))) return all[0];
  return all.some((x) => x.k === 'rec') ? null : h.UNDEF;
}
function tabFmtSet(h, doc, f, a, value) {
  let v = value;
  if (v.k === 'unknown' || v.k === 'lazy') v = { k: 'unknown', text: f.p };
  else if (f.kind === 'num') { if (v.k === 'str' && /^\s*\d+([.,]\d+)?\s*$/.test(v.v)) v = hNum(Number(v.v.replace(',', '.'))); else if (v.k !== 'num') h.fail('Несоответствие типов', h.hostNode); }
  else if (f.kind === 'object') { if (['num', 'str', 'bool', 'date'].includes(v.k)) h.fail('Несоответствие типов', h.hostNode); }
  else if (v.k !== f.kind) v = { k: 'unknown', text: f.p };
  tabFmtAdd(h, doc, [{ p: f.p, a: tabFmtSpan(f, a), v }]);
  lookSet(h, doc, f.p, { ...tabFmtSpan(f, a), ...(a.set ? { set: a.set } : {}) }, v);
  if (f.dim !== 'c' && a.r2 > hKnown(doc, 'h')) hSet(h, doc, 'h', hNum(a.r2));
  if (f.dim !== 'r' && a.c2 > hKnown(doc, 'w')) hSet(h, doc, 'w', hNum(a.c2));
}
// The formats of a part of a document, its first cell at row, col of where it goes; null — not known.
function tabFmtPart(doc, a, row, col) {
  const out = [];
  for (const x of hRaw(doc, 'fmt') || [{ p: '*', a: TAB_ANY }]) {
    if (x.p === '*') { out.length = 0; out.push(x); continue; }
    if (!tabMeets(x.a, a)) continue;
    const cut = (from, to, lo, hi, base) => (!from ? [0, 0] : [Math.max(from, lo || 1) - (lo || 1) + base, (hi ? Math.min(to, hi) : to) - (lo || 1) + base]);
    const [r1, r2] = cut(x.a.r1, x.a.r2, a.r1, a.r2, row), [c1, c2] = cut(x.a.c1, x.a.c2, a.c1, a.c2, col);
    out.push({ ...x, a: { r1, r2, c1, c2 } });
  }
  return out;
}
// Вывести, Присоединить: the formats go with the cells; those of whole columns and rows are not followed.
function tabFmtPut(h, doc, src, row, col, rows) {
  const list = tabFmtPart(src, TAB_ANY, row, col);
  const wide = TAB_FORMAT.get('ширинаколонки');
  if (!list.length) { if ((hRaw(doc, 'fmt') || []).some((x) => x.p !== wide.p && tabMeets(x.a, { r1: row, r2: row + Math.max(rows, 1) - 1, c1: col, c2: Math.max(col, hKnown(src, 'w') + col - 1) }))) tabFmtLost(h, doc); return; }
  const fresh = row === 1 && col === 1;
  // Columns of another width than those there keep a width for each part of the rows: it is not followed.
  const other = (x) => x.p === wide.p && !fresh && ((v) => !(v && v.k === 'num' && x.v.k === 'num' && v.v === x.v.v))(tabFmtOf(doc, wide, x.a) || wide.value);
  const bad = list.some((x) => x.p === '*' || (x.p === wide.p ? false : !x.a.r1 || (!x.a.c1 && !(src.full && col === 1) && x.p !== 'высотастроки')));
  tabFmtAdd(h, doc, bad ? [{ p: '*', a: TAB_ANY }] : list.map((x) => (other(x) ? { ...x, v: { k: 'unknown', text: wide.p } } : x)));
}

const FILL_KIND = { 'параметр': 'param', parameter: 'param', 'шаблон': 'template', template: 'template', 'текст': 'text', text: 'text' };

const tabHolds = (a, b) => (!a.r1 || (b.r1 >= a.r1 && b.r2 <= a.r2 && b.r1 > 0)) && (!a.c1 || (b.c1 >= a.c1 && b.c2 <= a.c2 && b.c1 > 0));
// Расшифровка of a cell; null — not known (a template's own parameter of it).
const tabDetails = (h, cell) => (!cell || cell.detail ? null : cell.details || h.UNDEF);
const tabSame = (x, a) => x.r1 === a.r1 && x.r2 === a.r2 && x.c1 === a.c1 && x.c2 === a.c2;
const TAB_AREA = {
  get(h, rec, l, put) {
    const a = rec.area, doc = rec.doc;
    switch (l) {
      case 'расшифровка': case 'details':
        if (!a.r1 !== !a.c1) h.fail('Поле объекта недоступно для чтения (Расшифровка)', h.hostNode);
        return a.r1 && tabOk(doc) ? tabDetails(h, tabCell(doc, a.r1, a.c1)) : null;
      case 'имя': case 'name': { const named = tabOk(doc) && hRaw(doc, 'names').find((x) => tabSame(x, a)); return h.str(named ? named.name : tabAreaName(a)); }
      case 'типзначения': case 'valuetype': { const held = tabOk(doc) ? tabFmtGet(h, doc, TAB_FORMAT.get('содержитзначение'), a) : null; return held && held.k === 'bool' && !held.v ? h.fail('Поле объекта недоступно для ' + (put ? 'записи' : 'чтения') + ' (ТипЗначения)', h.hostNode) : undefined; }
      case 'параметррасшифровки': case 'detailsparameter': { const x = a.r1 && a.c1 && tabOk(doc) ? tabCell(doc, a.r1, a.c1) : null; return x ? h.str(x.detail || '') : null; }
      case 'верх': case 'top': return h.num(a.r1);
      case 'низ': case 'bottom': return h.num(a.r2);
      case 'лево': case 'left': return h.num(a.c1);
      case 'право': case 'right': return h.num(a.c2);
      case 'текст': case 'text': case 'параметр': case 'parameter': case 'заполнение': case 'filltype': case 'значение': case 'value': {
        if (!tabOk(doc)) return null;
        const list = a.r1 && a.c1 && (a.r2 - a.r1 + 1) * (a.c2 - a.c1 + 1) <= 5000 ? (a.merged ? [[a.r1, a.c1]] : [...tabIn(a)]).map(([r, c]) => tabCell(doc, r, c)) : null;
        if (!list || list.includes(null)) return null;
        // The text of a parameter's cell is Неопределено until it is put out.
        if (/^(текст|text)$/.test(l) && list.every((x) => x.kind === 'param')) return h.UNDEF;
        // Nor has the cell of a text a parameter.
        if (/^(параметр|parameter)$/.test(l) && list.every((x) => x.kind === 'text')) return h.UNDEF;
        const f = (x) => (/^(параметр|parameter)$/.test(l) ? x.name || '' : /^(заполнение|filltype)$/.test(l) ? x.kind : /^(значение|value)$/.test(l) ? x.value : x.text);
        const v = f(list[0]);
        if (v == null || list.some((x) => f(x) !== v)) return null;
        if (/^(заполнение|filltype)$/.test(l)) return { k: 'enum', text: 'ТипЗаполненияОбластиТабличногоДокумента.' + { param: 'Параметр', template: 'Шаблон', text: 'Текст' }[v] };
        return typeof v === 'string' ? h.str(v) : v;
      }
      default: {
        const f = TAB_FORMAT.get(l);
        if (!f) return undefined;
        if (f.p === 'содержитзначение' && (!a.r1 || !a.c1)) h.fail('Поле объекта недоступно для чтения (СодержитЗначение)', h.hostNode);
        return tabOk(doc) ? tabFmtGet(h, doc, f, a) : null;
      }
    }
  },
  set(h, rec, l, value) {
    const a = rec.area, doc = rec.doc;
    const look = TAB_FORMAT.get(l);
    if (look) {
      if (!tabOk(doc)) return true;
      // The text of a value put before its format follows the format.
      if (look.p === 'формат' && a.r1 && a.c1 && (a.r2 - a.r1) * (a.c2 - a.c1) < 5000) for (const [r, c] of tabIn(a)) { const x = tabCell(doc, r, c); if (x && x.value) tabPut(h, doc, r, c, { ...x, text: value.k === 'str' ? h.format(h.force(x.value), value.v) : null }); }
      tabFmtSet(h, doc, look, a, value);
      return true;
    }
    if (l === 'типзначения' || l === 'valuetype') { const held = TAB_AREA.get(h, rec, l, true); if (held !== undefined) return true; return false; }
    if (l === 'параметррасшифровки' || l === 'detailsparameter') {
      if (!tabOk(doc)) return true;
      if (!a.r1 || !a.c1 || hStr(value) == null) { tabLost(h, doc); return true; }
      for (const [r, c] of a.merged ? [[a.r1, a.c1]] : tabIn(a)) { const was = tabCell(doc, r, c); if (!was) { tabLost(h, doc); return true; } tabPut(h, doc, r, c, { ...was, detail: value.v || undefined }); }
      return true;
    }
    const details = l === 'расшифровка' || l === 'details';
    if (details && !a.r1 !== !a.c1) h.fail('Поле объекта недоступно для записи (Расшифровка)', h.hostNode);
    if (!details && !/^(текст|text|параметр|parameter|заполнение|filltype|имя|name|значение|value)$/.test(l)) return false;
    if (!tabOk(doc)) return true;
    if (l === 'имя' || l === 'name') {
      const name = hStr(value);
      if (name == null) { tabLost(h, doc); return true; }
      // A name taken by another area stays its own; an empty one takes the name away.
      const names = hRaw(doc, 'names');
      if (names.some((x) => x.name.toLowerCase() === name.toLowerCase() && !tabSame(x, a))) return true;
      hSet(h, doc, 'names', hostRaw([...names.filter((x) => !tabSame(x, a)), ...(name ? [{ ...a, name }] : [])]));
      return true;
    }
    if (!a.r1 || !a.c1) { if (a.r1 || a.c1) tabLost(h, doc); return true; }
    const kind = /^(заполнение|filltype)$/.test(l) ? (value.k === 'enum' && FILL_KIND[value.text.replace(/^.*\./, '').toLowerCase()]) || null : undefined;
    if (kind === null) { tabLost(h, doc); return true; }
    let shown = null;
    if (/^(значение|value)$/.test(l)) {
      const holds = tabFmtGet(h, doc, TAB_FORMAT.get('содержитзначение'), a), format = tabFmtGet(h, doc, TAB_FORMAT.get('формат'), a);
      if (holds && holds.k === 'bool' && !holds.v) h.fail('Поле объекта недоступно для записи (Значение)', h.hostNode);
      shown = { text: format && format.v && value.k !== 'undef' ? h.format(value, format.v) : h.text(value) };
    }
    for (const [r, c] of a.merged ? [[a.r1, a.c1]] : tabIn(a)) {
      const was = tabCell(doc, r, c);
      if (!was) { tabLost(h, doc); return true; }
      const cell = details ? { ...was, details: value } : kind ? { ...was, kind, ...(kind === 'param' && !was.name && was.kind === 'text' && was.text ? { name: was.text, text: '' } : {}) } : /^(параметр|parameter)$/.test(l) ? (was.kind === 'text' ? { ...was, text: hStr(value) || '' } : { ...was, name: hStr(value) || '' }) : /^(значение|value)$/.test(l) ? { ...was, value, text: shown.text } : { ...was, text: h.text(value) };
      tabPut(h, doc, r, c, cell);
    }
    return true;
  },
  method(h, rec, l, args) {
    if (l === 'содержитобласть' || l === 'containsarea') {
      if (!args.length) h.fail('Недостаточно фактических параметров', h.hostNode);
      return args[0].host === TAB_AREA ? h.bool(args[0].doc === rec.doc && tabHolds(rec.area, args[0].area)) : null;
    }
    if (l === 'получитьвсерасшифровки' || l === 'getalldetails') {
      const a = rec.area, doc = rec.doc;
      if (!tabOk(doc) || [...doc.state].some(([k, v]) => k.startsWith('m:') && v.v)) return null;
      // Whole rows and columns give none, the cells go by columns (as 8.5.4 does).
      const cells = a.r1 && a.c1 ? [...tabCells(doc)].filter(([r, c]) => tabHolds(a, { r1: r, r2: r, c1: c, c2: c })) : [];
      const list = cells.sort((x, y) => x[1] - y[1] || x[0] - y[0]).map(([r, c]) => tabDetails(h, tabCell(doc, r, c)));
      return list.includes(null) ? null : h.array(list.filter((v) => v.k !== 'undef'));
    }
    if (l === 'объединить' || l === 'merge') { rec.area.merged = true; if (rec.area.r2 > hKnown(rec.doc, 'h')) hSet(h, rec.doc, 'h', hNum(rec.area.r2)); if (rec.area.c2 > hKnown(rec.doc, 'w')) hSet(h, rec.doc, 'w', hNum(rec.area.c2)); hSet(h, rec.doc, 'm:' + tabAreaName(rec.area), hostRaw(true)); tabJoin(h, rec.doc, rec.area, true); lookMerge(h, rec.doc, rec.area, true); return h.UNDEF; }
    if (l === 'обвести' || l === 'outline') {
      const a = rec.area, doc = rec.doc;
      if (!tabOk(doc)) return h.UNDEF;
      if (!a.r1 || !a.c1 || args.length > 4) { tabFmtAdd(h, doc, [{ p: '*', a: TAB_ANY }]); return h.UNDEF; }
      ['границаслева', 'границасверху', 'границасправа', 'границаснизу'].forEach((p, i) => { if (hOk(args[i])) tabFmtSet(h, doc, TAB_FORMAT.get(p), { ...a, ...[{ c2: a.c1 }, { r2: a.r1 }, { c1: a.c2 }, { r1: a.r2 }][i] }, args[i]); });
      return h.UNDEF;
    }
    if (l === 'сгруппировать' || l === 'group') {
      if (!rec.area.r1 === !rec.area.c1 && (rec.area.r1 || rec.area.c1)) h.fail('Неприемлемая для операции область.', h.hostNode);
      const a = rec.area, side = hOk(args[1]) && args[1].k === 'enum' && /\.(Конец|End)$/.test(args[1].text) ? 'End' : 'Begin';
      if (a.r1 && !a.c1) tabFold(h, rec.doc, 'rows', [[a.r1 - 1, a.r2 - 1, side]]); else if (a.c1 && !a.r1) tabFold(h, rec.doc, 'columns', [[a.c1 - 1, a.c2 - 1, side, 0]]);
      return h.UNDEF;
    }
    if (l === 'разгруппировать' || l === 'ungroup') {
      if (!rec.area.r1 === !rec.area.c1 && (rec.area.r1 || rec.area.c1)) h.fail('Неприемлемая для операции область.', h.hostNode);
      const a = rec.area, was = hRaw(rec.doc, 'folds'), key = a.r1 ? 'rows' : 'columns', [x, y] = a.r1 ? [a.r1 - 1, a.r2 - 1] : [a.c1 - 1, a.c2 - 1];
      if (was) hSet(h, rec.doc, 'folds', hostRaw({ ...was, [key]: was[key].filter((q) => q[0] !== x || q[1] !== y) }));
      return h.UNDEF;
    }
    if (l === 'разъединить' || l === 'undomerge') { hSet(h, rec.doc, 'm:' + tabAreaName(rec.area), hostRaw(false)); tabJoin(h, rec.doc, rec.area, false); lookMerge(h, rec.doc, rec.area, false); return h.UNDEF; }
    if (l === 'автовысотастроки' || l === 'установитьэлементуправления' || l === 'создатьформатстрок') return h.UNDEF;
    return undefined;
  },
};
const TAB_AREAS = {
  closed: true,
  // The named pictures are among them.
  items(h, rec) { const n = tabOk(rec.doc) && hRaw(rec.doc, 'names'); return n ? [...n, ...drawList(rec.doc).filter((x) => x.name)].sort((x, y) => x.name.localeCompare(y.name, 'ru')).map((a) => (a.type ? drawRec(h, rec.doc, a) : tabAreaRec(h, rec.doc, a))) : null; },
  get(h, rec, l) { if (!tabOk(rec.doc)) return null; const a = hRaw(rec.doc, 'names').find((x) => x.name.toLowerCase() === l); return a ? tabAreaRec(h, rec.doc, a) : drawNamed(h, rec.doc, l); },
  method(h, rec, l, args) {
    if (!tabOk(rec.doc)) return null;
    const names = hRaw(rec.doc, 'names');
    if (l === 'количество' || l === 'count') return h.num(names.length + drawList(rec.doc).filter((x) => x.name).length);
    if (l === 'найти' || l === 'find') { const n = hStr(args[0]); if (n == null) return null; const a = names.find((x) => x.name.toLowerCase() === n.toLowerCase()); return a ? tabAreaRec(h, rec.doc, a) : drawNamed(h, rec.doc, n) || h.UNDEF; }
    return undefined;
  },
};

// ---------- parameters ----------
const templateNames = (t) => [...String(t || '').matchAll(/\[([\p{L}_][\p{L}\d_]*)\]/gu)].map((m) => m[1]);
function tabParamNames(doc) {
  const out = new Map();
  // By the cells, the details of one right after it (checked in 1C 8.3.27).
  for (const [, , cell] of [...tabCells(doc)].sort((x, y) => x[0] - y[0] || x[1] - y[1])) for (const n of !cell ? [] : [...(cell.kind === 'param' ? [cell.name] : cell.kind === 'template' ? templateNames(cell.text) : []), cell.detail]) if (n && !out.has(n.toLowerCase())) out.set(n.toLowerCase(), n);
  return out;
}
// Параметры of a ТекстовыйДокумент: the names in the brackets of its text.
const TEXT_PARAMS = {
  closed: true,
  names: (rec) => (rec.doc.docText != null ? textParameters(rec.doc.docText) : rec.doc.templateText != null ? textParameters(rec.doc.templateText) : null),
  get(h, rec, l) {
    const names = TEXT_PARAMS.names(rec);
    if (!names) return null;
    return names.some((n) => n.toLowerCase() === l) ? (rec.doc.textParams && rec.doc.textParams.get(l) || { v: h.UNDEF }).v : undefined;
  },
  put(h, rec, l, v) { (rec.doc.textParams ||= new Map()).set(l, { v, num: v.k === 'num', text: v.k === 'undef' || v.k === 'null' ? '' : h.text(v) }); },
  set(h, rec, l, value, name) {
    const names = TEXT_PARAMS.names(rec);
    if (names && !names.some((n) => n.toLowerCase() === l)) h.fail('Поле объекта не обнаружено (' + name + ')', h.hostNode);
    TEXT_PARAMS.put(h, rec, l, h.force(value));
    return true;
  },
  method(h, rec, l, args) {
    const names = TEXT_PARAMS.names(rec), src = args[0];
    if (!names) return null;
    if (l === 'количество' || l === 'count') return h.num(names.length);
    if (l !== 'заполнить' && l !== 'fill') return undefined;
    for (const name of names) {
      const key = name.toLowerCase(), f = src && src.k === 'struct' ? src.map.get(key) : null;
      if (src && src.k === 'struct' ? f : src && !['undef', 'null'].includes(src.k)) TEXT_PARAMS.put(h, rec, key, h.force(f ? f.value : h.member(src, name)));
    }
    return h.UNDEF;
  },
};
/** A property of a ТекстовыйДокумент; undefined — not one of them. */
export function textDocProperty(h, doc, l) {
  if (doc.props.has(l)) return doc.props.get(l);
  switch (l) {
    case 'параметры': case 'parameters': { const r = hostRec(h, 'ПараметрыМакетаТекстовогоДокумента', TEXT_PARAMS, {}); r.doc = doc; return r; }
    case 'используемоеимяфайла': case 'usedfilename': return h.str('');
    case 'толькопросмотр': case 'readonly': return h.bool(false);
    case 'кодязыкамакета': case 'templatelanguagecode': return h.UNDEF;
    case 'разделительстрок': case 'lineseparator': return h.str('\n');
    case 'вывод': case 'output': return { k: 'enum', text: 'ИспользованиеВывода.Авто' };
    default: return undefined;
  }
}
const TAB_PARAMS = {
  closed: true,
  items: (h, rec) => (tabOk(rec.doc) ? [...tabParamNames(rec.doc).keys()].map((l) => rec.doc.state.get('p:' + l) || h.UNDEF) : null),
  get(h, rec, l) {
    if (!tabOk(rec.doc)) return null;
    if (!tabParamNames(rec.doc).has(l)) return undefined;
    return rec.doc.state.get('p:' + l) || h.UNDEF;
  },
  set(h, rec, l, value, name) {
    if (!tabOk(rec.doc)) return true;
    if (!tabParamNames(rec.doc).has(l)) h.fail('Поле объекта не обнаружено (' + name + ')', h.hostNode);
    hSet(h, rec.doc, 'p:' + l, value);
    return true;
  },
  method(h, rec, l, args) {
    if (!tabOk(rec.doc)) return l === 'заполнить' || l === 'fill' ? h.UNDEF : null;
    const names = tabParamNames(rec.doc);
    if (l === 'количество' || l === 'count') return h.num(names.size);
    if (/^(получить|get|установить|set)$/.test(l)) {
      const i = args[0] && args[0].k === 'num' ? args[0].v : null;
      if (i === null) return hOk(args[0]) && args[0].k !== 'unknown' ? h.fail("Несоответствие типов (параметр номер '1')", h.hostNode) : tabLost(h, rec.doc);
      const key = [...names.keys()][i];
      if (key === undefined) return h.fail('Значение индекса выходит за границы диапазона', h.hostNode);
      if (/^(получить|get)$/.test(l)) return rec.doc.state.get('p:' + key) || h.UNDEF;
      hSet(h, rec.doc, 'p:' + key, args[1] || h.UNDEF);
      return h.UNDEF;
    }
    if (l === 'заполнить' || l === 'fill') {
      const src = args[0];
      for (const [key, name] of names) {
        if (src && src.k === 'struct' && !src.open) { const f = src.map.get(key); if (f) hSet(h, rec.doc, 'p:' + key, h.force(f.value)); }
        else hSet(h, rec.doc, 'p:' + key, src && !['undef', 'null'].includes(src.k) ? h.member(src, name) : h.UNDEF);
      }
      return h.UNDEF;
    }
    return undefined;
  },
};
// The text a parameter's cell shows; null — not known.
function tabValueText(h, v, fmt, alone) {
  if (!v || v.k === 'undef' || v.k === 'null') return '';
  // A cell that is the parameter itself shows neither a zero nor an empty date; within a text they are shown.
  if (alone && !fmt && ((v.k === 'num' && h.text(v) === '0') || (v.k === 'date' && /^01\.01\.0001 0:00:00$/.test(h.text(v) || '')))) return '';
  // The format is of numbers, dates and booleans: the rest is shown as it is.
  return fmt && /^(num|date|bool)$/.test(v.k) ? h.format(v, fmt) : h.text(v);
}
function tabResolved(h, doc, was) {
  const own = tabResolvedText(h, doc, was);
  const details = was.detail ? doc.state.get('p:' + String(was.detail).toLowerCase()) : was.details;
  const { detail, ...cell } = own;
  return details ? { ...cell, details } : cell;
}
function tabResolvedText(h, doc, cell) {
  if (cell.kind === 'param') { const v = doc.state.get('p:' + String(cell.name).toLowerCase()); return { kind: 'text', text: tabValueText(h, v, cell.fmt, true), ...(v && v.k === 'num' ? { num: true } : {}) }; }
  if (cell.kind === 'template') {
    let bad = cell.text == null;
    const text = String(cell.text || '').replace(/\[([\p{L}_][\p{L}\d_]*)\]/gu, (m, n) => { const t = tabValueText(h, doc.state.get('p:' + n.toLowerCase()), cell.fmt); if (t == null) bad = true; return t; });
    return { kind: 'text', text: bad ? null : text };
  }
  return cell;
}

// The cells of an area as a document of their own.
function tabSlice(h, doc, a) {
  const out = newTabDoc(h);
  const r1 = a.r1 || 1, r2 = a.r1 ? a.r2 : hKnown(doc, 'h'), c1 = a.c1 || 1, c2 = a.c1 ? a.c2 : Infinity;
  let w = 0;
  for (const [r, c, cell] of tabCells(doc)) if (cell && r >= r1 && r <= r2 && c >= c1 && c <= c2) { out.state.set('c:' + (r - r1 + 1) + ':' + (c - c1 + 1), hostRaw(cell)); w = Math.max(w, c - c1 + 1); }
  for (const [k, v] of doc.state) if (k.startsWith('p:')) out.state.set(k, v);
  out.state.set('fmt', hostRaw(tabFmtPart(doc, a, 1, 1)));
  if (r2 - r1 < 20000) for (let r = r1; r <= r2; r++) {
    const own = tabJoined(doc, r).filter(([x1, x2, up, n]) => x1 >= c1 && x2 <= c2 && r - up >= r1 && r - up + n - 1 <= r2);
    if (own.length) out.state.set('mr:' + (r - r1 + 1), hostRaw(own.map(([x1, x2, up, n]) => [x1 - c1 + 1, x2 - c1 + 1, up, n])));
  }
  lookSlice(h, doc, out, a, Math.max(0, r2 - r1 + 1));
  drawSlice(h, doc, out, a);
  out.state.set('h', hNum(Math.max(0, r2 - r1 + 1)));
  out.state.set('w', hNum(a.c1 ? a.c2 - a.c1 + 1 : w));
  out.full = !a.c1;
  out.tall = !a.r1 && !!a.c1;
  if (a.name) out.state.set('names', hostRaw([{ name: a.name, r1: a.r1 ? 1 : 0, r2: a.r1 ? r2 - r1 + 1 : 0, c1: a.c1 ? 1 : 0, c2: a.c1 ? a.c2 - a.c1 + 1 : 0 }]));
  return out;
}

const TAB_DOC = {
  get(h, rec, l) {
    const size = (k) => (tabOk(rec) ? rec.state.get(k) : null);
    switch (l) {
      case 'высотатаблицы': case 'tableheight': return size('h');
      case 'ширинатаблицы': case 'tablewidth': return size('w');
      case 'параметры': case 'parameters': { if (!rec.params) { rec.params = hostRec(h, 'ПараметрыМакетаТабличногоДокумента', TAB_PARAMS, {}); rec.params.doc = rec; } return rec.params; }
      case 'области': case 'areas': { const r = hostRec(h, 'КоллекцияОбластейТабличногоДокумента', TAB_AREAS, {}); r.doc = rec; return r; }
      case 'рисунки': case 'drawings': { const r = hostRec(h, 'КоллекцияРисунковТабличногоДокумента', TAB_DRAWS, {}); r.doc = rec; return r; }
      case 'полесверху': case 'topmargin': case 'полеснизу': case 'bottommargin': case 'полеслева': case 'leftmargin': case 'полесправа': case 'rightmargin':
      case 'размерколонтитуласверху': case 'headersize': case 'размерколонтитуласнизу': case 'footersize': return rec.props.has(l) ? undefined : h.num(10);
      case 'размерстраницы': case 'pagesize': return rec.props.has(l) ? undefined : h.str('');
      // The paper is kept as it stands on end, whatever the orientation (8.3.27).
      case 'высотастраницы': case 'pageheight': case 'ширинастраницы': case 'pagewidth': {
        if (rec.props.has(l)) return undefined;
        const size = rec.props.get('размерстраницы') || rec.props.get('pagesize'), paper = PAGE_MM[String((size && hStr(h.a.force(size))) || 'A4').toUpperCase()] || (/^custom$/i.test((size && hStr(size)) || '') ? PAGE_MM.A4 : null);
        return paper ? h.num(paper[/^(высота|pageh)/.test(l) ? 1 : 0]) : null;
      }
      case 'фиксациясверху': case 'fixedtop': case 'фиксацияслева': case 'fixedleft': return rec.props.has(l) ? undefined : h.num(0);
      default: return undefined;
    }
  },
  method(h, rec, l, args) {
    switch (l) {
      case 'область': case 'area': case 'получитьобласть': case 'getarea': {
        if (!tabOk(rec)) return null;
        const drawn = (l === 'область' || l === 'area') && hStr(args[0]) ? drawNamed(h, rec, hStr(args[0]).trim()) : undefined;
        if (drawn) return drawn;
        const a = tabArea(rec, args);
        if (a === undefined) h.fail('Область не найдена: ' + args[0].v, h.hostNode);
        if (!a) return null;
        if (l === 'получитьобласть' || l === 'getarea') return tabSlice(h, rec, a);
        // Only a cell given by its two numbers is the merged area over it: Область(2, 3); by a name or by all the four it is itself (1C).
        const joined = hStr(args[0]) == null && !hOk(args[2]) && !hOk(args[3]) ? tabJoinedArea(rec, a) : null;
        const area = joined ? { ...joined, merged: true } : { ...a };
        const m = rec.state.get('m:' + tabAreaName({ ...a, name: '' }));
        if (m && m.v) area.merged = true;
        return tabAreaRec(h, rec, area);
      }
      case 'вывести': case 'put': case 'присоединить': case 'join': {
        const src = args[0];
        if (!src || src.host !== TAB_DOC || !tabOk(src) || !tabOk(rec)) return tabLost(h, rec);
        const last = hRaw(rec, 'last');
        // Columns joined to rows put out whole go to a place not followed.
        if ((l === 'присоединить' || l === 'join') && src.tall && last && last.full) return tabLost(h, rec);
        const beside = (l === 'присоединить' || l === 'join') && last && !last.full;
        const row = beside ? last.row : hKnown(rec, 'h') + 1, col = beside ? last.col + last.cols : 1;
        const rows = hKnown(src, 'h'), cols = hKnown(src, 'w');
        for (const [r, c, cell] of [...tabCells(src)]) if (cell) tabPut(h, rec, row + r - 1, col + c - 1, tabResolved(h, src, cell.kind === 'text' || cell.fmt ? cell : { ...cell, fmt: hStr(tabFmtGet(h, src, TAB_FORMAT.get('формат'), { r1: r, r2: r, c1: c, c2: c })) || undefined }));
        tabFmtPut(h, rec, src, row, col, rows);
        for (let r = 1; r <= rows; r++) { const own = tabJoined(src, r); if (own.length) hSet(h, rec, 'mr:' + (row + r - 1), hostRaw([...(col > 1 ? tabJoined(rec, row + r - 1) : []), ...own.map(([c1, c2, up, n]) => [c1 + col - 1, c2 + col - 1, up, n])])); }
        lookPut(h, rec, src, row, col, rows);
        drawPut(h, rec, src, row, col);
        hSet(h, rec, 'h', hNum(Math.max(hKnown(rec, 'h'), row + rows - 1)));
        hSet(h, rec, 'w', hNum(Math.max(hKnown(rec, 'w'), col + cols - 1)));
        hSet(h, rec, 'last', hostRaw({ row, col, cols, full: !!src.full }));
        if (rec.auto && !beside && rows) rec.auto.push([row, row + rows - 1, args[1] && args[1].k === 'num' ? args[1].v : 1]);
        const names = hRaw(src, 'names').map((n) => ({ name: n.name, r1: n.r1 && n.r1 + row - 1, r2: n.r2 && n.r2 + row - 1, c1: n.c1 && n.c1 + col - 1, c2: n.c2 && n.c2 + col - 1 }));
        if (names.length) hSet(h, rec, 'names', hostRaw([...hRaw(rec, 'names').filter((x) => !names.some((n) => n.name.toLowerCase() === x.name.toLowerCase())), ...names]));
        return tabAreaRec(h, rec, { r1: row, r2: row + rows - 1, c1: src.full ? 0 : col, c2: src.full ? 0 : col + cols - 1 });
      }
      case 'очистить': case 'clear': {
        for (const k of [...rec.state.keys()]) if (/^(?:[cpm]:|mr:|lr:|lw$)/.test(k)) h.jdelete(rec.state, k);
        hSet(h, rec, 'h', hNum(0)); hSet(h, rec, 'w', hNum(0)); hSet(h, rec, 'names', hostRaw([])); hSet(h, rec, 'last', hostRaw(null)); hSet(h, rec, 'lost', hostRaw(false)); hSet(h, rec, 'fmt', hostRaw([])); hSet(h, rec, 'dr', hostRaw([])); hSet(h, rec, 'pb', hostRaw([]));
        return h.UNDEF;
      }
      case 'найтитекст': case 'findtext': {
        const t = hStr(args[0]);
        // (Строка, Начало, Где, ИскатьПоСтрокам, ЯчейкаЦеликом, ИскатьВперед, ИгнорироватьРегистр)
        const flag = (i, or) => (!hOk(args[i]) || args[i].k === 'undef' ? or : args[i].k === 'bool' ? args[i].v : null);
        const byRows = flag(3, true), whole = flag(4, false), on = flag(5, true), loose = flag(6, false);
        const after = hOk(args[1]) ? args[1].area : null, where = hOk(args[2]) ? args[2].area : null;
        if (t == null || !tabOk(rec) || [byRows, whole, on, loose, after, where].includes(undefined) || [byRows, whole, on, loose].includes(null)) return null;
        const cells = [...tabCells(rec)].filter((x) => x[2]).sort((x, y) => (byRows ? x[0] - y[0] || x[1] - y[1] : x[1] - y[1] || x[0] - y[0]));
        if (cells.some((x) => x[2].text == null)) return null;
        if (!on) cells.reverse();
        const fold = (x) => (loose ? x.toLowerCase() : x), said = fold(t), past = (x) => { const d = byRows ? x[0] - after.r1 || x[1] - after.c1 : x[1] - after.c1 || x[0] - after.r1; return on ? d > 0 : d < 0; };
        const at = cells.find((x) => (whole ? fold(x[2].text) === said : fold(x[2].text).includes(said)) && (!after || past(x)) && (!where || ((!where.r1 || (x[0] >= where.r1 && x[0] <= where.r2)) && (!where.c1 || (x[1] >= where.c1 && x[1] <= where.c2)))));
        return at ? tabAreaRec(h, rec, { r1: at[0], r2: at[0], c1: at[1], c2: at[1] }) : h.UNDEF;
      }
      // The groups of rows put out between Начать… and Закончить…, by the level of each Вывести.
      case 'начатьавтогруппировкустрок': case 'startrowautogrouping': rec.auto = []; return h.UNDEF;
      case 'закончитьавтогруппировкустрок': case 'endrowautogrouping': {
        const rows = rec.auto || [], folds = [], top = Math.max(0, ...rows.map((x) => x[2]));
        rec.auto = null;
        for (let level = 2; level <= top; level++) {
          let open = null;
          for (const [a, b, own] of [...rows, [0, 0, 0]]) { if (own >= level) { if (open) open[1] = b - 1; else folds.push(open = [a - 1, b - 1, 'Begin']); } else open = null; }
        }
        tabFold(h, rec, 'rows', folds);
        return h.UNDEF;
      }
      case 'количествоуровнейгруппировокстрок': case 'rowgrouplevelcount': case 'количествоуровнейгруппировокколонок': case 'columngrouplevelcount': {
        const list = (hRaw(rec, 'folds') || { rows: [], columns: [] })[/стр|row/.test(l) ? 'rows' : 'columns'];
        const deep = Math.max(0, ...list.map((x) => list.filter((y) => y[0] <= x[0] && y[1] >= x[1] && (y[3] ?? 0) === (x[3] ?? 0)).length));
        return tabOk(rec) ? h.num(deep ? deep + 1 : 0) : null;
      }
      case 'получитьразмеробластиданныхповертикали': case 'getdataareaverticalsize': return tabOk(rec) ? h.num(hKnown(rec, 'h')) : null;
      case 'получитьразмеробластиданныхпогоризонтали': case 'getdataareahorizontalsize': return tabOk(rec) ? h.num(hKnown(rec, 'w')) : null;
      case 'рассчитатьразмерколонтитуласнизу': case 'calculatefootersize': case 'рассчитатьразмерколонтитуласверху': case 'calculateheadersize':
        return ['верхнийколонтитул', 'нижнийколонтитул', 'header', 'footer'].some((n) => rec.props.has(n)) ? null : h.num(0);
      case 'найтизначение': case 'findvalue': return tabOk(rec) && ![...tabCells(rec)].some((x) => x[2] && x[2].value !== undefined) ? h.UNDEF : null;
      case 'удалитьобласть': case 'deletearea': case 'вставитьобласть': case 'insertarea': {
        const given = /^(вст|ins)/.test(l), a = args[0] && args[0].area, to = given ? args[1] && args[1].area : a, way = args[given ? 2 : 1], src = args[0] && args[0].doc;
        // Without a shift the cells only lose what they hold.
        const shift = !hOk(way) ? '' : way.k !== 'enum' ? null : /(ПоВертикали|Vertical)$/i.test(way.text) ? 'v' : /(ПоГоризонтали|Horizontal)$/i.test(way.text) ? 'h' : '';
        if (!a || !to || !tabOk(rec) || !tabOk(src) || shift === null || (given ? args[1].doc : src) !== rec) return tabLost(h, rec);
        tabFmtLost(h, rec);
        const names = !hOk(args[3]) || args[3].k !== 'bool' || args[3].v;
        return (given ? editInsert(h, rec, a, src, to, shift, names) : editDelete(h, rec, a, shift)) ? h.UNDEF : tabLost(h, rec);
      }
      case 'проверитьвывод': case 'checkput': {
        const own = args[0], parts = own && own.k === 'array' ? own.items : own ? [own] : [];
        if (!tabOk(rec) || parts.some((x) => x.k === 'unknown' || x.k === 'lazy' || (x.host === TAB_DOC && !tabOk(x))) || (own && own.k === 'array' && own.conds && own.conds.some(Boolean))) return null;
        if (!own || parts.some((x) => x.host !== TAB_DOC)) h.fail("Несоответствие типов (параметр номер '1')", h.hostNode);
        const fits = pageFits(h, rec, parts);
        return fits === null ? null : h.bool(fits);
      }
      case 'вывестигоризонтальныйразделительстраниц': case 'puthorizontalpagebreak': if (tabOk(rec)) hSet(h, rec, 'pb', hostRaw([...(hRaw(rec, 'pb') || []), hKnown(rec, 'h')])); return h.UNDEF;
      case 'прочитать': case 'read': return tabLost(h, rec);
      case 'записать': case 'write': { const p = hStr(args[0]); if (p != null) h.writeFile(p, null); return h.UNDEF; }
      default:
        // The look, the groups of rows and the pages: the text stays.
        return /^(вывестигоризонтальный|вывестивертикальный|putverticalpage|puthorizontalpage|начать|закончить|start|end|показатьуровень|showrow|showcol|защитить|protect|показать$|show$|напечатать|print)/.test(l) ? h.UNDEF : undefined;
    }
  },
  // Rows of the text, the cells by tabs.
  describe(h, rec) {
    if (!tabOk(rec)) return null;
    const rows = [];
    for (const [r, c, cell] of tabCells(rec)) if (cell) (rows[r - 1] ||= [])[c - 1] = cell.kind === 'param' ? '<' + cell.name + '>' : cell.text == null ? '?' : cell.text;
    const text = Array.from({ length: hKnown(rec, 'h') }, (_, i) => Array.from(rows[i] || [], (x) => x || '').join('\t')).join('\n');
    return { text, unknown: [...tabCells(rec)].some((x) => x[2] && x[2].text == null) };
  },
};
export const tabIs = (x) => !!x && x.host === TAB_DOC;
