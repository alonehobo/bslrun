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

import { hostRec, hOk } from './bsl-host.mjs';
import { canonRef, mockKey, mockValue, refTypeOf } from './mocks.mjs';
import { mockTables, ofTable, toTable } from './query-run.mjs';
import { mdByFullName, mdFindFull, mdChildren, mdFullName, mdProperty } from './metadata.mjs';
import { newMoment } from './bsl-host-objects.mjs';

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
    const user = (i) => { const u = text(args[i]); return u === null ? null : u; }, at = (u) => rec.of.name + '\u0001' + object + '\u0001' + key + '\u0001' + u;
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
/** The presentation the manager's module makes of a document of the data: ОбработкаПолученияПолейПредставления names the
 *  fields, ОбработкаПолученияПредставления makes the text; { standard: true } — it leaves the standard one, null — not known. */
export function dbPresentation(an, ref, row, module) {
  const fields = module.get('обработкаполученияполейпредставления'), text = module.get('обработкаполученияпредставления'), depth = an.presenting || 0;
  if (depth > 2 || an.cond.length) return null;
  const call = (entry, params) => an.force(an.invokeEntry(module, entry, params.map((p) => (p.arg ? p.arg() : { value: p, ref: null })), false, null));
  an.presenting = depth + 1;
  try {
    const names = an.arrayOf([]), data = an.emptyStruct();
    if (fields) call(fields, [names, dbCell(DB_TRUE)]);
    for (const n of names.items.length ? names.items.map((x) => an.force(x)) : [{ k: 'str', v: 'Ссылка' }, { k: 'str', v: 'Номер' }, { k: 'str', v: 'Дата' }]) {
      if (n.k !== 'str') return null;
      const l = n.v.trim().toLowerCase();
      data.map.set(l, { name: n.v.trim(), value: l === 'ссылка' ? ref : row.get(l) || DB_UNDEF });
    }
    if (!text) return { standard: true };
    const shown = dbCell({ k: 'str', v: '' }), standard = dbCell(DB_TRUE);
    call(text, [data, shown, standard]);
    if (an.force(standard.value).k !== 'bool') return null;
    if (an.force(standard.value).v) return { standard: true };
    const v = an.force(shown.value);
    return v.k === 'str' ? { text: v.v } : null;
  } catch (e) { return null; } finally { an.presenting = depth; }
}
/** The value of a field the export has and the rows of the data do not (the base is of an older version): its empty one. */
export function dbAbsent(an, table, field) {
  if (!an.mocks.emptyTables) return undefined;
  const [kind, name, part] = String(table).split('.'), l = field.toLowerCase(), same = (x) => x.name.toLowerCase() === l;
  if (!name) return undefined;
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
    if (!names.length) continue;
    const at = new Map(names.map((n, i) => [n.toLowerCase(), i])), rank = (c) => at.get(c.toLowerCase()) ?? names.length;
    table.columns.sort((a, b) => rank(a) - rank(b));
  }
  return tables;
}
const dbTable = (an, name) => dbTables(an).get(canonRef(name)) || null;
// A table the run needs and the data do not hold: asked as a query asks.
const dbAsk = (an, kind, name) => { (an.queryGaps ||= new Map()).set(kind + ':' + name.toLowerCase(), { kind, name }); return { k: 'unknown', text: name }; };
const dbSame = (a, b) => !!a && !!b && a.k === 'mdenum' && b.k === 'mdenum' && canonRef(a.text) === canonRef(b.text);

// 'Документ.Заказ.<id>' -> { kind, coll, dir, name }; null: not a reference to an object kept here.
function dbRefParts(text) {
  const own = String(text).split('.');
  if (own.length !== 3) return null;
  const k = DB_KINDS[canonRef(text).split('.')[0]];
  return k ? { kind: k[0], coll: k[1], dir: k[2], name: own[1] } : null;
}
const dbRowOf = (table, ref) => table.rows.find((r) => dbSame(r.get('ссылка'), ref)) || null;

