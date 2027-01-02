// Objects of the base over the tables given (mocks.tables), as a run of the code meets them:
//   Ссылка.Реквизит, Ссылка.ПолучитьОбъект()   the row of the reference and the rows of its tabular sections;
//   Объект.Записать(Режим)                      the handlers of its module (with the extensions' ones) in the order of
//                                               1C, the posting included; the tables hold what is written, so the
//                                               queries of the handlers see it; a refusal puts the tables back;
//   Объект.Движения.X, СоздатьНаборЗаписей()    sets of records with their module;
//   СоздатьМенеджерЗаписи()                     Прочитать, Выбран, Записать, Удалить by the dimensions.
// Only a run with tables works so: a check and an analysis of a form keep their own ways. What the tables do not
// hold is asked for. The subscriptions to events run after the handlers of the module; the numbers are counted by the tables.
// A record of such an object has db: { kind, coll, dir, name, ref }; a set is an array with set.

import { isEnglish, russianAttribute } from './bsl-names.mjs';
import { hostRec, hOk } from './bsl-host.mjs';
import { COLLECTIONS } from './config-index.mjs';
import { commonApplies } from './object-meta.mjs';
import { refId, canonRef, refSpelling, mockKey, mockValue, refTypeOf } from './mocks.mjs';
import { mockTables, ofTable, tableKey, toTable } from './query-run.mjs';
import { mdByFullName, mdFindFull, mdChildren, mdFullName, mdProperty } from './metadata.mjs';
import { newMoment } from './bsl-host-objects.mjs';
import { toolMember, toolMethod, toolOwns } from './bsl-tool-objects.mjs';
import { needHolds, needValue } from './mock-needs.mjs';

const DB_KINDS = { документы: ['Документ', 'Документы', 'Documents'], справочники: ['Справочник', 'Справочники', 'Catalogs'],
  планывидовхарактеристик: ['ПланВидовХарактеристик', 'ПланыВидовХарактеристик', 'ChartsOfCharacteristicTypes'], планысчетов: ['ПланСчетов', 'ПланыСчетов', 'ChartsOfAccounts'],
  планывидоврасчета: ['ПланВидовРасчета', 'ПланыВидовРасчета', 'ChartsOfCalculationTypes'], планыобмена: ['ПланОбмена', 'ПланыОбмена', 'ExchangePlans'],
  бизнеспроцессы: ['БизнесПроцесс', 'БизнесПроцессы', 'BusinessProcesses'], задачи: ['Задача', 'Задачи', 'Tasks'] };
const DB_EMPTY = /\.(ПустаяСсылка|EmptyRef)(\(\))?$/i;
const DB_TRUE = { k: 'bool', v: true }, DB_FALSE = { k: 'bool', v: false }, DB_UNDEF = { k: 'undef' };
const DB_REGISTERS = { InformationRegisters: 'РегистрСведений', AccumulationRegisters: 'РегистрНакопления', AccountingRegisters: 'РегистрБухгалтерии', CalculationRegisters: 'РегистрРасчета' };
const dbWord = (v) => (v && (v.k === 'enum' || v.k === 'mdenum') ? v.text.replace(/^.*\./, '').toLowerCase() : '');
const dbIs = (v, l) => v.k === 'bool' ? v.v === (l === 'истина') : false;

export const dbOn = (an) => !!an.strict && !!an.mocks.tables;
export const dbTables = (an) => (an.mockTableSet ||= dbOrdered(an, mockTables(an.mocks.tables, (v) => mockValue(v))));
// The columns in the order of the fields in the configuration: ВЫБРАТЬ * goes by it, not by the order of the data.
const DB_FIRST = ['ссылка', 'версияданных', 'пометкаудаления', 'номер', 'дата', 'проведен', 'номерстроки', 'владелец', 'родитель', 'этогруппа', 'код', 'наименование'];
// ХранилищеОбщихНастроек and the others of the platform: what the code saves is read back, the rest is taken as never saved.
const DB_SETTINGS = /^(хранилище(общихнастроек|системныхнастроек|вариантовотчетов|пользовательскихнастроекотчетов|настроекданныхформ|пользовательскихнастроекдинамическихсписков)|(common|system|formdata)settingsstorage|reportsvariantsstorage|reportsusersettingsstorage|dynamiclistsusersettingsstorage)$/;
const DB_SETTINGS_HOST = {
  method: (h, rec, l, args) => {
    const an = rec.of.an, text = (v) => { const x = v && an.force(v); return !x || x.k === 'undef' ? '' : x.k === 'str' ? x.v : null; };
    const [object, key] = [text(args[0]), text(args[1])];
    if (object === null || key === null || an.cond.length) return null;
    // The user left out is the one of the session; a name given is that user's, an empty one is nobody's (checked in 1C 8.3.27).
    const me = text(an.dataValue('ИмяПользователя')), user = (i) => { if (!args[i] || an.force(args[i]).k === 'undef') return ''; const u = text(args[i]); return u === null ? null : u === '' ? '\u0002' : u === me ? '' : u; }, at = (u) => rec.of.name + '\u0001' + object + '\u0001' + key + '\u0001' + u;
    const all = (an.dbSettingsKept ||= new Map());
    if (l === 'загрузить' || l === 'load') {
      const u = user(3);
      if (u === null) return null;
      if (all.has(at(u))) return an.copyValue(all.get(at(u)));
      an.action('assumed', rec.of.name + ': настройки «' + [object, key].filter(Boolean).join(' / ') + '» нет в данных, считается не сохранённой');
      return DB_UNDEF;
    }
    if (l === 'сохранить' || l === 'save') { const u = user(4); if (u === null) return null; all.set(at(u), an.copyValue(an.force(args[2] || DB_UNDEF))); return DB_UNDEF; }
    if (l === 'удалить' || l === 'delete') { const u = user(2); if (u === null) return null; if (key) all.delete(at(u)); else for (const k of [...all.keys()]) if (k.startsWith(rec.of.name + '\u0001' + object + '\u0001') && k.endsWith('\u0001' + u)) all.delete(k); return DB_UNDEF; }
    return undefined;
  },
};
export function dbSettings(an, l, name) {
  if (!an.mocks.emptyTables || !DB_SETTINGS.test(l)) return undefined;
  const rec = hostRec(an.hostSide(), 'СтандартноеХранилищеНастроекМенеджер', DB_SETTINGS_HOST, {});
  rec.of = { an, name };
  return rec;
}
// The row of a reference; the rows are indexed until their number changes.
const DB_REF_ROWS = new WeakMap();
function dbRefRow(rows, ref) {
  const at = (r) => { const x = r.get('ссылка'); return x && x.k === 'mdenum' ? canonRef(x.text) : null; }, key = canonRef(ref.text);
  let known = DB_REF_ROWS.get(rows);
  if (!known || known.size !== rows.length) { known = { size: rows.length, map: new Map(rows.map((r) => [at(r), r])) }; DB_REF_ROWS.set(rows, known); }
  const r = known.map.get(key);
  return r && at(r) === key ? r : rows.find((x) => at(x) === key) || null;
}
const DB_SHOWN_TYPES = { Catalogs: 'Catalog', Documents: 'Document', ChartsOfCharacteristicTypes: 'ChartOfCharacteristicTypes', ChartsOfAccounts: 'ChartOfAccounts', ChartsOfCalculationTypes: 'ChartOfCalculationTypes',
  ExchangePlans: 'ExchangePlan', BusinessProcesses: 'BusinessProcess', Tasks: 'Task' };
/** What the platform writes for a reference or an object of the data (1C 8.5.4): the manager's ОбработкаПолученияПолейПредставления
 *  names the fields, ОбработкаПолученияПредставления makes the text, the subscriptions after them; what they leave to the platform is
 *  the description or the code by DefaultPresentation («<>» while it is empty), for a document and a business process the
 *  title, the number and the date. row: { get(field) }, the data's own when not given; null: not known. */
export function dbShown(an, ref, row, given = false) {
  const parts = refSpelling(ref.text).split('.'), dir = COLLECTIONS[(parts[0] || '').toLowerCase()], type = DB_SHOWN_TYPES[dir], depth = an.presenting || 0;
  if (!type || parts.length !== 3) return null;
  if (!given && /^(ПустаяСсылка|EmptyRef)(\(\))?$/i.test(parts[2])) return '';
  if (depth > 3) return null;
  if (!row) {
    const table = dbTables(an).get(canonRef(parts.slice(0, 2).join('.')));
    row = table && dbRefRow(table.rows, ref);
  }
  if (!row) { const at = dbRefParts(ref.text); if (at) dbRowAsk(an, dbTable(an, at.kind + '.' + at.name), at.kind, at.name, ref); return null; }
  const xml = an.index.source.read('', dir + '/' + parts[1] + '.xml') || '', numbered = dir === 'Documents' || dir === 'BusinessProcesses';
  const main = (/<DefaultPresentation>(\w+)</.exec(xml) || [])[1], field = main === 'AsCode' ? 'Код' : main === 'AsNumber' ? 'Номер' : 'Наименование';
  const module = an.index.managerModule(parts[0], parts[1]), has = (m, event) => (module && module.get(m)) || dbSubscribed(an, type + 'Manager', parts[1], event).length;
  const fields = has('обработкаполученияполейпредставления', 'PresentationFieldsGetProcessing'), text = has('обработкаполученияпредставления', 'PresentationGetProcessing');
  const at = (l) => { const v = row.get(l); return v ? an.force(v) : null; };
  if (fields || text) {
    const conds = an.cond.splice(0), what = { module, self: { k: 'manager', coll: parts[0], name: parts[1] }, type: type + 'Manager', name: parts[1] };
    an.presenting = depth + 1;
    try {
      const names = an.arrayOf([]), data = an.emptyStruct(), own = numbered ? ['Номер', 'Дата'] : [field], standard = dbCell(DB_TRUE), put = (n, v) => data.map.set(n.toLowerCase(), { name: n, value: v });
      if (fields) dbEvent(an, what, 'PresentationFieldsGetProcessing', 'ОбработкаПолученияПолейПредставления', [names, standard], null, null);
      const asked = names.items.map((x) => an.force(x));
      if (asked.some((n) => n.k !== 'str')) return null;
      for (const n of new Set([...(dbYes(an, standard.value) ? ['Ссылка', ...own] : []), ...asked.map((n) => n.v.trim())])) {
        const [head, ...rest] = n.split('.');
        let v = head.toLowerCase() === 'ссылка' ? ref : at(head.toLowerCase());
        for (const x of rest) v = v && an.force(an.getMember(v, x, x.toLowerCase(), null));
        put(n, v || DB_UNDEF);
      }
      if (text) {
        const shown = dbCell({ k: 'str', v: '' }), usual = dbCell(DB_TRUE);
        dbEvent(an, what, 'PresentationGetProcessing', 'ОбработкаПолученияПредставления', [data, shown, usual], null, null);
        const on = an.force(usual.value), v = an.force(shown.value);
        if (on.k !== 'bool') return null;
        if (!on.v) return v.k === 'str' ? v.v : v.k === 'undef' ? '' : an.stringOf(v);
      }
    } catch (e) { return null; } finally { an.presenting = depth; an.cond.length = 0; an.cond.push(...conds); }
  }
  if (numbered) return an.documentText(dir, parts[1], at('номер'), at('дата'), given);
  const v = at(field.toLowerCase());
  return !v ? null : v.k === 'str' ? v.v.trimEnd() || '<>' : v.k === 'num' ? an.stringOf(v) : null;
}
/** The value of a field the export has and the rows of the data do not (the base is of an older version): its empty one. */
export function dbAbsent(an, table, field) {
  if (!an.mocks.emptyTables) return undefined;
  const [kind, name, part] = String(table).split('.'), l = field.toLowerCase(), same = (x) => x.name.toLowerCase() === l;
  if (!name || dbPartial(an, part ? [kind, name, part].join('.') : kind + '.' + name, field)) return undefined;
  const dir = Object.keys(DB_REGISTERS).find((d) => DB_REGISTERS[d].toLowerCase() === kind.toLowerCase());
  let v;
  if (dir) v = dbFieldEmpty(an, dbFields(an, dir, name).find((f) => same(f) && f.dimension !== undefined));
  else {
    const md = mdByFullName(kind + '.' + name), meta = md && an.index.objectMeta(md.path[0], md.path[1]), own = meta && part && meta.tabular.find((t) => t.name.toLowerCase() === part.toLowerCase());
    const f = meta && (part ? own && own.attributes : meta.attributes)?.find((x) => same(x) && !x.standard);
    v = f && (f.types.length === 1 ? dbEmpty(an, f.types[0]) : DB_UNDEF);
  }
  if (v) an.action('assumed', 'Поле ' + [kind, name, part].filter(Boolean).join('.') + '.' + field + ': нет в данных, считается незаполненным');
  return v || undefined;
}
/** The columns of a table no data are given for: ВЫБРАТЬ * of it has them (in ОБЪЕДИНИТЬ their number matters). */
export function dbColumns(an, [kind, name, part]) {
  try {
    const dir = Object.keys(DB_REGISTERS).find((d) => DB_REGISTERS[d].toLowerCase() === kind.toLowerCase());
    if (dir) return part ? [] : dbFields(an, dir, name).map((f) => f.name);
    const md = mdByFullName(kind + '.' + name), meta = md && an.index.objectMeta(md.path[0], md.path[1]);
    if (!meta) return [];
    if (part) { const own = meta.tabular.find((t) => t.name.toLowerCase() === part.toLowerCase()); return own ? ['Ссылка', 'НомерСтроки', ...own.attributes.map((a) => a.name)] : []; }
    const std = (mdChildren(an.index.source, { k: 'md', path: [...md.path, 'СтандартныеРеквизиты'] }) || []).map((x) => x.path[3]);
    return [...new Set(['Ссылка', 'ВерсияДанных', ...std, ...meta.attributes.map((a) => a.name)])];
  } catch { return []; }
}
// The standard attributes the data write in English (Ref, Description), unless the object has ones of its own so named.
function dbRussian(table, names) {
  const own = new Set(names.map((n) => n.toLowerCase())), has = new Set(table.columns.map((c) => c.toLowerCase()));
  for (const [i, c] of table.columns.entries()) {
    const l = c.toLowerCase(), ru = isEnglish(l) && !own.has(l) && russianAttribute(l), to = ru && ru.toLowerCase();
    if (!ru || has.has(to)) continue;
    table.columns[i] = ru;
    for (const row of table.rows) if (row.has(l)) { row.set(to, row.get(l)); row.delete(l); }
  }
}
function dbOrdered(an, tables) {
  for (const [key, table] of tables) {
    const [kind, name, part] = key.split('.'), dir = Object.keys(DB_REGISTERS).find((d) => DB_REGISTERS[d].toLowerCase() === kind.toLowerCase());
    let names = [];
    try {
      if (dir) names = part ? [] : dbFields(an, dir, name).map((f) => f.name);
      else {
        const md = mdByFullName(kind + '.' + name), meta = md && an.index.objectMeta(md.path[0], md.path[1]);
        const list = meta && (part ? (meta.tabular.find((t) => t.name.toLowerCase() === part.toLowerCase()) || {}).attributes : meta.attributes);
        if (list) names = [...DB_FIRST, ...list.map((a) => a.name)];
      }
    } catch { names = []; }
    if (!names.length) { const fields = an.tableMeta(key); if (fields) dbRussian(table, fields.map((f) => f.name)); continue; }
    dbRussian(table, names);
    const at = new Map(names.map((n, i) => [n.toLowerCase(), i])), rank = (c) => at.get(c.toLowerCase()) ?? names.length;
    table.columns.sort((a, b) => rank(a) - rank(b));
  }
  return tables;
}
const dbTable = (an, name) => dbTables(an).get(canonRef(name)) || null;
// A table the run needs and the data do not hold: asked as a query asks.
const dbAsk = (an, kind, name) => { (an.queryGaps ||= new Map()).set(kind + ':' + name.toLowerCase(), { kind, name }); return { k: 'unknown', text: name }; };
// What is read of a table here, told to the one who fills the data from a base (mock-needs.mjs): [[field, value], …].
const dbNeed = (an, name, by, op = 'in') => {
  if (!an.needs && !an.mocks.partial) return;
  const conds = by.map(([f, v]) => [f, needValue(v && an.force(v))]).filter(([, v]) => v).map(([f, v]) => ({ f, op, v: [v] }));
  if (an.needs) { if (conds.length || !by.length) an.needs.rows(name, conds); return; }
  // Without a base: rows read for a query by its fields alone do not answer one who takes them whole.
  const rows = an.mocks.partial.has(tableKey(name)) ? (dbTable(an, name) || { rows: [] }).rows.filter((r) => needHolds(r, conds)) : [];
  if (rows.length && dbWhole(an, name).some((f) => dbPartial(an, name, f) && rows.some((r) => !r.has(f)))) dbAsk(an, 'table', name);
};
// The fields of the rows a base holds, lower case.
const dbWhole = (an, name) => {
  const [kind, own] = String(name).split('.'), dir = Object.keys(DB_REGISTERS).find((d) => DB_REGISTERS[d].toLowerCase() === kind.toLowerCase());
  if (dir) return dbFields(an, dir, own).map((f) => f.name.toLowerCase());
  const md = mdByFullName(kind + '.' + own), meta = md && an.index.objectMeta(md.path[0], md.path[1]);
  return meta ? meta.attributes.filter((a) => !a.standard).map((a) => a.name.toLowerCase()) : [];
};
/** Whether a field a row has not is one not read from the base: of the table only some fields were. */
export const dbPartial = (an, table, field) => { const read = an.mocks.partial && an.mocks.partial.get(tableKey(table)); return !!read && !read.has(field.toLowerCase()); };
const dbSame = (a, b) => !!a && !!b && a.k === 'mdenum' && b.k === 'mdenum' && canonRef(a.text) === canonRef(b.text);

