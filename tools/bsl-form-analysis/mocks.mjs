// Mock data sets: values the analysis uses where the code reads data it
// cannot know statically. A mock set is plain JSON (every section optional):
//   data        { "Объект.Статус": "Перечисления.СтатусыЗаявок.Согласована",
//                 "Объект.Ссылка": "<заполнено>", "Объект.Товары": [ { "Количество": 1 } ] }
//   options     { "ИспользоватьОбменЭД": true }        functional options
//   roles       { "ПолныеПрава": false }               РольДоступна; unlisted roles follow fullRights
//   fullRights  true|false                              ПравоДоступа and unlisted roles (default true)
//   conditions  { "<condition text from the code>": true }
//   calls       { "<call text from the code>": <value> }
//   environment { "СтандартныеПодсистемыПовтИсп.ЭтоСеансДлительнойОперации": false }
//               functions without arguments fixed by the session (see SESSION_FACTS)
//   evals       { "ОбщийМодуль.Функция(\"Х\", 1, Справочники.Валюты.Рубль)": <value> }
//               results of functions of common modules and managers computed in the
//               base (db-collect: the call with these argument values, rolled back)
//   objects     { "Справочники.Договоры.Поставка": { "ВидДоговора": "Перечисления.ВидыДоговоров.СПоставщиком" } }
//               the attributes of referenced objects: Объект.Договор.ВидДоговора and
//               ОбщегоНазначения.ЗначениеРеквизитаОбъекта(Объект.Договор, "ВидДоговора") read them
//   forms       { "Справочник.Контрагенты.ФормаВыбора": "Справочники.Контрагенты.Ромашка" }
//               what a form opened by the code returns (its choice or close result):
//               ОткрытьФорму with a continuation or a choice, ОткрытьФормуАсинх
//   properties  [ { "name": "Цвет", "title": "Цвет", "type": "Строка|Число|Булево|Дата|Справочник.X|Перечисление.X" } ]
//               additional attributes (BSP properties) of the object: one field each
//               in the placement group of УправлениеСвойствами.ПриСозданииНаСервере
//   contactKinds [ "EmailПартнера", { "name": "Skype", "title": "Skype" } ]
//               the contact information kinds shown, instead of the predefined
//               kinds of the owner's group of Справочник.ВидыКонтактнойИнформации
//   changeProhibited true|false                         ДатыЗапретаИзменения: a closed period
//               makes the form read only (ОбъектПриЧтенииНаСервере)
//   files       { "C:\\Обмен\\заказ.xml": "текст" | { base64 } | { text, encoding } | null }
//               the files a run sees; "C:\\Обмен\\" (a slash at the end) is an empty folder. With files
//               given one that is not there fails as in 1C; without, it is asked
//   http        { "GET https://сервер/адрес": { status, headers, body } | "текст" | { error } }
//               responses by method and address (* — any part); one not given is asked
//   now         "2026-01-31T10:00:00+03:00"             ТекущаяДата and the rest of the clock
//   display     { "Объект.Номер": "00УП-000001" }       text shown in the field bound to that
//               attribute (what the form shows for a stored object); values the code assigns win
//   filledByBase true                                    `data` holds a new object as the base filled it
//               (db-collect: fill values and ОбработкаЗаполнения ran in 1C, rolled back):
//               the analysis does not run ОбработкаЗаполнения itself
// Strings: "Перечисления.X.Y" / "Справочники.X.Y" / ... are metadata values,
// "<заполнено>" a filled reference, "<пусто>" an empty one, "<неизвестно>" a value
// the code computes and the analysis cannot (a handler's result), "дд.ММ.гггг[ чч:мм:сс]"
// a date; other strings are strings.
// Call time only: form-interpreter.mjs imports this module.
import { Entries, mapKeyName, show } from './form-interpreter.mjs';
import { typeDescriptionOf, typeName } from './query-result-types.mjs';
import { zoneShift, zoneShiftLocal } from './bsl-timezone.mjs';

export const UNKNOWN_VALUE = '<неизвестно>';
const MD_PREFIX = /^(Перечисления|Справочники|Документы|ПланыВидовХарактеристик|ПланыСчетов|ПланыВидовРасчета|БизнесПроцессы|Задачи|ПланыОбмена|Enums|Catalogs|Documents|Перечисление|Справочник|Документ|ПланВидовХарактеристик|ПланСчетов|ПланВидовРасчета|БизнесПроцесс|Задача|ПланОбмена)\./;

