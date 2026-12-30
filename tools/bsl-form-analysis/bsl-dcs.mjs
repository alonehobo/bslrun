// Data composition in a run of the code: the scheme (made by the code or read from Template.xml),
// the settings and their composer, the result put into a value table or tree. Compared with
// 1C 8.3.27 (bsl-dcs.1c.json). What is not followed (tables, folders of fields, periods, hierarchy…)
// leaves the result unknown, a spreadsheet document composed always is.
import { hostRec, hSet, hStr, hOk } from './bsl-host.mjs';
import { xmlNodes, xmlReaderAt, xmlReaderPass } from './bsl-xml.mjs';
import { decOp } from './bsl-builtins.mjs';

class DcUnknown extends Error {}
const dcUnknown = () => { throw new DcUnknown(); };
const dcTry = (f) => { try { return f(); } catch (e) { if (e instanceof DcUnknown) return null; throw e; } };
const dcFail = (h, text) => h.fail(text, h.hostNode);

// ---------- the model ----------
// kind: { type, props: { key: [ru, en, default | { node } | { list }] }, soft: properties that change no data }
const DC_ENUM = (t) => ({ k: 'enum', text: t });
const DC_STR = { k: 'str', v: '' }, DC_TRUE = { k: 'bool', v: true }, DC_FALSE = { k: 'bool', v: false }, DC_UNDEF = { k: 'undef' };
const dcField = (name) => ({ k: 'enum', text: 'Поле(' + name + ')', field: name });
export const dcParameter = (name) => ({ k: 'enum', text: 'Параметр(' + name + ')', field: name, dcsParam: true });
const DC_SOFT = /^(представление|presentation|режимотображения|viewmode|идентификаторпользовательскойнастройки|usersettingid|представлениепользовательскойнастройки|usersettingpresentation|расположение|placement|состояние|state|типзначения|valuetype|оформление|appearance|параметрыредактирования|editparameters|картинка|запрещатьнезаполненныезначения|denyincompletevalues|выражениеупорядочивания|типисточникаданных|datasourcetype|строкасоединения|connectionstring|доступныезначения|availablevalues|включатьвдоступныеполя|includeinavailablefields|доступенсписокзначений|valuelistallowed)$/;
const DC_USE = ['Использование', 'Use', DC_TRUE], DC_NAME = ['Имя', 'Name', DC_STR], DC_TITLE = ['Заголовок', 'Title', DC_STR];
const DC_KINDS = {
  schema: { type: 'СхемаКомпоновкиДанных', props: { sources: ['ИсточникиДанных', 'DataSources', { list: 'sources' }], sets: ['НаборыДанных', 'DataSets', { list: 'sets' }], links: ['СвязиНаборовДанных', 'DataSetLinks', { list: 'links' }],
    calcs: ['ВычисляемыеПоля', 'CalculatedFields', { list: 'calcs' }], totals: ['ПоляИтога', 'TotalFields', { list: 'totals' }], params: ['Параметры', 'Parameters', { list: 'params' }],
    variants: ['ВариантыНастроек', 'SettingVariants', { list: 'variants' }], settings: ['НастройкиПоУмолчанию', 'DefaultSettings', { node: 'settings' }] } },
  source: { type: 'ИсточникДанныхСхемыКомпоновкиДанных', props: { name: DC_NAME } },
  setQuery: { type: 'НаборДанныхЗапросСхемыКомпоновкиДанных', props: { name: DC_NAME, source: ['ИсточникДанных', 'DataSource', DC_STR], query: ['Запрос', 'Query', DC_STR], auto: ['АвтоЗаполнениеДоступныхПолей', 'AutoFillAvailableFields', DC_TRUE], fields: ['Поля', 'Fields', { list: 'fields' }] } },
  setObject: { type: 'НаборДанныхОбъектСхемыКомпоновкиДанных', props: { name: DC_NAME, source: ['ИсточникДанных', 'DataSource', DC_STR], object: ['ИмяОбъекта', 'ObjectName', DC_STR], fields: ['Поля', 'Fields', { list: 'fields' }] } },
  setUnion: { type: 'НаборДанныхОбъединениеСхемыКомпоновкиДанных', props: { name: DC_NAME, sets: ['Элементы', 'Items', { list: 'sets' }], fields: ['Поля', 'Fields', { list: 'fields' }] } },
  field: { type: 'ПолеНабораДанныхСхемыКомпоновкиДанных', props: { field: ['Поле', 'Field', DC_STR], path: ['ПутьКДанным', 'DataPath', DC_STR], title: DC_TITLE } },
  link: { type: 'СвязьНаборовДанныхСхемыКомпоновкиДанных', props: { from: ['НаборДанныхИсточник', 'SourceDataSet', DC_STR], to: ['НаборДанныхПриемник', 'DestinationDataSet', DC_STR], fromExpr: ['ВыражениеИсточник', 'SourceExpression', DC_STR], toExpr: ['ВыражениеПриемник', 'DestinationExpression', DC_STR] } },
  calc: { type: 'ВычисляемоеПолеСхемыКомпоновкиДанных', props: { path: ['ПутьКДанным', 'DataPath', DC_STR], expr: ['Выражение', 'Expression', DC_STR], title: DC_TITLE } },
  total: { type: 'ПолеИтогаСхемыКомпоновкиДанных', props: { path: ['ПутьКДанным', 'DataPath', DC_STR], expr: ['Выражение', 'Expression', DC_STR], groups: ['Группировки', 'Groups', { list: 'texts' }] } },
  param: { type: 'ПараметрСхемыКомпоновкиДанных', props: { name: DC_NAME, title: DC_TITLE, value: ['Значение', 'Value', DC_UNDEF], restricted: ['ОграничениеИспользования', 'UseRestriction', DC_FALSE], expr: ['Выражение', 'Expression', DC_STR], use: ['Использование', 'Use', DC_ENUM('ИспользованиеПараметраКомпоновкиДанных.Авто')] } },
  variant: { type: 'ВариантНастроекСхемыКомпоновкиДанных', props: { name: DC_NAME, title: ['Представление', 'Presentation', DC_STR], settings: ['Настройки', 'Settings', { node: 'settings' }] } },
  settings: { type: 'НастройкиКомпоновкиДанных', props: { selection: ['Выбор', 'Selection', { node: 'selection' }], filter: ['Отбор', 'Filter', { node: 'filter' }], order: ['Порядок', 'Order', { node: 'order' }], structure: ['Структура', 'Structure', { list: 'structure' }],
    data: ['ПараметрыДанных', 'DataParameters', { node: 'data' }], output: ['ПараметрыВывода', 'OutputParameters', { node: 'output' }], look: ['УсловноеОформление', 'ConditionalAppearance', { node: 'look' }] } },
  selection: { type: 'ВыбранныеПоляКомпоновкиДанных', props: { items: ['Элементы', 'Items', { list: 'selection' }] } },
  filter: { type: 'ОтборКомпоновкиДанных', props: { items: ['Элементы', 'Items', { list: 'filter' }] } },
  order: { type: 'ПорядокКомпоновкиДанных', props: { items: ['Элементы', 'Items', { list: 'order' }] } },
  look: { type: 'УсловноеОформлениеКомпоновкиДанных', props: { items: ['Элементы', 'Items', { list: 'look' }] } },
  data: { type: 'ЗначенияПараметровДанныхКомпоновкиДанных', props: { items: ['Элементы', 'Items', { list: 'data' }] } },
  output: { type: 'ЗначенияПараметровВыводаКомпоновкиДанных', props: { items: ['Элементы', 'Items', { list: 'data' }] } },
  groupFields: { type: 'ПоляГруппировкиКомпоновкиДанных', props: { items: ['Элементы', 'Items', { list: 'groupFields' }] } },
  selected: { type: 'ВыбранноеПолеКомпоновкиДанных', props: { use: DC_USE, field: ['Поле', 'Field', DC_UNDEF], title: DC_TITLE } },
  selectedAuto: { type: 'АвтоВыбранноеПолеКомпоновкиДанных', props: { use: DC_USE } },
  selectedGroup: { type: 'ГруппаВыбранныхПолейКомпоновкиДанных', props: { use: DC_USE, title: DC_TITLE, items: ['Элементы', 'Items', { list: 'selection' }] } },
  filterItem: { type: 'ЭлементОтбораКомпоновкиДанных', props: { use: DC_USE, left: ['ЛевоеЗначение', 'LeftValue', DC_UNDEF], op: ['ВидСравнения', 'ComparisonType', DC_ENUM('ВидСравненияКомпоновкиДанных.Равно')], right: ['ПравоеЗначение', 'RightValue', DC_UNDEF], view: ['РежимОтображения', 'ViewMode', DC_ENUM('РежимОтображенияЭлементаНастройкиКомпоновкиДанных.БыстрыйДоступ')], text: ['Представление', 'Presentation', DC_STR] } },
  filterGroup: { type: 'ГруппаЭлементовОтбораКомпоновкиДанных', props: { use: DC_USE, op: ['ТипГруппы', 'GroupType', DC_ENUM('ТипГруппыЭлементовОтбораКомпоновкиДанных.ГруппаИ')], items: ['Элементы', 'Items', { list: 'filter' }] } },
  orderItem: { type: 'ЭлементПорядкаКомпоновкиДанных', props: { use: DC_USE, field: ['Поле', 'Field', { ...DC_ENUM('Поле()'), field: '' }], dir: ['ТипУпорядочивания', 'OrderType', DC_ENUM('НаправлениеСортировкиКомпоновкиДанных.Возр')] } },
  orderAuto: { type: 'АвтоЭлементПорядкаКомпоновкиДанных', props: { use: DC_USE } },
  group: { type: 'ГруппировкаКомпоновкиДанных', props: { use: DC_USE, name: DC_NAME, fields: ['ПоляГруппировки', 'GroupFields', { node: 'groupFields' }], selection: ['Выбор', 'Selection', { node: 'selection' }], filter: ['Отбор', 'Filter', { node: 'filter' }], order: ['Порядок', 'Order', { node: 'order' }],
    structure: ['Структура', 'Structure', { list: 'structure' }], output: ['ПараметрыВывода', 'OutputParameters', { node: 'output' }], look: ['УсловноеОформление', 'ConditionalAppearance', { node: 'look' }] } },
  table: { type: 'ТаблицаКомпоновкиДанных', props: { use: DC_USE, name: DC_NAME, selection: ['Выбор', 'Selection', { node: 'selection' }], rows: ['Строки', 'Rows', { list: 'structure' }], columns: ['Колонки', 'Columns', { list: 'structure' }], output: ['ПараметрыВывода', 'OutputParameters', { node: 'output' }] } },
  chart: { type: 'ДиаграммаКомпоновкиДанных', props: { use: DC_USE, name: DC_NAME, selection: ['Выбор', 'Selection', { node: 'selection' }], series: ['Серии', 'Series', { list: 'structure' }], points: ['Точки', 'Points', { list: 'structure' }], output: ['ПараметрыВывода', 'OutputParameters', { node: 'output' }] } },
  groupField: { type: 'ПолеГруппировкиКомпоновкиДанных', props: { use: DC_USE, field: ['Поле', 'Field', DC_UNDEF], kind: ['ТипГруппировки', 'GroupType', DC_ENUM('ТипГруппировкиКомпоновкиДанных.БезИерархии')], add: ['ТипДополнения', 'AdditionType', DC_ENUM('ТипДополненияПериодаКомпоновкиДанных.БезДополнения')],
    from: ['НачалоПериода', 'BeginOfPeriod', { k: 'date', v: '00010101000000' }], to: ['КонецПериода', 'EndOfPeriod', { k: 'date', v: '00010101000000' }] } },
  groupAuto: { type: 'АвтоПолеГруппировкиКомпоновкиДанных', props: { use: DC_USE } },
  value: { type: 'ЗначениеПараметраНастроекКомпоновкиДанных', props: { use: ['Использование', 'Use', DC_FALSE], param: ['Параметр', 'Parameter', DC_UNDEF], value: ['Значение', 'Value', DC_UNDEF] } },
  lookItem: { type: 'ЭлементУсловногоОформленияКомпоновкиДанных', props: { use: DC_USE, filter: ['Отбор', 'Filter', { node: 'filter' }], fields: ['Поля', 'Fields', { node: 'selection' }], look: ['Оформление', 'Appearance', { node: 'output' }] } },
  user: { type: 'ПользовательскиеНастройкиКомпоновкиДанных', props: { items: ['Элементы', 'Items', { list: 'user' }] } },
};
// Collections: the kinds they hold; one — Добавить() without a type.
const DC_LISTS = {
  sources: { type: 'ИсточникиДанныхСхемыКомпоновкиДанных', one: 'source' }, sets: { type: 'НаборыДанныхСхемыКомпоновкиДанных', kinds: ['setQuery', 'setObject', 'setUnion'] }, fields: { type: 'ПоляНабораДанныхСхемыКомпоновкиДанных', kinds: ['field'], one: 'field' },
  links: { type: 'СвязиНаборовДанныхСхемыКомпоновкиДанных', one: 'link' }, calcs: { type: 'ВычисляемыеПоляСхемыКомпоновкиДанных', one: 'calc' }, totals: { type: 'ПоляИтогаСхемыКомпоновкиДанных', one: 'total' }, params: { type: 'ПараметрыСхемыКомпоновкиДанных', one: 'param' },
  variants: { type: 'ВариантыНастроекКомпоновкиДанных', one: 'variant' }, texts: { type: 'ГруппировкиПоляИтогаСхемыКомпоновкиДанных', texts: true }, structure: { type: 'КоллекцияЭлементовСтруктурыНастроекКомпоновкиДанных', kinds: ['group', 'table', 'chart'], one: 'group' },
  selection: { type: 'КоллекцияВыбранныхПолейКомпоновкиДанных', kinds: ['selected', 'selectedAuto', 'selectedGroup'] }, filter: { type: 'КоллекцияЭлементовОтбораКомпоновкиДанных', kinds: ['filterItem', 'filterGroup'] }, order: { type: 'КоллекцияЭлементовПорядкаКомпоновкиДанных', kinds: ['orderItem', 'orderAuto'] },
  look: { type: 'КоллекцияЭлементовУсловногоОформленияКомпоновкиДанных', one: 'lookItem' }, groupFields: { type: 'КоллекцияПолейГруппировкиКомпоновкиДанных', kinds: ['groupField', 'groupAuto'] }, data: { type: 'КоллекцияЗначенийПараметровКомпоновкиДанных', kinds: [] }, user: { type: 'КоллекцияЭлементовПользовательскихНастроекКомпоновкиДанных', kinds: [] },
};
// box: lost — changed on a branch that may not run, unsure — holds a setting not followed.
function dcNode(kind, up = null, box = up ? up.box : { lost: false, unsure: false }) {
  const n = { kind, up, box, p: {} };
  for (const [key, [, , d]] of Object.entries(DC_KINDS[kind].props)) n.p[key] = d.node ? dcNode(d.node, n, box) : d.list ? { list: d.list, up: n, box, items: [] } : d;
  // A new scheme has one variant, whose settings are those by default.
  if (kind === 'schema') { const v = dcNode('variant', n.p.variants); v.p.settings = n.p.settings; v.p.name = v.p.title = { k: 'unknown', text: 'имя варианта настроек' }; n.p.variants.items.push(v); }
  return n;
}
function dcCopy(x, up, box) {
  if (x.list) { const c = { list: x.list, up, box, items: [] }; c.items = x.items.map((i) => (i.kind ? dcCopy(i, c, box) : i)); return c; }
  const c = { kind: x.kind, up, box, p: {}, ...(x.id ? { id: x.id } : {}) };
  for (const [k, v] of Object.entries(x.p)) c.p[k] = v && (v.kind || v.list) ? dcCopy(v, c, box) : v;
  return c;
}
const dcFresh = (x) => dcCopy(x, null, { lost: x.box.lost, unsure: x.box.unsure });
function dcRec(h, node) {
  if (node.rec) return node.rec;
  const list = !!node.list;
  const r = hostRec(h, list ? DC_LISTS[node.list].type : DC_KINDS[node.kind].type, list ? DC_LIST : DC_NODE, {});
  r.dc = node;
  return (node.rec = r);
}
const dcWrap = (h, x) => (x && (x.kind || x.list) ? dcRec(h, x) : x);
function dcTouch(h, node) { if (h.forked()) node.box.lost = true; }
const dcOpen = (node) => { if (node.box.lost) dcUnknown(); return node; };
const dcProp = (kind, l) => Object.entries(DC_KINDS[kind].props).find(([, [ru, en]]) => ru.toLowerCase() === l || en.toLowerCase() === l);
const dcUp = (node) => { let x = node.up; while (x && x.list) x = x.up; return x; };