// A reference to what this run deleted.
const dbGone = (an, ref) => !!an.dbDeleted && an.dbDeleted.has(canonRef(ref.text));
/** An attribute of a reference by the tables; undefined: not known here. */
export function dbReference(an, ref, l) {
  const at = dbRefParts(ref.text);
  if (!at) return undefined;
  if (l === 'ссылка' || l === 'ref') return ref;
  if (DB_EMPTY.test(ref.text) || dbGone(an, ref)) return dbDefault(an, at, l);
  const table = dbTable(an, at.kind + '.' + at.name), row = table && dbRowOf(table, ref);
  if (row && row.has(l)) return row.get(l);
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

const DB_FINDERS = { найтипокоду: 'код', findbycode: 'код', найтипонаименованию: 'наименование', findbydescription: 'наименование', найтипореквизиту: '', findbyattribute: '', найтипономеру: 'номер', findbynumber: 'номер' };
export const dbFinder = (l) => Object.hasOwn(DB_FINDERS, l);
/** Справочники.X.НайтиПоКоду(), НайтиПоНаименованию(), НайтиПоРеквизиту(), Документы.X.НайтиПоНомеру(): the reference of a
 *  row of the data, the empty one when there is none; undefined — not known (checked in 1C 8.3.27: a name not exact is a
 *  beginning, letter case and trailing blanks do not count, an empty name searched exactly finds nothing). */
export function dbFind(an, obj, l, given, node) {
  const type = refTypeOf(obj.coll + '.' + obj.name + '.X'), title = type && type.replace('Ссылка.', '.'), by = DB_FINDERS[l], args = [...given];
  if (!title) return undefined;
  const table = dbTable(an, title) || an.assumedTable(title);
  if (!table) return undefined;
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
  const name = at.kind + '.' + at.name + '.' + part.name, table = dbTable(an, name) || an.assumedTable(name);
  if (!table) return dbAsk(an, 'table', name);
  const arr = an.sectionOf(at.kind + 'ТабличнаяЧасть.' + at.name + '.' + part.name, part.attributes);
  const has = new Set(table.columns.map((c) => c.toLowerCase())), number = (r) => { const n = r.get('номерстроки'); return n && n.k === 'num' ? Number(n.v) : 0; };
  for (const r of table.rows.filter((x) => dbSame(x.get('ссылка'), ref)).sort((a, b) => number(a) - number(b)))
    an.addRow(arr, part.attributes.map((a) => [a.name, r.get(a.name.toLowerCase()) || (has.has(a.name.toLowerCase()) ? null : { k: 'unknown', text: name + '.' + a.name })]).filter(([, v]) => v));
  return arr;
}

/** A new object, or that of a reference; undefined: the tables do not hold it. */
export function dbObject(an, coll, name, ref = null) {
  const k = DB_KINDS[coll.toLowerCase()];
  if (!k) return undefined;
  const at = { kind: k[0], coll: k[1], dir: k[2], name }, rec = an.newRec(at.kind + 'Объект.' + name);
  rec.exactType = true;
  rec.db = { ...at, ref };
  an.newSections(rec, { coll: at.coll, name }, at.kind + 'Объект');
  if (!ref) return rec;
  const table = dbTable(an, at.kind + '.' + name), row = table && dbRowOf(table, ref);
  if (!row) { if (!table) dbAsk(an, 'table', at.kind + '.' + name); return undefined; }
  for (const [l, v] of row) if (l !== 'ссылка') rec.props.set(l, v);
  const meta = an.index.objectMeta(at.dir, name);
  rec.names = new Map(meta ? meta.attributes.map((a) => [a.name.toLowerCase(), a.name]) : []);
  for (const part of meta ? meta.tabular : []) rec.props.set(part.name.toLowerCase(), dbSection(an, at, part, ref));
  return rec;
}
export const dbGetObject = (an, ref) => { if (dbGone(an, ref)) return DB_UNDEF; const at = dbRefParts(ref.text); return at && !DB_EMPTY.test(ref.text) ? dbObject(an, at.coll, at.name, ref) : undefined; };

const dbExchange = (an) => { const r = an.newRec('ПараметрыОбменаДанными'); r.exactType = true; r.props.set('загрузка', DB_FALSE); r.props.set('отправитель', DB_UNDEF); return r; };

/** A member of an object with db; undefined: as of any record. */
export function dbMember(an, rec, l, name) {
  const { db } = rec;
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
    const names = [...new Set(['Ссылка', ...meta.attributes.map((a) => a.name)])];
    if (target.k === 'struct') names.push(...meta.tabular.map((t) => t.name), ...(source.db ? ['ДополнительныеСвойства', ...(from.kind === 'Документ' ? ['Движения'] : [])] : []));
    const wanted = target.k === 'struct' ? names.filter((n) => target.map.has(n.toLowerCase())) : names;
    fields = wanted.filter((n) => target.k === 'struct' || !DB_READ_ONLY.has(n.toLowerCase())).map((n) => [n, get(n)]);
  }
  const into = target.k === 'rec' && target.db && !target.db.record ? target.db : null, own = into && metaOf(into);
  if (own) {
    const takes = new Set(own.attributes.map((a) => a.name.toLowerCase()));
    if (from && from.kind === 'Справочник' && into.kind === 'Справочник') refused = ['Родитель', 'Владелец'].filter((n) => !takes.has(n.toLowerCase()));
    fields = fields.filter(([n]) => takes.has(String(n).toLowerCase()) && !DB_READ_ONLY.has(String(n).toLowerCase()));
  }
  return { fields, refused };
}
/** A name of the object's module that means the object: an attribute, a tabular section, a property. */
export function dbOwns(an, self, l) {
  if (l === 'этотобъект' || l === 'thisobject') return true;
  if (self.set) return dbSetProps.has(l);
  if (!self.db) return !!self.valueOf && (l === 'значение' || l === 'value');
  if (/^(ссылка|ref|движения|registerrecords|дополнительныесвойства|additionalproperties|обменданными|dataexchange)$/.test(l)) return true;
  const meta = an.index.objectMeta(self.db.dir, self.db.name);
  return !!meta && (meta.attributes.some((a) => a.name.toLowerCase() === l) || meta.tabular.some((t) => t.name.toLowerCase() === l));
}
export const dbOwnMethod = (l) => /^(этоновый|isnew|метаданные|metadata|модифицированность|modified|записать|write|проверитьзаполнение|checkfilling|количество|count|выгрузить|unload|добавить|add|очистить|clear|загрузить|load|выбран|selected|прочитать|read|удалить|delete|скопировать|copy|заполнить|fill|установитьпометкуудаления|setdeletionmark|установитьновыйномер|setnewnumber|установитьновыйкод|setnewcode)$/.test(l);