// type (optional): the value's type in the metadata as Form.xml writes it
// (xs:string): a string attribute keeps a text that looks like a date or a reference.
// Types with no ИмяТипа of XMLТип but known to the serializer: a key of a register's record, a manager of a constant, an object of a report.
const MOCK_KIND_RU = { InformationRegister: 'РегистрСведений', AccumulationRegister: 'РегистрНакопления', AccountingRegister: 'РегистрБухгалтерии', CalculationRegister: 'РегистрРасчета', Constant: 'Константа',
  DocumentJournal: 'ЖурналДокументов', Report: 'Отчет', DataProcessor: 'Обработка', Catalog: 'Справочник', Document: 'Документ' };
const MOCK_PART_RU = { RecordKey: 'КлючЗаписи', RecordSet: 'НаборЗаписей', Manager: 'Менеджер', Object: 'Объект' };
const mockTypeName = (xml) => {
  const m = /^([A-Z]\w+?)(RecordKey|RecordSet|Manager|Object)\.(.+)$/.exec(xml);
  return m && MOCK_KIND_RU[m[1]] ? MOCK_KIND_RU[m[1]] + MOCK_PART_RU[m[2]] + '.' + m[3] : typeName(xmlName(xml));
};
const xmlName = (t) => (/\./.test(t) ? 'cfg:' + t : /^(string|decimal|boolean|dateTime|base64Binary)$/.test(t) ? 'xs:' + t : 'v8:' + t);
// { $qfcTyped: 'tree', columns: [Имя, …], rows: [{ Колонка: …, $rows: [rows below] }] } — ДеревоЗначений.
function mockTree(v) {
  const names = (v.columns || []).map(String), columns = new Map(names.map((c) => [c.toLowerCase(), '']));
  const tree = { k: 'rec', type: 'ДеревоЗначений', calls: [], items: [], itemConds: [], props: new Map(), exactType: true, shown: 'ДеревоЗначений', isTree: true, holder: { columns, columnNames: new Map(names.map((c) => [c.toLowerCase(), c])) } };
  const hidden = (row, name, value) => Object.defineProperty(row, name, { value, writable: true, configurable: true, enumerable: false });
  const rowsOf = (list, parentRow) => {
    const rows = { k: 'array', items: [], conds: [], tabular: true, treeRows: true, columns, tree, parentRow };
    for (const r of list || []) {
      const row = { k: 'struct', columns, map: new Map(names.map((c) => [c.toLowerCase(), { name: c, value: mockValue(r && Object.prototype.hasOwnProperty.call(r, c) ? r[c] : null) }])) };
      hidden(row, 'owner', rows); hidden(row, 'treeChildren', rowsOf(r.$rows, row));
      rows.items.push(row); rows.conds.push(null);
    }
    return rows;
  };
  tree.treeTop = rowsOf(v.rows, null);
  return tree;
}