const DC_NODE = {
  get: (h, rec, l) => dcTry(() => {
    const n = dcOpen(rec.dc), at = dcProp(n.kind, l);
    if (at) return dcWrap(h, n.p[at[0]]);
    if (l === 'родитель' || l === 'parent') { if (n.up && n.up.up && n.up.up.kind === 'filter') return h.UNDEF; const up = dcUp(n); return up && (n.kind === 'group' || n.kind === 'filterItem') ? dcRec(h, up.kind === 'filter' ? n : up) : null; }
    if (l === 'дополнительныесвойства' || l === 'additionalproperties') return (n.more ||= h.structOf([], false));
    if (n.extra && n.extra.has(l)) return n.extra.get(l);
    if (/^доступныеполя|availablefields$/.test(l)) return dcAvailable(h, n);
    return n.kind === 'selected' && DC_ALIEN.has(l) ? undefined : null;
  }),
  set: (h, rec, l, value, name) => {
    const n = rec.dc, at = dcProp(n.kind, l), v = h.force(value);
    dcTouch(h, n);
    if (!at) {
      if (h.a.strict && DC_ALIEN.has(l)) dcFail(h, `Поле объекта не обнаружено (${name})`);
      (n.extra ||= new Map()).set(l, v);
      if (!DC_SOFT.test(l)) n.box.unsure = true;
      return true;
    }
    const [key, [, , d]] = at;
    if (d.node || d.list) { n.box.unsure = true; return true; }
    if (key === 'field' && n.kind !== 'field') { if (['str', 'num', 'bool', 'date'].includes(v.k)) dcFail(h, 'Несоответствие типов'); if (v.field == null) n.box.unsure = true; }
    else if (d.k === 'bool' && v.k !== 'bool') n.box.unsure = true;
    else if (d.k === 'str' && v.k !== 'str') n.box.unsure = true;
    else if (v.k === 'unknown' || v.k === 'lazy') n.box.unsure = true;
    n.p[key] = v;
    return true;
  },
  // ЗаполнитьЗначенияСвойств.
  fields: (h, rec) => { const n = rec.dc; return [...Object.entries(DC_KINDS[n.kind].props).filter(([, [, , d]]) => !d.node && !d.list).map(([key, [ru]]) => [ru, n.box.lost ? null : n.p[key]]), ...(n.extra || [])]; },
  takes: (h, rec, name, value) => {
    const l = name.toLowerCase(), at = dcProp(rec.dc.kind, l);
    if (at ? at[1][2].node || at[1][2].list : !DC_SOFT.test(l)) return false;
    if (value.k === 'unknown') return null;
    return DC_NODE.set(h, rec, l, value, name);
  },
  spoil: (h, rec) => { rec.dc.box.lost = true; },
  method: (h, rec, l, args) => dcTry(() => {
    const n = dcOpen(rec.dc);
    if (n.kind === 'data' || n.kind === 'output') {
      const find = (x) => { const name = x && x.k === 'enum' && x.field != null ? x.field : hStr(x); if (name == null) dcUnknown(); return n.p.items.items.find((i) => i.p.param.field.toLowerCase() === name.toLowerCase()) || name; };
      if (l === 'найтизначениепараметра' || l === 'findparametervalue') { const at = find(args[0]); return typeof at !== 'string' ? dcRec(h, at) : n.kind === 'output' || !n.full ? null : h.UNDEF; }
      if (l === 'установитьзначениепараметра' || l === 'setparametervalue') {
        let at = find(args[0]);
        dcTouch(h, n);
        if (typeof at === 'string') {
          if (n.full) dcFail(h, 'Параметр с указанным именем не найден');
          const item = dcNode('value', n.p.items);
          item.p.param = dcParameter(at);
          n.p.items.items.push(item);
          at = item;
        }
        at.p.value = h.force(args[1] || h.UNDEF);
        at.p.use = DC_TRUE;
        return h.UNDEF;
      }
    }
    if (l === 'получитьколичествоиспользуемых' || l === 'getusedcount') return null;
    if (n.kind === 'schema') return null;
    return null;
  }),
};
// A property no node of the settings has: only what was seen to fail in 1C counts.
const DC_ALIEN = new Set(['нет']);

const DC_LIST = {
  outOfRange: 'Значение индекса выходит за границы диапазона',
  items: (h, rec) => dcTry(() => dcOpen(rec.dc).items.map((x) => dcWrap(h, x))),
  get: (h, rec, l) => dcTry(() => {
    const list = dcOpen(rec.dc), at = list.items.find((x) => x.kind && x.p.name && x.p.name.k === 'str' && x.p.name.v.toLowerCase() === l);
    if (at) return dcRec(h, at);
    if (l === 'родитель' || l === 'parent') return null;
    if (['sets', 'params', 'variants', 'sources'].includes(list.list) && list.items.every((x) => x.p.name.k === 'str')) dcFail(h, 'Поле объекта не обнаружено (' + (h.hostNode && h.hostNode.name ? h.hostNode.name : l) + ')');
    return null;
  }),
  method: (h, rec, l, args) => {
    const r = dcTry(() => {
      const list = dcOpen(rec.dc), spec = DC_LISTS[list.list], items = list.items;
      const place = (x) => (x && x.k === 'num' ? Math.trunc(x.v) : x && x.dc ? items.indexOf(x.dc) : dcUnknown());
      const make = (x) => {
        if (spec.texts) { if (hStr(x) == null) dcUnknown(); return x; }
        if (!hOk(x)) return dcNode(spec.one || dcUnknown(), list);
        if (x.k !== 'type') dcUnknown();
        const kind = Object.keys(DC_KINDS).find((k) => DC_KINDS[k].type.toLowerCase() === String(x.name).toLowerCase());
        if (kind && spec.kinds && !spec.kinds.includes(kind)) dcFail(h, 'Коллекция не может содержать элементы данного типа');
        return dcNode(kind || dcUnknown(), list);
      };
      const at = (x) => { const i = place(x); if (i < 0 || i >= items.length) dcFail(h, 'Значение индекса выходит за границы диапазона'); return i; };
      switch (l) {
        case 'количество': case 'count': return h.num(items.length);
        case 'получить': case 'get': return dcWrap(h, items[at(args[0])]);
        case 'индекс': case 'indexof': return h.num(place(args[0]));
        case 'найти': case 'find': {
          if (hStr(args[0]) == null || !['sets', 'params', 'variants', 'sources'].includes(list.list)) return null;
          if (items.some((x) => x.p.name.k !== 'str')) dcUnknown();
          const found = items.find((x) => x.p.name.v.toLowerCase() === args[0].v.toLowerCase());
          return found ? dcRec(h, found) : h.UNDEF;
        }
        case 'добавить': case 'add': { dcTouch(h, list); const x = make(args[0]); items.push(x); return x.kind ? dcRec(h, x) : h.UNDEF; }
        case 'вставить': case 'insert': { dcTouch(h, list); const i = place(args[0]); if (i < 0 || i > items.length) dcUnknown(); const x = make(args[1]); items.splice(i, 0, x); return x.kind ? dcRec(h, x) : h.UNDEF; }
        case 'удалить': case 'delete': { dcTouch(h, list); const i = place(args[0]); if (i >= 0 && i < items.length) items.splice(i, 1); return h.UNDEF; }
        case 'очистить': case 'clear': dcTouch(h, list); items.length = 0; return h.UNDEF;
        case 'сдвинуть': case 'move': { dcTouch(h, list); const i = at(args[0]), to = i + (args[1] && args[1].k === 'num' ? args[1].v : dcUnknown()); if (to < 0 || to >= items.length) dcUnknown(); items.splice(to, 0, ...items.splice(i, 1)); return h.UNDEF; }
        default: return null;
      }
    });
    if (r === null && /^(добавить|add|вставить|insert|удалить|delete|сдвинуть|move)$/.test(l)) rec.dc.box.lost = true;
    return r;
  },
};