// 'Документ.Заказ.<id>' -> { kind, coll, dir, name }; null: not a reference to an object kept here.
function dbRefParts(text) {
  const own = String(text).split('.');
  if (own.length !== 3) return null;
  const k = DB_KINDS[canonRef(text).split('.')[0]];
  return k ? { kind: k[0], coll: k[1], dir: k[2], name: own[1] } : null;
}
// The place of a reference among the rows is kept: a report asks for the attributes of every one of them.
const dbPlaces = new WeakMap();
const dbRowOf = (table, ref) => {
  if (!ref || ref.k !== 'mdenum') return null;
  const key = canonRef(ref.text), known = dbPlaces.get(table.rows), hit = known && table.rows[known.get(key)];
  if (hit && dbSame(hit.get('ссылка'), ref)) return hit;
  const at = table.rows.findIndex((r) => dbSame(r.get('ссылка'), ref));
  if (at > 50) { const all = new Map(); table.rows.forEach((r, i) => { const v = r.get('ссылка'), k = v && v.k === 'mdenum' ? canonRef(v.text) : null; if (k !== null && !all.has(k)) all.set(k, i); }); dbPlaces.set(table.rows, all); }
  return at < 0 ? null : table.rows[at];
};

// A reference whose row the tables do not hold: named among the questions, or the result is unknown with no word why.
function dbRowAsk(an, table, kind, name, ref) {
  if (an.needs) an.needs.object(ref.text);
  const id = /[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.exec(ref.text);
  if (table && id) dbAsk(an, 'row', kind + '.' + name + ' ' + id[0]);
}
// A reference to what this run deleted.
export const dbGone = (an, ref) => (!!an.dbDeleted && an.dbDeleted.has(canonRef(ref.text))) || (!!an.mocks.gone && an.mocks.gone.has(canonRef(ref.text)));
/** An attribute of a reference by the tables; undefined: not known here. */
export function dbReference(an, ref, l) {
  const at = dbRefParts(ref.text);
  if (!at) return undefined;
  if (l === 'ссылка' || l === 'ref') return ref;
  if (DB_EMPTY.test(ref.text) || dbGone(an, ref)) return dbDefault(an, at, l);
  const table = dbTable(an, at.kind + '.' + at.name), row = table && dbRowOf(table, ref);
  if (row && row.has(l)) return row.get(l);
  if (!row) dbRowAsk(an, table, at.kind, at.name, ref); else if (an.needs && dbPartial(an, at.kind + '.' + at.name, l)) an.needs.object(ref.text);
  const meta = an.index.objectMeta ? an.index.objectMeta(at.dir, at.name) : null, part = meta && meta.tabular.find((t) => t.name.toLowerCase() === l);
  return row && part ? dbSection(an, at, part, ref) : undefined;
}

// The value an attribute of a new object starts with.
function dbDefault(an, at, l) {
  const meta = an.index.objectMeta ? an.index.objectMeta(at.dir, at.name) : null, a = meta && meta.attributes.find((x) => x.name.toLowerCase() === l);
  if (!a) return undefined;
  if (l === 'ссылка') return { k: 'mdenum', text: at.coll + '.' + at.name + '.ПустаяСсылка' };
  return a.types.length === 1 ? dbEmpty(an, a.types[0]) : DB_UNDEF;
}
// An empty reference is one of its type, not Неопределено.
function dbEmpty(an, type) {
  const m = /^cfg:(\w+)Ref\.(.+)$/.exec(type || '');
  return m && DB_REF_COLL[m[1]] ? { k: 'mdenum', text: DB_REF_COLL[m[1]] + '.' + m[2] + '.ПустаяСсылка' } : an.emptyOf(type);
}
const DB_REF_COLL = { Catalog: 'Справочники', Document: 'Документы', Enum: 'Перечисления', ChartOfAccounts: 'ПланыСчетов', ChartOfCharacteristicTypes: 'ПланыВидовХарактеристик',
  ChartOfCalculationTypes: 'ПланыВидовРасчета', ExchangePlan: 'ПланыОбмена', BusinessProcess: 'БизнесПроцессы', Task: 'Задачи' };

const DB_FINDERS = { этотузел: '', thisnode: '', найтипокоду: 'код', findbycode: 'код', найтипонаименованию: 'наименование', findbydescription: 'наименование', найтипореквизиту: '', findbyattribute: '', найтипономеру: 'номер', findbynumber: 'номер' };
export const dbFinder = (l) => Object.hasOwn(DB_FINDERS, l);
/** Справочники.X.НайтиПоКоду(), НайтиПоНаименованию(), НайтиПоРеквизиту(), Документы.X.НайтиПоНомеру(): the reference of a
 *  row of the data, the empty one when there is none; undefined — not known (checked in 1C 8.3.27: a name not exact is a
 *  beginning, letter case and trailing blanks do not count, an empty name searched exactly finds nothing). */
export function dbFind(an, obj, l, given, node) {
  const type = refTypeOf(obj.coll + '.' + obj.name + '.X'), title = type && type.replace('Ссылка.', '.'), by = DB_FINDERS[l], args = [...given];
  if (!title) return undefined;
  if (l === 'этотузел' || l === 'thisnode') dbNeed(an, title, [['ЭтотУзел', DB_TRUE]]);
  const table = dbTable(an, title) || an.assumedTable(title);
  if (!table) return undefined;
  // ПланыОбмена.X.ЭтотУзел(): the row of the data marked so.
  if (l === 'этотузел' || l === 'thisnode') { const own = table.rows.find((r) => { const x = r.get('этотузел'), v = x && an.force(x); return v && v.k === 'bool' && v.v; }); return own ? own.get('ссылка') : undefined; }
  let field = by;
  if (!field) {
    const name = args.shift();
    if (!name || name.k !== 'str') return undefined;
    field = name.v.trim().toLowerCase();
    const kind = DB_KINDS[obj.coll.toLowerCase()], meta = kind && an.index.objectMeta(kind[2], obj.name);
    if (!meta) return undefined;
    if (/^(код|code|наименование|description)$/.test(field) || !meta.attributes.some((a) => a.name.toLowerCase() === field)) an.contextFail('НайтиПоРеквизиту', 'Неверно указан реквизит', node);
  }
  let value = args.shift();
  const none = (v) => !v || v.omitted || v.k === 'undef';
  if (!value || !DB_FIND_KNOWN.has(value.k)) return undefined;
  if (by && (value.k === 'num' || value.k === 'undef')) value = { k: 'str', v: value.k === 'num' ? String(value.v) : '' };
  const low = (v) => (v.k === 'num' ? String(v.v) : String(v.v)).trimEnd().toLowerCase(), mark = by === 'код' || by === 'наименование' ? args.shift() : null;
  if (!none(mark) && mark.k !== 'bool') return undefined;
  const flag = !none(mark) && mark.v === true;
  if (by === 'код' && flag) return undefined;
  const same = (x) => {
    if (!x) return false;
    if (!by) return value.k === 'str' && x.k === 'str' ? low(x) === low(value) : an.valuesEqual(x, value) === true;
    if (x.k !== 'str' && x.k !== 'num') return false;
    return by === 'наименование' && !flag ? low(x).startsWith(low(value)) : low(value) !== '' && low(x) === low(value);
  };
  if (!(value.k === 'str' && !value.v.trim())) dbNeed(an, title, [[field === 'code' ? 'Код' : field === 'description' ? 'Наименование' : field, value]], by === 'наименование' && !flag ? 'pre' : 'in');
  let rows = table.rows.filter((r) => same(r.get(field) && an.force(r.get(field))));
  if (by === 'номер') {
    const text = an.index.source.read('', 'Documents/' + obj.name + '.xml') || '', period = (/<NumberPeriodicity>\s*(\w+)/.exec(text) || [])[1] || 'Nonperiodical', date = args.shift();
    if (period !== 'Nonperiodical') {
      if (none(date) || date.k !== 'date') return undefined;
      const part = (d) => (period === 'Year' ? d.v.slice(0, 4) : period === 'Quarter' ? d.v.slice(0, 4) + Math.ceil(Number(d.v.slice(4, 6)) / 3) : period === 'Month' ? d.v.slice(0, 6) : d.v.slice(0, 8));
      rows = rows.filter((r) => { const d = r.get('дата'); return d && d.k === 'date' && part(d) === part(date); });
    }
  } else for (const name of ['родитель', 'владелец']) { const v = args.shift(); if (!none(v)) rows = rows.filter((r) => dbSame(r.get(name), v)); }
  if (rows.length > 1) an.action('assumed', title + ': подходят несколько, взят первый из данных', node);
  return rows.length ? rows[0].get('ссылка') : { k: 'mdenum', text: obj.coll + '.' + obj.name + '.ПустаяСсылка' };
}
const DB_FIND_KNOWN = new Set(['str', 'num', 'undef', 'date', 'bool', 'mdenum']);

function dbSection(an, at, part, ref) {
  const name = at.kind + '.' + at.name + '.' + part.name;
  dbNeed(an, name, [['Ссылка', ref]]);
  const table = dbTable(an, name) || an.assumedTable(name);
  if (!table) return dbAsk(an, 'table', name);
  const arr = an.sectionOf(at.kind + 'ТабличнаяЧасть.' + at.name + '.' + part.name, part.attributes);
  const has = new Set(table.columns.map((c) => c.toLowerCase())), number = (r) => { const n = r.get('номерстроки'); return n && n.k === 'num' ? Number(n.v) : 0; };
  for (const r of table.rows.filter((x) => dbSame(x.get('ссылка'), ref)).sort((a, b) => number(a) - number(b)))
    an.addRow(arr, part.attributes.map((a) => [a.name, r.get(a.name.toLowerCase()) || (has.has(a.name.toLowerCase()) ? null : { k: 'unknown', text: name + '.' + a.name })]).filter(([, v]) => v));
  return arr;
}

// Модифицированность() of an object and of a manager of a record: an attribute given (the same value too) or a row changed since
// it was made, read or written; ДополнительныеСвойства and Движения do not count (checked in 1C 8.3.27).
export const DB_CHANGES = /^(добавить|add|вставить|insert|удалить|delete|очистить|clear|загрузить|load|загрузитьколонку|loadcolumn|заполнитьзначения|fillvalues|сдвинуть|move|сортировать|sort)$/;
const dbChange = (rec) => { if (!rec.changes) { rec.changes = new Map(); for (const v of rec.props.values()) if (v && v.k === 'array' && v.part && !v.set) v.ofObject = rec; } return rec.changes; };
export function dbChanged(an, rec, on = true) { an.jset(dbChange(rec), 'есть', on ? DB_TRUE : DB_FALSE); }
export const dbModified = (an, rec) => dbChange(rec).get('есть') || DB_FALSE;

/** An attribute its row has no value of in the data (a ХранилищеЗначения the mock does not hold): named among the questions. */
export function dbFieldAsk(an, ref, l) {
  const at = dbRefParts(ref.text), table = at && !DB_EMPTY.test(ref.text) && dbTable(an, at.kind + '.' + at.name), row = table && dbRowOf(table, ref);
  const meta = row && !row.has(l) && an.index.objectMeta ? an.index.objectMeta(at.dir, at.name) : null, own = meta && meta.attributes.find((a) => a.name.toLowerCase() === l);
  if (own) dbAsk(an, 'field', at.kind + '.' + at.name + '.' + own.name);
}

/** A new object, or that of a reference; undefined: the tables do not hold it. */
export function dbObject(an, coll, name, ref = null) {
  const k = DB_KINDS[coll.toLowerCase()];
  if (!k) return undefined;
  const at = { kind: k[0], coll: k[1], dir: k[2], name }, rec = an.newRec(at.kind + 'Объект.' + name);
  rec.exactType = true;
  rec.db = { ...at, ref };
  an.newSections(rec, { coll: at.coll, name }, at.kind + 'Объект');
  if (!ref) { dbChange(rec); return rec; }
  const table = dbTable(an, at.kind + '.' + name), row = table && dbRowOf(table, ref);
  if (an.needs && (!row || (an.mocks.partial && an.mocks.partial.has(tableKey(at.kind + '.' + name)) && dbWhole(an, at.kind + '.' + name).some((f) => !row.has(f) && dbPartial(an, at.kind + '.' + name, f))))) an.needs.object(ref.text);
  if (!row) { if (!table) dbAsk(an, 'table', at.kind + '.' + name); else dbRowAsk(an, table, at.kind, name, ref); return undefined; }
  for (const [l, v] of row) if (l !== 'ссылка') rec.props.set(l, v);
  const meta = an.index.objectMeta(at.dir, name);
  rec.names = new Map(meta ? meta.attributes.map((a) => [a.name.toLowerCase(), a.name]) : []);
  for (const part of meta ? meta.tabular : []) rec.props.set(part.name.toLowerCase(), dbSection(an, at, part, ref));
  dbChange(rec);
  return rec;
}
export const dbGetObject = (an, ref) => { if (dbGone(an, ref)) return DB_UNDEF; const at = dbRefParts(ref.text); return at && !DB_EMPTY.test(ref.text) ? dbObject(an, at.coll, at.name, ref) : undefined; };

const dbExchange = (an) => { const r = an.newRec('ПараметрыОбменаДанными'); r.exactType = true; r.shown = 'ПараметрыОбменаДанными'; r.props.set('загрузка', DB_FALSE); r.props.set('отправитель', DB_UNDEF); return r; };

/** A member of an object with db; undefined: as of any record. */
export function dbMember(an, rec, l, name) {
  const { db } = rec;
  if (db.tool) { const own = toolMember(an, rec, l); return own || (rec.props.has(l) ? undefined : dbDefault(an, db, l)); }
  if (db.record) return rec.props.has(l) ? undefined : dbFieldEmpty(an, dbFields(an, db.dir, db.name).find((f) => f.name.toLowerCase() === l));
  if (l === 'ссылка' || l === 'ref') return db.ref || dbDefault(an, db, 'ссылка');
  if (rec.props.has(l)) return undefined;
  const keep = (v) => { rec.props.set(l, v); return v; };
  if (l === 'дополнительныесвойства' || l === 'additionalproperties') return keep(an.emptyStruct());
  if (l === 'обменданными' || l === 'dataexchange') return keep(dbExchange(an));
  if ((l === 'движения' || l === 'registerrecords') && db.kind === 'Документ') return keep(dbMovements(an, rec));
  if (!db.ref) return dbDefault(an, db, l);
  const meta = an.index.objectMeta(db.dir, db.name);
  return meta && meta.attributes.some((a) => a.name.toLowerCase() === l) ? { k: 'unknown', text: db.kind + '.' + db.name + '.' + name } : undefined;
}
const DB_READ_ONLY = new Set(['ссылка', 'этогруппа', 'предопределенный', 'версияданных']);
/** ЗаполнитьЗначенияСвойств of a reference or an object into another object or a structure: { fields: [[name, value]], refused }.
 *  An object takes its attributes, not its reference and not its tabular sections; a value only read is passed over.
 *  refused: the properties a catalog without groups or without owners does not take (1C raises after filling the others). */
export function dbFill(an, source, target, fields, get) {
  const from = source.k === 'mdenum' ? dbRefParts(source.text) : source.db && !source.db.record ? source.db : null;
  const metaOf = (at) => (an.index.objectMeta ? an.index.objectMeta(at.dir, at.name) : null), meta = from && metaOf(from);
  let refused = [];
  if (meta) {
    const names = [...new Set([...(from.tool ? [] : ['Ссылка']), ...meta.attributes.map((a) => a.name)])];
    if (target.k === 'struct') names.push(...meta.tabular.map((t) => t.name), ...(source.db && !from.tool ? ['ДополнительныеСвойства', ...(from.kind === 'Документ' ? ['Движения'] : [])] : []));
    const wanted = target.k === 'struct' ? names.filter((n) => target.map.has(n.toLowerCase())) : names;
    fields = wanted.filter((n) => target.k === 'struct' || !DB_READ_ONLY.has(n.toLowerCase())).map((n) => [n, get(n)]);
  }
  const into = target.k === 'rec' && target.db && !target.db.record ? target.db : null, own = into && metaOf(into);
  if (own) {
    const takes = new Set(own.attributes.map((a) => a.name.toLowerCase()));
    fields = fields.map(([n, x]) => { const l = String(n).toLowerCase(), ru = isEnglish(l) && !takes.has(l) && russianAttribute(l); return [ru && takes.has(ru.toLowerCase()) ? ru : n, x]; });
    if (from && from.kind === 'Справочник' && into.kind === 'Справочник') refused = ['Родитель', 'Владелец'].filter((n) => !takes.has(n.toLowerCase()));
    fields = fields.filter(([n]) => takes.has(String(n).toLowerCase()) && !DB_READ_ONLY.has(String(n).toLowerCase()));
  }
  return { fields, refused };
}
/** A name of the object's module that means the object: an attribute, a tabular section, a property. */
export function dbOwns(an, self, l) {
  if (l === 'этотобъект' || l === 'thisobject') return true;
  if (self.set) return dbSetProps.has(l);
  if (self.db && self.db.tool && toolOwns(self, l)) return true;
  if (!self.db) return !!self.valueOf && (l === 'значение' || l === 'value');
  if (!self.db.tool && /^(ссылка|ref|движения|registerrecords|дополнительныесвойства|additionalproperties|обменданными|dataexchange)$/.test(l)) return true;
  const meta = an.index.objectMeta(self.db.dir, self.db.name);
  if (meta && isEnglish(l) && meta.attributes.some((a) => a.name.toLowerCase() === russianAttribute(l).toLowerCase())) return true;
  return !!meta && (meta.attributes.some((a) => a.name.toLowerCase() === l) || meta.tabular.some((t) => t.name.toLowerCase() === l));
}
// self: a set of records has the methods of a table for its rows too.
export const dbOwnMethod = (l, self) => (!!self && !!self.set && /^(выгрузитьколонку|unloadcolumn|загрузитьколонку|loadcolumn|вставить|insert|получить|get|индекс|indexof|сдвинуть|move)$/.test(l)) || /^(этоновый|isnew|метаданные|metadata|модифицированность|modified|записать|write|проверитьзаполнение|checkfilling|количество|count|выгрузить|unload|добавить|add|очистить|clear|загрузить|load|выбран|selected|прочитать|read|удалить|delete|скопировать|copy|заполнить|fill|установитьпометкуудаления|setdeletionmark|моментвремени|pointintime|установитьновыйномер|setnewnumber|установитьновыйкод|setnewcode)$/.test(l);

// ---------- registers ----------
// The fields of a register's records in the order Выгрузить() gives them.
// The fields a star of a query takes of a table of the configuration, in their order (checked in 1C 8.3.27); columns — those the rows have.
const DB_STAR_FIRST = ['Ссылка', 'ВерсияДанных', 'ПометкаУдаления'], DB_STAR_LAST = ['Предопределенный', 'ИмяПредопределенныхДанных'];
const DB_STAR = { Catalogs: ['Владелец', 'Родитель', 'ЭтоГруппа', 'Код', 'Наименование'], Documents: ['Номер', 'Дата', 'Проведен'], ChartsOfCharacteristicTypes: ['Родитель', 'ЭтоГруппа', 'Код', 'Наименование', 'ТипЗначения'],
  ChartsOfAccounts: ['Родитель', 'Код', 'Наименование', 'Порядок', 'Вид', 'Забалансовый'], ChartsOfCalculationTypes: ['Код', 'Наименование', 'ПериодДействияБазовый', 'БазовыеВидыРасчета', 'ВедущиеВидыРасчета', 'ВытесняющиеВидыРасчета'],
  ExchangePlans: ['ЭтотУзел', 'Код', 'Наименование', 'НомерОтправленного', 'НомерПринятого'], BusinessProcesses: ['Номер', 'Дата', 'Завершен', 'ВедущаяЗадача', 'Стартован'],
  Tasks: ['Номер', 'Дата', 'БизнесПроцесс', 'ТочкаМаршрута', 'Наименование', 'Выполнена'], Enums: ['Порядок'] };
const DB_NO_STAR = /^(представление|presentation|моментвремени|pointintime)$/;
export function dbStar(an, title, columns) {
  const [head, name, part, more] = String(title).split('.'), kind = (DB_KINDS[head.toLowerCase()] || [head])[0], given = new Map(columns.map((c) => [c.toLowerCase(), c]));
  if (!name || more) return null;
  const reg = Object.keys(DB_REGISTERS).find((d) => DB_REGISTERS[d].toLowerCase() === kind.toLowerCase());
  let order, own = [];
  if (reg) { if (part) return null; order = own = dbFields(an, reg, name).map((f) => f.name); }
  else {
    const dir = (Object.values(DB_KINDS).find((k) => k[0].toLowerCase() === kind.toLowerCase()) || [])[2], meta = dir && an.index.objectMeta(dir, name);
    if (!meta) return null;
    const section = part && (meta.tabular || []).find((t) => t.name.toLowerCase() === part.toLowerCase());
    if (part && !section) return null;
    own = (section || meta).attributes.map((a) => a.name);
    const first = part ? ['Ссылка', 'НомерСтроки'] : [...DB_STAR_FIRST, ...(DB_STAR[dir] || [])], std = new Set([...first, ...DB_STAR_LAST].map((x) => x.toLowerCase()));
    own = own.filter((n) => !std.has(n.toLowerCase()));
    order = [...first, ...own, ...(part ? [] : DB_STAR_LAST)];
  }
  const known = new Set(order.map((x) => x.toLowerCase())), whole = new Set(an.mocks.emptyTables ? (part ? order : own).map((x) => x.toLowerCase()) : []);
  const rest = columns.filter((c) => !known.has(c.toLowerCase()) && !DB_NO_STAR.test(c.toLowerCase()));
  const out = order.filter((n) => given.has(n.toLowerCase()) || whole.has(n.toLowerCase())), tail = out.findIndex((n) => DB_STAR_LAST.includes(n));
  // The tabular sections of an object go after its attributes, each a nested table.
  const sections = reg || part ? [] : (an.index.objectMeta(Object.values(DB_KINDS).find((k) => k[0].toLowerCase() === kind.toLowerCase())[2], name).tabular || []).map((t) => t.name);
  out.splice(tail < 0 ? out.length : tail, 0, ...rest.filter((n) => !sections.includes(n)), ...sections);
  // ВидыСубконто of an account is a section of the platform's own.
  out.sections = new Set(/^плансчетов$/i.test(kind) && !part ? [...sections, 'ВидыСубконто'] : sections);
  return out;
}
function dbFields(an, dir, name) {
  const memo = (an.dbFieldsOf ||= new Map()), key = dir + '/' + name.toLowerCase();
  if (memo.has(key)) return memo.get(key);
  const text = ['', ...an.index.source.extensions].map((o) => an.index.source.read(o, dir + '/' + name + '.xml') || '').join('\n');
  const own = (an.index.registerFields(dir, name) || []).filter((f, i, all) => (f.dimension || f.resource === true || f.resource === false) && f.dimension !== undefined && all.findIndex((x) => x.name === f.name) === i);
  const info = dir === 'InformationRegisters', alone = info && !/<WriteMode>\s*RecorderSubordinate/.test(text), periodic = !info || !/<InformationRegisterPeriodicity>\s*Nonperiodical/.test(text);
  const has = (tag) => new RegExp('<' + tag + '>\\s*true').test(text), date = (n) => ({ name: n, types: ['xs:dateTime'] });
  // Of an accounting register: the accounts and, with correspondence, both sides of what is not balanced; the extra dimensions are
  // collections of the record and columns of its table (checked in 1C 8.3.27).
  const accounts = dir === 'AccountingRegisters' && (/<ChartOfAccounts>\s*ChartOfAccounts\.([^<\s]+)/.exec(text) || [])[1], both = !!accounts && has('Correspondence');
  const account = (n) => ({ name: n, types: ['cfg:ChartOfAccountsRef.' + accounts] });
  const books = !accounts ? [] : both ? [account('СчетДт'), account('СчетКт')] : [{ name: 'ВидДвижения', types: [], first: { k: 'enum', text: 'ВидДвиженияБухгалтерии.Дебет' } }, account('Счет')];
  // Of a calculation register: its own periods (the columns and their order checked in 1C 8.3.27).
  const std = dir === 'CalculationRegisters' ? [date('ПериодРегистрации'), { name: 'Регистратор', types: [] }, { name: 'НомерСтроки', types: ['xs:decimal'] }, { name: 'ВидРасчета', types: [] },
    ...(has('ActionPeriod') ? ['ПериодДействия', 'ПериодДействияНачало', 'ПериодДействияКонец'] : []).map(date), ...(has('BasePeriod') ? ['БазовыйПериодНачало', 'БазовыйПериодКонец'] : []).map(date),
    { name: 'Активность', types: ['xs:boolean'] }, { name: 'Сторно', types: ['xs:boolean'] }] : [...(periodic ? [date('Период')] : []), ...(/<PeriodAdjustmentLength>\s*[1-9]/.test(text) ? [{ name: 'УточнениеПериода', types: ['xs:decimal'] }] : []), ...(alone ? [] : [{ name: 'Регистратор', types: [] }, { name: 'НомерСтроки', types: ['xs:decimal'] }, { name: 'Активность', types: ['xs:boolean'] }]), ...books,
    ...(dir === 'AccumulationRegisters' && /<RegisterType>\s*Balance/.test(text) ? [{ name: 'ВидДвижения', types: [], first: { k: 'enum', text: 'ВидДвиженияНакопления.Приход' } }] : [])];
  const rank = (f) => (f.dimension ? 0 : f.resource ? 1 : 2), out = [...std, ...own.sort((a, b) => rank(a) - rank(b)).flatMap((f) => (both && f.sides ? ['Дт', 'Кт'].map((x) => ({ ...f, name: f.name + x })) : [f]))];
  if (accounts) {
    const chart = ['', ...an.index.source.extensions].map((o) => an.index.source.read(o, 'ChartsOfAccounts/' + accounts + '.xml') || '').join('\n');
    out.extra = { sides: both ? ['Дт', 'Кт'] : [''], count: +(/<MaxExtDimensionCount>\s*(\d+)/.exec(chart) || [0, 0])[1], kinds: (/<ExtDimensionTypes>\s*ChartOfCharacteristicTypes\.([^<\s]+)/.exec(chart) || [])[1] || '' };
  }
  // The common attributes the register has go last.
  for (const c of an.index.commonAttributes()) if (commonApplies(c, dir.replace(/s$/, '') + '.' + name, true)) out.push({ name: c.name, types: c.types, resource: false });
  // The moment of a record: of the registers whose records lie by the position of the recorder.
  out.period = info && periodic ? (/<InformationRegisterPeriodicity>\s*(\w+)/.exec(text) || [])[1] : '';
  out.subordinate = info && !alone;
  out.moment = info ? /<InformationRegisterPeriodicity>\s*RecorderPosition/.test(text) : dir !== 'CalculationRegisters';
  memo.set(key, out);
  return out;
}
const dbFieldEmpty = (an, f) => (!f ? undefined : f.first || (f.name === 'Активность' ? DB_TRUE : f.types.length === 1 ? dbEmpty(an, f.types[0]) : DB_UNDEF));
const dbSetProps = new Set('записывать write отбор filter дополнительныесвойства additionalproperties обменданными dataexchange блокироватьдляизменения lockforupdate'.split(' '));

export function dbSet(an, dir, name, owner = null) {
  const kind = DB_REGISTERS[dir], fields = dbFields(an, dir, name), arr = an.sectionOf(kind + 'НаборЗаписей.' + name, fields);
  for (const f of ['Регистратор', 'НомерСтроки', 'ВидДвижения', 'ВидРасчета', 'УточнениеПериода']) {
    const l = f.toLowerCase(), td = arr.columns.has(l) && mdProperty(an.index.source, { k: 'md', path: [dir, name, 'СтандартныеРеквизиты', f] }, 'тип', false);
    if (td) arr.columnTypes.set(l, td);
  }
  arr.set = { dir, name, kind, owner, props: new Map([['записывать', DB_FALSE], ['блокироватьдляизменения', DB_FALSE]]) };
  const filter = an.newRec('Отбор'), item = (n) => {
    const x = hostRec(an.hostSide(), 'ЭлементОтбора', DB_FILTER, { имя: { k: 'str', v: n }, путькданным: { k: 'str', v: n }, значение: DB_UNDEF, использование: DB_FALSE, видсравнения: { k: 'enum', text: 'ВидСравнения.Равно' } });
    x.shownBy = (at) => { const v = at.force(x.state.get('значение')), s = v.k === 'undef' ? '' : at.stringOf(v), t = s && n === 'Период' && /^(Day|Month|Quarter|Year)$/.test(fields.period) ? s.split(' ')[0] : s; return t == null ? null : n + ' = "' + t + '"'; };
    return x;
  };
  arr.set.moment = fields.moment;
  const by = fields.some((f) => f.name === 'Регистратор') ? ['Регистратор'] : fields.filter((f) => f.dimension || f.name === 'Период').map((f) => f.name);
  arr.set.filter = new Map(by.map((n) => [n.toLowerCase(), item(n)]));
  for (const [l, x] of arr.set.filter) filter.props.set(l, x);
  filter.exactType = true;
  filter.shownBy = (at) => {
    const used = [...arr.set.filter.values()].filter((x) => { const u = at.force(x.state.get('использование')); return u.k !== 'bool' || u.v; }).map((x) => x.shownBy(at));
    return used.includes(null) ? null : used.join(', ');
  };
  filter.host = DB_FILTERS; filter.state = new Map(); filter.of = arr.set.filter;
  arr.set.props.set('отбор', filter);
  if (owner && owner.db.ref) dbFilter(an, arr, owner.db.ref);
  return arr;
}
// Отбор of a set: its elements by name, by index and in a loop.
const DB_FILTERS = {
  get: () => undefined,
  items: (h, rec) => [...rec.of.values()],
  method: (h, rec, l, args) => {
    if (l === 'количество' || l === 'count') return { k: 'num', v: rec.of.size };
    if (l === 'сбросить' || l === 'reset') { for (const x of rec.of.values()) h.jset(x.state, 'использование', DB_FALSE); return h.UNDEF; }
    if (l === 'найти' || l === 'find') return args[0] && args[0].k === 'str' ? rec.of.get(args[0].v.toLowerCase()) || h.UNDEF : undefined;
    return undefined;
  },
};
const DB_FILTER = {
  closed: true,
  get: (h, rec, l) => rec.state.get(l),
  set: (h, rec, l, v) => { if (!rec.state.has(l)) return false; h.jset(rec.state, l, v); return true; },
  method: (h, rec, l, args) => {
    if (l === 'установить' || l === 'set') { h.jset(rec.state, 'значение', args[0] || h.UNDEF); h.jset(rec.state, 'использование', hOk(args[1]) ? args[1] : DB_TRUE); return h.UNDEF; }
    if (l === 'сбросить' || l === 'reset') { h.jset(rec.state, 'значение', h.UNDEF); h.jset(rec.state, 'использование', DB_FALSE); return h.UNDEF; }
    return undefined;
  },
};
const dbFilter = (an, arr, ref) => { const f = arr.set.filter.get('регистратор'); if (f) { an.jset(f.state, 'значение', ref); an.jset(f.state, 'использование', DB_TRUE); } };

/** The methods of a register's manager that read its data. */
export const dbRegisterAsks = (coll, l) => (/^(регистрысведений|informationregisters)$/i.test(coll) ? /^(получитьпоследнее|getlast|получить|get|получитьпервое|getfirst|срезпоследних|slicelast|срезпервых|slicefirst|выбрать|select)$/
  : /^(регистрынакопления|accumulationregisters)$/i.test(coll) ? /^(остатки|balance|обороты|turnovers|выбрать|select)$/ : /^$/).test(l);
/** One of them as a query: ask(text, parameters) -> its result, null — not known. What they give is checked in 1C 8.3.27. */
export function dbRegister(an, obj, l, args, ask, node) {
  const info = /^(регистрысведений|informationregisters)$/i.test(obj.coll), dir = info ? 'InformationRegisters' : 'AccumulationRegisters', fields = dbFields(an, dir, obj.name);
  const periodic = fields.some((f) => f.name === 'Период'), dims = fields.filter((f) => f.dimension), resources = fields.filter((f) => f.resource === true), title = DB_REGISTERS[dir] + '.' + obj.name;
  const given = new Map(), at = (i) => (hOk(args[i]) ? args[i] : null);
  if (args.some((a) => a && a.k === 'unknown')) return null;
  const filter = (i) => {
    const f = at(i);
    if (!f) return [];
    if (f.k !== 'struct' || f.isMap || f.open) return null;
    return [...f.map.values()].map((x) => {
      const d = dims.find((q) => q.name.toLowerCase() === x.name.toLowerCase());
      if (!d) an.fail("Недопустимое значение параметра (параметр номер '" + (i + 1) + "')", node);
      given.set('О_' + d.name, an.force(x.value));
      return d.name + ' = &О_' + d.name;
    });
  };
  const date = (i, n) => { const d = at(i); if (d && d.k === 'date') given.set(n, d); return d && d.k === 'date' ? '&' + n : ''; };
  const table = (r) => r && an.queryMethod(r, 'выгрузить', []);
  if (/^(выбрать|select)$/.test(l)) {
    const by = filter(periodic ? 2 : 0), order = at(periodic ? 3 : 1);
    if (!by || order) return null;
    const from = periodic && date(0, 'Начало_'), to = periodic && date(1, 'Конец_'), all = [...by, ...(from ? ['Период >= ' + from] : []), ...(to ? ['Период <= ' + to] : [])];
    const r = ask('ВЫБРАТЬ * ИЗ ' + title + (all.length ? ' ГДЕ ' + all.join(' И ') : '') + (periodic ? ' УПОРЯДОЧИТЬ ПО Период' : ''), given);
    return r && { ...an.newRec('ВыборкаИзРезультатаЗапроса'), exactType: true, shown: DB_REGISTERS[dir] + 'Выборка', rows: r.result, pos: -1 };
  }
  if (!info) {
    const turn = /^(обороты|turnovers)$/.test(l), by = filter(turn ? 2 : 1), names = (i, all) => { const x = at(i); return !x ? all : x.k !== 'str' ? null : x.v.trim() ? x.v.split(',').map((n) => all.find((f) => f.name.toLowerCase() === n.trim().toLowerCase())) : all; };
    const shown = names(turn ? 3 : 2, dims), sums = names(turn ? 4 : 3, resources);
    if (!by || !shown || !sums || shown.includes(undefined) || sums.includes(undefined)) return null;
    const when = turn ? date(0, 'Начало_') + ', ' + date(1, 'Конец_') + ', , ' : date(0, 'Начало_') + ', ';
    const balance = fields.some((f) => f.name === 'ВидДвижения'), cells = sums.flatMap((f) => (!turn ? [[f.name + 'Остаток', f.name]] : balance ? [[f.name + 'Приход', f.name + 'Приход'], [f.name + 'Расход', f.name + 'Расход']] : [[f.name + 'Оборот', f.name]]));
    return table(ask('ВЫБРАТЬ ' + [...shown.map((f) => 'Т.' + f.name + ' КАК ' + f.name), ...cells.map(([c, n]) => 'СУММА(Т.' + c + ') КАК ' + n)].join(', ') + ' ИЗ ' + title + (turn ? '.Обороты(' : '.Остатки(') + when + by.join(' И ') + ') КАК Т'
      + (shown.length ? ' СГРУППИРОВАТЬ ПО ' + shown.map((f) => 'Т.' + f.name).join(', ') : '') + ' ИМЕЮЩИЕ ' + cells.map(([c]) => 'СУММА(Т.' + c + ') <> 0').join(' ИЛИ '), given));
  }
  const slice = /^(срез|slice)/.test(l), first = /(первое|первых|first)$/.test(l), last = slice || /^(получитьп|get(last|first))/.test(l);
  if (!last && periodic && !(at(0) && at(0).k === 'date')) an.fail('Несоответствие типов (Параметр номер ""1"")', node);
  const by = filter(last || periodic ? 1 : 0);
  if (!by) return null;
  const when = last || periodic ? date(0, 'Дата_') : '';
  const r = ask(last ? 'ВЫБРАТЬ * ИЗ ' + title + (first ? '.СрезПервых(' : '.СрезПоследних(') + when + ', ' + by.join(' И ') + ')' + (slice ? '' : ' УПОРЯДОЧИТЬ ПО Период' + (first ? '' : ' УБЫВ'))
    : 'ВЫБРАТЬ * ИЗ ' + title + (by.length || when ? ' ГДЕ ' + [...by, ...(when ? ['Период = ' + when] : [])].join(' И ') : ''), given);
  if (slice || !r) return table(r);
  // The resources of the record; of none — their empty values.
  const row = r.result[0], names = r.resultColumns;
  return an.hostSide().structOf(resources.map((f) => [{ k: 'str', v: f.name }, (row && an.force(row.get(names.find((n) => n.toLowerCase() === f.name.toLowerCase()).toLowerCase()))) || dbFieldEmpty(an, f)]), false);
}
/** A property of a set; undefined: not one. */
export function dbSetMember(an, arr, l) {
  const p = arr.set.props;
  if (p.has(l)) return p.get(l);
  if (l === 'дополнительныесвойства' || l === 'additionalproperties') { const v = an.emptyStruct(); p.set(l, v); return v; }
  if (l === 'обменданными' || l === 'dataexchange') { const v = dbExchange(an); p.set(l, v); return v; }
  return undefined;
}
export const dbSetPut = (an, arr, l, v) => dbSetProps.has(l) && (an.jset(arr.set.props, l === 'write' ? 'записывать' : l, v, 'prop'), true);

/** What a new record holds before the code fills it. */
// A side of a record added to an accounting register with correspondence has no dimension until the account is known (checked in 1C 8.3.27).
const dbSidesOf = (an, arr) => { const { extra } = dbFields(an, arr.set.dir, arr.set.name); return !!extra && extra.sides.length > 1; };
export function dbNewRecord(an, arr, row, kind = '') {
  for (const f of dbFields(an, arr.set.dir, arr.set.name)) {
    const l = f.name.toLowerCase();
    if (row.map.has(l)) continue;
    const v = l === 'виддвижения' && kind ? { k: 'enum', text: 'ВидДвиженияНакопления.' + kind } : f.sides && f.dimension && dbSidesOf(an, arr) ? DB_UNDEF : f.first || (l === 'активность' ? DB_TRUE : f.types.length === 1 ? dbEmpty(an, f.types[0]) : null);
    if (v) row.map.set(l, { name: f.name, value: v });
  }
  const { extra } = dbFields(an, arr.set.dir, arr.set.name);
  if (extra) for (const side of extra.sides) if (!row.map.has('субконто' + side.toLowerCase())) row.map.set('субконто' + side.toLowerCase(), { name: 'Субконто' + side, value: dbExtra(an, extra, []) });
  return row;
}
// СубконтоДт of a record of an accounting register: the values by the kinds, a kind by its predefined name too.
function dbExtra(an, extra, pairs) {
  const s = an.hostSide().structOf(pairs, true);
  s.extraKinds = 'ПланыВидовХарактеристик.' + extra.kinds + '.';
  return s;
}
export const dbExtraKind = (obj, name) => ({ k: 'mdenum', text: obj.extraKinds + name });
// The extra dimensions as the table of the set has them: ВидСубконтоДт1, СубконтоДт1 and so on; in the order of the kinds' identifiers.
function dbExtraCells(an, extra, row) {
  const id = (v) => (v && v.k === 'mdenum' && refId(an.mocks, v.text)) || '';
  return extra.sides.flatMap((side) => {
    const s = row.map.get('субконто' + side.toLowerCase()), all = s ? [...an.force(s.value).map.values()].sort((a, b) => (id(a.key) < id(b.key) ? -1 : id(a.key) > id(b.key) ? 1 : 0)) : [];
    return Array.from({ length: extra.count }, (_, i) => i).flatMap((i) => [['ВидСубконто' + side + (i + 1), all[i] ? all[i].key : { k: 'mdenum', text: 'ПланыВидовХарактеристик.' + extra.kinds + '.ПустаяСсылка' }], ['Субконто' + side + (i + 1), all[i] ? all[i].value : DB_UNDEF]]);
  });
}
// The rows of the register's table the filter of the set means.
function dbMeant(an, arr) {
  const by = [...arr.set.filter].filter(([, f]) => dbIs(f.state.get('использование'), 'истина')).map(([l, f]) => [l, an.force(f.state.get('значение'))]);
  return (r) => by.every(([l, v]) => { const x = r.get(l); return x ? an.valuesEqual(x, v) === true : false; });
}
/** A method of a set; undefined: as of any table. */
const DB_NO_DATE = '00010101000000';
/** МоментВремени() of a record of a set: of the recorder it was read with, of one just added — an empty one. */
export function dbRowMoment(an, row) {
  const at = (l) => { const f = row.map.get(l); return f ? an.force(f.value) : DB_UNDEF; }, ref = at('регистратор'), date = at('период');
  if (ref.k === 'unknown' || date.k === 'unknown') return null;
  return ref.k === 'mdenum' && date.k === 'date' ? newMoment(an.hostSide(), date, ref) : newMoment(an.hostSide(), { k: 'date', v: DB_NO_DATE }, DB_UNDEF);
}
export function dbSetMethod(an, arr, l, args, node) {
  const { set } = arr;
  if (/^(добавитьприход|addreceipt|добавитьрасход|addexpense)$/.test(l) && set.dir === 'AccumulationRegisters') {
    const row = an.addRow(arr, []);
    return dbNewRecord(an, arr, row, /приход|receipt/.test(l) ? 'Приход' : 'Расход');
  }
  if (l === 'выбран' || l === 'selected') return set.props.get('выбран') || DB_FALSE;
  if (l === 'метаданные' || l === 'metadata') return mdByFullName(set.kind + '.' + set.name) || undefined;
  // Changed since it was made, read or written: a value given or a row put, the same ones too (checked in 1C 8.3.27).
  if (l === 'модифицированность' || l === 'modified') return arr.items.length && an.someUncertain(arr.conds) ? null : set.props.get('изменён') || DB_FALSE;
  if (DB_CHANGES.test(l)) an.jset(set.props, 'изменён', DB_TRUE);
  // The table of a set has all the fields of the register in their order, whatever was loaded into it.
  if (l === 'выгрузить' || l === 'unload' || l === 'выгрузитьколонки' || l === 'unloadcolumns') {
    const fields = dbFields(an, set.dir, set.name);
    for (const row of arr.items) {
      dbNewRecord(an, arr, row);
      const kept = [...row.map].filter(([c]) => fields.extra && /^субконто(дт|кт)?$/.test(c));
      const cells = fields.map((f) => row.map.get(f.name.toLowerCase()) || { name: f.name, value: dbFieldEmpty(an, f) });
      row.map.clear();
      fields.forEach((f, i) => row.map.set(f.name.toLowerCase(), { ...cells[i], name: f.name }));
      for (const [c, x] of kept) row.map.set(c, x);
    }
    const out = an.collectionMethod(arr, l, node, args);
    // Null of a record (a side the account has not) is the empty value of the column; the moment of a record is an empty one (checked in 1C 8.3.27).
    if (out && out.k === 'array') for (const row of out.items) for (const f of fields) { const x = row.map.get(f.name.toLowerCase()); if (x && x.value && (x.value.k === 'null' || (x.value.k === 'undef' && f.types.length === 1))) row.map.set(f.name.toLowerCase(), { ...x, value: dbFieldEmpty(an, f) }); }
    if (!out || out.k !== 'array' || args.length || !set.moment) return out;
    out.columns.set('моментвремени', '');
    if (out.columnNames) out.columnNames.set('моментвремени', 'МоментВремени');
    if (out.columnTypes) out.columnTypes.set('моментвремени', { k: 'typedesc', types: ['МоментВремени'], text: 'МоментВремени' });
    for (const row of out.items) row.map.set('моментвремени', { name: 'МоментВремени', value: newMoment(an.hostSide(), { k: 'date', v: DB_NO_DATE }, DB_UNDEF) });
    if (fields.extra) {
      const names = fields.extra.sides.flatMap((side) => Array.from({ length: fields.extra.count }, (_, i) => ['ВидСубконто' + side + (i + 1), 'Субконто' + side + (i + 1)]).flat());
      for (const n of names) { out.columns.set(n.toLowerCase(), ''); if (out.columnNames) out.columnNames.set(n.toLowerCase(), n); }
      out.items.forEach((row, i) => { for (const side of fields.extra.sides) row.map.delete('субконто' + side.toLowerCase()); for (const [n, value] of dbExtraCells(an, fields.extra, arr.items[i])) row.map.set(n.toLowerCase(), { name: n, value }); });
    }
    return out;
  }
  if ((l === 'загрузить' || l === 'load') && args[0] && args[0].k === 'array') {
    const { extra } = dbFields(an, set.dir, set.name), rows = [...args[0].items];
    if (!extra) return undefined;
    const out = an.collectionMethod(arr, l, node, args);
    arr.items.forEach((row, i) => {
      for (const side of extra.sides) {
        const cell = (n) => { const x = rows[i] && rows[i].map && rows[i].map.get(n.toLowerCase()); return x ? an.force(x.value) : DB_UNDEF; };
        const pairs = Array.from({ length: extra.count }, (_, j) => [cell('ВидСубконто' + side + (j + 1)), cell('Субконто' + side + (j + 1))]).filter(([k]) => k.k === 'mdenum' && !DB_EMPTY.test(k.text));
        row.map.set('субконто' + side.toLowerCase(), { name: 'Субконто' + side, value: dbExtra(an, extra, pairs) });
      }
    });
    return out;
  }
  if (l === 'прочитать' || l === 'read') {
    const name = set.kind + '.' + set.name;
    dbNeed(an, name, [...set.filter].filter(([, f]) => dbIs(f.state.get('использование'), 'истина')).map(([n, f]) => [n, f.state.get('значение')]));
    const table = dbTable(an, name) || an.assumedTable(name);
    if (!table) return dbAsk(an, 'table', name);
    if (an.cond.length) return { k: 'unknown', text: name };
    const meant = dbMeant(an, arr), rows = table.rows.filter(meant), fields = dbFields(an, set.dir, set.name);
    arr.items.length = 0; arr.conds.length = 0;
    for (const r of rows) an.addRow(arr, fields.map((f) => [f.name, ofTable(r.get(f.name.toLowerCase()))]).filter(([, v]) => v));
    an.jset(set.props, 'выбран', rows.length ? DB_TRUE : DB_FALSE);
    an.jset(set.props, 'изменён', DB_FALSE);
    return DB_UNDEF;
  }
  if (l === 'записать' || l === 'write') { if (an.cond.length) return undefined; dbWriteSet(an, arr, hOk(args[0]) ? an.force(args[0]) : DB_TRUE, node); an.jset(set.props, 'изменён', DB_FALSE); return DB_UNDEF; }
  return undefined;
}

/** Every set of Движения read from the data, as the form of a document holds them. */
export function dbReadMoves(an, moves, form = false) { for (const s of DB_MOVES.items(an.hostSide(), moves)) if (s && s.set) { dbSetMethod(an, s, 'прочитать', [], null); if (form) s.formSet = true; } }

// A parameter an event hands on: the module's handler and each subscription see what the one before left in it.
export const dbCell = (value) => { const cell = { value }; cell.arg = () => ({ value: cell.value, ref: (v) => { cell.value = v; } }); return cell; };
const dbYes = (an, v) => { const x = v && an.force(v); return !!x && x.k === 'bool' && x.v; };
const dbLoading = (an, x) => { const r = x.k === 'array' ? x.set.props.get('обменданными') : x.props.get('обменданными'); return !!r && dbYes(an, r.props.get('загрузка')); };

// The subscriptions of the configuration and the extensions in their order: { name, event, sources: [[type, name]], module, method }.
function dbSubscriptions(an) {
  const { index } = an;
  if (index.dbSubscriptions) return index.dbSubscriptions;
  const { source } = index, out = [], owners = ['', ...source.extensions];
  const types = (text) => [...text.matchAll(/>\s*cfg:(\w+?)(?:\.([^<\s]+))?\s*</g)].flatMap(([, t, n]) => (t === 'DefinedType' ? owners.flatMap((o) => types(source.read(o, 'DefinedTypes/' + n + '.xml') || '')) : [[t, (n || '').toLowerCase()]]));
  for (const owner of owners) for (const m of (source.read(owner, 'Configuration.xml') || '').matchAll(/<EventSubscription>([^<]+)<\/EventSubscription>/g)) {
    const name = m[1].trim(), text = source.read(owner, 'EventSubscriptions/' + name + '.xml') || '', to = /<Handler>\s*CommonModule\.([^.<]+)\.([^<\s]+)/.exec(text), event = /<Event>(\w+)</.exec(text);
    if (to && event && !out.some((x) => x.name === name)) out.push({ name, event: event[1], sources: types((/<Source>[\s\S]*?<\/Source>/.exec(text) || [''])[0]), module: to[1], method: to[2] });
  }
  return (index.dbSubscriptions = out);
}
const dbSubscribed = (an, type, name, event) => dbSubscriptions(an).filter((x) => x.event === event && x.sources.some(([t, n]) => t === type && (!n || n === name.toLowerCase())));

/** An event of the object or the set: its module's handler, then the subscriptions, as the platform runs them.
 *  what: { module, self, type, name, title }; params: cells (dbCell) and plain values; refusal: the cell of Отказ.
 *  A refusal of the module keeps the subscriptions from running, that of a subscription does not stop the next ones.
 *  -> who refused, or ''. mocks.subscriptions: false — none is run; { Имя: false } — not that one; { '*': false, Имя: true } — only that one. */
function dbEvent(an, what, event, method, params, refusal, node) {
  const args = () => params.map((p) => (p && p.arg ? p.arg() : { value: p, ref: null })), l = method.toLowerCase();
  const entry = what.module && what.module.get(l);
  if (entry) an.withSelf(what.module, what.self, () => an.force(an.invokeEntry(what.module, entry, args(), false, node)));
  if (refusal && dbYes(an, refusal.value)) return 'обработчик «' + method + '» модуля';
  let who = '';
  const given = an.mocks.subscriptions, off = (n) => given === false || (!!given && typeof given === 'object' && (([own, rest]) => (own === undefined ? rest === false : own === false))([n.toLowerCase(), '*'].map((x) => (Object.entries(given).find(([k]) => k.toLowerCase() === x) || [])[1])));
  for (const x of dbSubscribed(an, what.type, what.name, event)) {
    const module = an.index.commonModule(x.module), handler = module && module.get(x.method.toLowerCase());
    if (off(x.name) || !handler) { an.action('skipped', 'подписка ' + x.name + (handler ? ' отключена в mocks.subscriptions' : ': нет обработчика ' + x.module + '.' + x.method), node); continue; }
    an.force(an.invokeEntry(module, handler, [{ value: what.self, ref: null }, ...args()], false, node));
    if (refusal && !who && dbYes(an, refusal.value)) who = 'подписка ' + x.name;
  }
  return who;
}
const DB_XDTO = { InformationRegisters: 'InformationRegister', AccumulationRegisters: 'AccumulationRegister', AccountingRegisters: 'AccountingRegister', CalculationRegisters: 'CalculationRegister', Documents: 'Document', Catalogs: 'Catalog' };
const dbWhat = (an, x) => (x.set ? { module: an.index.recordSetModule(x.set.dir, x.set.name), self: x, type: DB_XDTO[x.set.dir] + 'RecordSet', name: x.set.name, title: x.set.kind + '.' + x.set.name }
  : { module: an.index.objectModuleOf(x.db.dir, x.db.name), self: x, type: DB_XDTO[x.db.dir] + 'Object', name: x.db.name, title: x.db.kind + '.' + x.db.name });

// РежимЗамещения of Записать: as Булево, or by the keys of the records (Обновление, Слияние, Удаление).
const DB_REPLACE = { 'замещение': true, replace: true, 'добавление': false, append: false, 'обновление': 'update', update: 'update', 'слияние': 'merge', merge: 'merge', 'удаление': 'delete', delete: 'delete' };
const dbReplace = (v) => (v.k === 'bool' ? v.v : (v.k === 'enum' || v.k === 'mdenum') ? DB_REPLACE[v.text.split('.').pop().toLowerCase()] ?? true : true);
function dbWriteSet(an, arr, replace, node) {
  const { set } = arr, what = dbWhat(an, arr), name = what.title;
  if (an.mocks.emptyTables && !dbTable(an, name) && an.assumedTable(name)) dbPut(an, name, [], []);
  const run = (event, method) => { const no = dbCell(DB_FALSE), who = dbEvent(an, what, event, method, [no, replace], no, node); if (who) { an.action('refused', name + ': отказ — ' + who, node); an.contextFail('Записать', 'Не удалось записать: "' + an.metaTitle(set.dir, set.name) + '"!', node); } };
  run('BeforeWrite', 'ПередЗаписью');
  const table = dbTable(an, name), ref = set.filter.get('регистратор') && an.force(set.filter.get('регистратор').state.get('значение'));
  const fields = dbFields(an, set.dir, set.name), certain = !an.someUncertain(arr.conds);
  arr.items.forEach((row, i) => { if (ref) { row.map.set('регистратор', { name: 'Регистратор', value: ref }); row.map.set('номерстроки', { name: 'НомерСтроки', value: { k: 'num', v: i + 1 } }); } });
  const rows = arr.items.map((row) => new Map(fields.map((f) => { const c = row.map.get(f.name.toLowerCase()), own = c && an.force(c.value), v = own && own.k === 'enum' ? { k: 'mdenum', text: own.text } : own; return [f.name.toLowerCase(), v && !(f.types.length === 1 && (v.k === 'undef' || v.k === 'null')) ? v : dbFieldEmpty(an, f)]; })));
  if (table) {
    const meant = dbMeant(an, arr);
    const mode = dbReplace(replace);
    if (certain && typeof mode === 'string') {
      const keys = fields.some((f) => f.name === 'Регистратор') ? ['регистратор', 'номерстроки'] : fields.filter((f) => f.dimension || f.name === 'Период').map((f) => f.name.toLowerCase());
      const same = (a, b) => keys.every((l) => a.get(l) && b.get(l) && an.valuesEqual(a.get(l), b.get(l)) === true);
      if (mode === 'update' && rows.some((r) => !table.rows.some((x) => same(x, r)))) an.contextFail('Записать', 'Запись не найдена: "' + an.metaTitle(set.dir, set.name) + '"', node);
      dbPut(an, name, fields.map((f) => f.name), [...table.rows.filter((x) => !rows.some((r) => same(x, r))), ...(mode === 'delete' ? [] : rows)]);
    } else if (certain) dbPut(an, name, fields.map((f) => f.name), [...(mode ? table.rows.filter((r) => !meant(r)) : table.rows), ...rows]);
    else dbTables(an).delete(canonRef(name));
  }
  an.jset(set.props, 'выбран', DB_TRUE);
  (an.dbWritten ||= new Map()).set(name + '|' + (ref && ref.k === 'mdenum' ? canonRef(ref.text) : ''), { name, set: arr });
  run('OnWrite', 'ПриЗаписи');
}
const dbPut = (an, name, columns, rows) => { const all = dbTables(an), key = canonRef(name), was = all.get(key), have = new Set((was ? was.columns : []).map((c) => c.toLowerCase())); all.set(key, { columns: [...(was ? was.columns : []), ...columns.filter((c) => !have.has(c.toLowerCase()))], rows: rows.map((r) => ([...r.values()].some((v) => v && v.k === 'enum') ? new Map([...r].map(([k, v]) => [k, toTable(v)])) : r)) }); };

// The registers a document moves, the extensions' ones too.
function dbRegisters(an, name) {
  const out = [];
  for (const owner of ['', ...an.index.source.extensions]) {
    const text = an.index.source.read(owner, 'Documents/' + name + '.xml') || '', list = /<RegisterRecords>([\s\S]*?)<\/RegisterRecords>/.exec(text);
    for (const m of list ? list[1].matchAll(/>(\w+Register)\.([^<]+)</g) : []) if (!out.some((x) => x.name === m[2])) out.push({ dir: m[1] + 's', name: m[2] });
  }
  return out;
}
function dbMovements(an, rec) {
  const list = dbRegisters(an, rec.db.name), rows = hostRec(an.hostSide(), 'КоллекцияДвижений', DB_MOVES, {});
  rows.moves = { an, owner: rec, list };
  return rows;
}
const dbMove = (h, rec, i) => {
  const { an, owner, list } = rec.moves, r = list[i];
  if (!r) return undefined;
  const l = r.name.toLowerCase();
  if (!rec.state.has(l)) rec.state.set(l, dbSet(an, r.dir, r.name, owner));
  return rec.state.get(l);
};
const DB_MOVES = {
  closed: true,
  get: (h, rec, l) => dbMove(h, rec, rec.moves.list.findIndex((r) => r.name.toLowerCase() === l)),
  items: (h, rec) => rec.moves.list.map((_, i) => dbMove(h, rec, i)),
  method: (h, rec, l, args) => {
    const { an, list } = rec.moves;
    if (l === 'количество' || l === 'count') return { k: 'num', v: list.length };
    if (l === 'найти' || l === 'find') { const n = args[0]; if (!n || n.k !== 'str') return null; return dbMove(h, rec, list.findIndex((r) => r.name.toLowerCase() === n.v.toLowerCase())) || h.UNDEF; }
    if (l === 'очистить' || l === 'clear') { for (const s of rec.state.values()) if (s.set) { s.items.length = 0; s.conds.length = 0; } return h.UNDEF; }
    if (l === 'записать' || l === 'write') { if (an.cond.length) return null; dbWriteMoves(an, rec, h.hostNode); return h.UNDEF; }
    return undefined;
  },
};
// Only the sets with Записывать are written; it is off after that.
function dbWriteMoves(an, moves, node) {
  for (const s of [...moves.state.values()]) {
    if (!s.set) continue;
    const on = an.force(s.set.props.get('записывать'));
    if (on.k !== 'bool') { dbAsk(an, 'value', 'Движения.' + s.set.name + '.Записывать'); continue; }
    if (!on.v) continue;
    dbWriteSet(an, s, DB_TRUE, node);
    an.jset(s.set.props, 'записывать', DB_FALSE);
  }
}

// ---------- writing an object ----------
const dbDocument = (db) => db.kind === 'Документ';
const dbXml = (an, db) => an.index.source.read('', db.dir + '/' + db.name + '.xml') || '';
// «Заказ» of a new object, «Заказ 0001 от 01.01.2026 0:00:00» and «Стол (Товары)» of a written one.
function dbTitle(an, rec, fresh) {
  const { db } = rec, title = an.metaTitle(db.dir, db.name), prop = (l) => rec.props.has(l) && an.force(rec.props.get(l));
  if (fresh) return title;
  if (!dbDocument(db)) { const n = prop('наименование'); return n && n.k === 'str' ? n.v + ' (' + title + ')' : title; }
  return an.documentShown(db.ref, new Map([['номер', prop('номер')], ['дата', prop('дата')]])) || title;
}
const DB_PERIODS = { Year: 4, Month: 6, Day: 8 };
// The other objects the number (the code) of this one is counted among.
function dbNumbered(an, rec) {
  const { db } = rec, doc = dbDocument(db), l = doc ? 'номер' : 'код', table = dbTable(an, db.kind + '.' + db.name);
  const period = doc && (/<NumberPeriodicity>(\w+)</.exec(dbXml(an, db)) || [])[1], date = (v) => { const x = v && an.force(v); return x && x.k === 'date' ? String(x.v).replace(/\D/g, '') : ''; };
  const quarter = (t) => t.slice(0, 4) + Math.ceil(Number(t.slice(4, 6)) / 3), cut = (t) => (period === 'Quarter' ? quarter(t) : t.slice(0, DB_PERIODS[period] || 0)), own = cut(date(rec.props.get('дата')));
  return (table ? table.rows : []).filter((r) => !(db.ref && dbSame(r.get('ссылка'), db.ref)) && cut(date(r.get('дата'))) === own).map((r) => r.get(l)).filter(Boolean).concat((an.dbIssued && an.dbIssued.get(db.name)) || []);
}
/** The next number of a document, the next code of a catalog's element: by the tables, after the handlers gave the prefix. */
function dbNumber(an, rec, node, prefix = '') {
  const { db } = rec, doc = dbDocument(db), text = dbXml(an, db), word = doc ? 'Number' : 'Code', type = (new RegExp('<' + word + 'Type>(\\w+)<').exec(text) || [])[1];
  if (!type) return;
  const standard = dbCell(DB_TRUE), given = dbCell({ k: 'str', v: prefix });
  dbEvent(an, dbWhat(an, rec), doc ? 'OnSetNewNumber' : 'OnSetNewCode', doc ? 'ПриУстановкеНовогоНомера' : 'ПриУстановкеНовогоКода', [standard, given], null, node);
  if (!dbYes(an, standard.value)) return;
  const among = dbNumbered(an, rec), start = an.force(given.value);
  if (type === 'Number') { an.jset(rec.props, doc ? 'номер' : 'код', { k: 'num', v: Math.max(0, ...among.map((v) => (v.k === 'num' ? Number(v.v) : 0))) + 1 }, 'prop'); return; }
  if (start.k !== 'str') { an.jset(rec.props, doc ? 'номер' : 'код', { k: 'unknown', text: db.kind + '.' + db.name + (doc ? '.Номер' : '.Код') }, 'prop'); return; }
  const length = Number((new RegExp('<' + word + 'Length>(\\d+)<').exec(text) || [])[1] || 0), last = Math.max(0, ...among.map((v) => (v.k === 'str' && v.v.startsWith(start.v) && /^\d+\s*$/.test(v.v.slice(start.v.length)) ? Number(v.v.slice(start.v.length)) : 0)));
  an.jset(rec.props, doc ? 'номер' : 'код', { k: 'str', v: start.v + String(last + 1).padStart(length - start.v.length, '0') }, 'prop');
}
const dbNoNumber = (an, rec, l) => { const v = rec.props.has(l) ? an.force(rec.props.get(l)) : null; return !v || (v.k === 'str' && !v.v.trim()) || (v.k === 'num' && !Number(v.v)); };

/** Записать of an object; false: left to the analysis as before. The order and the refusals are those of 1C 8.3.27. */
export function dbWrite(an, rec, args, node, call = 'Записать') {
  if (an.cond.length) return false;
  const { db } = rec, what = dbWhat(an, rec), title = what.title, doc = dbDocument(db), fresh = !db.ref, text = dbXml(an, db), number = doc ? 'номер' : 'код';
  const mode = hOk(args[0]) ? an.force(args[0]) : { k: 'enum', text: 'РежимЗаписиДокумента.Запись' }, post = hOk(args[1]) ? an.force(args[1]) : { k: 'enum', text: 'РежимПроведенияДокумента.Неоперативный' };
  const word = dbWord(mode);
  if (doc && !/^(запись|write|проведение|posting|отменапроведения|undoposting)$/.test(word)) return false;
  const posting = doc && /^(проведение|posting)$/.test(word), undo = doc && /^(отменапроведения|undoposting)$/.test(word);
  if (posting && dbYes(an, rec.props.get('пометкаудаления'))) an.contextFail(call, 'Помеченный на удаление документ не может быть проведен!', node);
  const before = new Map([...dbTables(an)].map(([k, t]) => [k, { columns: [...t.columns], rows: [...t.rows] }])), was = { ref: db.ref, props: [number, 'проведен'].map((l) => [l, rec.props.get(l)]) };
  const run = (event, method, more = []) => {
    const no = dbCell(DB_FALSE), who = dbEvent(an, what, event, method, [no, ...more], no, node);
    if (!who) return;
    an.action('refused', title + ': отказ — ' + who, node);
    an.contextFail(call, 'Не удалось ' + (posting ? 'провести' : undo ? 'сделать непроведенным' : 'записать') + (fresh ? ':' : '') + ' "' + dbTitle(an, rec, fresh) + '"!', node);
  };
  try {
    run('BeforeWrite', 'ПередЗаписью', doc ? [mode, post] : []);
    if (!dbLoading(an, rec)) {
      const date = doc && (rec.props.has('дата') ? an.force(rec.props.get('дата')) : fresh && dbDefault(an, db, 'дата'));
      if (date && date.k === 'date' && an.isEmptyValue(date)) an.contextFail(call, 'Значение поля "Дата" не может быть пустой датой', node);
      if (fresh && /<Autonumbering>\s*true/.test(text) && dbNoNumber(an, rec, number)) dbNumber(an, rec, node);
      else if (/<CheckUnique>\s*true/.test(text) && !dbNoNumber(an, rec, number)) {
        const own = an.force(rec.props.get(number));
        if (dbNumbered(an, rec).some((v) => an.valuesEqual(v, own) === true)) an.contextFail(call, 'Значение "' + String(own.v).trimEnd() + '" поля "' + (doc ? 'Номер' : 'Код') + '" не уникально', node);
      }
    }
    if (fresh) {
      // What the code left as it was is written empty.
      const meta = an.index.objectMeta(db.dir, db.name);
      for (const x of meta ? meta.attributes : []) { const l = x.name.toLowerCase(), v = l !== 'ссылка' && !rec.props.has(l) && dbDefault(an, db, l); if (v) an.jset(rec.props, l, v, 'prop'); }
      db.ref = { k: 'mdenum', text: db.coll + '.' + db.name + '.' + an.newId() };
    }
    const moves = posting || undo ? dbMember(an, rec, 'движения', 'Движения') || rec.props.get('движения') : null, deletion = (/<RegisterRecordsDeletion>(\w+)</.exec(text) || [])[1] || 'AutoDelete';
    if (moves) for (const s of DB_MOVES.items(null, moves)) dbFilter(an, s, db.ref);
    if (undo) {
      run('UndoPosting', 'ОбработкаУдаленияПроведения');
      if (deletion !== 'AutoDeleteOff') dbClearMoves(moves, an);
      dbWriteMoves(an, moves, node);
    }
    if (posting || undo) an.jset(rec.props, 'проведен', posting ? DB_TRUE : DB_FALSE);
    dbStore(an, rec);
    run('OnWrite', 'ПриЗаписи');
    if (posting) {
      // The movements of a document posted again are deleted first.
      if (!fresh && deletion === 'AutoDelete') { dbClearMoves(moves, an); dbWriteMoves(an, moves, node); }
      run('Posting', 'ОбработкаПроведения', [post]);
      dbWriteMoves(an, moves, node);
    }
  } catch (e) {
    an.mockTableSet = before; db.ref = was.ref;
    for (const [l, v] of was.props) { const x = v || dbDefault(an, db, l); if (x) an.jset(rec.props, l, x, 'prop'); }
    throw e;
  }
  dbChanged(an, rec, false);
  an.action('stored', title + (posting ? ': проведение' : undo ? ': отмена проведения' : ': запись'), node);
  return true;
}
const dbClearMoves = (moves, an) => { for (const s of DB_MOVES.items(null, moves)) { s.items.length = 0; s.conds.length = 0; an.jset(s.set.props, 'записывать', DB_TRUE); } };

/** The other methods of an object; undefined: not one of them. */
export function dbObjectMethod(an, rec, l, args, node) {
  const { db } = rec, doc = dbDocument(db);
  if (db.tool) return toolMethod(an, rec, l, args, node);
  if (an.cond.length) return undefined;
  if (l === 'удалить' || l === 'delete') return dbDelete(an, rec, node);
  if (doc && (l === 'моментвремени' || l === 'pointintime')) { const at = an.force(rec.props.get('дата') || DB_UNDEF); return at.k === 'date' ? newMoment(an.hostSide(), at, db.ref || { k: 'mdenum', text: db.coll + '.' + db.name + '.ПустаяСсылка' }) : undefined; }
  // Прочитать(): what the tables hold now, the changes are dropped; ДополнительныеСвойства stay.
  if ((l === 'прочитать' || l === 'read') && db.ref) {
    const now = dbObject(an, db.coll, db.name, db.ref);
    if (!now) return null;
    for (const [k, v] of now.props) { const own = rec.props.get(k); if (own && own.k === 'array' && own.part && v.k === 'array') { an.collectionMethod(own, 'очистить', node, []); for (const row of v.items) an.addRow(own, [...row.map.values()].map((c) => [c.name, c.value])); } else an.jset(rec.props, k, v, 'prop'); }
    dbChanged(an, rec, false);
    return DB_UNDEF;
  }
  if (l === 'установитьпометкуудаления' || l === 'setdeletionmark') {
    const on = hOk(args[0]) ? an.force(args[0]) : null;
    if (!on || on.k !== 'bool') return undefined;
    const undo = on.v && doc && dbYes(an, rec.props.get('проведен')), was = rec.props.get('пометкаудаления');
    an.jset(rec.props, 'пометкаудаления', on, 'prop');
    try { dbWrite(an, rec, [{ k: 'enum', text: 'РежимЗаписиДокумента.' + (undo ? 'ОтменаПроведения' : 'Запись') }], node, 'УстановитьПометкуУдаления'); }
    catch (e) { if (was) rec.props.set('пометкаудаления', was); throw e; }
    return DB_UNDEF;
  }
  if (/^(установитьновый|setnew)(номер|number)$/.test(l) ? doc : /^(установитьновый|setnew)(код|code)$/.test(l) && !doc) { dbNumber(an, rec, node, hOk(args[0]) && an.force(args[0]).k === 'str' ? an.force(args[0]).v : '');
    // A number given so is taken: the next object gets another.
    const given = rec.props.get(doc ? 'номер' : 'код'), issued = (an.dbIssued ||= new Map());
    if (given) issued.set(db.name, [...(issued.get(db.name) || []), given]);
    return DB_UNDEF;
  }
  if (l === 'скопировать' || l === 'copy') {
    const copy = dbObject(an, db.coll, db.name), skip = new Set(['ссылка', 'движения', 'дополнительныесвойства', 'обменданными', 'номер', 'код', 'проведен', 'пометкаудаления', ...(doc ? ['дата'] : [])]);
    for (const [k, v] of rec.props) {
      if (skip.has(k)) continue;
      if (!v || v.k !== 'array' || !v.part) { copy.props.set(k, v); continue; }
      const to = copy.props.get(k);
      if (to && to.k === 'array') v.items.forEach((row) => an.addRow(to, [...row.map.values()].map((c) => [c.name, c.value])));
    }
    if (rec.names) copy.names = new Map(rec.names);
    dbEvent(an, dbWhat(an, copy), 'OnCopy', 'ПриКопировании', [rec], null, node);
    return copy;
  }
  if (l === 'заполнить' || l === 'fill') {
    const data = hOk(args[0]) ? an.force(args[0]) : DB_UNDEF, standard = dbCell(DB_TRUE);
    dbEvent(an, dbWhat(an, rec), 'Filling', 'ОбработкаЗаполнения', [dbCell(data), dbCell(DB_UNDEF), standard], null, node);
    if (data.k === 'struct' && dbYes(an, standard.value)) for (const [n, v] of dbFill(an, data, rec, [...data.map.values()].map((f) => [f.name, f.value]), null).fields) if (an.isEmptyValue(dbMember(an, rec, n.toLowerCase(), n) || rec.props.get(n.toLowerCase()))) an.jset(rec.props, n.toLowerCase(), v, 'prop');
    return DB_UNDEF;
  }
  if (l === 'проверитьзаполнение' || l === 'checkfilling') return dbCheckFilling(an, rec, node);
  return undefined;
}
function dbDelete(an, rec, node) {
  const { db } = rec, what = dbWhat(an, rec);
  if (!db.ref) return undefined;
  const before = new Map([...dbTables(an)].map(([k, t]) => [k, { columns: [...t.columns], rows: [...t.rows] }]));
  try {
    const no = dbCell(DB_FALSE), who = dbEvent(an, what, 'BeforeDelete', 'ПередУдалением', [no], no, node);
    if (who) { an.action('refused', what.title + ': отказ — ' + who, node); an.contextFail('Удалить', 'Не удалось удалить "' + dbTitle(an, rec, false) + '"!', node); }
    if (dbDocument(db)) {
      const moves = dbMember(an, rec, 'движения', 'Движения') || rec.props.get('движения');
      for (const s of DB_MOVES.items(null, moves)) dbFilter(an, s, db.ref);
      dbClearMoves(moves, an); dbWriteMoves(an, moves, node);
    }
    const meta = an.index.objectMeta(db.dir, db.name);
    for (const name of [what.title, ...(meta ? meta.tabular : []).map((t) => what.title + '.' + t.name)]) { const t = dbTable(an, name); if (t) dbPut(an, name, [], t.rows.filter((r) => !dbSame(r.get('ссылка'), db.ref))); }
  } catch (e) { an.mockTableSet = before; throw e; }
  an.action('stored', what.title + ': удаление', node);
  (an.dbDeleted ||= new Set()).add(canonRef(db.ref.text));
  db.ref = null; rec.props.clear();
  return DB_UNDEF;
}
const DB_STANDARD = { Date: 'Дата', Number: 'Номер', Description: 'Наименование', Code: 'Код', Parent: 'Родитель', Owner: 'Владелец' };
// The attributes that must be filled (Проверка заполнения: Выдавать ошибку): [{ name, title, part }].
function dbRequired(an, db) {
  const out = [], one = (text, part) => { for (const m of text.matchAll(/<Attribute uuid[\s\S]*?<\/Attribute>/g)) if (/<FillChecking>\s*ShowError/.test(m[0])) { const name = /<Name>([^<]+)/.exec(m[0])[1]; out.push({ name: part ? part.name + '.' + name : name, title: an.synonymOf(m[0]) || name, part }); } };
  for (const owner of ['', ...an.index.source.extensions]) {
    const text = an.index.source.read(owner, db.dir + '/' + db.name + '.xml') || '', parts = [...text.matchAll(/<TabularSection uuid[\s\S]*?<\/TabularSection>/g)].map((m) => m[0]);
    for (const m of (text.split('<ChildObjects>')[0]).matchAll(/<xr:StandardAttribute name="(\w+)">([\s\S]*?)<\/xr:StandardAttribute>/g)) if (/<xr:FillChecking>\s*ShowError/.test(m[2]) && DB_STANDARD[m[1]]) out.push({ name: DB_STANDARD[m[1]], title: an.synonymOf(m[2]) || DB_STANDARD[m[1]], part: null });
    one(parts.reduce((t, p) => t.replace(p, ''), text), null);
    for (const p of parts) {
      const head = p.split('<ChildObjects>')[0], name = /<Name>([^<]+)/.exec(head)[1], part = { name, title: an.synonymOf(head) || name };
      if (/<FillChecking>\s*ShowError/.test(head)) out.push({ name, title: part.title, part: null, rows: true });
      one(p.slice(head.length), part);
    }
  }
  return out;
}
function dbCheckFilling(an, rec, node) {
  const { db } = rec, required = dbRequired(an, db), names = an.arrayOf(required.map((x) => ({ k: 'str', v: x.name }))), list = dbCell(names), no = dbCell(DB_FALSE);
  if (dbEvent(an, dbWhat(an, rec), 'FillCheckProcessing', 'ОбработкаПроверкиЗаполнения', [no, list], no, node)) return DB_FALSE;
  const left = an.force(list.value);
  if (left.k !== 'array') return { k: 'unknown', text: 'ПроверитьЗаполнение' };
  let good = true;
  const say = (text) => { good = false; an.action('message', text, node); };
  const value = (l, name) => (rec.props.has(l) ? an.force(rec.props.get(l)) : dbMember(an, rec, l, name));
  for (const x of left.items.map((v) => an.force(v))) {
    if (x.k !== 'str') return { k: 'unknown', text: 'ПроверитьЗаполнение' };
    const [head, column] = x.v.split('.'), known = required.find((r) => r.name.toLowerCase() === x.v.toLowerCase()) || { title: column || head }, v = value(head.toLowerCase(), head);
    if (!v) continue;
    if (v.k === 'array') {
      const title = (required.find((r) => r.part && r.part.name.toLowerCase() === head.toLowerCase()) || { part: { title: head } }).part.title;
      if (!column) { if (!v.items.length) say('Не введено ни одной строки в список "' + known.title + '"'); }
      else v.items.forEach((row, i) => { if (an.isEmptyValue(an.getMember(row, column, column.toLowerCase(), node))) say('Не заполнена колонка "' + known.title + '" в строке ' + (i + 1) + ' списка "' + title + '"'); });
    } else if (an.isEmptyValue(v)) say('Поле "' + known.title + '" не заполнено');
  }
  return { k: 'bool', v: good };
}
// The object goes into the tables: its row and the rows of its sections.
function dbStore(an, rec) {
  const { db } = rec, meta = an.index.objectMeta(db.dir, db.name), title = db.kind + '.' + db.name, all = dbTables(an), row = new Map([['ссылка', db.ref]]);
  for (const a of meta ? meta.attributes : []) { const l = a.name.toLowerCase(); if (l === 'ссылка') continue; const v = rec.props.has(l) ? an.force(rec.props.get(l)) : dbMember(an, rec, l, a.name); if (v && v.k !== 'unknown') row.set(l, v); }
  const table = all.get(canonRef(title));
  // What the object's attributes do not say stays as it was; the version of the data is a new one.
  const before = table && table.rows.find((r) => dbSame(r.get('ссылка'), db.ref));
  for (const [k, v] of before || []) if (!row.has(k)) row.set(k, v);
  const n = an.dbVersions = (an.dbVersions || 0) + 1;
  row.set('версияданных', { k: 'str', v: btoa(String.fromCharCode(0x7f, 0, 0, 0, (n >> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255)) });
  dbPut(an, title, ['Ссылка', 'ВерсияДанных', ...(meta ? meta.attributes.map((a) => a.name) : []).filter((n) => row.has(n.toLowerCase()))], [...(table ? table.rows.filter((r) => !dbSame(r.get('ссылка'), db.ref)) : []), row]);
  for (const part of meta ? meta.tabular : []) {
    const arr = rec.props.get(part.name.toLowerCase()), name = title + '.' + part.name, own = all.get(canonRef(name));
    if (!arr || arr.k !== 'array' || an.someUncertain(arr.conds)) { if (own && arr && arr.k === 'array') all.delete(canonRef(name)); continue; }
    const rows = arr.items.map((x, i) => new Map([['ссылка', db.ref], ['номерстроки', { k: 'num', v: i + 1 }], ...part.attributes.map((a) => [a.name.toLowerCase(), an.force(an.getMember(x, a.name, a.name.toLowerCase(), { line: 0 }))])]));
    dbPut(an, name, ['Ссылка', 'НомерСтроки', ...part.attributes.map((a) => a.name)], [...(own ? own.rows.filter((r) => !dbSame(r.get('ссылка'), db.ref)) : []), ...rows]);
  }
}
// ---------- functional options ----------
/** ПолучитьФункциональнуюОпцию(name, params) by the tables: the constant, the resource of the record or the attribute
 *  the option is kept in, chosen by its parameters; undefined: not known here. */
export function dbOption(an, name, params) {
  if (!dbOn(an) || !name) return undefined;
  const owners = ['', ...an.index.source.extensions], text = (dir, n) => owners.map((o) => an.index.source.read(o, dir + '/' + n + '.xml')).find(Boolean) || '';
  const at = (/<Location>([^<]+)</.exec(text('FunctionalOptions', name)) || [])[1];
  if (!at) return undefined;
  const [kind, owner, , field] = at.trim().split('.');
  if (kind === 'Constant') { const table = dbTable(an, 'Константы'), row = table && table.rows[0]; return row && row.get(owner.toLowerCase()); }
  const dir = { InformationRegister: 'InformationRegisters', Catalog: 'Catalogs' }[kind];
  // Without a parameter the record is not named: Ложь of an option of a Boolean.
  if (dir && (!params || (params.k === 'struct' && !params.map.size && !params.open))) return DB_FALSE;
  if (!dir || !params || params.k !== 'struct') return undefined;
  const title = (kind === 'Catalog' ? 'Справочник.' : 'РегистрСведений.') + owner, by = [];
  for (const f of params.map.values()) for (const m of text('FunctionalOptionsParameters', f.name).matchAll(/<xr:Item[^>]*>([^<]+)</g)) {
    const [k, o, , d] = m[1].trim().split('.');
    if (k === kind && o === owner) by.push([(d || 'Ссылка').toLowerCase(), an.force(f.value)]);
  }
  if (by.length) dbNeed(an, title, by);
  const table = by.length ? dbTable(an, title) || an.assumedTable(title) : null;
  if (!table || by.some(([, v]) => !hOk(v))) return undefined;
  const row = table.rows.find((r) => by.every(([l, v]) => { const x = r.get(l); return !!x && an.valuesEqual(x, v) === true; }));
  if (row) return row.get(field.toLowerCase());
  if (kind === 'Catalog') { const meta = an.index.objectMeta(dir, owner), a = meta && meta.attributes.find((x) => x.name.toLowerCase() === field.toLowerCase()); return a ? dbDefault(an, { dir, kind: 'Справочник', coll: 'Справочники', name: owner }, field.toLowerCase()) : undefined; }
  const f = dbFields(an, dir, owner).find((x) => x.name.toLowerCase() === field.toLowerCase());
  return f && dbFieldEmpty(an, f);
}

// ---------- the identifiers of metadata objects of БСП ----------
/** The full name of a metadata object given by its name, a type of its references or the object. */
export function dbMetadataName(what) {
  const type = what && what.k === 'type' ? /^(\p{L}+)Ссылка\.(.+)$/u.exec(what.name) : null;
  return type ? type[1] + '.' + type[2] : what && what.k === 'str' ? what.v : what && what.k === 'md' ? mdFullName(what) : null;
}
// The catalog has thousands of rows and is asked for each object: the rows by their full names, gathered anew when
// their number changes; a row found that has another name by now is not taken.
const ROWS_BY_FULL_NAME = new WeakMap();
function rowByFullName(rows, name) {
  const nameOf = (r) => { const n = r.get('полноеимя'); return n && n.k === 'str' ? n.v.toLowerCase() : null; };
  let held = ROWS_BY_FULL_NAME.get(rows);
  if (!held || held.count !== rows.length) {
    held = { count: rows.length, map: new Map() };
    for (const r of rows) { const n = nameOf(r); if (n !== null && !held.map.has(n)) held.map.set(n, r); }
    ROWS_BY_FULL_NAME.set(rows, held);
  }
  const row = held.map.get(name);
  return row && nameOf(row) !== name ? rows.find((r) => nameOf(r) === name) : row;
}
/** ОбщегоНазначения.ИдентификаторОбъектаМетаданных: the row of the catalog given for the full name; undefined: its code is run. */
export function dbMetadataId(an, what) {
  if (!what || !dbOn(an)) return undefined;
  const full = dbMetadataName(what);
  const table = full && dbTable(an, 'Справочник.ИдентификаторыОбъектовМетаданных');
  const row = table && rowByFullName(table.rows, full.toLowerCase());
  if (row) return row.get('ссылка');
  if (full && an.needs) an.needs.name('id', full);
  // Not among the data: a reference of its own, the same for the same object.
  const md = full && mdFindFull(an.index.source, full);
  if (!md || !an.mocks.emptyTables) return undefined;
  const ref = { k: 'mdenum', text: 'Справочники.ИдентификаторыОбъектовМетаданных.' + an.newId() }, name = { k: 'str', v: full };
  const title = mdProperty(an.index.source, md, 'синоним', false), kind = full.slice(0, full.indexOf('.')), own = md.path[md.path.length - 1], shown = title && title.k === 'str' && title.v ? title.v : own;
  const s = (v) => ({ k: 'str', v }), empty = (DB_KINDS[kind.toLowerCase()] || [])[1], none = { k: 'mdenum', text: 'Справочники.ИдентификаторыОбъектовМетаданных.ПустаяСсылка' };
  const cells = [['Ссылка', ref], ['ПолноеИмя', name], ['ПометкаУдаления', DB_FALSE], ['Имя', s(own)], ['Синоним', s(shown)], ['ПолныйСиноним', s(kind + '. ' + shown)], ['Наименование', s(shown + ' (' + kind + ')')],
    ['ЗначениеПустойСсылки', empty ? { k: 'mdenum', text: empty + '.' + own + '.ПустаяСсылка' } : DB_UNDEF], ['БезДанных', DB_FALSE], ['НоваяСсылка', none], ['Родитель', none], ['Предопределенный', DB_FALSE], ['ИмяПредопределенныхДанных', s('')]];
  dbPut(an, 'Справочник.ИдентификаторыОбъектовМетаданных', cells.map(([n]) => n), [...(table ? table.rows : []), new Map(cells.map(([n, v]) => [n.toLowerCase(), v]))]);
  an.action('assumed', 'Идентификатор.' + full + ': объекта нет в данных, идентификатор условный');
  return ref;
}

// ---------- constants ----------
// Константы.X.СоздатьМенеджерЗначения(): the value and the module of the manager.
const DB_VALUE = {
  get: (h, rec, l) => (l === 'значение' || l === 'value' ? rec.state.get('значение') : undefined),
  set: (h, rec, l, v) => { if (l !== 'значение' && l !== 'value') return false; h.jset(rec.state, 'значение', v); return true; },
  method: (h, rec, l, args, node) => {
    const { an, name } = rec.valueOf;
    if (l === 'прочитать' || l === 'read') { const v = dbConstant(an, name, 'получить', null, node); h.jset(rec.state, 'значение', v || { k: 'unknown', text: 'Константы.' + name }); return h.UNDEF; }
    if (l === 'записать' || l === 'write') return dbConstant(an, name, 'установить', rec.state.get('значение'), node);
    return undefined;
  },
};
export function dbValueManager(an, name) {
  const rec = hostRec(an.hostSide(), 'КонстантаМенеджерЗначения.' + name, DB_VALUE, { значение: DB_UNDEF });
  rec.valueOf = { an, name };
  return rec;
}
export const dbValueModule = (an, rec) => an.index.merged('val:Constants/' + rec.valueOf.name.toLowerCase(), 'object', 'Constants.' + rec.valueOf.name + '.МодульМенеджераЗначения', 'Constants/' + rec.valueOf.name + '/Ext/ValueManagerModule.bsl');
/** Константы.X.Получить() and Установить() over the row of the table «Константы» of the data; undefined: left as before. */
export function dbConstant(an, name, l, value, node) {
  const table = dbTable(an, 'Константы'), row = table && table.rows[0], key = name.toLowerCase();
  if ((!table && !an.mocks.emptyTables) || an.cond.length || an.mocks.data.has(mockKey('Константы.' + name))) return undefined;
  if (l === 'получить' || l === 'get') {
    if (row && row.has(key)) return an.force(row.get(key));
    // Not in the data: the empty value of its type, as a table that is not there is an empty one.
    if (an.needs) an.needs.name('constant', name);
    const td = an.mocks.emptyTables && mdProperty(an.index.source, { k: 'md', path: ['Constants', name] }, 'тип', false);
    if (!td || td.k !== 'typedesc' || !td.types.length) return undefined;
    const store = td.types.length === 1 && /^(ХранилищеЗначения|v8:ValueStorage)$/i.test(td.types[0]), v = td.types.length > 1 ? DB_UNDEF : store ? an.emptyStorage() : an.emptyByTypes(td);
    if (v) an.action('assumed', 'Константа ' + name + ': нет в данных, считается незаполненной', node);
    return v || undefined;
  }
  if ((l !== 'установить' && l !== 'set') || !hOk(value)) return undefined;
  dbPut(an, 'Константы', [name], [new Map([...(row || []), [key, an.force(value)]])]);
  an.action('stored', 'Константа.' + name + ': запись', node);
  return DB_UNDEF;
}

// ---------- РегистрыСведений.X.СоздатьКлючЗаписи(Структура) ----------
// Период, Регистратор and the dimensions, of another register Регистратор and НомерСтроки; a value by its fields, not to be changed, the period from its start; a foreign
// field of the structure is passed over (checked in 1C 8.3.27).
const DB_KEY = {
  closed: true,
  get: (h, rec, l) => rec.state.get(l),
  fields: (h, rec) => rec.names.map((n) => [n, rec.state.get(n.toLowerCase())]),
  method: (h, rec, l) => (rec.info && l === 'пустой' || l === 'isempty' ? DB_FALSE : undefined),
};
const dbPeriodStart = (v, by) => {
  const s = v.v, month = String(Math.floor((+s.slice(4, 6) - 1) / 3) * 3 + 1).padStart(2, '0');
  return { ...v, v: by === 'Day' ? s.slice(0, 8) + '000000' : by === 'Month' ? s.slice(0, 6) + '01000000' : by === 'Quarter' ? s.slice(0, 4) + month + '01000000' : by === 'Year' ? s.slice(0, 4) + '0101000000' : s };
};
export function dbRecordKey(an, coll, name, given, node) {
  const dir = { регистрысведений: 'InformationRegisters', informationregisters: 'InformationRegisters', регистрынакопления: 'AccumulationRegisters', accumulationregisters: 'AccumulationRegisters', регистрыбухгалтерии: 'AccountingRegisters', accountingregisters: 'AccountingRegisters', регистрырасчета: 'CalculationRegisters', calculationregisters: 'CalculationRegisters' }[coll.toLowerCase()], info = dir === 'InformationRegisters';
  if (!dir) return undefined;
  if (!given || given.k !== 'struct' || given.isMap) { if (hOk(given) && given.k !== 'unknown') an.fail("Несоответствие типов (параметр номер '1')", node); return null; }
  if (given.open) return null;
  const all = dbFields(an, dir, name), fields = all.filter((f) => !info ? f.name === 'Регистратор' || f.name === 'НомерСтроки' : f.dimension || f.name === 'Период' || (f.name === 'Регистратор' && all.subordinate)), state = {};
  for (const f of fields) {
    const own = given.map.get(f.name.toLowerCase()), empty = dbFieldEmpty(an, f) || DB_UNDEF, v = own ? an.force(own.value) : empty;
    const fits = v.k === 'unknown' || f.types.length !== 1 || (v.k === empty.k && (v.k !== 'mdenum' || String(refTypeOf(v.text)).toLowerCase() === String(refTypeOf(empty.text)).toLowerCase()));
    state[f.name.toLowerCase()] = !fits ? empty : f.name === 'Период' && v.k === 'date' ? dbPeriodStart(v, all.period) : v;
  }
  const rec = hostRec(an.hostSide(), DB_REGISTERS[dir] + 'КлючЗаписи.' + name, DB_KEY, state);
  rec.info = info;
  rec.names = fields.map((f) => f.name);
  rec.sameAs = (o) => (o.type !== rec.type ? false : rec.names.reduce((r, n) => { const x = an.valuesEqual(rec.state.get(n.toLowerCase()), o.state.get(n.toLowerCase())); return r === false || x === false ? false : r === null || x === null ? null : true; }, true));
  return rec;
}

// ---------- Метаданные.ПланыОбмена.X.Состав ----------
const DB_PLAN = { closed: true, items: (h, rec) => rec.list,
  method: (h, rec, l, args) => {
    if (l === 'количество' || l === 'count') return { k: 'num', v: rec.list.length };
    const md = args[0] && args[0].k === 'md' ? mdFullName(args[0]).toLowerCase() : null, found = md && rec.list.find((x) => x.title === md);
    if (/^(найти|find|содержит|contains)$/.test(l)) return !md ? null : l === 'найти' || l === 'find' ? found || DB_UNDEF : found ? DB_TRUE : DB_FALSE;
    return undefined;
  } };
const DB_PLAN_ITEM = { closed: true, get: (h, rec, l) => (l === 'метаданные' || l === 'metadata' ? rec.md : l === 'авторегистрация' || l === 'autorecord' ? { k: 'enum', text: 'АвтоРегистрацияИзменений.' + (rec.auto ? 'Разрешить' : 'Запретить') } : undefined) };
export function dbPlanContent(an, name) {
  const memo = (an.dbPlans ||= new Map()), source = an.index.source;
  if (!memo.has(name.toLowerCase())) {
    const rec = hostRec(an.hostSide(), 'СоставПланаОбмена', DB_PLAN, {}); rec.list = [];
    for (const o of ['', ...source.extensions]) for (const m of (source.read(o, 'ExchangePlans/' + name + '/Ext/Content.xml') || '').matchAll(/<Metadata>([^<]+)<\/Metadata>\s*<AutoRecord>(\w+)</g)) {
      const md = mdFindFull(source, m[1].trim()) || mdByFullName(m[1].trim()); if (!md) continue;
      const one = hostRec(an.hostSide(), 'ЭлементСоставаПланаОбмена', DB_PLAN_ITEM, {}); one.md = md; one.auto = m[2] === 'Allow'; one.title = mdFullName(md).toLowerCase();
      if (!rec.list.some((x) => x.title === one.title)) rec.list.push(one);
    }
    memo.set(name.toLowerCase(), rec);
  }
  return memo.get(name.toLowerCase());
}

/** A list of metadata objects a property of another one holds (КритерииОтбора.X.Состав). */
const MD_LIST = { closed: true, items: (h, rec) => rec.list,
  method: (h, rec, l, args) => {
    if (l === 'количество' || l === 'count') return { k: 'num', v: rec.list.length };
    if (l !== 'содержит' && l !== 'contains') return undefined;
    const x = args[0];
    if (x && x.k === 'unknown') return null;
    if (!x || x.k !== 'md') h.fail("Несоответствие типов (параметр номер '1')", h.hostNode);
    return (rec.names ||= new Set(rec.list.map((m) => mdFullName(m).toLowerCase()))).has(mdFullName(x).toLowerCase()) ? DB_TRUE : DB_FALSE;
  } };
export function mdValueList(an, key, list) {
  const memo = (an.mdLists ||= new Map());
  if (!memo.has(key)) { const rec = hostRec(an.hostSide(), 'КоллекцияЗначенийСвойстваОбъектаМетаданных', MD_LIST, {}); rec.list = list; memo.set(key, rec); }
  return memo.get(key);
}

/** Ссылка.ПринадлежитЭлементу(Родитель) and Ссылка.Уровень() by the parents in the data; null — one of them is not there. */
export function dbBranch(an, ref, l, of, node) {
  const at = dbRefParts(ref.text), fail = (t) => an.fail(t, node);
  if (!at) return null;
  if (DB_EMPTY.test(ref.text)) fail('Элемент не выбран!');
  if (of && of.k !== 'mdenum') { if (of.k === 'unknown') return null; fail("Несоответствие типов (параметр номер '1')"); }
  const to = of && dbRefParts(of.text);
  if (to && (to.kind !== at.kind || to.name.toLowerCase() !== at.name.toLowerCase())) fail("Несоответствие типов (параметр номер '1')");
  for (let x = ref, n = 0; n < 500; n++) {
    const up = dbReference(an, x, 'родитель'), own = up && an.force(up);
    if (!own || own.k !== 'mdenum') return null;
    if (of && canonRef(own.text) === canonRef(of.text) && !DB_EMPTY.test(own.text)) return DB_TRUE;
    if (DB_EMPTY.test(own.text)) return of ? DB_FALSE : { k: 'num', v: n };
    x = own;
  }
  return null;
}

/** Метаданные.ФункциональныеОпции.X.Состав: what the option switches, each with its Объект. */
const DB_OPTION_ITEM = { closed: true, get: (h, rec, l) => (l === 'объект' || l === 'object' ? rec.md : undefined) };
export function dbOptionContent(an, name) {
  const memo = (an.dbOptionParts ||= new Map()), source = an.index.source, key = name.toLowerCase();
  if (!memo.has(key)) {
    const rec = hostRec(an.hostSide(), 'СоставФункциональнойОпции', DB_PLAN, {}); rec.list = [];
    for (const o of ['', ...source.extensions]) for (const m of (source.read(o, 'FunctionalOptions/' + name + '.xml') || '').matchAll(/<xr:Object>([^<]+)</g)) {
      // A thing named by its identifier is gone from the configuration: Неопределено.
      const full = m[1].trim(), md = mdFindFull(source, full) || mdByFullName(full);
      const one = hostRec(an.hostSide(), 'ЭлементСоставаФункциональнойОпции', DB_OPTION_ITEM, {});
      one.md = md || (/^[\da-f-]{36}$/i.test(full) ? DB_UNDEF : { k: 'unknown', text: full }); one.title = md ? mdFullName(md).toLowerCase() : full;
      if (!rec.list.some((x) => x.title === one.title)) rec.list.push(one);
    }
    memo.set(key, rec);
  }
  return memo.get(key);
}

// ---------- the tables of a МенеджерВременныхТаблиц ----------
export function dbTempTables(an, mgr) { const rec = hostRec(an.hostSide(), 'ВременныеТаблицыЗапроса', DB_TEMP, {}); rec.of = { an, mgr }; return rec; }
const dbTempOne = ({ an, mgr }, l) => {
  const table = (mgr.mockTemp || new Map()).get(l);
  if (!table) return null;
  const rec = hostRec(an.hostSide(), 'ВременнаяТаблицаЗапроса', DB_TEMP_ONE, {});
  rec.of = { an, table, name: table.shownName || l };
  return rec;
};
const DB_TEMP = {
  closed: true,
  items: (h, rec) => [...(rec.of.mgr.mockTemp || new Map()).keys()].map((l) => dbTempOne(rec.of, l)),
  get: (h, rec, l) => dbTempOne(rec.of, l) || undefined,
  method: (h, rec, l, args) => {
    if (l === 'количество' || l === 'count') return { k: 'num', v: (rec.of.mgr.mockTemp || new Map()).size };
    if (l === 'найти' || l === 'find') return args[0] && args[0].k === 'str' ? dbTempOne(rec.of, args[0].v.toLowerCase()) || h.UNDEF : null;
    if (l === 'индекс' || l === 'indexof') { const x = args[0], at = x && x.k === 'rec' && x.host === DB_TEMP_ONE ? [...(rec.of.mgr.mockTemp || new Map()).values()].indexOf(x.of.table) : null; return at === null ? null : { k: 'num', v: at }; }
    return undefined;
  },
};
const DB_TEMP_ONE = {
  closed: true,
  get: (h, rec, l) => {
    if (l === 'полноеимя' || l === 'fullname') return { k: 'str', v: rec.of.name };
    if (l === 'колонки' || l === 'columns') return rec.of.an.columnsOf(rec.of.table.columns, rec.of.table.rows, rec.of.table.columnTds);
    return undefined;
  },
  method: (h, rec, l) => (l === 'получитьданные' || l === 'getdata' ? { ...rec.of.an.newRec('РезультатЗапроса'), exactType: true, result: rec.of.table.rows, resultColumns: rec.of.table.columns } : undefined),
};

// ---------- a manager of a record ----------
export function dbRecord(an, dir, name) {
  const rec = an.newRec(DB_REGISTERS[dir] + 'МенеджерЗаписи.' + name);
  rec.exactType = true;
  rec.db = { record: true, dir, name, kind: DB_REGISTERS[dir] };
  return rec;
}
export function dbRecordMethod(an, rec, l, node) {
  const { db } = rec, fields = dbFields(an, db.dir, db.name), keys = fields.filter((f) => f.dimension || f.name === 'Период'), title = db.kind + '.' + db.name;
  if (l === 'выбран' || l === 'selected') return rec.props.get('выбран') || DB_FALSE;
  if (!/^(прочитать|read|записать|write|удалить|delete)$/.test(l) || an.cond.length) return undefined;
  if (an.needs) dbNeed(an, title, keys.map((f) => [f.name, rec.props.get(f.name.toLowerCase()) || dbFieldEmpty(an, f)]));
  const table = dbTable(an, title) || an.assumedTable(title);
  if (!table) { const v = dbAsk(an, 'table', title); if (/^(прочитать|read)$/.test(l)) { rec.props.set('выбран', v); for (const f of fields) if (!f.dimension) rec.props.set(f.name.toLowerCase(), { k: 'unknown', text: title + '.' + f.name }); } return v; }
  const value = (f) => { const v = rec.props.get(f.name.toLowerCase()); return v ? an.force(v) : dbFieldEmpty(an, f); };
  const eq = (r) => keys.map((f) => { const x = r.get(f.name.toLowerCase()); return x ? an.valuesEqual(x, value(f)) : false; });
  if (table.rows.some((r) => eq(r).includes(null) && !eq(r).includes(false))) return null;
  const same = (r) => eq(r).every(Boolean);
  if (l === 'прочитать' || l === 'read') {
    const row = table.rows.find(same);
    for (const f of fields) { const n = f.name.toLowerCase(), v = row ? row.get(n) || { k: 'unknown', text: title + '.' + f.name } : dbFieldEmpty(an, f); an.jset(rec.props, n, v, 'prop'); }
    an.jset(rec.props, 'выбран', row ? DB_TRUE : DB_FALSE, 'prop');
    dbChanged(an, rec, false);
    rec.readKeys = row ? new Map(keys.map((f) => [f.name, value(f)])) : null;
    return DB_UNDEF;
  }
  // The platform writes it as a set of that record: the module of the set and the subscriptions run. One read by other keys is moved.
  const away = /^(удалить|delete)$/.test(l), one = (key, row) => {
    const set = dbSet(an, db.dir, db.name);
    for (const f of keys) { const item = set.set.filter.get(f.name.toLowerCase()); if (item) { an.jset(item.state, 'значение', key(f)); an.jset(item.state, 'использование', DB_TRUE); } }
    if (row) an.addRow(set, fields.map((f) => [f.name, value(f)]));
    dbWriteSet(an, set, DB_TRUE, node);
  };
  const read = rec.readKeys;
  if (read && !away && !keys.every((f) => an.valuesEqual(read.get(f.name), value(f)) === true)) one((f) => read.get(f.name), false);
  one(value, !away);
  rec.readKeys = away ? null : new Map(keys.map((f) => [f.name, value(f)]));
  an.action('stored', title + (away ? ': удаление записи' : ': запись'), null);
  return DB_UNDEF;
}