export function mockValue(v, type) {
  if (v === null || v === undefined) return { k: 'undef' };
  if (typeof v === 'boolean') return { k: 'bool', v };
  if (typeof v === 'number') return { k: 'num', v };
  if (typeof v === 'string') {
    if (v === '<заполнено>' || v === '<filled>') return { k: 'enum', text: '<заполнено>', mock: true };
    if (v === '<пусто>' || v === '<empty>') return { k: 'undef', mock: true };
    if (v === UNKNOWN_VALUE || v === '<unknown>') return { k: 'unknown', text: 'значение, вычисленное кодом' };
    if (type && /^xs:string$/i.test(type)) return { k: 'str', v };
    if (MD_PREFIX.test(v)) return { k: 'mdenum', text: v };
    const date = dateDigits(v);
    if (date) return { k: 'date', v: date };
    return { k: 'str', v };
  }
  if (Array.isArray(v)) return { k: 'array', items: v.map(mockValue), conds: v.map(() => null) };
  // { $qfcTyped: 'string', value }: a string that looks like a reference or a date, in a cell of a table too.
  if (v && v.$qfcTyped === 'string') return { k: 'str', v: String(v.value ?? '') };
  if (v && v.$qfcTyped === 'ref') return mockValue(v.value);
  // { $qfcTyped: 'map', value: [[Ключ, Значение], …] or [{ key, value }, …] } — Соответствие
  // (a key "Справочник.X.Метка" is a reference); { $qfcTyped: 'table', columns?, rows: [{ Колонка: … }] } — ТаблицаЗначений.
  if (v && v.$qfcTyped === 'map' && Array.isArray(v.value)) {
    const map = new Entries();
    for (const pair of v.value) {
      const [k, x] = Array.isArray(pair) ? pair : [pair && pair.key, pair && pair.value];
      const key = mockValue(k);
      map.set(mapKeyName(key), { name: key.k === 'str' ? key.v : show(key), key, value: mockValue(x) });
    }
    return { k: 'struct', isMap: true, map };
  }
  // { $qfcTyped: 'null' } — Null; { $qfcTyped: 'uuid', value } — УникальныйИдентификатор.
  if (v && v.$qfcTyped === 'null') return { k: 'null' };
  if (v && v.$qfcTyped === 'uuid') { const id = String(v.value).toLowerCase(); return { k: 'rec', type: 'УникальныйИдентификатор', text: 'Новый УникальныйИдентификатор', props: new Map(), calls: [], items: [], itemConds: [], exactType: true, uuid: id }; }
  // { $qfcTyped: 'storage', value } — ХранилищеЗначения with the value.
  if (v && v.$qfcTyped === 'storage') return { k: 'rec', type: 'ХранилищеЗначения', text: 'Новый ХранилищеЗначения', props: new Map(), calls: [], items: [], itemConds: [], exactType: true, shown: 'ХранилищеЗначения', stored: mockValue(v.value) };
  // { $qfcTyped: 'type', value: 'CatalogRef.Склады' } — Тип by its XML name.
  if (v && v.$qfcTyped === 'type') { const name = mockTypeName(String(v.value)); return name ? { k: 'type', name } : { k: 'unknown', text: 'Тип ' + v.value }; }
  // { $qfcTyped: 'types', value: ['CatalogRef.Склады', 'string', …], number?: [digits, fraction, nonnegative], string?: [length, fixed], date? } —
  // ОписаниеТипов by the XML names of its types.
  if (v && v.$qfcTyped === 'types' && Array.isArray(v.value)) {
    const n = v.number, s = v.string, types = v.value.map(xmlName);
    return typeDescriptionOf({ types, quals: { ...(n ? { num: { digits: n[0], frac: n[1], nonNegative: !!n[2] } } : {}), ...(s ? { str: { length: s[0], fixed: !!s[1] } } : {}), ...(v.date ? { date: v.date } : {}) } });
  }
  // { $qfcTyped: 'list', value: [[Значение, Представление, Пометка], …] } — СписокЗначений.
  if (v && v.$qfcTyped === 'list' && Array.isArray(v.value)) {
    const items = v.value.map((x) => { const [value, text, mark] = Array.isArray(x) ? x : [x]; return { k: 'struct', listItem: true, map: new Map([['значение', { name: 'Значение', value: mockValue(value) }],
      ['представление', { name: 'Представление', value: { k: 'str', v: String(text ?? '') } }], ['пометка', { name: 'Пометка', value: { k: 'bool', v: !!mark } }]]) }; });
    return { k: 'array', valueList: true, items, conds: items.map(() => null) };
  }
  if (v && v.$qfcTyped === 'table' && Array.isArray(v.rows)) {
    const names = Array.isArray(v.columns) ? v.columns.map(String) : [...new Set(v.rows.flatMap((r) => Object.keys(r || {})))];
    const columns = new Map(names.map((c) => [c.toLowerCase(), '']));
    const items = v.rows.map((r) => ({ k: 'struct', columns,
      map: new Map(names.map((c) => [c.toLowerCase(), { name: c, value: mockValue(r && Object.prototype.hasOwnProperty.call(r, c) ? r[c] : null) }])) }));
    return { k: 'array', items, conds: items.map(() => null), tabular: true, valueTable: true, columns, columnNames: new Map(names.map((c) => [c.toLowerCase(), c])) };
  }
  if (v && v.$qfcTyped === 'tree' && Array.isArray(v.rows)) return mockTree(v);
  if (typeof v === 'object') {
    const map = new Map();
    for (const [key, x] of Object.entries(v)) map.set(key.toLowerCase(), { name: key, value: mockValue(x) });
    return { k: 'struct', map };
  }
  return { k: 'undef' };
}