// ---------- the scheme and the settings in XML ----------
const DC_CMP = { Equal: 'Равно', NotEqual: 'НеРавно', Greater: 'Больше', GreaterOrEqual: 'БольшеИлиРавно', Less: 'Меньше', LessOrEqual: 'МеньшеИлиРавно', InList: 'ВСписке', NotInList: 'НеВСписке', Contains: 'Содержит', NotContains: 'НеСодержит',
  InHierarchy: 'ВИерархии', NotInHierarchy: 'НеВИерархии', InListByHierarchy: 'ВСпискеПоИерархии', NotInListByHierarchy: 'НеВСпискеПоИерархии', Filled: 'Заполнено', NotFilled: 'НеЗаполнено', BeginsWith: 'НачинаетсяС', NotBeginsWith: 'НеНачинаетсяС', Like: 'Подобно', NotLike: 'НеПодобно' };
class DcXml {
  constructor(nodes, root) { this.nodes = nodes; this.root = root; }
  kids(i) { const out = []; for (let j = i + 1; j < this.nodes[i].end; j++) if (this.nodes[j].t === 'start') { out.push(j); j = this.nodes[j].end; } return out; }
  kid(i, name) { return this.kids(i).find((k) => this.nodes[k].local === name); }
  text(i) { if (i === undefined) return ''; let s = ''; for (let j = i + 1; j < this.nodes[i].end; j++) { if (this.nodes[j].t === 'start') { j = this.nodes[j].end; continue; } if (this.nodes[j].value != null) s += this.nodes[j].value; } return s; }
  attr(i, name) { const a = this.nodes[i].attrs.find((x) => x.local === name && x.ns); return a ? a.value : null; }
  type(i) { const t = this.attr(i, 'type'); return t ? t.replace(/^.*:/, '') : ''; }
  // v8:LocalStringType: the Russian text, else the first.
  words(i) {
    if (i === undefined) return DC_STR;
    if (this.type(i) !== 'LocalStringType') return { k: 'str', v: this.text(i) };
    const items = this.kids(i);
    const own = items.find((x) => this.text(this.kid(x, 'lang')) === 'ru') ?? items[0];
    return own === undefined ? DC_STR : { k: 'str', v: this.text(this.kid(own, 'content')) };
  }
  value(h, i) {
    if (i === undefined || this.attr(i, 'nil') === 'true') return DC_UNDEF;
    const t = this.text(i);
    switch (this.type(i)) {
      case 'string': return { k: 'str', v: t };
      case 'decimal': return t.replace(/\D/g, '').length > 15 ? { k: 'unknown', text: t } : { k: 'num', v: Number(t) };
      case 'boolean': return { k: 'bool', v: t === 'true' };
      case 'dateTime': return { k: 'date', v: t.replace(/\D/g, '').slice(0, 14).padEnd(14, '0') };
      case 'Field': return dcField(t);
      case 'Parameter': return dcParameter(t);
      case 'LocalStringType': return this.words(i);
      case 'DesignTimeValue': return /^[\p{L}\d_]+\.[\p{L}\d_]+\.[\p{L}\d_]+$/u.test(t) ? { k: 'mdenum', text: t } : { k: 'unknown', text: t };
      default: return { k: 'unknown', text: 'значение настройки компоновки' };
    }
  }
}
function dcFlag(x, i, name, own) { const k = x.kid(i, name); return k === undefined ? own : x.text(k) === 'true' ? DC_TRUE : DC_FALSE; }
const dcText = (x, i, name) => ({ k: 'str', v: x.text(x.kid(i, name)) });
function dcAdd(list, kind) { const n = dcNode(kind, list); list.items.push(n); return n; }
const DC_XML_OK = /^(name|use|field|orderType|groupType|periodAdditionType|periodAdditionBegin|periodAdditionEnd|left|right|comparisonType|presentation|viewMode|userSettingID|userSettingPresentation|item|groupItems|order|selection|filter|conditionalAppearance|outputParameters|dataParameters|title|lwsTitle|itemsViewMode|itemsUserSettingID|itemsUserSettingPresentation|additionalProperties|state|application|column|row|point|series|placement)$/;
function dcReadSettings(h, x, i, n) {
  for (const k of x.kids(i)) {
    const name = x.nodes[k].local;
    if (!DC_XML_OK.test(name)) { n.box.unsure = true; continue; }
    const items = () => x.kids(k).filter((j) => x.nodes[j].local === 'item');
    if (name === 'selection' && n.p.selection) for (const j of items()) dcReadSelected(h, x, j, n.p.selection.p.items);
    else if (name === 'filter' && n.p.filter) for (const j of items()) dcReadFilter(h, x, j, n.p.filter.p.items);
    else if (name === 'order' && n.p.order) for (const j of items()) {
      if (x.type(j) === 'OrderItemAuto') { dcAdd(n.p.order.p.items, 'orderAuto').p.use = dcFlag(x, j, 'use', DC_TRUE); continue; }
      const o = dcAdd(n.p.order.p.items, 'orderItem');
      Object.assign(o.p, { use: dcFlag(x, j, 'use', DC_TRUE), field: dcField(x.text(x.kid(j, 'field'))), dir: DC_ENUM('НаправлениеСортировкиКомпоновкиДанных.' + (x.text(x.kid(j, 'orderType')) === 'Desc' ? 'Убыв' : 'Возр')) });
    } else if ((name === 'dataParameters' || name === 'outputParameters') && n.p.output) for (const j of items()) {
      const v = dcAdd(n.p[name === 'dataParameters' ? 'data' : 'output'].p.items, 'value');
      Object.assign(v.p, { use: dcFlag(x, j, 'use', DC_TRUE), param: dcParameter(x.text(x.kid(j, 'parameter'))), value: x.value(h, x.kid(j, 'value')) });
      if (name === 'outputParameters' && v.p.value.k === 'unknown') v.p.value = { k: 'enum', text: 'РасположениеИтоговКомпоновкиДанных.' + ({ None: 'Нет', Begin: 'Начало', End: 'Конец', BeginAndEnd: 'НачалоИКонец', Auto: 'Авто' }[x.text(x.kid(j, 'value'))] || '?') };
    } else if (name === 'groupItems' && n.p.fields) for (const j of items()) {
      if (x.type(j) === 'GroupItemAuto') { dcAdd(n.p.fields.p.items, 'groupAuto'); continue; }
      const g = dcAdd(n.p.fields.p.items, 'groupField'), type = x.text(x.kid(j, 'groupType')), add = x.text(x.kid(j, 'periodAdditionType'));
      Object.assign(g.p, { use: dcFlag(x, j, 'use', DC_TRUE), field: dcField(x.text(x.kid(j, 'field'))) });
      if (type && type !== 'Items') g.p.kind = DC_ENUM('ТипГруппировкиКомпоновкиДанных.' + (type === 'Hierarchy' ? 'Иерархия' : 'ТолькоИерархия'));
      if (add && add !== 'None') g.box.unsure = true;
    } else if (name === 'item' && n.p.structure) {
      const type = x.type(k), kind = { StructureItemGroup: 'group', StructureItemTable: 'table', StructureItemChart: 'chart' }[type];
      if (!kind) { n.box.unsure = true; continue; }
      dcReadSettings(h, x, k, dcAdd(n.p.structure, kind));
    } else if (name === 'name' && n.p.name) n.p.name = { k: 'str', v: x.text(k) };
    else if (name === 'use' && n.p.use) n.p.use = x.text(k) === 'true' ? DC_TRUE : DC_FALSE;
    else if (['column', 'row', 'point', 'series'].includes(name)) { const list = n.p[{ column: 'columns', row: 'rows', point: 'points', series: 'series' }[name]]; if (list) dcReadSettings(h, x, k, dcAdd(list, 'group')); }
  }
}
function dcReadSelected(h, x, j, list) {
  const type = x.type(j);
  if (type === 'SelectedItemAuto') { dcAdd(list, 'selectedAuto').p.use = dcFlag(x, j, 'use', DC_TRUE); return; }
  if (type === 'SelectedItemFolder') {
    const g = dcAdd(list, 'selectedGroup');
    g.p.use = dcFlag(x, j, 'use', DC_TRUE);
    for (const k of x.kids(j)) if (x.nodes[k].local === 'item') dcReadSelected(h, x, k, g.p.items);
    return;
  }
  const s = dcAdd(list, 'selected');
  Object.assign(s.p, { use: dcFlag(x, j, 'use', DC_TRUE), field: dcField(x.text(x.kid(j, 'field'))), title: x.words(x.kid(j, 'lwsTitle') ?? x.kid(j, 'title')) });
}
function dcReadFilter(h, x, j, list) {
  if (x.type(j) === 'FilterItemGroup') {
    const g = dcAdd(list, 'filterGroup');
    g.p.use = dcFlag(x, j, 'use', DC_TRUE);
    g.p.op = DC_ENUM('ТипГруппыЭлементовОтбораКомпоновкиДанных.' + ({ OrGroup: 'ГруппаИли', NotGroup: 'ГруппаНе' }[x.text(x.kid(j, 'groupType'))] || 'ГруппаИ'));
    for (const k of x.kids(j)) if (x.nodes[k].local === 'item') dcReadFilter(h, x, k, g.p.items);
    return;
  }
  const f = dcAdd(list, 'filterItem'), rights = x.kids(j).filter((k) => x.nodes[k].local === 'right');
  Object.assign(f.p, { use: dcFlag(x, j, 'use', DC_TRUE), left: x.value(h, x.kid(j, 'left')), op: DC_ENUM('ВидСравненияКомпоновкиДанных.' + (DC_CMP[x.text(x.kid(j, 'comparisonType'))] || 'Равно')),
    right: rights.length > 1 ? h.valueList(rights.map((k) => [x.value(h, k), DC_STR, DC_FALSE])) : x.value(h, rights[0]) });
}
function dcReadSet(h, x, i, list) {
  const kind = { DataSetQuery: 'setQuery', DataSetObject: 'setObject', DataSetUnion: 'setUnion' }[x.type(i)];
  if (!kind) { list.box.unsure = true; return; }
  const n = dcAdd(list, kind);
  n.p.name = dcText(x, i, 'name');
  if (n.p.source) n.p.source = dcText(x, i, 'dataSource');
  if (kind === 'setQuery') { n.p.query = dcText(x, i, 'query'); n.p.auto = dcFlag(x, i, 'autoFillFields', DC_TRUE); }
  if (kind === 'setObject') n.p.object = dcText(x, i, 'objectName');
  for (const k of x.kids(i)) {
    const name = x.nodes[k].local;
    if (name === 'item') dcReadSet(h, x, k, n.p.sets);
    if (name !== 'field' || x.type(k) !== 'DataSetFieldField') { if (name === 'field') n.nestedFields = true; continue; }
    const f = dcAdd(n.p.fields, 'field');
    Object.assign(f.p, { field: dcText(x, k, 'field'), path: dcText(x, k, 'dataPath'), title: x.words(x.kid(k, 'title')) });
  }
}
function dcReadSchema(h, x, i) {
  const s = dcNode('schema');
  s.p.variants.items = [];
  for (const k of x.kids(i)) {
    const name = x.nodes[k].local;
    if (name === 'dataSource') dcAdd(s.p.sources, 'source').p.name = dcText(x, k, 'name');
    else if (name === 'dataSet') dcReadSet(h, x, k, s.p.sets);
    else if (name === 'dataSetLink') { const n = dcAdd(s.p.links, 'link'); Object.assign(n.p, { from: dcText(x, k, 'sourceDataSet'), to: dcText(x, k, 'destinationDataSet'), fromExpr: dcText(x, k, 'sourceExpression'), toExpr: dcText(x, k, 'destinationExpression') }); if (x.kid(k, 'parameter') !== undefined || x.kid(k, 'startExpression') !== undefined) s.box.unsure = true; }
    else if (name === 'calculatedField') Object.assign(dcAdd(s.p.calcs, 'calc').p, { path: dcText(x, k, 'dataPath'), expr: dcText(x, k, 'expression'), title: x.words(x.kid(k, 'title')) });
    else if (name === 'totalField') { const n = dcAdd(s.p.totals, 'total'); Object.assign(n.p, { path: dcText(x, k, 'dataPath'), expr: dcText(x, k, 'expression') }); for (const g of x.kids(k)) if (x.nodes[g].local === 'group') n.p.groups.items.push({ k: 'str', v: x.text(g) }); }
    else if (name === 'parameter') Object.assign(dcAdd(s.p.params, 'param').p, { name: dcText(x, k, 'name'), title: x.words(x.kid(k, 'title')), value: x.value(h, x.kid(k, 'value')), restricted: dcFlag(x, k, 'useRestriction', DC_FALSE), expr: dcText(x, k, 'expression'), use: DC_ENUM('ИспользованиеПараметраКомпоновкиДанных.' + (x.text(x.kid(k, 'use')) === 'Always' ? 'Всегда' : 'Авто')) });
    else if (name === 'settingsVariant') { const n = dcAdd(s.p.variants, 'variant'); n.p.name = dcText(x, k, 'name'); n.p.title = x.words(x.kid(k, 'presentation')); const at = x.kid(k, 'settings'); if (at !== undefined) dcReadSettings(h, x, at, n.p.settings); }
    else if (!/^(template|groupTemplate|totalFieldsTemplate|groupHeaderTemplate|fieldTemplate|defaultSettings)$/.test(name)) s.box.unsure = true;
  }
  if (s.p.variants.items.length) s.p.settings = s.p.variants.items[0].p.settings;
  return s;
}
/** A scheme of a template's text. */
export function dcsOfXml(h, text) {
  const nodes = xmlNodes(String(text).replace(/^\uFEFF/, '')), i = nodes.findIndex((n) => n.t === 'start');
  return i < 0 || nodes[i].local !== 'DataCompositionSchema' ? null : dcRec(h, dcReadSchema(h, new DcXml(nodes, i), i));
}
/** СериализаторXDTO.ПрочитатьXML(Чтение, Тип("СхемаКомпоновкиДанных" | "НастройкиКомпоновкиДанных")). */
export function dcsOfReader(h, reader, type) {
  const st = xmlReaderAt(h, reader), x = st && new DcXml(st.nodes, st.pos);
  let out = null;
  if (x && /^СхемаКомпоновкиДанных$/i.test(type) && x.nodes[st.pos].local === 'DataCompositionSchema') out = dcRec(h, dcReadSchema(h, x, st.pos));
  if (x && /^НастройкиКомпоновкиДанных$/i.test(type) && /^settings$/i.test(x.nodes[st.pos].local)) { const n = dcNode('settings'); dcReadSettings(h, x, st.pos, n); out = dcRec(h, n); }
  if (st) xmlReaderPass(h, reader, st, out);
  return out;
}

