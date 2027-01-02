// How a report of a data composition scheme looks: the settings of a variant put out into a spreadsheet document
// over rows given or made up, with no 1C and no base. The layout, the looks and the widths follow what 1C gives
// (dcs-sheet.1c.json); what is not followed is told in notes, the rest is still shown.
//
//   dcsSheet(h, { xml, variant, rows, looks, look, filter, limit })
//     variant  the name of the settings variant; the first one by default
//     rows     [{ field: value of the interpreter }] — all data sets together; none: made up (dcsSamples)
//     looks    { name: areas } — the appearance templates (dcsLookOf reads one of its XML); look — one to use for all
//     filter   whether the filter of the settings applies to the rows (made up ones are all shown)
//   -> { blocks: [{ widths, rows: [{ h, cells }], columns: [{ fields, width }] }], fixed, notes, variants, look, lookMissing, xml }
//   dcsSheetOf(h, plan, external) — the same of the scheme and the settings a run of the code has; what is not
//     followed is an unknown (DcUnknown with the reason), never a sheet that differs from 1C's in silence.
//   A cell: { t, f, w (columns), h (rows), field, part } — f: the appearance by the names of its parameters.
import { DcXml, dcTitle, dcNode, dcReadFilter, dcFilterTest, dcEval, dcParse, dcRefOrder, dcKey, dcTry, dcUnknown, dcXmlPlain, dcXmlType, dcPlainOf, dcRows, dcFilterFields, dcAllFields, dcTypesOf, dcPresOf, dcOrdersOf, dcOrderKeys, dcFolderTitle, dcShown, dcNames, shLook, dcReadTemplates, dcTemplatesOf, dcCrossTemplate, dcFail, dcAttrOf, dcXmlEdge, dcPeriodDates, dcPeriodFrom, dcParentOf, DC_PERIOD_ADDS, dcUserFields, dcReadUserFields } from './bsl-dcs.mjs';
import { dcTypeText, dcDataParams, dcDayOnly, dcListText, dcLooksAround, dcPlaces, dcScaleOf } from './bsl-dcs-functions.mjs';
import { dcAsksBalance, dcBalances, dcRoleOf } from './bsl-dcs-balance.mjs';
import { periodDays } from './bsl-period.mjs';
import { xmlNodes } from './bsl-xml.mjs';
import { CHART_KINDS, chartOfParts, chartPalette, chartShade } from './bsl-chart.mjs';
import { ConfigIndex } from './config-index.mjs';
import { FormAnalyzer } from './form-interpreter.mjs';

// What cannot be computed or read here is null: the look of a report is shown without it.
const shTry = (f) => { try { return dcTry(f); } catch { return null; } };

// ---------- the appearance ----------
/** An appearance template ({ area: { level: look } }) of its XML; null — not one. */
export function dcsLookOf(text) {
  const nodes = xmlNodes(String(text).replace(/^\uFEFF/, '')), i = nodes.findIndex((n) => n.t === 'start');
  if (i < 0 || nodes[i].local !== 'AppearanceTemplate') return null;
  const x = new DcXml(nodes, i), out = {};
  for (const k of x.kids(i)) {
    // 1C applies an area even when its own use is off.
    if (x.nodes[k].local !== 'item') continue;
    const area = {}, v = x.kid(k, 'value');
    if (v !== undefined) for (const l of x.kids(v)) if (x.nodes[l].local === 'item') area[Number(x.text(x.kid(l, 'level'))) || 0] = shLook(x, x.kid(l, 'appearance'));
    out[x.text(x.kid(k, 'parameter'))] = area;
  }
  return out;
}
// The look of an area at a level: that level's own, else the common one (0).
const shArea = (look, area, level) => { const a = look && look[area]; return a ? a[level] || a[0] || {} : {}; };

// ---------- the scheme ----------
const SH_TITLE = dcTitle;
function shSettings(h, x, i, kind) {
  const n = { kind, use: true, name: '', by: [], selection: [], order: [], looks: [], out: {}, filter: null, params: [], items: [], rows: [], columns: [] };
  if (i === undefined) return n;
  const used = (k) => x.text(x.kid(k, 'use')) !== 'false';
  const items = (k) => x.kids(k).filter((j) => x.nodes[j].local === 'item');
  const select = (list) => list.filter(used).map((j) => {
    const type = x.type(j), title = x.words(x.kid(j, 'lwsTitle') ?? x.kid(j, 'title')).v;
    if (type === 'SelectedItemAuto') return { auto: true };
    if (type === 'SelectedItemFolder') return { folder: title, of: x.text(x.kid(j, 'field')), placement: x.text(x.kid(j, 'placement')) || 'Auto', items: select(items(j)) };
    return { path: x.text(x.kid(j, 'field')), title };
  });
  const filter = (k) => { const f = dcNode('filter'); for (const j of items(k)) dcReadFilter(h, x, j, f.p.items); return f.p.items.items; };
  for (const k of x.kids(i)) {
    const name = x.nodes[k].local;
    if (name === 'use') n.use = x.text(k) !== 'false';
    else if (name === 'name') n.name = x.text(k);
    else if (name === 'objectID') n.id = x.text(k);
    else if (name === 'settings' && kind === 'nested') n.inner = shSettings(h, x, k, 'settings');
    else if (name === 'selection') n.selection = select(items(k));
    else if (name === 'userFields') n.user = dcReadUserFields(h, x, k);
    else if (name === 'filter') { n.filter = filter(k); }
    else if (name === 'order') n.order = items(k).filter(used).map((j) => (x.type(j) === 'OrderItemAuto' ? { auto: true } : { path: x.text(x.kid(j, 'field')), desc: x.text(x.kid(j, 'orderType')) === 'Desc' }));
    else if (name === 'groupItems') n.by = items(k).filter(used).map((j) => (x.type(j) === 'GroupItemAuto' ? { auto: true } : { path: x.text(x.kid(j, 'field')), type: x.text(x.kid(j, 'groupType')), add: x.text(x.kid(j, 'periodAdditionType')), from: shEdge(h, x, x.kid(j, 'periodAdditionBegin')), to: shEdge(h, x, x.kid(j, 'periodAdditionEnd')) }));
    else if (name === 'outputParameters') { const read = (j) => { if (used(j)) n.out[x.text(x.kid(j, 'parameter'))] = dcXmlPlain(x, x.kid(j, 'value') ?? j); items(j).forEach(read); }; items(k).forEach(read); }
    else if (name === 'dataParameters') for (const j of items(k)) n.params.push({ name: x.text(x.kid(j, 'parameter')), use: used(j), ...shGiven(h, x, x.kid(j, 'value')) });
    else if (name === 'conditionalAppearance') for (const j of items(k)) {
      if (!used(j)) continue;
      const sel = x.kid(j, 'selection'), f = x.kid(j, 'filter');
      n.looks.push({ fields: sel === undefined ? [] : items(sel).filter(used).map((s) => x.text(x.kid(s, 'field')).toLowerCase()), filter: f === undefined ? [] : filter(f), look: shLook(x, x.kid(j, 'appearance')),
        not: new Set(x.kids(j).filter((s) => /^useIn/.test(x.nodes[s].local) && x.text(s) === 'DontUse').map((s) => x.nodes[s].local)) });
    } else if (name === 'item') {
      const kind = { '': 'group', StructureItemGroup: 'group', StructureItemTable: 'table', StructureItemChart: 'chart', StructureItemNestedObject: 'nested' }[x.type(k)];
      if (kind) n.items.push(shSettings(h, x, k, kind));
    } else if (/^(row|column|point|series)$/.test(name)) n[{ row: 'rows', column: 'columns', point: 'rows', series: 'columns' }[name]].push(shSettings(h, x, k, 'group'));
  }
  return n;
}
const shEdge = (h, x, at) => (at === undefined ? null : shTry(() => dcXmlEdge(x, h, at)));
const SH_GROUP_KINDS = { 'Иерархия': 'Hierarchy', 'ТолькоИерархия': 'HierarchyOnly' };
const shGiven = (h, x, at) => (at === undefined ? { value: { k: 'undef' }, shown: { k: 'undef' } } : { value: x.value(h, at), shown: shParam(h, x, at) });
function shSchema(h, text) {
  const nodes = xmlNodes(String(text).replace(/^\uFEFF/, '')), i = nodes.findIndex((n) => n.t === 'start');
  return i < 0 || nodes[i].local !== 'DataCompositionSchema' ? null : shSchemaAt(h, new DcXml(nodes, i), i);
}
function shSchemaAt(h, x, i) {
  const s = { x, sets: [], calcs: [], totals: [], params: [], variants: [], fields: new Map(), folders: new Map(), templates: dcReadTemplates(x, i), nested: new Map() };
  const field = (path, own) => { const l = path.toLowerCase(); s.fields.set(l, { path, title: '', look: {}, type: null, ...s.fields.get(l), ...own }); };
  const orders = (k) => x.kids(k).filter((q) => x.nodes[q].local === 'orderExpression').map((q) => ({ expr: x.text(x.kid(q, 'expression')), desc: x.text(x.kid(q, 'orderType')) === 'Desc' })).filter((o) => o.expr.trim());
  const own = (k) => { const title = x.words(x.kid(k, 'title')).v, type = dcXmlType(x, x.kid(k, 'valueType')), look = shLook(x, x.kid(k, 'appearance')); return { ...(title ? { title } : {}), ...(type ? { type } : {}), ...(Object.keys(look).length ? { look } : {}), ...(x.text(x.kid(k, 'presentationExpression')).trim() ? { pres: x.text(x.kid(k, 'presentationExpression')).trim() } : {}), ...(orders(k).length ? { orders: orders(k) } : {}) }; };
  const set = (k) => {
    const query = x.text(x.kid(k, 'query'));
    if (x.type(k) === 'DataSetQuery' && x.text(x.kid(k, 'autoFillFields')) !== 'false') for (const c of shColumns(h, query)) field(c, { query: true });
    // The words of a union go over the ones of its sets.
    for (const f of x.kids(k)) if (x.nodes[f].local === 'item') set(f);
    for (const f of x.kids(k)) if (x.nodes[f].local === 'field' && x.type(f) === 'DataSetFieldFolder') s.folders.set(x.text(x.kid(f, 'dataPath')).toLowerCase(), x.words(x.kid(f, 'title')).v);
    for (const f of x.kids(k)) {
      if (x.nodes[f].local === 'field' && x.type(f) === 'DataSetFieldField') field(x.text(x.kid(f, 'dataPath')) || x.text(x.kid(f, 'field')), { ...own(f), ...(x.kid(f, 'role') !== undefined ? { role: dcRoleOf((n) => x.text(x.kid(x.kid(f, 'role'), n))) } : {}), ...(x.type(k) === 'DataSetUnion' ? {} : { query: x.type(k) === 'DataSetQuery' }) });
    }
  };
  const folded = () => { for (const f of s.fields.values()) if (!f.title) f.title = dcFolderTitle([...s.folders], f.path); };
  for (const k of x.kids(i)) {
    const name = x.nodes[k].local, words = (n) => x.text(x.kid(k, n));
    if (name === 'dataSet') set(k);
    else if (name === 'nestedSchema') { const at = x.kid(k, 'schema'); if (at !== undefined) s.nested.set(words('name'), shSchemaAt(h, x, at)); }
    else if (name === 'calculatedField') field(words('dataPath'), { ...own(k), expr: words('expression'), query: true });
    else if (name === 'totalField') s.totals.push({ l: words('dataPath').toLowerCase(), expr: words('expression'), groups: x.kids(k).filter((g) => x.nodes[g].local === 'group').map((g) => shMark(x.text(g))) });
    else if (name === 'parameter') s.params.push({ name: words('name'), title: x.words(x.kid(k, 'title')).v, type: dcXmlType(x, x.kid(k, 'valueType')), ...shGiven(h, x, x.kid(k, 'value')), hidden: words('useRestriction') === 'true', avail: x.kids(k).filter((q) => x.nodes[q].local === 'availableValue').map((q) => ({ value: x.value(h, x.kid(q, 'value')), text: x.words(x.kid(q, 'presentation')).v })) });
    else if (name === 'settingsVariant') s.variants.push({ name: words('name'), title: x.words(x.kid(k, 'presentation')).v || words('name'), at: x.kid(k, 'settings') });
    else if (name === 'defaultSettings' && !s.variants.length) s.variants.push({ name: '', title: '', at: k });
  }
  folded();
  return s;
}
// The columns the query of a set gives; none when it is not read.
function shColumns(h, query) {
  const core = h.sdbl();
  if (!core || !query.trim()) return [];
  let plain = '', depth = 0;
  for (let i = 0; i < query.length; i++) { const c = query[i]; if (c === '"' && !depth) { const e = query.indexOf('"', i + 1); plain += query.slice(i, e < 0 ? query.length : e + 1); i = e < 0 ? query.length : e; } else if (c === '{') depth++; else if (c === '}') { depth--; plain += ' '; } else if (!depth) plain += c; }
  try {
    const list = core.parseSdbl(plain).queries.filter((q) => q.type === 'Select'), last = list[list.length - 1];
    return last ? last.fields.map((f) => { const e = f.expression; return f.alias || (e && e.type === 'Identifier' && e.name !== '*' ? e.name : e && e.type === 'CompoundIdentifier' && e.parts[e.parts.length - 1] !== '*' ? e.parts.join('.').replace(/^[^.]*\./, '').replace(/\./g, '') : ''); }).filter(Boolean) : [];
  } catch { return []; }
}

// ---------- widths ----------
// Advances of Arial as GDI gives them at 96 dpi for 8 and 10 points (text of the cells), a character each in base 36.
const SH_CHARS = ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~«»—–№АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдежзийклмнопрстуфхцчшщъыьэюяЁё';
const SH_ADVANCE = { '15b': '44788db4556945448888888888449999f9bbba9cb48b9dbcacbaab9daa8545985898995994484c999968599b878646988f8h9bb9bae9bb9bdbcbaba9eabbeedfbbfb8996a9a7998ab9999867e899ccbd98d9a9', '16': '45699eb3556945449999999999449999gbbccbacb38b9dbcbcbb9bbfb99444795998994984383d899958487b777535999g9hbbb9bbeacc9bdbcbbc9abbcadedebcgc999699a78878b8989877d798bbac98c9b9', '19': '567bbhd4667b5655bbbbbbbbbb55bbbbjddeedcfd6adbfdfdfedcddjdcc5557b6ababb6ba4494gabbb6a5a9d999666bbbjbkdcdaddibeebcfdfddeccededhhfhdejeaba7bbe9aa8adab9ba89g9baeecebaeadb', '21': '667ccje4778c6766cccccccccc66ccccldeffedge6bechegegfecedleed6668c7cbbbc6bb54a4gbcbb7b6bbfab9767ccclcndeebeejdffcehegeefcdgegeikhjeflfccb8cceabb9bdbcabbabhacbggdfbbgbec', '11': '32466a72444634336666666666336666b8777668725768786877678a7873335646666646622528666646366a666424666b6d877686c79977878767678776aa8978b86674668566568666666686668878668666', '11b': '33566983444634336666666666336667b878766873677a787877778a777434664676774773373b777757476a666434666b6d887686b77778a78878779788bbab88b76775779577678777765696769989669667', '13': '43577c92445844447777777777448887d999998a93697b9a9a99799d797444574777773773373b7777474759777434877d7e999799b89989b9a99978b7a9bbab89d9777587967767977777579777bc8977a797', '13b': '44677a93445844447777777777448888d999988a94798b9a9a99899d987444874887884884474c888856487b877535877d7e999798c89989b9a99988c9a9ccbd99d9888588a7887898888767c888aa9b87b888', '24b': '77bddih6889e7877dddddddddd77eeefnhhhhgfjh7dhflhigihgfhgngfe878ed8dfdfd8ff77d7lffff9d8fdjddc979eddodrhhhehglfhhfhlhihghfflgihpplnhhphdffafdhcffcfjffffdbdldfellilfdlegd', em: 'ft ft k7 vn vn 1el 11y av iy iy m5 x8 ft iy ft ft vn vn vn vn vn vn vn vn vn vn ft ft x8 x8 x8 vn 1lr 11y 11y 153 153 11y yr 189 153 ft sg 11y vn 1be 153 189 11y 189 153 11y yr 153 11y 1hp 11y 11y yr ft ft ft qp vn iy vn vn sg vn vn ft vn vn cn cn sg cn 1be vn vn vn vn iy sg ft vn sg 153 sg sg sg j0 es j0 x8 vn vn 1kw vn 1p1 11y 11c 11y ut 12j 11y 1gj yd 14w 14w x5 11c 1be 153 189 14w 11y 153 yr 105 179 11y 163 11x 1g5 1hc 191 1ed 11c 14w 1lh 153 vn wl u8 kr x7 vn 122 q3 vs vs ow x7 134 vf vn ut vn sg q2 sg 1at sg wl tn 19n 1at zk 14w tn t1 16o ut 11y vn', emb: 'ft iy qz vn vn 1el 153 dj iy iy m5 x8 ft iy ft ft vn vn vn vn vn vn vn vn vn vn iy iy x8 x8 x8 yr 1jh 153 153 153 153 11y yr 189 153 ft vn 153 yr 1be 153 189 11y 189 153 11y yr 153 11y 1hp 11y 11y yr iy ft iy x8 vn iy vn yr vn yr vn iy yr yr ft ft vn ft 1el yr yr yr yr m5 vn iy yr vn 189 vn vn sg m5 fx m5 x8 vn vn 1kw vn 1rf 153 14w 153 w9 14j 11y 1ff zn 14w 14w yq 13x 1be 153 189 14w 11y 153 yr ze 1ck 11y 15k 13z 1l6 1lz 1dh 1jp 14w 14h 1mo 14w vn z5 yz np 104 vn 14c sa yz yz sh 105 163 yd yr yd yr vn rv vn 1ds vn yz x1 1bf 1c0 15h 1cl yz vf 1cl x7 11y vn' };
const shEm = {};
export function shTextWidth(text, px, bold) {
  const own = SH_ADVANCE[px + (bold ? 'b' : '')], key = bold ? 'emb' : 'em';
  if (!own && !shEm[key]) shEm[key] = SH_ADVANCE[key].split(' ').map((v) => parseInt(v, 36));
  let w = 0;
  for (const c of text) {
    if (c === '\t') continue;
    const i = SH_CHARS.indexOf(c === '\u00a0' ? ' ' : c);
    w += own ? parseInt(own[i < 0 ? SH_CHARS.indexOf('ш') : i], 36) : (shEm[key][i < 0 ? SH_CHARS.indexOf('ш') : i] / 2048) * px;
  }
  return Math.round(w);
}
const SH_LIMIT = 480;
/** The width 1C gives a column for a text, in the units of a spreadsheet document (an eighth of a character). */
function shWidth(cell) {
  const f = cell.f, font = f['Шрифт'], size = (font && font.size) || 8, px = Math.round((size * 96) / 72), bold = !!(font && font.b);
  const pad = px <= 11 ? 11 : px <= 13 ? 12 : px === 19 ? (cell.num ? 17 : 16) : px * 0.9;
  const wide = (t) => shTextWidth(t, px, bold);
  let w = 0;
  for (const line of String(cell.t).split('\n')) {
    const full = wide(line);
    // A header is wrapped by words into about half of its length.
    if (cell.part === 'head' || cell.halved || (cell.fixed && f['Размещение'] === 'Wrap')) { const half = (full - wide(' ')) / 2; let at = '', most = 0; for (const word of line.split(' ')) { const next = at ? at + ' ' + word : word; if (at && wide(next) > half) { most = Math.max(most, wide(at)); at = word; } else at = next; } w = Math.max(w, most, wide(at)); } else w = Math.max(w, full);
  }
  // A picture beside a text takes its own 16 points.
  const units = ((w + pad + (w && f['Картинка'] && f['Картинка'].picture ? 16 : 0)) * 8) / 7;
  const own = (cell.num ? Math.ceil(units) : Math.floor(units)) + (f['ГоризонтальноеПоложение'] === 'Center' || cell.part === 'head' ? 0 : (Number(f['Отступ']) || 0) * 8);
  const min = Number(f['МинимальнаяШирина']) * 8 || 0, max = Number(f['МаксимальнаяШирина']) * 8 || 0;
  return Math.max(min, Math.min(own, max || (cell.part || cell.fixed ? SH_LIMIT : 512)));
}

// ---------- the output ----------
const shText = (h, v, fmt, strict = false, told = false) => {
  if (!v || v.k === 'null' || v.k === 'undef') return '';
  if (v.k === 'rec' && v.type === 'СтандартныйПериод') { const t = h.periodText(v); return t ?? dcUnknown('представление стандартного периода'); }
  if (v.shown != null) return v.shown;
  if (v.k === 'mdenum' && /\.(ПустаяСсылка|EmptyRef)$/i.test(v.text)) return '';
  // As Формат() does: a zero and an empty date are not shown.
  if (!fmt && !told && ((v.k === 'num' && Number(v.v) === 0) || (v.k === 'date' && v.v === '00010101000000'))) return '';
  if (fmt) { const t = h.format(v, fmt); if (t != null) return t; }
  if (strict) return h.text(v) ?? dcUnknown(`представление значения «${v.text || v.k}»`);
  if (v.k === 'mdenum') return v.text.replace(/^.*\./, '');
  return h.text(v) ?? (v.text || '');
};
const SH_ENGLISH = { Main: 'Основной', None: 'БезОформления', Bright: 'Яркий', Sea: 'Море', Arctic: 'Арктика', Green: 'Зеленый', Antique: 'Античный' };
export function dcsSheet(h, { xml, variant = '', ...options }) {
  const s = shSchema(h, xml);
  if (!s) return { error: 'Это не схема компоновки данных' };
  const at = s.variants.find((v) => v.name === variant) || s.variants[0];
  if (!at) return { error: 'В схеме нет вариантов настроек', variants: [] };
  const nested = (s) => (n) => { const sub = s.nested.get(n.id); return sub && n.inner && n.inner.items.some((c) => c.use) ? shCompose(h, sub, n.inner, { ...options, nested: nested(sub) }) : null; };
  const out = shCompose(h, s, shSettings(h, s.x, at.at, 'settings'), { ...options, nested: nested(s) });
  return { ...out, variant: at.name, variants: s.variants.map((v) => ({ name: v.name, title: v.title })) };
}

// ---------- the scheme and the settings of a run ----------
const SH_LOOKS = /^(Цвет(Фона|Текста|Границы)|СтильГраницы(\..*)?|Шрифт|Отступ|ГоризонтальноеПоложение|ВертикальноеПоложение|Размещение|ОриентацияТекста|Формат|Текст|ВыделятьОтрицательные|ОтметкаНезаполненного|(Минимальная|Максимальная)(Ширина|Высота))$/;
// What shows nothing on a sheet of a report.
// What a chart takes of it.
const SH_CHART_LOOKS = /^(ЦветВДиаграмме|ИндикаторВДиаграмме|ТипГрафическогоПредставленияВДиаграмме)$/;
const SH_IDLE = /Диаграмм|^(Видимость|Доступность|ТолькоПросмотр|РежимПодсветки|НаправлениеСортировки)$/;
const SH_OUTS = /^(МакетОформления|Расположение(Итогов|ПолейГруппировки|Группировки|Реквизитов|Ресурсов)|(Вертикальное|Горизонтальное)РасположениеОбщихИтогов|Выводить(Заголовок|Отбор|ПараметрыДанных)|Заголовок|Фиксация(Сверху|Слева)|КоличествоЗаписей|ПроцентЗаписей|ТипЗаголовкаПолей|ТипМакета|ВариантИспользованияГруппировки|РасположениеОбщихИтогов|АвтоПозицияРесурсов)$/;
const SH_TYPES = { 'число': 'decimal', number: 'decimal', 'дата': 'dateTime', date: 'dateTime', 'строка': 'string', string: 'string', 'булево': 'boolean', boolean: 'boolean' };
// What of the parameters of a kind of charts is followed or changes nothing in 1C.
const SH_CHART_OUTS = /^(ВидПодписей|РасположениеЛегенды|РежимСглаживания|НатяжениеСглаживания|РасположениеРесурсов|ОтображатьТаблицуДанных|БазовоеЗначение|ПропускатьБазовоеЗначение|Окантовка|АвтоРаздвижениеСерий|ВнутреннийРадиусКольцевойДиаграммы|ШкалаТочек|ШкалаЗначений|ДополнительнаяШкалаЗначений|ЛинииШкал|ИнформационныеЛинииЗначений|ПалитраЦветов|ОписаниеПалитрыЦветов|Градиент|ЦветФона|РежимПолупрозрачности)$/, SH_CHART_ROWS = 30;
const shUsed = (n) => n.p.use.v !== false;
// «Поле Иерархия»: the records of a tree with its folders.
const shMark = (t) => t.trim().toLowerCase().replace(/\s+(?:иерархия|hierarchy)$/, ' иерархия');
// References are ordered by the words they are shown by, before any text.
// The functions whose result 1C knows no type of.
const SH_UNTYPED = /^(вычислитьвыражение|вычислитьвыражениесгруппировкой(массив|таблицазначений)|соединитьстроки|eval|evalexpression|evalexpressionwithgroup(array|valuetable)|stringjoin|strconcat)$/i;
const SH_SYSTEM = { 'номерпопорядку': '№ п/п', serialnumber: '№ п/п', 'номерпопорядкувгруппировке': '№ в группе', groupserialnumber: '№ в группе', serialnumberingroup: '№ в группе', 'уровень': 'Уровень', level: 'Уровень', 'уровеньвгруппировке': 'Уровень в группе', levelingroup: 'Уровень в группе' };
// The start of a day or of a longer period, a field the composition has for every date.
const SH_DAY_START = /\.(?:ДатыНачала|BeginDates)\.(?:Начало|BeginOf)(?!Минуты|Часа|Minute|Hour)/i;
const shOwnerOf = (path) => path.slice(0, path.lastIndexOf('.')).replace(/\.(ДатыНачала|BeginDates)$/i, '');
const shMember = (h, v, name) => { if (v && v.k === 'date') return dcAttrOf(h, v, name); const own = h.member(v, name); return own.k === 'unknown' ? dcAttrOf(h, v, name) : own; };
const SH_IS_SYSTEM = /^(системныеполя|systemfields)\./i;
const shTail = (v) => String((v && v.text) || '').replace(/^.*\./, '');
function shValues(h, node, soft) {
  const out = {};
  for (const i of node.p.items.items) {
    if (!shUsed(i)) continue;
    const name = i.p.param.field, v = dcPlainOf(h, name, i.p.value);
    if (v === null || (SH_IDLE.test(name) && !SH_CHART_LOOKS.test(name))) continue;
    if (SH_CHART_LOOKS.test(name) && v !== undefined) { out[name] = v; continue; }
    if (!SH_LOOKS.test(name) || (v === undefined && !/^(Формат|Текст)$/.test(name))) { soft(`Оформление «${name}» не показано`); continue; }
    if (v === undefined) dcUnknown(`значение оформления «${name}»`);
    out[name] = v;
  }
  return out;
}
function shOfSettings(h, x, soft) {
  if (x.kind === 'nested') return { kind: 'nested', use: shUsed(x), name: x.p.name.v, dc: x, by: [], out: {}, params: [], rows: [], columns: [], items: [], selection: [], order: [], looks: [], filter: null };
  const n = { kind: x.kind, use: !x.p.use || shUsed(x), name: x.p.name ? x.p.name.v : '', by: [], out: {}, params: [], rows: [], columns: [] };
  const select = (list) => list.filter(shUsed).map((i) => (i.kind === 'selectedAuto' ? { auto: true } : i.kind === 'selectedGroup' ? { folder: i.p.title.v, ...(i.of ? { of: i.of } : {}), placement: dcPlainOf(h, 'placement', i.p.placement) || shPlace(i.p.placement), items: select(i.p.items.items) } : { path: i.p.field.field, title: i.p.title.v }));
  n.selection = select(x.p.selection.p.items.items);
  n.filter = x.p.filter ? x.p.filter.p.items.items : null;
  n.order = (x.p.order ? x.p.order.p.items.items : []).filter(shUsed).filter((o) => o.kind === 'orderAuto' || o.p.field.field).map((o) => (o.kind === 'orderAuto' ? { auto: true } : { path: o.p.field.field, desc: shTail(o.p.dir) === 'Убыв' }));
  if (x.p.fields) n.by = x.p.fields.p.items.items.filter(shUsed).map((g) => (g.kind === 'groupAuto' ? { auto: true } : { path: g.p.field.field, type: SH_GROUP_KINDS[shTail(g.p.kind)] || 'Items', add: shTail(g.p.add), from: g.p.from, to: g.p.to }));
  n.looks = !x.p.look ? [] : x.p.look.p.items.items.filter(shUsed).map((c) => ({ fields: c.p.fields.p.items.items.filter(shUsed).map((f) => (f.p.field.field == null ? dcUnknown() : f.p.field.field.toLowerCase())), filter: c.p.filter.p.items.items, look: shValues(h, c.p.look, soft),
    not: new Set(Object.keys(c.p).filter((k) => /^useIn/.test(k) && shTail(c.p[k]) === 'НеИспользовать')) }));
  for (const i of x.p.output.p.items.items) {
    const name = i.p.param.field;
    if (!shUsed(i)) continue;
    if (x.kind === 'chart' && /^ТипДиаграммы(\.|$)/.test(name)) { const v = dcPlainOf(h, name, i.p.value); if (v === undefined) soft(`Параметр диаграммы «${name}» не применён`); else if (v !== null) n.out[name] = v; continue; }
    if (!SH_OUTS.test(name)) continue;
    const v = dcPlainOf(h, name, i.p.value);
    if (v === undefined) dcUnknown(`значение параметра вывода «${name}»`);
    if (v !== null) n.out[name] = v;
  }
  n.user = dcUserFields(x);
  if (x.p.data) n.params = x.p.data.p.items.items.map((i) => ({ name: i.p.param.field, use: shUsed(i), value: i.p.value, shown: i.p.value, full: !!x.p.data.full }));
  if (x.kind === 'table') { n.rows = x.p.rows.items.filter(shUsed).map((i) => shOfSettings(h, i, soft)); n.columns = x.p.columns.items.filter(shUsed).map((i) => shOfSettings(h, i, soft)); }
  if (x.kind === 'chart') { n.rows = x.p.points.items.filter(shUsed).map((i) => shOfSettings(h, i, soft)); n.columns = x.p.series.items.filter(shUsed).map((i) => shOfSettings(h, i, soft)); }
  n.items = x.p.structure ? x.p.structure.items.filter(shUsed).map((i) => shOfSettings(h, i, soft)) : [];
  return n;
}
const shPlace = (v) => ({ 'Горизонтально': 'Horizontally', 'Вертикально': 'Vertically', 'Вместе': 'Together', 'ОтдельнаяКолонка': 'SpecialColumn' }[shTail(v)] || 'Auto');
function shOfSchema(h, plan, soft) {
  const p = plan.schema.p, s = { params: [], fields: new Map(), folders: new Map(), templates: p && plan.schema.templates };
  const type = (n) => {
    const own = n.extra && (n.extra.get('типзначения') || n.extra.get('valuetype'));
    if (!own) return n.vt || null;
    if (own.k !== 'typedesc') dcUnknown('тип значения поля');
    const q = own.q || {};
    return { types: own.types.map((t) => SH_TYPES[t.toLowerCase()] || t), length: (q.str && q.str.length) || 0, digits: (q.num && q.num.digits) || 0, fraction: (q.num && q.num.frac) || 0, date: q.date || '' };
  };
  // A union of queries knows the types of its fields as a query does.
  const asked = (q) => !!q.query || (q.parts || []).some(asked);
  // An attribute of the configuration put out as it is brings its qualifiers: a date with no time, the digits of a number.
  const ownType = (f) => {
    if (SH_DAY_START.test(f.path)) return { ownDay: () => true, ownScale: () => 0 };
    if (f.expr) return {};
    const q = f.set && f.set.query, l = String(f.field || f.path).toLowerCase();
    if (!f.attr && !(q && q.ownFields.has(l))) return {};
    let held;
    const own = () => { if (held === undefined) { const t = f.attr ? f.td : dcTypesOf(h, plan.m, f); held = (t && t.types.length === 1 && t.q) || null; } return held || {}; };
    return { ownDay: () => own().date === 'Date', ownScale: () => (own().num && own().num.frac) || 0 };
  };
  // An attribute the settings name through a dot is no field of the scheme: its type is found by the field above it.
  const dotted = new Map();
  s.dotted = (path) => {
    const l = path.toLowerCase();
    if (!dotted.has(l)) {
      let up = path, td = null;
      while (up.includes('.') && !plan.m.fields.has(up.toLowerCase())) up = up.slice(0, up.lastIndexOf('.'));
      const top = plan.m.fields.get(up.toLowerCase());
      if (top && h.attrTypes) { td = top.attr ? top.td : dcTypesOf(h, plan.m, top); for (const name of path.slice(up.length + 1).split('.').filter(Boolean)) { const own = td && h.attrTypes(td, name); td = (own && own.td) || null; } }
      dotted.set(l, ownType({ path, attr: {}, td }));
    }
    return dotted.get(l);
  };
  for (const [l, f] of plan.m.fields) s.fields.set(l, { path: f.path, title: f.title, look: {}, type: null, query: !!(f.expr || (f.set && asked(f.set))), ...(p.totals.items.length && f.set && f.set.query && !f.expr && f.set.query.days.has(String(f.field || f.path).toLowerCase()) ? { day: true } : {}), ...(f.set && f.set.query && !f.expr ? { scale: () => { const t = dcTypesOf(h, plan.m, f); return t && t.types.length === 1 && t.types[0] === 'Число' && t.q && t.q.num ? t.q.num.frac || 0 : null; } } : {}), ...ownType(f) });
  { const go = (list) => { for (const q of list) { for (const [path, title] of q.folders || []) s.folders.set(path.toLowerCase(), title); if (q.p.sets) go(q.p.sets.items); } }; go(p.sets.items); }
  for (const f of dcAllFields(p.sets.items)) { const own = f.role && s.fields.get((f.p.path.v || f.p.field.v).toLowerCase()); if (own) own.role = f.role; }
  const own = (n, more) => { const f = s.fields.get((n.p.path.v || n.p.field.v).toLowerCase()); if (f) Object.assign(f, { look: shValues(h, n.p.look, soft), type: type(n), ...more }); };
  for (const f of dcAllFields(p.sets.items)) own(f, { orders: dcOrdersOf(f), ...(f.avail ? { avail: f.avail } : {}), ...(dcPresOf(f) ? { pres: dcPresOf(f) } : {}) });
  for (const c of p.calcs.items) own(c, { expr: c.p.expr.v, orders: dcOrdersOf(c), ...(c.avail ? { avail: c.avail } : {}), ...(dcPresOf(c) ? { pres: dcPresOf(c) } : {}) });
  s.totals = p.totals.items.map((t) => ({ l: t.p.path.v.toLowerCase(), expr: t.p.expr.v, groups: t.p.groups.items.map((g) => shMark(g.v)) }));
  s.params = p.params.items.map((q) => ({ name: q.p.name.v, title: q.p.title.v, type: type(q), value: q.p.value, shown: q.p.value, hidden: q.p.restricted.v, avail: q.avail || [], always: shTail(q.p.use) === 'Всегда' }));
  return s;
}
/** The sheet of a plan of the output (dcSheetPlan) over the external data sets given, or over rows of its own. */
export function dcsSheetOf(h, plan, external, rows = null) {
  const looks = h.sheetLooks(), notes = [], soft = (t) => { if (!notes.includes(t)) notes.push(t); };
  const s = shOfSchema(h, plan, soft), top = shOfSettings(h, plan.settings, soft);
  let look = '';
  if (plan.look) { look = 'переданный'; looks[look] = dcsLookOf(plan.look) || dcUnknown('макет оформления, переданный объектом'); }
  const named = String(top.out['МакетОформления'] || ''), own = named && !looks[SH_ENGLISH[named] || named] ? h.sheetLooks(named) : null;
  if (own) looks[named] = dcsLookOf(own) || {};
  top.test = top.filter.filter((f) => f.kind === 'filterGroup' || !f.p.left || f.p.left.field == null || plan.m.fields.has(f.p.left.field.toLowerCase()) || top.user.some((u) => u.path.toLowerCase() === f.p.left.field.toLowerCase()));
  h.dcOutside = plan.outside;
  plan.apart = true;
  const out = shCompose(h, s, top, { rows: rows || dcRows(h, plan, external), looks, look, strict: true, param: plan.m.need, nested: (n) => (plan.nested.has(n.dc) ? dcsSheetOf(h, plan.nested.get(n.dc), external, rows) : null) });
  return { ...out, notes: [...notes, ...out.notes] };
}