// Kept per text: the analysis asks for the keys of the same paths and conditions again and again.
const normed = new Map();
const norm = (s) => {
  const t = String(s);
  let k = normed.get(t);
  if (k === undefined) {
    // Spaces next to brackets, commas and dots do not matter: Ф( "Х" ) is Ф("Х").
    k = t.replace(/\s+/g, ' ').trim().replace(/ ?([()[\],.]) ?/g, '$1').toLowerCase();
    if (normed.size > 50000) normed.clear();
    normed.set(t, k);
  }
  return k;
};

// The session a form opens in: values of functions fixed before the form opens,
// whose code the analysis does not run (Модуль.Функция without arguments -> value;
// "<неизвестно>" — made by the session's start, not known here). A data set's
// `environment` adds to them and replaces them; values read from the base (evals) win.
export const SESSION_FACTS = {
  // A form opens in a user's session, not in a long operation's background job.
  'СтандартныеПодсистемыПовтИсп.ЭтоСеансДлительнойОперации': false,
  // The client's parameters are made by the start of the session (ПередНачаломРаботыСистемы), before any form.
  'СтандартныеПодсистемыКлиентПовтИсп.ПараметрыРаботыКлиентаПриЗапуске': UNKNOWN_VALUE,
  'СтандартныеПодсистемыКлиентПовтИсп.ПараметрыРаботыКлиента': UNKNOWN_VALUE,
};

// The parts of a normalized condition joined by the word `op` ('и', 'или')
// outside brackets and string literals; one part when there is no such join.
// Normalized text has no spaces at brackets: «А)и(Б».
function topLevelParts(text, op) {
  const parts = [];
  let depth = 0, quoted = false, from = 0;
  const edge = (c) => c === undefined || c === ' ' || c === '(' || c === ')';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') quoted = !quoted;
    else if (quoted) continue;
    else if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (depth === 0 && i > 0 && text.startsWith(op, i) && edge(text[i - 1]) && edge(text[i + op.length]) && text[i - 1] !== '(' && text[i + op.length] !== ')') {
      parts.push(text.slice(from, i)); from = i + op.length; i += op.length - 1;
    }
  }
  parts.push(text.slice(from));
  return parts.map((p) => p.trim()).filter(Boolean);
}

// Whether the whole text is one bracketed expression: (А ИЛИ Б), not (А) И (Б).
function wrapped(text) {
  if (text[0] !== '(' || text[text.length - 1] !== ')') return false;
  let depth = 0, quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') quoted = !quoted;
    else if (quoted) continue;
    else if (ch === '(') depth++;
    else if (ch === ')' && --depth === 0 && i < text.length - 1) return false;
  }
  return true;
}

// «А И Б» answered Истина answers А and Б Истина; «А ИЛИ Б» answered Ложь answers
// both Ложь: a part asked on its own later agrees with the answer given.
function impliedConditions(conditions) {
  const out = new Map(conditions);
  const add = (key, value) => {
    while (wrapped(key)) key = key.slice(1, -1).trim();
    if (!out.has(key)) out.set(key, value);
    const parts = topLevelParts(key, value ? 'и' : 'или');
    if (parts.length > 1) for (const p of parts) add(p, value);
  };
  for (const [k, v] of conditions) if (typeof v === 'boolean') { const parts = topLevelParts(k, v ? 'и' : 'или'); if (parts.length > 1) for (const p of parts) add(p, v); }
  return out;
}

function identifiersOf(given) {
  const byRef = new Map(), byId = new Map();
  for (const [ref, id] of Object.entries(given && typeof given === 'object' ? given : {})) {
    const text = refSpelling(ref), key = String(id).toLowerCase();
    if (!/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/.test(key)) continue;
    byRef.set(canonRef(text), key);
    byId.set(canonRef(text).split('.').slice(0, 2).join('.') + '|' + key, text);
  }
  return { byRef, byId };
}
const REF_ID = /\.([\da-f]{8}-?[\da-f]{4}-?[\da-f]{4}-?[\da-f]{4}-?[\da-f]{12})$/i;
const dashed = (id) => id.toLowerCase().replace(/^(.{8})-?(.{4})-?(.{4})-?(.{4})-?(.{12})$/, '$1-$2-$3-$4-$5');
export const ZERO_ID = '00000000-0000-0000-0000-000000000000';
/** The identifier of a reference by its text; null: not known (a name the data give no identifier for). */
export function refId(mocks, text) {
  if (/\.(ПустаяСсылка|EmptyRef)(\(\))?$/i.test(text)) return ZERO_ID;
  const m = REF_ID.exec(text);
  return m ? dashed(m[1]) : (mocks.identifiers && mocks.identifiers.byRef.get(canonRef(text))) || null;
}
/** The reference of a collection's object («Справочники.Валюты») by its identifier. */
export function refById(mocks, owner, id) {
  const key = dashed(String(id).trim());
  if (!/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/.test(key)) return null;
  const text = key === ZERO_ID ? owner + '.ПустаяСсылка' : (mocks.identifiers && mocks.identifiers.byId.get(canonRef(owner) + '|' + key)) || owner + '.' + key;
  return { k: 'mdenum', text };
}