// ---------- expressions ----------
const dcNull = (v) => !v || v.k === 'null' || v.k === 'undef';
const dcTrim = (s) => s.replace(/\s+$/, '');
const dcKey = (v) => (v.k === 'num' ? 'n' + (v.d !== undefined ? v.d + ':' + v.s : v.v) : v.k === 'str' ? 's' + dcTrim(v.v).toLowerCase() : v.k === 'date' ? 'd' + v.v : v.k === 'bool' ? 'b' + v.v : v.k === 'mdenum' ? 'r' + v.text.toLowerCase() : dcNull(v) ? '-' : v.k === 'rec' && v.uuid ? 'u' + v.uuid : dcUnknown());
function dcCompare(h, a, b) {
  const rank = { undef: 0, null: 0, bool: 1, num: 2, date: 3, str: 4 };
  if (!(a.k in rank) || !(b.k in rank)) dcUnknown();
  return dcNull(a) && dcNull(b) ? 0 : rank[a.k] !== rank[b.k] ? dcUnknown() : h.compare(a, a.k === 'str' ? { k: 'str', v: b.v } : b);
}
const dcSame = (a, b) => dcKey(a) === dcKey(b);
function dcParse(h, text) {
  const core = h.sdbl();
  if (!core) dcUnknown();
  try {
    const q = core.parseSdbl('ВЫБРАТЬ ' + text.replace(/"(?:[^"]|"")*"|,(?=\s*,)/g, (x) => (x === ',' ? ', NULL' : x)) + ' КАК Ф_').queries;
    const e = q.length === 1 && q[0].fields.length === 1 && !q[0].from ? q[0].fields[0].expression : null;
    return e && typeof e === 'object' && !(q[0].extensions || []).length ? e : dcUnknown();
  } catch (e) { if (e instanceof DcUnknown) throw e; return dcUnknown(); }
}
const dcNames = (e, out = new Set()) => { const walk = (x) => { if (!x || typeof x !== 'object') return; if (Array.isArray(x)) { x.forEach(walk); return; } if (x.type === 'Identifier') out.add(x.name); else if (x.type === 'CompoundIdentifier') out.add(x.parts.join('.')); else for (const [k, v] of Object.entries(x)) if (k !== 'type') walk(v); }; walk(e); return out; };
// The functions of the composition language that are not computed here.
const DC_FUNCTIONS = new Set(('неделя week деньнедели weekday деньгода dayofyear секунда second конецпериода endofperiod текущаядата currentdate представление presentation значение value типзначения valuetype тип type выразить cast число number '
  + 'вычислитьвыражениесгруппировкоймассив evalexpressionwithgrouparray вычислитьвыражениесгруппировкойтаблицазначений evalexpressionwithgroupvaluetable таблицазначений valuetable свернуть groupby получитьчасть getpart упорядочить orderby '
  + 'сгруппироватьмассив каждый every любой any стандартноеотклонениегенеральнойсовокупности stddevpop стандартноеотклонениевыборки stddevsamp дисперсиявыборки varsamp дисперсиягенеральнойсовокупности varpop ковариациягенеральнойсовокупности covarpop ковариациявыборки covarsamp корреляция corr '
  + 'регрессиянаклон regrslope регрессияотрезок regrintercept регрессияколичество regrcount регрессияr2 regrr2 регрессиясреднееx regravgx регрессиясреднееy regravgy регрессияsxx regrsxx регрессияsyy regrsyy регрессияsxy regrsxy место rank классификацияabc classificationabc строканачаласxml '
  + 'уникальныйидентификатор uuid xmlстрока xmlstring датаsql strlen длинастроки stringlength врег upper нрег lower стрнайти strfind стрзаменить strreplace лев left прав right сокрлп trimall сокрл triml сокрп trimr окр round цел int').split(' '));