// ---------- registers ----------
// The fields of a register's records in the order Выгрузить() gives them.
function dbFields(an, dir, name) {
  const memo = (an.dbFieldsOf ||= new Map()), key = dir + '/' + name.toLowerCase();
  if (memo.has(key)) return memo.get(key);
  const text = ['', ...an.index.source.extensions].map((o) => an.index.source.read(o, dir + '/' + name + '.xml') || '').join('\n');
  const own = (an.index.registerFields(dir, name) || []).filter((f, i, all) => (f.dimension || f.resource === true || f.resource === false) && f.dimension !== undefined && all.findIndex((x) => x.name === f.name) === i);
  const info = dir === 'InformationRegisters', alone = info && !/<WriteMode>\s*RecorderSubordinate/.test(text), periodic = !info || !/<InformationRegisterPeriodicity>\s*Nonperiodical/.test(text);
  const std = [...(periodic ? [{ name: 'Период', types: ['xs:dateTime'] }] : []), ...(alone ? [] : [{ name: 'Регистратор', types: [] }, { name: 'НомерСтроки', types: ['xs:decimal'] }, { name: 'Активность', types: ['xs:boolean'] }]),
    ...(dir === 'AccumulationRegisters' && /<RegisterType>\s*Balance/.test(text) ? [{ name: 'ВидДвижения', types: [], first: { k: 'enum', text: 'ВидДвиженияНакопления.Приход' } }] : [])];
  const rank = (f) => (f.dimension ? 0 : f.resource ? 1 : 2), out = [...std, ...own.sort((a, b) => rank(a) - rank(b))];
  memo.set(key, out);
  return out;
}
const dbFieldEmpty = (an, f) => (!f ? undefined : f.first || (f.name === 'Активность' ? DB_TRUE : f.types.length === 1 ? dbEmpty(an, f.types[0]) : DB_UNDEF));
const dbSetProps = new Set('записывать write отбор filter дополнительныесвойства additionalproperties обменданными dataexchange блокироватьдляизменения lockforupdate'.split(' '));

