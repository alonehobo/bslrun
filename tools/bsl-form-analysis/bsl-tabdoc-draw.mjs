// Рисунки of a spreadsheet document and ПроверитьВывод: pictures go with the rows and columns they stand over
// (ПолучитьОбласть, Вывести, УдалитьОбласть), as 1C 8.3.27 answered on a made-up template (bsl-tabdoc-draw.test.mjs).
// «dr» raw [{ id, name, type, r1, o1, r2, o2, c1, p1, c2, p2, size, auto, pic, val, f, props }]: 0-based cells
// and offsets in them, a quarter of a point each; pic — { ref } | { data } | null.
import { hostRec, hostRaw, hRaw, hSet, hKnown, hStr } from './bsl-host.mjs';
import { lookRow, lookPart } from './bsl-tabdoc-look.mjs';
import { shTextWidth } from './bsl-dcs-sheet.mjs';

const DRAW_MM = 25.4 / 288, DRAW_AUTO = 45;
export const drawList = (doc) => hRaw(doc, 'dr') || [];
const drawSave = (h, doc, list) => hSet(h, doc, 'dr', hostRaw(list));
const drawNext = (list) => Math.max(0, ...list.map((x) => x.id)) + 1;
export const drawName = (x) => x.name || 'D' + x.id;

// ---------- with the cells ----------
/** The pictures wholly over an area (0 — every row or column), for the document made of it. */
export function drawSlice(h, doc, out, a) {
  const r = a.r1 ? a.r1 - 1 : 0, c = a.c1 ? a.c1 - 1 : 0;
  const within = (from, to, off, lo, hi) => !lo || (from >= lo - 1 && (to < hi || (to === hi && !off)));
  const own = drawList(doc).filter((x) => within(x.r1, x.r2, x.o2, a.r1, a.r2) && within(x.c1, x.c2, x.p2, a.c1, a.c2));
  if (own.length) out.state.set('dr', hostRaw(own.map((x, i) => ({ ...x, id: i + 1, r1: x.r1 - r, r2: x.r2 - r, c1: x.c1 - c, c2: x.c2 - c }))));
}
/** Вывести, Присоединить: a name belongs to the last one put out. */
export function drawPut(h, doc, src, row, col) {
  const own = drawList(src);
  if (!own.length) return;
  const was = drawList(doc), id = drawNext(was), taken = new Set(own.map((x) => x.name.toLowerCase()));
  drawSave(h, doc, [...was.map((x) => (x.name && taken.has(x.name.toLowerCase()) ? { ...x, name: '' } : x)), ...own.map((x, i) => ({ ...x, id: id + i, r1: x.r1 + row - 1, r2: x.r2 + row - 1, c1: x.c1 + col - 1, c2: x.c2 + col - 1 }))]);
}
// ---------- places ----------
const drawSeen = (h, doc) => !!h.a.options.look && hKnown(doc, 'h') !== undefined;
const drawWide = (doc, r) => { const cols = lookRow(doc, r + 1).cols; return (c) => (cols[c + 1] ?? 63) * 3; };
const drawTall = (doc) => (r) => { const own = lookRow(doc, r + 1); return own.h == null ? DRAW_AUTO : own.h * 3; };
const drawSum = (size, to) => { let all = 0; for (let i = 0; i < to; i++) all += size(i); return all; };
function drawAt(size, place) { let i = 0, left = Math.max(0, place); while (i < 20000 && size(i) <= left) left -= size(i++); return [i, Math.round(left)]; }
// The sides of a picture in quarters of a point.
function drawBox(doc, x) {
  const wide = drawWide(doc, x.r1), tall = drawTall(doc);
  const left = drawSum(wide, x.c1) + x.p1, top = drawSum(tall, x.r1) + x.o1;
  return { left, top, width: drawSum(wide, x.c2) + x.p2 - left, height: drawSum(tall, x.r2) + x.o2 - top };
}
function drawMove(doc, x, box) {
  const wide = drawWide(doc, x.r1), tall = drawTall(doc);
  const [c1, p1] = drawAt(wide, box.left), [c2, p2] = drawAt(wide, box.left + box.width), [r1, o1] = drawAt(tall, box.top), [r2, o2] = drawAt(tall, box.top + box.height);
  return { ...x, c1, p1, c2, p2, r1, o1, r2, o2 };
}