// The folders of fields that have a caption in the header: one with no title takes no row there.
const capped = (folder) => folder.filter((f) => f.folder);
function shCompose(h, s, top, { rows: given = null, looks = {}, look = '', filter = !!given, limit = 4, strict = false, param: need = null, nested = () => null }) {
  const notes = [], soft = (t) => { if (!notes.includes(t)) notes.push(t); }, note = strict ? dcUnknown : soft;
  const attempt = strict ? (f) => f() : shTry, words = (v, fmt, told) => shText(h, v, fmt, strict, told);

  // The fields. The parameters of the data and the fields the user has made are among them.
  if (top.user && top.user.length || s.params.length) {
    s = { ...s, fields: new Map(s.fields), totals: [...s.totals] };
    for (const p of s.params) for (const ns of ['ПараметрыДанных', 'DataParameters']) s.fields.set((ns + '.' + p.name).toLowerCase(), { path: ns + '.' + p.name, title: 'Параметры.' + (p.title || p.name), look: {}, type: p.type, param: p.name });
    for (const f of top.user || []) { const l = f.path.toLowerCase(); s.fields.set(l, { path: f.path, title: f.title || SH_TITLE(f.path), look: {}, type: null, query: !!(f.detail || '').trim(), expr: f.detail || '', user: true, ...(f.cases ? { cases: f.cases } : {}) }); if (f.cases || f.total.trim()) s.totals.push({ l, expr: f.total || '', groups: [], cases: f.cases }); }
  }
  const caseOf = (cases, value) => { for (const c of cases) { const test = attempt(() => dcFilterTest(h, c.filter, (_, name) => value(name))); if (test && attempt(() => test(null))) return c.shown ? h.str(c.shown) : c.value; } return { k: 'null' }; };
  const fieldOf = (path) => s.fields.get(path.toLowerCase());
  const resource = (l) => s.totals.some((t) => t.l === l);
  // The title of an attribute (Контрагент.ИНН) is that of its own last name.
  // A calculated field without a title has none, one of a data set is called by its name.
  const titleOf = (path, own) => { const f = fieldOf(path); return own || (f && f.title) || (f && f.expr !== undefined ? '' : SH_TITLE(path)); };
  const typeOf = (path) => { const f = fieldOf(path); return (f && f.type) || null; };
  const flat = (list, up, kind = top.out['ТипЗаголовкаПолей'], separately = false) => {
    const out = [], seen = new Set();
    const add = (c) => { if (!seen.has(c.l)) { seen.add(c.l); out.push(c); } };
    const walk = (items, folder) => { for (const i of items) { if (i.auto) (up || []).forEach((c) => add(c.system || c.param ? { ...c, passed: true } : c)); else if (i.items) walk(i.items, [...folder, i.of && !i.folder ? Object.assign(i, { folder: s.folders.get(i.of.toLowerCase()) || SH_TITLE(i.of) }) : i]); else if (/^(SystemFields|СистемныеПоля)\./i.test(i.path)) { const own = SH_SYSTEM[i.path.split('.')[1].toLowerCase()]; if (own) add({ l: i.path.toLowerCase(), path: i.path, title: i.title || own, folder, system: true }); } else if (fieldOf(i.path) || (i.path.includes('.') && fieldOf(i.path.split('.')[0]))) add({ l: i.path.toLowerCase(), path: i.path, title: titleOf(i.path, i.title), folder, ...((fieldOf(i.path) || {}).param ? { param: true } : {}), ...(!i.title && !fieldOf(i.path) ? { attr: true, bare: titleOf(i.path) } : {}) }); } };
    walk(list, []);
    // An attribute is called by its own name beside its owner, else with that of the owner.
    if (kind !== 'Short') out.forEach((c, i) => { if (c.attr && (kind === 'Full' || separately || !out.some((o) => c.l.startsWith(o.l + '.')))) out[i] = { ...c, title: titleOf(shOwnerOf(c.path)) + '.' + c.title, attr: false }; });
    return out;
  };

  // The elements: a group knows its fields, those above it and what it shows.
  const merged = (a, b) => [...a, ...b.filter((c) => !a.some((q) => q.l === c.l))];
  // side — an element of a table: the numbers of records are those of records alone there.
  const tplAny = (e) => !!(e.tpl.row || e.tpl.foot || e.tpl.over || e.tpl.under || e.tpl.head);
  const tplWidth = (t) => (t && !t.nil ? Math.max(0, ...t.rows.map((r) => r.length)) : 0);
  // A group of more information: a column of its own in a table, nothing outside of one.
  const extraOf = (n) => n.out['ВариантИспользованияГруппировки'] === 'AdditionalInformation';
  const plan = (n, above, selected, order, looksUp, depth, parentOut, side = false, marks = []) => {
    const fields = n.by.filter((g) => g.path && (fieldOf(g.path) || fieldOf(g.path.split('.')[0])));
   
    const by = fields.map((g) => ({ l: g.path.toLowerCase(), path: g.path, title: titleOf(g.path), folder: [] })), naming = n.out['ТипЗаголовкаПолей'] || top.out['ТипЗаголовкаПолей'];
    if (naming !== 'Short') for (const g of by) if (!fieldOf(g.path) && (naming === 'Full' || !by.some((o) => g.l.startsWith(o.l + '.')))) g.title = titleOf(shOwnerOf(g.path)) + '.' + g.title;
    const all = [...above, ...by.map((g) => g.l)], detail = !by.length;
    // A field whose values go under their parents, one whose periods are all there. In an external set 1C knows what a field is by its type.
    const known = (g) => { const f = fieldOf(g.path); return !strict || (f && (f.query || (f.type && f.type.types.length > 0))); };
    if (by.some((g) => (fieldOf(g.path) || {}).user && resource(g.l))) note('Группировка по пользовательскому полю с итогами показана не так, как в 1С');
    const tree = fields.findIndex((g) => /^Hierarchy/.test(g.type || '') && known(g)), adds = fields.findIndex((g) => g.add && !/^(None|БезДополнения)$/.test(g.add) && known(g));
    if (adds >= 0 && by.length > 1) { if (strict) dcFail(h, 'Дополнение в периоде может быть выполнено только по одному полю'); soft('Дополнение в периоде может быть выполнено только по одному полю'); }
    if (tree >= 0 && by.length > 1 && fields[tree].type === 'HierarchyOnly') { if (strict) dcFail(h, "Использование группировки 'Только иерархия' допустимо только при группировке по одному полю"); soft('«Только иерархия» допустима при группировке по одному полю'); }
    // «Авто» is what the settings (or the table) choose; with it the fields of the group are shown even when they are not chosen; an attribute goes with its field.
    const chosen = flat(n.selection, detail ? selected.map((c) => (c.bare ? { ...c, attr: true, title: c.bare } : c)) : selected, n.out['ТипЗаголовкаПолей'] || top.out['ТипЗаголовкаПолей'], detail && top.out['РасположениеРеквизитов'] === 'Separately'), given = n.selection.some((c) => c.auto);
    const belongs = (l) => all.some((a) => l === a || l.startsWith(a + '.'));
    const absent = by.filter((g) => given && (resource(g.l) || !chosen.some((c) => c.l === g.l)));
    const own = [...chosen.filter((c) => !resource(c.l) && (detail ? !above.some((a) => c.l === a || c.l.startsWith(a + '.')) : (c.system || c.param ? !side && (!c.passed || by.some((g) => g.l === c.l)) : belongs(c.l)) && (by.some((g) => g.l === c.l) || !above.some((a) => c.l === a || c.l.startsWith(a + '.')))))];
    own[n.selection.length === 1 ? 'push' : 'unshift'](...absent);
    const el = { n, name: n.name, by: by.map((g) => g.l), all, above, detail, own, res: chosen.filter((c) => resource(c.l)), order: n.order.length ? n.order : detail ? [] : order.filter((o) => o.path), topOrder: order.filter((o) => o.path), looks: n.looks, up: looksUp, depth, out: { ...parentOut, ...n.out } };
    if (adds >= 0 && by.length === 1) el.adds = { kind: DC_PERIOD_ADDS[fields[adds].add] || fields[adds].add, from: fields[adds].from, to: fields[adds].to };
    // «Поле Иерархия» of a total is every record of the tree, «Поле» — the values alone; a folder is drawn as `over`.
    el.marks = [...marks, ...el.by];
    el.marks.beside = marks.beside || [];
    if (tree >= 0) { el.tree = { l: el.by[tree], only: fields[tree].type === 'HierarchyOnly' && by.length === 1 }; el.marks.push(el.tree.l + ' иерархия'); }
    el.tpl = dcTemplatesOf(s.templates, n.name, el.by);
    // A table puts out no templates of footers, and an empty one there is none at all, except that of the captions and of the totals.
    if (side) { const t = el.tpl = side === 'chart' ? {} : { ...el.tpl }; if (t.foot && (t.foot.nil || !/End/.test(String((n.out['РасположениеИтогов'] || parentOut['РасположениеИтогов']) || '') + String((n.out['РасположениеГруппировки'] || parentOut['РасположениеГруппировки']) || '')))) delete t.foot; if (t.row && t.row.nil) delete t.row; if (side === 'column' && t.head && t.head.nil) delete t.head; }
    if (el.tpl.odd) note('Часть макетов заголовков группировок не применяется');
    for (const k of ['row', 'foot', 'over', 'under', 'head']) if (el.tpl[k] && el.tpl[k].odd) { note('Макет группировки не применён: ' + el.tpl[k].odd); delete el.tpl[k]; }
    // Records with nothing of their own to show are one record of the group above.
    el.whole = detail && (!!above.length || !!el.tpl.row || (!!side && side !== 'chart') || (n.items || []).some((i) => i.kind === 'table' || i.kind === 'chart')) && !own.length;
    // Resources left where they are chosen: the order of the line. A group in a group has its resources before its own fields.
    const special = (c) => (c.folder.some((q) => q.placement === 'SpecialColumn') ? 1 : 0), lastly = (list) => [...list].sort((a, b) => special(a) - special(b));
    el.still = side !== 'chart' && (n.out['АвтоПозицияРесурсов'] || side && parentOut['АвтоПозицияРесурсов'] || top.out['АвтоПозицияРесурсов']) === 'DontUse';
    { const lost = el.own.filter((c) => !chosen.some((q) => q.l === c.l)), res = el.res, mine = chosen.filter((c) => el.own.includes(c) || res.includes(c)); el.picked = mine; el.line = given && above.length && !detail ? [...res, ...el.own] : [...lost, ...mine]; }
    // Otherwise a folder of a column of its own goes after the others.
    if (!el.still) { el.own = lastly(el.own); el.res = lastly(el.res); if (!side && el.own.some((c, i) => i && c.folder.some((q) => q.placement === 'Vertically' && el.own[i - 1].folder.includes(q)))) { el.upright = true; el.line = [...el.own, ...el.res]; } }
    el.children = n.items.filter((c) => c.use).flatMap((c) => ((c.kind === 'table' || c.kind === 'chart') && !side ? [planTable(c, merged(chosen, selected), all, detail)] : c.kind === 'group' && !side && extraOf(c) ? [] : c.kind === 'nested' && !side ? [{ other: 'nested', table: true, n: c, rows: [], columns: [], extra: [], res: [], above: [] }] : c.kind === 'group' ? [plan(c, [...all.filter((l) => !(el.tree && el.tree.only && l === el.tree.l)), ...own.filter((q) => q.system).map((q) => q.l)], merged(chosen, selected), order, [...looksUp, n.looks], depth + (n.selection.length ? 1 : 0), parentOut, side, el.tree && el.tree.only ? Object.assign(el.marks.filter((l) => l !== el.tree.l), { beside: [...el.marks.beside, el.tree.l] }) : el.marks)] : []));
    if (el.tree) { el.over = { ...el, folder: true, marks: Object.assign(el.marks.filter((l) => l !== el.tree.l), { beside: el.marks.beside }) }; el.over.over = el.over; }
    // A group with a table under it is put out as a list, the ordinary groups in it start anew.
    { const kind = n.out['ТипМакета'], inner = el.children.some((c) => c.table || c.list || c.sequence); el.list = !side && (inner || kind === 'Vertical') && !(inner && kind === 'Horizontal'); if (!side && inner && !el.list) { el.sequence = el.children; el.children = el.children.filter((c) => !c.table && !c.list); } }
    if (el.list) for (const c of el.children) if (!c.table) lift(c, c.depth - (c.list ? el.depth + 1 : 1));
    return el;
  };
  const lift = (e, by) => { if (e.table) return; e.depth -= by; e.children.forEach((c) => lift(c, by)); };
  const planTable = (n, up = chosenTop, above = [], plain = false) => {
    const own = merged(flat(n.selection, up), up), out = { ...inherit, ...n.out }, side = (list, way) => list.filter((c) => c.use).map((c) => plan(c, above, own, top.order, [], 1, out, n.kind === 'chart' ? 'chart' : way));
    const tb = { table: true, chart: n.kind === 'chart', res: own.filter((c) => resource(c.l)), n, out, above, plain, rows: side(n.rows.filter((c) => !extraOf(c)), 'row'), columns: side(n.columns.filter((c) => !extraOf(c)), 'column'), extra: n.columns.flatMap((c, i, list) => (c.use && extraOf(c) ? [{ first: list.some((q) => q.use && !extraOf(q)) && !list.slice(0, i).some((q) => q.use && !extraOf(q)), fields: flat(c.selection, []), looks: c.looks }] : [])) };
    // A single column with no fields of its own is the table with no columns: its resources stand under captions as high as the header.
    const bare = !tb.chart && tb.columns.length === 1 && !tb.extra.length && tb.columns[0];
    if (bare && bare.whole && !bare.children.length && !bare.looks.length && !Object.keys(bare.tpl).length) { tb.columns = []; tb.bare = { res: bare.res }; for (const c of bare.res) if (!tb.res.some((q) => q.l === c.l)) tb.res.push(c); }
    { let k = 0; tb.order = n.rows.filter((c) => c.use).map((c) => (extraOf(c) ? { info: flat(c.selection, []), looks: c.looks } : tb.rows[k++])); }
    for (const x of tb.extra) for (const c of x.fields) if (strict && !resource(c.l) && !tb.rows.some(function has(e) { return e.all.includes(c.l) || e.children.some(has); })) dcUnknown('поле дополнительной информации вне группировок таблицы');
    return tb;
  };
  const chosenTop = flat(top.selection, []);
  const inherit = Object.fromEntries(Object.entries(top.out).filter(([k]) => /^(РасположениеИтогов|РасположениеГруппировки|РасположениеПолейГруппировки|РасположениеРесурсов|ВертикальноеРасположениеОбщихИтогов|ГоризонтальноеРасположениеОбщихИтогов)$/.test(k)));
  const roots = top.items.filter((n) => n.use && !(n.kind === 'group' && extraOf(n))).map((n) => (n.kind === 'group' ? plan(n, [], chosenTop, top.order, [], 1, inherit) : n.kind === 'table' || n.kind === 'chart' ? planTable(n)
    : { other: n.kind, n }));

  // Fields put together where the first has a template: its template stands for each of them. A template of any other field puts it under
  // those before; with a template the resources of every group have lines of their own.
  if (s.templates && s.templates.fields.size) {
    const made = (c) => !c.system && s.templates.fields.has(c.l), levels = new Map();
    const go = (e) => {
      for (const list of [e.own || [], e.res || []]) for (const f of new Set(list.flatMap((c) => c.folder.filter((q) => q.placement === 'Together' || q.layered)))) {
        const inside = list.filter((c) => c.folder.includes(f)), rest = inside.slice(1);
        if (inside.length < 2 || !inside.some(made)) continue;
        if (list === e.res) { f.layered = true; if (!e.cross) levels.set(f, (levels.get(f) || 0) + 1); if (levels.get(f) > 1 && !made(inside[0])) note('Общая ячейка ресурсов, где макет есть не у первого из них, показана не так, как в 1С'); }
        if (rest.some(made)) { f.placement = 'Vertically'; if (!rest.every(made)) note('Общая ячейка с макетами части полей показана не так, как в 1С'); if (list === e.own && !e.cross && !e.still) { e.upright = true; e.line = [...e.own, ...e.res]; } }
      }
      for (const q of [...(e.children || []), ...(e.rows || []), ...(e.columns || [])]) { if (e.table || e.cross) q.cross = true; go(q); }
    };
    roots.forEach(go);
  }
  if (!roots.length) note('В варианте нет группировок: структуру отчёта, видимо, задаёт код');

  const under = (e) => (e.table ? [...e.rows, ...e.columns] : e.children), flatRoots = roots.flatMap((e) => (e.table ? under(e) : [e]));
  // For the made up rows: the groups down the sheet and those across its tables, wherever they are.
  const downOf = (e) => (e.table ? e.rows : e.list ? [{ ...e, children: e.children.flatMap(downOf) }] : [e]), acrossOf = (e) => (e.table ? e.columns : e.list ? e.children.flatMap(acrossOf) : []);

  // The rows.
  const known = () => { const out = new Map(); const add = (l, path) => { if (!out.has(l)) out.set(l, path); }; for (const f of s.fields.values()) if (!f.param && !f.user) add(f.path.toLowerCase(), f.path); const walk = (list) => { for (const e of list) if (!e.other) { if (!e.table) for (const c of [...e.own, ...e.res]) if (!c.system && !c.param && !(fieldOf(c.path) || {}).user) add(c.l, c.path); walk(under(e)); } }; walk(flatRoots); return out; };
  const conds = [...top.looks]; { const walk = (list) => { for (const n of list) { conds.push(...n.looks); walk(n.items); walk(n.rows); walk(n.columns); } }; walk(top.items); }
  const exprs = new Map();
  const parsed = (t) => { if (!exprs.has(t)) exprs.set(t, attempt(() => dcParse(h, t))); return exprs.get(t); };
  // What the expressions of the scheme want of the fields 1C would know by the query: a date, a number, a condition.
  function hinted() {
    const wants = new Map(), arith = /^[-+*/%]$/, typed = (e) => (!e ? '' : e.type === 'Literal' ? { string: 'string', number: 'decimal', boolean: 'boolean' }[e.valueType] || '' : e.type === 'BinaryOp' && arith.test(e.operator) && !(e.operator === '+' && [e.left, e.right].some((q) => typed(q) === 'string')) || e.type === 'Aggregate' && e.aggregateType !== 'Min' && e.aggregateType !== 'Max' ? 'decimal' : e.type === 'FunctionCall' ? (/^(началопериода|конецпериода|добавитькдате|датавремя|beginofperiod|endofperiod|dateadd|datetime)$/i.test(e.name) ? 'dateTime' : /^(год|месяц|день|квартал|неделя|час|разностьдат|year|month|day|quarter|week|hour|datediff)$/i.test(e.name) ? 'decimal' : '') : '');
    const go = (e, want, deep) => {
      if (!e || typeof e !== 'object' || deep > 60) return;
      switch (e.type) {
        case 'Identifier': case 'CompoundIdentifier': {
          const l = (e.name || (e.parts || []).join('.')).toLowerCase(), f = s.fields.get(l);
          if (!want || wants.has(l)) return;
          wants.set(l, want);
          if (f && f.expr) go(parsed(f.expr), want, deep + 1);
          return;
        }
        case 'CaseWhen': for (const c of e.cases) { go(c.when, 'boolean', deep + 1); go(c.then, want, deep + 1); } go(e.else, want, deep + 1); return;
        case 'UnaryOp': go(e.operand, e.operator === 'NOT' ? 'boolean' : 'decimal', deep + 1); return;
        case 'BinaryOp': {
          const op = e.operator, a = typed(e.left), b = typed(e.right), side = op === 'AND' || op === 'OR' ? 'boolean' : /^IS/.test(op) ? '' : arith.test(op) ? (a === 'string' || b === 'string' || want === 'string' ? 'string' : 'decimal') : null;
          go(e.left, side === null ? b : side, deep + 1); go(e.right, side === null ? a : side, deep + 1); return;
        }
        case 'Between': go(e.expression, typed(e.from) || typed(e.to), deep + 1); return;
        case 'In': go(e.expression, Array.isArray(e.values) ? typed(e.values[0]) : '', deep + 1); return;
        case 'Like': go(e.expression, 'string', deep + 1); return;
        case 'Aggregate': go(e.expression, /^(Sum|Avg)$/.test(e.aggregateType) ? 'decimal' : e.aggregateType === 'Count' ? '' : want, deep + 1); return;
        case 'FunctionCall': { const date = /^(началопериода|конецпериода|добавитькдате|год|месяц|день|квартал|неделя|час|минута|секунда|деньнедели|деньгода|beginofperiod|endofperiod|dateadd|year|month|day|quarter|week|hour|minute|second|weekday|dayofyear)$/i.test(e.name), two = /^(разностьдат|datediff|представлениепериода|periodpresentation)$/i.test(e.name), either = /^(естьnull|isnull)$/i.test(e.name); (e.args || []).forEach((q, i) => go(q, date && i === 0 || two && i < 2 ? 'dateTime' : either ? want : '', deep + 1)); }
      }
    };
    const read = (t, want = '') => { if (t && t.trim()) go(parsed(t), want, 0); };
    for (const f of s.fields.values()) read(f.expr);
    for (const t of s.totals) read(t.expr);
    if (s.templates) for (const t of new Set([...s.templates.fields.values(), ...s.templates.groups.map((g) => g.tpl), ...s.templates.cross.map((c) => c.tpl)])) if (t.params) for (const e of t.params.values()) read(e);
    return (path) => { const t = typeOf(path); return t && t.types.length ? t : wants.has(path.toLowerCase()) ? { types: [wants.get(path.toLowerCase())], length: 0, digits: 0, fraction: 0, date: '' } : t; };
  }
  let data = given ? given.map((r) => Object.assign(new Map([...r].map(([k, v]) => [k.toLowerCase(), v])), r.part === undefined ? {} : { part: r.part })) : dcsSamples(h, { fields: known(), typeOf: hinted(), resource, groups: roots.flatMap(downOf), across: roots.flatMap(acrossOf), conds, limit, tall: roots.some((e) => e.list) });
  const param = need || ((name) => { const l = name.toLowerCase(), own = top.params.find((p) => p.name.toLowerCase() === l), p = s.params.find((q) => q.name.toLowerCase() === l); const v = own && own.use ? own.value : p ? p.value : { k: 'undef' }; return !strict && !given && v.k === 'undef' && p && p.type && p.type.types.length === 1 && p.type.types[0] === 'dateTime' ? { k: 'date', v: /^(кон|окон|по$|end)|конец|окончан/i.test(name) ? '20260131235959' : '20260101000000' } : v; });
  const busy = new Set();
  // Where the records stand: the functions that look at the other records of a group ask it.
  const places = dcPlaces(), alone = new Map(), painted = new Map();
  // The number of the row being drawn: a record has one, however many times it is put out.
  let mark = null;
  const serials = new Map(), serial = () => { if (!mark) return 0; if (!serials.has(mark)) serials.set(mark, serials.size + 1); return serials.get(mark); };
  const field = (row, name) => {
    const l = name.toLowerCase(), f = s.fields.get(l);
    if (f && f.param) return param(f.param) || { k: 'null' };
    if (f && f.cases) return caseOf(f.cases, (n) => field(row, n));
    if (f && f.user && !f.expr.trim()) return { k: 'null' };
    if (f && f.expr && !(given && row.has(l)) && !busy.has(l)) {
      const key = '=' + l;
      if (row.has(key)) return row.get(key);
      busy.add(l);
      const e = parsed(f.expr), v = e && attempt(() => dcShown(h, () => dcEval(h, e, { row, field, param, words, at: alone.get(row), all: data, serial })));
      busy.delete(l);
      if (!v || v.k === 'unknown') { if (f.expr.trim()) note('Вычисляемые поля с неизвестными здесь функциями показаны примерным значением'); }
      row.set(key, v && v.k !== 'unknown' ? v : row.get(l) || { k: 'null' });
      return row.get(key);
    }
    if (row.has(l)) return row.get(l);
    // An attribute of a value: Контрагент.ИНН.
    const dot = l.lastIndexOf('.');
    if (strict && dot > 0) { const owner = field(row, name.slice(0, dot)), v = owner.k === 'undef' || owner.k === 'null' ? { k: 'null' } : shMember(h, owner, name.slice(dot + 1)); if (!v || v.k === 'unknown') dcUnknown(`реквизит «${name}»`); row.set(l, v); return v; }
    if (strict) dcUnknown(`поле «${name}»`);
    return { k: 'null' };
  };
  // A tree is one of references: values that have no parents are put out as they are, at the level of an ordinary group.
  const parents = new Map(), parentOf = (v) => (strict ? dcParentOf(h, v) : shFolder(h, v, parents));
  { const go = (list, rank) => { for (const e of list) { if (e.other) continue; if (e.table) { go(e.rows, 0); go(e.columns, 0); continue; } e.rank = e.depth + rank; if (e.over) e.over.rank = e.rank; const real = e.tree && !e.tree.only && data.some((r) => { const v = field(r, e.tree.l); return strict ? v.k === 'mdenum' && ![false, 'items'].includes(h.hierarchical(v.text.split('.').slice(0, 2).join('.'))) : shBranches(v); }); if (e.tree) e.tree.real = real; go(e.sequence || e.children, rank + (real ? 1 : 0)); } }; go(roots, 0); }
  // Folders over the record being put out: they move it to the right.
  let tier = 0, inTree = 1;
  const levelOf = (e, name) => { const l = name.toLowerCase(); return /^(системныеполя\.уровень|systemfields\.level)$/.test(l) ? h.num(e.depth + tier) : /^(системныеполя\.уровеньвгруппировке|systemfields\.levelingroup)$/.test(l) ? h.num(e.tree ? inTree : 1) : undefined; };
  const wanted = top.test || top.filter;
  if (filter && wanted && wanted.length) { const test = attempt(() => dcFilterTest(h, wanted, field)); const kept = test && attempt(() => data.filter((r) => test(r))); if (kept) data = kept; else note('Отбор не применён'); }
  const totalOf = (l, el) => {
    const own = s.totals.filter((t) => t.l === l);
    return own.find((q) => q.groups.length && el && q.groups.some((g) => (el.marks || el.all).includes(g))) || own.find((q) => !q.groups.length || q.groups.some((g) => /^(общийитог|overall)$/.test(g)));
  };
  // Whether 1C knows the type of a resource: a sum, a number of records and an average are numbers, the most of a field is what the field is.
  // A total bound to one field of a group of several is not.
  const boundTo = (g) => String(g).toLowerCase().replace(/ (иерархия|hierarchy)$/, ''), givesList3 = (e) => JSON.stringify(e).search(/"name":"(массив|array|таблицазначений|valuetable)"/i) >= 0;
  const typed = (path, el) => { const f = fieldOf(path), t = totalOf(path.toLowerCase(), el), e = t && t.expr.trim() && parsed(t.expr); if (e && e.type === 'CaseWhen' && givesList3(e)) return false; if (t && (t.groups || []).length && el && el.by && !el.detail && !el.by.every((l) => t.groups.some((g) => boundTo(g) === l))) return false; return (!!(typeOf(path) && typeOf(path).types.length) || !(t && t.cases) && !(e && (e.type === 'Aggregate' && /^(Min|Max)$/.test(e.aggregateType) || SH_UNTYPED.test(e.name || '')))); };
  // A resource counted for some groups alone is an ordinary field in the records.
  const partly = (path) => { const own = s.totals.filter((t) => t.l === path.toLowerCase()); return own.length > 0 && own.every((t) => t.groups.length); };
  const ofType = (path, el = null) => (!partly(path) || !!el && s.totals.some((t) => t.l === path.toLowerCase() && t.groups.some((g) => el.above.includes(boundTo(g))))) && !!((fieldOf(path) || {}).query || (typeOf(path) && typeOf(path).types.length));
  // Balances are counted by the periods: see bsl-dcs-balance.mjs.
  const roles = new Map([...s.fields].filter(([, f]) => f.role).map(([l, f]) => [l, f.role])), held = dcBalances(roles, data, (r, l) => field(r, l));
  const asked = new Set(); { const go = (e) => { for (const c of e.res || []) asked.add(c.l); for (const q of [...(e.children || []), ...(e.rows || []), ...(e.columns || [])]) go(q); }; roots.forEach(go); }
  const carried = roles.size > 0 && s.totals.some((t) => asked.has(t.l) && ((roles.get(t.l) || {}).balance || !t.cases && !!t.expr && dcAsksBalance(roles, parsed(t.expr))));
  const total = (l, list, el, given = null, spot = { at: places.of(list) }) => {
    const { sides, ...around } = spot, kinds = sides || [[el ? el.marks || el.all : [], list]];
    const t = given || totalOf(l, el);
    if (!t) return { k: 'null' };
    if (t.cases) return caseOf(t.cases, (n) => (resource(n.toLowerCase()) ? total(n.toLowerCase(), list, el, null, spot) : field(lead(list), n)));
    const e = dcDataParams(parsed(t.expr));
    let v = null;
    if (e) v = attempt(() => { const t = dcShown(h, () => dcEval(h, e, { field, param, words, group: list, all: data, count: data.length, serial, balance: (name, own) => held.of(name, own, own === list ? kinds : null), ...around })); return t.k === 'dctype' ? dcTypeText(h, t) : t.k === 'dcrows' || t.k === 'array' && !t.valueList ? h.str(dcListText(h, t, { words }, t.k === 'array' ? '; ' : '\n')) : t; });
    if (v && v.k !== 'unknown') return v;
    note('Итоги с неизвестными здесь функциями показаны суммой');
    const nums = list.map((r) => field(r, l)).filter((q) => q.k === 'num');
    return nums.length ? h.num(Math.round(nums.reduce((a, q) => a + Number(q.v), 0) * 100) / 100) : list.length ? field(list[0], l) : { k: 'null' };
  };
  const lead = (list) => list.lead || list[0];
  // How many of so many records are put out, by the number or by the share asked for; 0 — all of them.
  const limits = (e) => Number(e.out['КоличествоЗаписей']) > 0 || Number(e.out['ПроцентЗаписей']) > 0;
  const mostOf = (e, n) => { const a = Number(e.out['КоличествоЗаписей']) || 0, share = Number(e.out['ПроцентЗаписей']) || 0, b = share > 0 ? Math.max(1, Math.ceil((n * share) / 100 - 1e-9)) : 0; return a > 0 && b > 0 ? Math.min(a, b) : a > 0 ? a : b; };
  // A condition of a group on what is neither its field nor a resource picks the records, not the groups.
  const ofRecords = (el) => (filter && (!el.detail || el.whole) && el.n.filter || []).filter((f) => { const names = dcFilterFields([f]).map((x) => x.toLowerCase()).filter((l) => !/^(параметрыданных|dataparameters)\./.test(l)); return names.length > 0 && names.every((l) => !resource(l) && !el.all.some((a) => l === a || l.startsWith(a + '.'))); });
  const records = (el, list) => {
    let nodes;
    const picked = ofRecords(el), pick = picked.length ? attempt(() => dcFilterTest(h, picked, (row, name) => field(row, name))) : null;
    if (pick) list = attempt(() => list.filter((r) => pick(r))) || list;
    mark = null;
    if (el.whole) nodes = list.length ? [{ rows: list.slice() }] : [];
    else if (el.detail) nodes = list.map((r) => ({ rows: [r] }));
    else { const parts = new Map(); for (const r of list) { const k = el.by.map((l) => { const v = field(r, l); return v.k === 'undef' ? '?' : attempt(() => dcKey(v)) ?? words(v); }).join('\u0001'); if (!parts.has(k)) parts.set(k, []); parts.get(k).push(r); } nodes = [...parts.values()].map((r) => ({ rows: r })); }
    if (carried && el.above.length && !el.whole && !el.detail) for (const r of attempt(() => held.absent(el.by, list, [[el.above, list]])) || []) nodes.push({ rows: Object.assign([], { lead: stand(el, list, el.by.map((l) => [l, field(r, l)])) }) });
    if (el.adds && (list.length || !el.above.length)) {
      const l = el.by[0], edge = (v) => { if (v && v.field != null) { const own = /^(?:ПараметрыДанных|DataParameters)\.(.+)$/i.exec(v.field); v = own ? param(own[1]) : null; } return !v ? '' : v.k === 'date' ? (/^0001/.test(v.v) ? '' : v.v.padEnd(14, '0')) : v.k === 'enum' ? shTail(v) : ''; };
      for (const v of attempt(() => dcPeriodDates(nodes.map((n) => field(n.rows[0], l)), el.adds.kind, edge(el.adds.from), edge(el.adds.to))) || []) nodes.push({ rows: Object.assign([], { lead: stand(el, list, [[l, { k: 'date', v }]]) }) });
    }
    // «Авто» is the order of the settings, or that of the group's own fields when there is nothing of it to go by here.
    const usable = (list) => list.filter((o) => o.path && (el.detail || resource(o.path.toLowerCase()) || el.all.includes(o.path.toLowerCase()))).map((o) => ({ l: o.path.toLowerCase(), desc: o.desc }));
    const given = el.order.flatMap((o) => { if (!o.auto) return usable([o]); const own = usable(el.topOrder); return [...own, ...el.by.filter((l) => !own.some((q) => q.l === l)).map((l) => ({ l, desc: false }))]; });
    places.put(el, nodes, list);
    const keys = dcOrderKeys(given, (l) => (s.fields.get(l) || {}).orders, parsed);
    // The records in their order, what they are ordered by when it is one thing. A folder has no other fields: it goes after those that have.
    const sort = (nodes) => {
      if (!keys.length || nodes.length < 2) return null;
      const read = new Map(nodes.map((n) => { const first = lead(n.rows), e = n.folder ? el.over : el; return [n, keys.map((k) => (n.folder && k.l !== el.tree.l && el.by.includes(k.l) ? null : k.expr !== undefined ? attempt(() => dcEval(h, k.expr || dcUnknown('выражение упорядочивания'), { row: first, field, param })) || field(first, k.l) : !el.detail && resource(k.l) ? total(k.l, n.rows, e) : field(first, k.l)))]; }));
      nodes.sort((a, b) => { for (let j = 0; j < keys.length; j++) { const x = read.get(a)[j], y = read.get(b)[j], c = !x || !y ? !x - !y : attempt(() => dcRefOrder(h, x, y, words)) || 0; if (c) return keys[j].desc ? -c : c; } return 0; });
      return keys.length === 1 ? { values: new Map(nodes.map((n) => [n.rows, read.get(n)[0]])), desc: keys[0].desc } : null;
    };
    const cut = (nodes) => { const most = mostOf(el, nodes.length); return most > 0 ? nodes.slice(0, most) : nodes; };
    const left = (nodes) => { if (!(el.n.filter && el.n.filter.length && filter)) return nodes; const rest = pick ? el.n.filter.filter((f) => !picked.includes(f)) : el.n.filter; if (!rest.length) return nodes; const test = attempt(() => dcFilterTest(h, rest, (n, name) => (resource(name.toLowerCase()) ? total(name.toLowerCase(), n.rows, el) : field(lead(n.rows), name)))); return (test && attempt(() => nodes.filter((n) => test(n)))) || nodes; };
    if (el.tree) return grown(el, el.tree.only ? nodes : left(nodes), list, sort, cut);
    const sorted = sort(nodes);
    nodes = left(nodes);
    places.order(nodes, sorted, mostOf(el, nodes.length));
    if (el.detail && !el.whole) for (const n of nodes) alone.set(n.rows[0], places.of(n.rows));
    return cut(nodes);
  };
  // A record of fields alone: a period or a folder with no data of its own.
  const stand = (el, list, own) => {
    const up = lead(list), row = new Map(), set = (l, v) => { row.set(l, v); row.set('=' + l, v); };
    for (const l of s.fields.keys()) set(l, { k: 'null' });
    if (up) for (const l of el.above) if (!/^(системныеполя|systemfields)\./.test(l)) set(l, field(up, l));
    for (const [l, v] of own) set(l, v);
    return row;
  };
  // The records put under their parents: a folder is { rows, folder, kids }, those of «only the hierarchy» that lie in a folder itself — { rows, loose }.
  const inOrder = (rows, list) => { if (rows.length < 2) return rows; const at = new Map(list.map((r, i) => [r, i])); return rows.sort((a, b) => at.get(a) - at.get(b)); };
  const grown = (el, nodes, list, sort, cut) => {
    const l = el.tree.l, seen = new Map(), roots = [];
    const at = (v) => {
      const k = attempt(() => dcKey(v)) ?? words(v);
      if (seen.has(k)) return seen.get(k);
      const t = { v, leaves: [], subs: [] }, up = attempt(() => parentOf(v));
      seen.set(k, t);
      (up ? at(up).subs : roots).push(t);
      return t;
    };
    for (const n of nodes) at(field(lead(n.rows), l)).leaves.push(n);
    const settle = (nodes) => { const keys = sort(nodes); return { all: nodes, keys, kids: cut(nodes) }; };
    const folder = (t, deep) => {
      const own = el.tree.only ? loosened(t, deep + 1) : settle([...t.leaves, ...t.subs.map((q) => made(q, deep + 1))]), rows = own.kids.flatMap((n) => n.rows);
      for (const n of own.kids) n.deep = deep + 1;
      rows.lead = stand(el, list, [[l, t.v]]);
      return { rows, folder: true, deep, ...own };
    };
    const made = (t, deep) => (!t.subs.length && t.leaves.length < 2 ? Object.assign(t.leaves[0], { deep }) : folder(t, deep));
    const loosened = (t, deep) => {
      const inner = t.subs.filter((q) => q.subs.length), rows = inOrder([...t.leaves, ...t.subs.filter((q) => !q.subs.length).flatMap((q) => q.leaves)].flatMap((n) => n.rows), list), own = settle(inner.map((q) => folder(q, deep)));
      return { ...own, kids: [...(rows.length ? [{ rows, loose: true, deep }] : []), ...own.kids] };
    };
    const out = el.tree.only ? loosened({ leaves: [], subs: roots }, 0) : settle(roots.map((t) => made(t, 0)));
    const stay = (own, up) => { for (const n of own.all) places.put(n.folder ? el.over : el, [n], up); places.order(own.all, own.keys, mostOf(el, own.all.length)); for (const n of own.kids) if (n.loose) n.up = up; else if (n.folder) stay(n, n.rows); };
    stay(out, list);
    return out.kids;
  };
  // One record of a group after another with its folders: draw(node, e, i) puts it out, inner(node) — what is under it.
  const step = (e, node, inner) => {
    const [was, deep] = [tier, inTree];
    if (e.tree) { tier += node.loose ? (node.deep ? 0 : -1) : node.deep ? 1 : 0; inTree = (node.deep || 0) + 1; }
    try { inner(node.folder ? e.over : e); } finally { tier = was; inTree = deep; }
  };

  // ---------- the looks ----------
  const named = look || String(top.out['МакетОформления'] || '') || 'Основной', lookName = SH_ENGLISH[named] || named;
  const theme = looks[lookName] || Object.entries(looks).find(([k]) => k.toLowerCase() === lookName.toLowerCase())?.[1] || looks['Основной'] || {};
  if (lookName && !looks[lookName] && Object.keys(looks).length) soft('Макет оформления «' + lookName + '» не найден, показан основной');
  const missing = lookName && Object.keys(looks).length && !looks[lookName] ? lookName : '';
  const failed = new Set();
  // Where a row and a column of a table have no records in common a resource is only «not filled»: it is neither equal to anything nor different from it.
  const hollow = (items, value, mode = 'ГруппаИ') => {
    const met = items.filter(shUsed).map((f) => (f.kind === 'filterGroup' ? hollow(f.p.items.items, value, shTail(f.p.op)) : dcFilterFields([f]).some((name) => value(name).none) ? shTail(f.p.op) === 'НеЗаполнено' : dcFilterTest(h, [f], (_, name) => value(name))(null)));
    return !met.length || (mode === 'ГруппаИли' ? met.some(Boolean) : mode === 'ГруппаНе' ? !met.every(Boolean) : met.every(Boolean));
  };
  const coloured = new WeakSet();
  const conditional = (f, list, place, path, read, shownLook) => {
    // A parameter of the data is the same everywhere.
    const value = (name) => { const own = fieldOf(name); return own && own.param ? field(null, name) : read(name); };
    for (const c of list) {
      if (c.not.has(place)) continue;
      if (c.fields.length && !(path && c.fields.includes(path))) continue;
      if (!c.fields.length && shownLook === false) continue;
      if (c.filter.length) {
        // A field there is none of in this place of the report: the condition is not met, whatever the rest of it says.
        if (dcFilterFields(c.filter).some((name) => value(name) === undefined)) continue;
        // A header over no records has nothing to compare.
        if (place === 'useInFieldsHeader' && dcFilterFields(c.filter).some((name) => value(name).k === 'null')) continue;
        const test = dcFilterFields(c.filter).some((name) => value(name).none) ? () => hollow(c.filter, value) : attempt(() => dcFilterTest(h, c.filter, (_, name) => value(name)));
        const met = test && attempt(() => ({ v: test(null) }));
        // A condition that could give the colour leaves no place for that of a negative number, met or not.
        if (c.look['ЦветТекста']) coloured.add(f);
        if (!met) { if (test === null || !failed.has(c)) { failed.add(c); note('Часть условий оформления здесь не вычисляется'); } continue; }
        if (!met.v) continue;
      }
      Object.assign(f, c.look);
      // The picture of a condition is as high as the font is.
      if (c.look['Картинка'] && c.look['Картинка'].picture) f['Картинка'] = { mode: 'ByFontSize', ...c.look['Картинка'] };
    }
    return f;
  };
  // The format 1C gives by the type of a field.
  const formatOf = (path) => { const t = typeOf(path); if (!t || t.types.length !== 1) return ''; if (t.types[0] === 'decimal') return t.fraction ? 'ЧДЦ=' + t.fraction : ''; if (t.types[0] === 'dateTime') return t.date === 'Date' ? 'ДЛФ=D' : t.date === 'Time' ? 'ДЛФ=T' : ''; return ''; };
  // The digits an expression has by its Выразить(…): those of a field are the ones its type or its own expression has.
  const scales = new Map();
  const scaleOf = (text) => { if (!scales.has(text)) { scales.set(text, null); const e = parsed(text); scales.set(text, e ? dcScaleOf(e, (path) => { const t = typeOf(path), f = fieldOf(path); return t && t.types.length === 1 && t.types[0] === 'decimal' ? t.fraction : f && f.expr ? scaleOf(f.expr) : f && f.scale ? f.scale() : null; }) : null); } return scales.get(text); };
  const digitsOf = (c, v) => { if (v.k === 'num' && partly(c.path)) { const f = fieldOf(c.path), n = f && f.scale ? f.scale() : null; return formatOf(c.path) || (n ? 'ЧДЦ=' + n : ''); } const own = s.totals.filter((t) => t.l === c.l), f = fieldOf(c.path) || (c.path.includes('.') && !c.system && s.dotted ? s.dotted(c.path) : null), list = own.length ? own.map((t) => t.expr) : f && f.expr ? [f.expr] : []; if (v.k === 'date') return !list.length && f && (f.day || f.ownDay && f.ownDay()) || list.length && list.every((t) => dcDayOnly(parsed(t))) ? 'ДЛФ=D' : ''; if (!list.length && f && f.ownScale && f.ownScale()) return 'ЧДЦ=' + f.ownScale(); const all = list.map(scaleOf); return all.length && all.every((n) => n === all[0]) && all[0] ? 'ЧДЦ=' + all[0] : ''; };
  // What a field is shown by: the value of its own expression over the record.
  const presented = (c, v, row) => {
    const own = fieldOf(c.path), e = own && own.pres && row ? parsed(own.pres) : null;
    const made = (e && attempt(() => dcShown(h, () => dcEval(h, e, { row, field, param })))) || v;
    return made && made.k === 'dctype' ? attempt(() => dcTypeText(h, made)) || h.str('') : made;
  };
  // ---- the templates of the scheme
  // A field outside an aggregate is what the place shows of it, inside — that of each record.
  const tplValue = (tpl, name, value, list) => {
    const e = tpl.params.has(name) ? parsed(tpl.params.get(name)) : null;
    if (!e) return { k: 'null' };
    const read = (n) => { const given = /^(?:ПараметрыДанных|DataParameters)\.(.+)$/i.exec(n), v = given ? param(given[1]) : value(n); return !v || v.none ? { k: 'null' } : v; };
    const v = attempt(() => dcShown(h, () => dcEval(h, e, { here: read, words, field, param, group: list, all: data, at: places.of(list), serial })));
    if (!v || v.k === 'unknown') { note('Часть выражений макетов здесь не вычисляется'); return { k: 'null' }; }
    return v;
  };
  const tplCell = (base, tpl, cell, looksOf, place, value, list, path = '') => {
    const f = { ...base }, each = cell.items.map((i) => (i.param === undefined ? { t: i.text } : { v: tplValue(tpl, i.param, value, list), format: i.format }));
    delete f['Размещение']; delete f['Формат'];
    const num = each.length === 1 && each[0].v && each[0].v.k === 'num';
    if (num) f['ГоризонтальноеПоложение'] = 'Right';
    Object.assign(f, cell.look);
    for (const l of looksOf) conditional(f, l, place, path, value);
    delete f['Формат']; delete f['ОбъединятьПоГоризонтали']; delete f['ОбъединятьПоВертикали'];
    let t = each.map((q) => (q.v ? words(q.v, q.format) : q.t)).join('');
    if (typeof f['Текст'] === 'string' && f['Текст']) t = f['Текст'];
    // The format of a part is that of the cell when there is nothing else in it.
    if (each.length === 1 && each[0].v && (num || each[0].v.k === 'null') && each[0].format) f['Формат'] = each[0].format;
    return { t, f, num, tpl: true };
  };
  // The lines of a template, `wide` columns of the block: the last cell of a line takes what is left.
  const tplRows = (tpl, base, looksOf, place, value, list, wide, more) => { // more: { part, row, path }
    const n = Math.max(...tpl.rows.map((r) => r.length)), out = [], roof = [];
    for (const r of tpl.rows) {
      const cells = [];
      for (let i = 0; i < n; i++) {
        const c = r[i] || { items: [], look: {} }, last = cells[cells.length - 1], down = c.look['ОбъединятьПоВертикали'] === true;
        if (last && c.look['ОбъединятьПоГоризонтали'] === true) { last.w++; last.down = last.down && down; } else cells.push({ at: i, w: 1, h: 1, down, ...tplCell(base, tpl, c, looksOf, place, value, list, more.path), ...(more.part ? { part: more.part } : {}) });
      }
      const end = cells[cells.length - 1];
      if (wide - end.at > end.w) { end.w = wide - end.at; end.caption = true; }
      out.push({ ...more.row, cells: cells.filter((c) => { const up = c.down && roof[c.at]; delete c.down; if (up && up.w === c.w) { up.h++; return false; } roof[c.at] = c; for (let i = 1; i < c.w; i++) roof[c.at + i] = null; return true; }) });
    }
    return out;
  };
  // The same lines put into rows of a sheet from a column on, the last one down to the bottom; gives the cells of the first.
  const tplInto = (rows, from, at, height, lines) => { lines.forEach((r, i) => { for (const c of r.cells) { const end = i + c.h === lines.length; rows[from + i].cells.push({ ...c, at: at + c.at, h: end ? height - i : c.h }); } }); };
  // The records the cell is counted over.
  let scope = null, grid = [], aside = 0;
  const NIL_CELL = { items: [], look: {} };
  const valueCell = (base, c, was, looksOf, place, value, res, row = null, side = '') => {
    const made = s.templates && !c.system && s.templates.fields.get(c.l);
    if (made) {
      if (made.odd) note('Макет поля не применён: ' + made.odd);
      else if (!made.nil && (made.rows.length !== 1 || made.rows[0].length !== 1)) return { t: '', f: { ...base }, tpl: true, field: c.path, lines: tplRows(made, base, looksOf, place, value, scope || (row ? [row] : []), tplWidth(made), { path: c.l }) };
      else return { ...tplCell(base, made, made.nil ? NIL_CELL : made.rows[0][0], looksOf, place, value, scope || (row ? [row] : []), c.l), field: c.path };
    }
    const named = fieldOf(c.path), said = named && named.avail ? chosenOf(named, was) : '', v = said ? h.str(said) : presented(c, was, row), f = { ...base }, num = v && v.k === 'num';
    if (num || side) f['ГоризонтальноеПоложение'] = side || 'Right';
    f['Размещение'] = res ? 'Block' : 'Wrap';
    const fmt = said ? '' : formatOf(c.path) || (num || v && v.k === 'date' ? digitsOf(c, v) : '');
    if (fmt) f['Формат'] = fmt;
    const own = fieldOf(c.path);
    if (own) Object.assign(f, own.look);
    for (const list of looksOf) conditional(f, list, place, c.l, value);
    let t = words(v, f['Формат']);
    const cell = { t, f, field: c.path, num };
    if (typeof f['Текст'] === 'string') { cell.t = f['Текст']; cell.num = false; cell.fixed = true; if (num && !side && !(own && own.look['ГоризонтальноеПоложение'])) delete f['ГоризонтальноеПоложение']; delete f['Формат']; }
    if (f['ВыделятьОтрицательные'] === true && num && Number(v.v) < 0 && !f['ЦветТекста'] && !coloured.has(f)) f['ЦветТекста'] = 'style:NegativeTextColor';
    if (f['ОтметкаНезаполненного'] === true && cell.t === '') cell.unfilled = true;
    return cell;
  };

  // ---------- the blocks ----------
  const outline = [], blocks = [], blank = () => blocks.push({ widths: [], gap: true, rows: [{ h: 40, cells: [{ t: '', f: {} }] }] });
  const place = (kind) => (kind === 'Output' ? true : kind === 'DontOutput' ? false : null);
  const cellOf = (base, t, part, where) => ({ t, part, f: conditional({ ...base }, top.looks, where, '', () => undefined) });
  const title = String(top.out['Заголовок'] || ''), titled = place(top.out['ВыводитьЗаголовок']);
  const given2 = (v, type) => words(v && v.k === 'rec' && v.type === 'СтандартнаяДатаНачала' ? h.member(v, 'Дата') : v, type && type.types.length === 1 && type.types[0] === 'dateTime' && type.date === 'Date' ? 'ДЛФ=D' : '');
  // A value of the list the scheme gives for a parameter is shown by its words there.
  const chosenOf = (p, v) => { if ((!v || v.k === 'undef') && p.type && p.type.types.some((t) => /Ref\.|Ссылка/.test(t))) return ''; const empty = p.type && p.type.types.length === 1 ? { decimal: { k: 'num', v: 0 }, boolean: { k: 'bool', v: false } }[p.type.types[0]] : null, key = (x) => (!x || /^(unknown|array|rec)$/.test(x.k) ? '' : dcKey(empty && x.k === 'undef' ? empty : x)), at = key(v), own = at && (p.avail || []).find((q) => q.text && key(q.value) === at); return own ? own.text : ''; };
  const info = [], filterText = (n) => shFilterText(h, n.filter, (path) => (fieldOf(path) || !path.includes('.') ? titleOf(path) : titleOf(path.slice(0, path.lastIndexOf('.'))) + '.' + titleOf(path)), formatOf, words);
  // The title and the filter of a group over it: [text, area, level, place of the looks].
  const above = (el) => {
    const out = el.n.out, own = place(out['ВыводитьЗаголовок']), t = String(out['Заголовок'] || ''), f = place(out['ВыводитьОтбор']) !== false && el.n.filter && el.n.filter.length ? filterText(el.n) : '';
    return [...(own === true || (own === null && t) ? [cellOf(shArea(theme, 'Заголовок', el.depth + 1), t, 'title', 'useInHeader')] : []), ...(f ? [cellOf(shArea(theme, 'Информация', 0), 'Отбор: ' + f, 'info', 'useInFilter')] : [])];
  };
  if (place(top.out['ВыводитьПараметрыДанных']) !== false) {
    const list = s.params.filter((p) => !p.hidden).map((p) => ({ p, own: top.params.find((q) => q.name.toLowerCase() === p.name.toLowerCase()) })).filter(({ p, own }) => own && (own.use || (own.full && p.always)))
      .map(({ p, own }) => ({ p, v: own.shown }));
    list.forEach(({ p, v }, i) => info.push([i ? '' : 'Параметры:', (p.title || SH_TITLE(p.name)) + ': ' + (chosenOf(p, v) || given2(v, p.type))]));
  }
  if (place(top.out['ВыводитьОтбор']) !== false && top.filter) { const t = filterText(top); if (t) info.push(['Отбор:', t]); }
  const hasTitle = titled === true || (titled === null && !!title);
  let led = 0;
  if (roots[0] && roots[0].list) { innerTitles(roots[0]); led = blocks.length; }
  if (hasTitle) { blank(); const f = shArea(theme, 'Заголовок', 1); blocks.push({ rows: [{ cells: [cellOf(f, title, 'title', 'useInHeader')] }] }); }
  if (info.length) { blank(); const f = shArea(theme, 'Информация', 0); blocks.push({ rows: info.map((r, i) => ({ ...(i ? {} : { group: [0, info.length - 1] }), cells: r.map((t, i) => cellOf(f, t, 'info', r[0] === 'Отбор:' ? 'useInFilter' : 'useInParameters')) })) }); }
  if (hasTitle || info.length) blank();
  if (led && (hasTitle || info.length || above(roots[0]).length)) outline.push([0, led - 1, 'End']);

  const attrs = String(top.out['РасположениеРеквизитов'] || 'Auto');
  let fixed = 0, fixedColumns = 0;
  const before = () => blocks.reduce((n, b) => n + b.rows.length, 0);
  // The records of sets with no link between them: an element takes those of the set its fields are of.
  const parts = given && given.parts;
  function rowsOf(el) {
    if (!parts) return data;
    const asked = new Set(), owner = (l) => { while (l.includes('.') && !parts.some((q) => q.has(l))) l = l.slice(0, l.lastIndexOf('.')); return l; }, known = new Set(parts.flatMap((q) => [...q]));
    const go = (e) => { if (e.other) return; if (e.table) { e.rows.forEach(go); e.columns.forEach(go); return; } for (const c of [...e.own, ...e.by.map((l) => ({ l }))]) { const l = owner(c.l); if (known.has(l)) asked.add(l); } for (const c of e.res) { const t = totalOf(c.l, e); for (const n of t && t.expr.trim() ? dcNames(parsed(t.expr)) : []) { const l = owner(n.toLowerCase()); if (known.has(l)) asked.add(l); } } (e.sequence || e.children).forEach(go); };
    go(el);
    const i = parts.findIndex((q) => [...asked].every((l) => q.has(l)));
    return i < 0 ? dcUnknown('поля разных наборов данных в одной группировке') : data.filter((r) => r.part === i);
  }
  roots.forEach((el, index) => {
    if (index) blank();
    if (el.other) { nestedInto(el); return; }
    if (el.list) { listBlocks(el, parts ? rowsOf(el) : null); return; }
    const data = rowsOf(el);
    if (!el.table && every2(el).some((e) => e.sequence)) { for (const c of above(el)) { blocks.push({ rows: [{ cells: [c] }] }); } if (above(el).length) blank(); splitInto(groupBlock(el, data)); return; }
    const over = above(el.table ? { n: el.n, depth: 1 } : el), block = el.table ? tableBlock(el, data) : groupBlock(el, data);
    if (!block) return;
    for (const c of over) blocks.push({ rows: [{ cells: [c] }] });
    if (over.length) { blank(); if (el.table) blocks[blocks.length - 1].rows[0].cells[0].f = over[over.length - 1].f; }
    if (index === 0 && roots.length === 1 && block.head && top.out['ФиксацияСверху'] !== 'DontUse') fixed = before() + block.head;
    if (index === 0 && roots.length === 1 && block.left && top.out['ФиксацияСлева'] !== 'DontUse') fixedColumns = block.left;
    blocks.push(block);
  });

  // A nested report is a report of its own: its blocks stand among the others as they are.
  function nestedInto(el) {
    const out = nested(el.n), from = before();
    if (!out) return 0;
    out.notes.forEach(note);
    for (const b of out.blocks) { b.done = true; blocks.push(b); }
    for (const [a, b, side] of out.outline) outline.push([a + from, b + from, side]);
    if (roots.length === 1 && el === roots[0]) { fixed = out.fixed ? from + out.fixed : 0; fixedColumns = out.fixedColumns; }
    return before() - from;
  }
  // Groups with tables and lists between their rows: a block for the rows up to each of them. Gives the number of lines.
  function splitInto(block, share = { n: 2 }) {
    const from = before(), starts = [], ends = [], gaps = [], rows = block.rows;
    let part = null;
    rows.forEach((r, i) => {
      if (!r.host) { if (!part) blocks.push(part = { rows: [], columns: [], head: i ? 0 : block.head, share }); starts[i] = ends[i] = before(); part.rows.push(r); return; }
      part = null;
      const c = r.host;
      starts[i] = before();
      if (c.list) { c.share = share; listBlocks(c, r.list); }
      else if (c.other) { blank(); gaps.push([starts[i], r.parent]); nestedInto(c); blank(); }
      else {
        const over = above({ n: c.n, depth: 1 }), was = tier; tier = 0;
        const own = tableBlock(c, r.list); tier = was;
        if (own) { blank(); gaps.push([starts[i], r.parent]); for (const t of over) blocks.push({ rows: [{ cells: [t] }] }); if (over.length) blank(); blocks.push(own); blank(); }
      }
      ends[i] = before() - 1;
    });
    // The blank line before a table is not folded with the group it is in, only with those above.
    rows.forEach((r) => {
      if (!r.group) return;
      const [a, b, side] = r.group, holes = gaps.filter(([at, e]) => e === r.of && at >= starts[a] && at <= ends[b]).map(([at]) => at);
      let start = starts[a];
      for (const at of [...holes, ends[b] + 1]) { if (at > start) outline.push([start, at - 1, side]); start = at + 1; }
      delete r.group;
    });
    return before() - from;
  }
  // Fields put together share a cell: those of a folder and the attributes with their owner: [{ joint, list, folder }].
  // An attribute of a field of the group: it stands beside that field and does not take the indent of the group.
  function besideOf(e, c) { const l = String(c.field || '').toLowerCase(); return l.includes('.') && e.by.some((b) => l.startsWith(b + '.')); }
  function joined(list) {
    const out = [];
    for (const c of list) {
      const dot = c.system ? -1 : c.l.lastIndexOf('.'), owner = dot > 0 && attrs !== 'Separately' ? out.find((q) => q.list.some((o) => c.l.startsWith(o.l + '.')) && !(q.joint && q.joint.placement === 'Together' && !c.folder.includes(q.joint))) : null;
      if (owner && attrs === 'SpecialPosition') { const own = owner.special; if (own) own.list.push(c); else { owner.special = { joint: owner, list: [c], folder: owner.folder }; out.splice(out.indexOf(owner) + 1, 0, owner.special); } continue; }
      if (owner) { owner.list.push(c); continue; }
      const f = c.folder.find((q) => q.placement === 'Together'), last = out[out.length - 1];
      if (f && last && last.joint === f) last.list.push(c); else out.push({ joint: f || null, list: [c], folder: f ? c.folder.slice(0, c.folder.indexOf(f) + 1) : c.folder });
    }
    return out;
  }
  // A caption of the header: of a field, of a folder (no field) or an empty one.
  function headCell(c, t, listOf, value, place = 'useInFieldsHeader') {
    const f = { ...shArea(theme, 'ЗаголовокТаблицы', 0), ...(c || t ? { 'Размещение': 'Wrap' } : {}) }, own = c && fieldOf(c.path);
    if (own) for (const [k, v] of Object.entries(own.look)) if (!/^(Формат|Текст)$/.test(k)) f[k] = v;
    for (const list of listOf) conditional(f, list, place, c ? c.l : '', value);
    delete f['Формат']; if (typeof f['Текст'] === 'string' && f['Текст']) t = f['Текст'];
    if (f['ОриентацияТекста']) delete f['ОриентацияТекста'];
    return { t, f, part: 'head', field: c ? c.path : '' };
  }
  function area(e, kind, foot) {
    if (e.detail) return shArea(theme, kind ? 'РесурсыДетальныхЗаписей' : 'ДетальныеЗаписи', 0);
    const level = e.folder && e.tree.real ? e.rank : e.children.length || (e.sequence || []).some((c) => c.list) ? e.rank + (e.tree && e.tree.real ? 1 : 0) : 0;
    return shArea(theme, (kind ? 'Ресурсы' : '') + (kind ? (foot ? 'Подвала' : 'Заголовка') : foot ? 'Подвал' : 'Заголовок') + 'Группировки', level);
  }
  function jointCell(each, side = '') { if (each[0].tpl) { const all = (t) => String(t).repeat(each.length), one = each[0], text = (c) => { const { 'ГоризонтальноеПоложение': side, ...look } = c.f; return { ...c, t: all(c.t), ...(c.num ? { num: false, f: look } : {}) }; }; return { ...text(one), ...(one.lines ? { lines: one.lines.map((r) => ({ ...r, cells: r.cells.map(text) })) } : {}) }; } const f = { ...each[0].f }; delete f['Формат']; delete f['ГоризонтальноеПоложение']; if (side) f['ГоризонтальноеПоложение'] = side; return { t: each.map((c) => c.t).join(', '), f, field: each[0].field }; }
  // The template of a field of several cells: a field is as wide and as tall as it.
  function cellsOf(c) { const t = s.templates && c && !c.system && s.templates.fields.get(c.l); return t && !t.odd && !t.nil && (t.rows.length > 1 || t.rows.some((r) => r.length > 1)) ? t : null; }
  function fieldWide(joint) { const t = joint && joint.list && joint.list.length ? cellsOf(joint.list[0]) : null; return t ? tplWidth(t) : 1; }
  function fieldTall(joint) { const t = joint && joint.list && joint.list.length ? cellsOf(joint.list[0]) : null; return t ? t.rows.length : 1; }
  // The places of the fields of several lines one under another: the first of each in one column, the second in the next, as wide as the widest.
  // Fields of a folder «в отдельной колонке» beside fields of none have a column after theirs (sided: aside is where it starts).
  function isAside(c) { return c.folder.some((q) => q.placement === 'SpecialColumn'); }
  function gridOf(owns, sided = false) { grid = []; const lists = owns.map(joined), plain = Math.max(0, ...lists.map((l) => l.filter((c) => !isAside(c)).length)); aside = sided && plain && lists.some((l) => l.some(isAside)) ? plain : 0; for (const list of lists) { const at = [0, aside]; list.forEach((c, i) => { const k = aside ? at[isAside(c) ? 1 : 0]++ : i; grid[k] = Math.max(grid[k] || 1, fieldWide(c)); }); } return grid.reduce((a, w) => a + w, 0); }
  function gridAt(i) { return grid.slice(0, i).reduce((a, w) => a + w, 0); }
  // The name of a field over the cells of its template: in the first of them, the others are empty.
  function overCells(cell, wide) { const { 'Размещение': placement, ...look } = cell.f; return wide < 2 || cell.w < wide ? [cell] : Array.from({ length: wide }, (_, i) => (i ? { ...cell, at: cell.at + i, w: i === wide - 1 ? cell.w - i : 1, t: '', f: look } : { ...cell, w: 1 })); }
  // Cells with lines of a template put in their place: a row becomes as many as the tallest of them takes.
  function unfold(block) {
    const rows = block.rows; if (!rows.some((r) => r.cells.some((c) => c.lines || c.least > 1))) return block;
    const high = rows.map((r) => Math.max(1, ...r.cells.filter((c) => c.h === 1 || !c.h).map((c) => Math.max(c.least || 1, c.lines ? c.lines.length : 1))));
    rows.forEach((r, i) => { for (const c of r.cells) if (c.h > 1 && (c.lines || c.least)) { let have = 0; for (let k = 0; k < c.h; k++) have += high[i + k]; const need = Math.max(c.least || 1, c.lines ? c.lines.length : 1); if (need > have) high[i + c.h - 1] += need - have; } });
    const at = []; let n = 0; for (const h of high) { at.push(n); n += h; } at.push(n);
    const out = []; rows.forEach((r, i) => { for (let k = 0; k < high[i]; k++) out.push(k ? { cells: [], level: r.level, ...(r.head ? { head: true } : {}) } : { ...r, cells: [], ...(r.group ? { group: [at[r.group[0]], at[r.group[1] + 1] - 1, r.group[2]] } : {}) }); });
    rows.forEach((r, i) => {
      for (const c of r.cells) {
        const tall = at[i + (c.h || 1)] - at[i], { lines, least, loose, inner, ...own } = c;
        // A cell of a field the line does not have is empty in each of its lines.
        if (loose && !lines && !(c.h > 1)) { const { 'Размещение': placement, 'Отступ': indent, ...bare } = own.f; for (let k = 0; k < tall; k++) out[at[i] + k].cells.push(k ? { ...own, t: '', f: own.t ? bare : own.f } : own); continue; }
        if (!lines) { out[at[i]].cells.push({ ...own, ...(tall > 1 || c.h ? { h: tall } : {}) }); continue; }
        const wide = Math.max(...lines.flatMap((l) => l.cells.map((q) => q.at + q.w))), from = c.at, w = c.w || 1;
        lines.forEach((l, k) => l.cells.forEach((q, j) => {
          const f = c.f['Отступ'] !== undefined && !k && !j && q.f['Отступ'] === undefined ? { ...q.f, 'Отступ': c.f['Отступ'] } : q.f, { caption, ...cell } = q;
          out[at[i] + k].cells.push({ ...cell, f, at: from + q.at, w: q.at + q.w === wide ? w - q.at : q.w, h: k + q.h === lines.length ? tall - k : q.h, field: c.field });
        }));
      }
    });
    for (const r of out) r.cells.sort((a, b) => a.at - b.at);
    return { ...block, rows: out, head: block.head ? at[block.head] : block.head, ...(block.hidden ? { hidden: block.hidden.map(([a, b, side]) => [at[a], at[b + 1] - 1, side]) } : {}) };
  }
  // The own fields of a line over n columns: the last one takes what is left.
  // Attributes in a place of their own keep a column the other groups leave empty.
  function slots(own, n) { const list = joined(own);
    if (aside) {
      const side = (list, from, to, k) => (list.length ? list.map((c, i) => { const at = gridAt(k + i); return { at, w: i === list.length - 1 ? to - at : grid[k + i], path: [...capped(c.folder), c] }; }) : Array.from({ length: to - from }, (_, i) => ({ at: from + i, w: 1, path: [null] })));
      const mid = gridAt(aside);
      return [...side(list.filter((c) => !isAside(c)), 0, mid, 0), ...side(list.filter(isAside), mid, n, aside)];
    }
    if (attrs === 'SpecialPosition' && list.length && n > list.length && !list.some((c) => c.special) && special()) return [...list.map((c, i) => ({ at: i, w: 1, path: [...capped(c.folder), c] })), { at: list.length, w: n - list.length, path: [null] }]; if (grid.some((w) => w > 1)) return list.map((c, i) => { const at = gridAt(i); return { at, w: i === list.length - 1 ? n - at : grid[i], path: [...capped(c.folder), c] }; }); return list.length ? list.map((c, i) => ({ at: i, w: i === list.length - 1 ? n - i : 1, path: [...capped(c.folder), c] })) : [{ at: 0, w: n, path: [null] }]; }
  function special() { const any = (e) => e.other ? false : e.table ? [...e.rows, ...e.columns].some(any) : joined(e.own).some((c) => c.special) || e.children.some(any); return roots.some(any); }
  // Resources among the fields: each has a column of its own, the fields stand between them where their line has them.
  // -> { n, parts(e): [{ at, w, list | res | nothing }], anchors }
  // A field with a template of several cells takes as many columns as it has (size: in the lines of a header it is its height).
  function mixedLayout(els, size = fieldWide) {
    if (els.some((e) => e.line.some((c) => c.folder.length))) return foldedLayout(els, size);
    const anchors = [], gapsOf = new Map();
    for (const e of els) for (const c of e.line) if (e.res.includes(c) && !anchors.some((a) => a.l === c.l)) anchors.push(c);
    for (const e of els) {
      const gaps = Array.from({ length: anchors.length + 1 }, () => []), any = e.line.some((c) => e.res.includes(c));
      let wait = [];
      for (const c of e.line) { if (!e.res.includes(c)) { wait.push(c); continue; } gaps[anchors.findIndex((a) => a.l === c.l)].push(...wait); wait = []; }
      gaps[any ? anchors.length : 0].push(...wait);
      gapsOf.set(e, gaps.map((g) => joined(g)));
    }
    const sum = (list) => list.reduce((a, w) => a + w, 0), wide = Array.from({ length: anchors.length + 1 }, (_, i) => { const out = []; for (const e of els) gapsOf.get(e)[i].forEach((c, k) => { out[k] = Math.max(out[k] || 1, size(c)); }); return out; }), room = anchors.map((c) => size({ list: [c] }));
    const parts = (e) => {
      const out = [], gaps = e ? gapsOf.get(e) : null;
      let at = 0;
      wide.forEach((ws, i) => {
        const w = sum(ws);
        if (w) { const g = gaps[i]; if (!g.length) for (let k = 0; k < w; k++) out.push({ at: at + k, w: 1 }); else g.forEach((c, k) => { const from = sum(ws.slice(0, k)); out.push({ at: at + from, w: k === g.length - 1 ? w - from : ws[k], joint: c }); }); at += w; }
        if (i < anchors.length) { const c = e.res.find((r) => r.l === anchors[i].l); if (c) out.push({ at, w: room[i], anchor: i, res: c }); else for (let k = 0; k < room[i]; k++) out.push({ at: at + k, w: 1, anchor: i }); at += room[i]; }
      });
      return out;
    };
    return { n: sum(wide.flat()) + sum(room), anchors, parts };
  }
  // The same with folders of fields. A folder with a resource keeps its place as a resource does; in it the fields of a line stand one after another
  // from its first column, under its title — the fields of all the lines. Vertically they are one under another, together — in one cell.
  function foldedLayout(els, size = fieldWide) {
    const has = (it) => (it.items ? it.items.some(has) : !!it.res), key = (it) => it.f || (it.res || it.joint.list[0]).l;
    const gone = (it) => it.f && it.f.placement === 'SpecialColumn', mode = (it) => (it.f.placement === 'Vertically' ? 'V' : it.f.placement === 'Together' || gone(it) && it.f.folder && !has(it) ? 'T' : 'H');
    const treeOf = (e) => {
      const root = [], order = (c) => (e.picked || e.line).indexOf(c);
      for (const c of e.line) { let into = root; for (const f of c.folder) { let it = into.find((q) => q.f === f); if (!it) into.push(it = { f, items: [] }); into = it.items; } into.push(e.res.includes(c) ? { res: c } : { own: c }); }
      const tidy = (items, glued) => {
        for (const it of items) if (it.f) it.items = tidy(it.items, mode(it) === 'T');
        // Fields with their attributes are one.
        const own = items.filter((it) => it.own), joints = glued ? own.map((it) => ({ joint: null, list: [it.own], folder: [] })) : joined(own.map((it) => it.own).map((c) => (c.folder.some((q) => q.placement === 'Together') ? { ...c, folder: [] } : c)));
        const out = items.flatMap((it) => { if (!it.own) return [it]; const at = joints.findIndex((q) => q.list[0].l === it.own.l); return at < 0 ? [] : [{ joint: joints[at] }]; });
        // Fields together under no title are one field of the line.
        out.forEach((it, i) => { if (it.f && !it.f.folder && it.f.placement === 'Together' && !has(it)) out[i] = { joint: { joint: it.f, list: it.items.flatMap(function leaves(q) { return q.f ? q.items.flatMap(leaves) : q.joint.list; }), folder: [] } }; });
        if (glued) out.sort((a, b) => order(a.res || e.line.find((c) => c.l === key(a))) - order(b.res || e.line.find((c) => c.l === key(b))));
        return [...out.filter((it) => !gone(it)), ...out.filter(gone)];
      };
      return tidy(root, false);
    };
    const trees = new Map(els.map((e) => [e, treeOf(e)]));
    // Every folder with the fields of all the lines.
    const whole = new Map(), born = new Map(), join = (it, e) => {
      if (!it.f) return it;
      let u = whole.get(it.f); if (!u) { whole.set(it.f, u = { f: it.f, items: [] }); born.set(it.f, e); }
      for (const q of it.items) { const own = join(q, e); if (!u.items.some((k) => key(k) === key(own))) u.items.push(own); }
      return u;
    };
    for (const e of els) for (const it of trees.get(e)) join(it, e);
    const of = (it) => (it.f ? whole.get(it.f) : it), sum = (list) => list.reduce((a, w) => a + w, 0);
    const wide = (it) => { const u = of(it); return !u.f ? size(u.res ? { list: [u.res] } : u.joint) : mode(u) === 'T' ? 1 : mode(u) === 'V' ? Math.max(...u.items.map(wide)) : sum(u.items.map(wide)); };
    // A folder with no title has no line for it.
    const named = (u) => (u.f.folder ? 1 : 0);
    const tall = (it) => { const u = of(it); return !u.f ? 1 : mode(u) === 'T' ? named(u) + 1 : named(u) + (mode(u) === 'V' ? sum(u.items.map(tall)) : Math.max(...u.items.map(tall))); };
    // The places: the kept ones and the fields between them.
    const kept = [], gapsOf = new Map(), stays = (it) => !!it.f || has(it);
    for (const e of els) for (const it of trees.get(e)) if (stays(it) && !kept.some((k) => key(k) === key(it))) kept.push(of(it));
    for (const e of els) {
      const gaps = Array.from({ length: kept.length + 1 }, () => []), list = trees.get(e), any = list.some(stays);
      let wait = [];
      for (const it of list) { if (!stays(it)) { wait.push(it); continue; } gaps[kept.findIndex((k) => key(k) === key(it))].push(...wait); wait = []; }
      gaps[any ? kept.length : 0].push(...wait);
      gapsOf.set(e, gaps);
    }
    const slots = Array.from({ length: kept.length + 1 }, (_, i) => { const out = []; for (const e of els) gapsOf.get(e)[i].forEach((it, k) => { out[k] = Math.max(out[k] || 1, wide(it)); }); return out; });
    const anchors = kept.map((k) => k.res || { l: '', folder: [], title: '' });
    const layout = (e) => {
      const out = [], gaps = e ? gapsOf.get(e) : null, list = e ? trees.get(e) : [];
      let at = 0;
      slots.forEach((ws, i) => {
        ws.forEach((w, k) => { const it = gaps && gaps[i][k]; if (it || !gaps || !gaps[i].length || k > gaps[i].length - 1) { if (!(gaps && gaps[i].length && k > gaps[i].length - 1)) out.push({ at, w: it && k === gaps[i].length - 1 ? sum(ws.slice(k)) : w, it }); } at += w; });
        if (i < kept.length) { const w = wide(kept[i]); out.push({ at, w, anchor: i, it: list.find((q) => key(q) === key(kept[i])) }); at += w; }
      });
      return out;
    };
    const parts = (e) => {
      const out = [], put = (it, at, w, more) => {
        if (!it) { for (let k = 0; k < w; k++) out.push({ at: at + k, w: 1, ...more }); return; }
        if (!it.f) { out.push({ at, w: it.res ? Math.min(w, size({ list: [it.res] })) : w, ...(it.res ? { res: it.res } : { joint: it.joint }), ...more }); if (it.res && w > size({ list: [it.res] })) put(null, at + size({ list: [it.res] }), w - size({ list: [it.res] }), more); return; }
        const kind = mode(of(it)), flat = it.items.flatMap(function leaves(q) { return q.f ? q.items.flatMap(leaves) : [q]; });
        if (kind === 'T') { out.push({ at, w, glue: has(of(it)) || gone(it) || born.get(it.f) === e ? flat : [], ...more }); return; }
        if (kind === 'V') { out.push({ at, w, stack: flat, ...more }); return; }
        let x = at; const u = of(it);
        it.items.forEach((q, i) => { const own = wide(u.items[i] || q), last = i === it.items.length - 1; const room = last && !has(q) ? at + w - x : Math.max(own, wide(q)); put(q, x, room, more); x += room; });
        if (x < at + w) put(null, x, at + w - x, more);
      };
      for (const p of layout(e)) put(p.it, p.at, p.w, p.anchor === undefined ? {} : { anchor: p.anchor });
      return out;
    };
    const head = (shown, rows, least, looks, value) => {
      const base = rows.length, lines = shown.filter((e) => e.line.length), done = new Set(), plan = [];
      for (const e of lines) { const fresh = layout(e).filter((p) => p.it && !done.has(key(p.it)) && !whole.get(key(p.it)) || p.it && p.it.f && !done.has(p.it.f)); if (!fresh.length) continue; for (const p of fresh) if (p.it.f || p.it.res) done.add(key(p.it)); plan.push({ fresh, size: Math.max(1, ...fresh.map((p) => tall(p.it))) }); }
      const heads = Math.max(least, sum(plan.map((p) => p.size)));
      for (let i = 0; i < heads; i++) rows.push({ cells: [], head: true });
      const busy = Array.from({ length: heads }, () => []);
      const cell = (at, w, r, hh, what, over = null) => { for (let i = r; i < r + hh; i++) for (let k = 0; k < w; k++) busy[i][at + k] = true; rows[base + r].cells.push(...overCells({ at, w, h: hh, ...what }, over ? fieldWide({ list: over }) : 1)); };
      const name = (list) => headCell(list[0], list.map((q) => q.title).join(', '), looks, value);
      const draw = (it, at, w, from, to) => {
        const u = of(it), end = has(u) ? heads : to;
        if (!u.f) { cell(at, w, from, end - from, name(u.res ? [u.res] : u.joint.list), u.res ? [u.res] : u.joint.list); return; }
        const under = from + named(u); if (named(u)) cell(at, w, from, 1, headCell(null, u.f.folder, looks, value));
        if (mode(u) === 'T') { cell(at, w, under, end - under, name(u.items.flatMap((q) => (q.res ? [q.res] : q.joint ? q.joint.list : [])))); return; }
        if (mode(u) === 'V') { let r = under; u.items.forEach((q, i) => { const last = i === u.items.length - 1, hh = tall(q); if (q.f) draw(q, at, w, r, last ? to : r + hh); else cell(at, w, r, last ? end - r : 1, name(q.res ? [q.res] : q.joint.list), q.res ? [q.res] : q.joint.list); r += hh; }); return; }
        let x = at; u.items.forEach((q, i) => { const last = i === u.items.length - 1, own = last ? at + w - x : wide(q); draw(q, x, own, under, to); x += own; });
      };
      let from = 0;
      plan.forEach((p, i) => { const to = i === plan.length - 1 ? heads : from + p.size; for (const q of p.fresh) { const top = gone(q.it) && !q.it.f.folder; draw(q.it, q.at, q.w, top ? 0 : from, top ? tall(q.it) : to); } from = to; });
      for (let r = 0; r < heads; r++) for (let k = 0; k < n; k++) if (!busy[r][k]) cell(k, 1, r, 1, headCell(null, '', looks, value));
      return heads;
    };
    const n = sum(slots.flat()) + sum(kept.map(wide));
    // The lines of a caption of a column: a folder has a line for its title and one for each of its fields this group has; an outer field it has not is an empty one.
    const lanes = (e) => {
      const out = [], put = (it, full) => {
        if (!it.f) { out.push(it.res ? { res: it.res, full } : { own: it.joint.list }); return; }
        if (it.f.folder) out.push({ title: it.f.folder });
        if (mode(of(it)) === 'T') { out.push({ glue: it.items.flatMap(function leaves(q) { return q.f ? q.items.flatMap(leaves) : [q]; }) }); return; }
        for (const u of of(it).items) { const q = it.items.find((q) => key(q) === key(u)); if (q) put(q, mode(of(it)) !== 'V'); }
      };
      for (const p of layout(e)) { if (p.it) { put(p.it, false); continue; } const last = out[out.length - 1]; if (last && last.res) last.h = (last.h || 1) + 1; else out.push({}); }
      return out;
    };
    const lanesTall = (e) => lanes(e).reduce((k, c) => k + (c.h || 1), 0);
    return { n, anchors, parts, head, lanes, lanesTall, folded: true };
  }
  // The overall totals of such a place: one under another they are there only when the first is a resource.
  function foldedTotal(p, sumCell, f) {
    if (p.res) return sumCell(p.res);
    const bare = { t: '', f: { ...f } };
    if (p.stack) return p.stack[0].res || p.at > 0 ? severalCells(p, (q) => (q.res ? sumCell(q.res) : bare)) : { ...bare, least: p.stack.length, label: true };
    if (p.glue) { const own = severalCells({ glue: p.glue.filter((q) => q.res) }, (q) => sumCell(q.res)); return own ? { ...own, label: !p.at && p.glue.length > 0 && !p.glue[0].res } : { ...bare, label: true }; }
    return bare;
  }
  // What a place of several fields shows: together in a cell or one under another.
  function severalCells(p, one) {
    if (p.glue) { const each = p.glue.map(one).filter(Boolean); return each.length ? { ...(each.length > 1 ? jointCell(each) : each[0]), sum: p.glue.every((q) => q.res) } : null; }
    const each = p.stack.map((q) => one(q) || { t: '', f: {} });
    return each.length > 1 ? { t: '', f: { ...each[0].f }, field: each[0].field, sum: p.stack.every((q) => q.res), inner: Math.max(0, p.stack.findIndex((q) => !q.res)), lines: each.flatMap((c) => c.lines ? c.lines.map((r) => ({ cells: r.cells.map((q) => ({ ...q, field: c.field })) })) : [{ cells: [{ at: 0, w: Math.max(1, ...each.flatMap((q) => (q.lines || []).flatMap((r) => r.cells.map((k) => k.at + k.w)))), h: 1, ...c }] }]) } : { ...each[0], ...(p.stack[0].res ? { sum: true } : {}) };
  }
  // Its header from the end of the rows on: a line for a group, a resource goes down through all of them. keys — fields apart, one line.
  function mixedHead(mix, shown, rows, least, looks, value, keys = null) {
    if (mix.head && !keys) return mix.head(shown, rows, least, looks, value);
    const base = rows.length, lines = shown.filter((e) => e.line.length), done = new Set(), tall = (p) => (p.joint || p.res ? capped(p.joint ? p.joint.folder : p.res.folder).length + 1 : 1);
    const sizes = keys ? [1] : lines.map((e) => Math.max(1, ...mix.parts(e).map(tall))), heads = Math.max(least, sizes.reduce((a, b) => a + b, 0));
    for (let i = 0; i < heads; i++) rows.push({ cells: [], head: true });
    const put = (list, from, to) => list.forEach((c, i) => c.path.forEach((p, d) => {
      const last = d === c.path.length - 1, prev = list[i - 1], same = (q) => q && q.path[d] === p && q.path.length > d + 1;
      if (!last && prev && same(prev)) return;
      let w = c.w; if (!last) for (let j = i + 1; same(list[j]); j++) w += list[j].w;
      rows[base + from + d].cells.push(...overCells({ at: c.at, w, h: last ? (c.end ? heads : to) - from - d : 1, ...(p && p.list ? headCell(p.list[0], p.list.map((q) => q.title).join(', '), looks, value) : headCell(null, p ? p.folder : '', looks, value)) }, fieldWide(p)));
    }));
    let from = 0;
    if (keys) put(keys, 0, heads);
    else lines.forEach((e, i) => {
      const to = i === lines.length - 1 ? heads : from + sizes[i];
      put(mix.parts(e).filter((p) => p.anchor === undefined || !done.has(p.anchor)).map((p) => { if (p.anchor === undefined) return { at: p.at, w: p.w, path: p.joint ? [...capped(p.joint.folder), p.joint] : [null] }; done.add(p.anchor); const c = mix.anchors[p.anchor]; return { at: p.at, w: p.w, end: true, path: [...capped(c.folder), { list: [c] }] }; }), from, to);
      from = to;
    });
    return heads;
  }
  // Fields apart: a column for each, in the gap its group has it in.
  function mixKeysOf(mix, shown) {
      const gaps = Array.from({ length: mix.anchors.length + 1 }, () => []);
      for (const e of shown) for (const p of e.line) { if (e.res.includes(p) || gaps.some((g) => g.some((k) => k.l === p.l))) continue; const next = e.line.slice(e.line.indexOf(p)).find((c) => e.res.includes(c)); gaps[next ? mix.anchors.findIndex((a) => a.l === next.l) : e.res.length ? mix.anchors.length : 0].push(p); }
      let at = 0; const out = [];
      const next = (c) => { const w = fieldWide({ list: [c] }), from = at; at += w; return { at: from, w }; };
      gaps.forEach((g, i) => { for (const c of g) out.push({ ...next(c), key: c, path: [...capped(c.folder), { list: [c] }] }); if (i < mix.anchors.length) out.push({ ...next(mix.anchors[i]), end: true, anchor: i, path: [...capped(mix.anchors[i].folder), { list: [mix.anchors[i]] }] }); });
      return out;
  }
  function groupBlock(root, data, inner = false) {
    const els = []; const walk = (e) => { els.push(e); e.children.forEach(walk); }; walk(root);
    const separate = String(root.out['РасположениеПолейГруппировки'] || top.out['РасположениеПолейГруппировки'] || 'Together'), apart = /^Separately/.test(separate);
    const noTotals = (e) => String(e.out['РасположениеИтогов'] || 'Auto'), live = (e) => e.n.selection.length > 0 || e.whole || !!e.tpl.row || !!e.tpl.foot || e.children.some(live), placed = (e) => (live(e) ? String(e.out['РасположениеГруппировки'] || 'Begin') : 'None'), only = (e) => !!(e.tree && e.tree.only);
    const res = []; for (const e of els) if (noTotals(e) !== 'None') for (const c of e.res) if (!res.some((r) => r.l === c.l)) res.push(c);
    const shown = els.filter((e) => placed(e) !== 'None' || only(e)), mix = els.some((e) => e.still || e.upright) && !(apart && !els.some((e) => e.still)) ? mixedLayout(shown) : null;
    const keys = []; if (apart) for (const e of els) for (const c of e.own) if (!keys.some((k) => k.l === c.l)) keys.push(c);
    if (keys.some((c) => !isAside(c))) keys.sort((a, b) => isAside(a) - isAside(b));
    const n = apart ? Math.max(1, gridOf([keys])) : Math.max(1, gridOf(shown.map((e) => e.own), true));
    // Resources of a joint cell with a template: a line for each in every group.
    const layered = (c) => c.folder.find((q) => q.layered) || null, holders = els.filter((e) => noTotals(e) !== 'None' && e.res.some((c) => c.folder.some((q) => q.layered)));
    const plainCols = mix ? [] : joined(res), cols = holders.length < 2 ? plainCols : plainCols.flatMap((c, i) => {
      const f = layered(c); if (!f) return [c];
      if (i && layered(plainCols[i - 1]) === f) return [];
      return holders.flatMap((e, k) => plainCols.filter((q) => layered(q) === f).map((q) => ({ ...q, level: e, untitled: k > 0 })));
    });
    // Resources one under another: all of them with their names in a column, or those of a folder.
    const upright = !mix && String(root.out['РасположениеРесурсов'] || top.out['РасположениеРесурсов'] || '') === 'Vertically' && cols.length > 0;
    const stacks = [];
    cols.forEach((c, i) => {
      const f = upright ? 'all' : c.folder.find((q) => q.placement === 'Vertically' || q.layered) || null, last = stacks[stacks.length - 1];
      if (f && last && last.by === f) last.list.push(i); else stacks.push({ by: f, list: [i] });
    });
    const tallest = Math.max(1, ...stacks.map((q) => q.list.length)), shift = upright ? 1 : 0;
    // A resource is as wide as its template.
    let sumsWide = 0; for (const q of stacks) { q.at = sumsWide; q.w = Math.max(...q.list.map((i) => fieldWide(cols[i]))); sumsWide += q.w; }
    const rows = [];
    // Templates may be wider than the block: the last cells of all its rows take the rest.
    const natural = mix ? mix.n : inner && els.every((e) => e.tpl.row && !e.tpl.row.nil) ? 1 : n + sumsWide + shift, breaks = (e) => !!(e.tpl.row || e.tpl.head);
    const wide = Math.max(natural, ...els.flatMap((e) => [e.tpl.row, e.tpl.foot, e.tpl.head]).filter((t) => t && !t.nil).flatMap((t) => t.rows.map((r) => r.length)));
    const stretch = (list, from, to = wide) => { if (to > from) for (const r of list) for (const c of r.cells) if (c.at + c.w === from) c.w = to - c.at; };
    // A row put into the sheet: as many lines as the tallest stack takes. Gives its first line.
    const add = (row) => {
      if (tallest === 1 && !upright) { if (!mix && sumsWide > stacks.length) for (const c of row.cells) if (c.at >= n) { const q = stacks[c.at - n]; c.at = n + q.at; c.w = q.w; } rows.push(row); stretch([row], natural); return row; }
      const out = Array.from({ length: tallest }, (_, i) => (i ? { cells: [], level: row.level } : { ...row, cells: [] }));
      for (const c of row.cells) if (c.at < n) out[0].cells.push({ ...c, h: tallest });
      stacks.forEach((q, j) => q.list.forEach((i, d) => {
        const c = row.cells.find((e) => e.at === n + i), high = d === q.list.length - 1 ? tallest - d : 1;
        if (upright) { const f = { ...c.f }; for (const k of ['ГоризонтальноеПоложение', 'Размещение', 'Формат', 'Отступ']) delete f[k]; if (row.total) f['Размещение'] = 'Wrap'; out[d].cells.push({ at: n, w: 1, h: high, t: cols[i].list.map((e) => e.title).join(', '), f, field: c.field, part: 'name', ...(c.lines && c.lines.length > 1 ? { loose: true } : {}) }); }
        if (cols[i].level && !c.field && q.w > 1) for (let k = 0; k < q.w; k++) out[d].cells.push({ ...c, at: n + q.at + shift + k, w: 1, h: high });
        else out[d].cells.push({ ...c, at: n + q.at + shift, w: q.w, h: high });
      }));
      rows.push(...out);
      stretch(out, natural);
      return out[0];
    };
    // The looks of the header and of the overall totals: the settings' own, then those of every group down.
    const every = [top.looks, ...els.map((e) => e.looks)], grand = [top.looks, root.looks];
    // The overall totals are those of the records left in the outer group.
    const outer = records(root, data), kept = root.n.filter && root.n.filter.length || limits(root) ? outer.flatMap((r) => r.rows) : data.slice();
    places.root(root, outer, kept);
    const sums = new Map(), overall = (name) => { const l = name.toLowerCase(); if (!resource(l)) return undefined; if (!sums.has(l)) sums.set(l, total(l, kept, null)); return sums.get(l); };
    // ---- the header
    // A group with a template of its rows or of its header starts a header of its own, over its records inside each record above;
    // the header before it ends there. Under a template of rows every group has its own.
    const begins = new Set(); { const go = (e) => { for (const c of e.children) { if (breaks(c) || e.tpl.row) begins.add(c); go(c); } }; go(root); }
    const partOf = (e) => { const out = []; let on = true; const go = (c) => { out.push(c); for (const q of c.children) { if (begins.has(q) && placed(q) !== 'None' && placed(c) !== 'None') on = false; if (!on) return; go(q); } }; go(e); return out; };
    let many = false;
    // Fields apart: a column for each, in the gap its group has it in.
    function mixKeys() { return mixKeysOf(mix, shown); }
    const headOf = (e, over, value) => {
      const start = rows.length;
      // Records put over the line of their group by a template of its end have no header.
      if (e === root && !e.tpl.head && !e.tpl.row && e.tpl.foot && placed(e) === 'End') return 0;
      if (e.tpl.head) { if (!e.tpl.head.nil && (e.n.selection.length || e.tpl.row)) rows.push(...tplRows(e.tpl.head, shArea(theme, 'ЗаголовокТаблицы', 0), every, 'useInFieldsHeader', value, over, wide, { part: 'head', row: { head: true } })); }
      else if (!e.tpl.row || e === root && placed(e) === 'None') { const part = e.tpl.row ? shown : partOf(e).filter((q) => placed(q) !== 'None' || only(q)); plainHead(part, apart || !begins.size ? n : grid.some((w) => w > 1) ? n : Math.max(1, ...part.map((q) => joined(q.own).length))); if (e !== root && rows.length > start) many = true; }
      return rows.length - start;
    };
    const plainHead = (shown, n) => {
    const base = rows.length;
    if (mix) {
      // The header of a part of the groups has the places of these groups only.
      const own = begins.size && !apart && shown.length ? mixedLayout(shown) : mix;
      mixedHead(own, shown, rows, 1, every, overall, apart ? mixKeys() : null);
      if (own !== mix) stretch(rows.slice(base), own.n, mix.n);
      stretch(rows.slice(base), mix.n);
      return;
    }
    // Columns of a line of the header with the folders over them: { at, path: [folder…, column] }; a folder is one cell over its columns.
    if (els.some((e) => /^Separately/.test(String(e.out && e.out['РасположениеПолейГруппировки'] || e.n && e.n.out && e.n.out['РасположениеПолейГруппировки'] || ''))) && els.some((e) => e !== root && e.own.length && placed(e) === 'None' && e.children.length)) note('Раздельные поля группировок вместе с группировкой без расположения показаны не так, как в 1С');
    // A group that is not shown between those that are has an empty line.
    const lower = (e) => e.children.some((c) => shown.includes(c) || lower(c)), upper = (e) => els.some((p) => p.children.includes(e) && (shown.includes(p) || upper(p))), hollow = (e) => !apart && !aside && !e.table && e.own.length > 0 && !shown.includes(e) && lower(e) && upper(e);
    const lines = (apart ? [keys] : els.filter((e) => shown.includes(e) && !e.whole && e.own.length || hollow(e)).map((e) => (hollow(e) ? [] : e.own))).filter((own) => own.length || !apart).map((own) => slots(own, n)), levels = apart ? shown.filter((e) => e.own.length).length : lines.length;
    // Fields of both kinds go into the header by themselves: a line of each beside a line of the other.
    if (aside) {
      const of = (own, side) => slots(own, n).filter((c) => (c.at >= gridAt(aside)) === side), owns = shown.filter((e) => !e.whole && e.own.length).map((e) => e.own);
      const plain = owns.filter((own) => own.some((c) => !isAside(c))).map((own) => of(own, false)), other = owns.filter((own) => own.some(isAside)).map((own) => of(own, true));
      lines.length = 0;
      for (let i = 0; i < Math.max(plain.length, other.length); i++) lines.push([...(plain[i] || []), ...(other[i] || of([], true))].map((c) => (i === plain.length - 1 && c.at < gridAt(aside) ? { ...c, end: true } : c)));
    }
    const tall = (list) => Math.max(1, ...list.map((c) => c.path.length));
    // The title of a column of its own is in every line of the header.
    const copies = new Map(), again = (f) => { if (!copies.has(f)) copies.set(f, [f, ...Array.from({ length: Math.max(0, levels - 1) }, () => ({ ...f }))]); return copies.get(f); };
    const sums2 = upright ? [{ at: 0, w: 1 + sumsWide, path: [null] }] : stacks.map((q) => ({ at: q.at, w: q.w, path: [...cols[q.list[0]].folder.flatMap((f) => (!f.folder ? [] : f.placement === 'SpecialColumn' ? again(f) : [f])), ...q.list.map((k) => (cols[k].untitled ? null : cols[k]))] }));
    const heads = lines.length ? Math.max((inner || base) && upright ? Math.min(2, cols.length) : 0, lines.reduce((k, l) => k + tall(l), 0), cols.length ? tall(sums2) : 1) : 0;
    for (let r = 0; r < heads; r++) rows.push({ cells: [], head: true });
    const drawHead = (list, from, to, shift) => list.forEach((c, i) => c.path.forEach((p, d) => {
      const last = d === c.path.length - 1, prev = list[i - 1];
      if (!last && prev && prev.path[d] === p && prev.path.length > d + 1) return;
      let w = c.w; if (!last) for (let j = i + 1; list[j] && list[j].path[d] === p && list[j].path.length > d + 1; j++) w += list[j].w;
      if (!p && shift && holders.length > 1 && c.w > 1) { for (let k = 0; k < c.w; k++) rows[base + from + d].cells.push({ at: shift + c.at + k, w: 1, h: last ? to - from - d : 1, ...headCell(null, '', every, overall) }); return; }
      if (aside && !p && !shift) { for (let r = from; r < to; r++) rows[base + r].cells.push({ at: c.at, w, h: 1, ...headCell(null, '', every, overall) }); return; }
      rows[base + from + d].cells.push(...overCells({ at: shift + c.at, w, h: last ? (c.end ? heads : to) - from - d : 1, ...(p && p.list ? headCell(p.list[0], p.list.map((q) => q.title).join(', '), every, overall) : headCell(null, p ? p.folder : '', every, overall)) }, fieldWide(p)));
    }));
    let from = 0;
    lines.forEach((l, i) => { const to = i === lines.length - 1 ? heads : from + tall(l); drawHead(l, from, to, 0); from = to; });
    if (heads) drawHead(sums2, 0, heads, n);
    if (heads && upright) delete rows[base].cells[rows[base].cells.length - 1].f['Размещение'];
    stretch(rows.slice(base), n + sumsWide + shift, base ? wide : natural);
    };
    const heads = headOf(root, data, overall);
    // ---- a row of a group
    const valueOf = (e, list) => { const first = lead(list); return (name) => levelOf(e, name) || (!e.detail && resource(name.toLowerCase()) ? total(name.toLowerCase(), list, e) : e.detail && !e.whole ? field(first, name) : e.all.includes(name.toLowerCase()) || !resource(name.toLowerCase()) && e.all.some((a) => name.toLowerCase().startsWith(a + '.')) ? field(first, name) : resource(name.toLowerCase()) ? total(name.toLowerCase(), list, e) : undefined); };
    const line = (e, list, foot, withSums, place) => {
      const first = lead(list), looksOf = [top.looks, e.looks], where = 'useInGroup', value = valueOf(e, list);
      scope = mark = list;
      const base = area(e, false, foot), sumBase = area(e, true, foot), cells = [];
      const empty = (b, l = '') => { const f = { ...b }; for (const q of looksOf) conditional(f, q, where, l, value); delete f['Формат']; return { t: '', f }; };
      const fieldCells = (list) => { const each = list.map((c) => (e.folder && !c.system && c.l !== e.tree.l && !c.l.startsWith(e.tree.l + '.') ? empty(base, c.l) : valueCell(base, c, c.system ? levelOf(e, c.path) || h.num(/group|групп/i.test(c.l) ? place + 1 : ++numbers[e.depth] || (numbers[e.depth] = 1)) : field(first, c.path), looksOf, where, value, false, c.system ? null : first))); return each.length > 1 ? jointCell(each) : each[0]; };
      const sumCells = (q) => (!withSums ? empty(base, q.l) : e.folder && !totalOf(q.l, e) ? empty(sumBase, q.l) : valueCell(sumBase, q, e.detail && !e.whole ? field(first, q.path) : total(q.l, list, e), looksOf, where, value, !e.detail || e.whole ? typed(q.path, e) : ofType(q.path, e), e.detail && !e.whole ? first : null));
      if (mix) {
        if (apart) for (const p of mixKeys()) { const c = p.key, r = p.anchor === undefined ? null : e.res.find((q) => q.l === mix.anchors[p.anchor].l), up = c && !e.own.includes(c) && separate === 'Separately' && (e.above.includes(c.l) || e.marks.beside.includes(c.l)); cells.push({ at: p.at, w: p.w, ...(r ? { ...sumCells(r), sum: true } : c && (e.own.some((q) => q.l === c.l) || up) ? fieldCells([c]) : empty(base, c ? c.l : '')) }); }
        else for (const p of mix.parts(e)) cells.push({ at: p.at, w: p.w, ...(p.glue || p.stack ? severalCells(p, (q) => (q.res ? sumCells(q.res) : fieldCells(q.joint.list))) || { ...empty(base), field: e.own.length ? e.own[0].path : '' } : p.joint ? fieldCells(p.joint.list) : p.res ? { ...sumCells(p.res), sum: true } : empty(base, p.anchor === undefined ? '' : mix.anchors[p.anchor].l)) });
        { const own = e.detail ? cells : cells.filter((c) => !c.sum), first = own.find((c) => c.field && !besideOf(e, c)) || own.find((c) => c.field); if (first) { const c = first.inner ? first.lines[first.inner].cells[0] : first; if (c.f['Отступ'] === undefined) c.f['Отступ'] = (e.depth - 1 + tier) * 2; } }
        if (mix.folded || cells.some((c) => c.lines)) for (const c of cells) if (!c.field && !c.sum) c.loose = true;
        return { cells, level: e.depth };
      }
      if (apart) slots(keys, n).forEach(({ at, w }, i) => {
        const k = keys[i];
        const has = e.own.some((c) => c.l === k.l), above = !has && separate === 'Separately' && (e.above.includes(k.l) || e.marks.beside.includes(k.l));
        cells.push({ at, w, ...(has || above ? valueCell(base, k, field(first, k.path), looksOf, where, value, false, first) : { ...empty(base, k.l), loose: true }), ...(has ? {} : { loose: true }) });
      });
      else if (!e.own.length) cells.push({ at: 0, w: n, ...empty(base) });
      else for (const { at, w, path } of slots(e.own, n)) { const each = !path[path.length - 1] ? [empty(base)] : path[path.length - 1].list.map((c) => e.folder && !c.system && c.l !== e.tree.l && !c.l.startsWith(e.tree.l + '.') ? empty(base, c.l) : valueCell(base, c, c.system ? levelOf(e, c.path) || h.num(/group|групп/i.test(c.l) ? place + 1 : ++numbers[e.depth] || (numbers[e.depth] = 1)) : field(first, c.path), looksOf, where, value, false, c.system ? null : first)); cells.push({ at, w, ...(each.length > 1 ? jointCell(each) : each[0]) }); }
      { const first = aside ? cells.find((c) => c.field) : e.detail ? cells.find((c) => !c.lines) || cells[0] : cells.find((c) => !c.lines && !SH_IS_SYSTEM.test(c.field || '') && !besideOf(e, c)) || cells.find((c) => !c.lines && !SH_IS_SYSTEM.test(c.field || '')) || cells.find((c) => !SH_IS_SYSTEM.test(c.field || '')); if (first && first.f['Отступ'] === undefined && !(apart && !first.field)) first.f['Отступ'] = (e.depth - 1 + tier) * 2; }
      cols.forEach((c, i) => {
        const list2 = c.list.filter((q) => e.res.some((r) => r.l === q.l));
        if (c.level && c.level !== e) { cells.push({ at: n + i, w: 1, ...empty(sumBase, c.list[0].l), loose: true, least: fieldTall(c) }); return; }
        if (!withSums || !list2.length) { cells.push({ at: n + i, w: 1, ...empty(sumBase, c.list[0].l) }); return; }
        const each = list2.map((q) => (e.folder && !totalOf(q.l, e)) ? empty(sumBase, q.l) : valueCell(sumBase, q, e.detail && !e.whole ? field(first, q.path) : total(q.l, list, e), looksOf, where, value, !e.detail || e.whole ? typed(q.path, e) : !!((fieldOf(q.path) || {}).query || (typeOf(q.path) && typeOf(q.path).types.length)), e.detail && !e.whole ? first : null));
        cells.push({ at: n + i, w: 1, ...(each.length > 1 ? jointCell(each) : each[0]) });
      });
      return { cells, level: e.depth };
    };
    const numbers = [];
    const put = (e, list, up = null) => {
      if (begins.has(e)) headOf(e, list, valueOf(up, list));
      if (e !== root) for (const c of above(e)) rows.push({ cells: [{ ...c, at: 0, w: wide }], level: e.depth });
      const one = (node, place) => step(e, node, (e) => {
        if (node.loose) { places.same(node.rows, node.up || kept); for (const c of e.children) put(c, node.rows, e); return; }
        const totals = noTotals(e), where = placed(e), twice = /End/.test(totals) && where === 'Begin';
        const from = rows.length;
        let at = from;
        // A group put under its records is folded without their header.
        const inner = () => { const start = rows.length; if (node.kids) node.kids.forEach(one); else for (const c of e.sequence || e.children) { if (c.table || c.list) rows.push({ cells: [], host: c, parent: e, list: node.rows, level: e.depth }); else put(c, node.rows, e); } if (where === 'End') while (rows[at] && rows[at].head) at++; return rows.length > start; };
        if (where === 'None') { inner(); return; }
        const draw = (foot, sums) => { const t = (foot && e.tpl.foot) || e.tpl.row; if (t && !t.nil) rows.push(...tplRows(t, area(e, false, foot), [top.looks, e.looks], 'useInGroup', valueOf(e, node.rows), node.rows, wide, { row: { level: e.depth } })); else add(line(e, node.rows, foot, sums, place)); };
        if (where === 'Begin' || where === 'BeginAndEnd') draw(false, totals === 'Auto' || /Begin/.test(totals));
        at = rows.length;
        if (inner() && (e.whole || e.n.selection.length)) Object.assign(rows[where === 'End' ? rows.length - 1 : from], { group: [at, rows.length - 1, where === 'End' ? 'End' : 'Begin'], of: e });
        if (where === 'End' || where === 'BeginAndEnd' || twice) draw(true, totals !== 'None');
      });
      (e === root ? outer : records(e, list)).forEach(one);
    };
    const sumCell = (c) => { scope = kept; if (root.res.some((q) => q.l === c.l) && totalOf(c.l, null)) return valueCell(shArea(theme, 'ОбщиеИтогиПоВертикали', 1), c, total(c.l, kept, null), grand, 'useInOverall', overall, typed(c.path, null)); const f = { ...shArea(theme, 'ОбщиеИтогиПоВертикали', 1) }; for (const l of grand) conditional(f, l, 'useInOverall', c.l, overall); delete f['Формат']; return { t: '', f }; };
    const totalRow = () => {
      mark = {};
      const f = { ...shArea(theme, 'ОбщиеИтогиПоВертикали', 1) };
      for (const list of grand) conditional(f, list, 'useInGroup', '', overall);
      if (mix) {
        if (!els.some((e) => e.still)) { const at = Math.min(mix.n, ...mix.parts(root).filter((p) => p.anchor !== undefined && p.res).map((p) => p.at)); return { cells: [{ at: 0, w: at, t: 'Итого', f, part: 'total' }, ...mix.parts(root).filter((p) => p.res && p.at >= at).map((p) => ({ at: p.at, w: p.w, ...sumCell(p.res) }))], total: true }; }
        if (!root.still) return { cells: [{ at: 0, w: mix.n, t: 'Итого', f, part: 'total' }], total: true };
        const cells = (apart ? mixKeys().map((p) => ({ ...p, joint: p.key })) : mix.parts(root)).map((p) => ({ at: p.at, w: p.w, ...(mix.folded ? foldedTotal(p, sumCell, f) : p.anchor === undefined ? { t: '', f: { ...f } } : sumCell(mix.anchors[p.anchor])), joint: p.joint }));
        if (cells[0].joint || cells[0].label) Object.assign(cells[0], { t: 'Итого' + (cells[0].t ? ', ' + cells[0].t : ''), f: { ...f, ...(cells[0].t ? { 'Размещение': 'Block' } : {}) }, part: 'total' });
        if (cells.some((c) => c.lines)) cells.forEach((c, i) => { if (i && !c.joint && !c.field) c.loose = true; });
        // The place of a field with a template of several cells has as many of them, empty.
        for (const c of cells.slice()) if (c.joint && c.joint.list && fieldWide(c.joint) * fieldTall(c.joint) > 1) { c.least = fieldTall(c.joint); if (c.least > 1) for (const q of cells) if (!q.field && !q.part) q.loose = true; for (let k = 1; k < c.w; k++) cells.push({ at: c.at + k, w: 1, t: '', f: { ...f }, loose: c.loose, least: c.least }); c.w = 1; }
        for (const c of cells) { delete c.joint; delete c.label; }
        return { cells, total: true };
      }
      const cells = [{ at: 0, w: n, t: 'Итого', f, part: 'total' }];
      cols.forEach((c, i) => { if (c.level && c.level !== holders[0]) { const look = { ...f }; cells.push({ at: n + i, w: 1, t: '', f: look, loose: true, least: fieldTall(c) }); return; } const each = c.list.map(sumCell); cells.push({ at: n + i, w: 1, ...(each.length > 1 ? jointCell(each) : each[0]) }); });
      return { cells, total: true };
    };
    const where = String(root.out['ВертикальноеРасположениеОбщихИтогов'] || top.out['ВертикальноеРасположениеОбщихИтогов'] || 'Auto');
    const summed = !inner && noTotals(root) !== 'None' && !(only(root) && placed(root) === 'None') && (cols.length > 0 || mix && root.res.length > 0 || root.tpl.over || root.tpl.under) && (root.whole || root.n.selection.length > 0) && (root.res.length > 0 || els.some((e) => e.res.some((c) => !partly(c.path)))) && !els.every((e) => !e.res.length) && where !== 'None';
    const grandRow = (tpl) => { if (tpl && !tpl.nil) rows.push(...tplRows(tpl, shArea(theme, 'ОбщиеИтогиПоВертикали', 1), grand, 'useInOverall', overall, kept, 0, { row: { total: true } })); else if (cols.length || mix) add(totalRow()); };
    if (summed && /^Begin/.test(where)) grandRow(root.tpl.over);
    put(root, data);
    if (summed && (where === 'Auto' || /End$/.test(where))) grandRow(root.tpl.under || root.tpl.over);
    return unfold({ head: many ? 0 : heads, rows, columns: [] });
  }

  // ---------- a group with a table somewhere under it ----------
  // Its records are lists: a line for a field and for a resource, the name and the value of it; what is under a record comes after its lines.
  // The titles of the ordinary groups inside come once, over everything else.
  function innerTitles(root) {
    const go = (e) => e.children.forEach((c) => {
      if (c.list) { go(c); return; }
      const list = c.table ? [] : above(c);
      for (const t of list) blocks.push({ rows: [{ cells: [{ ...t, at: 0, wide: true }] }], list: root.share });
      if (list.length) blank();
    });
    root.share = { n: 2 };
    go(root);
  }
  function listBlocks(root, given = null) {
    const totals = (e) => String(e.out['РасположениеИтогов'] || 'Auto'), placed = (e) => String(e.out['РасположениеГруппировки'] || 'Begin'), chosen = (e) => e.n.selection.length > 0;
    const share = root.share || (root.share = { n: 2 }), heads = [];
    let line = before(), run = null;
    const push = (b) => { blocks.push(b); line += b.rows.length; run = b.list ? b : null; return b; };
    const gap = (f = shArea(theme, 'ПоУмолчанию', 0)) => { blank(); blocks[blocks.length - 1].rows[0].cells[0].f = f; line++; run = null; };
    const put = (cells, more = {}) => { if (!run) push({ rows: [], columns: [], list: share }); run.tplOnly = false; run.rows.push({ cells, ...more }); line++; };
    const name = (e, base, t, looks, at, value, indent = 0, path = '') => {
      const f = { ...base, 'Размещение': 'Wrap', ...(indent ? { 'Отступ': indent } : {}) };
      for (const l of looks) conditional(f, l, at, path, value);
      delete f['Формат']; if (!path && typeof f['Текст'] === 'string' && f['Текст']) t = f['Текст'];
      return { at: 0, t, f, part: 'name', halved: true };
    };
    // The lines of a template: in the run of lists, or a run of their own as wide as they are.
    const made = (tpl, base, looks, at, value, list, more = {}) => {
      if (!run) push({ rows: [], columns: [], list: share, tplOnly: true });
      if (more.head) share.n = share.head = Math.max(share.n, tplWidth(tpl));
      for (const r of tplRows(tpl, base, looks, at, value, list, 0, { row: more })) { r.cells[r.cells.length - 1].rest = true; run.rows.push(r); line++; }
    };
    const bare = (base, looks, at, value) => { const f = { ...base }; for (const l of looks) conditional(f, l, at, '', value); delete f['Формат']; return { t: '', f }; };
    // The lines of fields put together under one owner are one, those of a folder go under its title.
    const lines = (list, folders, draw) => {
      let open = [];
      for (const c of joined(list)) {
        const path = folders ? c.folder : [];
        path.forEach((f, i) => { if (open[i] !== f) draw(null, f.folder, 0); });
        open = path;
        draw(c.list, c.list.map((q) => q.title).join(', '), path.length ? 1 : 0);
      }
    };
    const silent = (e) => e.whole && !e.own.length && !e.res.length && !e.tpl.row && !e.tpl.foot;
    const record = (e, list, sums, foot = false) => {
      // A group of no fields and no resources over tables has no line.
      if (silent(e)) return;
      mark = list;
      const base = e.detail ? shArea(theme, 'ПоУмолчанию', 0) : shArea(theme, 'ЗаголовокГруппировкиСписка', !e.children.length && !e.folder ? 0 : e.rank + (e.tree && e.tree.real && !e.folder ? 1 : 0)), looks = [top.looks, e.looks], first = lead(list), plain = e.detail && !e.whole;
      const summed = (name) => (resource(name.toLowerCase()) ? (plain ? field(first, name) : total(name.toLowerCase(), list, e)) : undefined);
      const value = (name) => { const l = name.toLowerCase(); return resource(l) ? summed(name) : plain || e.all.some((a) => l === a || l.startsWith(a + '.')) ? field(first, name) : undefined; };
      const tpl = foot && e.tpl.foot || e.tpl.row;
      if (tpl && !tpl.nil) { made(tpl, base, looks, 'useInGroup', value, list, { level: e.depth }); return; }
      const draw = (res) => (each, t, deep) => {
        const label = name(e, base, t, looks, 'useInFieldsHeader', value, res ? deep * 2 : 0);
        if (!each) { put([label, { at: 1, ...bare(base, looks, 'useInGroup', summed) }]); return; }
        const cells = each.map((c) => valueCell(base, c, res && !plain ? total(c.l, list, e) : field(first, c.path), looks, 'useInGroup', value, res && (plain ? ofType(c.path, e) : typed(c.path, e)), res && !plain ? null : first, 'Left'));
        // The list has one cell for a value: a template of several is put into it as one text.
        if (cells.length === 1 && cells[0].lines) { if (cells[0].lines[0].cells.length > 1 || res) note('Макет поля из нескольких ячеек в списке «поле — значение»: 1С на таком отчёте завершается аварийно'); cells[0].t = cells[0].lines[0].cells[0].t; delete cells[0].lines; }
        put([label, { at: 1, ...(cells.length > 1 ? jointCell(cells, 'Left') : cells[0]) }], { level: e.depth });
      };
      const own = e.own.filter((c) => !c.system);
      if (own.length) run && run.rows.length ? (run.named = true) : (push({ rows: [], columns: [], list: share, named: true }));
      lines(own, true, draw(false));
      if (sums) lines(e.res, true, draw(true));
      put([{ at: 0, ...bare(base, looks, 'useInFieldsHeader', summed) }, { at: 1, ...bare(base, looks, 'useInGroup', summed) }], { h: 40, level: e.depth });
    };
    const children = (e, list, loose = false, hidden = false) => {
      let plain = 0;
      for (const c of e.children) {
        if (hidden && !c.table && !c.list && !c.other) { const before = e.children[e.children.indexOf(c) - 1]; if (!before || !before.list) gap(); continue; }
        if (c.list) { walk(c, list, records(c, list)); continue; }
        if (c.other) { gap(); line += nestedInto(c); gap(); continue; }
        const over = c.table ? above({ n: c.n, depth: 1 }) : [], was = tier;
        if (c.table) tier = 0;
        const block = c.table ? tableBlock(c, list) : groupBlock(c, list, true);
        tier = was;
        if (!block) continue;
        if (!c.table && every2(c).some((e) => e.sequence)) { splitInto(block, share); line = before(); gap(); continue; }
        for (const t of over) push({ rows: [{ cells: [t] }] });
        if (over.length) gap(over[over.length - 1].f);
        if (block.head) heads.push([line + block.head, c.table ? block.left : 0]);
        const from = line;
        if (!c.table && !c.tpl.row) block.share = share;
        push(block);
        // With nothing of the group itself above it a table is folded alone.
        if (!chosen(e) && c.table && !e.whole) outline.push([from, line - 1, 'Begin']);
        // 1C leaves no blank line after the second ordinary group when it is the last.
        if (loose && c === e.children[e.children.length - 1]) run = null;
        else if (c.table || ++plain < 2 || c !== e.children[e.children.length - 1]) gap(); else run = null;
      }
    };
    const walk = (e, list, nodes) => {
      if (e !== root) for (const c of above(e)) put([{ ...c, at: 0, wide: true }], { level: e.depth });
      if (e.tpl.head && !e.tpl.head.nil) made(e.tpl.head, shArea(theme, 'ЗаголовокТаблицы', 0), [top.looks, e.looks], 'useInFieldsHeader', () => undefined, list, { head: true, level: e.depth });
      const one = (node) => step(e, node, (e) => {
        if (node.loose) { places.same(node.rows, node.up || kept); children(e, node.rows, true); return; }
        const t = totals(e), where = placed(e), twice = /End/.test(t) && where === 'Begin', inner = () => (node.kids ? node.kids.forEach(one) : children(e, node.rows));
        // Ordinary groups under a list that is not shown are a blank line for each of its records.
        if (where === 'None') { if (node.kids) inner(); else children(e, node.rows, false, true); return; }
        if (where === 'Begin' || where === 'BeginAndEnd') record(e, node.rows, t === 'Auto' || /Begin/.test(t));
        const from = line;
        inner();
        if (line > from && chosen(e) && !silent(e)) outline.push([from, line - 1, where === 'End' ? 'End' : 'Begin']);
        if (where === 'End' || where === 'BeginAndEnd' || twice) record(e, node.rows, t !== 'None', true);
      });
      nodes.forEach(one);
    };
    const all = given || data, outer = records(root, all), kept = root.n.filter && root.n.filter.length || limits(root) ? outer.flatMap((r) => r.rows) : all.slice();
    places.root(root, outer, kept);
    const over = above(root);
    if (root !== roots[0]) { innerTitles(root); line = before(); }
    for (const c of over) push({ rows: [{ cells: [c] }] });
    if (over.length) gap();
    run = null;
    const where = String(root.out['ВертикальноеРасположениеОбщихИтогов'] || top.out['ВертикальноеРасположениеОбщихИтогов'] || 'Auto');
    const summed = !given && chosen(root) && !root.whole && root.res.length > 0 && totals(root) !== 'None' && where !== 'None';
    const sums = new Map(), overall = (name) => { const l = name.toLowerCase(); if (!resource(l)) return undefined; if (!sums.has(l)) sums.set(l, total(l, kept, null)); return sums.get(l); };
    const grand = (tpl, tail = false) => {
      mark = {};
      if (tpl) { if (!tpl.nil) { run = null; made(tpl, shArea(theme, 'ОбщиеИтогиПоВертикалиСписка', root.children.length ? 1 : 0), [top.looks, root.looks], 'useInOverall', overall, kept, { total: true }); run.named = !tail; run = null; } return; }
      const base = root.detail ? shArea(theme, 'ЗаголовокГруппировкиСписка', 0) : shArea(theme, 'ОбщиеИтогиПоВертикалиСписка', root.children.length ? 1 : 0), looks = [top.looks, root.looks];
      put([{ at: 0, ...bare(base, looks, 'useInGroup', overall), t: 'Итого', part: 'total', wide: true }], { total: true });
      run.named = true;
      lines(root.res, false, (each, t) => {
        const path = each[0].l;
        const cells = each.map((c) => valueCell(base, c, overall(c.path), looks, 'useInOverall', overall, typed(c.path, null), null, 'Left'));
        put([name(root, base, t, looks, 'useInOverall', overall, 0, path), { at: 1, ...(cells.length > 1 ? jointCell(cells, 'Left') : cells[0]) }], { total: true });
      });
    };
    if (summed && /^Begin/.test(where)) grand(root.tpl.over);
    walk(root, all, outer);
    if (summed && (where === 'Auto' || /End$/.test(where))) grand(root.tpl.under || root.tpl.over, true);
    for (const b of blocks) if (b.list && b.tplOnly && !b.done) { b.list = null; b.tabular = true; for (const r of b.rows) for (const c of r.cells) if (c.rest) c.w = Math.max(c.w, (share.head || 0) - c.at); }
    // The header stays in sight when the sheet has only one.
    if (given) return;
    if (roots.length === 1 && heads.length === 1 && top.out['ФиксацияСверху'] !== 'DontUse') fixed = heads[0][0];
    if (roots.length === 1 && heads.length === 1 && top.out['ФиксацияСлева'] !== 'DontUse') fixedColumns = heads[0][1];
  }

  // ---------- a crossing of a table or of a chart ----------
  // The value of a resource there: the expression of the group it has there, then the common one.
  function partOf(l, all, whole) {
    const own = s.totals.filter((t) => t.l === l);
    return own.find((t) => t.groups.some((g) => all.includes(g))) || (whole && own.find((t) => t.groups.some((g) => /^(общийитог|overall)$/.test(g)))) || own.find((t) => !t.groups.length) || null;
  }
  // spot — the rows and the columns of the crossing: with groups only across the table is counted along them.
  function crossOf(tb, data, l, list, all, whole, spot = {}) {
    const t = partOf(l, all, whole);
    if (!t) return { k: 'null' };
    if (t.cases) return list.length ? total(l, list, null, t) : { k: 'null' };
    const around = dcLooksAround(parsed(t.expr));
    if (list.length || around || spot.sides && dcAsksBalance(roles, parsed(t.expr))) return total(l, list, null, t, { ...(spot.sides ? { sides: spot.sides } : { sides: [[all, list]] }), at: tb.rows.length ? places.of(spot.down) : null, across: spot.over && tb.columns.length ? places.of(spot.over) : null, inside: tb.above.length > 0 });
    // No records: only their number is known.
    const e = parsed(t.expr), v = e && shTry(() => dcEval(h, e, { field, param, group: [], all: data }));
    return v && v.k === 'num' ? v : { k: 'null', none: true };
  }

  // ---------- a chart: points and series are the groups down and across ----------
  function chartBlock(tb, data) {
    const type = String(tb.out['ТипДиаграммы'] || 'Column'), own = (name) => tb.out['ТипДиаграммы.' + name];
    if (!CHART_KINDS[type]) { note(`Вид диаграммы «${type}» не показывается`); return { chart: true, widths: [164], rows: [{ cells: [{ at: 0, t: '[Диаграмма]', f: {}, part: 'stub' }] }] }; }
    for (const k of Object.keys(tb.out)) if (/^ТипДиаграммы\./.test(k) && !SH_CHART_OUTS.test(k.slice(13))) soft(`Параметр диаграммы «${k.slice(13)}» не применён`);
    // Every record of a group with those inside it: { e, rows, t — its words }.
    const side = (list) => {
      const out = [];
      const go = (own, nodes) => { for (const node of nodes) step(own, node, (e) => { if (node.loose) { places.same(node.rows, node.up || data); for (const c of e.children) go(c, records(c, node.rows)); return; } const record = lead(node.rows), looks = [top.looks, tb.n.looks, e.looks], value = (name) => { const l = name.toLowerCase(); return levelOf(e, name) || (resource(l) ? undefined : e.detail && !e.whole || e.all.some((a) => l === a || l.startsWith(a + '.')) ? field(record, name) : undefined); };
        scope = node.rows;
        out.push({ e, rows: node.rows, has: new Set(node.rows), looks, value, t: e.own.filter((c) => !c.system).map((c) => valueCell({}, c, field(record, c.path), looks, 'useInGroup', value, false, record).t).filter((t) => t !== '').join(', ') }); if (node.kids) go(own, node.kids); else for (const c of e.children) go(c, records(c, node.rows)); }); };
      for (const e of list) { const nodes = records(e, data); places.root(e, nodes, (e.n.filter && e.n.filter.length) || limits(e) ? nodes.flatMap((q) => q.rows) : data.slice(), tb.above.length ? places.of(data) : null); go(e, nodes); }
      return out;
    };
    let down = side(tb.rows), over = side(tb.columns);
    // The parts of a circle are series: points take their place when there are none.
    if (chartOfParts(type) && !tb.columns.length) [down, over] = [[], down];
    // A bubble takes two resources: the value and its size.
    const bubble = type === 'Bubble', res = bubble ? tb.res.filter((_, i) => !(i % 2)) : tb.res, several = res.length > 1,
      sizeOf = (c) => tb.res[tb.res.indexOf(c) + 1];
    if (bubble && !tb.rows.length && tb.columns.length) note('Пузырьковая диаграмма без точек показана не так, как в 1С');
    if (bubble && tb.res.length % 2) dcFail('Для использования такого источника значения размера пузырька необходимо четное количество ресурсов');
    const placed = String(own('РасположениеРесурсов') || 'Auto'), inPoints = several && (placed === 'Points' || (placed === 'Auto' && !down.length && over.length > 0));
    const none = { rows: null, looks: [top.looks, tb.n.looks], value: () => undefined, t: '' }, spread = (list, on) => (list.length ? list : [none]).flatMap((q) => (on ? res.map((c) => ({ q, c, t: [q.t, c.title].filter(Boolean).join(', ') })) : [{ q, c: null, t: q.t }]));
    const points = spread(down, inPoints), series = spread(over, several && !inPoints);
    // With one resource its name is that of the side that has no groups.
    if (!several && res.length) { if (!over.length) series[0].t = res[0].title; else if (!down.length) points[0].t = res[0].title; }
    // The colour goes with the name of a series all over the report, unless the names repeat or go with resources.
    const nested = tb.res.length > 1 || over.some((q) => tb.columns.length && !tb.columns.includes(q.e));
    const paint = (t) => { if (!painted.has(t)) painted.set(t, painted.size); return painted.get(t); };
    // Its palette: by its name or colours of its own.
    const described = own('ОписаниеПалитрыЦветов'), wantedName = String((described && described.palette) || own('ПалитраЦветов') || 'Auto'), ownColors = described && described.palette === 'Custom' && described.colors.length ? described.colors : null, gray = wantedName === 'Gray' && series.length;
    const palette = ownColors || (/^(Bubble|Scatter)$/.test(type) && nested && /^(Auto|Soft)$/.test(wantedName) ? chartPalette('plane') : chartPalette(wantedName)) || chartPalette('Auto'), used = new Map();
    if (!gray && !ownColors && !chartPalette(wantedName)) soft(`Палитра диаграммы «${wantedName}» не применена`);
    const hue = (i) => { if (gray) { const q = Math.round(26 + (series.length > 1 ? (i / (series.length - 1)) * 203 : 0)).toString(16).padStart(2, '0').toUpperCase(); return '#' + q + q + q; } const k = i % palette.length, n = used.get(k) || 0; used.set(k, n + 1); return chartShade(palette[k], n); };
    const scaleOf = (name) => { const v = own(name); return v && v.scale ? v : null; }, valuesScale = scaleOf('ШкалаЗначений'), pointsScale = scaleOf('ШкалаТочек'), titleOf = (q, auto) => (!q ? auto : q.show === 'DontShow' ? '' : q.title !== null ? q.title : auto);
    const chart = { type, points: points.map((p) => p.t), series: [], values: [], labels: String(own('ВидПодписей') || 'None'), legend: String(own('РасположениеЛегенды') || 'Right'), title: titleOf(valuesScale, tb.res.length === 1 && over.length ? res[0].title : ''), under: titleOf(pointsScale, ''),
      smooth: own('РежимСглаживания') === 'SmoothCurve', table: own('ОтображатьТаблицуДанных') === true, base: Number(own('БазовоеЗначение')) || 0, outline: own('Окантовка') === true, background: own('ЦветФона') || '', apart: String(own('АвтоРаздвижениеСерий') || ''), ...(own('ВнутреннийРадиусКольцевойДиаграммы') === undefined ? {} : { hole: Math.min(0.95, Math.max(0, Number(own('ВнутреннийРадиусКольцевойДиаграммы')) / 100)) }), bare: /^(None)$/.test((own('ЛинииШкал') || {}).line || ''), ...(bubble ? { sizes: [] } : {}) };
    // The levels: a number, or a field — of a resource its total over the chart.
    const levels = own('ИнформационныеЛинииЗначений');
    if (levels && levels.levels) chart.levels = levels.levels.map((q) => { const f = q.value && q.value.field, l = f && f.toLowerCase(), v = !f ? null : resource(l) ? total(l, data, null) : data.length ? field(data[0], f) : null; return { v: f ? (v && v.k === 'num' ? Number(v.v) : NaN) : typeof q.value === 'number' ? q.value : NaN, t: q.t, color: q.color }; }).filter((q) => Number.isFinite(q.v));
    series.forEach((q, i) => {
      const c0 = q.c || (inPoints ? null : res[0]), look = {}, field0 = c0 && fieldOf(c0.path);
      if (field0) Object.assign(look, field0.look);
      if (c0) for (const l of q.q.looks) conditional(look, l, 'useInGroup', c0.l, q.q.value);
      const color = look['ЦветВДиаграмме'] || hue(nested ? i : paint(q.t));
      chart.series.push({ t: q.t, color, ...(look['ИндикаторВДиаграмме'] === true || /^(Line|Step)$/.test(look['ТипГрафическогоПредставленияВДиаграмме'] || '') ? { line: true } : {}) });
      if (bubble) chart.sizes.push([]);
      chart.values.push(points.map((p) => {
        const c = q.c || p.c || res[0];
        if (!c) return null;
        const a = p.q.rows, b = q.q.rows, list = a && b ? a.filter((r) => q.q.has.has(r)) : a || b || data, all = [...(p.q.e ? p.q.e.marks : []), ...(q.q.e ? q.q.e.marks : [])];
        scope = mark = list;
        const v = list.length ? crossOf(tb, data, c.l, list, all, !a && !b, { down: a || data, over: b }) : { k: 'null', none: true };
        if (bubble) { const by = list.length ? crossOf(tb, data, sizeOf(c).l, list, all, !a && !b, { down: a || data, over: b }) : null; chart.sizes[i].push(by && by.k === 'num' ? Number(by.v) : 0); }
        const value = (name) => { const l = name.toLowerCase(); return resource(l) ? crossOf(tb, data, l, list, all, !a && !b, { down: a || data, over: b }) : p.q.value(name) ?? q.q.value(name); };
        const cell = valueCell({}, c, v, [...new Set([...q.q.looks, ...p.q.looks])], 'useInGroup', value, true), own2 = cell.f['ЦветВДиаграмме'];
        return v && v.k === 'num' ? { v: Number(v.v), t: cell.t, ...(own2 && own2 !== color ? { color: own2 } : {}) } : null;
      }));
    });
    const rows = Array.from({ length: SH_CHART_ROWS + 1 }, () => ({ cells: [{ at: 0, t: '', f: {} }] }));
    rows[0].cells = [{ at: 0, w: 5, h: SH_CHART_ROWS, t: '', f: {}, part: 'chart', chart: { ...chart, rows: SH_CHART_ROWS, cols: 5 } }];
    for (const r of rows.slice(1, SH_CHART_ROWS)) r.cells = [];
    return { chart: true, widths: [164, 164, 164, 164, 164], rows };
  }

  // ---------- a table: groups down and across ----------
  function tableBlock(tb, data) {
    if (tb.chart) return chartBlock(tb, data);
    // Rows alone with their resources in place are ordinary groups.
    if (!tb.columns.length && !tb.extra.length && tb.rows.length === 1 && every2(tb.rows[0]).some((e) => e.still)) { const b = groupBlock(tb.rows[0], data); b.left = 0; return b; }
    // The fields of the group the table is in are known all over it, except in its captions.
    const beyond = (name) => { const l = name.toLowerCase(); return data.length && !resource(l) && tb.above.some((a) => l === a || l.startsWith(a + '.')) ? field(data[0], name) : undefined; };
    const every = (list) => list.flatMap((e) => [e, ...every(e.children)]), down = every(tb.rows), over = every(tb.columns);
    const totals = (e) => String(e.out['РасположениеИтогов'] || 'Auto'), placed = (e) => String(e.out['РасположениеГруппировки'] || 'Begin'), chosen = (e) => e.n.selection.length > 0;
    if (!down.length && !over.length) return null;
    const separate = String(tb.out['РасположениеПолейГруппировки'] || 'Together'), apart = /^Separately/.test(separate), looksOf = (e) => (e ? [e.looks] : []);
    // The resources are those of the columns; a column with none of its own takes the ones of the rows.
    const rest = []; for (const e of down) for (const c of e.res) if (!rest.some((q) => q.l === c.l)) rest.push(c);
    if (tb.bare && tb.bare.res.length) rest.splice(0, rest.length, ...tb.bare.res);
    // Resources left in their places among the fields of the columns are lines of the header; the cells of the table show those of the rows.
    const levels = over.some((e) => e.still) ? mixedLayout(over.filter((e) => placed(e) !== 'None' && chosen(e)), fieldTall) : null;
    if (levels && over.some((e) => e.tpl.row)) note('Макеты колонок таблицы вместе с ресурсами на своих местах показаны не так, как в 1С');
    const fields = (c) => (levels ? (down.some((e) => e.still) ? [] : rest) : c && c.res.length ? c.res : rest);
    const res = []; for (const c of over.length ? over.filter((e) => totals(e) !== 'None') : [null]) for (const q of fields(c)) if (!res.some((o) => o.l === q.l)) res.push(q);
    const cols = joined(res), upright = String(tb.out['РасположениеРесурсов'] || '') === 'Vertically' && cols.length > 0;

    // ---- the columns
    const wanted = (name) => String(tb.out[name] || 'Auto'), first = (w) => /^Begin/.test(w), last = (w) => w === 'Auto' || /End$/.test(w);
    const limited = (e, nodes) => { const list = e && ((e.n.filter && e.n.filter.length) || limits(e)) ? nodes.flatMap((q) => q.rows) : data.slice(); places.root(e, nodes, list, tb.above.length ? places.of(data) : null); return list; };
    const entries = [], outline = [], outerOf = new Map([...tb.rows, ...tb.columns].map((e) => [e, records(e, data)]));
    const titled = (e, all, end) => (!e ? null : !all ? e.tpl.row : end ? e.tpl.under || e.tpl.over : e.tpl.over) || null, sideOf = (e, all) => ({ name: e ? e.name : '', by: e ? e.by : [], all }), crossed2 = s.templates && s.templates.cross.length > 0;
    const crossTpl = (row, wholeRow, column, wholeColumn) => (crossed2 ? dcCrossTemplate(s.templates, sideOf(row, wholeRow), sideOf(column, wholeColumn)) : null);
    const entry = (e, list, sums, all = false, end = false) => {
      const tpl = titled(e, all, end);
      if (tpl && tpl.nil) return;
      const own = sums ? fields(e) : [], shown = cols.map((c, i) => ({ i, list: c.list.filter((q) => own.some((o) => o.l === q.l)) })).filter((c) => c.list.length).sort((a, b) => own.findIndex((o) => a.list.some((q) => q.l === o.l)) - own.findIndex((o) => b.list.some((q) => q.l === o.l))), stacks = [];
      for (const c of shown) { const f = upright ? 'all' : cols[c.i].folder.find((q) => q.placement === 'Vertically') || null, q = stacks[stacks.length - 1]; if (f && q && q.by === f) q.list.push(c); else stacks.push({ by: f, list: [c] }); }
      let wide = 0; for (const q of stacks) { q.at = wide; q.w = Math.max(...q.list.map((c) => fieldWide(cols[c.i]))); wide += q.w; }
      const w = Math.max(1, wide, ...(levels ? over.flatMap((e) => e.res.map((c) => fieldWide({ list: [c] }))) : [])), capped = e ? Math.max(1, ...joined(e.own).map(fieldWide)) : 1, headed = Math.max(w, tplWidth(tpl), all && e && !upright ? tplWidth(e.tpl.row) : 0), met = crossed2 ? Math.max(0, ...down.map((r) => tplWidth(crossTpl(r, false, e, all))), ...tb.rows.map((r) => tplWidth(crossTpl(r, true, e, all)))) : 0;
      // The totals under a caption wider than they are take one more line of the sheet, an empty one.
      entries.push({ e, list, has: new Set(list), all, tpl, stacks, w: Math.max(headed, met, capped), bare: all && capped > w ? w : 0, twice: all && headed > w, sums: new Map() });
    };
    // The template of the caption of a column group is a column of its own before its records, as wide as the resources at least.
    const resWide = cols.reduce((k, c) => k + fieldWide(c), 0) || 1;
    const across = (own, nodes) => {
      if (own.tpl.head && nodes.length) entries.push({ heading: own.tpl.head, e: own, outer: tb.columns.includes(own), list: nodes.flatMap((q) => q.rows), has: new Set(), stacks: [], w: Math.max(tplWidth(own.tpl.head), resWide), sums: new Map() });
      for (const node of nodes) step(own, node, (e) => {
        if (node.loose) { places.same(node.rows, node.up || data); for (const c of e.children) across(c, records(c, node.rows)); return; }
        const t = totals(e), where = placed(e), twice = /End/.test(t) && where === 'Begin';
        if (where === 'Begin' || where === 'BeginAndEnd') entry(e, node.rows, t === 'Auto' || /Begin/.test(t));
        const at = entries.length;
        if (node.kids) across(own, node.kids); else for (const c of e.children) { const sums = c.n.out['РасположениеОбщихИтогов'], nodes = records(c, node.rows), whole = () => { entry(e, node.rows, true); entries[entries.length - 1].inside = true; }; if (sums && first(sums)) whole(); across(c, nodes); if (sums && last(sums) && sums !== 'Auto') whole(); }
        if (entries.length > at && where !== 'None') outline.push([at, entries.length - 1, where === 'End' ? 'End' : 'Begin']);
        if (where === 'End' || where === 'BeginAndEnd' || twice) entry(e, node.rows, t !== 'None');
      });
    };
    const still = down.some((e) => e.still), summed = !still && tb.rows.some((e) => totals(e) !== 'None' && chosen(e)), horizontal = wanted('ГоризонтальноеРасположениеОбщихИтогов');
    const more = (first) => { for (const x of tb.extra) if (x.first === first) entries.push({ extra: x, e: null, list: data, has: new Set(), stacks: [], w: Math.max(x.fields.length, cols.length, 1), sums: new Map() }); };
    more(true);
    for (const c of tb.columns.length ? tb.columns : [null]) {
      const wide = (c && c.n.out['РасположениеОбщихИтогов']) || horizontal;
      const on = summed && (!c || (totals(c) !== 'None' && c.own.length > 0)), list = limited(c, c ? outerOf.get(c) : []);
      if (on && first(wide)) entry(c, list, true, true);
      const start = entries.length;
      if (c) across(c, outerOf.get(c));
      // An outer group that is not shown is folded as a whole.
      if (c && placed(c) === 'None' && chosen(c) && entries.length > start) outline.push([start, entries.length - 1, 'End']);
      if (on && last(wide)) entry(c, list, true, true, true);
    }
    more(false);
    const least = Math.max(1, ...entries.flatMap((q) => q.stacks.map((k) => k.list.length)), upright ? cols.length : 1), anySums = entries.some((q) => q.stacks.length);

    // ---- the captions of the rows
    const shown = down.filter((e) => placed(e) !== 'None' && chosen(e)), keys = [];
    if (apart) for (const e of shown) for (const c of e.own) if (!keys.some((k) => k.l === c.l)) keys.push(c);
    const made = (e) => !!e.tpl.row, headTpl = (tb.rows.find((e) => e.tpl.head) || { tpl: {} }).tpl.head;
    // Rows by templates of a table with its resources one under another have no names of them: the template takes the place of both.
    const upTpl = upright && !headTpl && down.some(made);
    const bare = !down.length && !cols.length, mix = still ? mixedLayout(shown) : null, own = mix ? mix.n : Math.max(1, gridOf(shown.map((e) => e.own)), ...shown.map((e) => (upTpl ? 0 : Math.max(tplWidth(e.tpl.row), tplWidth(e.tpl.foot))))), n = bare ? 0 : mix ? mix.n : apart ? Math.max(1, gridOf([keys])) : own, sumsWide = Math.max(0, ...tb.rows.flatMap((e) => [tplWidth(e.tpl.over), tplWidth(e.tpl.under)]));
    // The lines under the header may start further than it does: only a template of its own knows how wide it is.
    const named0 = upright ? Math.max(1, ...cols.map(fieldWide)) : 0, tplLeft = upTpl ? Math.max(sumsWide, ...down.filter((e) => shown.includes(e) || made(e)).map((e) => (made(e) ? tplWidth(e.tpl.row) : n + named0))) : 0, named = upTpl ? Math.max(n + named0, tplLeft) - n : named0;
    const left = headTpl ? Math.max(tplWidth(headTpl), mix ? n : 0) : n + named, start = upTpl ? tplLeft : Math.max(n + named, sumsWide), wideLabel0 = upTpl ? n : start - named;
    // Under it the rows of the table stand apart from the header: the key takes the columns of the resources but one.
    const captions = entries.some((q) => q.heading), moved = captions ? resWide - 1 : 0;
    let x = left; const shift = start + moved - left;
    for (const q of entries) { q.x = x; x += q.w; }
    const grandAll = (name) => { const l = name.toLowerCase(); return resource(l) ? crossTotal(l, data, [], true) : undefined; };
    function crossTotal(l, list, all, whole, spot) { return crossOf(tb, data, l, list, all, whole, spot); }
    // The lines the resources would take in the header, folders put upright included.
    const joinedHead = cols.map((c) => ({ path: [...capped(c.folder), c] })); { const at = new Map(); for (const c of joinedHead) { const f = c.path.find((q) => q.placement === 'Vertically'); if (f) { const own = at.get(f); if (own) own.path.push(null); else at.set(f, c); } } }
    const titledRows = []; { const go = (e, hidden) => { if (!hidden && shown.includes(e)) titledRows.push(e); for (const c of e.children) go(c, hidden || made(e) || made(c) || !!(c.tpl.head && !c.tpl.head.nil)); }; for (const e of tb.rows) go(e, false); }
    const lines = (apart ? [keys.filter((k) => !down.some(made) || titledRows.some((e) => e.own.some((c) => c.l === k.l)))] : titledRows.filter((e) => !e.whole).map((e) => e.own)).filter((own) => own.length).map((own) => slots(own, n));
    const tall = (list) => Math.max(1, ...list.map((c) => c.path.length)), stackHead = (q) => q.stacks.map((k, i, all) => ({ at: k.at, w: i === all.length - 1 ? q.w - k.at : k.w, path: [...cols[k.list[0].i].folder.filter((f) => f.folder), ...k.list.map((c) => ({ ...cols[c.i], list: c.list }))] }));
    // Fields put apart take a line each across the table as well.
    const lanes = []; if (apart) for (const e of over) if (placed(e) !== 'None') for (const c of e.own) if (!lanes.some((k) => k.l === c.l)) lanes.push(c);
    const depthOf = (e) => (apart ? 1 : joined(e.own).reduce((k, c) => k + fieldTall(c), 0) || (chosen(e) ? 1 : 0)), uppermost = tb.bare ? 0 : Math.max(0, lanes.length, entries.some((q) => q.all) ? 1 : 0, ...(levels ? [levels.folded ? levels.lanesTall(over.find((e) => placed(e) !== 'None' && chosen(e))) : levels.n] : over.filter((e) => placed(e) !== 'None').map(depthOf)));
    // A resource with a template of several lines has as many under its name.
    const upper = uppermost, lower = upright || !cols.length || (entries.length && !anySums) ? 0 : tall(joinedHead) + (over.length ? Math.max(1, ...cols.map(fieldTall)) - 1 : 0);
    const heads = Math.max((upTpl ? shown.filter((e) => !e.whole && e.own.length).map((e) => slots(e.own, n)) : lines).reduce((k, l) => k + tall(l), 0), (levels && levels.folded ? Math.max(...over.filter((e) => placed(e) !== 'None' && chosen(e)).map(levels.lanesTall)) : upper) + lower, 1, mix ? mixedHead(mix, titledRows, [], 1, [], () => undefined) : 0, headTpl && !headTpl.nil ? headTpl.rows.length : 0, ...entries.map((q) => (q.heading || q.tpl ? (q.heading || q.tpl).rows.length : 0))), rows = mix && !headTpl ? [] : Array.from({ length: heads }, () => ({ cells: [], head: true }));
    const headLooks = [top.looks, tb.n.looks, ...down.map((e) => e.looks)], plainHead = (look = {}) => { const f = { ...shArea(theme, 'ЗаголовокТаблицы', 0), ...look }; return f; };
    const drawHead = (list, from, to, shift, cellOf) => list.forEach((c, i) => c.path.forEach((p, d) => {
      const end = d === c.path.length - 1, prev = list[i - 1];
      if (!end && prev && prev.path[d] === p && prev.path.length > d + 1) return;
      let w = c.w; if (!end) for (let j = i + 1; list[j] && list[j].path[d] === p && list[j].path.length > d + 1; j++) w += list[j].w;
      rows[from + d].cells.push(...overCells({ at: shift + c.at, w, h: end ? to - from - d : 1, ...cellOf(p) }, fieldWide(p)));
    }));
    const capOf = (looks, value, place) => (p) => (p && p.list ? headCell(p.list[0], p.list.map((q) => q.title).join(', '), looks, value, place) : headCell(null, p ? p.folder : '', looks, value, place));
    const hollowHead = (looks, place, value) => { const f = plainHead(); for (const l of looks) conditional(f, l, place, '', value); delete f['Формат']; return { t: '', f, part: 'head' }; };
    // The fields of more information, the last one over the columns left.
    const spread = (q) => q.extra.fields.map((c, i, list) => ({ at: q.x + i, w: i === list.length - 1 ? q.w - i : 1, c }));
    let from = 0;
    if (mix && headTpl) { if (!headTpl.nil) tplInto(rows, 0, 0, heads, tplRows(headTpl, plainHead(), headLooks, 'useInFieldsHeader', grandAll, data, left, { part: 'head' })); }
    else if (mix) {
      mixedHead(mix, titledRows, rows, heads, headLooks, grandAll, apart ? mixKeysOf(mix, shown) : null);
      // Under the names of several lines the lines of the columns beyond them are empty cells, but under the fields of the last one.
      const own = levels && !apart ? mixedHead(mix, titledRows, [], 1, [], () => undefined) : heads;
      if (own > 1 && own < heads) for (let i = 0; i < own; i++) for (const c of rows[i].cells) if (i + c.h === heads && (!c.field || resource(c.field.toLowerCase()))) { const { 'Размещение': placement, ...look } = c.f; rows[own].cells.push({ ...c, h: heads - own, t: '', f: look }); c.h = own - i; }
    }
    else if (headTpl) { if (!headTpl.nil) tplInto(rows, 0, 0, heads, tplRows(headTpl, plainHead(), headLooks, 'useInFieldsHeader', grandAll, data, 0, { part: 'head' })); }
    else lines.forEach((l, i) => { const to = i === lines.length - 1 ? heads : from + tall(l); drawHead(l, from, to, 0, capOf(headLooks, grandAll)); from = to; });
    if (!mix && !headTpl && !lines.length && n) rows[0].cells.push({ at: 0, w: n, h: heads, ...hollowHead(headLooks, 'useInFieldsHeader', grandAll) });
    if (upright && !headTpl) { const split = upTpl && named > 1 && heads > 1; for (let i = 0; i < (split ? heads : 1); i++) rows[i].cells.push({ at: n, w: split && i ? 1 : named, h: split ? 1 : heads, ...(i ? { t: '', f: {}, part: 'head' } : hollowHead(headLooks, 'useInFieldsHeader', grandAll)) }); }
    const wideLabel = wideLabel0 + moved;
    for (const q of entries) {
      if (q.heading) {
        const looks = [top.looks, tb.n.looks, ...looksOf(q.e)], value = (name) => { const l = name.toLowerCase(); return resource(l) ? crossTotal(l, q.list, [], true, { over: q.list }) : beyond(name); }, own = tplRows(q.heading, plainHead(), looks, 'useInFieldsHeader', value, q.list, q.w, { part: 'head' });
        // One narrower than the resources does not go down to the end of the header.
        const narrow = tplWidth(q.heading) < q.w && own.length < heads; scope = q.list;
        tplInto(rows, 0, q.x, narrow ? own.length : heads, own);
        continue;
      }
      if (q.extra) { spread(q).forEach(({ at, w, c }) => rows[0].cells.push({ at, w, h: heads, split: true, ...headCell(c, c.title, [top.looks, tb.n.looks, q.extra.looks], grandAll) })); continue; }
      const looks = [top.looks, tb.n.looks, ...looksOf(q.e)], record = lead(q.list), sole = !q.stacks.length && lines.length <= 1, upper = q.all && apart && over.some(made) ? Math.max(1, lanes.filter((k) => over.some((e) => !made(e) && e.own.some((c) => c.l === k.l))).length) : levels && levels.folded && !q.all && !q.inside && !q.tpl ? levels.lanesTall(q.e) : uppermost, capped = lower && !sole ? upper : heads;
      const value = (name) => { const l = name.toLowerCase(); return resource(l) ? crossTotal(l, q.list, q.all ? [] : q.e.marks, true, { over: q.list }) : !q.all && (q.e.detail || q.e.all.some((a) => l === a || l.startsWith(a + '.'))) ? field(record, name) : beyond(name); }, caption = tb.above.length || tb.plain ? () => undefined : value;
      scope = q.list;
      if (levels && levels.folded && !q.all && !q.inside && !q.tpl) {
        const base = shArea(theme, 'ЗаголовокТаблицы', 0), sumOf = (c) => valueCell(base, c, crossTotal(c.l, q.list, q.e.marks, true, { over: q.list }), looks, 'useInGroup', value, typed(c.path, q.e), null), ownOf = (c) => valueCell(base, c, field(record, c.path), looks, 'useInGroup', value, false, record);
        let y = 0;
        for (const lane of levels.lanes(q.e)) {
          const h = lane.h || 1, each = lane.own ? lane.own.map(ownOf) : lane.glue ? lane.glue.flatMap((c) => (c.res ? [sumOf(c.res)] : c.joint.list.map(ownOf))) : lane.res ? [sumOf(lane.res)] : null;
          if (lane.title !== undefined) rows[y].cells.push({ at: q.x, w: q.w, h, ...headCell(null, lane.title, looks, value, 'useInGroup') });
          else if (each && (lane.own || lane.full)) rows[y].cells.push({ at: q.x, w: q.w, h, ...(each.length > 1 ? jointCell(each) : each[0]), caption: true });
          else {
            if (each) rows[y].cells.push({ at: q.x, w: 1, h, ...(each.length > 1 ? jointCell(each) : each[0]), caption: true });
            if (lane.glue && q.e.depth > 1) { const c = rows[y].cells[rows[y].cells.length - 1]; c.f = { ...c.f, 'Отступ': (q.e.depth - 1) * 2 }; }
            for (let i = 0; i < h; i++) for (let k = each ? 1 : 0; k < q.w; k++) rows[y + i].cells.push({ at: q.x + k, w: 1, h: 1, ...hollowHead(looks, 'useInGroup', value) });
          }
          y += h;
        }
      }
      else if (levels && !q.all && !q.inside && !q.tpl) {
        const base = shArea(theme, 'ЗаголовокТаблицы', 0), parts = levels.parts(q.e);
        let free = true;
        parts.forEach((p, i) => {
          if (p.joint || p.glue || p.stack) { const all = p.joint ? p.joint.list : (p.glue || p.stack).flatMap((q) => (q.res ? [] : q.joint.list)), each = (all.length ? all : q.e.own).map((k) => valueCell(base, k, field(record, k.path), looks, 'useInGroup', value, false, record)); rows[p.at].cells.push({ at: q.x, w: q.w, h: p.w, ...(each.length > 1 ? jointCell(each) : each[0]), caption: true }); free = true; return; }
          for (let k = p.res || free ? (p.res ? fieldWide({ list: [p.res] }) : 0) : 1; k < q.w; k++) rows[p.at].cells.push({ at: q.x + k, w: 1, h: 1, ...hollowHead(looks, 'useInGroup', value) });
          if (p.anchor !== undefined) free = true;
          if (!p.res) return;
          // A total goes down over the lines this group has no fields in.
          let down = i + 1; while (down < parts.length && parts[down].anchor === undefined && !parts[down].joint) down++;
          free = down === i + 1;
          const top2 = ({ lines, ...cell }) => { if (lines) tplInto(rows, p.at, q.x, down - i, lines.map((r) => ({ cells: r.cells.map((k) => ({ ...k, field: cell.field })) }))); else rows[p.at].cells.push(cell); };
          top2({ at: q.x, w: 1, h: down - i, ...valueCell(base, p.res, crossTotal(p.res.l, q.list, q.e.marks, true, { over: q.list }), looks, 'useInGroup', value, typed(p.res.path, q.e), null) });
        });
      }
      else if (q.tpl) { tplInto(rows, 0, q.x, captions && tplWidth(q.tpl) < q.w ? q.tpl.rows.length : heads, tplRows(q.tpl, plainHead(), looks, q.all ? 'useInOverallHeader' : 'useInGroup', value, q.list, q.w, {})); continue; }
      if (levels && !q.all && !q.inside) { /* drawn above */ }
      else if (q.all || q.inside) { const f = plainHead(); for (const l of looks) conditional(f, l, 'useInOverallHeader', '', caption); delete f['Формат']; if (upper) rows[0].cells.push({ at: q.x, w: q.w, h: capped, t: 'Итого', f, part: 'total' }); }
      else if (!q.e.own.length) { if (upper) for (let i = 0; i < (chosen(q.e) ? 1 : q.w); i++) rows[0].cells.push({ at: q.x + i, w: chosen(q.e) ? q.w : 1, h: capped, ...hollowHead(looks, 'useInGroup', value) }); }
      else { const list = apart ? lanes.slice(0, 1 + Math.max(...q.e.own.map((c) => lanes.findIndex((k) => k.l === c.l)))).map((k) => ({ list: [k] })) : joined(q.e.own); let line = 0; list.forEach((c, i) => { const each = c.list.map((k) => (apart && separate !== 'Separately' && !q.e.own.some((o) => o.l === k.l) ? { t: '', f: hollowHead(looks, 'useInGroup', value).f } : valueCell(shArea(theme, 'ЗаголовокТаблицы', 0), k, field(record, k.path), looks, 'useInGroup', value, false, record))), tall = fieldTall(c); if (each.length === 1 && each[0].lines) tplInto(rows, line, q.x, i === list.length - 1 ? capped - line : tall, each[0].lines.map((r) => ({ cells: r.cells.map((k) => ({ ...k, field: each[0].field, w: k.at + k.w === fieldWide(c) ? q.w - k.at : k.w })) }))); else rows[line].cells.push({ at: q.x, w: q.w, h: i === list.length - 1 ? capped - line : 1, ...(each.length > 1 ? jointCell(each) : each[0]), caption: true }); line += tall; }); }
      if (!lower || sole && upper) continue;
      if (q.stacks.length) {
        const cap = capOf(looks, value, q.all ? 'useInOverallResourceFieldsHeader' : 'useInResourceFieldsHeader');
        drawHead(stackHead(q), upper, heads, q.x, levels && levels.folded ? (p) => { const c = cap(p); if (p && !p.list) { const { 'Размещение': placement, ...look } = c.f; c.f = look; } return c; } : cap);
        // Over the totals the name is one line, the others are empty.
        if (q.all && over.length) for (let i = upper; i < heads - 1; i++) for (const c of [...rows[i].cells]) {
          const tall = c.at >= q.x && c.field && !c.under ? fieldTall(cols.find((k) => k.list.some((o) => o.path === c.field))) : 1; if (tall < 2) continue;
          const { 'Размещение': placement, ...look } = c.f, end = i + c.h === heads ? heads : i + tall;
          // What stood under it goes down.
          if (end < heads) for (let k = heads - 1; k >= end; k--) for (const o of rows[k - tall + 1].cells.filter((o) => o.at >= c.at && o.at < c.at + c.w && o !== c && k - tall + 1 > i)) { rows[k - tall + 1].cells.splice(rows[k - tall + 1].cells.indexOf(o), 1); o.h = Math.min(o.h, heads - k); rows[k].cells.push(o); }
          for (let k = i + 1; k < end; k++) rows[k].cells.push({ ...c, h: 1, t: '', f: look, under: true }); c.h = 1; c.under = true;
        }
      }
      else rows[upper].cells.push({ at: q.x, w: 1, h: heads - upper, ...hollowHead(looks, 'useInResourceFieldsHeader', value) });
    }

    // ---- a row: of a group (e, with its totals or without) or of the overall totals (e null)
    const put = (root, e, list, foot, sums, inside = null, end = false, caption2 = null) => {
      const tpl = inside ? null : caption2 || foot && e && e.tpl.foot || titled(e || root, !e, end);
      if (tpl && tpl.nil) return null;
      const inner = entries.map((q) => (q.extra || q.heading || caption2 || inside ? null : crossTpl(e || root, !e, q.e, q.all))), tallest = Math.max(least, tpl ? tpl.rows.length : 0, !e && upTpl && !inside && made(root) ? root.tpl.row.rows.length : 0, ...inner.map((t) => (t ? t.rows.length : 0)));
      const doubled = tallest === 1 && entries.some((q) => q.twice), n = wideLabel, record = lead(list), whole = !e, all = e ? e.all : [], marks = e ? e.marks : inside ? inside.marks : [], looksHere = whole ? looksOf(root) : [e.looks], out = Array.from({ length: tallest }, () => ({ cells: [], level: e ? e.depth : undefined }));
      if (whole && !inside) out[0].total = true;
      const value = (name) => { const l = name.toLowerCase(); return e && levelOf(e, name) || (resource(l) ? crossTotal(l, list, marks, true, { down: list }) : e && (e.detail && !e.whole || all.some((a) => l === a || l.startsWith(a + '.'))) ? field(record, name) : beyond(name)); }, caption = tb.above.length || tb.plain ? () => undefined : value;
      const own = [top.looks, tb.n.looks, ...looksHere], place = whole ? 'useInOverallHeader' : 'useInGroup', base = whole ? shArea(theme, 'ОбщиеИтогиПоВертикали', inside ? inside.depth + 1 : 1) : area(e, false, foot), sumBase = whole ? base : area(e, true, foot);
      const empty = (b, l = '', looks = own, at = place, v = value) => { const f = { ...b }; for (const q of looks) conditional(f, q, at, l, v); delete f['Формат']; return { t: '', f }; };
      const label = [];
      scope = list; mark = whole ? {} : list;
      if (tpl) tplInto(out, 0, 0, tallest, tplRows(tpl, caption2 ? plainHead() : base, own, caption2 ? 'useInFieldsHeader' : place, value, list, whole || upTpl ? start : n, {}));
      else if (whole && upTpl && made(root)) {
        // The line of the totals has the cells of that template, without its texts.
        const bare = empty(base, '', own, place, caption), size = root.tpl.row.rows.length, last = tplWidth(root.tpl.row) - 1, one = { ...bare, t: 'Итого', part: 'total' };
        if (size === 1) for (let i = 0; i <= last; i++) label.push({ at: i, w: i === last ? start - i : 1, h: tallest, ...(i ? bare : one) });
        else { label.push({ at: 0, w: Math.max(1, last), h: last ? tallest : 1, ...one }); for (let i = last ? 0 : 1; i < tallest; i++) out[i].cells.push({ at: last, w: start - last, h: 1, ...bare }); }
      }
      else if (mix) {
        const resource2 = (c) => (!sums || !partOf(c.l, marks, whole) ? empty(sumBase, c.l) : valueCell(sumBase, c, e && e.detail && !e.whole ? field(record, c.path) : crossTotal(c.l, list, marks, true, { down: list }), own, whole ? 'useInOverall' : place, value, e && e.detail && !e.whole ? ofType(c.path, e) : typed(c.path, whole ? null : e), e && e.detail && !e.whole ? record : null));
        const named = apart ? mixKeysOf(mix, shown).map((p) => { const own = whole ? root : e, c = p.key, r = p.anchor === undefined ? null : own.res.find((q) => q.l === mix.anchors[p.anchor].l), up = c && !own.own.includes(c) && separate === 'Separately' && (own.above.includes(c.l) || own.marks.beside.includes(c.l)); return { at: p.at, w: p.w, ...(r ? { res: r } : c && (up || own.own.some((q) => q.l === c.l)) ? { joint: { list: [c], folder: [] } } : {}) }; }) : mix.parts(whole ? root : e);
        named.forEach((p, i) => { if (p.glue || p.stack) { const one = (c) => valueCell(base, c, c.system ? levelOf(e, c.path) || h.num(++numbers.all) : field(record, c.path), own, place, value, false, c.system ? null : record), many = whole ? foldedTotal(p, resource2, empty(base, '', own, place, caption).f) : severalCells(p, (q) => { if (q.res) return resource2(q.res); const list = q.joint.list.map(one); return list.length > 1 ? jointCell(list) : list[0]; }) || { ...empty(base), field: e.own.length ? e.own[0].path : '' }; if (whole && !i && many.label) { if (many.t) many.f = { ...empty(base, '', own, place, caption).f, 'Размещение': 'Block' }; many.t = 'Итого' + (many.t ? ', ' + many.t : ''); many.part = 'total'; } delete many.label; label.push({ at: p.at, w: p.w, ...many }); return; } const each = p.joint && !whole ? p.joint.list.map((c) => valueCell(base, c, c.system ? levelOf(e, c.path) || h.num(++numbers.all) : field(record, c.path), own, place, value, false, c.system ? null : record)) : null; label.push({ at: p.at, w: p.w, ...(each ? (each.length > 1 ? jointCell(each) : each[0]) : p.res ? { ...resource2(p.res), sum: true } : whole ? { ...empty(base, '', own, place, caption), ...(i ? {} : p.joint ? { t: 'Итого', part: 'total' } : {}) } : empty(base)) }); });
        if (whole) for (const c of label.slice(1)) if (c.w > 1 && !c.t && !c.lines && !c.field) { for (let k = 1; k < c.w; k++) label.push({ ...c, at: c.at + k, w: 1 }); c.w = 1; }
        if (e) { const first = label.find((c) => c.field && !c.sum && !besideOf(e, c)) || label.find((c) => c.field && (e.detail || !c.sum)); if (first) { const c = first.inner ? first.lines[first.inner].cells[0] : first; if (c.f['Отступ'] === undefined) c.f['Отступ'] = (e.depth - 1 + tier) * 2; } }
        if (mix.folded || label.some((c) => c.lines)) for (const c of label) if (!c.field && !c.sum && !c.t) c.loose = true;
      }
      else if (whole) label.push({ at: 0, w: n, ...empty(base, '', own, place, caption), t: 'Итого', part: 'total', least: Math.max(1, ...shown.flatMap((q) => joined(q.own).map(fieldTall))) });
      else if (apart) slots(keys, n).forEach(({ at, w }, i) => { const k = keys[i], has = e.own.some((c) => c.l === k.l), up = !has && separate === 'Separately' && (e.above.includes(k.l) || e.marks.beside.includes(k.l)); label.push({ at, w, ...(has || up ? valueCell(base, k, field(record, k.path), own, place, value, false, record) : empty(base, k.l)) }); });
      else if (!e.own.length) label.push({ at: 0, w: n, ...empty(base) });
      else for (const { at, w, path } of slots(e.own, n)) { const each = !path[path.length - 1] ? [empty(base)] : path[path.length - 1].list.map((c) => valueCell(base, c, c.system ? levelOf(e, c.path) || h.num(/group|групп/i.test(c.l) ? place2(e) : ++numbers.all) : field(record, c.path), own, place, value, false, c.system ? null : record)); label.push({ at, w, ...(each.length > 1 ? jointCell(each) : each[0]) }); }
      if (!mix && !whole && label.length && label[0].f['Отступ'] === undefined && !(apart && !label[0].field) && label[0].field) label[0].f['Отступ'] = (e.depth - 1 + tier) * 2;
      for (const c of label) out[0].cells.push({ ...c, h: c.h && upTpl && whole ? c.h : tallest });
      if (upright && !tpl && !(whole && upTpl && made(root))) {
        const f = { ...label[0].f }; for (const k of ['ГоризонтальноеПоложение', 'Размещение', 'Формат', 'Отступ']) delete f[k];
        if (sums) cols.forEach((c, i) => out[i].cells.push(...overCells({ at: n, w: named, h: i === cols.length - 1 ? tallest - i : 1, t: c.list.map((q) => q.title).join(', '), f: over.length ? { ...f, 'Размещение': 'Wrap' } : f, part: 'name' }, fieldWide(c))));
        else out[0].cells.push({ at: n, w: named, h: tallest, t: '', f });
      }
      const plainRow = e && e.detail && !e.whole;
      for (const [index, q0] of entries.entries()) {
        const q = shift ? { ...q0, x: q0.x + shift } : q0;
        if (q.extra) {
          const looks = [...own, q.extra.looks];
          if (whole) for (const { at, w } of spread(q)) out[0].cells.push({ at, w, h: tallest, ...empty(base, '', looks, place, caption) });
          else for (const { at, w, c } of spread(q)) { scope = list; const res = resource(c.l), known = res || plainRow || all.some((a) => c.l === a || c.l.startsWith(a + '.')); out[0].cells.push({ at, w, h: tallest, split: true, ...(known ? valueCell(res ? sumBase : base, c, res ? (plainRow ? field(record, c.path) : total(c.l, list, e)) : field(record, c.path), looks, place, value, res && (plainRow ? ofType(c.path, e) : typed(c.path, e)), res ? null : record) : empty(base, c.l, looks)) }); }
          continue;
        }
        if (q.heading) { out[0].cells.push({ at: q.x, w: q.w, h: tallest, ...empty(base) }); continue; }
        const across = q.all ? [] : q.e.all, both = [...marks, ...(q.all ? [] : q.e.marks)], cross = list.length <= q.list.length ? list.filter((r) => q.has.has(r)) : (() => { const own = new Set(list); return q.list.filter((r) => own.has(r)); })();
        scope = cross;
        const looks = [top.looks, tb.n.looks, ...(q.all ? [...looksOf(q.e), ...looksHere] : [...looksHere, ...looksOf(q.e)])], at = whole || q.all || q.inside ? 'useInOverall' : 'useInGroup', plainColumn = !q.all && q.e.detail && !q.e.whole;
        const sum = (l, path) => (cross.length && (plainRow || plainColumn) ? field(cross[0], path) : crossTotal(l, cross, both, whole || q.all, { down: list, over: q.list, sides: [[marks, list], [q.all ? [] : q.e.marks, q.list]] }));
        const here = (name) => { const l = name.toLowerCase(); return resource(l) ? sum(l, name) : !q.all && (plainColumn || across.some((a) => l === a || l.startsWith(a + '.'))) ? field(lead(q.list), name) : value(name); };
        if (inner[index] && (sums || q.all)) { tplInto(out, 0, q.x, tallest, tplRows(inner[index], sumBase, looks, at, here, cross, q.w, {})); continue; }
        if (!q.stacks.length || (!sums && !q.all) || caption2 && !q.all) { const bare = empty(sumBase, '', looks, at, here); if (levels) for (let k = 0; k < q.w; k++) out[0].cells.push({ at: q.x + k, w: 1, h: tallest, ...bare }); else out[0].cells.push({ at: q.x, w: q.w, h: tallest, ...bare }); continue; }
        q.stacks.forEach((k, j) => k.list.forEach((c, d) => {
          const each = c.list.map((o) => (!partOf(o.l, both, whole || q.all) ? empty(sumBase, o.l, looks, at, here) : null) || valueCell(sumBase, o, sum(o.l, o.path), looks, at, here, plainRow || plainColumn ? ofType(o.path, plainRow ? e : null) : tb.plain ? ofType(o.path) : typed(o.path, { all: both }), plainRow || plainColumn ? cross[0] || null : null));
          const end = j === q.stacks.length - 1;
          out[d].cells.push({ at: q.x + k.at, w: end ? (q.bare && e ? q.bare : q.w) - k.at : k.w, h: d === k.list.length - 1 && !(whole && upTpl && made(root) && !q.all) ? tallest - d + (doubled && q.twice ? 1 : 0) : 1, ...(end && q.w - k.at > 1 && k.w === 1 ? { caption: true } : {}), ...(each.length > 1 ? jointCell(each) : each[0]) });
        }));
      }
      rows.push(...out);
      if (doubled) rows.push({ cells: [], level: out[0].level });
      return out[0];
    };
    const numbers = { all: 0, own: new Map() }, place2 = (e) => { numbers.own.set(e, (numbers.own.get(e) || 0) + 1); return numbers.own.get(e); };
    const walk = (root, e, nodes, over2 = null) => {
      if (placed(e) !== 'None' && chosen(e)) for (const c of above(e)) { const at = (level) => (c.part === 'title' ? cellOf(shArea(theme, 'Заголовок', level), '', 'title', 'useInHeader').f : c.f); rows.push({ cells: [{ ...c, f: at(3), at: 0, w: n }, ...(upright ? [{ ...c, f: at(3), t: '', at: n, w: named }] : []), ...entries.map((q) => ({ ...c, f: at(q.all || q.extra ? 2 : e.depth + 1), t: '', at: q.x, w: q.w }))], level: e.depth }); }
      numbers.own.delete(e);
      if (over2 && e.tpl.head && !e.tpl.head.nil) put(root, e, over2, false, true, null, false, e.tpl.head);
      const one = (node) => step(e, node, (e) => {
        if (node.loose) { places.same(node.rows, node.up || data); for (const c of e.children) walk(root, c, records(c, node.rows)); return; }
        const t = totals(e), where = chosen(e) ? placed(e) : 'None', twice = /End/.test(t) && where === 'Begin', from = rows.length;
        const inner = () => { const start = rows.length; if (node.kids) node.kids.forEach(one); else for (const c of e.children) { const sums = c.n.out['РасположениеОбщихИтогов'], nodes = records(c, node.rows); if (sums && first(sums)) put(root, null, node.rows, false, true, e); walk(root, c, nodes, node.rows); if (sums && last(sums) && sums !== 'Auto') put(root, null, node.rows, false, true, e); } return rows.length > start; };
        if (where === 'None') { inner(); return; }
        if (where === 'Begin' || where === 'BeginAndEnd') put(root, e, node.rows, false, t === 'Auto' || /Begin/.test(t));
        const at = rows.length;
        if (inner()) rows[where === 'End' ? rows.length - 1 : from].group = [at, rows.length - 1, where === 'End' ? 'End' : 'Begin'];
        if (where === 'End' || where === 'BeginAndEnd' || twice) put(root, e, node.rows, true, t !== 'None');
      });
      nodes.forEach(one);
    };
    const totalsAt = tb.out['ВертикальноеРасположениеОбщихИтогов'] || top.out['ВертикальноеРасположениеОбщихИтогов'], crossed = !tb.columns.length && (!tb.bare || !!totalsAt && totalsAt !== 'Auto') || tb.columns.some((c) => totals(c) !== 'None' && (c.own.length > 0 || !chosen(c))), upwards = wanted('ВертикальноеРасположениеОбщихИтогов');
    const hidden = [];
    // A row of information: the title of its field and the value of it over each column.
    const informed = (x) => x.info.forEach((c) => {
      const at = 'useInOverall', looks = [top.looks, tb.n.looks, x.looks], base = shArea(theme, 'ИтогПоРесурсамДетальныхЗаписей', 0), f = { ...base };
      for (const l of looks) conditional(f, l, at, c.l, grandAll);
      delete f['Формат'];
      const tall = upright ? cols.length : 1, out = Array.from({ length: tall }, () => ({ cells: [] }));
      out[0].cells.push({ at: 0, w: n, h: tall, t: c.title, f: { ...f, 'Размещение': 'Wrap' } });
      if (upright) cols.forEach((k, i) => out[i].cells.push({ at: n, w: named, h: 1, t: k.list.map((q) => q.title).join(', '), f: { ...f, 'Размещение': 'Wrap' }, part: 'name' }));
      for (const q of entries) {
        const all = q.extra || q.all, list = q.list, spot = { down: data, over: list }, here = (name) => { const l = name.toLowerCase(); return resource(l) ? crossTotal(l, list, q.extra || q.all ? [] : q.e.marks, true, spot) : !all && q.e.all.some((a) => l === a || l.startsWith(a + '.')) ? field(lead(list), name) : beyond(name); };
        scope = list;
        const cell = (c) => { const v = here(c.path); return v === undefined ? { t: '', f } : valueCell(base, c, v, looks, at, here, resource(c.l) ? typed(c.path, all ? null : q.e) : false, resource(c.l) ? null : lead(list)); };
        if (upright && !q.extra) cols.forEach((k, i) => { const each = k.list.map(cell); out[i].cells.push({ at: q.x, w: q.w, h: 1, ...(each.length > 1 ? jointCell(each) : each[0]) }); });
        else out[0].cells.push({ at: q.x, w: q.w, h: tall, ...cell(c) });
      }
      rows.push(...out);
    });
    for (const e of tb.order.length ? tb.order : [null]) {
      if (e && e.info) { informed(e); continue; }
      const high = (e && e.n.out['РасположениеОбщихИтогов']) || upwards;
      const on = crossed && !bare && (!e || (totals(e) !== 'None' && (e.own.length > 0 || e.whole && placed(e) === 'None' && e.children.some((c) => c.own.length > 0)))), list = limited(e, e ? outerOf.get(e) : []);
      if (on && first(high)) put(e, null, list, false, true);
      const start = rows.length;
      if (e) walk(e, e, outerOf.get(e));
      if (e && placed(e) === 'None' && chosen(e) && rows.length > start) hidden.push([start, rows.length - 1, 'End']);
      if (on && last(high)) put(e, null, list, false, true, null, true);
    }
    { const q = entries.find((e) => e.heading && e.outer); if (q && !headTpl && rows.length > q.heading.rows.length) hidden.push([q.heading.rows.length, rows.length - 1, 'Begin']); }
    return unfold({ head: heads, left, rows, columns: [], hidden, tabular: [...down, ...over].some(tplAny) || !!crossed2, across: outline.map(([a, b, side]) => [entries[a].x, entries[b].x + entries[b].w - 1, side]) });
  }

  function every2(e) { return [e, ...e.children.flatMap(every2)]; }

  // ---------- the sizes ----------
  for (const b of blocks) {
    if (b.gap || b.chart || b.done) continue;
    b.widths = [];
    const caps = [], least = [], tops = [];
    for (const r of b.rows) {
      let at = 0, tall = 0;
      for (const c of r.cells) {
        if (c.at === undefined) c.at = at;
        at = c.at + (c.w || 1);
        const min = Number(c.f['МинимальнаяВысота']) || 0;
        tall = Math.max(tall, min * 4);
        // No taller than that: the height is found by the text up to the limit.
        const most = Number(c.f['МаксимальнаяВысота']) || 0;
        if (most > 0) for (let k = b.rows.indexOf(r), i = k; i < Math.min(b.rows.length, k + (c.h || 1)); i++) tops[i] = Math.min(tops[i] || Infinity, most * 4);
        // 1C finds the widths by the first hundred rows, the header among them.
        if (c.wide || b.rows.indexOf(r) >= 100) continue;
        const cap = Number(c.f['МаксимальнаяШирина']) * 8;
        if (!b.list) least[c.at] = Math.max(least[c.at] || 0, Number(c.f['МинимальнаяШирина']) * 8 || 0);
        if (cap > 0 && (c.tpl || (c.w || 1) === 1) && !(b.list && c.at === 0)) caps[c.at] = Math.min(caps[c.at] || cap, cap);
        if ((c.w || 1) === 1) b.widths[c.at] = Math.max(b.widths[c.at] || 0, shWidth(b.list ? { ...c, f: { ...c.f, 'МаксимальнаяШирина': 0 } } : c));
        else if (Number(c.f['МинимальнаяШирина']) > 0) b.widths[c.at] = Math.max(b.widths[c.at] || 0, Number(c.f['МинимальнаяШирина']) * 8);
      }
      if (tall) r.h = tall;
    }
    tops.forEach((most, i) => { const r = b.rows[i]; if (!r.h) r.h = -most; else if (r.h > most) r.h = most; });
    // The narrowest limit of a cell is that of its column.
    b.whole = b.widths[1];
    caps.forEach((cap, i) => { if (b.widths[i] > cap) b.widths[i] = Math.max(cap, least[i] || 0); });
    if (b.list) b.least = Math.max(0, ...b.rows.flatMap((r) => r.cells.filter((c) => c.at === 1).map((c) => Number(c.f['МинимальнаяШирина']) * 8 || 0)));
    if (b.named) b.widths[0] = Math.max(240, b.widths[0] || 0);
    // Under a template a column may have cells of others only: the caption of the totals over it says how wide it is.
    if (s.templates && !b.tabular) for (const r of b.rows) for (const c of r.cells) if (c.part === 'total' && c.w > 1 && !b.widths[c.at + c.w - 1]) b.widths[c.at + c.w - 1] = Math.max(1, shWidth(c) - b.widths.slice(c.at, c.at + c.w - 1).reduce((a, w) => a + (w || 0), 0));
    // A field of its own over several columns shares its width among them.
    { const wide = new Map(); for (const r of b.rows) for (const c of r.cells) if (c.split && c.w > 1) for (let i = 0; i < c.w; i++) wide.set(c.at + i, Math.max(wide.get(c.at + i) || 0, Math.ceil(shWidth(c) / c.w))); for (const [i, w] of wide) b.widths[i] = Math.max(b.widths[i] || 0, w); }
    if (b.tabular) for (const r of b.rows) for (const c of r.cells) if (c.w > 1) { c.caption = true; for (let i = 0; i < c.w; i++) b.widths[c.at + i] = b.widths[c.at + i] || 1; }
    for (let i = 0; i < b.widths.length; i++) if (!b.widths[i]) b.widths[i] = 72;
    // A caption longer than its columns widens those after the first, up to the width of the first.
    for (const r of b.rows) for (const c of r.cells) if (c.caption && (c.w || 1) > 1) {
      const need = shWidth({ ...c, f: { ...c.f, 'МаксимальнаяШирина': 0 } }) - 2, most = Math.round(Math.floor(b.widths[c.at] * 0.875) * 8 / 7);
      for (let i = 1, taken = b.widths[c.at]; i < c.w; i++) { b.widths[c.at + i] = Math.max(b.widths[c.at + i], Math.min(most, b.tabular ? Math.ceil((need - taken) / (c.w - i)) : need - taken)); taken += b.widths[c.at + i]; }
      // In a table with templates what is still short is shared evenly.
      if (b.tabular && b.widths.slice(c.at, c.at + c.w).reduce((a, w) => a + w, 0) < need) for (let i = 0; i < c.w; i++) b.widths[c.at + i] = Math.max(b.widths[c.at + i], Math.floor((need + 2) * (i + 1) / c.w) - Math.floor((need + 2) * i / c.w));
    }
    // What sets the width of a column: the fields of the cells that are in it alone.
    if (b.columns) b.columns = b.widths.map((width, i) => ({ width, fields: [...new Set(b.rows.flatMap((r) => r.cells.filter((c) => c.at === i && (c.w || 1) === 1 && c.field && c.part !== 'name').map((c) => c.field)))].filter((f) => fieldOf(f)) }));
  }
  // A list is as many columns wide as the widest ordinary group in it: its values take what is left after the names, in equal parts.
  for (const b of blocks) if (b.share && !b.done) b.share.n = Math.max(b.share.n, b.widths.length);
  for (const b of blocks) if (b.list && !b.done) {
    const n = b.list.n, all = b.rows[0].cells[0].wide && b.rows.length === 1 && !b.columns, sum = all ? shWidth(b.rows[0].cells[0]) : (n === 2 ? b.widths[1] : b.whole) || 0, parts = all ? n : n - 1;
    const split = Array.from({ length: parts }, (_, i) => Math.floor(sum * (i + 1) / parts) - Math.floor(sum * i / parts));
    if (!all && parts > 1 && b.widths[1] < split[0]) { const left = sum - b.widths[1]; split.forEach((_, i) => { split[i] = i ? Math.floor(left * i / (parts - 1)) - Math.floor(left * (i - 1) / (parts - 1)) : b.widths[1]; }); }
    if (!all) split.forEach((w, i) => { split[i] = Math.max(w, b.least || 0); });
    { const own = []; for (const r of b.rows) for (const c of r.cells) if (c.tpl && c.w === 1 && c.at) own[c.at - 1] = Math.max(own[c.at - 1] || 0, shWidth(c)); if (!all) split.forEach((w, i) => { split[i] = Math.max(w, own[i] || 0); }); }
    b.widths = all ? split : [b.widths[0], ...split];
    for (const r of b.rows) for (const c of r.cells) if (c.wide) c.w = n; else if (c.tpl) { if (c.rest) c.w = n - c.at; } else if (c.at === 1) c.w = n - 1;
    if (b.columns) b.columns = b.widths.map((width, i) => ({ width, fields: i === 1 && n === 2 ? b.columns[1].fields : [] }));
  }
  const out = { blocks, fixed, fixedColumns, outline, notes, look: lookName, lookMissing: missing, strict };
  out.xml = dcsSheetXml(out);
  return out;
}
// The value of a parameter as the output shows it: a standard period is written with its dates or its name.
function shPeriod(kind) {
  const now = new Date(), at = periodDays(kind, now.getFullYear(), now.getMonth(), now.getDate(), (now.getDay() + 6) % 7);
  return at ? at.map((x) => { const t = new Date(...x); return [t.getDate(), t.getMonth() + 1, t.getFullYear()].map((n) => String(n).padStart(2, '0')).join('.'); }) : null;
}
function shParam(h, x, i) {
  const type = x.type(i);
  if (type !== 'StandardPeriod' && type !== 'StandardBeginningDate') { const v = x.value(h, i); return v.k === 'unknown' ? { k: 'str', v: x.text(i) } : v; }
  const kind = x.text(x.kid(i, 'variant')), day = (n) => { const t = x.text(x.kid(i, n)); return t && !/^0001/.test(t) ? t.slice(8, 10) + '.' + t.slice(5, 7) + '.' + t.slice(0, 4) : ''; }, known = shPeriod(kind.replace(/^BeginningOf/, ''));
  if (type === 'StandardPeriod') { const [a, b] = known || [day('startDate'), day('endDate')]; return { k: 'str', v: a || b ? a + ' - ' + b : '' }; }
  return { k: 'str', v: known ? known[0] : day('date') };
}
const SH_COMPARE = { 'Равно': 'Равно', 'НеРавно': 'Не равно', 'Больше': 'Больше', 'БольшеИлиРавно': 'Больше или равно', 'Меньше': 'Меньше', 'МеньшеИлиРавно': 'Меньше или равно', 'ВСписке': 'В списке', 'НеВСписке': 'Не в списке', 'Содержит': 'Содержит', 'НеСодержит': 'Не содержит', 'ВИерархии': 'В группе', 'НеВИерархии': 'Не в группе', 'ВСпискеПоИерархии': 'В группе из списка', 'НеВСпискеПоИерархии': 'Не в группе из списка', 'Заполнено': 'Заполнено', 'НеЗаполнено': 'Не заполнено', 'НачинаетсяС': 'Начинается с', 'НеНачинаетсяС': 'Не начинается с' };
// A group of conditions goes into brackets, its next lines under a tab more than those of the group above.
function shFilterText(h, items, titleOf, formatOf, words, depth = 0, or = false) {
  return items.filter((f) => f.p.use.v !== false).map((f) => {
    const own = f.p.text ? f.p.text.v : f.extra && f.extra.has('представление') ? f.extra.get('представление').v : '';
    if (own) return own;
    if (f.kind === 'filterGroup') {
      const op = f.p.op.text.replace(/^.*\./, ''), t = shFilterText(h, f.p.items.items, titleOf, formatOf, words, depth + 1, op === 'ГруппаИли');
      return t && (op === 'ГруппаНе' ? 'НЕ ( ' : '\t( ') + t + ' )';
    }
    const op = f.p.op.text.replace(/^.*\./, ''), left = f.p.left.field || '', r = f.p.right;
    if (/^(Не)?Заполнено$/.test(op)) return titleOf(left) + ' ' + SH_COMPARE[op];
    const one = (v) => (v && v.k === 'rec' && v.type === 'СтандартнаяДатаНачала' ? one(h.member(v, 'Дата')) : v && v.k === 'enum' && v.field != null ? titleOf(v.field) : '"' + words(v, v && (v.k === 'num' || v.k === 'date') ? formatOf(left) : '', true) + '"');
    return titleOf(left) + ' ' + (SH_COMPARE[op] || op) + ' ' + (r && r.k === 'array' ? '"' + r.items.map((i) => words(h.force(r.valueList ? i.map.get('значение').value : i), formatOf(left), true)).join('; ') + '"' : one(r));
  }).join((or ? ' ИЛИ\n' : ' И\n') + '\t'.repeat(depth));
}