const DC_PERIOD_WORDS = { 'год': 'y', year: 'y', 'квартал': 'q', quarter: 'q', 'месяц': 'm', month: 'm', 'день': 'd', day: 'd', 'час': 'h', hour: 'h', 'минута': 'mi', minute: 'mi', 'секунда': 's', second: 's' };
const dcDate = (v) => Date.UTC(+v.v.slice(0, 4), +v.v.slice(4, 6) - 1, +v.v.slice(6, 8), +v.v.slice(8, 10), +v.v.slice(10, 12), +v.v.slice(12, 14));
const dcOfDate = (ms) => { const t = new Date(ms); if (!(t.getUTCFullYear() >= 100 && t.getUTCFullYear() < 4000)) dcUnknown(); return { k: 'date', v: t.toISOString().replace(/\D/g, '').slice(0, 14) }; };
function dcCall(h, e, ctx) {
  const name = e.name.toLowerCase(), arg = (i) => (e.args[i] ? dcEval(h, e.args[i], ctx) : dcUnknown());
  const word = (i) => { const x = e.args[i]; const w = x && x.type === 'Identifier' ? x.name : x && x.type === 'Literal' && x.valueType === 'string' ? x.value : x && x.name; return DC_PERIOD_WORDS[String(w || '').toLowerCase()] || dcUnknown(); };
  const date = (i) => { const v = arg(i); return v.k === 'date' ? v : dcUnknown(); };
  switch (name) {
    case 'естьnull': case 'isnull': { const v = arg(0); return dcNull(v) ? arg(1) : v; }
    case 'год': case 'year': return h.num(+date(0).v.slice(0, 4));
    case 'месяц': case 'month': return h.num(+date(0).v.slice(4, 6));
    case 'день': case 'day': return h.num(+date(0).v.slice(6, 8));
    case 'квартал': case 'quarter': return h.num(Math.ceil(+date(0).v.slice(4, 6) / 3));
    case 'час': case 'hour': return h.num(+date(0).v.slice(8, 10));
    case 'минута': case 'minute': return h.num(+date(0).v.slice(10, 12));
    case 'датавремя': case 'datetime': { const n = e.args.map((_, i) => { const v = arg(i); return v.k === 'num' ? v.v : dcUnknown(); }); return dcOfDate(Date.UTC(n[0], n[1] - 1, n[2], n[3] || 0, n[4] || 0, n[5] || 0)); }
    case 'началопериода': case 'beginofperiod': {
      const v = date(0).v, w = word(1);
      const cut = { y: 4, m: 6, d: 8, h: 10, mi: 12, s: 14 }[w];
      return { k: 'date', v: w === 'q' ? v.slice(0, 4) + String(Math.floor((+v.slice(4, 6) - 1) / 3) * 3 + 1).padStart(2, '0') + '01000000' : v.slice(0, cut) + '00000101000000'.slice(cut) };
    }
    case 'добавитькдате': case 'dateadd': {
      const v = date(0), w = word(1), n = arg(2);
      if (n.k !== 'num') dcUnknown();
      const step = { s: 1000, mi: 60000, h: 3600000, d: 86400000 }[w];
      if (step) return dcOfDate(dcDate(v) + n.v * step);
      const t = new Date(dcDate(v)), day = t.getUTCDate(), months = n.v * { m: 1, q: 3, y: 12 }[w];
      if (day > 28) dcUnknown();
      t.setUTCMonth(t.getUTCMonth() + months);
      return dcOfDate(t.getTime());
    }
    case 'разностьдат': case 'datediff': {
      const a = date(0), b = date(1), w = word(2);
      if (w === 'd') return h.num(Math.round((dcDate({ v: b.v.slice(0, 8) + '000000' }) - dcDate({ v: a.v.slice(0, 8) + '000000' })) / 86400000));
      const m = (+b.v.slice(0, 4) - +a.v.slice(0, 4)) * 12 + +b.v.slice(4, 6) - +a.v.slice(4, 6);
      return w === 'm' ? h.num(m) : w === 'y' ? h.num(+b.v.slice(0, 4) - +a.v.slice(0, 4)) : dcUnknown();
    }
    case 'подстрока': case 'substring': { const s = arg(0), a = arg(1), n = arg(2); if (s.k !== 'str' || a.k !== 'num' || n.k !== 'num' || a.v < 1) dcUnknown(); return h.str(s.v.slice(a.v - 1, a.v - 1 + n.v)); }
    case 'формат': case 'format': { const f = arg(1), t = f.k === 'str' ? h.format(arg(0), f.v) : null; return t == null ? dcUnknown() : h.str(t); }
    case 'строка': case 'string': { const t = h.text(arg(0)); return t == null ? dcUnknown() : h.str(t); }
    case 'соединитьстроки': case 'concatstrings': {
      if (!ctx.group || e.args.length !== 1) dcUnknown();
      return h.str(ctx.group.map((r) => { const v = dcEval(h, e.args[0], { ...ctx, row: r, group: null }); return v.k === 'str' ? v.v : dcUnknown(); }).join('\n'));
    }
    case 'массив': case 'array': return ctx.group && e.args.length === 1 ? h.array(ctx.group.map((r) => dcEval(h, e.args[0], { ...ctx, row: r, group: null }))) : dcUnknown();
    case 'вычислить': case 'eval': { const t = arg(0); return e.args.length === 1 && t.k === 'str' ? dcEval(h, dcParse(h, t.v), ctx) : dcUnknown(); }
    case 'вычислитьвыражение': case 'evalexpression': {
      const t = arg(0), g = e.args[2] ? e.args[2] : null;
      const whole = g && g.type === 'Literal' && /^(общийитог|grandtotal)$/i.test(g.value);
      return t.k === 'str' && whole && e.args.length === 3 && ctx.all ? dcEval(h, dcParse(h, t.v), { ...ctx, group: ctx.all }) : dcUnknown();
    }
    default: return DC_FUNCTIONS.has(name) || name.includes('.') ? dcUnknown() : dcFail(h, `Синтаксическая ошибка "${e.name}"`);
  }
}
// ctx: { row, group, all, field(row, path), param(name) }.
function dcEval(h, e, ctx) {
  const N = { k: 'null' };
  const truth = (v) => (v.k === 'bool' ? v.v : dcNull(v) ? null : dcUnknown());
  switch (e.type) {
    case 'Literal': return e.valueType === 'string' ? h.str(String(e.value)) : e.valueType === 'number' ? (/^\d{1,15}(\.\d+)?$/.test(e.raw ?? String(e.value)) ? h.number(String(e.raw ?? e.value)) : dcUnknown()) : e.valueType === 'boolean' ? h.bool(!!e.value) : e.valueType === 'null' ? N : dcUnknown();
    case 'Parameter': return ctx.param(e.name);
    case 'Identifier': case 'CompoundIdentifier': if (ctx.group || !ctx.row) dcUnknown(); return ctx.field(ctx.row, e.name || e.parts.join('.'));
    case 'MemberAccess': return dcUnknown();
    case 'Aggregate': {
      // An aggregate over a record alone is over that record.
      const rows = ctx.group || (ctx.row ? [ctx.row] : dcUnknown());
      if (e.expression.type === 'Identifier' && e.expression.name === '*') dcUnknown();
      let values = rows.map((r) => dcEval(h, e.expression, { ...ctx, row: r, group: null })).filter((v) => !dcNull(v));
      if (e.distinct) { const seen = new Set(); values = values.filter((v) => !seen.has(dcKey(v)) && seen.add(dcKey(v))); }
      if (e.aggregateType === 'Count') return h.num(values.length);
      if (!values.length) return N;
      if (e.aggregateType === 'Sum' || e.aggregateType === 'Avg') {
        const sum = values.reduce((s, v) => (v.k === 'num' ? decOp('+', s, v) : dcUnknown()), h.num(0));
        return e.aggregateType === 'Sum' ? sum : decOp('/', sum, h.num(values.length));
      }
      if (e.aggregateType !== 'Min' && e.aggregateType !== 'Max') dcUnknown();
      return values.reduce((m, v) => ((e.aggregateType === 'Min' ? dcCompare(h, v, m) < 0 : dcCompare(h, v, m) > 0) ? v : m));
    }
    case 'CaseWhen': { for (const c of e.cases) if (truth(dcEval(h, c.when, ctx)) === true) return dcEval(h, c.then, ctx); return e.else ? dcEval(h, e.else, ctx) : N; }
    case 'UnaryOp': {
      const v = dcEval(h, e.operand, ctx);
      if (e.operator === 'NOT') { const t = truth(v); return t === null ? N : h.bool(!t); }
      return dcNull(v) ? N : v.k !== 'num' ? dcUnknown() : e.operator === '-' ? decOp('-', h.num(0), v) : v;
    }
    case 'Between': { const v = dcEval(h, e.expression, ctx), a = dcEval(h, e.from, ctx), b = dcEval(h, e.to, ctx); if ([v, a, b].some(dcNull)) dcUnknown(); const t = dcCompare(h, v, a) >= 0 && dcCompare(h, v, b) <= 0; return h.bool(e.not ? !t : t); }
    case 'In': {
      if (e.inHierarchy || !Array.isArray(e.values)) dcUnknown();
      const v = dcEval(h, e.expression, ctx), list = e.values.flatMap((x) => { const y = dcEval(h, x, ctx); return dcListed(h, y) || [y]; });
      const t = list.some((x) => dcSame(x, v));
      return h.bool(e.not ? !t : t);
    }
    case 'FunctionCall': return dcCall(h, e, ctx);
    case 'BinaryOp': {
      const op = e.operator;
      if (op === 'AND' || op === 'OR') {
        const a = truth(dcEval(h, e.left, ctx));
        if (a !== null && a === (op === 'OR')) return h.bool(a);
        const b = truth(dcEval(h, e.right, ctx));
        return b !== null && b === (op === 'OR') ? h.bool(b) : a === null || b === null ? N : h.bool(op === 'AND');
      }
      const a = dcEval(h, e.left, ctx);
      if (op === 'IS NULL' || op === 'IS NOT NULL') return h.bool(dcNull(a) === (op === 'IS NULL'));
      const b = dcEval(h, e.right, ctx);
      if (dcNull(a) || dcNull(b)) return /^[=<>!]/.test(op) ? dcUnknown() : N;
      switch (op) {
        case '=': return h.bool(dcSame(a, b));
        case '<>': case '!=': return h.bool(!dcSame(a, b));
        case '<': return h.bool(dcCompare(h, a, b) < 0);
        case '>': return h.bool(dcCompare(h, a, b) > 0);
        case '<=': return h.bool(dcCompare(h, a, b) <= 0);
        case '>=': return h.bool(dcCompare(h, a, b) >= 0);
        case '+': case '-': case '*': case '/':
          if (op === '+' && a.k === 'str' && b.k === 'str') return h.str(a.v + b.v);
          if (a.k !== 'num' || b.k !== 'num') dcUnknown();
          return op === '/' && b.v === 0 ? N : decOp(op, a, b) || dcUnknown();
        default: return dcUnknown();
      }
    }
    default: return dcUnknown();
  }
}
const dcListed = (h, v) => (v.k === 'array' ? (v.conds.some(Boolean) ? dcUnknown() : v.items.map((x) => h.force(v.valueList ? x.map.get('значение').value : x))) : null);

// ---------- the composition ----------
const dcUsed = (n) => n.p.use.v !== false;
const dcTail = (v) => String((v && v.text) || '').replace(/^.*\./, '');
// The fields of the scheme, its parameters and the source rows' names.
function dcModel(h, schema, settings) {
  const s = dcOpen(schema).p;
  dcOpen(settings);
  if (schema.box.unsure || settings.box.unsure) dcUnknown();
  const fields = new Map(), sets = [];
  const put = (path, x) => { const l = path.toLowerCase(); fields.set(l, { path, title: '', ...fields.get(l), ...x }); };
  for (const set of s.sets.items) {
    if (set.kind === 'setUnion' || set.nestedFields) dcUnknown();
    const own = { node: set, columns: new Map() };
    if (set.kind === 'setQuery') { own.query = dcQuery(h, set.p.query.v); if (set.p.auto.v) for (const c of own.query.columns) { put(c, { set: own, field: c }); own.columns.set(c.toLowerCase(), c); } }
    for (const f of set.p.fields.items) {
      const path = f.p.path.v || f.p.field.v;
      for (const x of [f.p.path, f.p.field]) if (x.k !== 'str') dcUnknown();
      if (own.query && !own.query.columns.some((c) => c.toLowerCase() === f.p.field.v.toLowerCase())) { if (!own.query.hidden.has(f.p.field.v.toLowerCase())) dcUnknown(); continue; }
      put(path, { set: own, field: f.p.field.v, title: f.p.title.k === 'str' ? f.p.title.v : dcUnknown() });
      own.columns.set(f.p.field.v.toLowerCase(), path);
    }
    sets.push(own);
  }
  for (const c of s.calcs.items) put(c.p.path.v, { expr: dcParse(h, c.p.expr.v), title: c.p.title.v });
  const totals = new Map();
  for (const t of s.totals.items) {
    const l = t.p.path.v.toLowerCase();
    if (!totals.has(l)) totals.set(l, []);
    totals.get(l).push({ expr: dcParse(h, t.p.expr.v), groups: t.p.groups.items.map((g) => g.v.toLowerCase()) });
  }
  const items = new Map(settings.p.data.p.items.items.map((i) => [i.p.param.field.toLowerCase(), i]));
  const params = new Map(s.params.items.map((p) => [p.p.name.v.toLowerCase(), p])), values = new Map();
  // What the parameter is worth: undefined — it is not set.
  const param = (name) => {
    const l = name.toLowerCase();
    if (values.has(l)) return values.get(l);
    const p = params.get(l), own = items.get(l);
    let v;
    if (!p) { if (own) v = dcUsed(own) ? own.p.value : undefined; }
    else if (own && dcUsed(own)) v = own.p.value;
    else if (p.p.restricted.v) v = p.p.expr.v ? dcEval(h, dcParse(h, p.p.expr.v), { param: need }) : p.p.value;
    else if (dcTail(p.p.use) === 'Всегда') v = own ? own.p.value : dcUnknown();
    else if (!own) dcUnknown();
    if (v && (v.k === 'unknown' || v.k === 'lazy')) dcUnknown();
    values.set(l, v);
    return v;
  };
  const need = (name) => { const v = param(name); if (v === undefined) dcFail(h, `Не установлено значение параметра "${name}"`); return v; };
  for (const f of fields.values()) if (f.expr) for (const n of dcParamsOf(f.expr)) need(n);
  for (const t of totals.values()) for (const x of t) for (const n of dcParamsOf(x.expr)) need(n);
  return { fields, sets, totals, param, need, links: s.links.items };
}
const dcParamsOf = (e) => { const out = []; const walk = (x) => { if (!x || typeof x !== 'object') return; if (x.type === 'Parameter') out.push(x.name); else Object.values(x).forEach(walk); }; walk(e); return out; };
// The text of a query with its {…}: the columns of its result, the fields only a filter sees.
function dcQuery(h, text) {
  const core = h.sdbl();
  if (!core) dcUnknown();
  const parts = [], hidden = new Map();
  let out = '', at = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') { const e = text.indexOf('"', i + 1); i = e < 0 ? text.length : e; continue; }
    if (text[i] === '/' && text[i + 1] === '/') { const e = text.indexOf('\n', i); i = e < 0 ? text.length : e; continue; }
    if (text[i] !== '{') continue;
    let depth = 1, j = i + 1;
    while (j < text.length && depth) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
    parts.push({ text: text.slice(at, i) }, { block: text.slice(i + 1, j - 1) });
    at = j; i = j - 1;
  }
  parts.push({ text: text.slice(at) });
  let choice = false;
  for (const p of parts) {
    if (p.text != null) { out += p.text; continue; }
    const b = p.block.trim(), where = /^(ГДЕ|WHERE)\s+([\s\S]*)$/i.exec(b);
    if (/^(ВЫБРАТЬ|SELECT|УПОРЯДОЧИТЬ|ORDER|СГРУППИРОВАТЬ|GROUP|ИТОГИ|TOTALS|ХАРАКТЕРИСТИКИ|CHARACTERISTICS)(?![\p{L}\d_])/iu.test(b)) { choice = true; continue; }
    if (where) {
      p.where = dcSplit(where[2]).map((c) => { const m = /^([\s\S]*?)\s+(?:КАК|AS)\s+([\p{L}_][\p{L}\d_]*)$/iu.exec(c); if (m) hidden.set(m[2].toLowerCase(), m[1]); const plain = !m && /^([\p{L}_][\p{L}\d_]*\.)+([\p{L}_][\p{L}\d_]*)(\.\*)?$/iu.test(c); return { text: m ? null : plain ? null : c }; });
      out += ' ';
      continue;
    }
    p.other = b;
    out += ' ';
  }
  let columns = [];
  let ast = null;
  if (parts.some((p) => p.other != null)) dcUnknown();
  try { ast = core.parseSdbl(out); } catch { dcUnknown(); }
  const last = ast.queries[ast.queries.length - 1];
  if (!last || last.type !== 'Select') dcUnknown();
  if (last.into || last.totals) dcUnknown();
  columns = last.fields.map((f) => { const e = f.expression; return f.alias || (e && e.type === 'Identifier' && e.name !== '*' ? e.name : e && e.type === 'CompoundIdentifier' && e.parts[e.parts.length - 1] !== '*' ? e.parts[e.parts.length - 1] : dcUnknown()); });
  if (new Set(columns.map((c) => c.toLowerCase())).size !== columns.length) dcUnknown();
  const grouped = !!(last.groupBy && last.groupBy.length) || !!last.distinct || (last.unions || []).some((u) => u.unionType !== 'UnionAll') || JSON.stringify(last.fields).includes('"Aggregate"');
  return { parts, columns, hidden, choice, lossy: grouped };
}
// The list of a {ГДЕ …}: split by the commas outside brackets.
function dcSplit(text) { const out = []; let depth = 0, from = 0; for (let i = 0; i < text.length; i++) { const c = text[i]; if (c === '"') { i = text.indexOf('"', i + 1); if (i < 0) break; } else if (c === '(' || c === '{') depth++; else if (c === ')' || c === '}') depth--; else if (c === ',' && !depth) { out.push(text.slice(from, i)); from = i + 1; } } out.push(text.slice(from)); return out.map((x) => x.trim()).filter(Boolean); }