// common: { "Справочник.Склады": { Поле: value } } — the value of a field in the rows of the table that do not give it:
// what most rows have alike (empty fields first of all) is written once.
export function unpackMocks(set) {
  if (!set || !set.common || !set.tables) return set;
  const { common, ...rest } = set, tables = {};
  for (const [name, rows] of Object.entries(set.tables)) tables[name] = common[name] && Array.isArray(rows) ? rows.map((r) => ({ ...structuredClone(common[name]), ...r })) : rows;
  return { ...rest, tables };
}
const COMMON_ROWS = 4;
export function packMocks(set) {
  const m = unpackMocks(set);
  if (!m || !m.tables) return m;
  const common = {}, tables = {};
  for (const [name, rows] of Object.entries(m.tables)) {
    tables[name] = rows;
    if (!Array.isArray(rows) || rows.length < COMMON_ROWS) continue;
    const own = {};
    for (const f of Object.keys(rows[0])) {
      const met = new Map();
      // A field one of the rows lacks is not known there: it has no common value.
      if (!rows.every((r) => { if (!Object.prototype.hasOwnProperty.call(r, f)) return false; const k = JSON.stringify(r[f]); met.set(k, (met.get(k) || 0) + 1); return true; })) continue;
      const [value, n] = [...met].reduce((a, b) => (b[1] > a[1] ? b : a));
      if (n * 2 > rows.length) own[f] = value;
    }
    if (!Object.keys(own).length) continue;
    common[name] = Object.fromEntries(Object.entries(own).map(([f, v]) => [f, JSON.parse(v)]));
    tables[name] = rows.map((r) => Object.fromEntries(Object.entries(r).filter(([f, v]) => own[f] === undefined || own[f] !== JSON.stringify(v))));
  }
  return { ...m, tables, ...(Object.keys(common).length ? { common } : {}) };
}

export function compileMocks(set) {
  const m = unpackMocks(set) || {};
  const lower = (o) => new Map(Object.entries(o || {}).map(([k, v]) => [norm(k), v]));
  return {
    environment: lower({ ...SESSION_FACTS, ...(m.environment || {}) }),
    data: lower(m.data),
    options: lower(m.options),
    roles: lower(m.roles),
    conditions: impliedConditions(lower(m.conditions)),
    calls: lower(m.calls),
    values: lower(m.values),
    evals: lower(m.evals),
    forms: lower(m.forms),
    objects: new Map(Object.entries(m.objects || {}).map(([k, v]) => [canonRef(k), lower(v)])),
    display: Object.entries(m.display || {}).map(([path, text]) => ({ path, text: String(text) })),
    fullRights: m.fullRights !== false,
    properties: Array.isArray(m.properties) ? m.properties : null,
    contactKinds: Array.isArray(m.contactKinds) ? m.contactKinds : null,
    filled: m.filledByBase === true,
    // The base's tables a query runs over (query-run.mjs): { "Документ.Заказ": [{ Поле: value }] }.
    tables: m.tables && typeof m.tables === 'object' && (Object.keys(m.tables).length || m.emptyTables === true) ? m.tables : null,
    // Identifiers of references written by a name (predefined items): { "Справочники.X.Имя": "uuid" }, both ways.
    identifiers: identifiersOf(m.identifiers),
    // A table of the configuration the set does not hold is an empty one (named among the actions), not a question.
    emptyTables: m.emptyTables === true,
    // Tables some rows of which have only the fields a query named ($read.some of mock-fill.mjs): table -> those fields.
    partial: m.$read && m.$read.some ? new Map(Object.entries(m.$read.some).map(([k, v]) => [k, new Set(v)])) : null,
    // References the base has no object by (broken ones): ["Справочники.Склады.<id>"].
    gone: Array.isArray(m.gone) ? new Set(m.gone.map((x) => canonRef(String(x)))) : null,
    // The subscriptions to events of objects written: false — none is run, { Имя: false } — not that one.
    subscriptions: m.subscriptions === false || (m.subscriptions && typeof m.subscriptions === 'object') ? m.subscriptions : null,
    // The kinds of references as the base orders them: ["Документ.Заказ", "Документ.Оплата"].
    typeOrder: Array.isArray(m.typeOrder) ? m.typeOrder.map((x) => canonRef(/\./.test(x) ? x : 'Документ.' + x)) : null,
    // No tables given: made up with the simplest values ({ rows }, query-gen.mjs).
    generate: m.generate && typeof m.generate === 'object' ? m.generate : null,
    // The files a run sees and the responses HTTP gives (bsl-files.mjs); null — none given: asked.
    files: m.files && typeof m.files === 'object' ? m.files : null,
    http: m.http && typeof m.http === 'object' ? m.http : null,
    // The clock of a run: { local, universal, ms } or null (ТекущаяДата is data of the data set).
    now: mockClock(m.now, m.timezone),
    timezone: typeof m.timezone === 'string' ? m.timezone.trim() : '',
    empty: !m.environment && !m.data && !m.options && !m.roles && !m.conditions && !m.calls && !m.evals && !m.objects && !m.forms && !m.display && !m.properties && !m.contactKinds && m.changeProhibited === undefined && m.fullRights === undefined && !m.tables && !m.generate,
  };
}