// ---------- made up rows ----------
// The folders of made up values: two values in each, the last but one of the folders inside the first.
const shBranches = (v) => v.k === 'str' && !v.root;
function shFolder(h, v, known) {
  if (!v || v.k !== 'str' || v.root) return null;
  if (!known.has(v.v)) { const n = [...known.values()].length, i = Math.floor(n / 2) + 1, t = { k: 'str', v: 'Группа ' + i, root: true }; known.set(v.v, t); }
  return known.get(v.v);
}
const SH_WORDS_OF = [[/контрагент|партнер|клиент|заказчик|покупател|поставщик|дебитор|кредитор/i, ['ООО «Альфа»', 'ИП Петров А. В.', 'АО «Северный ветер»', 'ООО «Торговый дом Бета»']], [/номенклатур|товар|материал|продукц|издели/i, ['Стол письменный', 'Кресло офисное «Комфорт»', 'Бумага А4, 500 листов', 'Лампа настольная']],
  [/договор|соглашен/i, ['Договор № 15 от 10.01.2026', 'Основной договор', 'Договор поставки № 7', 'Рамочный договор']], [/организац|предприят|юрлиц/i, ['Торговый дом «Комплексный»', 'ООО «Производство»', 'ООО «Сервис»']], [/подразделен|отдел|цех/i, ['Отдел продаж', 'Производственный цех', 'Администрация']],
  [/склад|магазин/i, ['Основной склад', 'Склад готовой продукции', 'Магазин № 2']], [/сотрудник|физ.?лиц|ответствен|менеджер|автор|пользовател|исполнител|работник/i, ['Иванов Иван Иванович', 'Петрова Анна Сергеевна', 'Сидоров П. К.']], [/валют/i, ['руб.', 'USD', 'EUR']], [/счет(?!.?фактур)/i, ['10.01', '41.01', '60.01', '62.01']],
  [/регистратор|документ|основани|сделк|заказ/i, ['Реализация товаров 00-000015 от 12.01.2026 12:00:00', 'Поступление товаров 00-000007 от 09.01.2026 10:15:00', 'Заказ покупателя 00-000021 от 15.01.2026 9:00:00']], [/единиц/i, ['шт', 'кг', 'упак']], [/номер|код|артикул/i, ['00-000015', '00-000007', '00-000021', '00-000102']],
  [/комментари|содержани|описани|назначени/i, ['Оплата по счету № 15', 'Без замечаний', 'Отгрузка в две машины, вторая после обеда']], [/статус|состояни|вид|тип|стать/i, ['Основной', 'Прочий', 'Дополнительный']]];