export function dbSet(an, dir, name, owner = null) {
  const kind = DB_REGISTERS[dir], fields = dbFields(an, dir, name), arr = an.sectionOf(kind + 'НаборЗаписей.' + name, fields);
  for (const f of ['Регистратор', 'НомерСтроки', 'ВидДвижения']) {
    const l = f.toLowerCase(), td = arr.columns.has(l) && mdProperty(an.index.source, { k: 'md', path: [dir, name, 'СтандартныеРеквизиты', f] }, 'тип', false);
    if (td) arr.columnTypes.set(l, td);
  }
  arr.set = { dir, name, kind, owner, props: new Map([['записывать', DB_FALSE], ['блокироватьдляизменения', DB_FALSE]]) };
  const filter = an.newRec('Отбор'), item = (n) => hostRec(an.hostSide(), 'ЭлементОтбора', DB_FILTER, { имя: { k: 'str', v: n }, значение: DB_UNDEF, использование: DB_FALSE });
  const by = fields.some((f) => f.name === 'Регистратор') ? ['Регистратор'] : fields.filter((f) => f.dimension || f.name === 'Период').map((f) => f.name);
  arr.set.filter = new Map(by.map((n) => [n.toLowerCase(), item(n)]));
  for (const [l, x] of arr.set.filter) filter.props.set(l, x);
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
export function dbNewRecord(an, arr, row, kind = '') {
  for (const f of dbFields(an, arr.set.dir, arr.set.name)) {
    const l = f.name.toLowerCase();
    if (row.map.has(l)) continue;
    const v = l === 'виддвижения' && kind ? { k: 'enum', text: 'ВидДвиженияНакопления.' + kind } : f.first || (l === 'активность' ? DB_TRUE : f.types.length === 1 ? dbEmpty(an, f.types[0]) : null);
    if (v) row.map.set(l, { name: f.name, value: v });
  }
  return row;
}
// The rows of the register's table the filter of the set means.
function dbMeant(an, arr) {
  const by = [...arr.set.filter].filter(([, f]) => dbIs(f.state.get('использование'), 'истина')).map(([l, f]) => [l, an.force(f.state.get('значение'))]);
  return (r) => by.every(([l, v]) => { const x = r.get(l); return x ? an.valuesEqual(x, v) === true : false; });
}
/** A method of a set; undefined: as of any table. */
export function dbSetMethod(an, arr, l, args, node) {
  const { set } = arr;
  if (/^(добавитьприход|addreceipt|добавитьрасход|addexpense)$/.test(l) && set.dir === 'AccumulationRegisters') {
    const row = an.addRow(arr, []);
    return dbNewRecord(an, arr, row, /приход|receipt/.test(l) ? 'Приход' : 'Расход');
  }
  if (l === 'выбран' || l === 'selected') return set.props.get('выбран') || DB_FALSE;
  if (l === 'метаданные' || l === 'metadata') return mdByFullName(set.kind + '.' + set.name) || undefined;
  if (l === 'модифицированность' || l === 'modified') return undefined;
  // The table of a set has all the fields of the register in their order, whatever was loaded into it.
  if (l === 'выгрузить' || l === 'unload' || l === 'выгрузитьколонки' || l === 'unloadcolumns') {
    const fields = dbFields(an, set.dir, set.name);
    for (const row of arr.items) {
      dbNewRecord(an, arr, row);
      const cells = fields.map((f) => row.map.get(f.name.toLowerCase()) || { name: f.name, value: dbFieldEmpty(an, f) });
      row.map.clear();
      fields.forEach((f, i) => row.map.set(f.name.toLowerCase(), { ...cells[i], name: f.name }));
    }
    const out = an.collectionMethod(arr, l, node, args);
    // An accumulation register gives the moment of the record too.
    if (!out || out.k !== 'array' || set.dir !== 'AccumulationRegisters' || args.length) return out;
    out.columns = new Map([...out.columns, ['моментвремени', '']]);
    if (out.columnNames) out.columnNames = new Map([...out.columnNames, ['моментвремени', 'МоментВремени']]);
    if (out.columnTypes) out.columnTypes = new Map([...out.columnTypes, ['моментвремени', { k: 'typedesc', types: ['МоментВремени'], text: 'МоментВремени' }]]);
    for (const row of out.items) row.map.set('моментвремени', { name: 'МоментВремени', value: newMoment(an.hostSide(), an.force(row.map.get('период').value), an.force(row.map.get('регистратор').value)) });
    return out;
  }
  if (l === 'прочитать' || l === 'read') {
    const name = set.kind + '.' + set.name, table = dbTable(an, name) || an.assumedTable(name);
    if (!table) return dbAsk(an, 'table', name);
    if (an.cond.length) return { k: 'unknown', text: name };
    const meant = dbMeant(an, arr), rows = table.rows.filter(meant), fields = dbFields(an, set.dir, set.name);
    arr.items.length = 0; arr.conds.length = 0;
    for (const r of rows) an.addRow(arr, fields.map((f) => [f.name, ofTable(r.get(f.name.toLowerCase()))]).filter(([, v]) => v));
    an.jset(set.props, 'выбран', rows.length ? DB_TRUE : DB_FALSE);
    return DB_UNDEF;
  }
  if (l === 'записать' || l === 'write') { if (an.cond.length) return undefined; dbWriteSet(an, arr, hOk(args[0]) ? an.force(args[0]) : DB_TRUE, node); return DB_UNDEF; }
  return undefined;
}

// A parameter an event hands on: the module's handler and each subscription see what the one before left in it.
const dbCell = (value) => { const cell = { value }; cell.arg = () => ({ value: cell.value, ref: (v) => { cell.value = v; } }); return cell; };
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
    if (certain) dbPut(an, name, fields.map((f) => f.name), [...(replace.k === 'bool' && !replace.v ? table.rows : table.rows.filter((r) => !meant(r))), ...rows]);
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
  an.action('stored', title + (posting ? ': проведение' : undo ? ': отмена проведения' : ': запись'), node);
  return true;
}
const dbClearMoves = (moves, an) => { for (const s of DB_MOVES.items(null, moves)) { s.items.length = 0; s.conds.length = 0; an.jset(s.set.props, 'записывать', DB_TRUE); } };