// Where the condition of a filter goes: a test of a row, null values as 1C counts them.
function dcFilterTest(h, items, value, mode = 'ГруппаИ') {
  const tests = items.filter(dcUsed).map((f) => {
    if (f.kind === 'filterGroup') return dcFilterTest(h, f.p.items.items, value, dcTail(f.p.op));
    const op = dcTail(f.p.op), side = (x) => (x && x.k === 'enum' && x.field != null ? (x.dcsParam ? dcUnknown() : (row) => value(row, x.field)) : () => x);
    if (!f.p.left || f.p.left.field == null) dcUnknown();
    const left = side(f.p.left), right = side(h.force(f.p.right));
    const wide = (v) => (v.k === 'str' ? dcTrim(v.v).toLowerCase() : dcUnknown());
    const list = (v) => dcListed(h, v) || (dcNull(v) ? [] : [v]);
    const filled = (v) => (dcNull(v) ? false : v.k === 'str' ? v.v.trim() !== '' : v.k === 'num' ? v.v !== 0 : v.k === 'date' ? v.v !== '00010101000000' : v.k === 'mdenum' ? !/\.(ПустаяСсылка|EmptyRef)$/i.test(v.text) : v.k === 'bool' ? true : dcUnknown());
    const order = (t) => (row) => { const a = left(row), b = right(row); if (dcNull(a) || dcNull(b)) dcUnknown(); return t(dcCompare(h, a, b)); };
    switch (op) {
      case 'Равно': return (row) => dcSame(left(row), right(row));
      case 'НеРавно': return (row) => !dcSame(left(row), right(row));
      case 'Больше': return order((c) => c > 0);
      case 'БольшеИлиРавно': return order((c) => c >= 0);
      case 'Меньше': return order((c) => c < 0);
      case 'МеньшеИлиРавно': return order((c) => c <= 0);
      case 'ВСписке': return (row) => { const v = left(row); return list(right(row)).some((x) => dcSame(x, v)); };
      case 'НеВСписке': return (row) => { const v = left(row); return !list(right(row)).some((x) => dcSame(x, v)); };
      case 'Содержит': return (row) => wide(left(row)).includes(wide(right(row)));
      case 'НеСодержит': return (row) => !wide(left(row)).includes(wide(right(row)));
      case 'НачинаетсяС': return (row) => wide(left(row)).startsWith(wide(right(row)));
      case 'НеНачинаетсяС': return (row) => !wide(left(row)).startsWith(wide(right(row)));
      case 'Заполнено': return (row) => filled(left(row));
      case 'НеЗаполнено': return (row) => !filled(left(row));
      default: return dcUnknown();
    }
  });
  if (mode === 'ГруппаИли') return (row) => !tests.length || tests.some((t) => t(row));
  if (mode === 'ГруппаНе') return (row) => !tests.length || !tests.every((t) => t(row));
  return (row) => tests.every((t) => t(row));
}
const dcFilterFields = (items) => items.filter(dcUsed).flatMap((f) => (f.kind === 'filterGroup' ? dcFilterFields(f.p.items.items) : [f.p.left, f.p.right].filter((x) => x && x.k === 'enum' && x.field != null).map((x) => x.field)));

// The plan of the output: what each element of the structure shows. Its errors are those of КомпоновщикМакета.
function dcPlan(h, schema, settings) {
  const m = dcModel(h, schema, settings);
  const known = (path) => m.fields.has(path.toLowerCase());
  // An attribute of a field (Контрагент.ИНН) is read of its value.
  const exists = (path) => { if (known(path)) return true; if (/^(системныеполя|systemfields|параметрыданных|dataparameters)\./i.test(path)) dcUnknown(); if (!path.includes('.')) { if (m.sets.some((s) => s.query && s.query.choice)) dcUnknown(); return false; } const head = path.split('.')[0]; if (known(head)) dcUnknown(); return false; };
  const checkFilter = (items, hidden) => { for (const f of dcFilterFields(items)) if (!(hidden && m.sets.some((s) => s.query && s.query.hidden.has(f.toLowerCase()))) && !exists(f)) dcFail(h, `Поле не найдено "${f}"`); };
  checkFilter(settings.p.filter.p.items.items, true);
  const resource = (l) => m.totals.has(l);
  const expandSelected = (list, up) => list.filter(dcUsed).flatMap((i) => {
    if (i.kind === 'selectedAuto') return up;
    if (i.kind === 'selectedGroup') return dcUnknown();
    if (i.p.field.field == null) return dcUnknown();
    return exists(i.p.field.field) ? [{ l: i.p.field.field.toLowerCase(), title: i.p.title.v }] : [];
  });
  const expandOrder = (list, up) => list.filter(dcUsed).flatMap((i) => (i.kind === 'orderAuto' ? [{ auto: true, items: up }] : exists(i.p.field.field) ? [{ l: i.p.field.field.toLowerCase(), desc: dcTail(i.p.dir) === 'Убыв' }] : []));
  // A group with no order of its own takes the one above it, without the order by its fields.
  const given = (list) => list.flatMap((s) => (s.auto ? given(s.items) : [s]));
  const outputOf = (n, name) => { const i = n.p.output.p.items.items.find((x) => x.p.param.field.toLowerCase() === name.toLowerCase()); return i && dcUsed(i) ? i.p.value : null; };
  const build = (list, above, selected, order) => list.filter(dcUsed).map((n) => {
    if (n.kind !== 'group') dcFail(h, 'Не поддерживается вывод таблиц и диаграмм в универсальную коллекцию значений');
    const own = n.p.fields.p.items.items.filter(dcUsed);
    const auto = own.some((g) => g.kind === 'groupAuto');
    if (auto && own.length > 1) dcUnknown();
    const by = auto ? [] : own.map((g) => {
      if (dcTail(g.p.kind) !== 'БезИерархии' && dcTail(g.p.kind) !== 'Элементы') dcUnknown();
      if (dcTail(g.p.add) !== 'БезДополнения' || g.p.field.field == null) dcUnknown();
      if (!exists(g.p.field.field)) dcFail(h, `Поле не найдено "${g.p.field.field}"`);
      return g.p.field.field.toLowerCase();
    });
    const detail = !by.length, all = [...above, ...by];
    // Авто with nothing chosen above: the fields of the group.
    const alone = !selected.length && n.p.selection.p.items.items.some((i) => dcUsed(i) && i.kind === 'selectedAuto');
    if (alone && (detail || above.length)) dcUnknown();
    const chosen = expandSelected(n.p.selection.p.items.items, alone ? by.map((l) => ({ l, title: '' })) : selected), sort = n.p.order.p.items.items.length ? expandOrder(n.p.order.p.items.items, order) : given(order);
    const shown = [], seen = new Set();
    for (const c of chosen) if (!seen.has(c.l) && (detail || all.includes(c.l) || resource(c.l))) { seen.add(c.l); shown.push(c); }
    const free = shown.filter((c) => !resource(c.l) && !all.includes(c.l));
    const filter = n.p.filter.p.items.items;
    checkFilter(filter, false);
    if (above.length && filter.some(dcUsed)) dcUnknown();
    const top = outputOf(n, 'КоличествоЗаписей') || null;
    if (top && top.k !== 'num') dcUnknown();
    // Records under a group with nothing of their own to show are one record of it.
    const el = { by, all, above, shown, sort, filter, detail: detail && !(above.length && !free.length), whole: detail && !!above.length && !free.length, limit: top ? top.v : null };
    el.children = build(n.p.structure.items, all, chosen, sort);
    if (detail && el.children.length) dcUnknown();
    return el;
  });
  const roots = build(settings.p.structure.items, [], expandSelected(settings.p.selection.p.items.items, []), expandOrder(settings.p.order.p.items.items, []));
  const place = dcTail(outputOf(settings, 'ВертикальноеРасположениеОбщихИтогов') || DC_ENUM('.Авто'));
  // The type of a new column: undefined — none, null — not known.
  const typeOf = (l) => {
    const over = (list) => list.some((el) => ((!el.detail && el.shown.some((c) => c.l === l)) || over(el.children)));
    const f = m.fields.get(l), number = ['Null', 'Число'];
    if (resource(l) && over(roots)) {
      const own = m.totals.get(l);
      if (own.length > 1) return null;
      if (own[0].groups.length) return resourceShown(l, own[0]) ? null : ['Null'];
      const e = own[0].expr;
      if (e.type === 'Aggregate') return ['Sum', 'Count', 'Avg'].includes(e.aggregateType) ? number : undefined;
      return e.type === 'Identifier' ? undefined : null;
    }
    return !f.expr ? undefined : f.expr.type === 'BinaryOp' && ['-', '*', '/'].includes(f.expr.operator) ? number : null;
  };
  const resourceShown = (l, t) => { const at = (list) => list.some((el) => (el.shown.some((c) => c.l === l) && el.by.some((g) => t.groups.includes(g))) || at(el.children)); return at(roots); };
  // The columns: the fields in the order they come, the resources after them.
  const columns = [];
  const walk = (list, res) => { for (const el of list) { for (const c of el.shown) if (resource(c.l) === res && !columns.some((x) => x.l === c.l)) columns.push({ l: c.l, name: m.fields.get(c.l).path.replace(/\./g, ''), title: c.title || m.fields.get(c.l).title, types: typeOf(c.l) }); walk(el.children, res); } };
  walk(roots, false); walk(roots, true);
  const used = new Set();
  const need = (l, name = l) => { if (l === '*') dcFail(h, 'Синтаксическая ошибка'); if (used.has(l)) return; used.add(l); if (!exists(name)) dcFail(h, `Поле не найдено "${name}"`); const f = m.fields.get(l); if (f && f.expr) for (const x of dcNames(f.expr)) need(x.toLowerCase(), x); };
  const read = (list) => { for (const el of list) { for (const l of [...el.by, ...el.shown.map((c) => c.l)]) { need(l); if (resource(l)) for (const t of m.totals.get(l)) for (const x of dcNames(t.expr)) need(x.toLowerCase(), x); } read(el.children); } };
  read(roots);
  const blank = (list) => list.some((el) => !el.shown.length || blank(el.children));
  if (columns.length && blank(roots)) dcUnknown();
  return { m, roots, place, columns, settings, used, resource };
}