// now: "2026-01-31T10:00:00+03:00", «31.01.2026 10:00:00» (the zone of this computer) or a number of
// milliseconds; without a zone the universal time is by this computer's.
// timezone: the zone of the session (Europe/Moscow), the local time without a zone of its own is by it.
export function mockClock(now, timezone = '') {
  if (now === null || now === undefined || now === '') return null;
  const digits = (d) => d.toISOString().slice(0, 19).replace(/\D/g, '');
  const zone = typeof now === 'string' ? /(Z|[+-]\d\d:?\d\d)\s*$/i.exec(now) : null;
  if (zone) {
    const z = zone[1].toUpperCase();
    const shift = z === 'Z' ? 0 : (z[0] === '-' ? -1 : 1) * (Number(z.slice(1, 3)) * 60 + Number(z.slice(-2)));
    const local = dateDigits(now.slice(0, zone.index).replace(/\.\d+$/, ''));
    if (!local) return null;
    const ms = Date.UTC(+local.slice(0, 4), +local.slice(4, 6) - 1, +local.slice(6, 8), +local.slice(8, 10), +local.slice(10, 12), +local.slice(12, 14)) - shift * 60000;
    return { local, universal: digits(new Date(ms)), ms: ms + CLOCK_ZERO, zone: 'GMT' + (shift ? z.slice(0, 3) + ':' + z.slice(-2) : '') };
  }
  let t;
  if (typeof now === 'number') t = new Date(now);
  else { const d = dateDigits(now); if (!d) return null; t = new Date(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), +d.slice(8, 10), +d.slice(10, 12), +d.slice(12, 14)); }
  if (timezone && zoneShift(timezone, 0) != null) {
    const own = t.getTime() - t.getTimezoneOffset() * 60000, ms = typeof now === 'number' ? now : own - zoneShiftLocal(timezone, own) * 1000;
    return { local: digits(new Date(ms + zoneShift(timezone, ms) * 1000)), universal: digits(new Date(ms)), ms: ms + CLOCK_ZERO };
  }
  return { local: digits(new Date(t.getTime() - t.getTimezoneOffset() * 60000)), universal: digits(t), ms: t.getTime() + CLOCK_ZERO };
}
// ТекущаяУниверсальнаяДатаВМиллисекундах counts from 01.01.0001.
const CLOCK_ZERO = 62135596800000;

export const mockKey = norm;