// By the word a name begins or ends with: СпособВыбораПоставщика is no supplier.
const shWordsOf = (name) => (SH_WORDS_OF.find(([re]) => { const m = re.exec(name); return m && (m.index === 0 || m.index + m[0].length === name.length); }) || [])[1];
const SH_NUMBERS = [1250.5, 98400, 317.25, 15000, 42.9, 7730, 560.75, 120300.4];
// The rows: `limit` values of the outer group, two of each deeper one; the values a condition of the looks names come among them.
export function dcsSamples(h, { fields, typeOf, resource, groups, across = [], conds, limit = 4, tall = false }) {
  // A table under every record of a group makes a long sheet: fewer of them are enough there.
  if (tall) limit = Math.max(1, Math.round(limit / 2));
  let depth = 1;
  const order = [];
  const walk = (list, d) => { for (const e of list) if (!e.other) { depth = Math.max(depth, d); for (const l of e.by) if (!order.includes(l)) order.push(l); walk(e.children, d + 1); } };
  walk(groups, 1);
  // The groups across a table repeat for every group down it.
  const wide = [];
  let most = 0, loose = false;
  { const go = (list) => { for (const e of list) if (!e.other) { most = Math.max(most, (e.res || []).length); for (const l of e.by) if (!order.includes(l) && !wide.includes(l)) wide.push(l); go(e.children); } }; go(across); go(groups); }
  // Records across, or a field that is a group down as well: a column for each of its values.
  { const go = (list) => { for (const e of list) { if (e.detail || e.by.some((l) => order.includes(l))) loose = true; go(e.children); } }; go(across.filter((e) => !e.other)); }
  if (!across.length) wide.length = 0;
  // How many values each of them has: the more resources, the fewer, or the sheet is hundreds of columns wide.
  const turns = most <= 8 ? [3, 2, 2, 3] : most <= 20 ? [2, 2, 1, 2] : [2, 1, 1, 2];
  if (wide.length) depth = Math.max(depth, 2);
  const wanted = new Map();
  const take = (items) => { for (const f of items) { if (f.kind === 'filterGroup') { take(f.p.items.items); continue; } const l = f.p.left && f.p.left.field, r = f.p.right; if (!l || !r) continue; const op = f.p.op.text.replace(/^.*\./, ''), list = r.k === 'array' ? r.items.map((i) => h.force(i.map.get('значение').value)) : [r]; for (const v of list) { if (!['num', 'str', 'date', 'bool', 'mdenum'].includes(v.k)) continue; const put = v.k === 'num' && /Больше$|НеРавно/.test(op) ? h.num(v.v + 10) : v.k === 'num' && op === 'Меньше' ? h.num(v.v - 10) : v; const k = l.toLowerCase(); if (!wanted.has(k)) wanted.set(k, []); wanted.get(k).push(put); } } };
  for (const c of conds) take(c.filter);
  const count = tall ? limit * 4 : loose ? limit * 2 : Math.max(limit * 2, limit * 2 ** Math.max(0, Math.min(depth, 4) - 1));
  const rows = [];
  for (let i = 0; i < count; i++) {
    const row = new Map();
    let j = 0;
    for (const [l, path] of fields) {
      j++;
      // A group's value is the same for the rows it holds.
      const level = order.indexOf(l), size = level < 0 ? 1 : Math.max(1, Math.floor(count / (limit * 2 ** Math.min(level, 3)))), turn = wide.indexOf(l), k = turn >= 0 ? (i >> (turn > 2 ? 0 : turn)) % turns[Math.min(turn, 3)] : Math.floor(i / size);
      const own = wanted.get(l);
      row.set(l, own && k % 3 === 1 ? own[Math.floor(k / 3) % own.length] : shSample(h, path, typeOf(path), resource(l), k, j, level));
    }
    rows.push(row);
  }
  return rows;
}
function shSample(h, path, type, isResource, k, j, level) {
  const name = path.split('.').pop(), types = type ? type.types : [], one = types[0] || '';
  const number = () => { const f = type && type.digits ? type.fraction : /колич|кол|шт|дней|часов/i.test(name) ? 0 : 2, most = type && type.digits ? 10 ** Math.max(1, type.digits - f) : Infinity; const v = SH_NUMBERS[(k * 3 + j) % SH_NUMBERS.length]; return h.num(Number((f === 0 && !type ? (k * 7 + j) % 40 + 1 : v % most || 1).toFixed(Math.min(f, 2)))); };
  const date = () => ({ k: 'date', v: '202601' + String((k * 3) % 28 + 1).padStart(2, '0') + (type && type.date === 'Date' ? '000000' : '1' + (k % 9) + '3000') });
  if (one === 'decimal') return number();
  if (one === 'dateTime') return date();
  if (one === 'boolean') return h.bool(k % 2 === 0);
  const text = () => { const list = shWordsOf(name); const v = list ? list[k % list.length] + (k >= list.length && level === 0 ? ' ' + (Math.floor(k / list.length) + 1) : '') : SH_TITLE(name) + ' ' + (k + 1); return type && type.length && v.length > type.length ? v.slice(0, type.length) : v; };
  if (one && one !== 'string') return { k: 'str', v: text(), ref: one };
  if (one === 'string') return h.str(text());
  if (isResource || /сумм|стоим|цена|колич|остат|оборот|приход|расход|долг|процент|выруч|прибыл|скидк|оплат|план|факт|ндс/i.test(name)) return number();
  if (/^(дата|период|день|месяц|квартал|неделя|год)|дата$/i.test(name)) return date();
  return h.str(text());
}