// ---------- a picture ----------
const DRAW_SIZES = { Stretch: 'Растянуть', Proportionally: 'Пропорционально', RealSize: 'РеальныйРазмер', RealSizeIgnoreScale: 'РеальныйРазмерИгнорироватьМасштаб', AutoSize: 'АвтоРазмер', Tile: 'Черепица' };
const DRAW_TYPES = { Picture: 'Картинка', Text: 'Текст', Line: 'Прямая', Rectangle: 'Прямоугольник', Ellipse: 'Эллипс', Object: 'Объект', Chart: 'Диаграмма', GanttChart: 'ДиаграммаГанта', PivotChart: 'СводнаяДиаграмма', Dendrogram: 'Дендрограмма', GeographicalSchema: 'ГеографическаяСхема', Group: 'Группа', Comment: 'Примечание' };
const drawEnum = (all, name, kind) => { const own = String(name || '').replace(/^.*\./, '').toLowerCase(), x = Object.entries(all).find(([en, ru]) => en.toLowerCase() === own || ru.toLowerCase() === own); return x ? (kind ? { k: 'enum', text: kind + '.' + x[1] } : x[0]) : null; };
const DRAW_SIDES = { 'лево': 'left', left: 'left', 'верх': 'top', top: 'top', 'ширина': 'width', width: 'width', 'высота': 'height', height: 'height' };
// What a picture of another kind has and this one has not.
const DRAW_TEXT = new Map('Маска Mask Объект Object Параметр Parameter Текст Text Заполнение FillType Шрифт Font ЦветТекста TextColor ГоризонтальноеПоложение HorizontalAlign ВертикальноеПоложение VerticalAlign РазмещениеТекста TextPlacement АвтоРазмер AutoSize Значение Value Формат Format ОриентацияТекста TextOrientation'.split(' ').map((n) => [n.toLowerCase(), n]));
const drawBytes = (v) => (v && v.bytes instanceof Uint8Array ? v.bytes : v && v.state && v.state.get('bytes') && v.state.get('bytes').v instanceof Uint8Array ? v.state.get('bytes').v : null);
const drawBase64 = (b) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
// A picture of the code for the page; null — an empty one or one not known.
function drawPicture(v) {
  const bytes = drawBytes(v) || (v && v.args && drawBytes(v.args[0]));
  if (bytes) return { data: drawBase64(bytes) };
  const own = v && v.k === 'enum' ? lookPart('Картинка', v) : null;
  return own && own.ref ? { ref: own.ref } : null;
}
function drawValue(h, x) {
  if (x.val) return x.val;
  const r = h.newRec('Картинка');
  r.exactType = true;
  if (x.pic && x.pic.data) r.bytes = Uint8Array.from(atob(x.pic.data), (c) => c.charCodeAt(0));
  else if (x.pic && x.pic.ref) return null;
  return r;
}
const drawFail = (h, name, way) => h.fail(`Поле объекта недоступно для ${way} (${name})`, h.hostNode);
const TAB_DRAW = {
  own: (rec) => drawList(rec.doc).find((x) => x.id === rec.drawn),
  get(h, rec, l) {
    const x = TAB_DRAW.own(rec);
    if (!x) return null;
    if (DRAW_SIDES[l]) return drawSeen(h, rec.doc) ? h.number(String(Number((drawBox(rec.doc, x)[DRAW_SIDES[l]] * DRAW_MM).toPrecision(15)))) : null;
    if (x.props && x.props[l]) return x.props[l];
    if (x.type !== 'Text' && DRAW_TEXT.has(l)) drawFail(h, DRAW_TEXT.get(l), 'чтения');
    switch (l) {
      case 'имя': case 'name': return h.str(drawName(x));
      case 'типрисунка': case 'drawingtype': return drawEnum(DRAW_TYPES, x.type, 'ТипРисункаТабличногоДокумента');
      case 'картинка': case 'picture': return x.type === 'Picture' ? drawValue(h, x) : drawFail(h, 'Картинка', 'чтения');
      case 'размеркартинки': case 'picturesize': return drawEnum(DRAW_SIZES, x.size, 'РазмерКартинки');
      case 'расшифровка': case 'details': return h.UNDEF;
      case 'параметррасшифровки': case 'detailsparameter': return h.str('');
      case 'защита': case 'protection': case 'выводитьнапечать': case 'print': case 'границаслева': case 'leftborder': case 'границасверху': case 'topborder': case 'границасправа': case 'rightborder': case 'границаснизу': case 'bottomborder': return h.bool(true);
      case 'гиперссылка': case 'hyperlink': return h.bool(false);
      case 'узор': case 'pattern': return { k: 'enum', text: 'ТипУзораТабличногоДокумента.БезУзора' };
      case 'цветлинии': case 'linecolor': return (x.f || {}).border ? null : h.look('Цвет', []);
      case 'цветфона': case 'backcolor': return (x.f || {}).bg ? null : h.look('Цвет', []);
      case 'линия': case 'line': return null;
      default: return x.type === 'Text' && DRAW_TEXT.has(l) ? null : undefined;
    }
  },
  set(h, rec, l, value) {
    const list = drawList(rec.doc), x = TAB_DRAW.own(rec);
    if (!x) return true;
    const put = (own) => drawSave(h, rec.doc, list.map((y) => (y === x ? { ...x, ...own } : y)));
    const side = DRAW_SIDES[l];
    if (side) {
      if (value.k === 'num' && drawSeen(h, rec.doc)) put(drawMove(rec.doc, x, { ...drawBox(rec.doc, x), [side]: Math.round(value.v / DRAW_MM) }));
      return true;
    }
    if (l === 'имя' || l === 'name') {
      const own = hStr(value), taken = [...list.filter((y) => y !== x).map(drawName), ...(hRaw(rec.doc, 'names') || []).map((a) => a.name)];
      if (own && !taken.some((n) => n.toLowerCase() === own.toLowerCase())) put({ name: own });
      return true;
    }
    if (l === 'картинка' || l === 'picture') { put({ val: value, pic: drawPicture(value) }); return true; }
    if (l === 'размеркартинки' || l === 'picturesize') { const size = value.k === 'enum' && drawEnum(DRAW_SIZES, value.text); if (size) put({ size }); return true; }
    if (x.type !== 'Text' && DRAW_TEXT.has(l)) drawFail(h, DRAW_TEXT.get(l), 'записи');
    if (TAB_DRAW.get(h, rec, l) === undefined) return false;
    put({ props: { ...x.props, [l]: value } });
    return true;
  },
  method(h, rec, l, args) {
    if (l !== 'расположить' && l !== 'place') return undefined;
    const x = TAB_DRAW.own(rec), a = args[0] && args[0].area;
    if (x && a) drawSave(h, rec.doc, drawList(rec.doc).map((y) => (y === x ? { ...x, r1: Math.max(0, a.r1 - 1), o1: 0, c1: Math.max(0, a.c1 - 1), p1: 0, r2: a.r1 ? a.r2 : hKnown(rec.doc, 'h') || 0, o2: 0, c2: a.c1 ? a.c2 : hKnown(rec.doc, 'w') || 0, p2: 0 } : y)));
    return h.UNDEF;
  },
};
export function drawRec(h, doc, x) { const r = hostRec(h, 'РисунокТабличногоДокумента', TAB_DRAW, {}); r.doc = doc; r.drawn = x.id; return r; }
/** The picture of a document by its own name; undefined — there is no such one. */
export function drawNamed(h, doc, name) { const x = drawList(doc).find((y) => y.name && y.name.toLowerCase() === String(name).toLowerCase()); return x ? drawRec(h, doc, x) : undefined; }
export const TAB_DRAWS = {
  closed: true,
  items: (h, rec) => (hRaw(rec.doc, 'lost') === false ? drawList(rec.doc).map((x) => drawRec(h, rec.doc, x)) : null),
  fields: (h, rec) => drawList(rec.doc).map((x) => [drawName(x), drawRec(h, rec.doc, x)]),
  get(h, rec, l) { if (hRaw(rec.doc, 'lost') !== false) return null; const x = drawList(rec.doc).find((y) => drawName(y).toLowerCase() === l); return x ? drawRec(h, rec.doc, x) : undefined; },
  method(h, rec, l, args) {
    const list = drawList(rec.doc);
    if (hRaw(rec.doc, 'lost') !== false) return null;
    switch (l) {
      case 'количество': case 'count': return h.num(list.length);
      case 'индекс': case 'indexof': return h.num(args[0] && args[0].doc === rec.doc ? list.findIndex((x) => x.id === args[0].drawn) : -1);
      case 'получить': case 'get': { const i = args[0] && args[0].k === 'num' ? args[0].v : null; if (i === null) return null; return list[i] ? drawRec(h, rec.doc, list[i]) : h.fail('Индекс находится за границами массива', h.hostNode); }
      case 'очистить': case 'clear': drawSave(h, rec.doc, []); return h.UNDEF;
      case 'удалить': case 'delete': {
        const given = args[0], said = hStr(given);
        const own = said !== null ? list.find((x) => drawName(x).toLowerCase() === said.toLowerCase()) : given && given.host === TAB_DRAW && given.doc === rec.doc ? list.find((x) => x.id === given.drawn) : null;
        if (own) drawSave(h, rec.doc, list.filter((x) => x !== own)); else if (given && given.k !== 'unknown') h.fail('Объект не найден', h.hostNode);
        return h.UNDEF;
      }
      case 'добавить': case 'add': {
        const type = args[0] && args[0].k === 'enum' ? drawEnum(DRAW_TYPES, args[0].text) : null;
        if (!type) return null;
        const x = { id: drawNext(list), name: '', type, r1: 0, o1: 0, r2: 0, o2: 0, c1: 0, p1: 0, c2: 0, p2: 0, size: 'Stretch', auto: false, pic: null, f: {} };
        drawSave(h, rec.doc, [...list, x]);
        return drawRec(h, rec.doc, x);
      }
      default: return undefined;
    }
  },
};