// One spelling of a metadata value: Справочник.Валюты.Рубль (ПредопределенноеЗначение),
// Справочники.Валюты.Рубль (the manager, a data set) and Catalog.Валюты.Рубль are
// the same reference; Enum.X.EnumValue.Y is Перечисления.X.Y. Lower case.
// Tables without a prototype: a name such as «constructor» finds nothing.
const COLLECTION_OF = Object.assign(Object.create(null), {
  'перечисление': 'перечисления', 'enum': 'перечисления', 'enums': 'перечисления',
  'справочник': 'справочники', 'catalog': 'справочники', 'catalogs': 'справочники',
  'документ': 'документы', 'document': 'документы', 'documents': 'документы',
  'планвидовхарактеристик': 'планывидовхарактеристик', 'chartofcharacteristictypes': 'планывидовхарактеристик', 'chartsofcharacteristictypes': 'планывидовхарактеристик',
  'плансчетов': 'планысчетов', 'chartofaccounts': 'планысчетов', 'chartsofaccounts': 'планысчетов',
  'бизнеспроцесс': 'бизнеспроцессы', 'businessprocess': 'бизнеспроцессы', 'businessprocesses': 'бизнеспроцессы', 'задача': 'задачи', 'task': 'задачи', 'tasks': 'задачи',
  'планобмена': 'планыобмена', 'exchangeplan': 'планыобмена', 'exchangeplans': 'планыобмена',
  'планвидоврасчета': 'планывидоврасчета', 'chartofcalculationtypes': 'планывидоврасчета', 'chartsofcalculationtypes': 'планывидоврасчета',
});
// The same reference as a data set writes it: Перечисление.X.Y -> Перечисления.X.Y.
const PLURAL = Object.assign(Object.create(null), { 'бизнеспроцессы': 'БизнесПроцессы', 'задачи': 'Задачи', 'планыобмена': 'ПланыОбмена', 'перечисления': 'Перечисления', 'справочники': 'Справочники', 'документы': 'Документы', 'планывидовхарактеристик': 'ПланыВидовХарактеристик', 'планысчетов': 'ПланыСчетов', 'планывидоврасчета': 'ПланыВидовРасчета' });
export function refSpelling(text) {
  const t = String(text).trim().replace(/^Enum\.([^.]+)\.EnumValue\./i, 'Перечисления.$1.');
  const i = t.indexOf('.');
  const c = i > 0 ? COLLECTION_OF[t.slice(0, i).toLowerCase()] || t.slice(0, i).toLowerCase() : null;
  return c && PLURAL[c] ? PLURAL[c] + t.slice(i) : t;
}

const canonKnown = new Map();
export function canonRef(text) {
  let t = canonKnown.get(text);
  if (t !== undefined) return t;
  t = canonOf(text);
  if (canonKnown.size > 200000) canonKnown.clear();
  canonKnown.set(text, t);
  return t;
}
function canonOf(text) {
  let t = String(text).trim().replace(/^enum\.([^.]+)\.enumvalue\./i, 'перечисления.$1.').toLowerCase();
  const i = t.indexOf('.');
  if (i > 0 && COLLECTION_OF[t.slice(0, i)]) t = COLLECTION_OF[t.slice(0, i)] + t.slice(i);
  return t;
}

// A number as a field shows it: groups of digits by a non-breaking space, a decimal comma.
export function numberText(n) {
  const [whole, frac] = Math.abs(n).toFixed(6).replace(/\.?0+$/, '').split('.');
  return (n < 0 ? '-' : '') + whole.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0') + (frac ? ',' + frac : '');
}

// Dates: a date value holds «ГГГГММДДччммсс» like the code's literal '20260929'.
// The data set and the fields write «дд.ММ.гггг[ ч:мм[:сс]]».
export const EMPTY_DATE = '00010101000000';
// An answer of «Вычислить значение» (evaluateAt): a number, a boolean, a date
// ({ date: 'ДД.ММ.ГГГГ' or ISO }), null (Неопределено) or a text; «<пусто>» is
// Неопределено too.
// name: the question's text — what an answer «Неизвестно» leaves the value called.
export function answerValue(given, name) {
  if (given && given.$qfcTyped === 'formRows' && Array.isArray(given.rows)) {
    const items = given.rows.map(row => ({ k: 'struct', stoppedRowId: answerValue(row.id, 'идентификатор строки'),
      map: new Map(Object.entries(row.fields || {}).map(([key, value]) => [key.toLowerCase(), { name: key, value: answerValue(value, key) }])) }));
    return { k: 'array', items, conds: items.map(() => null), tabular: true };
  }
  if (name && (given === UNKNOWN_VALUE || given === '<unknown>')) return { k: 'unknown', text: name };
  if (given && typeof given === 'object' && typeof given.value === 'string') {
    if (given.$qfcTyped === 'string') return { k: 'str', v: given.value };
    if (given.$qfcTyped === 'ref') return mockValue(given.value);
  }
  if (given === null) return { k: 'undef' };
  if (typeof given === 'number') return { k: 'num', v: given };
  if (typeof given === 'boolean') return { k: 'bool', v: given };
  if (given && typeof given === 'object' && typeof given.date === 'string') {
    const d = dateDigits(given.date);
    return d ? { k: 'date', v: d } : { k: 'undef' };
  }
  return mockValue(given, 'xs:string');
}