function dcRows(h, plan, external) {
  const { m, settings } = plan;
  const filter = settings.p.filter.p.items.items;
  const loaded = m.sets.map((set) => {
    if (!set.query) {
      const t = external.get(set.node.p.object.v.toLowerCase());
      if (!t || t.k !== 'array' || !(t.valueTable || t.tabular) || t.rowsUnknown || t.conds.some(Boolean)) dcUnknown();
      return { set, rows: t.items.map((r) => new Map([...set.columns].map(([c, path]) => { const f = r.map.get(c); const v = f ? h.force(f.value) : h.UNDEF; if (v.k === 'unknown') dcUnknown(); return [path.toLowerCase(), v]; }))) };
    }
    const q = set.query;
    const hiddenUsed = dcFilterFields(filter).filter((f) => !m.fields.has(f.toLowerCase()) && q.hidden.has(f.toLowerCase()));
    if (q.lossy) {
      // Fields not used leave the query's own grouping: only totals of the same sort stay what they are.
      const dropped = [...set.columns.values()].filter((p) => !plan.used.has(p.toLowerCase()));
      const steady = (el) => !el.detail && el.shown.every((c) => !plan.resource(c.l) || m.totals.get(c.l).every((t) => t.expr.type === 'Aggregate' && t.expr.aggregateType === 'Sum' && !t.expr.distinct)) && el.children.every(steady);
      if (dropped.length && (!plan.roots.every(steady) || dcFilterFields(filter).length)) dcUnknown();
    }
    let text = '';
    for (const p of q.parts) {
      if (p.text != null) { text += p.text; continue; }
      if (!p.where) continue;
      const terms = p.where.filter((c) => c.text && dcTextParams(c.text).every((n) => m.param(n) !== undefined)).map((c) => '(' + c.text + ')');
      if (hiddenUsed.length) dcHidden(filter, hiddenUsed, q.hidden, terms);
      // The condition joins the ГДЕ before it, when there is one.
      if (terms.length) text += (/(^|\s)(ГДЕ|WHERE)\s(?![\s\S]*(^|\s)(ВЫБРАТЬ|SELECT|СГРУППИРОВАТЬ|GROUP)\s)/i.test(text) ? ' И ' : ' ГДЕ ') + terms.join(' И ');
    }
    const params = dcTextParams(text).map((n) => { const v = n.startsWith('ф_') ? n : m.param(n); if (v === undefined) dcUnknown(); return [n, typeof v === 'string' ? h.force(plan.hiddenValues.get(n)) : v]; });
    const r = h.runQuery(h.str(text), h.structOf(params.map(([n, v]) => [h.str(n), v]), false));
    if (!r || r.k !== 'rec' || !r.result) dcUnknown();
    return { set, rows: r.result.map((row) => new Map([...set.columns].map(([c, path]) => [path.toLowerCase(), row.get(c) ?? dcUnknown()]))) };
  });
  function dcHidden(items, names, hidden, terms) {
    plan.hiddenValues ||= new Map();
    for (const f of items.filter(dcUsed)) {
      if (f.kind === 'filterGroup') { if (dcFilterFields([f]).some((x) => names.includes(x))) dcUnknown(); continue; }
      if (f.p.left.field == null || !names.includes(f.p.left.field)) continue;
      const op = { 'Равно': '=', 'НеРавно': '<>', 'Больше': '>', 'БольшеИлиРавно': '>=', 'Меньше': '<', 'МеньшеИлиРавно': '<=', 'ВСписке': 'В' }[dcTail(f.p.op)];
      if (!op) dcUnknown();
      const key = 'ф_' + (plan.hiddenValues.size + 1);
      plan.hiddenValues.set(key, f.p.right);
      terms.push('((' + hidden.get(f.p.left.field.toLowerCase()) + ') ' + (op === 'В' ? 'В (&' + key + ')' : op + ' &' + key) + ')');
    }
  }
  // The sets linked: each record of the source with those of the destination, or alone.
  let rows = loaded.length ? loaded[0].rows : [];
  const done = new Set(loaded.length ? [m.sets[0].node.p.name.v.toLowerCase()] : []);
  const needed = loaded.slice(1).filter((x) => [...x.set.columns.values()].some((p) => plan.used.has(p.toLowerCase()) || dcFilterFields(filter).some((f) => f.toLowerCase() === p.toLowerCase())));
  for (const x of needed) {
    const links = m.links.filter((l) => l.p.to.v.toLowerCase() === x.set.node.p.name.v.toLowerCase());
    if (!links.length || links.some((l) => !done.has(l.p.from.v.toLowerCase()) || l.p.from.v !== links[0].p.from.v)) dcUnknown();
    const pairs = links.map((l) => [dcParse(h, l.p.fromExpr.v), dcParse(h, l.p.toExpr.v)]);
    const ctx = { field: (r, n) => r.get(n.toLowerCase()) ?? dcUnknown(), param: m.need };
    const shared = [...x.set.columns.values()].map((p) => p.toLowerCase());
    rows = rows.flatMap((r) => {
      const found = x.rows.filter((y) => pairs.every(([a, b]) => { const u = dcEval(h, a, { ...ctx, row: r }), v = dcEval(h, b, { ...ctx, row: y }); return !dcNull(u) && !dcNull(v) && dcSame(u, v); }));
      return found.length ? found.map((y) => new Map([...y, ...r])) : [new Map([...shared.map((p) => [p, { k: 'null' }]), ...r])];
    });
    done.add(x.set.node.p.name.v.toLowerCase());
  }
  return rows;
}
const dcTextParams = (text) => [...new Set([...text.replace(/"(?:[^"]|"")*"|\/\/[^\n]*/g, ' ').matchAll(/&([\p{L}_][\p{L}\d_]*)/gu)].map((m) => m[1]))];

// The records of the output: { cells: Map(field -> value), children }.
function dcCompose(h, plan, external) {
  const { m } = plan;
  if (!plan.columns.length) return [];
  const rows = dcRows(h, plan, external);
  const field = (row, name) => {
    const l = name.toLowerCase();
    if (row.has(l)) return row.get(l);
    const f = m.fields.get(l);
    if (!f || !f.expr) return dcUnknown();
    row.set(l, null);
    const v = dcEval(h, f.expr, { row, field: (r, n) => field(r, n) || dcUnknown(), param: m.need });
    row.set(l, v);
    return v;
  };
  const ctx = { field, param: m.need };
  const settingsFilter = plan.settings.p.filter.p.items.items;
  const seen = (items) => items.filter((f) => f.kind === 'filterGroup' || !dcFilterFields([f]).some((x) => !m.fields.has(x.toLowerCase())));
  const all = rows.filter(dcFilterTest(h, seen(settingsFilter), field));
  // A resource over records: by the last of its expressions meant for this place.
  const total = (l, list, el) => {
    const own = m.totals.get(l), fits = own.filter((t) => t.groups.length && el && t.groups.some((g) => el.all.includes(g)));
    const t = fits[0] || own.find((x) => !x.groups.length);
    if (!t) return h.UNDEF;
    if (el && t.groups.length && !t.groups.some((g) => el.by.includes(g))) dcUnknown();
    // A field with no aggregate function: its last value.
    if (/Identifier$/.test(t.expr.type)) return list.length ? field(list[list.length - 1], t.expr.name || t.expr.parts.join('.')) : { k: 'null' };
    return dcEval(h, t.expr, { ...ctx, group: list, all });
  };
  const sorted = (nodes, el) => {
    const keys = [];
    let plain = false;
    const can = (l) => (el.detail ? true : el.all.includes(l) || plan.resource(l));
    const flat = (list) => list.flatMap((s) => (s.auto ? flat(s.items) : can(s.l) ? [s] : []));
    for (const s of el.sort) {
      if (!s.auto) { if (can(s.l)) keys.push(s); continue; }
      const own = flat(s.items);
      if (own.length) keys.push(...own); else if (el.by.length) { keys.push(...el.by.map((l) => ({ l, desc: false }))); plain = true; }
    }
    if (!keys.length || nodes.length < 2) return nodes;
    const read = new Map(nodes.map((n) => [n, keys.map((k) => (el.detail ? field(n.rows[0], k.l) : plan.resource(k.l) ? total(k.l, n.rows, el) : field(n.rows[0], k.l)))]));
    const out = nodes.map((n, i) => ({ n, i })).sort((a, b) => {
      const x = read.get(a.n), y = read.get(b.n);
      for (let j = 0; j < keys.length; j++) { const c = dcCompare(h, x[j], y[j]); if (c) return keys[j].desc ? -c : c; }
      return a.i - b.i;
    }).map((x) => x.n);
    return plain ? out : out;
  };
  const cells = (el, list, record) => new Map(el.shown.map((c) => [c.l, record ? field(list[0], c.l) : plan.resource(c.l) ? total(c.l, list, el) : field(list[0], c.l)])
    .concat(plan.columns.filter((c) => el.all.includes(c.l) && !el.shown.some((x) => x.l === c.l)).map((c) => [c.l, field(list[0], c.l)])));
  const output = (el, list) => {
    let nodes;
    if (el.whole) nodes = list.length ? [{ rows: list }] : [];
    else if (el.detail) nodes = list.map((r) => ({ rows: [r] }));
    else {
      const parts = new Map();
      for (const r of list) { const k = el.by.map((l) => dcKey(field(r, l))).join('\u0001'); if (!parts.has(k)) parts.set(k, []); parts.get(k).push(r); }
      nodes = [...parts.values()].map((x) => ({ rows: x }));
    }
    nodes = sorted(nodes, el);
    if (el.having) nodes = nodes.filter((n) => el.having(n.rows, el));
    const kept = nodes.flatMap((n) => n.rows);
    if (el.limit != null) nodes = nodes.slice(0, el.limit);
    return { kept, records: nodes.map((n) => ({ cells: cells(el, n.rows, el.detail), children: el.children.flatMap((c) => output(c, n.rows).records) })) };
  };
  const result = [];
  for (const el of plan.roots) {
    // The group's own filter: by its totals for a resource, by the records for a field.
    const items = el.filter.filter(dcUsed), byTotal = items.filter((f) => dcFilterFields([f]).some((x) => plan.resource(x.toLowerCase())));
    if (byTotal.some((f) => dcFilterFields([f]).some((x) => !plan.resource(x.toLowerCase())))) dcUnknown();
    const list = all.filter(dcFilterTest(h, items.filter((f) => !byTotal.includes(f)), field));
    if (byTotal.length) { if (el.detail) dcUnknown(); const t = dcFilterTest(h, byTotal, (x, name) => total(name.toLowerCase(), x, el)); el.having = (x) => t(x); }
    const { records, kept } = output(el, list);
    const sums = el.shown.filter((c) => plan.resource(c.l));
    const whole = sums.length ? [{ cells: new Map(sums.map((c) => [c.l, kept.length ? total(c.l, kept, null) : m.totals.get(c.l).some((t) => !t.groups.length) ? { k: 'null' } : h.UNDEF])), children: [], total: true }] : [];
    if (sums.length && !['Авто', 'Конец', 'Начало', 'НачалоИКонец', 'Нет'].includes(plan.place)) dcUnknown();
    if (/^Начало/.test(plan.place)) result.push(...whole);
    result.push(...records);
    if (/^(Авто|Конец|НачалоИКонец)$/.test(plan.place)) result.push(...whole);
  }
  return result;
}

// ---------- the objects of the composition ----------
function dcAvailable(h, n) {
  const composer = n.composer && n.composer.dcScheme;
  const model = composer ? dcTry(() => dcModel(h, composer, dcComposerSettings(h, composer, n))) : null;
  return Object.assign(hostRec(h, 'ДоступныеПоляКомпоновкиДанных', DC_AVAILABLE, {}), { model });
}
const DC_AVAILABLE = {
  method(h, rec, l, args) {
    if (l !== 'найтиполе' && l !== 'findfield') return null;
    const name = args[0] && args[0].field != null ? args[0].field : hStr(args[0]);
    if (!rec.model || name == null || name.includes('.')) return null;
    const f = rec.model.fields.get(name.toLowerCase());
    if (!f) return rec.model.sets.some((s) => s.query && s.query.choice) || /^(системныеполя|параметрыданных|systemfields|dataparameters)$/i.test(name) ? null : h.UNDEF;
    return Object.assign(hostRec(h, 'ДоступноеПолеОтбораКомпоновкиДанных', { get: (h2, r, k) => (k === 'поле' || k === 'field' ? dcField(f.path) : (k === 'заголовок' || k === 'title') && f.title ? h2.str(f.title) : null) }, {}), {});
  },
};
// The parameters of the scheme among the settings' own: a composer adds those the settings lack.
function dcComposerSettings(h, schema, n) {
  const items = n.p.data.p.items.items, order = [];
  for (const p of schema.p.params.items) {
    const l = p.p.name.v.toLowerCase();
    let own = items.find((i) => i.p.param.field.toLowerCase() === l);
    if (!own) { own = dcNode('value', n.p.data.p.items); own.p.param = dcParameter(p.p.name.v); own.p.value = p.p.value; }
    order.push(own);
  }
  n.p.data.p.items.items = order;
  n.p.data.full = true;
  return n;
}
const dcSettingsOf = (h, rec) => rec.settings;
const DC_COMPOSER = {
  get: (h, rec, l) => dcTry(() => {
    if (l === 'настройки' || l === 'settings') return dcRec(h, rec.settings);
    if (l === 'пользовательскиенастройки' || l === 'usersettings') return dcRec(h, rec.user);
    if (l === 'фиксированныенастройки' || l === 'fixedsettings') return dcRec(h, rec.fixed);
    return null;
  }),
  method(h, rec, l, args) {
    const fill = (from) => {
      // The settings loaded are a new object: one taken before stays as it was.
      const was = rec.settings;
      dcTouch(h, was);
      if (!from || was.box.lost) { was.box.lost = true; return; }
      rec.settings = dcFresh(from);
      rec.settings.composer = was.composer;
      if (rec.settings.composer.dcScheme) dcComposerSettings(h, rec.settings.composer.dcScheme, rec.settings);
    };
    switch (l) {
      case 'инициализировать': case 'initialize': {
        const x = args[0], scheme = x && x.dcScheme;
        rec.settings.composer = { dcScheme: scheme || null };
        if (scheme) dcComposerSettings(h, scheme, rec.settings);
        return h.UNDEF;
      }
      case 'загрузитьнастройки': case 'loadsettings': fill(args[0] && args[0].dc && args[0].dc.kind === 'settings' ? args[0].dc : null); return h.UNDEF;
      case 'загрузитьфиксированныенастройки': case 'loadfixedsettings': rec.settings.box.unsure = true; return h.UNDEF;
      case 'загрузитьпользовательскиенастройки': case 'loadusersettings': { const u = args[0] && args[0].dc; if (!u || u.kind !== 'user' || u.box.unsure || u.box.lost) rec.settings.box.unsure = true; return h.UNDEF; }
      case 'восстановить': case 'refresh': return h.UNDEF;
      case 'получитьнастройки': case 'getsettings': return dcTry(() => {
        dcOpen(rec.settings);
        const f = rec.fixed.p;
        if (rec.fixed.box.lost || rec.fixed.box.unsure || [f.filter, f.order, f.selection, f.data, f.output].some((n) => n.p.items.items.length) || f.structure.items.length) dcUnknown();
        const copy = dcFresh(rec.settings);
        copy.p.data.full = rec.settings.p.data.full;
        copy.composer = rec.settings.composer;
        return dcRec(h, copy);
      });
      case 'получитьисточникдоступныхнастроек': case 'getavailablesettingssource': return rec.settings.composer.dcScheme ? dcSource(h, rec.settings.composer.dcScheme) : null;
      default: return null;
    }
  },
};
const dcSource = (h, scheme) => Object.assign(hostRec(h, 'ИсточникДоступныхНастроекКомпоновкиДанных', {}, {}), { dcScheme: scheme });
// КомпоновщикМакетаКомпоновкиДанных.
const DC_TEMPLATER = {
  method(h, rec, l, args) {
    if (l !== 'выполнить' && l !== 'execute') return null;
    const scheme = args[0] && args[0].dc, settings = args[1] && args[1].dc;
    const type = args[4];
    const layout = hostRec(h, 'МакетКомпоновкиДанных', { get: (h2, r, k) => (k === 'значенияпараметров' ? null : null), method: () => null }, {});
    const values = type && type.k === 'type' && /^ГенераторМакетаКомпоновкиДанныхДляКоллекцииЗначений$|^DataCompositionValueCollectionTemplateGenerator$/i.test(type.name);
    layout.values = !!values;
    layout.sheet = !hOk(type) || (type.k === 'type' && /^(ГенераторМакетаКомпоновкиДанных|DataCompositionTemplateGenerator)$/i.test(type.name));
    if (scheme && scheme.kind === 'schema' && settings && settings.kind === 'settings') {
      layout.sets = dcTry(() => dcOpen(scheme).p.sets.items.filter((s) => s.kind === 'setObject').map((s) => s.p.object.v));
      // The settings and the scheme are taken as they are now.
      if (values) layout.plan = dcTry(() => { dcOpen(scheme); dcOpen(settings); return dcPlan(h, dcFresh(scheme), dcFresh(settings)); });
    }
    return layout;
  },
};
const DC_PROCESSOR = {
  method(h, rec, l, args) {
    if (l === 'инициализировать' || l === 'initialize') {
      rec.layout = args[0] && args[0].layout !== undefined ? args[0] : args[0] && args[0].values !== undefined ? args[0] : null;
      rec.external = new Map();
      rec.step = 0;
      const x = args[1];
      if (hOk(x)) { if (x.k === 'struct' && !x.open) for (const [k, f] of x.map) rec.external.set(k, h.force(f.value)); else rec.external = null; }
      if (rec.layout && rec.layout.sets && rec.external) for (const name of rec.layout.sets) if (!rec.external.has(name.toLowerCase())) dcFail(h, `Не найден внешний набор данных "${name}"`);
      if (hOk(args[2])) rec.details = args[2];
      return h.UNDEF;
    }
    if (l === 'сбросить' || l === 'reset') { rec.step = 0; return h.UNDEF; }
    if (l === 'следующий' || l === 'next') {
      if (h.forked()) return null;
      if (rec.step++) return h.UNDEF;
      return Object.assign(hostRec(h, 'ЭлементРезультатаКомпоновкиДанных', { get: () => null }, {}), { processor: rec });
    }
    return null;
  },
};
// The result of a processor put into a collection of values.
const DC_TO_VALUES = {
  method(h, rec, l, args) {
    const put = (p) => {
      const t = rec.to, plan = p && p.layout ? p.layout.plan : null;
      if (p && p.layout && !p.layout.values && p.layout.sheet) dcFail(h, 'Неизвестный тип макета');
      const records = plan && p.external ? dcTry(() => dcCompose(h, plan, p.external)) : null;
      if (!t) return null;
      if (!records || h.forked()) { h.loseTable(t); return t; }
      h.fillTable(t, plan.columns, records);
      return t;
    };
    switch (l) {
      case 'установитьобъект': case 'setobject': rec.to = args[0] && (args[0].k === 'array' || args[0].isTree) ? args[0] : null; return h.UNDEF;
      case 'вывести': case 'output': { const p = args[0] && args[0].layout !== undefined ? args[0] : null; return p && p.step++ ? rec.to || null : put(p); }
      case 'начатьвывод': case 'beginoutput': return h.UNDEF;
      case 'закончитьвывод': case 'endoutput': return rec.to || h.UNDEF;
      case 'вывестиэлемент': case 'outputitem': put(args[0] && args[0].processor); return h.UNDEF;
      default: return null;
    }
  },
};
const DC_TO_SHEET = {
  method(h, rec, l, args) {
    switch (l) {
      case 'установитьдокумент': case 'setdocument': rec.to = args[0] || null; return h.UNDEF;
      case 'вывести': case 'output': if (rec.to) h.loseSheet(rec.to); return rec.to || null;
      case 'начатьвывод': case 'beginoutput': return h.UNDEF;
      case 'закончитьвывод': case 'endoutput': case 'вывестиэлемент': case 'outputitem': if (rec.to) h.loseSheet(rec.to); return l === 'вывестиэлемент' || l === 'outputitem' ? h.UNDEF : rec.to || null;
      default: return null;
    }
  },
};
/** Новый <объект компоновки>; undefined — not one of them. */
export function dcsNew(h, l, args) {
  switch (l) {
    case 'схемакомпоновкиданных': case 'datacompositionschema': return dcRec(h, dcNode('schema'));
    case 'настройкикомпоновкиданных': case 'datacompositionsettings': return dcRec(h, dcNode('settings'));
    case 'параметркомпоновкиданных': case 'datacompositionparameter': return hStr(args[0]) == null ? null : dcParameter(args[0].v);
    case 'источникдоступныхнастроеккомпоновкиданных': case 'datacompositionavailablesettingssource': {
      const x = args[0], at = hStr(x) != null ? h.tempValue(x.v) : x;
      return Object.assign(dcSource(h, at && at.dc && at.dc.kind === 'schema' ? at.dc : null), {});
    }
    case 'компоновщикнастроеккомпоновкиданных': case 'datacompositionsettingscomposer': {
      const r = hostRec(h, 'КомпоновщикНастроекКомпоновкиДанных', DC_COMPOSER, {});
      Object.assign(r, { settings: dcNode('settings'), fixed: dcNode('settings'), user: dcNode('user') });
      r.settings.composer = { dcScheme: null };
      return r;
    }
    case 'компоновщикмакетакомпоновкиданных': case 'datacompositiontemplatecomposer': return hostRec(h, 'КомпоновщикМакетаКомпоновкиДанных', DC_TEMPLATER, {});
    case 'процессоркомпоновкиданных': case 'datacompositionprocessor': return Object.assign(hostRec(h, 'ПроцессорКомпоновкиДанных', DC_PROCESSOR, {}), { layout: null });
    case 'процессорвыводарезультатакомпоновкиданныхвколлекциюзначений': case 'datacompositionresultvaluecollectionoutputprocessor': return hostRec(h, 'ПроцессорВыводаРезультатаКомпоновкиДанныхВКоллекциюЗначений', DC_TO_VALUES, {});
    case 'процессорвыводарезультатакомпоновкиданныхвтабличныйдокумент': case 'datacompositionresultspreadsheetdocumentoutputprocessor': return hostRec(h, 'ПроцессорВыводаРезультатаКомпоновкиДанныхВТабличныйДокумент', DC_TO_SHEET, {});
    case 'данныерасшифровкикомпоновкиданных': case 'datacompositiondetailsdata': return hostRec(h, 'ДанныеРасшифровкиКомпоновкиДанных', { get: () => null, method: () => null }, {});
    default: return undefined;
  }
}