// ---------- the spreadsheet document ----------
const shEsc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** The output as the XML of a spreadsheet document, the one a template is kept in. */
export function dcsSheetXml(out) {
  const fonts = [], lines = [], formats = [], pictures = [];
  const put = (list, t) => { let i = list.indexOf(t); if (i < 0) i = list.push(t) - 1; return i; };
  const font = (f) => put(fonts, /^style:/.test(f.ref || '') ? `<font ref="${shEsc(f.ref)}"${f.size ? ` height="${f.size}"` : ''} bold="${!!f.b}" italic="${!!f.i}" underline="${!!f.u}" strikeout="${!!f.x}" kind="StyleItem"/>` : `<font faceName="${shEsc(f.name || 'Arial')}" height="${f.size || 8}" bold="${!!f.b}" italic="${!!f.i}" underline="${!!f.u}" strikeout="${!!f.x}" kind="Absolute" scale="100"/>`);
  const line = (l) => { const own = typeof l === 'object' && l ? l : { line: 'Solid', w: Number(l) || 1 }; return put(lines, `<line width="${own.w ?? 1}" gap="false"><v8ui:style xsi:type="v8ui:SpreadsheetDocumentCellLineType">${own.line}</v8ui:style></line>`); };
  const format = (f) => {
    let t = '';
    if (f['Шрифт']) t += `<font>${font(f['Шрифт'])}</font>`;
    // The border of a side goes over the common one wherever either is given; four alike are one.
    const sides = [['Слева', 'left'], ['Сверху', 'top'], ['Справа', 'right'], ['Снизу', 'bottom']].map(([k, tag]) => [tag, f['СтильГраницы.' + k] || f['СтильГраницы']]).filter(([, l]) => l).map(([tag, l]) => [tag, line(l)]);
    if (sides.length === 4 && sides.every(([, l]) => l === sides[0][1])) t += `<border>${sides[0][1]}</border>`;
    else for (const [tag, l] of sides) t += `<${tag}Border>${l}</${tag}Border>`;
    if (f['ЦветГраницы']) t += `<borderColor>${shEsc(f['ЦветГраницы'])}</borderColor>`;
    if (f['ГоризонтальноеПоложение'] && f['ГоризонтальноеПоложение'] !== 'Auto') t += `<horizontalAlignment>${f['ГоризонтальноеПоложение']}</horizontalAlignment>`;
    t += `<verticalAlignment>${f['ВертикальноеПоложение'] || 'Top'}</verticalAlignment>`;
    if (f['ЦветТекста']) t += `<textColor>${shEsc(f['ЦветТекста'])}</textColor>`;
    if (f['ЦветФона'] && f['ЦветФона'] !== 'auto') t += `<backColor>${shEsc(f['ЦветФона'])}</backColor>`;
    if (f['ОриентацияТекста'] !== undefined) t += `<textOrientation>${Number(f['ОриентацияТекста']) * 10}</textOrientation>`;
    if (f['Размещение'] && f['Размещение'] !== 'Overflow') t += `<textPlacement>${f['Размещение']}</textPlacement>`;
    if (f['Отступ'] !== undefined) t += `<indent>${Number(f['Отступ']) || 0}</indent>`;
    if (f['Формат']) t += `<format><v8:item><v8:lang>#</v8:lang><v8:content>${shEsc(f['Формат'])}</v8:content></v8:item></format>`;
    const pic = f['Картинка'];
    if (pic && pic.picture && (pic.ref || pic.data)) t += `<picIndex>${put(pictures, pic.ref ? `<picture ref="${shEsc(pic.ref)}"/>` : `<picture>${shEsc(pic.data)}</picture>`) + 1}</picIndex>` + (pic.mode ? `<pictureSizeMode>${f['РазмерКартинки'] || pic.mode}</pictureSizeMode>` : '');
    return put(formats, '<format>' + t + '</format>') + 1;
  };
  const rows = [], merges = [], groups = [], across = [], sets = [];
  let r = 0;
  for (const [from, to, side] of out.outline || []) groups.push(`<vg><b>${from}</b>${to > from ? `<e>${to}</e>` : ''}<g>${side}</g></vg>`);
  for (const [i, b] of out.blocks.entries()) {
    const id = `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, main = i === out.blocks.length - 1;
    const items = b.widths.map((w, c) => `<columnsItem><index>${c}</index><column><formatIndex>${put(formats, `<format><width>${w}</width></format>`) + 1}</formatIndex></column></columnsItem>`).join('');
    sets.push(`<columns>${main ? '' : `<id>${id}</id>`}<size>${Math.max(1, b.widths.length)}</size>${items}</columns>`);
    for (const [from, to, side] of b.hidden || []) groups.push(`<vg><b>${r + from}</b>${to > from ? `<e>${r + to}</e>` : ''}<g>${side}</g></vg>`);
    for (const [from, to, side] of b.across || []) across.push(`<hg>${main ? '' : `<columnsID>${id}</columnsID>`}<b>${from}</b>${to > from ? `<e>${to}</e>` : ''}<g>${side}</g></hg>`);
    const start = r;
    for (const row of b.rows) {
      let cells = '';
      for (const c of row.cells) {
        cells += `<c><i>${c.at || 0}</i><c><f>${format(c.f)}</f>${c.t === '' ? '' : `<tl><v8:item><v8:lang>#</v8:lang><v8:content>${shEsc(c.t)}</v8:content></v8:item></tl>`}</c></c>`;
        // A chart lies over the cells: they are put together only where it is shown.
        if (((c.w || 1) > 1 || (c.h || 1) > 1) && !(c.chart && out.strict)) merges.push(`<merge><r>${r}</r><c>${c.at || 0}</c>${(c.h || 1) > 1 ? `<h>${c.h - 1}</h>` : ''}${(c.w || 1) > 1 ? `<w>${c.w - 1}</w>` : ''}${main ? '' : `<columnsID>${id}</columnsID>`}</merge>`);
      }
      if (row.group) groups.push(`<vg><b>${start + row.group[0]}</b>${row.group[1] > row.group[0] ? `<e>${start + row.group[1]}</e>` : ''}<g>${row.group[2] || 'Begin'}</g></vg>`);
      const high = row.h ? `<formatIndex>${put(formats, `<format><height>${row.h}</height></format>`) + 1}</formatIndex>` : '';
      rows.push(`<rowsItem><index>${r}</index><row>${main ? '' : `<columnsID>${id}</columnsID>`}${high}${cells}</row></rowsItem>`);
      r++;
    }
  }
  // The columns of the last block are those of the sheet.
  sets.unshift(...sets.splice(-1));
  const base = put(formats, '<format><width>72</width></format>') + 1;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<document xmlns="http://v8.1c.ru/8.2/data/spreadsheet" xmlns:style="http://v8.1c.ru/8.1/data/ui/style" xmlns:v8="http://v8.1c.ru/8.1/data/core" xmlns:v8ui="http://v8.1c.ru/8.1/data/ui" xmlns:web="http://v8.1c.ru/8.1/data/ui/colors/web" xmlns:win="http://v8.1c.ru/8.1/data/ui/colors/windows" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">`
    + sets.join('') + rows.join('') + `<templateMode>false</templateMode><defaultFormatIndex>${base}</defaultFormatIndex><height>${r}</height>${groups.length ? `<vgRows>${r}</vgRows>` + groups.join('') : ''}` + across.join('') + merges.join('') + lines.join('') + fonts.join('') + formats.join('') + pictures.map((p, i) => `<picture><index>${i}</index>${p}</picture>`).join('') + '</document>';
}

// ---------- for a window ----------
let shHost = null;
/** The look of a report with no configuration at hand: { xml, variant, looks, look, limit, rows } -> what dcsSheet gives. */
export function dcsReport(options) {
  if (!shHost) {
    shHost = new FormAnalyzer(new ConfigIndex({ extensions: [], read: () => null, commonModules: () => [] }), '', {}).hostSide();
    // The rows are made up here, the day is not.
    shHost.today = () => { const d = new Date(), two = (n) => String(n).padStart(2, '0'); return { k: 'date', v: d.getFullYear() + two(d.getMonth() + 1) + two(d.getDate()) + two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds()) }; };
  }
  return dcsSheet(shHost, options);
}