export function dateDigits(text) {
  const p = (x) => String(Number(x || 0)).padStart(2, '0');
  // ГГГГ-ММ-ДД[Тчч:мм[:сс]] as well (what a date input and XML give).
  const iso = /^\s*(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?)?\s*$/.exec(String(text));
  if (iso) return iso[1] + p(iso[2]) + p(iso[3]) + p(iso[4]) + p(iso[5]) + p(iso[6]);
  const m = /^\s*(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?\s*$/.exec(String(text));
  if (!m) return null;
  return m[3] + p(m[2]) + p(m[1]) + p(m[4]) + p(m[5]) + p(m[6]);
}
export const literalDate = (digits) => (String(digits) + '00000000000000').slice(0, 14);
export function dateText(digits) {
  const d = literalDate(digits);
  if (d === EMPTY_DATE) return '';
  const time = d.slice(8);
  return d.slice(6, 8) + '.' + d.slice(4, 6) + '.' + d.slice(0, 4) + (time === '000000' ? '' : ' ' + d.slice(8, 10) + ':' + d.slice(10, 12) + ':' + d.slice(12));
}
// Seconds and back, in UTC: the code adds seconds to dates. Month from 0,
// overflowing parts carry; years below 100 stay (Date.UTC would add 1900).
export function utcSeconds(y, mo, d = 1, h = 0, mi = 0, s = 0) {
  const t = new Date(0);
  t.setUTCFullYear(y, mo, d);
  t.setUTCHours(h, mi, s, 0);
  return t.getTime() / 1000;
}
export function dateSeconds(digits) {
  const d = literalDate(digits);
  return utcSeconds(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), +d.slice(8, 10), +d.slice(10, 12), +d.slice(12));
}
// There is no date before 01.01.0001: what comes earlier is the empty one.
export function secondsDate(s) {
  if (s < -62135596800) return EMPTY_DATE;
  const t = new Date(s * 1000);
  const p = (x, n = 2) => String(x).padStart(n, '0');
  return p(t.getUTCFullYear(), 4) + p(t.getUTCMonth() + 1) + p(t.getUTCDate()) + p(t.getUTCHours()) + p(t.getUTCMinutes()) + p(t.getUTCSeconds());
}

// The type of a reference as ТипЗнч gives it: Документы.X.<имя> -> ДокументСсылка.X.
const REF_TYPE = Object.assign(Object.create(null), { 'перечисления': 'ПеречислениеСсылка', 'справочники': 'СправочникСсылка', 'документы': 'ДокументСсылка',
  'планывидовхарактеристик': 'ПланВидовХарактеристикСсылка', 'планысчетов': 'ПланСчетовСсылка', 'планывидоврасчета': 'ПланВидовРасчетаСсылка',
  'бизнеспроцессы': 'БизнесПроцессСсылка', 'задачи': 'ЗадачаСсылка', 'планыобмена': 'ПланОбменаСсылка' });
export function refTypeOf(text) {
  const parts = refSpelling(text).split('.');
  const kind = REF_TYPE[String(parts[0]).toLowerCase()];
  return kind && parts.length >= 3 && parts[1] ? kind + '.' + parts[1] : null;
}

// The attribute of a referenced object from the set's `objects`: a value, or
// null when the object is not described. An attribute the description leaves
// out is empty; Ссылка is the reference itself.
export function objectAttribute(mocks, refText, name) {
  const obj = mocks.objects && mocks.objects.get(canonRef(refText));
  if (!obj) return null;
  const l = norm(name);
  if (l === 'ссылка' || l === 'ref') return { k: 'mdenum', text: refText };
  return obj.has(l) ? mockValue(obj.get(l)) : { k: 'undef', empty: true };
}

// A stable key of a mock set for caches.
export function mockHash(set) {
  if (!set) return '';
  const text = JSON.stringify(set);
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36) + ':' + text.length;
}