// ---------- pages ----------
export const PAGE_MM = { A3: [297, 420], A4: [210, 297], A5: [148, 210], A6: [105, 148], LETTER: [215.9, 279.4], LEGAL: [215.9, 355.6] };
const pageProp = (doc, ...names) => { for (const n of names) { const v = doc.props.get(n); if (v) return v; } return null; };
const pageNum = (doc, d, ...names) => { const v = pageProp(doc, ...names); return !v ? d : v.k === 'num' ? v.v : null; };
// A row without a height of its own takes the lines of its texts: a wrapped one by the width of its cell.
function pageRow(h, doc, r) {
  const row = lookRow(doc, r);
  if (row.h != null) return row.h * 3;
  let most = 0;
  for (let c = 1; c <= (hKnown(doc, 'w') || 0); c++) {
    const x = doc.state.get('c:' + r + ':' + c), cell = x && x.v, own = row.cells.get(c) || {}, f = { ...row.all, ...own.f }, text = cell && cell.kind === 'text' ? cell.text : '';
    if (!text || own.rs > 1) continue;
    const px = Math.round((((f.font && f.font.size) || 8) * 96) / 72), bold = !!(f.font && f.font.b);
    let lines = 0, wide = -4;
    for (let i = 0; i < (own.cs || 1); i++) wide += row.cols[c + i] ?? 63;
    for (const line of String(text).split('\n')) {
      lines++;
      if (f.wrap !== 'Wrap') continue;
      let at = '';
      for (const word of line.split(' ')) { const next = at ? at + ' ' + word : word; if (at && shTextWidth(next, px, bold) > wide) { lines++; at = word; } else at = next; }
    }
    most = Math.max(most, lines * (Math.ceil(px * 1.15) + 1));
  }
  // On paper a line is a little lower than on the screen: 70 of them go to a page of A4.
  const all = most ? (most + 1) * 3 : DRAW_AUTO;
  return (row.max ? Math.min(all, row.max * 3) : all) * 0.996;
}
/** ПроверитьВывод: whether areas fit in what is left of the page; null — not known. */
export function pageFits(h, doc, parts) {
  const size = pageProp(doc, 'размерстраницы', 'pagesize'), side = pageProp(doc, 'ориентациястраницы', 'pageorientation');
  const own = [pageNum(doc, 0, 'ширинастраницы', 'pagewidth'), pageNum(doc, 0, 'высотастраницы', 'pageheight')], known = PAGE_MM[String((size && hStr(size)) || 'A4').toUpperCase()] || (size && /^custom$/i.test(hStr(size) || '') ? PAGE_MM.A4 : null);
  const paper = !known || own.includes(null) ? null : size && /^custom$/i.test(hStr(size) || '') ? known.map((x, i) => own[i] || x) : known, top = pageNum(doc, 10, 'полесверху', 'topmargin'), bottom = pageNum(doc, 10, 'полеснизу', 'bottommargin');
  const left = pageNum(doc, 10, 'полеслева', 'leftmargin'), right = pageNum(doc, 10, 'полесправа', 'rightmargin'), scale = pageNum(doc, 100, 'масштабпечати', 'printscale'), auto = pageProp(doc, 'автомасштаб', 'fittopage');
  if (!h.a.options.look || !paper || [top, bottom, left, right, scale].includes(null) || (auto && auto.k !== 'bool')) return null;
  const [wide, tall] = side && /(Ландшафт|Landscape)$/i.test(side.text || '') ? [paper[1], paper[0]] : paper, all = [doc, ...parts];
  let k = (scale || 100) / 100;
  if (auto && auto.v) {
    const most = Math.max(1, ...all.map((d) => { // Each row is of a set of columns of its own.
      const seen = new Map();
      for (let r = 1; r <= Math.max(1, hKnown(d, 'h') || 0); r++) { const cols = lookRow(d, r).cols; if (!seen.has(cols)) { let w = 0; for (let c = 1; c <= (cols.length > 1 ? cols.length - 1 : hKnown(d, 'w') || 0); c++) w += cols[c] ?? 63; seen.set(cols, w); } }
      return Math.max(...seen.values()); }));
    k = Math.min(1, ((wide - left - right) * 96) / 25.4 / most);
  }
  const page = (tall - top - bottom) / DRAW_MM / k, breaks = new Set(hRaw(doc, 'pb') || []);
  let at = 0;
  for (let r = 1; r <= hKnown(doc, 'h'); r++) { const own = pageRow(h, doc, r); if (at && (breaks.has(r - 1) || at + own > page)) at = 0; at += own; }
  if (breaks.has(hKnown(doc, 'h'))) at = 0;
  for (const d of parts) for (let r = 1; r <= hKnown(d, 'h'); r++) at += pageRow(h, d, r);
  return at <= page;
}