/** The other methods of an object; undefined: not one of them. */
export function dbObjectMethod(an, rec, l, args, node) {
  const { db } = rec, doc = dbDocument(db);
  if (an.cond.length) return undefined;
  if (l === 'удалить' || l === 'delete') return dbDelete(an, rec, node);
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
  if (!dir || !params || params.k !== 'struct') return undefined;
  const title = (kind === 'Catalog' ? 'Справочник.' : 'РегистрСведений.') + owner, by = [];
  for (const f of params.map.values()) for (const m of text('FunctionalOptionsParameters', f.name).matchAll(/<xr:Item[^>]*>([^<]+)</g)) {
    const [k, o, , d] = m[1].trim().split('.');
    if (k === kind && o === owner) by.push([(d || 'Ссылка').toLowerCase(), an.force(f.value)]);
  }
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
/** ОбщегоНазначения.ИдентификаторОбъектаМетаданных: the row of the catalog given for the full name; undefined: its code is run. */
export function dbMetadataId(an, what) {
  if (!what || !dbOn(an)) return undefined;
  const full = dbMetadataName(what);
  const table = full && dbTable(an, 'Справочник.ИдентификаторыОбъектовМетаданных');
  const row = table && table.rows.find((r) => { const n = r.get('полноеимя'); return n && n.k === 'str' && n.v.toLowerCase() === full.toLowerCase(); });
  if (row) return row.get('ссылка');
  // Not among the data: a reference of its own, the same for the same object.
  const md = full && mdFindFull(an.index.source, full);
  if (!md || !an.mocks.emptyTables) return undefined;
  const ref = { k: 'mdenum', text: 'Справочники.ИдентификаторыОбъектовМетаданных.' + an.newId() }, name = { k: 'str', v: full };
  const title = mdProperty(an.index.source, md, 'синоним', false), kind = full.slice(0, full.indexOf('.')), own = md.path[md.path.length - 1], shown = title && title.k === 'str' && title.v ? title.v : own;
  const s = (v) => ({ k: 'str', v }), empty = (DB_KINDS[kind.toLowerCase()] || [])[1], none = { k: 'mdenum', text: 'Справочники.ИдентификаторыОбъектовМетаданных.ПустаяСсылка' };
  const cells = [['Ссылка', ref], ['ПолноеИмя', name], ['ПометкаУдаления', DB_FALSE], ['Имя', s(own)], ['Синоним', s(shown)], ['ПолныйСиноним', s(kind + '. ' + shown)], ['Наименование', s(shown + ' (' + kind + ')')],
    ['ЗначениеПустойСсылки', empty ? { k: 'mdenum', text: empty + '.' + own + '.ПустаяСсылка' } : DB_UNDEF], ['БезДанных', DB_FALSE], ['НоваяСсылка', none], ['Родитель', none], ['Предопределенный', DB_FALSE], ['ИмяПредопределенныхДанных', s('')]];
  dbPut(an, 'Справочник.ИдентификаторыОбъектовМетаданных', cells.map(([n]) => n), [...(table ? table.rows : []), new Map(cells.map(([n, v]) => [n.toLowerCase(), v]))]);
  an.action('assumed', 'Идентификаторы объектов метаданных, которых нет в данных, условные');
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
