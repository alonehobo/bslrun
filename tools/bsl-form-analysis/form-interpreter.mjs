// Abstract interpreter of BSL for one managed form: runs the form creation
// handlers without a 1C runtime and logs what code does to the form (added
// attributes, items, commands, property changes, conditional appearance).
// Values unknown statically (data, rights, queries) become `unknown` with the
// source text; a branch on an unknown condition is explored both ways and
// every effect carries the conditions it was recorded under.
// Nothing here knows a particular configuration: calls are followed by the
// platform rules (extension interceptors, form events with callType,
// parameters passed by reference) whenever they carry the form or a mutable
// value that may reach it.
import { toolObject } from './bsl-tool-objects.mjs';
import { exprText, parseModule } from './bsl-parser.mjs';
import { parseFormXml, choiceOfXml, itemKindOfTag, itemEventOf, formXmlText, itemTypeOfTag, unassignedHandlers } from './form-model.mjs';
import { itemPropOfXml } from './bsl-item-props.mjs';
import { mergeExtensions } from './form-overlay.mjs';
import { COLLECTIONS, FORM_KINDS, isClientMethod } from './config-index.mjs';
import { MD_SINGULAR, parseEnumValues, parsePredefined, resolveTypes, metadataRuntimeTypeName } from './object-meta.mjs';
import { MD_SETTING_TITLES, mdRoot, mdMember, mdProperty, mdEqual, mdShow, mdByFullName, mdFullName, metadataNames, mdFindFull, mdOfType, mdOtherKind, filterCriterionContent, enumValueSynonym, documentPresentations, ownText, mdChildFind, mdChildren, objectTypeTitle, typeOfXml, memberChoice } from './metadata.mjs';
import { storageBytes } from './bsl-intern.mjs';
import { expressionError } from './bsl-expr-check.mjs';
import { argKind, propertyPut, argRefusals, refusedArg, argConverted, ARG_YES, platformEntry, platformLeast, platformProcedure, platformType, canonType } from './bsl-arg-types.mjs';
import { isEnglish, russianAttribute, russianMember, russianMemberOfAny, russianGlobal, russianEnum, russianQuery } from './bsl-names.mjs';
import { enumTitle, enumDefault } from './bsl-enum-titles.mjs';
import { hostChild, mailSender, mailCalled } from './bsl-items.mjs';
import { shapeOf, TYPE_SHOWN } from './bsl-shapes.mjs';
import { MapOrder, mapKeyHash, mapFields } from './bsl-map-order.mjs';
import { orderedTypes, referenceExists } from './bsl-type-order.mjs';
import { ownZone, zoneShift, zoneShiftLocal, zoneStandard } from './bsl-timezone.mjs';
import { bspIntrinsic, isBspFormModule, stableText } from './bsp-adapter.mjs';
import { EffectSummary } from './effect-summary.mjs';
import { decParse, numberIn, jsonParse, JsonNumber, GLOBAL_FUNCTIONS, formatValue, jsonOf, jsonFormat, JSON_DEFAULT, moduleTitle, decOp, decCompare, decNeg, decText, decQualify, TableRow } from './bsl-builtins.mjs';
import { BSL_STRING_OPS, bslStringSplit } from './bsl-strings.mjs';
import { binBase64, binOwnZip, binBuffer, bufferMethod } from './bsl-binary.mjs';
// The names of system enumerations (window.BslSystemEnums), a script derived from 1C's help:
// in a page the host loads it before this bundle.
import '../../packages/1c-preview-core/browser/bsl-system-enums.js';
import { textDocMethod, queryText } from './bsl-objects.mjs';
import { jsonReadMethod, jsonReadProperty, jsonReadValue, jsonSource, jsonOpen, jsonPut, jsonWrite, xmlWriteMethod, markupProperty, markupSettings } from './bsl-markup.mjs';
import { hostEnv, newMoment, hostNew, hostGlobal, hostFunction, isHostFunction, hostMethod, hostGet, hostSet, hostItems } from './bsl-host-objects.mjs';
import { tabDocOfTemplate, tabOfSheet, newTabDoc, textDocProperty } from './bsl-tabdoc.mjs';
import { lookPart } from './bsl-tabdoc-look.mjs';
import { newPeriod, newStart, periodText } from './bsl-period.mjs';
import { dcsSheetOf } from './bsl-dcs-sheet.mjs';
import { hostRec, hostRaw, hSet } from './bsl-host.mjs';
import { dcsNew, dcsOfXml, dcTextOf, dcDefault } from './bsl-dcs.mjs';
import { writeTextFile } from './bsl-files.mjs';
import { clientCall, clientFileToMove } from './bsl-client.mjs';
import { binEncoding } from './bsl-binary.mjs';
import { xmlWriteCurrent } from './bsl-xml.mjs';
import { sdblCore, parsedQuery, qsNew, qsMember, qsMethod, qsSet, qsItems, qsExprText } from './bsl-query-schema.mjs';
// In node the query builder's parser for СхемаЗапроса (a page and the worker load its script).
import './bsl-query-schema-node.mjs';
import { dcsDataSets } from './dcs-check.mjs';
import { queryPackageColumns, queryResultColumns, qrColumnNamed, queryTypeMeta, typeDescriptionOf, typeName, dosParamTypes, dosXmlTypes, qrPartial } from './query-result-types.mjs';
import { formattedParts } from './bsl-formatted-doc.mjs';
import { qTable, qValueKey, queryTextError, queryTableMissing, queryReservedName, runQueryPackage, mockTables, ofTable, toTable, QueryGap, QueryUnsupported, QueryFailure } from './query-run.mjs';
import { TableGenerator } from './query-gen.mjs';
import { needOwnId } from './mock-needs.mjs';
import { dbOn, dbPartial, dbOptionContent, dbReadMoves, dbSettings, dbShown, dbReference, dbFieldAsk, dbObject, dbGetObject, dbMember, dbFill, dbOwns, dbGone, dbOwnMethod, dbSet, dbSetMember, dbSetPut, dbSetMethod, dbNewRecord, dbExtraKind, dbRegister, dbRecordKey, dbChanged, dbModified, DB_CHANGES, dbPlanContent, dbBranch, mdValueList, dbRegisterAsks, dbWrite, dbObjectMethod, dbConstant, dbValueManager, dbValueModule, dbColumns, dbAbsent, dbStar, dbRowMoment, dbMetadataId, dbMetadataName, dbFind, dbFinder, dbOption, dbTables, dbRecord, dbRecordMethod, dbTempTables } from './bsl-db-objects.mjs';
import { compileMocks, mockValue, mockKey, objectAttribute, canonRef, refSpelling, refTypeOf, refId, refById, numberText, literalDate, UNKNOWN_VALUE, EMPTY_DATE, dateText, dateSeconds, secondsDate, utcSeconds, answerValue } from './mocks.mjs';

const UNDEF = Object.freeze({ k: 'undef' });
// arr.length = n, the shorter way first: V8 sets the length through its runtime
// (60–160 ns a call measured), and the path, the effects and the journals are cut at every fork.
function setLength(arr, n) {
  if (n < arr.length) { while (arr.length > n) arr.pop(); } else if (n !== arr.length) arr.length = n;
}
// The status of a statement that went on: one object, never changed.
const NORMAL = Object.freeze({ kind: 'normal' });
// An argument left out (Ф(А, , В)): Неопределено to the functions that do not
// tell it from the one given.
const OMITTED = Object.freeze({ k: 'undef', omitted: true });
const NULLV = Object.freeze({ k: 'null' });
const TRUE = Object.freeze({ k: 'bool', v: true });
const FALSE = Object.freeze({ k: 'bool', v: false });
const str = (v) => ({ k: 'str', v: String(v) });
const num = (v) => ({ k: 'num', v });
const date = (v) => ({ k: 'date', v });
const bool = (v) => (v ? TRUE : FALSE);
const PARAM_PROBE = /^(?:Не\s*)?\(?\s*Параметры\.Свойство\("[^"]*"(?:\s*,[^)]*)?\)\s*\)?$/i;
const unknown = (text) => ({ k: 'unknown', text: text || '?' });
// Обещание of an Асинх method or a platform method ...Асинх: the value it is
// resolved with or the exception it is rejected with (Ждать gives or raises it).
const promise = (value, error = null) => ({ k: 'promise', value: value || UNDEF, error });
// A method of the platform the name of which ends so returns an Обещание.
const NOTIFY_FIELDS = { 'имяпроцедуры': 'proc', 'procedurename': 'proc', 'модуль': 'owner', 'module': 'owner', 'дополнительныепараметры': 'extra', 'additionalparameters': 'extra',
  'имяпроцедурыобработкиошибки': 'onError', 'errorhandlerprocedurename': 'onError', 'модульобработкиошибки': 'errorOwner', 'errorhandlermodule': 'errorOwner' };
// Not objects of the platform: their methods are of the code.
const CLIENT_NOT = new Set(['module', 'manager', 'form', 'item', 'items', 'unknown', 'lazy', 'data', 'global', 'mdenum', 'md']);
const ASYNC_NAME = /(асинх|async)$/;
// Methods of the platform's collections and of Запрос: they assign none of their arguments.
const KEEPS_ARGS = new Set(['добавить', 'add', 'вставить', 'insert', 'удалить', 'delete', 'очистить', 'clear', 'найти', 'find', 'количество', 'count', 'установитьпараметр', 'setparameter']);
// The column of a value table the analysis does not know the name of.
const ANY_COLUMN = '*';
const SECTION_TYPES = { 'xs:string': 'Строка', 'xs:decimal': 'Число', 'xs:boolean': 'Булево', 'xs:dateTime': 'Дата' };
// A method's value in the call tree: a collection by its kind, the rest as the report shows it.
function traceValue(v) {
  if (!v) return '';
  if (v.k === 'lazy') return 'значение не понадобилось';
  if (v.k === 'struct') return 'Структура';
  if (v.k === 'array') return v.valueTable ? 'ТаблицаЗначений' : v.tabular ? 'табличная часть' : 'Массив';
  if (v.k === 'rec') return v.type || 'объект';
  return show(v);
}

// Nodes of an event's call tree at most (a heavy library branch is cut, the tree says so).
const TRACE_LIMIT = 3000;
// Methods that write to the base (an object, a record set, the form's object).
const WRITE_METHODS = new Set(['записать', 'write']);
// Procedures of the platform's objects (8.3.27, the syntax helper; checked in
// 1C): one called in an expression raises «Обращение к процедуре объекта как к функции».
const OBJECT_PROCEDURES = new Map(Object.entries({
  Массив: ['Удалить', 'Вставить', 'Добавить', 'Очистить', 'Установить'],
  Структура: ['Удалить', 'Вставить', 'Очистить'],
  Соответствие: ['Удалить', 'Вставить', 'Очистить'],
  СписокЗначений: ['Удалить', 'Очистить', 'Сдвинуть', 'ЗаполнитьПометки', 'ЗагрузитьЗначения', 'ПоказатьВыборЭлемента', 'СортироватьПоЗначению', 'ПоказатьОтметкуЭлементов', 'СортироватьПоПредставлению'],
  ТаблицаЗначений: ['Удалить', 'Очистить', 'Свернуть', 'Сдвинуть', 'Сортировать', 'ЗагрузитьКолонку', 'ЗаполнитьЗначения'],
  СтрокаТаблицыЗначений: ['Установить'],
  КоллекцияКолонокТаблицыЗначений: ['Удалить', 'Очистить', 'Сдвинуть'],
  КоллекцияСтрокДереваЗначений: ['Удалить', 'Очистить', 'Сдвинуть', 'Сортировать', 'ЗагрузитьКолонку'],
  СтрокаДереваЗначений: ['Установить'],
  ТекстовыйДокумент: ['Вывести', 'Записать', 'Очистить', 'Показать', 'Прочитать', 'НачатьЗапись', 'НачатьЧтение', 'УдалитьСтроку', 'ВставитьСтроку', 'ДобавитьСтроку', 'ЗаменитьСтроку', 'УстановитьТекст', 'УстановитьТипФайла'],
  ЗаписьJSON: ['ОткрытьФайл', 'ОткрытьПоток', 'ЗаписатьЗначение', 'УстановитьСтроку', 'ЗаписатьИмяСвойства', 'ЗаписатьБезОбработки', 'ЗаписатьКонецМассива', 'ЗаписатьКонецОбъекта', 'ЗаписатьНачалоМассива', 'ЗаписатьНачалоОбъекта'],
  ЧтениеJSON: ['Закрыть', 'ОткрытьФайл', 'ОткрытьПоток', 'УстановитьСтроку'],
  ЗаписьXML: ['ОткрытьФайл', 'ОткрытьПоток', 'ЗаписатьТекст', 'ЗаписатьАтрибут', 'ЗаписатьТекущий', 'УстановитьСтроку', 'ЗаписатьСекциюCDATA', 'ЗаписатьКомментарий', 'ЗаписатьОбъявлениеXML', 'ЗаписатьБезОбработки', 'ЗаписатьТипДокумента', 'ЗаписатьКонецАтрибута', 'ЗаписатьКонецЭлемента', 'ЗаписатьНачалоАтрибута', 'ЗаписатьНачалоЭлемента', 'ЗаписатьСсылкуНаСущность', 'ЗаписатьИнструкциюОбработки', 'ЗаписатьСоответствиеПространстваИмен'],
  ЧтениеXML: ['Закрыть', 'Пропустить', 'ОткрытьФайл', 'ОткрытьПоток', 'УстановитьСтроку'],
  Запрос: ['УстановитьПараметр'],
  СообщениеПользователю: ['Сообщить', 'УстановитьДанные'],
}).map(([type, names]) => [type, new Set(names.map((x) => x.toLowerCase()))]));

// The kind of a table of a query -> the collection of managers.
const QUERY_COLLECTIONS = { справочник: 'справочники', документ: 'документы', перечисление: 'перечисления', регистрсведений: 'регистрысведений', регистрнакопления: 'регистрынакопления', регистрбухгалтерии: 'регистрыбухгалтерии', регистррасчета: 'регистрырасчета',
  планвидовхарактеристик: 'планывидовхарактеристик', плансчетов: 'планысчетов', планвидоврасчета: 'планывидоврасчета', планобмена: 'планыобмена', бизнеспроцесс: 'бизнеспроцессы', задача: 'задачи' };
const KNOWN = new Set(['str', 'num', 'bool', 'undef', 'null', 'date']);
const CONSTANT = new Set([...KNOWN, 'type', 'enum', 'mdenum', 'typedesc', 'md']);
// A collection the code made is a key by itself, not by what it holds (1C 8.3.27).
const madeByCode = (k) => (k.k === 'array' || k.k === 'struct') && !k.mock && !k.open && !k.openList;
const KEY_OF_OBJECT = new WeakMap();
let keysOfObjects = 0;
// A map's key the analysis knows: a miss by it is a miss.
const definiteKey = (k) => k && (KNOWN.has(k.k) || ((k.k === 'enum' || k.k === 'mdenum') && !k.mock) || k.k === 'type' || k.k === 'md' || madeByCode(k) || (k.k === 'rec' && !!k.uuid && !k.host));

// The entries of a structure or a map (name → { name, key, value, cond }) that
// keep the names of the entries whose key may not be a known string (loose) or
// a known value (vague): while there are none, a read need not look over every
// entry for them (a Соответствие of 2000 keys looked 2000 times per read). A
// key still to compute counts as both. Other Maps of entries are looked over.
// The name a map keeps a known key under (keyOf; a map of the data set, mockValue).
export function mapKeyName(key) {
  if (key.k === 'str') return 's:' + key.v;
  if (key.k === 'enum' || key.k === 'mdenum') return 'r:' + canonRef(key.text);
  if (key.k === 'rec' && key.uuid) return 'u:' + key.uuid;
  if (key.k === 'num' && key.d !== undefined) return 'num:' + decText(key.d, key.s, '.', '');
  if (madeByCode(key)) { if (!KEY_OF_OBJECT.has(key)) KEY_OF_OBJECT.set(key, 'o:' + ++keysOfObjects); return KEY_OF_OBJECT.get(key); }
  // Metadata objects, types and the rest: the same object however it was spelled.
  return key.k + ':' + show(key).toLowerCase();
}
export class Entries extends Map {
  #loose = null;
  #vague = null;
  // The table 1C would keep the entries in, made when the order is asked for or an entry goes; false: a key of no known hash.
  #table = null;
  // A map made of another one: its entries put in the order they are gone over.
  static inOrderOf(s) {
    const names = new Map([...s.map].map(([name, f]) => [f, name])), m = new Entries();
    for (const f of mapFields(s)) m.set(names.get(f), { ...f });
    return m;
  }
  static of(entries) {
    const m = new Entries();
    for (const [name, entry] of entries) m.set(name, entry);
    return m;
  }
  set(name, entry) {
    const key = entry && entry.key;
    if (key && key.k !== 'str' || this.#loose) {
      const known = !key ? null : key.k === 'lazy' ? (key.done ? key.value : null) : key;
      if (key && (!known || known.k !== 'str')) (this.#loose ||= new Set()).add(name); else if (this.#loose) this.#loose.delete(name);
      if (key && !definiteKey(known)) (this.#vague ||= new Set()).add(name); else if (this.#vague) this.#vague.delete(name);
    }
    if (this.#table && !this.has(name)) this.#put(name, entry);
    return super.set(name, entry);
  }
  #put(name, entry) {
    const key = entry && entry.key ? (entry.key.k === 'lazy' && entry.key.done ? entry.key.value : entry.key) : entry && entry.name != null ? { k: 'str', v: entry.name } : null;
    const hash = mapKeyHash(key);
    if (hash == null) this.#table = false; else this.#table.add(name, hash);
  }
  #ordered() {
    if (this.#table === null) { this.#table = new MapOrder(); for (const [name, entry] of this) { if (!this.#table) break; this.#put(name, entry); } }
    return this.#table;
  }
  get orderKnown() { return this.size < 2 || !!this.#ordered(); }
  /** The entries in the order 1C goes over a Соответствие. */
  inOrder() {
    const table = this.size > 1 && this.#ordered();
    return table ? [...table.names()].map((name) => this.get(name)) : [...this.values()];
  }
  delete(name) {
    if (this.has(name) && this.#ordered()) this.#table.remove(name);
    if (this.#loose) this.#loose.delete(name);
    if (this.#vague) this.#vague.delete(name);
    return super.delete(name);
  }
  clear() {
    this.#loose = this.#vague = null;
    if (this.#table !== null) this.#table = null;
    super.clear();
  }
  get allStr() { return !this.#loose || this.#loose.size === 0; }
  get allKnown() { return !this.#vague || this.#vague.size === 0; }
}
const allStrKeys = (map) => map instanceof Entries && map.allStr;

// The keys of Новый Структура("А, Б") as written, read once per text.
const STRUCT_KEYS = new Map();
function structKeys(text) {
  let keys = STRUCT_KEYS.get(text);
  if (!keys) {
    if (STRUCT_KEYS.size >= 1024) STRUCT_KEYS.clear();
    STRUCT_KEYS.set(text, keys = Object.freeze(text.split(',').map((x) => x.trim()).filter(Boolean)));
  }
  return keys;
}
// An object's type in lower case (the methods of a record go by it), once per name.
const LOWER_TYPES = new Map();
function lowerType(type) {
  let r = LOWER_TYPES.get(type);
  if (r === undefined) {
    if (LOWER_TYPES.size >= 1024) LOWER_TYPES.clear();
    LOWER_TYPES.set(type, r = String(type || '').toLowerCase());
  }
  return r;
}
// Whether a type's name is written in Cyrillic (Новый gives exactly that type), once per name.
const CYRILLIC_NAMES = new Map();
function cyrillicName(name) {
  let r = CYRILLIC_NAMES.get(name);
  if (r === undefined) {
    if (CYRILLIC_NAMES.size >= 1024) CYRILLIC_NAMES.clear();
    CYRILLIC_NAMES.set(name, r = /^[\p{Script=Cyrillic}]/u.test(name));
  }
  return r;
}

// The collection a new value table row holds in a column of that type (by its
// type's text, read once): 'array', 'struct', 'filter' or ''.
const REGISTER_DIRS = { 'регистрсведений': 'InformationRegisters', 'регистрнакопления': 'AccumulationRegisters', 'регистрбухгалтерии': 'AccountingRegisters', 'регистррасчета': 'CalculationRegisters' };
const ROW_COLLECTIONS = new Map();
function rowCollectionKind(type) {
  let kind = ROW_COLLECTIONS.get(type);
  if (kind === undefined) {
    kind = /^(Массив|Array)$/i.test(type) ? 'array'
      : /^(Соответствие|Map)$/i.test(type) ? 'map'
      : /^(Структура|Structure)$/i.test(type) ? 'struct'
      : /^(ОтборКомпоновкиДанных|DataCompositionFilter)$/i.test(type) ? 'filter'
      : /^(СписокЗначений|ValueList)$/i.test(type) ? 'list' : /^(ТаблицаЗначений|ValueTable)$/i.test(type) ? 'table' : /^(УникальныйИдентификатор|UUID)$/i.test(type) ? 'uuid' : '';
    if (ROW_COLLECTIONS.size < 1024) ROW_COLLECTIONS.set(type, kind);
  }
  return kind;
}
const allKnownKeys = (map) => map instanceof Entries && map.allKnown;
const FORCING_BUILTINS = new Set(['типзнч', 'typeof', 'тип', 'type', 'нстр', 'nstr', 'стршаблон', 'strtemplate', 'строка', 'string',
  'стрзаменить', 'strreplace', 'сокрлп', 'trimall', 'сокрл', 'triml', 'сокрп', 'trimr', 'врег', 'upper', 'нрег', 'lower', 'лев', 'left',
  'прав', 'right', 'сред', 'mid', 'стрразделить', 'strsplit', 'стрсоединить', 'strconcat', 'число', 'number', 'формат', 'format', 'заполнитьзначениясвойств',
  'fillpropertyvalues', 'предопределенноезначение', 'predefinedvalue', 'пустаястрока', 'isblankstring', 'стрдлина', 'strlen', 'мин', 'min', 'макс', 'max']);
const DEFINITE = new Set(['item', 'form', 'items', 'commands', 'command', 'array', 'struct', 'rec', 'md', 'module', 'type', 'typedesc', 'enum', 'mdenum', 'formattr', 'manager', 'mdcoll', 'promise']);
// Item properties the code reads back (Элемент[ИмяСвойства] <> Значение) -> Form.xml tag.
const ITEM_STATE_PROPS = { 'видимость': 'Visible', 'visible': 'Visible', 'доступность': 'Enabled', 'enabled': 'Enabled', 'толькопросмотр': 'ReadOnly', 'readonly': 'ReadOnly' };
// Form events by the names УстановитьДействие gives them.
const FORM_EVENT_RU = { OnReadAtServer: 'причтениинасервере', OnCreateAtServer: 'присозданиинасервере', OnOpen: 'приоткрытии' };
const FORM_OWN_PROPS = new Set(['толькопросмотр', 'readonly', 'заголовок', 'title', 'автозаголовок', 'autotitle']);
// The properties of a form: assigned in a method of the form module they are the form's, not a variable of the method.
const FORM_PROPS = new Set([
  'модальныйрежим', 'modalmode', 'автонавигационнаяссылка', 'autourl', 'используемыйсерверформы', 'usedformserver', 'автозаголовок', 'autotitle',
  'проверятьзаполнениеавтоматически', 'autofillcheck', 'автоматическоесохранениеданныхвнастройках', 'autosavedatainsettings', 'вертикальнаяпрокрутка',
  'verticalscroll', 'вертикальноеположениеподчиненных', 'childitemsverticalalign', 'вертикальныйинтервал', 'verticalspacing',
  'ключсохраненияположенияокна', 'windowoptionskey', 'владелецформы', 'formowner', 'выравниваниеэлементовизаголовков', 'itemsandtitlesalign', 'высота',
  'height', 'заголовок', 'title', 'горизонтальноеположениеподчиненных', 'childitemshorizontalalign', 'ключуникальности', 'uniquekey',
  'горизонтальныйинтервал', 'horizontalspacing', 'группировка', 'group', 'окно', 'window', 'доступность', 'enabled', 'закрыватьпривыборе',
  'closeonchoice', 'модифицированность', 'modified', 'закрыватьпризакрытиивладельца', 'closeonownerclose', 'описаниеоповещенияозакрытии',
  'callbackdescriptiononclose', 'имяформы', 'formname', 'ключназначенияиспользования', 'purposeusekey', 'команднаяпанель', 'commandbar', 'команды',
  'commands', 'масштаб', 'scale', 'навигационнаяссылка', 'url', 'отображатьзаголовок', 'showtitle', 'положениекоманднойпанели', 'commandbarlocation',
  'отображатькнопкузакрытия', 'showclosebutton', 'отображениеобсуждений', 'conversationsrepresentation', 'параметры', 'parameters',
  'поведениеклавишиenter', 'enterkeybehavior', 'подчиненныеэлементы', 'childitems', 'режимоткрытияокна', 'windowopeningmode',
  'сворачиваниеэлементовповажности', 'collapseitemsbyimportance', 'составкоманднойпанелинамобильномустройстве', 'mobiledevicecommandbarcontent',
  'сохранениеданныхвнастройках', 'savedatainsettings', 'сохраняемыевнастройкахданныемодифицированы', 'savedinsettingsdatamodified', 'текущийэлемент',
  'currentitem', 'толькопросмотр', 'readonly', 'уникальныйидентификатор', 'uuid', 'условноеоформление', 'conditionalappearance', 'ширина', 'width',
  'ширинаподчиненныхэлементов', 'slaveitemswidth', 'элементы', 'items', 'этотобъект', 'thisobject', 'режимоткрытияокнаформы', 'formwindowopeningmode',
  'заголовокгруппыкнопоксоздания', 'createbuttonsgrouptitle', 'вариантмасштаба', 'scalevariant', 'картинкагруппыкнопоксоздания',
  'createbuttonsgrouppicture', 'режимотображенияокна', 'windowviewmode', 'отображатькоманднуюпанель', 'showcommandbar',
  'положениезаголовковподчиненных', 'childitemstitlelocation', 'режимблокировкиприоткрытииокна', 'onwindowopenlockmode']);
const FORM_RELATED = new Set(['form', 'items', 'item', 'commands', 'command', 'array', 'struct', 'rec', 'formattr', 'params', 'data']);

const TYPE_ALIASES = {
  string: 'строка', number: 'число', boolean: 'булево', date: 'дата', undefined: 'неопределено',
  array: 'массив', structure: 'структура', map: 'соответствие', typedescription: 'описаниетипов', type: 'тип',
  formfield: 'полеформы', formgroup: 'группаформы', formbutton: 'кнопкаформы', formdecoration: 'декорацияформы', formtable: 'таблицаформы',
};
const normType = (name) => { const l = String(name).toLowerCase(); return TYPE_ALIASES[l] || l; };

const FORM_SELF = new Set(['этотобъект', 'этаформа', 'thisobject', 'thisform']);
const STD_PARAMS = new Set(['ключ', 'key', 'значениекопирования', 'copyingvalue', 'значениязаполнения', 'fillingvalues',
  'текстзаполнения', 'fillingtext', 'основание', 'basis', 'толькопросмотр', 'readonly', 'режимвыбора', 'choicemode',
  'отбор', 'filter', 'текущаястрока', 'currentrow', 'множественныйвыбор', 'multipleselect']);

export function show(v) {
  if (!v) return '?';
  switch (v.k) {
    case 'str': return JSON.stringify(v.v);
    case 'num': return String(v.v);
    case 'bool': return v.v ? 'Истина' : 'Ложь';
    case 'undef': return 'Неопределено';
    case 'null': return 'NULL';
    case 'date': return "'" + v.v + "'";
    case 'unknown': return '⟨' + v.text + '⟩';
    case 'data': return '⟨' + v.path + '⟩';
    case 'enum': case 'mdenum': return v.text;
    case 'type': return 'Тип("' + v.name + '")';
    case 'typedesc': return v.text;
    case 'item': return 'Элементы.' + v.node.name;
    case 'form': return 'Форма';
    case 'rec': return v.text || v.type;
    case 'array': return '[' + v.items.map(show).join(', ') + ']';
    case 'formattr': return 'РеквизитФормы(' + v.name + ')';
    case 'lazy': return v.done ? show(v.value) : '⟨' + v.text + '⟩';
    case 'md': return mdShow(v);
    case 'promise': return 'Обещание';
    default: return v.k;
  }
}

// Manager collections by dump directory, as the code writes them (Documents -> Документы).
const MANAGER_COLLECTION = Object.assign(Object.create(null), { Documents: 'Документы', Catalogs: 'Справочники', InformationRegisters: 'РегистрыСведений', AccumulationRegisters: 'РегистрыНакопления',
  AccountingRegisters: 'РегистрыБухгалтерии', CalculationRegisters: 'РегистрыРасчета', Enums: 'Перечисления', DataProcessors: 'Обработки', Reports: 'Отчеты',
  ChartsOfCharacteristicTypes: 'ПланыВидовХарактеристик', ChartsOfAccounts: 'ПланыСчетов', ChartsOfCalculationTypes: 'ПланыВидовРасчета',
  BusinessProcesses: 'БизнесПроцессы', Tasks: 'Задачи', ExchangePlans: 'ПланыОбмена' });

// An argument value as a base call request takes it (db-collect resolves md
// to a reference); undefined: the value cannot be passed.
function baseArg(v) {
  if (!v) return null;
  switch (v.k) {
    case 'str': case 'num': case 'bool': return v.v;
    case 'undef': return v.mock ? undefined : null;
    case 'date': { const d = literalDate(v.v); return { t: 'date', v: d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8) + 'T' + d.slice(8, 10) + ':' + d.slice(10, 12) + ':' + d.slice(12, 14) }; }
    case 'mdenum': return v.mock || /[<⟨]/.test(v.text) ? undefined : { t: 'md', text: v.text };
    default: return undefined;
  }
}

class Frame {
  constructor(module, method, formCtx) {
    this.module = module; // MergedModule
    this.method = method;
    this.src = method ? method.module : null; // parsed module of the method
    this.formCtx = formCtx;
    this.vars = new Map();
    this.condBase = 0;
    this.continueCall = null;
    this.partialReturns = [];
    // The variables of the paths that returned early: a parameter passed by
    // reference goes back as the join of all of them (Отказ = Истина; Возврат).
    this.returnVars = [];
    this.returnConds = [];
    // Set later (invokeBody, branch): here for one shape of all frames.
    this.ctx = undefined;
    this.callLine = undefined;
    this.objectCtx = undefined;
    this.self = null;
    this.failedPaths = undefined;
  }
}

class BudgetExceeded extends Error {}
// Calls nested deeper than the run allows (options.full).
export class DepthExceeded extends BudgetExceeded {}
// The states the forks of the code keep (the old values of the open journals,
// the snapshots of a Попытка's paths) exceed their budget (maxKept): the run
// would outgrow the memory sooner than the steps. The count is deterministic:
// a worker has no process.memoryUsage.
export class MemoryBudgetExceeded extends BudgetExceeded {}
// The time given to the run (options.deadline, ms of the clock) is over.
export class TimeExceeded extends BudgetExceeded {}
// The failures a Попытка keeps apart to its Исключение, and the values their
// snapshots may hold (a configuration's forms: up to 43 failures, 5 000 values);
// past either the next failures join the last.
const TRY_FAILURES = 64;
const TRY_KEPT = 100_000;
// The mark of a slice question met in a call that changed nothing the value needs.
export const QUIET_OWNER = '\u0000';
// The value at the cursor (evaluateAt) is taken: the code after it changes nothing
// the user asked for, its questions are not asked.
export class ProbeTaken extends Error {}
// An exception of the 1C code (ВызватьИсключение, a runtime error inside
// Попытка): it goes up the calls to the nearest Попытка.
export class BslException extends Error {}
// Код and ДополнительнаяИнформация of an error raised without them.
const NO_ERROR_INFO = { code: str(''), extra: str('') };

// The results of + - * /: numbers of 1C are decimal, 0.1 + 0.2 is 0.3.
const dec = (x) => (Number.isFinite(x) && x !== 0 ? Number(x.toPrecision(15)) : x);
// How long a loop with a known condition may run before it counts as one the
// analysis cannot follow.
const LOOP_LIMIT = 100_000;
const ENDLESS_ROUNDS = 20;
const UNSURE_STEPS = 250_000;
const JOINED_CELLS_A_STEP = 32;
const literalTrue = (n) => { while (n.t === 'paren') n = n.e; return n.t === 'lit' && n.v.k === 'bool' && n.v.v; };
const ITEM_COMMON = new Set(['имя', 'name', 'заголовок', 'title', 'видимость', 'visible', 'доступность', 'enabled', 'родитель', 'parent', 'подсказка', 'tooltip', 'ширина', 'width', 'высота', 'height']);
// Parts of an item the platform does not list among its subordinate ones: the tooltip, the menu, the command bar, the search.
const PLURALS_OF_DIR = { Catalogs: 'Справочники', ChartsOfCharacteristicTypes: 'ПланыВидовХарактеристик', ChartsOfAccounts: 'ПланыСчетов', ChartsOfCalculationTypes: 'ПланыВидовРасчета' };
const ITEM_OWN_PARTS = /^(ExtendedTooltip|ContextMenu|AutoCommandBar|\w+Addition)$/;
// The methods a fixed array, structure or map lacks.
const FIXED_CHANGES = /^(добавить|add|вставить|insert|удалить|delete|очистить|clear|установить|set)$/;
// Whether a text names a variable (a whole word, any case, not after a dot or &).
function mentions(text, lname) {
  const t = String(text).toLowerCase();
  for (let i = t.indexOf(lname); i >= 0; i = t.indexOf(lname, i + 1)) {
    const before = t[i - 1];
    const after = t[i + lname.length];
    // A property (Х.Имя) and a query parameter (&Имя) are not the variable.
    if (!(before && /[\p{L}\d_.&]/u.test(before)) && !(after && /[\p{L}\d_]/u.test(after))) return true;
  }
  return false;
}

// Strings of 1C compare as the Unicode collation of the root locale: Latin
// before Cyrillic, a lower case letter before its capital, е before ё
// («а» < «Б», «A» > «a», « » < «_» < «1» < «a»; 1C 8.3.27, 2026-10-06).
const STR_ORDER = new Intl.Collator('en');
const STR_ORDER_CASELESS = new Intl.Collator('en', { sensitivity: 'accent' });
function compareStrings(x, y) {
  const r = STR_ORDER.compare(x, y);
  return r || (x < y ? -1 : x > y ? 1 : 0);
}

// The order of values in a sort (СортироватьПоЗначению, Сортировать of a value
// table): Неопределено, Null, Булево (Ложь first), numbers, strings (case
// ignored, as they came for equal ones), dates (checked in 1C).
const SORT_RANK = { undef: 0, null: 1, bool: 2, num: 3, str: 4, date: 5 };
function compareValues(a, b) {
  const ra = SORT_RANK[a.k], rb = SORT_RANK[b.k];
  if (ra !== rb) return ra - rb;
  if (a.k === 'num') return decCompare(a, b);
  if (a.k === 'str') return STR_ORDER_CASELESS.compare(a.v, b.v);
  const x = a.k === 'bool' ? +a.v : a.v, y = b.k === 'bool' ? +b.v : b.v;
  return x < y ? -1 : x > y ? 1 : 0;
}

function newUuid() {
  const h = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  return needOwnId(h(8) + '-' + h(4) + '-4' + h(3) + '-' + (8 + Math.floor(Math.random() * 4)).toString(16) + h(3) + '-' + h(12));
}

// A primitive value a property, an iterator or a condition fails on: not a
// default answer of the dialog (mock) and not an empty reference.
// A collection the code made (not the form's data, not a filter's items).
function isCollection(v) {
  return !!v && ((v.k === 'array' && !v.ofItem && !v.dcsItems) || (v.k === 'struct' && !v.dcsType && !v.ofData));
}

// The platform type of a value as ТипЗнч gives it, or null.
const PREDEFINED_DIRS = new Set(['Catalogs', 'ChartsOfCharacteristicTypes', 'ChartsOfAccounts', 'ChartsOfCalculationTypes']);
// ОбработкаОшибок.КраткоеПредставлениеОшибки(…): the texts the functions of the global context give.
function errorManagerCall(node, frame) {
  const c = node.callee;
  if (!c || c.t !== 'member' || !c.obj || c.obj.t !== 'id' || !/^(обработкаошибок|errorprocessing)$/.test(c.obj.lname) || !/^(краткоепредставлениеошибки|brieferrordescription|подробноепредставлениеошибки|detailerrordescription)$/.test(c.lname) || (frame && frame.vars.has(c.obj.lname))) return null;
  return { ...node, callee: { ...c, t: 'id', obj: undefined } };
}
const MD_OBJECT_LISTS = /^(реквизиты|attributes|табличныечасти|tabularsections|формы|forms|макеты|templates|команды|commands|измерения|dimensions|ресурсы|resources|значенияперечисления|enumvalues)$/i;
const MD_VALUE_LISTS = /^(движения|registerrecords|вводитсянаосновании|basedon|владельцы|owners)$/i;
const MANAGER_LISTS = { Documents: 'Документы', Catalogs: 'Справочники', InformationRegisters: 'РегистрыСведений', AccumulationRegisters: 'РегистрыНакопления', AccountingRegisters: 'РегистрыБухгалтерии', CalculationRegisters: 'РегистрыРасчета',
  Enums: 'Перечисления', DataProcessors: 'Обработки', Reports: 'Отчеты', ChartsOfCharacteristicTypes: 'ПланыВидовХарактеристик', ChartsOfAccounts: 'ПланыСчетов', ChartsOfCalculationTypes: 'ПланыВидовРасчета',
  ExchangePlans: 'ПланыОбмена', BusinessProcesses: 'БизнесПроцессы', Tasks: 'Задачи', Constants: 'Константы', DocumentJournals: 'ЖурналыДокументов' };
export function valueTypeName(x) {
  if (x.k === 'array' && x.formSet) return 'ДанныеФормыСтруктураСКоллекцией';
  if (x.k === 'struct' && x.owner && x.owner.formSet) return 'ДанныеФормыЭлементКоллекции';
  if (x.k === 'array' && x.formData) return 'ДанныеФормыКоллекция';
  if (x.k === 'struct' && x.owner && x.owner.formData) return 'ДанныеФормыЭлементКоллекции';
  if (x.k === 'array' && x.valueTable) return 'ТаблицаЗначений';
  if (x.k === 'array' && x.treeRows) return 'КоллекцияСтрокДереваЗначений';
  if (x.k === 'array' && x.queryParams) return 'ПараметрыЗапроса';
  // A tabular section of the form's data and its rows, not an array of structures
  // (БСП's ПакетнаяОбработкаТабличнойЧасти branches on these types).
  if (x.k === 'array' && x.part) return x.part;
  if (x.k === 'struct' && x.owner && x.owner.set) return x.owner.set.kind + 'Запись.' + x.owner.set.name;
  if (x.k === 'struct' && x.owner && x.owner.part) return x.owner.part.replace('.', 'Строка.');
  if (x.k === 'array' && x.tabular) return 'ДанныеФормыКоллекция';
  if (x.k === 'struct' && x.ofData) return 'ДанныеФормыЭлементКоллекции';
  if (x.k === 'struct' && x.owner && x.owner.treeRows) return 'СтрокаДереваЗначений';
  if (x.k === 'struct' && x.owner && x.owner.valueTable) return 'СтрокаТаблицыЗначений';
  if (x.k === 'array' && x.valueList) return 'СписокЗначений';
  if (x.k === 'array' && x.fixed) return 'ФиксированныйМассив';
  if (x.k === 'struct' && x.listItem) return 'ЭлементСпискаЗначений';
  if (x.k === 'struct' && x.isMap) return x.fixed ? 'ФиксированноеСоответствие' : 'Соответствие';
  if (x.k === 'struct' && x.fixed && !x.dcsType) return 'ФиксированнаяСтруктура';
  if (x.k === 'struct' && x.dcsType) return x.dcsType;
  const t = { params: 'ДанныеФормыСтруктура', str: 'Строка', num: 'Число', bool: 'Булево', undef: 'Неопределено', null: 'Null', date: 'Дата', array: 'Массив', struct: 'Структура', typedesc: 'ОписаниеТипов', type: 'Тип', form: 'ФормаКлиентскогоПриложения', promise: 'Обещание' }[x.k];
  if (t) return t;
  if (x.k === 'md' && !x.path.length) return 'ОбъектМетаданныхКонфигурация';
  if (x.k === 'md' && x.path.length === 1 && /^(ОсновныеРоли|DefaultRoles)$/i.test(x.path[0])) return 'КоллекцияЗначенийСвойстваОбъектаМетаданных';
  if (x.k === 'md') return x.path.length === 1 || (x.path.length === 3 && MD_OBJECT_LISTS.test(x.path[2])) ? 'КоллекцияОбъектовМетаданных' : x.path.length === 3 && MD_VALUE_LISTS.test(x.path[2]) ? 'КоллекцияЗначенийСвойстваОбъектаМетаданных' : 'ОбъектМетаданных';
  if (x.k === 'module') return 'ОбщийМодуль';
  // Справочники.X and Справочники themselves.
  if (x.k === 'manager') {
    const ref = refTypeOf(x.coll + '.' + x.name + '.X');
    const one = ref ? ref.split('.')[0].replace(/Ссылка$/, '') : { InformationRegisters: 'РегистрСведений', AccumulationRegisters: 'РегистрНакопления', AccountingRegisters: 'РегистрБухгалтерии', CalculationRegisters: 'РегистрРасчета', DataProcessors: 'Обработка', Reports: 'Отчет', Constants: 'Константа', DocumentJournals: 'ЖурналДокументов', SettingsStorages: 'ХранилищеНастроек' }[COLLECTIONS[String(x.coll).toLowerCase()]];
    return one ? one + 'Менеджер.' + x.name : null;
  }
  if (x.k === 'mdcoll') { const dir = COLLECTIONS[String(x.name).toLowerCase()]; return dir && MANAGER_LISTS[dir] ? MANAGER_LISTS[dir] + 'Менеджер' : null; }
  if (x.k === 'rec' && x.type === 'КоллекцияКолонок' && x.vt) return x.shown || null;
  if (x.k === 'rec' && QUERY_TYPES.test(x.type)) return x.type;
  // An object of a platform type the analysis made (Новый, ДвоичныеДанные, a buffer).
  if (x.k === 'rec' && x.exactType) return x.type;
  return null;
}

// A string as Булево takes it (Булево(), a condition, НЕ), else null.
function strBool(t) {
  return /^\s*(истина|да|true)\s*$/i.test(t) ? true : /^\s*(ложь|нет|false)\s*$/i.test(t) ? false : null;
}

function isPrimitive(v) {
  return !!v && (['str', 'num', 'bool', 'date'].includes(v.k) || ((v.k === 'undef' || v.k === 'null') && !v.mock && !v.empty));
}

// A primitive value in arithmetic: a number, Булево as 1 or 0, a string as
// Число() reads it; false when it does not convert (Неопределено, «abc»).
function numberOf(x) {
  if (x.k === 'num') return x;
  if (x.k === 'bool') return num(x.v ? 1 : 0);
  if (x.k === 'str') {
    if (x.v !== '' && !x.v.trim()) return num(0);
    const m = /^\s*([-+]?)(\d*)(?:[.,](\d*))?\s*$/.exec(x.v.replace(/\u00a0/g, ''));
    return m && (m[2] || m[3]) ? decParse(m[1] + (m[2] || '0') + '.' + (m[3] || '0')) : /^\s*[-+]\s*$/.test(x.v) ? num(0) : false;
  }
  return false;
}

// Arguments of string functions (bsl-builtins.mjs) a number or a date comes to as its text.
const STRING_ARGS = { трег: [0], title: [0], кодсимвола: [0], charcode: [0], стрчислострок: [0], strlinecount: [0], стрполучитьстроку: [0], strgetline: [0],
  стрчисловхождений: [0, 1], stroccurrencecount: [0, 1], стрсравнить: [0, 1], strcompare: [0, 1], найти: [0, 1], find: [0, 1],
  представлениекодалокализации: [0], localecodepresentation: [0], представлениечасовогопояса: [0], timezonepresentation: [0], получитьсклонениястроки: [0], getstringdeclensions: [0],
  вычислитьсохраняемоезначениепароляпользователя: [0], evaluatestoreduserpasswordvalue: [0], проверитьсоответствиепароляпользователясохраняемомузначению: [0], checkuserpasswordmatchesstoredvalue: [0] };

// Functions of numbers and of dates whose argument may come as a string.
// The rights ПравоДоступа is asked for; those a catalog has not.
const NO_CATALOG_RIGHTS = new Set(('проведение posting отменапроведения undoposting интерактивноепроведение interactiveposting интерактивноепроведениенеоперативное interactivepostingregular '
  + 'интерактивнаяотменапроведения interactiveundoposting интерактивноеизменениепроведенных interactivechangeofposted использование use получение get установка set управлениеитогами totalscontrol '
  + 'администрирование administration монопольныйрежим exclusivemode').split(' '));
const ACCESS_RIGHTS = new Set([...NO_CATALOG_RIGHTS, ...('чтение read добавление insert изменение update удаление delete просмотр view интерактивноедобавление interactiveinsert редактирование edit '
  + 'интерактивноеудаление interactivedelete интерактивнаяпометкаудаления interactivesetdeletionmark интерактивноеснятиепометкиудаления interactivecleardeletionmark '
  + 'интерактивноеудалениепомеченных interactivedeletemarked вводпостроке inputbystring интерактивныйстарт interactivestart старт start интерактивнаяактивация interactiveactivate '
  + 'интерактивноевыполнение interactiveexecute администрированиеданных dataadministration обновлениеконфигурациибазыданных updatedatabaseconfiguration активныепользователи activeusers '
  + 'журналрегистрации eventlog тонкийклиент thinclient вебклиент webclient мобильныйклиент mobileclient толстыйклиент thickclient внешнеесоединение externalconnection automation '
  + 'сохранениеданныхпользователя saveuserdata режимвсефункции allfunctionsmode администрированиерасширенийконфигурации configurationextensionsadministration '
  + 'интерактивноеоткрытиевнешнихобработок interactiveopenextdataprocessors интерактивноеоткрытиевнешнихотчетов interactiveopenextreports вывод output '
  + 'режимосновноеокно mainwindowmodenormal режимдлявнешнихокон mainwindowmodeworkplace').split(' ')]);
const NUMBER_AT = { лев: [1], left: [1], прав: [1], right: [1], сред: [1, 2], mid: [1, 2], символ: [0], char: [0], кодсимвола: [1], charcode: [1], стрполучитьстроку: [1], strgetline: [1], pow: [0, 1],
  sqrt: [0], exp: [0], log: [0], log10: [0], sin: [0], cos: [0], tan: [0], asin: [0], acos: [0], atan: [0] };
const NUMBER_ARGS = new Set(['окр', 'round', 'цел', 'int', 'pow', 'sqrt', 'exp', 'log', 'log10', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan']);
const DATE_ARG = new Set(['год', 'year', 'месяц', 'month', 'день', 'day', 'час', 'hour', 'минута', 'minute', 'секунда', 'second', 'деньгода', 'dayofyear',
  'неделягода', 'weekofyear', 'деньнедели', 'weekday', 'началодня', 'begofday', 'конецдня', 'endofday', 'началомесяца', 'begofmonth', 'конецмесяца', 'endofmonth',
  'добавитьмесяц', 'addmonth', 'началогода', 'begofyear', 'конецгода', 'endofyear', 'началоквартала', 'begofquarter', 'конецквартала', 'endofquarter',
  'началонедели', 'begofweek', 'конецнедели', 'endofweek', 'началочаса', 'begofhour', 'конецчаса', 'endofhour', 'началоминуты', 'begofminute', 'конецминуты', 'endofminute']);

// A name of a structure's key: a letter or _ first, then letters, digits, _.
const IDENTIFIER = /^[\p{L}_][\p{L}\d_]*$/u;
// The names last tested, remembered: the Unicode classes are slow to test at every Вставить.
const IDENTIFIERS = new Map();
function isIdentifier(name) {
  let r = IDENTIFIERS.get(name);
  if (r === undefined) {
    r = IDENTIFIER.test(name);
    if (IDENTIFIERS.size >= 4096) IDENTIFIERS.clear();
    IDENTIFIERS.set(name, r);
  }
  return r;
}

// ОписаниеТипов.ПривестиЗначение over the primitive types: a value of one of
// them as it is, else the first type's value of it or its empty value; no
// types — the value as it is. null for other types (references).
const SIMPLE_TYPES = { число: 1, number: 1, строка: 1, string: 1, дата: 1, date: 1, булево: 1, boolean: 1 };
// A date of its text: ГГГГММДД, with ЧЧММ or ЧЧММСС, or «Д.М.ГГГГ Ч:ММ:СС»; null — another text or no such day.
function dateOfText(text) {
  const t = text.trim(), whole = /^\d{8}(?:\d{4}(?:\d{2})?)?$/.test(t) ? t.padEnd(14, '0') : null;
  const m = whole ? null : /^(\d{1,2})\.(\d{1,2})\.(\d{1,4}) (\d{1,2}):(\d{2}):(\d{2})$/.exec(t), two = (x) => x.padStart(2, '0');
  const d = whole || (m && m[3].padStart(4, '0') + two(m[2]) + two(m[1]) + two(m[4]) + m[5] + m[6]);
  return d && Number(d.slice(0, 4)) > 0 && secondsDate(dateSeconds(d)) === d ? date(d) : null;
}
function adjustValue(td, value) {
  const names = td.types.map((t) => String(t).toLowerCase());
  if (!names.length) return value;
  const own = value.k === 'mdenum' ? refTypeOf(value.text) : { num: 'Число', str: 'Строка', date: 'Дата', bool: 'Булево', null: 'Null' }[value.k];
  const several = names.length > 1, nothing = value.k === 'undef' || value.k === 'null', holds = !!own && names.some((t) => normType(t) === normType(own));
  // Several types (a column of a query's result has Null besides its own): a value of one of them stays, Неопределено is
  // Неопределено; a type not known among them decides nothing else.
  if (several && nothing) return holds ? value : UNDEF;
  if (names.some((t) => /⟨/.test(t))) return holds ? value : null;
  // One reference type: its value or its empty reference; of several, a value of none of them goes to Строка, Число, or is Неопределено (1C 8.3.27).
  if (names.some((t) => !SIMPLE_TYPES[t] && t !== 'null')) {
    if (!nothing && !own) return null;
    if (holds && value.k === 'mdenum') return value;
    const plainTypes = td.types.filter((t) => SIMPLE_TYPES[String(t).toLowerCase()]);
    if (!several) return emptyRefByType(td.types[0]);
    if (value.k === 'mdenum') return plainTypes.some((t) => /^(строка|string)$/i.test(t)) ? null : UNDEF;
    return plainTypes.length ? adjustValue({ ...td, types: plainTypes.length > 1 || holds ? plainTypes : [...plainTypes, 'Null'] }, value) : UNDEF;
  }
  if (several && names.includes('null')) {
    const rest = td.types.filter((t) => !/^null$/i.test(t));
    if (value.k === 'str' && ((/^(дата|date)$/i.test(rest[0]) && dateOfText(value.v)) || (/^(булево|boolean)$/i.test(rest[0]) && strBool(value.v) !== null))) return adjustValue({ ...td, types: rest }, value);
    if (rest.length > 1 || holds) return adjustValue({ ...td, types: rest }, value);
    if (/^(строка|string)$/i.test(rest[0]) || (/^(число|number)$/i.test(rest[0]) && (value.k === 'bool' || (value.k === 'str' && /^\s*[-+]?(\d+[.,]?\d*|[.,]\d+)\s*$/.test(value.v)))) || (/^(булево|boolean)$/i.test(rest[0]) && value.k === 'num')) return adjustValue({ ...td, types: rest }, value);
    return UNDEF;
  }
  const kinds = names.map((t) => ({ число: 'num', number: 'num', строка: 'str', string: 'str', дата: 'date', date: 'date', булево: 'bool', boolean: 'bool' })[t]);
  if (kinds.some((k) => !k)) return null;
  if (kinds.length > 1 && !kinds.includes(value.k)) {
    if (value.k === 'undef' || value.k === 'null') return UNDEF;
    const read = value.k === 'str' ? (kinds.includes('date') && dateOfText(value.v)) || (kinds.includes('bool') && strBool(value.v) !== null && bool(strBool(value.v))) : null;
    if (read) return adjustValue({ ...td, types: [read.k === 'date' ? 'Дата' : 'Булево'] }, read);
    if (kinds.includes('str')) return adjustValue({ ...td, types: ['Строка'] }, value);
    if (kinds.includes('num') && (value.k === 'bool' || (value.k === 'str' && /^\s*[-+]?(\d+[.,]?\d*|[.,]\d+)\s*$/.test(value.v)))) return adjustValue({ ...td, types: ['Число'] }, value);
    if (kinds.includes('bool') && value.k === 'num') return bool(value.v !== 0);
    return UNDEF;
  }
  const v = kinds.includes(value.k) ? value : (() => {
    switch (kinds[0]) {
      case 'num': return (isPrimitive(value) && numberOf(value)) || num(0);
      case 'str': return str(isPrimitive(value) || value.k === 'date' ? plain(value) : '');
      case 'date': return (value.k === 'str' && dateOfText(value.v)) || date(EMPTY_DATE);
      case 'bool': return value.k === 'num' ? bool(value.v !== 0) : value.k === 'str' ? bool(strBool(value.v) === true) : FALSE;
      default: return null;
    }
  })();
  // The qualifiers (1C): Число(5, 2) rounds to two digits and keeps at most 999,99;
  // Неотрицательный makes a negative 0; Строка(3) keeps three characters.
  const q = td.q || {};
  if (v && v.k === 'num' && q.num) return decQualify(v, q.num.digits, q.num.frac, q.num.nonNegative);
  if (v && v.k === 'str' && q.str && q.str.length > 0) return str(v.v.slice(0, q.str.length));
  if (v && v.k === 'date' && q.date === 'Date') return date(v.v.slice(0, 8) + '000000');
  if (v && v.k === 'date' && q.date === 'Time') return date('00010101' + v.v.slice(8));
  return v;
}

// A type as Строка(Тип) writes it: words of its name, «Таблица значений»,
// «Ключ и значение»; a one-word name as it is.
// A value the analysis knows all of (no unknown inside): ЗаписатьJSON of it
// failing is the platform's failure, not the analysis'.
function isWritable(v) {
  if (!v) return false;
  if (v.k === 'unknown' || v.k === 'lazy' || v.k === 'data') return false;
  if (v.k === 'array') return v.items.every(isWritable);
  if (v.k === 'struct') return [...v.map.values()].every((f) => isWritable(f.value));
  return true;
}

const TYPE_TITLES = { 'ОписаниеПомещенногоФайла': 'Описание помещенного во временное хранилище файла', 'ОбщийМодуль': 'Общий Модуль', 'РасчетСистемЛинейныхУравнений': 'РасчетСистемЛинейныхУравнений', 'ГенераторСлучайныхЧисел': 'ГенераторСлучайныхЧисел',
  'ЧтениеZipФайла': 'Чтение ZIP файла', 'ЗаписьZipФайла': 'Запись ZIP файла', 'ПараметрыЧтенияФайлаАрхива': 'Параметры извлечения файлов из архива',
  'ДокументDOM': 'Документ  DOM', 'КомментарийDOM': 'Комментарий  DOM', 'СекцияCDATADOM': 'Секция CDATA DOM', 'РазыменовательПространствИменDOM': 'Разыменователь пространств имен DOM XPath', 'ХешированиеДанных': 'ХешированиеДанных', 'ИндексыКоллекции': 'Коллекция индексов таблицы значений', 'ИндексКоллекции': 'Индекс таблицы значений', 'ЭлементОтбораКомпоновкиДанных': 'Элемент отбора сравнение компоновки данных', 'ДанныеРасшифровкиКомпоновкиДанных': 'Информация расшифровки компноновки данных', 'ОформлениеКомпоновкиДанных': 'Оформление', 'ГруппаЭлементовОтбораКомпоновкиДанных': 'Элемент отбора группа компоновки данных', 'НаборДанныхОбъектСхемыКомпоновкиДанных': 'Набор данных схемы компоновки данных - объект', 'ПотокВПамяти': 'Файловый поток' };
function typePresentation(name) {
  if (Object.hasOwn(TYPE_TITLES, name)) return TYPE_TITLES[name];
  if (Object.hasOwn(TYPE_SHOWN, name) && TYPE_SHOWN[name][0]) return TYPE_SHOWN[name][0];
  // The types of the data of a form are shown by their names.
  if (/^ДанныеФормы\p{Lu}/u.test(name)) return String(name);
  const words = String(name).replace(/([а-яёa-z\d])([А-ЯЁA-Z])/g, '$1 $2').replace(/([А-ЯЁ])([А-ЯЁ][а-яё])/g, '$1 $2').split(' ');
  return words.map((w, i) => (i && !/^[A-Z]+$/.test(w) ? w.toLowerCase() : w)).join(' ');
}

// Строка(Тип) as 1C gives it: the types of the configuration's objects by their
// metadata (the configuration of the analyzer made last), Неопределено is «Не определено».
let typeSource = null;
// The names of a list in lower case, kept by the list.
const LOWER_NAMES = new WeakMap();
// The text of an expression and its keys among the answers, its own and that of a method the probe is not in: node -> { text, own, callee }.
const ANSWER_KEYS = new WeakMap();
function namesInLower(names) { let s = LOWER_NAMES.get(names); if (!s) LOWER_NAMES.set(names, s = new Set(names.map((n) => n.toLowerCase()))); return s; }
function typeTitle(name) {
  if (/^(неопределено|undefined)$/i.test(name)) return 'Не определено';
  if (Object.hasOwn(MD_SETTING_TITLES, name)) return MD_SETTING_TITLES[name];
  // A system enumeration is shown by its name (when the list of them is loaded).
  if (globalThis.BslSystemEnums && globalThis.BslSystemEnums.has(String(name))) return String(name);
  return (typeSource && objectTypeTitle(typeSource, name, typePresentation)) || typePresentation(name).replace(/ ганта$/, ' Ганта');
}

function isUnknownValue(v) {
  return !!v && (v.k === 'unknown' || (v.k === 'lazy' && v.done && v.value && v.value.k === 'unknown'));
}

// Whether statements assign a variable, in any branch or loop inside.
// The variable a chain starts from (Запрос.Текст, Таблица[0].Поле, Запрос.Выполнить()).
function rootName(node) {
  let n = node;
  while (n && (n.t === 'member' || n.t === 'index' || n.t === 'call' || n.t === 'paren')) n = n.t === 'call' ? n.callee : n.t === 'paren' ? n.e : n.obj;
  return n && n.t === 'id' ? n.lname : null;
}

// A statement that changes what the value at the cursor is computed from
// (evaluateAt): it assigns such a variable or its property, or gives it to a
// call; the method's result is computed by its Возврат. deep: in nested blocks too.
function touchesDeps(st, p, deep = false) {
  if (!st) return false;
  switch (st.t) {
    case 'assign': return p.deps.has(rootName(st.target));
    case 'expr': case 'execute': {
      let hit = false;
      walkIds(st.e, (l) => { if (p.deps.has(l)) hit = true; });
      return hit;
    }
    case 'return': return !!p.result;
    default:
      if (!deep) return false;
      return childBlocks(st).some((b) => b.some((x) => touchesDeps(x, p, true)));
  }
}

function childBlocks(st) {
  if (st.t === 'if') return [...st.branches.map((b) => b.body), st.elseBody || []];
  if (st.t === 'for' || st.t === 'foreach' || st.t === 'while') return [st.body || []];
  if (st.t === 'try') return [st.body || [], st.except || []];
  return [];
}

// A branch of the method that the value at the cursor depends on: it changes
// what the value is computed from, leaves the method or holds the cursor's line.
function branchMatters(st, p) {
  const cache = (p.matters ||= new Map());
  if (cache.has(st)) return cache.get(st);
  let last = st.line;
  let leaves = false;
  const scan = (stmts) => { for (const x of stmts || []) { if (!x) continue; if (x.line > last) last = x.line; if (x.t === 'return' || x.t === 'raise') leaves = true; childBlocks(x).forEach(scan); } };
  childBlocks(st).forEach(scan);
  const r = leaves || (st.line <= p.line && p.line <= last + 1) || childBlocks(st).some((b) => b.some((x) => touchesDeps(x, p, true)));
  cache.set(st, r);
  return r;
}

function walkIds(node, fn) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const x of node) walkIds(x, fn); return; }
  if (node.t === 'id') fn(node.lname);
  for (const key of Object.keys(node)) { const x = node[key]; if (x && typeof x === 'object' && key !== 'module') walkIds(x, fn); }
}

// The local variables of a method: the names it assigns, loops over or
// declares (Перем). One read before its first assignment holds Неопределено.
const methodLocalsCache = new WeakMap();
function methodLocals(method) {
  let out = methodLocalsCache.get(method);
  if (out) return out;
  out = new Set();
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const x of node) walk(x); return; }
    if (node.t === 'assign' && node.target && node.target.t === 'id') out.add(node.target.lname);
    if ((node.t === 'for' || node.t === 'foreach') && node.lvar) out.add(node.lvar);
    if (node.t === 'var') for (const n of node.names || []) out.add(String(n).toLowerCase());
    for (const key of Object.keys(node)) if (key !== 'module' && node[key] && typeof node[key] === 'object') walk(node[key]);
  };
  walk(method.body);
  for (const p of method.params || []) out.delete(p.lname);
  methodLocalsCache.set(method, out);
  return out;
}

function assignsVar(stmts, lname) {
  for (const st of stmts || []) {
    if (!st) continue;
    if (st.t === 'assign' && st.target && st.target.t === 'id' && st.target.lname === lname) return true;
    if (st.t === 'if' && (st.branches.some((b) => assignsVar(b.body, lname)) || assignsVar(st.elseBody, lname))) return true;
    if ((st.t === 'for' || st.t === 'foreach' || st.t === 'while') && assignsVar(st.body, lname)) return true;
    if (st.t === 'try' && (assignsVar(st.body, lname) || assignsVar(st.except, lname))) return true;
  }
  return false;
}

// The question of how many rounds a loop over an unknown collection makes.
export const LOOP_QUESTION = 'Сколько раз выполняется цикл: ';
// The question of a parameter's value on entry to the evaluated method.
export const PARAM_QUESTION = 'Значение параметра на входе: ';
// The question of the button the user answers a question of the code with
// (Вопрос, ВопросАсинх, ПоказатьВопрос), by the text of the question.
export const DIALOG_QUESTION = 'Ответ на вопрос: ';
// The buttons of РежимДиалогаВопрос: the codes of КодВозвратаДиалога.
const DIALOG_MODES = {
  'данет': ['Да', 'Нет'], 'yesno': ['Да', 'Нет'], 'данетотмена': ['Да', 'Нет', 'Отмена'], 'yesnocancel': ['Да', 'Нет', 'Отмена'],
  'ок': ['ОК'], 'ok': ['ОК'], 'окотмена': ['ОК', 'Отмена'], 'okcancel': ['ОК', 'Отмена'],
  'прерватьповторитьпропустить': ['Прервать', 'Повторить', 'Пропустить'], 'abortretryignore': ['Прервать', 'Повторить', 'Пропустить'],
  'повторитьотмена': ['Повторить', 'Отмена'], 'retrycancel': ['Повторить', 'Отмена'],
};
const DIALOG_CODES = ['Да', 'Нет', 'ОК', 'Отмена', 'Прервать', 'Повторить', 'Пропустить', 'Таймаут'];
const codeButton = (x) => ({ value: { k: 'enum', text: 'КодВозвратаДиалога.' + x }, key: 'КодВозвратаДиалога.' + x, text: x });
// Nodes a value question names: a variable, a property, an element, a call.
const ENVIRONMENT_TYPES = new Set(['comобъект', 'comobject', 'wsпрокси', 'wsproxy', 'wsопределения', 'wsdefinitions', 'ftpсоединение', 'ftpconnection', 'интернетпочта', 'internetmail']);
const LEAVES = new Set(['id', 'member', 'call', 'index']);
// Символы.<имя>: the characters of the global context.
const CHARS = { 'пс': '\n', 'lf': '\n', 'вк': '\r', 'cr': '\r', 'таб': '\t', 'tab': '\t', 'втаб': '\v', 'vtab': '\v',
  'нпп': '\u00a0', 'nbsp': '\u00a0', 'пф': '\f', 'ff': '\f' };

export class FormAnalyzer {
  constructor(index, formName, options = {}) {
    // Every field the analysis sets later is here from the start: an object whose
    // fields come in the order its run needs them changes its shape (V8 map) on
    // the way, and the hot code then reads its fields the slow, generic way.
    this.qsEnvCache = undefined; this.births = undefined; this.arrayBoxes = undefined; this.epoch = undefined;
    this.journals = undefined; this.maybeRefused = undefined; this.condAtoms = undefined; this.tryScopes = undefined;
    this.tryDepth = undefined; this.lastError = undefined; this.lastErrorText = undefined; this.lastErrorInfo = undefined;
    this.lastErrorUnknown = undefined; this.methodTexts = undefined; this.moduleLines = undefined; this.itemNames = undefined; this.choiceLines = undefined;
    // check_code run: the branches each Если/ИначеЕсли took (code-run.mjs coverage); null when not asked.
    this.coverage = options.coverage ? new Map() : null;
    this.userMessages = null; this.formMoves = null; this.listParams = null;
    this.phase = undefined; this.idleQueue = undefined; this.refused = undefined; this.newObjectCache = undefined;
    this.newObjectSensitive = undefined; this.openingOpaque = undefined; this.trace = undefined;
    this.eventWrites = undefined; this.opaque = undefined; this.formEventDepth = undefined;
    this.proceeding = false; this.replaced = undefined;
    this.pureCache = undefined; this.pureDepth = undefined; this.relevant = undefined; this.guards = undefined;
    this.breaks = undefined; this.askedLoopKey = undefined; this.loopKeys = undefined; this.loopBodies = undefined; this.loopHeader = false; this.warming = undefined;
    this.varNames = undefined; this.moduleVars = undefined; this.lastCondKey = undefined;
    this.lastCondNode = undefined; this.decidedBy = undefined; this.relCalls = undefined; this.appParams = undefined;
    this.ownerMetaCache = undefined; this.formActions = undefined; this.privileged = undefined;
    this.safeMode = undefined; this.exclusive = undefined; this.probe = undefined; this.bspCommandKinds = undefined;
    this.commandConditions = undefined;
    this.index = index;
    this.formName = formName;
    typeSource = index && index.source;
    this.options = { maxSteps: 8_000_000, callSteps: 1_500_000, nestedCallSteps: 50_000, maxDepth: 40, pureSteps: 5_000, pureDepth: 3, maxRecursion: 6, assumeFullRights: true, maxKept: 8_000_000, ...options };
    this.needs = this.options.needs || null; // what the run lacks, collected for a base (mock-needs.mjs)
    const xml = index.formXml(formName);
    this.baseModel = parseFormXml(xml.base);
    this.extModels = xml.exts.map((e) => ({ name: e.name, model: parseFormXml(e.text) }));
    // The resulting item tree is the configuration's form with the extensions'
    // changes applied, as the platform builds it: an extension's own copy of the
    // form lacks what the configuration added after it adopted the form.
    this.model = this.extModels.length ? parseFormXml(mergeExtensions(xml.base, xml.exts).xml) : this.baseModel;
    // An adopted form lists only the attributes, parameters and commands the
    // extension adopted or added; the rest stay in the base form.
    for (const m of [this.baseModel, ...this.extModels.map((e) => e.model)]) {
      if (m === this.model) continue;
      for (const [k, v] of m.attributes) if (!this.model.attributes.has(k)) this.model.attributes.set(k, v);
      for (const k of m.parameters) this.model.parameters.add(k);
      for (const k of m.commands) this.model.commands.add(k);
      for (const [k, v] of m.functionalOptions || []) if (!this.model.functionalOptions.has(k)) this.model.functionalOptions.set(k, v);
      // An adopted item keeps the base form's data path, command and options
      // (the extension writes no DataPath and a numeric CommandName for it).
      for (const [k, it] of m.items) {
        const t = this.model.items.get(k);
        if (!t) continue;
        if (!t.dataPath && it.dataPath) t.dataPath = it.dataPath;
        if ((!t.commandName || /^\d+$/.test(t.commandName)) && it.commandName) t.commandName = it.commandName;
        if (!t.functionalOptions && it.functionalOptions) t.functionalOptions = it.functionalOptions;
      }
    }
    this.formModule = index.formModule(formName);
    this.summary = new EffectSummary(index, options.skipBsp);
    this.mocks = compileMocks(this.options.mocks);
    this.unknownConds = new Map(); // condition text -> times it stayed unknown
    this.usedAnswers = new Set(); // mock keys of the conditions the answers decided
    this.dataReads = new Set();    // Объект.* paths the code read
    this.dataValues = new Map();   // path (lower) -> { path, value } assigned by code
    this.currentRows = new Map();  // table item (lower) -> the row index an event runs on
    this.externalReads = new Map(); // data outside the object the code reads: key (lower) -> key
    this.optionReads = new Map();   // functional options the code reads: name (lower) -> name
    this.unknownCalls = new Map();  // calls of the form's code with an unknown result: text -> count
    this.baseCalls = new Map();     // functions the base can compute (data set evals): key -> { module, method, args }
    this.idleRun = new Set();       // idle handlers already run once
    this.openedForms = new Set();   // forms the code opens (their results come from the data set)
    this.formOpens = [];            // windows a handler opens: { name, params, notify, choice, owner, answered, modal, cond, src }
    this.dialogs = [];              // questions and warnings a handler shows: { key, kind, text, title, buttons, answer, answered, cond, src }
    this.dialogAnswers = new Map(); // the buttons the user pressed in them: key (lower) -> button key
    this.closing = null;            // the form closed by a handler: { result, choice, cond, src }
    this.actions = new Map();       // what 1C would do beyond the form and the analysis does not (write, close, message): key -> { kind, text, src, cond }
    this.effects = [];
    this.cond = [];
    this.steps = 0;
    this.kept = 0; // the old values the open journals and the Попытка snapshots hold (maxKept)
    this.stack = [];
    this.notes = new Map(); // diagnostic counters: skipped calls, cut branches
    this.formValue = { k: 'form' };
    this.itemsValue = { k: 'items' };
    this.commandsValue = { k: 'commands' };
    this.paramsValue = { k: 'params' };
    this.ca = this.newRec('УсловноеОформление');
    this.formAttrValues = new Map();
    // The temporary storage (ПоместитьВоВременноеХранилище) and the depth of transactions.
    this.tempStorage = new Map();
    this.transactions = 0;
    // Strict (evaluateAt: «Вычислить значение», the debugger): what fails in
    // 1C fails here — a property of a primitive value, an iterator of one, a
    // string in a condition. A form's analysis stays lenient: its data set
    // gives a reference as its presentation.
    this.strict = !!(this.options && this.options.strict);
    this.platformErrors = new Map();
    this.createdCommands = new Map();
  }

  // ---------- the call tree of an interactive event ----------
  // While an event runs (runEvent), every method that runs is a node of the
  // tree: its module line, whether it ran under a condition, its steps and the
  // value it gave; calls the analysis did not follow are leaves saying why.
  traceEnter(module, method) {
    const t = this.trace;
    if (!t) return null;
    if (t.count >= TRACE_LIMIT) { t.truncated = true; return null; }
    t.count++;
    const node = { name: module.kind === 'form' ? method.name : shortSrc(module.name).replace(/^.*[/:]/, '') + '.' + method.name, src: shortSrc(module.name) + ':' + method.line,
      at: moduleAt(module.name, method.line), cond: this.cond.length > (this.frame ? this.frame.condBase : 0), steps: this.steps, children: [] };
    t.stack[t.stack.length - 1].children.push(node);
    t.stack.push(node);
    return node;
  }

  traceLeave(node, value, failed) {
    const t = this.trace;
    if (!t || !node) return;
    node.steps = this.steps - node.steps;
    if (failed) node.note = failed;
    else if (value !== undefined && value !== UNDEF) { const v = value && value.k === 'lazy' && value.done ? value.value : value; node.result = traceValue(v); }
    if (t.stack[t.stack.length - 1] === node) t.stack.pop();
  }

  // A call the analysis did not run: a leaf with the reason.
  traceLeaf(name, note) {
    const t = this.trace;
    if (!t || t.count >= TRACE_LIMIT) { if (t) t.truncated = true; return; }
    t.count++;
    t.stack[t.stack.length - 1].children.push({ name, note, children: [], skipped: true });
  }

  // Something 1C does beyond the form's data that the preview does not
  // reproduce: writing to the base (write), closing the form (close), a message
  // to the user (message). Reported so a view can say what was not done.
  srcHere(node) {
    const frame = this.stack[this.stack.length - 1];
    return frame && frame.src ? shortSrc(frame.src.name) + ':' + (node ? node.line : '?') : '';
  }

  // A window a handler opens: the host shows it over the form. Its parameters
  // become its data set's Параметры; on closing its result goes to the
  // continuation (a procedure of this form) or to the owner's ОбработкаВыбора.
  requestForm(name, params, notify, owner, node, extra) {
    if (!name) return;
    const p = this.force(params);
    const fields = p && p.k === 'struct' ? [...p.map.values()].map((f) => [f.name, windowRaw(f.value)]).filter(([, x]) => x !== undefined) : [];
    const open = { name, params: Object.fromEntries(fields), notify: null, choice: null, owner: null, answered: false, modal: false, cond: this.cond.length > 0, src: this.srcHere(node), ...extra };
    if (notify && notify.k === 'notify' && notify.proc && notify.owner.k === 'form') open.notify = { proc: notify.proc, extra: windowRaw(notify.extra) ?? null };
    else if (owner && owner.k === 'item') open.owner = owner.node.name;
    else if (owner && owner.k === 'form') {
      const h = this.eventHandlers('ChoiceProcessing');
      if (h.main || h.override || h.before.length || h.after.length) open.choice = h;
    }
    this.formOpens.push(open);
  }

  action(kind, text, node) {
    if (kind === 'message' && this.jobMessages) { this.jobMessages.push(this.jobMessage(text)); return; }
    const src = this.srcHere(node);
    // A run shows every message, the same words again too; an analysis names each once.
    const key = kind + '|' + text + (kind === 'message' && this.strict && !this.cond.length && this.actions.size < 10000 ? '|' + this.actions.size : '');
    if (!this.actions.has(key)) this.actions.set(key, { kind, text, src, cond: this.cond.length > 0 || !!this.reusedUnder });
  }

  note(kind, text) {
    const key = kind + ': ' + text;
    this.notes.set(key, (this.notes.get(key) || 0) + 1);
  }

  newRec(type, text) { return this.born({ k: 'rec', type, text, props: new Map(), calls: [], items: [], itemConds: [] }); }

  // A template of a metadata object by its name: a text document (Template.txt), a spreadsheet document
  // or a data composition schema with its data sets (Template.xml); null when the dump has none of them.
  // templateOf names the template (the editor opens it from the value).
  templateValue(coll, name, template, node) {
    const of = (value, kind) => Object.assign(value, { templateOf: { collection: COLLECTIONS[coll.toLowerCase()] || coll, object: name, template, kind } });
    const text = this.index.templateText ? this.index.templateText(coll, name, template) : null;
    if (text != null) {
      const doc = this.newRec('ТекстовыйДокумент', this.text(node));
      doc.templateText = text;
      return of(doc, 'text');
    }
    const found = this.index.templateXml ? this.index.templateXml(coll, name, template) : null;
    if (!found) return null;
    if (found.kind === 'spreadsheet') return of(tabDocOfTemplate(this.hostSide(), found.text), 'spreadsheet');
    if (found.kind === 'look') { const look = this.newRec('МакетОформленияКомпоновкиДанных', this.text(node)); look.lookXml = found.text; return of(look, 'look'); }
    const xml = found.text;
    const run = this.options.computing ? dcsOfXml(this.hostSide(), xml) : null;
    if (run) return of(run, 'dcs');
    const field = (n, value) => [n.toLowerCase(), { name: n, value }];
    const sets = dcsDataSets(xml).map((d) => this.born({ k: 'struct', dcsTemplate: true, dcsType: DCS_SET_TYPES[d.type] || 'НаборДанныхСхемыКомпоновкиДанных', map: new Map([
      field('Имя', str(d.name)), ...(d.query != null ? [field('Запрос', str(d.query))] : []), ...(d.dataSource != null ? [field('ИсточникДанных', str(d.dataSource))] : [])]) }));
    const collection = this.born({ k: 'array', items: sets, conds: sets.map(() => null), dcsItems: true, dcsSets: true });
    return of(this.born({ k: 'struct', dcsTemplate: true, dcsType: 'СхемаКомпоновкиДанных', map: new Map([field('НаборыДанных', collection)]) }), 'dcs');
  }

  // ПолучитьМакет("Имя") of the module's own object (its object or manager module; ЭтотОбъект in the
  // object module): the template, or null.
  ownTemplate(arg, node) {
    const m = this.frame && this.frame.module;
    const own = m && (m.kind === 'object' || m.kind === 'manager') ? /^([^.]+)\.([^.]+)/.exec(m.name) : null;
    const x = arg ? this.force(arg) : null;
    return own && x && x.k === 'str' ? this.templateValue(own[1], own[2], x.v, node) : null;
  }

  // A data set of a schema's НаборыДанных by its name, or undefined.
  dcsSetNamed(arr, name) {
    const l = String(name).toLowerCase();
    return arr.items.find((s) => s && s.k === 'struct' && s.map.get('имя') && String(s.map.get('имя').value.v).toLowerCase() === l);
  }

  // The side of the interpreter the objects with a state work through (bsl-host-objects.mjs).
  hostSide() {
    return (this.hostEnv ||= hostEnv(this, {
      UNDEF, str, num, bool,
      text: (v) => this.stringOf(v),
      // Whether the configuration has an object by its full name; undefined — not known.
      hasObject: (name) => { const m = this.strict && this.index.source && (this.hasConfiguration ??= !!this.index.source.read('', 'Configuration.xml')) ? mdFindFull(this.index.source, name) : undefined; return m === undefined ? undefined : !!m; },
      // The inner string of a value that has the identifiers of the base in it (types, references): over its data a text of
      // its own, the same for the same value, which ЗначениеИзСтрокиВнутр gives the value back from.
      innerStandIn: (v) => {
        const t = v && dbOn(this) ? stableText(this, v) : null;
        if (t == null) return null;
        const s = '{"#",' + t + '}';
        (this.innerStrings ||= new Map()).set(s, this.copyValue(v));
        return str(s);
      },
      innerOfStandIn: (s) => { const v = this.innerStrings && this.innerStrings.get(s); return v ? this.copyValue(v) : null; },
      format: (v, fmt) => { const r = formatValue(v, str(fmt)); return r && r.k === 'str' ? r.v : null; },
      numText: (v) => (v.d !== undefined ? decText(v.d, v.s, '.', '') : formatValue(v, str('ЧРД=.; ЧГ=0; ЧН=0')).v),
      uuidOf: (t) => { const r = this.newRec('УникальныйИдентификатор', 'Новый УникальныйИдентификатор'); r.exactType = true; r.uuid = String(t).toLowerCase(); return r; },
      structOf: (pairs, isMap) => { const s = this.born({ k: 'struct', map: new Entries(), ...(isMap ? { isMap: true } : {}) }); for (const [key, value] of pairs) s.map.set(this.keyOf(s, key), { name: key.k === 'str' ? key.v : show(key), key, value }); return s; },
      // columns: [[name, title]], rows: values in their order.
      table: (columns, rows) => {
        const t = { k: 'array', items: [], conds: [], tabular: true, valueTable: true, columns: new Map(columns.map(([c]) => [c.toLowerCase(), ''])), columnNames: new Map(columns.map(([c]) => [c.toLowerCase(), c])), columnTitles: new Map(columns.filter(([, x]) => x).map(([c, x]) => [c.toLowerCase(), x])) };
        for (const r of rows) { t.items.push(ownRow(t, this.born({ k: 'struct', columns: t.columns, map: new Map(columns.map(([c], i) => [c.toLowerCase(), { name: c, value: r[i] || UNDEF }])) }))); t.conds.push(null); }
        return t;
      },
      look: (type, args) => lookRec(this.newRec(type, type + '(' + args.map(show).join(', ') + ')'), args),
      sdbl: () => sdblCore(),
      number: (t) => numberIn(String(t)),
      compare: compareValues,
      // The records of a data composition ({ cells: Map(field -> value), children }) put into a value table or
      // tree; columns: [{ l, name, title }]. loseTable — what is in it is not known from here on.
      fillTable: (to, columns, records) => {
        const holder = to.isTree ? to.holder : to;
        for (const c of columns) {
          const key = c.name.toLowerCase();
          if (holder.columns.has(key)) continue;
          holder.columns.set(key, '');
          (holder.columnNames ||= new Map()).set(key, c.name);
          if (c.title) (holder.columnTitles ||= new Map()).set(key, c.title);
          if (c.types) (holder.columnTypes ||= new Map()).set(key, { k: 'typedesc', types: c.types, text: c.types.join(', ') });
          else if (c.types === null) (holder.typeUnknown ||= new Set()).add(key);
        }
        const put = (rows, list) => {
          for (const r of list) {
            const row = this.addTableRow(rows, { line: 0 });
            for (const key of holder.columns.keys()) {
              const c = columns.find((x) => x.name.toLowerCase() === key), v = c && r.cells.get(c.l);
              if (v || !(holder.columnTypes && holder.columnTypes.get(key))) row.map.set(key, { name: (holder.columnNames && holder.columnNames.get(key)) || key, value: v || UNDEF });
              else if (c && c.types) row.map.set(key, { name: c.name, value: UNDEF });
            }
            if (to.isTree) put(treeChildren(row), r.children);
            else put(rows, r.children);
          }
        };
        put(to.isTree ? to.treeTop : to, records);
      },
      loseTable: (to) => { (this.lostResults ||= new Set()).add('результат компоновки данных'); const rows = to.isTree ? to.treeTop : to; this.addTableRow(rows, { line: 0 }); rows.conds[rows.conds.length - 1] = ['результат компоновки данных']; (to.isTree ? to.holder : to).columns.set(ANY_COLUMN, ''); },
      loseSheet: (doc, why) => { if (why) (this.unsupported ||= new Set()).add('отчёт СКД: ' + why); if (doc.k === 'rec' && doc.state) hSet(this.hostSide(), doc, 'lost', hostRaw(why ? 'отчёт СКД: ' + why : true)); },
      newSheet: () => newTabDoc(this.hostSide()),
      // The report of a data composition put out at the end of a spreadsheet document.
      fillSheet: (doc, plan, external) => tabOfSheet(this.hostSide(), doc, dcsSheetOf(this.hostSide(), plan, external)),
      // The appearance templates by name: the standard ones; with a name — the XML of that one in the configuration.
      sheetLooks: (name) => {
        if (!name) return { ...(this.options.sheetLooks || globalThis.DcsStandardLooks) };
        const found = this.index.templateXml ? this.index.templateXml('ОбщиеМакеты', name, name) : null;
        return found && found.kind === 'look' ? found.text : null;
      },
      lookPart,
      // A function of a common module by its name; null — there is no such one.
      callModule: (owner, name, args) => {
        const module = this.index.commonModule(owner, 'server'), entry = module && module.get(name.toLowerCase());
        if (!module && !(this.index.commonModules || []).length) return undefined;
        if (!entry || ![entry.base, entry.ext, entry.change].some((m) => m && m.exported)) return null;
        return this.force(this.invokeEntry(module, entry, args.map((value) => ({ value, ref: null })), false, null));
      },
      // A function of a manager, «Константы.Валюта.Получить», with the values of its arguments.
      callManager: (name, args) => {
        const expr = parseModule('Функция __Вызов()\nВозврат ' + name + '(' + args.map(() => '0').join(', ') + ');\nКонецФункции').methods.get('__вызов').body[0].value;
        expr.args.forEach((x, i) => { x.given = { value: args[i] }; });
        const probe = this.probe;
        this.probe = null;
        try { return this.force(this.eval(expr)); } finally { this.probe = probe; }
      },
      today: () => this.force(this.mocks.now && !this.mocks.data.has('текущаядата') ? { k: 'date', v: this.mocks.now.local } : this.dataValue('ТекущаяДата')),
      periodText: (rec) => periodText(this.hostSide(), rec),
      newPeriod: (args) => newPeriod(this.hostSide(), args),
      newStart: (args) => newStart(this.hostSide(), args),
      valueList: (items) => ({ k: 'array', valueList: true, conds: items.map(() => null), items: items.map(([value, text, mark]) => this.born({ k: 'struct', listItem: true, map: new Map([['значение', { name: 'Значение', value }], ['представление', { name: 'Представление', value: str(text) }], ['пометка', { name: 'Пометка', value: bool(mark) }]]) })) }),
      newUuid: () => newUuid(),
      // A whole value put to a ЗаписьJSON with the default settings; null — its text is not known.
      jsonWrite: (w, text) => { w.jsonOut = text != null && w.jsonOut === '' && w.jsonFmt === JSON_DEFAULT ? text : null; },
      jsonWhole: (r) => (r && r.k === 'rec' && /^(чтениеjson|jsonreader)$/i.test(r.type || '') && r.jsonTokens === undefined && !r.jsonWhole ? r.jsonText ?? null : null),
      errorInfo: ({ error, info, full }) => {
        const r = Object.assign(this.newRec('ИнформацияОбОшибке'), { exactType: true });
        r.errorTexts = { brief: str(error), detail: str(full) };
        for (const n of ['описание', 'description']) r.props.set(n, str(error));
        for (const n of ['причина', 'cause']) r.props.set(n, UNDEF);
        for (const n of ['код', 'code']) r.props.set(n, (info || NO_ERROR_INFO).code || str(''));
        for (const n of ['дополнительнаяинформация', 'additionalinfo']) r.props.set(n, (info || NO_ERROR_INFO).extra || str(''));
        return r;
      },
      fileBytes: (x) => { const h = this.hostSide(); return x && x.k === 'str' ? h.readFile(x.v) : null; },
      // Whether the references of a catalog have parents; null — not known.
      hierarchical: (type) => { const [kind, name] = type.split('.'); return /^(планвидовхар|chartofchar)/i.test(kind) ? 'folders' : /^(план|chart)/i.test(kind) ? 'items' : /^(справочник|catalog)$/i.test(kind) ? this.index.hierarchical ? this.index.hierarchical('Catalogs', name) : null : false; },
      // Whether a field of a table of the configuration is a date with no time.
      dayField: (table, field) => {
        const [kind, name] = table.split('.'), dir = REGISTER_DIRS[kind.toLowerCase()] || FORM_KINDS[kind.toLowerCase()], at = (l) => l && l.find((a) => a.name.toLowerCase() === field.toLowerCase());
        if (!dir || !name || !this.index.objectMeta) return false;
        const a = REGISTER_DIRS[kind.toLowerCase()] ? at(this.index.registerFields(dir, name)) : at((this.index.objectMeta(dir, name) || {}).attributes);
        return !!(a && a.quals && a.quals.date === 'Date' && a.types.length === 1);
      },
      // An attribute of a reference by the rows of its table; null — ask with a query.
      refField: (v, name) => { if (name.includes('.') || !v || v.k !== 'mdenum') return null; const own = dbReference(this, v, name.toLowerCase()), got = own && this.force(own); return got && got.k !== 'unknown' && got.k !== 'lazy' ? got : null; },
      // The place of a value in its enumeration; -1 — not known.
      enumPlace: (text) => {
        const [, name, value] = text.split('.'), key = String(name).toLowerCase(), known = (this.enumPlaces ||= new Map());
        if (!known.has(key)) known.set(key, ['', ...this.index.source.extensions].flatMap((owner) => parseEnumValues(this.index.source.read(owner, 'Enums/' + name + '.xml') || '')).map((v) => String(v.name || v).toLowerCase()));
        return known.get(key).indexOf(String(value).toLowerCase());
      },
      // What the metadata call a field of a table and the attributes after it: «Номенклатура.Использовать упаковки»; '' — not known.
      columnTitle: (table, parts) => {
        const [kind, name, part] = table.split('.'), dir = REGISTER_DIRS[kind.toLowerCase()] || FORM_KINDS[kind.toLowerCase()], low = (s) => String(s || '').toLowerCase();
        if (!dir || !name || !this.index.objectMeta) return '';
        const reg = REGISTER_DIRS[kind.toLowerCase()], meta = reg ? null : this.index.objectMeta(dir, name), list = reg ? this.index.registerFields(dir, name) : part ? ((meta && meta.tabular || []).find((t) => low(t.name) === low(part)) || {}).attributes : meta && meta.attributes;
        const own = (list || []).find((a) => low(a.name) === low(parts[0])), said = own && (own.synonym || reg && ['Измерения', 'Ресурсы', 'Реквизиты'].map((part) => mdProperty(this.index.source, { k: 'md', path: [dir, name, part, own.name] }, 'синоним', false)).map((s) => s && s.k === 'str' && s.v).find(Boolean));
        if (!said) return '';
        const out = [said];
        for (let i = 1, td = null; i < parts.length; i++) {
          if (!td) { const cols = queryResultColumns('ВЫБРАТЬ Т.' + parts[0] + ' КАК А ИЗ ' + table + ' КАК Т', queryTypeMeta(this.index), new Map()); if (!cols || qrPartial(cols[0])) return ''; td = typeDescriptionOf(cols[0]); }
          const next = td.types.filter((t) => /^\p{L}+Ссылка\.[^.]+$/u.test(t)).map((t) => this.attributeOfType(t.replace('Ссылка.', '.'), parts[i])).find(Boolean);
          if (!next) return '';
          out.push(next.title);
          td = next.td;
        }
        return out.join('.');
      },
      // Whether the functional options turn off a field of a table, or the one thing its values are of; only what the options are known for.
      fieldOff: (table, field) => {
        const [kind, name, part] = table.split('.'), low = kind.toLowerCase(), dir = REGISTER_DIRS[low] || FORM_KINDS[low], own = REGISTER_DIRS[low] ? dir.replace(/s$/, '') : dir && MD_SINGULAR[dir];
        if (!own || !name || !this.index.functionalOptionContent) return false;
        const at = own + '.' + name, reg = REGISTER_DIRS[low], same = (a) => a.name.toLowerCase() === field.toLowerCase();
        if (this.partOff([at, ...(reg ? ['dimension', 'resource', 'attribute'].map((k) => at + '.' + k + '.' + field) : part ? [at + '.tabularsection.' + part, at + '.tabularsection.' + part + '.attribute.' + field] : [at + '.attribute.' + field])])) return true;
        const meta = reg ? null : this.index.objectMeta(dir, name), list = reg ? this.index.registerFields(dir, name) : part ? ((meta && meta.tabular || []).find((t) => t.name.toLowerCase() === part.toLowerCase()) || {}).attributes : meta && meta.attributes, a = (list || []).find(same);
        return !!a && a.types.length > 0 && a.types.every((t) => { const m = /^cfg:(\w+)Ref\.(.+)$/.exec(t); return !!m && this.partOff([m[1] + '.' + m[2]]); });
      },
      // Whether every type of a column is a reference to what the options turn off.
      typesOff: (td) => td.types.length > 0 && td.types.every((t) => { const m = /^(\p{L}+)Ссылка\.([^.]+)$/u.exec(t), dir = m && FORM_KINDS[m[1].toLowerCase()]; return !!dir && this.partOff([MD_SINGULAR[dir] + '.' + m[2]]); }),
      // The types of the columns of a query by the metadata: Map(lower name -> type description), without the ones not known.
      queryTypes: (text, params) => {
        const cols = queryResultColumns(text, queryTypeMeta(this.index), dosParamTypes(params));
        return cols && new Map(cols.filter((c) => !qrPartial(c)).map((c) => [c.name.toLowerCase(), typeDescriptionOf(c)]));
      },
      // An attribute of the references of a type: { name, title, td }; undefined — they have none, null — not known.
      attrTypes: (td, name) => {
        const refs = td.types.filter((t) => /^\p{L}+Ссылка\.[^.]+$/u.test(t)).map((t) => t.replace('Ссылка.', '.'));
        let found = null, missed = false;
        for (const t of refs) {
          const own = this.attributeOfType(t, name);
          if (own === null) return null;
          if (!own) { missed = true; continue; }
          found = found ? { ...found, td: { ...found.td, types: [...new Set([...found.td.types, ...own.td.types])] } } : own;
        }
        return found || (missed || td.types.length ? undefined : null);
      },
      // given: Map(lower name -> table) — tables the text reads beside those of the base (tempTable).
      runQuery: (text, params, given = null) => {
        const q = this.newRec('Запрос', 'Новый Запрос');
        q.props.set('текст', text);
        q.params = queryParams([...(params ? params.map.values() : [])].map((f) => [f.name.toLowerCase(), this.force(f.value), f.name]));
        if (given) q.mockTemp = given;
        return this.queryMethod(q, 'выполнить', []);
      },
      tempTable: (names, rows, typeOf) => Object.assign(qTable(names, rows.map((r) => new Map([...r].map(([k, v]) => [k, toTable(v)])))), { columnTds: () => new Map(names.map((n) => [n.toLowerCase(), dosXmlTypes(typeOf(n))])) }),
      newQuery: (text, params) => {
        const q = this.newRec('Запрос', 'Новый Запрос');
        q.exactType = true;
        q.props.set('текст', text); q.props.set('text', text);
        q.params = queryParams(params.map(([n, v]) => [n.toLowerCase(), v, n]));
        q.paramNames = new Map(params.map(([n]) => [n.toLowerCase(), n]));
        return q;
      },
      refuseQuery: (text, e) => { if (this.strict) this.refuseQuery(text, e, this.hostEnv.hostNode); },
      checkQuery: (text) => { if (this.strict) this.checkQueryTables(text, this.hostEnv.hostNode); },
      // ПривестиЗначение of a type description, and the empty value of one; null — not known.
      adjust: (td, v) => adjustValue(td, v) || (td.types.length === 1 && v.k === 'undef' ? this.typedDefault(td.types[0]) : null),
      emptyOf: (td) => (td.types.length === 1 ? adjustValue(td, UNDEF) || this.typedDefault(td.types[0]) || null : UNDEF),
      columnTypes: (rec) => knownColumnTypes(rec.resultColumns.map((c) => c.toLowerCase()), rec.result, rec.columnTds || null),
      // A parameter the method gives back (ПолучитьHTML).
      assign: (i, v) => { const n = this.hostEnv.hostNode, to = n && n.args && n.args[i]; if (to) this.assign(to, v || unknown(this.text(to)), n); },
      orderKey: (v) => qValueKey(toTable(v)),
    }));
  }

  // A method of a common module run as a background job: { error: null | text, info, messages }; null — not known.
  runJob(name, values, node) {
    const [owner, ...rest] = name.split('.');
    const method = rest.join('.');
    const module = this.index.commonModule(owner);
    const entry = module && module.get(method.toLowerCase());
    const own = entry && (entry.base || entry.ext || entry.change);
    if (!own || !own.exported) {
      if (!module && !this.index.commonModuleNames.size) return null;
      if (module || !this.index.isCommonModule(owner.toLowerCase())) this.fail('Метод задания не найден:  ' + owner + ':' + method, node);
      return null;
    }
    const wrong = values.length > own.params.length ? 'Слишком много фактических параметров' : own.params.slice(values.length).some((p) => !p.def) ? 'Недостаточно фактических параметров' : '';
    if (wrong && this.options.checking) this.warn('Фоновое задание «' + name + '» завершится ошибкой: ' + wrong, node);
    if (wrong) return { error: wrong, full: wrong, info: null, messages: [] };
    const args = values.map((v) => ({ value: cloneValue(v), ref: null }));
    const was = [this.jobMessages, this.tryScopes, this.lastError, this.lastErrorText, this.lastErrorUnknown, this.lastErrorInfo];
    const messages = this.jobMessages = [];
    let failed = '';
    this.tryScopes = [];
    this.tryDepth = (this.tryDepth || 0) + 1;
    const known = this.platformErrors.size;
    try {
      this.force(this.callExternal(module, method.toLowerCase(), values.map(() => ({ t: 'undef', line: node.line })), args, node));
      return { error: null, messages };
    } catch (e) {
      if (!(e instanceof BslException)) throw e;
      // An error of the platform stops the job; the code's own exception is not a mistake.
      if (this.options.checking && [...this.platformErrors.values()].slice(known).some((x) => e.message.endsWith(': ' + x.message))) failed = e.message;
      return { error: e.message.replace(/^\{[^}]*\}: /, ''), full: e.message, info: e.errorInfo, messages };
    } finally {
      this.tryDepth--;
      [this.jobMessages, this.tryScopes, this.lastError, this.lastErrorText, this.lastErrorUnknown, this.lastErrorInfo] = was;
      if (failed) this.warn('Фоновое задание «' + name + '» завершится ошибкой: ' + failed, node);
    }
  }
  jobMessage(text) {
    const m = this.newRec('СообщениеПользователю');
    m.exactType = true;
    for (const n of ['текст', 'text']) m.props.set(n, str(text));
    return m;
  }

  // ПользователиИнформационнойБазы.ТекущийПользователь() over the tables of a base: the user the data are of. The name is that of
  // mocks.calls «ИмяПользователя()», else of the row of Справочник.Пользователи.
  baseUser() {
    if (this.baseUserRec) return this.baseUserRec;
    const r = this.newRec('ПользовательИнформационнойБазы'), ref = this.force(this.dataValue('ПараметрыСеанса.ТекущийПользователь') || UNDEF);
    const field = (n) => { const x = ref.k === 'mdenum' ? dbReference(this, ref, n) : null; return x && KNOWN.has(x.k) ? x : null; };
    const login = this.mocks.calls.get(mockKey('ИмяПользователя()')), shown = field('наименование'), id = ref.k === 'mdenum' ? dbReference(this, ref, 'идентификаторпользователяиб') : null;
    r.exactType = true;
    r.props.set('имя', typeof login === 'string' ? str(login) : shown || str('Пользователь'));
    r.props.set('полноеимя', shown || r.props.get('имя'));
    if (id && id.k === 'rec' && id.uuid) r.props.set('уникальныйидентификатор', id);
    return (this.baseUserRec = r);
  }

  // Документы.ТипВсеСсылки(): the types of the references of the configuration and its extensions.
  allRefsType(coll) {
    const dir = COLLECTIONS[String(coll).toLowerCase()], ref = refTypeOf(coll + '.X.Y');
    if (!dir || !ref) return null;
    const all = (this.index.allRefs ||= new Map());
    if (!all.has(dir)) {
      const tag = { ChartsOfAccounts: 'ChartOfAccounts', ChartsOfCharacteristicTypes: 'ChartOfCharacteristicTypes', ChartsOfCalculationTypes: 'ChartOfCalculationTypes', BusinessProcesses: 'BusinessProcess' }[dir] || dir.replace(/s$/, '');
      const names = new Set(), { source } = this.index;
      for (const owner of ['', ...(source.extensions || [])]) for (const m of (source.read(owner, 'Configuration.xml') || '').matchAll(new RegExp('<' + tag + '>([^<]+)</' + tag + '>', 'g'))) names.add(m[1].trim());
      all.set(dir, [...names].map((n) => ref.slice(0, -1) + n));
    }
    const types = all.get(dir);
    return { k: 'typedesc', types, text: types.join(', ') };
  }

  // The string of a value as Строка() gives it; null — not known.
  stringOf(v) {
    if (!v) return null;
    if (v.k === 'enum' && v.field != null) return v.field;
    if (v.k === 'enum' && v.title != null) return v.title;
    if (v.k === 'enum' && !v.mock && /^БиблиотекаКартинок\./i.test(v.text || '')) return 'Картинка';
    // A colour or a font of the configuration's style.
    const styled = this.strict && v.k === 'enum' && !v.mock ? /^(?:ЦветаСтиля|ШрифтыСтиля)\.([\p{L}\d_]+)$/iu.exec(v.text || '') : null;
    if (styled && this.index && this.index.source) {
      const xml = this.index.source.read('', 'StyleItems/' + styled[1] + '.xml');
      if (xml) return 'стиль: ' + (ownText(xml, 'Synonym') || styled[1]);
    }
    if (v.k === 'rec' && /^РасписаниеРегламентногоЗадания$/i.test(v.type) && this.strict) return scheduleText(v);
    if (v.k === 'rec' && v.type === 'ФорматированнаяСтрока' && v.formatted != null && this.strict) return v.formatted;
    if (v.k === 'form' && dbOn(this)) return 'ФормаКлиентскогоПриложения';
    const shown = sysEnumText(v);
    if (shown != null) return shown;
    if (v.k === 'rec' && v.uuid) return v.uuid;
    if (v.k === 'mdenum' && !v.mock) { const t = this.enumShown(v); if (t != null) return t; }
    // An expression of a query schema: its text.
    if (v.k === 'rec' && v.qsText != null) return v.qsText;
    // Отбор, Порядок, Выбор of the composition are written by what is in them.
    if (v.k === 'rec' && v.dc && this.strict) { const t = dcTextOf(v.dc, (x) => this.stringOf(this.force(x))); if (t != null) return t; }
    // «Начало этого месяца», or the date of an arbitrary one.
    if (v.k === 'rec' && v.type === 'СтандартнаяДатаНачала' && this.strict) {
      const at = v.state && v.state.get('kind'), day = v.state && v.state.get('day');
      return at && at.k === 'str' ? (at.v ? typePresentation(at.v).replace('прошлого дня', 'вчерашнего дня').replace('следующего дня', 'завтрашнего дня') : day && day.k === 'date' ? plain(day) : null) : null;
    }
    // Отбор of a set: «Период = "02.01.2020", Валюта = "руб."» of the elements in use (checked in 1C 8.3.27).
    if (v.k === 'rec' && v.shownBy) return v.shownBy(this);
    // An object whose presentation is known (a result of a regular expression search).
    if (v.k === 'rec' && v.shown != null) return String(v.shown);
    // An element of a value list: its presentation, else the value as it is shown; a list — the texts of them.
    if (this.strict && ((v.k === 'struct' && v.listItem) || (v.k === 'array' && v.valueList && !v.ofItem))) {
      const one = (x) => { const f = (k) => (x && x.map && x.map.get(k) ? this.force(x.map.get(k).value) : UNDEF), p = f('представление'); return p.k === 'str' && p.v ? p.v : this.stringOf(f('значение')); };
      const all = v.k === 'array' ? v.items.map(one) : [one(v)];
      if (all.every((t) => t != null)) return all.join('; ');
    }
    if (v.k === 'rec' && v.db && v.db.record) return v.type;
    // An object: as its reference, by the values it has now.
    if (v.k === 'rec' && v.db && v.db.coll && !v.db.record && !v.db.tool && dbOn(this) && !/^Регистр/.test(v.db.kind || '')) {
      return dbShown(this, v.db.ref || { k: 'mdenum', text: v.db.coll + '.' + v.db.name + '.0' }, { get: (l) => this.force(this.getMember(v, l, l, null)) }, true);
    }
    // A metadata object is written by its synonym, without one by its name.
    if (v.k === 'md' && v.path.length > 1 && v.path.length % 2 === 0) { const s = mdProperty(this.index.source, v, 'синоним', false), n = s && s.k === 'str' && s.v ? s : mdProperty(this.index.source, v, 'имя', false); if (n && n.k === 'str') return n.v; }
    if (v.k === 'typedesc' && v.types.length && v.types.every((t) => !/⟨/.test(t))) {
      // A description of thousands of types is written again and again: its text is kept by the list of the types.
      if (v.types.length < 20) return this.typesOf(v).map(typeTitle).join(', ');
      const held = (this.typeTexts ||= new WeakMap()), known = held.get(v.types);
      if (known && known.size === v.types.length) return known.text;
      const text = this.typesOf(v).map(typeTitle).join(', ');
      held.set(v.types, { size: v.types.length, text });
      return text;
    }
    if (v.k === 'promise') return 'Обещание';
    if (v.k === 'rec' && v.ownText) return v.ownText;
    // A collection, its row and a manager are written as the names of their types.
    if ((v.k === 'array' && !v.valueList) || (v.k === 'struct' && !v.listItem) || v.k === 'manager' || v.k === 'mdcoll' || v.k === 'module' || (v.k === 'md' && /^(Коллекция|ОбъектМетаданныхКонфигурация)/.test(valueTypeName(v)))) { const t = valueTypeName(v); if (t) return t; }
    return KNOWN.has(v.k) || ['type', 'array', 'struct'].includes(v.k) || (v.k === 'typedesc' && v.types.every((t) => !/^⟨/.test(t))) ? plain(v) : null;
  }

  // A message shown to the user, for ПолучитьСообщенияПользователю; one of a branch not decided leaves the list unknown.
  keepMessage(obj, text) {
    if (!this.strict) return;
    const kept = (this.userMessages ||= { items: [] });
    if (this.cond.length) { kept.open = true; return; }
    const rec = this.newRec('СообщениеПользователю');
    for (const k of ['поле', 'путькданным']) rec.props.set(k, str(''));
    if (obj) for (const [k, x] of obj.props) rec.props.set(k, x);
    else { const x = this.force(text), shown = x.k === 'str' ? x.v : this.stringOf(x); rec.props.set('текст', shown == null ? unknown('текст сообщения') : str(shown)); }
    kept.items.push(rec);
  }
  // A value of Form.xml (choiceOfXml) as the code sees it.
  // ПараметрыВыбора and СвязиПараметровВыбора of an item of a form or of an attribute of the metadata.
  choiceParameters(shown, links) {
    const items = choiceOfXml(shown, links ? 'ChoiceParameterLinks' : 'ChoiceParameters').map((x) => {
      const r = this.newRec(links ? 'СвязьПараметраВыбора' : 'ПараметрВыбора'), put = (k, v) => r.props.set(k, v);
      r.exactType = true; r.shown = r.type; put('имя', str(x.name));
      if (links) { put('путькданным', str(x.path)); put('изменениезначения', { k: 'enum', text: 'РежимИзмененияСвязанногоЗначения.' + (x.change === 'DontChange' ? 'НеИзменять' : 'Очищать') }); } else put('значение', this.choiceItemValue(x.value));
      return r;
    });
    return { k: 'array', items, conds: items.map(() => null), fixed: true };
  }
  choiceItemValue(x) {
    if (x === null) return unknown('значение формы');
    if (x === undefined) return UNDEF;
    if (typeof x === 'boolean') return bool(x);
    if (typeof x === 'number') return num(x);
    if (typeof x === 'string') return str(x);
    if (x.date) return { k: 'date', v: x.date };
    if (x.ref) return { k: 'mdenum', text: x.ref };
    return { k: 'array', items: x.items.map((y) => this.choiceItemValue(y)), conds: x.items.map(() => null), fixed: true };
  }
  // Индексы of a value table: only named and counted (a search gives the same without them).
  tableIndexes(vt) {
    const list = (vt.indexes ||= { k: 'array', items: [], conds: [] });
    return { ...this.newRec('ИндексыКоллекции'), exactType: true, shown: 'ИндексыКоллекции', indexesOf: vt, items: list.items };
  }
  // A name of a type 1C has: of the platform, or a reference to an object of the configuration.
  typeExists(name) {
    if (/^⟨/.test(name)) return true;
    if (!name.includes('.')) return platformType(name);
    const m = /^([\p{L}]+?)Ссылка\.([\p{L}\d_]+)$/iu.exec(name), source = this.index && this.index.source;
    if (!m || !source || source.read('', 'Configuration.xml') == null) return true;
    return referenceExists(source, name) !== false;
  }

  // The types of a description in the order of 1C (bsl-type-order.mjs).
  typesOf(td) {
    if (!this.strict) return td.types;
    if (!td.ordered) Object.defineProperty(td, 'ordered', { value: orderedTypes(this.index && this.index.source, td.types) });
    return td.ordered;
  }

  // The time zone of an argument; without one the session's: mocks.timezone or this computer's.
  zoneOf(x, node) {
    x = this.force(x);
    if (x.k === 'undef') return this.mocks.timezone || (this.mocks.now && this.mocks.now.zone) || ownZone();
    if (this.strict && !x.mock && ['num', 'bool', 'date', 'array', 'struct', 'type', 'typedesc'].includes(x.k)) { const t = this.stringOf(x); if (typeof t === 'string') x = str(t); }
    if (x.k !== 'str') return null;
    if (zoneShift(x.v.trim(), 0) == null || !x.v.trim()) { if (this.strict) this.fail('Ошибочный идентификатор часового пояса' + (x.v ? " '" + x.v + "'" : ''), node); return null; }
    return x.v.trim();
  }

  // A text of a query the parser refused raises with the words of 1C, when they are known.
  refuseQuery(text, e, node) {
    const said = !text.trim() ? '{(1, 1)}: Ожидается выражение "ВЫБРАТЬ"' : queryReservedName(text) || queryTextError(text, e);
    if (said) this.fail(said, node);
  }
  // So does one of a table of the configuration that is not there.
  checkQueryTables(text, node) {
    const reserved = queryReservedName(text);
    if (reserved) this.fail(reserved, node);
    let ast = null;
    try { ast = parsedQuery(text); } catch { return; }
    const missing = queryTableMissing(text, ast, (name) => { const [coll, own] = name.split('.'), plural = QUERY_COLLECTIONS[coll.toLowerCase()]; return !own || !plural || (this.hasMetadata(plural, own) && this.hasSection(plural, own, name.split('.')[2])); });
    if (missing) this.fail(missing, node);
  }

  // СхемаЗапроса (bsl-query-schema.mjs): its tree in a slot of the journal, its
  // collections and items views of it.
  qsEnv(node) {
    const env = (this.qsEnvCache ||= {
      model: (root) => { const v = root.qsBox && root.qsBox.get('model'); return v && v.k === 'qsmodel' ? v.m : null; },
      setModel: (root, m) => this.jset(root.qsBox, 'model', m ? { k: 'qsmodel', m } : unknown('СхемаЗапроса'), 'prop'),
      view: (type, kind, path, root) => {
        const rec = this.newRec(type);
        rec.exactType = true;
        if (kind !== 'expr') rec.shown = type;
        rec.qs = { root, kind, path };
        if (root.fresh) rec.fresh = root.fresh;
        if (kind === 'expr') { const t = qsExprText(env, rec); if (t != null) rec.qsText = t; }
        return rec;
      },
      str, num, bool, undef: UNDEF,
      fieldsOf: (name) => this.schemaFields(name),
      enumOf: (text) => ({ k: 'enum', text }),
      fail: (text) => this.fail(text, env.node),
      refuse: this.strict ? (text, e) => (e || !text.trim() ? this.refuseQuery(text, e, env.node) : this.checkQueryTables(text, env.node)) : null,
      force: (v) => this.force(v),
    });
    env.node = node;
    return env;
  }

  // ДоступныеПоля of a table of a query schema: [{ name, td }]; a tabular section has part, null: a table not known.
  schemaFields(table) {
    const memo = (this.schemaFieldsOf ||= new Map()), key = String(table).toLowerCase();
    if (memo.has(key)) return memo.get(key);
    const [kind, name, ...rest] = String(table).split('.'), top = name && !rest.length ? canonRef(kind + '.' + name).split('.')[0] : '', dir = COLLECTIONS[top] || REGISTER_DIRS[top];
    const names = (what) => (mdChildren(this.index.source, { k: 'md', path: [dir, name, what] }) || []).map((m) => m.path[m.path.length - 1]);
    let out = null;
    if (dir) {
      const std = names('СтандартныеРеквизиты'), has = new Set();
      const add = (n, part = null) => { const l = n.toLowerCase(); if (has.has(l)) return; has.add(l); out.push({ name: n, part }); };
      if (/Registers$/.test(dir)) {
        if (this.index.registerFields(dir, name)) {
          out = [];
          for (const n of ['Период', 'Регистратор', 'НомерСтроки', 'Активность', 'ВидДвижения']) if (std.includes(n)) add(n);
          for (const what of ['Измерения', 'Ресурсы', 'Реквизиты']) names(what).forEach((n) => add(n));
          if (std.includes('Регистратор') && std.includes('Период')) add('МоментВремени');
        }
      } else {
        const meta = this.index.objectMeta(dir, name);
        if (meta && std.length) {
          out = [];
          ['Ссылка', 'ВерсияДанных', 'ПометкаУдаления'].forEach((n) => add(n));
          for (const x of [...std, ...meta.attributes.map((f) => f.name)]) if (!/^(Предопределенный|ИмяПредопределенныхДанных)$/.test(x)) add(x);
          for (const t of meta.tabular || []) add(t.name, t);
          std.filter((n) => /^(Предопределенный|ИмяПредопределенныхДанных)$/.test(n)).forEach((n) => add(n));
          add('Представление');
          if (dir === 'Documents') add('МоментВремени');
        }
      }
    }
    memo.set(key, out);
    return out;
  }

  newQuerySchema() {
    const rec = this.newRec('СхемаЗапроса');
    rec.exactType = true;
    rec.shown = 'СхемаЗапроса';
    rec.qsBox = this.bornBox(new Map([['model', { k: 'qsmodel', m: qsNew() }]]));
    rec.fresh = { on: true };
    rec.qs = { root: rec, kind: 'schema', path: {} };
    return rec;
  }

  // ---------- forks: what both branches of an unknown condition wrote ----------
  // While a branch runs, the first write to each slot of an object that existed
  // before the fork keeps the old value (journal). After the branch the slots go
  // back, the other branch runs, and each slot takes the join of the two:
  // the same value, else unknown. Objects made inside the branch are its own.
  born(value) {
    this.bornBox(value.k === 'struct' ? value.map : value.props);
    return value;
  }
  // Outside the journals a birth is not kept: a journal opened later has a later
  // epoch, and a box with no birth is journaled as one born before it.
  bornBox(box) { if (box && this.journals && this.journals.length) (this.births ||= new WeakMap()).set(box, this.epoch || 0); return box; }
  // The same journal owns array cells, including aliases and by-reference writes.
  arraySlots(arr) {
    this.arrayBoxes ||= new WeakMap();
    if (!this.arrayBoxes.has(arr)) this.arrayBoxes.set(arr, {
      has: (i) => Object.hasOwn(arr.items, i), get: (i) => arr.items[i],
      set: (i, v) => { arr.items[i] = v; }, delete: (i) => { delete arr.items[i]; },
    });
    return this.arrayBoxes.get(arr);
  }
  setIndex(arr, key, value, node) {
    if (this.strict && (arr.valueList || arr.valueTable || arr.treeRows) && !arr.part && !arr.set && !arr.ofItem) this.fail('Индексированное значение доступно только для чтения', node);
    if (this.strict) this.getIndex(arr, key, node);
    if (key.k !== 'num' || Math.floor(key.v) < 0 || Math.floor(key.v) >= arr.items.length) return;
    this.jset(this.arraySlots(arr), Math.floor(key.v), value, 'value');
  }
  // Установить cuts the index towards zero: Установить(-0.5, X) writes element 0 (1C).
  setByMethod(arr, key, value, node) {
    if (key.k === 'num' && key.v > -1 && key.v < 0) key = num(0);
    this.setIndex(arr, key, value, node);
  }
  jset(box, key, value, kind, label) {
    this.jtouch(box, key, kind, label);
    box.set(key, value);
  }
  jdelete(box, key, kind) {
    this.jtouch(box, key, kind);
    box.delete(key);
  }
  jtouch(box, key, kind, label) {
    const j = this.journals && this.journals[this.journals.length - 1];
    if (!j) return;
    const birth = this.births && this.births.get(box);
    if (birth !== undefined && birth >= j.epoch && !this.journals.some((x) => x.capture)) return;
    let olds = j.slots.get(box);
    if (!olds) { olds = new Map(); j.slots.set(box, olds); j.kinds.set(box, kind); if (label) j.labels.set(box, label); }
    if (!olds.has(key)) { olds.set(key, box.has(key) ? { v: box.get(key) } : null); j.cells++; this.kept++; }
  }
  openJournal() {
    this.epoch = (this.epoch || 0) + 1;
    const j = { epoch: this.epoch, slots: new Map(), kinds: new Map(), labels: new Map(), cells: 0, capture: undefined };
    (this.journals ||= []).push(j);
    return j;
  }
  // A closed journal hands its old values to the enclosing one.
  closeJournal(j) {
    const i = this.journals.lastIndexOf(j);
    if (i < 0) return;
    for (let k = i; k < this.journals.length; k++) this.kept -= this.journals[k].cells;
    setLength(this.journals, i);
    const parent = this.journals[i - 1];
    if (!parent) return;
    for (const [box, olds] of j.slots) {
      const birth = this.births && this.births.get(box);
      if (birth !== undefined && birth >= parent.epoch && !this.journals.some((x) => x.capture)) continue;
      let p = parent.slots.get(box);
      if (!p) { p = new Map(); parent.slots.set(box, p); parent.kinds.set(box, j.kinds.get(box)); if (j.labels.has(box)) parent.labels.set(box, j.labels.get(box)); }
      for (const [k, old] of olds) if (!p.has(k)) { p.set(k, old); parent.cells++; this.kept++; }
    }
  }
  // The values a branch left; its slots go back to what they were before it.
  rollback(j) {
    const after = new Map();
    for (const [box, olds] of j.slots) {
      const m = new Map();
      for (const [k, old] of olds) {
        m.set(k, box.has(k) ? { v: box.get(k) } : null);
        if (old) box.set(k, old.v); else box.delete(k);
      }
      after.set(box, m);
    }
    return after;
  }
  // Each slot written on a path: the join of what path A left and what path B left (now there).
  joinHeap(jA, afterA, jB) {
    const boxes = new Set([...jA.slots.keys(), ...jB.slots.keys()]);
    for (const box of boxes) {
      const kind = jA.kinds.get(box) || jB.kinds.get(box);
      const label = jA.labels.get(box) || jB.labels.get(box);
      const oa = jA.slots.get(box);
      const ob = jB.slots.get(box);
      const keys = new Set([...(oa ? oa.keys() : []), ...(ob ? ob.keys() : [])]);
      for (const k of keys) {
        const old = oa && oa.has(k) ? oa.get(k) : ob.get(k);
        const a = afterA.has(box) && afterA.get(box).has(k) ? afterA.get(box).get(k) : old;
        const b = ob && ob.has(k) ? (box.has(k) ? { v: box.get(k) } : null) : old;
        const v = this.joinSlot(kind, label ? label + '.' + k : k, a, b);
        if (v === undefined) box.delete(k); else box.set(k, v);
      }
    }
  }
  joinSlot(kind, key, a, b) {
    if (!a && !b) return undefined;
    // A key of a structure added on one path keeps the conditions it was added
    // under; a value of the data written on one path is what its field shows.
    if (!a || !b) {
      if (kind === 'struct') return (a || b).v;
      if (kind === 'data') return { ...(a || b).v, partial: true };
      return byCondition(unknown(String(key) + ' (зависит от условия)'));
    }
    if (a.v === b.v) return a.v;
    if (kind === 'struct') return sameValue(this.force(a.v.value), this.force(b.v.value)) ? a.v : { ...a.v, value: either(this.force(a.v.value), this.force(b.v.value), a.v.name + ' (зависит от условия)') };
    if (kind === 'data') {
      const partial = !!(a.v.partial || b.v.partial);
      const v = sameValue(a.v.value, b.v.value) ? a.v : { ...a.v, value: either(a.v.value, b.v.value, a.v.path) };
      return !!v.partial === partial ? v : { ...v, partial };
    }
    return sameValue(a.v, b.v) ? a.v : either(this.force(a.v), this.force(b.v), String(key) + ' (зависит от условия)');
  }

  // A branch on L <> R (or L = R) where L is a variable or a property of an
  // item: on the path where they are equal, L holds R. So «Если Элемент[Свойство]
  // <> Значение Тогда Элемент[Свойство] = Значение» leaves Значение on both paths.
  assumeEqual(cond, equalOnA) {
    let c = cond;
    while (c.t === 'paren') c = c.e;
    if (c.t !== 'bin' || (c.op !== '=' && c.op !== '<>') || !plainExpr(c.l) || !plainExpr(c.r)) return null;
    const slot = () => {
      if (c.l.t !== 'member' && c.l.t !== 'index') return null;
      const obj = this.force(this.eval(c.l.obj));
      if (obj.k !== 'item') return null;
      const key = c.l.t === 'member' ? c.l.lname : this.force(this.eval(c.l.index));
      const name = typeof key === 'string' ? key : key.k === 'str' ? key.v.toLowerCase() : null;
      return name ? { node: obj.node, prop: name } : null;
    };
    const assume = (onA) => {
      if ((c.op === '=') !== onA) return;
      const value = this.force(this.eval(c.r));
      if (c.l.t === 'id') { if (this.frame.vars.has(c.l.lname)) this.frame.vars.set(c.l.lname, value); return; }
      const s = slot();
      if (s) this.jset(s.node.props, s.prop, value, 'prop', 'Элементы.' + s.node.name);
    };
    // «Если Элемент.Свойство <> Значение Тогда Элемент.Свойство = Значение»: the
    // property is Значение on both paths, so the write does not depend on the test.
    if (c.op === '<>') { const s = slot(); if (s) assume.guard = { ...s, value: this.force(this.eval(c.r)) }; }
    void equalOnA;
    return assume;
  }
  // A branch's run: an exception of the code is a path that leaves.
  branch(run) {
    let result;
    try { result = run(); } catch (err) {
      if (!(err instanceof BslException)) throw err;
      result = { kind: 'return', value: UNDEF, raised: true, error: err.message, captured: err.captured, errorInfo: err.errorInfo };
    }
    if (result.raised) {
      if (this.frame) this.frame.failedPaths = true;
      const scope = this.tryScopes?.at(-1);
      if (!scope && this.phase) this.maybeRefused ||= this.phase;
      if (scope && !result.captured?.has(scope)) {
        (result.captured ||= new Set()).add(scope);
        this.addFailure(scope, { ...this.pathSnapshot(scope), status: result });
      }
    }
    return result;
  }

  // A failed branch must reach its catch with the heap and locals at the
  // failure, before sibling branches run. The existing slot journal supplies
  // snapshots without cloning form identities, aliases or the whole analyzer.
  pathSnapshot(scope) {
    const heap = new Map();
    for (const j of this.journals.slice(this.journals.indexOf(scope.journal))) {
      for (const [box, olds] of j.slots) {
        if (!heap.has(box)) heap.set(box, new Map());
        for (const key of olds.keys()) heap.get(box).set(key, box.has(key) ? { v: box.get(key) } : null);
      }
    }
    // Kept until the Попытка ends (kept, maxKept).
    let cells = scope.frame.vars.size;
    for (const m of heap.values()) cells += m.size;
    this.keep(scope, cells);
    return { heap, cells, vars: new Map(scope.frame.vars), cond: this.cond.slice() };
  }
  keep(scope, cells) {
    scope.cells += cells;
    this.kept += cells;
  }

  // A Попытка keeps its failures apart (each runs its Исключение) up to a budget;
  // the next ones join the last: each snapshot holds every slot written since the
  // Попытка, and a call tree under it raises a thousand times (library checks).
  addFailure(scope, failure) {
    if (!scope.failures.length || (scope.failures.length < TRY_FAILURES && scope.cells <= TRY_KEPT)) scope.failures.push(failure);
    else this.joinFailure(scope, failure);
  }
  // The failure joins the last one kept.
  joinFailure(scope, failure) {
    // Its work goes over every slot written since the Попытка: counted as steps, else a run within its steps takes minutes.
    this.steps += Math.ceil(failure.cells / JOINED_CELLS_A_STEP);
    const last = scope.failures[scope.failures.length - 1];
    const journals = this.journals.slice(this.journals.indexOf(scope.journal));
    // A slot a failure did not write holds what it held when the Попытка began.
    const start = (box, key) => {
      for (const j of journals) { const olds = j.slots.get(box); if (olds && olds.has(key)) return olds.get(key); }
      return box.has(key) ? { v: box.get(key) } : null;
    };
    const kindOf = (box) => { for (const j of journals) if (j.kinds.has(box)) return j.kinds.get(box); return undefined; };
    // In place: the joined snapshot changes only where the failures differ.
    const join = (box, key, a, b) => {
      if (a === b || (a && b && a.v === b.v)) return;
      const v = this.joinSlot(kindOf(box), key, a, b);
      if (!last.heap.has(box)) last.heap.set(box, new Map());
      const m = last.heap.get(box);
      if (!m.has(key)) { this.keep(scope, 1); last.cells++; }
      m.set(key, v === undefined ? null : { v });
    };
    for (const [box, b] of failure.heap) {
      const a = last.heap.get(box);
      for (const [key, slot] of b) join(box, key, a && a.has(key) ? a.get(key) : start(box, key), slot);
    }
    for (const [box, a] of last.heap) {
      const b = failure.heap.get(box);
      for (const [key, slot] of a) if (!b || !b.has(key)) join(box, key, slot, start(box, key));
    }
    this.keep(scope, -failure.cells);
    scope.failures[scope.failures.length - 1] = {
      heap: last.heap,
      cells: last.cells,
      vars: joinVars(last.vars, failure.vars),
      // The conditions every joined failure was reached under.
      cond: last.cond.filter((c) => failure.cond.includes(c)),
      // Different errors joined: ОписаниеОшибки() is not one text.
      status: last.status.error === failure.status.error ? last.status : { ...last.status, errorUnknown: true },
    };
  }

  restorePath(scope, path) {
    for (const [box, olds] of scope.journal.slots) for (const [key, old] of olds) {
      const saved = path.heap.get(box);
      const slot = saved?.has(key) ? saved.get(key) : old;
      if (slot) box.set(key, slot.v); else box.delete(key);
    }
    scope.frame.vars = new Map(path.vars);
    setLength(this.cond, 0);
    this.cond.push(...path.cond);
  }

  joinPaths(scope, paths) {
    for (const [box, olds] of scope.journal.slots) for (const [key, old] of olds) {
      const slots = paths.map((p) => p.heap.get(box)?.has(key) ? p.heap.get(box).get(key) : old);
      let result = slots[0];
      for (const slot of slots.slice(1)) {
        const v = this.joinSlot(scope.journal.kinds.get(box), key, result, slot);
        result = v === undefined ? null : { v };
      }
      if (result) box.set(key, result.v); else box.delete(key);
    }
    scope.frame.vars = paths.map((p) => p.vars).reduce(joinVars);
    setLength(this.cond, 0);
    this.cond.push(...joinPathConditions(paths.map((p) => p.cond), this.condAtoms ||= new Map()));
  }

  execTry(st) {
    const scope = { frame: this.frame, journal: this.openJournal(), failures: [], cells: 0 };
    scope.journal.capture = true;
    (this.tryScopes ||= []).push(scope);
    this.tryDepth = (this.tryDepth || 0) + 1;
    const previousError = [this.lastError, this.lastErrorText, this.lastErrorUnknown, this.lastErrorInfo];
    let status;
    try {
      try { status = this.branch(() => this.execBlock(st.body)); }
      finally { this.tryDepth--; this.tryScopes.pop(); }
      // The value at a line of Исключение (evaluateAt) the analysis saw no error
      // reach: the block runs as after an error it does not know.
      const p = this.probe;
      if (!scope.failures.length && p && !p.taken && !p.range && this.frame && this.frame.method === p.method && st.except && st.except.length) {
        const span = blockSpan(st.except);
        if (p.line >= span[0] && p.line <= span[1]) {
          [this.lastError, this.lastErrorText, this.lastErrorUnknown, this.lastErrorInfo] = ['', '', true, undefined];
          return this.execBlock(st.except);
        }
      }
      if (!scope.failures.length) return status;
      // Each failure's Исключение leaves a snapshot of every slot the Попытка wrote.
      while (scope.failures.length > 1 && scope.failures.length * scope.journal.cells > TRY_KEPT) this.joinFailure(scope, scope.failures.pop());
      const paths = status.raised ? [] : [{ ...this.pathSnapshot(scope), status }];
      for (const failure of scope.failures) {
        this.restorePath(scope, failure);
        this.lastError = failure.status.error || '';
        this.lastErrorText = failure.status.errorText ?? this.lastError.replace(/^\{[^}]*\}: /, '');
        this.lastErrorUnknown = !!failure.status.errorUnknown;
        this.lastErrorInfo = failure.status.errorInfo;
        const caught = this.branch(() => this.execBlock(st.except));
        paths.push({ ...this.pathSnapshot(scope), status: caught });
      }
      const live = paths.filter((p) => !p.status.raised);
      if (!live.length) return paths[0].status;
      const onward = live.filter((p) => p.status.kind !== 'return');
      this.joinPaths(scope, onward.length ? onward : live);
      const returns = live.filter((p) => p.status.kind === 'return');
      if (!onward.length) {
        const values = returns.map((p) => p.status.value || UNDEF);
        return { kind: 'return', value: values.every((v) => sameValue(v, values[0])) ? values[0] : unknown('результат по условию') };
      }
      for (const p of returns) { scope.frame.partialReturns.push(p.status.value || UNDEF); scope.frame.returnVars.push(p.vars); scope.frame.returnConds.push(p.cond); }
      return onward.every((p) => p.status.kind === onward[0].status.kind) ? onward[0].status : NORMAL;
    } finally {
      [this.lastError, this.lastErrorText, this.lastErrorUnknown, this.lastErrorInfo] = previousError;
      this.closeJournal(scope.journal);
      this.kept -= scope.cells;
    }
  }

  // Conditional expressions fork just like statements: evaluate each arm on
  // its own path, journal its writes, and keep exceptions off the surviving arm.
  forkValue(node, text, whenTrue, whenFalse, resultText) {
    const frame = this.frame;
    const before = new Map(frame.vars), saved = this.cond.slice();
    const assume = this.assumeEqual(node);
    const run = (truth, body) => {
      this.cond.push(truth ? text : negate(text));
      const journal = this.openJournal();
      let status;
      try { if (assume) assume(truth); status = this.branch(() => ({ kind: 'value', value: this.force(body()) })); }
      finally { this.closeJournal(journal); }
      return { journal, status, vars: new Map(frame.vars), cond: this.cond.slice() };
    };
    const a = run(true, whenTrue), afterA = this.rollback(a.journal);
    frame.vars = before; setLength(this.cond, 0); this.cond.push(...saved);
    const b = run(false, whenFalse);
    setLength(this.cond, 0); this.cond.push(...saved);
    if (a.status.raised && b.status.raised) {
      const err = new BslException(a.status.error);
      err.captured = a.status.captured;
      throw err;
    }
    if (a.status.raised || b.status.raised) {
      frame.failedPaths = true;
      const survivor = a.status.raised ? b : a;
      if (b.status.raised) {
        this.rollback(b.journal);
        for (const [box, slots] of afterA) for (const [key, slot] of slots) { if (slot) box.set(key, slot.v); else box.delete(key); }
      }
      frame.vars = survivor.vars;
      setLength(this.cond, 0); this.cond.push(...survivor.cond);
      if (!this.tryScopes?.length && this.phase) this.maybeRefused ||= this.phase;
      return survivor.status.value;
    }
    this.joinHeap(a.journal, afterA, b.journal);
    frame.vars = joinVars(a.vars, b.vars);
    setLength(this.cond, 0);
    this.cond.push(...joinPathConditions([a.cond, b.cond], this.condAtoms ||= new Map()));
    return sameValue(a.status.value, b.status.value) ? a.status.value : either(a.status.value, b.status.value, resultText);
  }

  // ---------- effects ----------
  // The conditions a data set decides behind an effect's conditions, when one
  // of them is made of others (eitherCond).
  withAtoms(effect) {
    if (this.condAtoms && effect.cond.some((c) => this.condAtoms.has(c))) effect.condAtoms = [...new Set(effect.cond.flatMap((c) => this.atomsOf(c)))];
    return effect;
  }

  // skip: a condition of the path the effect does not depend on.
  emit(effect, node, skip = null) {
    const frame = this.stack[this.stack.length - 1];
    effect.cond = skip ? this.cond.filter((c) => c !== skip) : [...this.cond];
    this.withAtoms(effect);
    effect.src = frame && frame.src ? shortSrc(frame.src.name) + ':' + (node ? node.line : '?') : '?';
    if (frame && frame.src && node) effect.at = moduleAt(frame.src.name, node.line);
    // Origin: the extension whose module did it, '' for the configuration's code.
    if (effect.origin == null) effect.origin = frame && frame.src && frame.src.owner ? frame.src.owner : '';
    const own = this.calledByExtension();
    if (own !== null) effect.byExtension = own;
    if (this.phase && this.phase !== 'OnCreateAtServer') effect.phase = this.phase;
    if (node) this.toCallSite(effect, node);
    this.effects.push(effect);
  }

  // Whether an extension's code runs or called what runs (a vendor's helper it uses): false when it only
  // passed the call on to the vendor's code, null when there is no extension's code among the callers.
  calledByExtension() {
    for (let i = this.stack.length - 1; i >= 0; i--) {
      const f = this.stack[i];
      if (f.src && f.src.owner) return true;
      if (f.proceeded) return false;
    }
    return null;
  }

  // The calls in the code an &Вместо or &ИзменениеИКонтроль method of an extension replaces (as written,
  // lower case). Such a method is mostly a copy of the replaced one: what it calls just as the vendor's
  // code did is not the extension's work. null: the method replaces nothing.
  replacedCalls(module, method) {
    this.replaced ||= new WeakMap();
    let calls = this.replaced.get(method);
    if (calls !== undefined) return calls;
    calls = null;
    const bases = [];
    for (const a of method.annotations || [])
      if (/^(вместо|around|изменениеиконтроль|changeandvalidate)$/.test(a.lname) && a.args.length) {
        const e = module && module.get(String(a.args[0]).toLowerCase());
        if (e && e.base) bases.push(e.base);
      }
    if (module && module.kind === 'form' && this.formModule) for (const event of ['OnReadAtServer', 'OnCreateAtServer', 'OnOpen']) {
      const h = this.eventHandlers(event);
      if (!h.override || !h.main || h.override.toLowerCase() !== method.lname) continue;
      const e = this.formModule.get(h.main.toLowerCase());
      if (e && e.base) bases.push(e.base);
    }
    if (bases.length) {
      calls = new Set();
      const walk = (n) => {
        if (!n || typeof n !== 'object') return;
        if (Array.isArray(n)) { n.forEach(walk); return; }
        if (n.t === 'call') { const k = calleeKey(n.callee); if (k) calls.add(k); }
        for (const k in n) if (k !== 'module') walk(n[k]);
      };
      for (const b of bases) walk(b.body);
    }
    this.replaced.set(method, calls);
    return calls;
  }
  // Whether the extension's method of the frame calls a vendor's one the way the code it replaces did.
  copiedCall(frame, module, method) {
    if (!frame || !frame.src || !frame.src.owner || !frame.method || (method.module && method.module.owner)) return false;
    const calls = this.replacedCalls(frame.module, frame.method);
    return !!calls && calls.has(module.kind === 'form' ? method.lname : String(module.name).toLowerCase() + '.' + method.lname);
  }

  // An effect on an element made by a shared procedure (one that adds or
  // sets up the elements of any form) is told by the place that named the
  // element: up the calls, the first method whose text has the element's
  // name as a string literal or as Элементы.Имя; a name built otherwise, the
  // nearest call from a form module. The statement that did it stays in effect.via.
  toCallSite(effect, node) {
    const name = effect.op === 'addItem' || effect.op === 'addCommand' ? effect.name : effect.item;
    const top = this.stack.length - 1;
    if (!name || typeof name !== 'string' || top < 1) return;
    const lname = name.toLowerCase();
    let at = -1;
    for (let i = top; i >= 0 && at < 0; i--) if (this.namesItem(this.stack[i], lname)) at = i;
    const shared = (f) => f.module && f.module.kind !== 'form';
    if (at < 0 && shared(this.stack[top]))
      for (let i = top - 1; i >= 0 && at < 0; i--) if (!shared(this.stack[i]) && this.stack[i].method) at = i;
    if (at < 0 || at === top) return;
    const f = this.stack[at];
    const line = this.stack[at + 1].callLine;
    if (!f.src || !line) return;
    effect.via = effect.src;
    effect.src = shortSrc(f.src.name) + ':' + line;
    effect.at = moduleAt(f.src.name, line);
  }

  // Whether the method of the frame names the element (lname): as a string
  // literal or as Элементы.Имя. Once per method and name: an effect of a loop
  // over many elements asks it for every frame of the stack.
  namesItem(frame, lname) {
    const m = frame && frame.method;
    if (!m) return false;
    this.itemNames ||= new WeakMap();
    let names = this.itemNames.get(m);
    if (!names) this.itemNames.set(m, names = new Map());
    let r = names.get(lname);
    if (r === undefined) {
      const text = this.methodText(frame);
      r = text.includes('"' + lname + '"') || ['элементы.', 'items.'].some((p) => {
        for (let k = text.indexOf(p + lname); k >= 0; k = text.indexOf(p + lname, k + 1))
          if (!/[\p{L}\d_]/u.test(text.charAt(k + p.length + lname.length))) return true;
        return false;
      });
      names.set(lname, r);
    }
    return r;
  }

  // A method's text in lower case (string literals included), once per method.
  methodText(frame) {
    const m = frame && frame.method;
    if (!m || !frame.src || !frame.src.source || !m.line) return '';
    if (!this.methodTexts) { this.methodTexts = new WeakMap(); this.moduleLines = new WeakMap(); }
    let t = this.methodTexts.get(m);
    if (t == null) {
      let lines = this.moduleLines.get(frame.src);
      if (!lines) { lines = frame.src.source.split('\n'); this.moduleLines.set(frame.src, lines); }
      t = lines.slice(m.line - 1, m.endLine || m.line).join('\n').toLowerCase();
      this.methodTexts.set(m, t);
    }
    return t;
  }

  // An effect recorded on behalf of other code (an adapter): explicit
  // conditions and source location.
  emitAt(effect, node, cond, where) {
    // What an adapter found on a path this one excludes does not happen here.
    if (!this.feasible(cond)) return;
    effect.cond = [...this.cond, ...cond.filter((c) => !this.cond.includes(c))];
    this.withAtoms(effect);
    effect.src = where ? shortSrc(where.module) + ':' + where.line : (this.frame && this.frame.src ? shortSrc(this.frame.src.name) + ':' + node.line : '?');
    if (where) effect.at = moduleAt(where.module, where.line);
    else if (this.frame && this.frame.src && node) effect.at = moduleAt(this.frame.src.name, node.line);
    if (effect.origin == null) effect.origin = '';
    this.effects.push(effect);
  }

  // ---------- entry ----------
  // The creation sequence of a form, as the platform runs it:
  // ПриЧтенииНаСервере (an existing object only) -> ПриСозданииНаСервере -> ПриОткрытии.
  run(events = ['OnReadAtServer', 'OnCreateAtServer', 'OnOpen']) {
    const list = Array.isArray(events) ? events : [events];
    const all = {};
    const frame = new Frame(this.formModule, null, true);
    this.stack.push(frame);
    try {
      this.runModuleBodies();
      // A set the base filled (filledByBase) holds the filled object already.
      if (this.isNewObject() && list.includes('OnCreateAtServer') && !this.mocks.filled) this.runObjectFilling();
      for (const eventName of list) {
        const handlers = this.eventHandlers(eventName);
        all[eventName] = handlers;
        if (!handlers.main && !handlers.override && !handlers.before.length && !handlers.after.length) continue;
        const saved = this.cond.length;
        this.phase = eventName;
        if (eventName === 'OnReadAtServer') {
          // Read only for an existing object; a mock of Объект.Ссылка decides it.
          const ref = this.dataValue('Объект.Ссылка');
          const filled = ref.k === 'undef' || isEmptyRef(ref) ? false : ref.k === 'data' ? null : true;
          if (filled === false) continue;
          if (filled === null) this.cond.push('ЗначениеЗаполнено(Объект.Ссылка)');
        }
        // ПриЧтенииНаСервере(ТекущийОбъект), ПриСозданииНаСервере(Отказ, СтандартнаяОбработка), ПриОткрытии(Отказ)
        const read = eventName === 'OnReadAtServer' && dbOn(this) ? this.dataValue('Объект.Ссылка') : null, object = read && read.k === 'mdenum' && !read.mock ? dbGetObject(this, read) : null;
        const args = eventName === 'OnReadAtServer' ? [{ value: object && object.k === 'rec' ? object : { k: 'data', path: 'Объект' }, ref: null }]
          : eventName === 'OnOpen' ? [{ value: FALSE, ref: null }]
          : [{ value: FALSE, ref: null }, { value: TRUE, ref: null }];
        this.idleQueue = [];
        try {
          for (const h of handlers.before) this.invokeFormMethod(h, args);
          if (handlers.override) this.invokeFormMethod(handlers.override, args);
          else if (handlers.main) this.invokeFormMethod(handlers.main, args);
          for (const h of handlers.after) this.invokeFormMethod(h, args);
          // Отказ = Истина of ПриСозданииНаСервере or ПриОткрытии: the form does not open.
          if (eventName !== 'OnReadAtServer') {
            const refusal = this.truth(this.force(args[0].value) || FALSE);
            if (refusal === true) { this.refused = eventName; this.note('отказ', eventName + ': Отказ = Истина — в 1С форма не откроется'); break; }
            if (refusal === null && !this.maybeRefused) this.maybeRefused = eventName;
          }
        } catch (err) {
          // A construct the interpreter gets wrong ends that event, not the
          // analysis: what was found so far is shown.
          // An exception of the code: in 1C the form does not open.
          if (err instanceof BslException) { this.refused = eventName; this.note('исключение', eventName + ': ' + err.message + ' — в 1С форма не откроется'); break; }
          if (!(err instanceof BudgetExceeded)) { this.note('error', eventName + ': ' + String(err && err.message || err)); continue; }
          this.note('budget', 'достигнут общий лимит шагов (' + eventName + ')');
          break;
        } finally {
          setLength(this.cond, saved);
        }
        try { this.runIdle(); } catch (err) { if (!(err instanceof BudgetExceeded)) throw err; this.note('budget', 'достигнут общий лимит шагов (обработчики ожидания)'); break; }
      }
    } finally {
      this.idleQueue = null;
      this.stack.pop();
    }
    const own = this.formModule && this.formModule.base;
    if (own && list.length > 1) {
      const handlers = [this.baseModel, ...this.extModels.map((x) => x.model)].flatMap((x) => x.handlers);
      for (const u of unassignedHandlers(handlers, (l) => own.methods.get(l), own.source)) this.note('не вызывается', u.method.name + ' не назначена событию формы ' + u.event + ' (Events в Form.xml) — в 1С при открытии она не выполнится');
    }
    this.functionalOptionEffects();
    this.collectConditionalAppearance();
    return this.report(all.OnCreateAtServer || { main: null, before: [], after: [], override: null }, all);
  }

  // The object a new object's form shows is new: the platform has filled it
  // (fill values of the metadata, ОбработкаЗаполнения of the object module).
  isNewObject() {
    if (this.newObjectCache === undefined) {
      const owner = this.ownerMeta();
      const main = [...this.model.attributes.values()].find((a) => a.main);
      if (!owner || !main || !/^cfg:\w+Object\./.test(main.type || '')) this.newObjectCache = false;
      else {
        const key = mockKey('Объект.Ссылка');
        const ref = this.mocks.data.has(key) ? mockValue(this.mocks.data.get(key)) : null;
        if (!ref) this.newObjectSensitive = true;
        this.newObjectCache = ref ? ref.k === 'undef' : !!this.options.newObject;
      }
    }
    return this.newObjectCache;
  }

  // An attribute or tabular section of the form's object by a name of the object module.
  // An attribute of the object the form is of, or whose module is analysed (options.rel).
  ownAttribute(l) {
    const m = /^([^/]+)\/([^/]+)\/Ext\/ObjectModule\.bsl$/i.exec(this.options.rel || '');
    const meta = this.ownerMeta() || (m && this.index.objectMeta ? this.index.objectMeta(m[1], m[2]) : null);
    return meta ? meta.attributes.find((a) => a.name.toLowerCase() === l) : null;
  }

  attributeValue(l, value) {
    if (!value || value.k !== 'undef' || value.empty) return value;
    const attr = this.ownAttribute(l);
    return attr && attr.types && attr.types.length === 1 ? emptyOfType(attr.types[0]) : value;
  }

  objectAttrName(l) {
    const meta = this.ownerMeta();
    if (!meta) return null;
    const find = (n) => meta.attributes.find((x) => x.name.toLowerCase() === n) || meta.tabular.find((x) => x.name.toLowerCase() === n);
    const a = find(l) || (isEnglish(l) && find(russianAttribute(l).toLowerCase()));
    return a ? a.name : null;
  }

  // ОбработкаЗаполнения of the object module (with the extensions'
  // interceptors): the platform runs it for a new object before the form is made.
  runObjectFilling() {
    const module = this.index.objectModule ? this.index.objectModule(this.formName) : null;
    const entry = module && module.get('обработказаполнения');
    if (!entry) return;
    const saved = this.phase;
    this.phase = 'ObjectFilling';
    try {
      this.invokeEntry(module, entry, [{ value: UNDEF, ref: null }, { value: TRUE, ref: null }], false, null);
    } catch (err) {
      if (err instanceof BslException) this.note('исключение', 'ОбработкаЗаполнения: ' + err.message);
      else if (err instanceof BudgetExceeded) this.note('budget', 'ОбработкаЗаполнения: прервано по лимиту шагов');
      else this.note('error', 'ОбработкаЗаполнения: ' + String(err && err.message || err));
    } finally {
      this.phase = saved;
    }
  }

  // A functional option's value from the data set (options, or a condition
  // answered for ПолучитьФункциональнуюОпцию("X")): true, false or undefined.
  optionValue(name) {
    this.optionReads.set(mockKey(name), name);
    const v = this.mocks.options.get(mockKey(name));
    if (v !== undefined) return v === true || v === 'true' || v === 'Истина';
    const c = this.mocks.conditions.get(mockKey('ПолучитьФункциональнуюОпцию("' + name + '")'));
    return typeof c === 'boolean' ? c : undefined;
  }

  /** Whether one of these parts of the metadata has options and all of them are off. */
  partOff(paths) {
    const content = this.index.functionalOptionContent ? this.index.functionalOptionContent() : new Map();
    return paths.some((p) => { const names = content.get(p.toLowerCase()); return !!names && names.length > 0 && names.every((n) => this.optionValue(n) === false); });
  }

  // The platform hides what the functional options turn off: an item with
  // options of its own, bound to a form attribute (or its column) with options,
  // to an object attribute or tabular section in an option's content, or
  // running a command with options. Each of these is a group: the item stays
  // only when every group has an option on. Recorded after the creation code,
  // which cannot show what an option hides.
  functionalOptionEffects() {
    const content = this.index.functionalOptionContent ? this.index.functionalOptionContent() : new Map();
    const formParts = String(this.formName).split('.');
    const dir = FORM_KINDS[(formParts[0] || '').toLowerCase()];
    const md = dir && MD_SINGULAR[dir] ? (MD_SINGULAR[dir] + '.' + formParts[1]).toLowerCase() : null;
    const own = this.model.functionalOptions || new Map();
    const groupsOf = (item) => {
      const groups = [];
      const add = (names) => { if (names && names.length) groups.push(names); };
      add(item.functionalOptions);
      const path = (item.dataPath || '').toLowerCase();
      if (path) {
        const parts = path.split('.');
        for (let i = 1; i <= parts.length; i++) add(own.get(parts.slice(0, i).join('.')));
        if (md && parts[0] === 'объект' && parts.length >= 2) {
          add(content.get(md + '.attribute.' + parts[1]));
          add(content.get(md + '.tabularsection.' + parts[1]));
          if (parts.length >= 3) add(content.get(md + '.tabularsection.' + parts[1] + '.attribute.' + parts[2]));
        }
      }
      const cmd = item.commandName || '';
      const formCmd = /^Form\.Command\.(.+)$/i.exec(cmd);
      if (formCmd) add(own.get('command:' + formCmd[1].toLowerCase()));
      else if (cmd) add(content.get(cmd.toLowerCase()));
      return groups;
    };
    for (const item of this.model.items.values()) {
      if (!item.fromXml) continue;
      const hidden = [];
      for (const names of groupsOf(item)) {
        const values = names.map((n) => this.optionValue(n));
        if (values.includes(true)) continue;
        const unknown = names.filter((n, i) => values[i] === undefined);
        hidden.push({ names, cond: unknown.map((n) => 'НЕ ПолучитьФункциональнуюОпцию("' + n + '")') });
      }
      if (!hidden.length) continue;
      const sure = hidden.find((h) => !h.cond.length);
      for (const h of sure ? [sure] : hidden) {
        this.effects.push({ op: 'setProp', item: item.name, prop: 'Видимость', value: 'Ложь', known: true, cond: h.cond,
          src: 'ФО ' + h.names.join(', '), origin: '', functionalOptions: h.names });
      }
    }
  }

  // An element's or a command's event in a form whose data the mocks give
  // (the interactive preview): the handler chain runs in the client, with
  // known values one branch is taken. handlers: { main, before, after, override }.
  // row: { table, index } — the table row the event runs on (ТекущиеДанные);
  // args: the handler's further parameters as data values (НоваяСтрока = true).
  runEvent({ handlers, item, command, event, row, args: extra, choice, answers }) {
    // A worker may have analyzed another configuration since this live form's
    // last event. Type presentations must use this analyzer's metadata again.
    typeSource = this.index && this.index.source;
    if (this.options.replay) this.replayOpening();
    // The windows this event opens and whether it closes the form; the
    // questions it asks and the answers the user gave them in an earlier run.
    this.formOpens = [];
    this.closing = null;
    this.dialogs = [];
    this.dialogAnswers = new Map(Object.entries(answers || {}).map(([k, x]) => [mockKey(k), x]));
    // Functions found to give no value: each event starts from the opening's
    // (an event on a fresh analyzer does), not from what earlier events found.
    if (!this.openingOpaque) this.openingOpaque = new Set(this.opaque || []);
    // The rules of the conditional appearance the form already has are in the
    // opening's report: an event reports the ones it adds.
    const caFrom = this.caCount();
    const traceRoot = { name: [item || command || '', event || ''].filter(Boolean).join(': '), children: [] };
    this.trace = { stack: [traceRoot], count: 0, truncated: false };
    if (row && row.table != null) this.currentRows.set(String(row.table).toLowerCase(), row.index);
    const frame = new Frame(this.formModule, null, true);
    frame.ctx = 'client';
    this.stack.push(frame);
    this.phase = 'Interactive';
    const self = item ? { value: this.itemRef(item, null), ref: null } : command ? { value: this.commandRef(command), ref: null } : null;
    // ПриИзменении(Элемент), Нажатие(Элемент), Действие(Команда), ПриСменеСтраницы(Элемент, ТекущаяСтраница)
    const args = self ? [self] : [];
    if (/^(OnCurrentPageChange|ПриСменеСтраницы)$/i.test(event || '')) args.push({ value: { k: 'unknown', text: 'ТекущаяСтраница' }, ref: null });
    for (const x of extra || []) args.push({ value: mockValue(x), ref: null });
    // What the data held before the event: the report tells the values it computed.
    const before = new Map([...this.dataValues].map(([k, v]) => [k, v.value]));
    for (const [l, v] of this.formAttrValues) before.set('attr:' + l, v);
    const invoke = (hs, a) => {
      for (const h of hs.before || []) this.invokeFormMethod(h, a);
      if (hs.override) this.invokeFormMethod(hs.override, a);
      else if (hs.main) this.invokeFormMethod(hs.main, a);
      for (const h of hs.after || []) this.invokeFormMethod(h, a);
    };
    this.idleQueue = [];
    try {
      // A value chosen from a list or a calendar: ОбработкаВыбора(Элемент,
      // ВыбранноеЗначение, СтандартнаяОбработка) first; the value is put into
      // the field and ПриИзменении runs unless it refused the standard processing.
      let standard = true;
      if (choice) {
        const chosen = mockValue(choice.value);
        const choiceArgs = [self, { value: chosen, ref: null }, { value: TRUE, ref: null }];
        if (choice.handlers) invoke(choice.handlers, choiceArgs);
        standard = this.truth(this.force(choiceArgs[2].value)) !== false;
        if (standard) this.setTyped(choice.path, choice.value);
      }
      if (standard) invoke(handlers, args);
      this.runIdle();
    } catch (err) {
      if (err instanceof BslException) this.note('исключение', (event || 'событие') + ': ' + err.message);
      else if (!(err instanceof BudgetExceeded)) this.note('error', (event || 'событие') + ': ' + String(err && err.message || err));
      else this.note('budget', 'достигнут общий лимит шагов (' + (event || 'событие') + ')');
    } finally {
      this.idleQueue = null;
      this.stack.pop();
    }
    this.eventWrites = new Set();
    for (const [k, v] of this.dataValues) if (before.get(k) !== v.value) this.eventWrites.add(k);
    for (const [l, v] of this.formAttrValues) if (before.get('attr:' + l) !== v) this.eventWrites.add('attr:' + l);
    this.collectConditionalAppearance(caFrom);
    const truncated = this.trace.truncated;
    this.trace = null;
    const report = this.report({ main: handlers.main || null, before: handlers.before || [], after: handlers.after || [], override: handlers.override || null }, {});
    report.trace = { root: traceRoot, truncated };
    return report;
  }

  // The form as opened, before an interactive event: the creation code runs
  // without reporting, then the values the user entered replace what it set.
  replayOpening() {
    this.run();
    this.finishOpening(this.options.typed);
  }

  // The initial analysis already ran the opening. Keep exactly the same state
  // as replayOpening (including idle handlers and opaque calls), not the reset
  // for a subsequent event, which deliberately starts a new event budget.
  finishOpening(typed) {
    setLength(this.effects, 0);
    this.unknownConds.clear();
    this.notes.clear();
    this.actions.clear();
    for (const [path, raw] of Object.entries(typed || {})) this.setTyped(path, raw);
  }

  canResumeOpening(options) {
    if (this.refused) return false;
    // Interactive jobs default to a new object. That default can differ from
    // the opening only if it did not choose object filling or a table default.
    return !!this.options.newObject === !!options.newObject
      || (!this.newObjectSensitive && this.mocks.data.size > 0 && !this.mocks.empty);
  }

  // The next event of the same interactive form on this analyzer: the form as
  // the opening and the earlier events left it (attributes, module variables),
  // the values the user entered since on top. Saves replaying the opening.
  nextEvent(typed) {
    this.options.replay = false;
    this.effects = [];
    setLength(this.cond, 0);
    setLength(this.stack, 0);
    this.steps = 0;
    this.kept = 0;
    this.notes.clear();
    this.actions.clear();
    this.unknownConds.clear();
    this.currentRows.clear();
    // An idle handler attached again by this event runs again.
    this.idleRun.clear();
    this.opaque = new Set(this.openingOpaque || []);
    for (const [path, raw] of Object.entries(typed || {})) this.setTyped(path, raw);
  }

  // A value the user entered into the form's data.
  setTyped(path, raw) {
    const v = mockValue(raw, this.typeOfPath(path));
    const l = path.toLowerCase();
    // Rows the user edited replace the collection's rows.
    if (v.k === 'array' && path.includes('.')) { this.dataValues.set(mockKey(path), { path, value: this.tabularRows(path, v) }); return; }
    if (!path.includes('.') && this.model.attributes.has(l)) this.setFormAttr(l, v);
    else this.dataValues.set(mockKey(path), { path, value: v });
  }

  // A method computed alone (evaluateAt): the body of its module (the statements
  // outside procedures) ran first, when 1C created the object or the module — it
  // sets the module's variables (РежимПовторногоИспользования... = Ложь). Its own
  // conditions do not stay on the method's path.
  runBodyOf(module, formCtx) {
    if (!module || typeof module.modules !== 'function') return;
    for (const m of module.modules()) {
      if (!m.body || !m.body.length) continue;
      const body = { name: '(тело модуля)', lname: '', params: [], body: m.body, module: m, annotations: [] };
      const saved = this.cond.length;
      const conds = new Set(this.unknownConds.keys());
      const calls = new Set(this.unknownCalls.keys());
      try {
        this.bounded(this.options.nestedCallSteps, () => this.invokeMethod(module, body, [], formCtx), module.name + ' (тело модуля)', () => UNDEF);
      } catch (err) {
        if (!(err instanceof BslException) && !(err instanceof BudgetExceeded)) throw err;
        this.note('error', 'тело модуля: ' + String(err && err.message || err));
      } finally {
        setLength(this.cond, saved);
        // What the body could not decide is no question of the method: a variable
        // it left unknown is asked where the method reads it.
        for (const c of [...this.unknownConds.keys()]) if (!conds.has(c)) this.unknownConds.delete(c);
        for (const c of [...this.unknownCalls.keys()]) if (!calls.has(c)) this.unknownCalls.delete(c);
      }
    }
  }

  // The statements of the form module's body (outside procedures) run when the
  // form is created, before its events: they may set the events' handlers.
  runModuleBodies() {
    if (!this.formModule) return;
    for (const m of this.formModule.modules()) {
      if (!m.body || !m.body.length) continue;
      const body = { name: '(тело модуля)', lname: '', params: [], body: m.body, module: m, annotations: [] };
      try { this.invokeMethod(this.formModule, body, [], true); } catch (err) { if (!(err instanceof BudgetExceeded)) this.note('error', 'тело модуля: ' + String(err && err.message || err)); }
    }
  }

  eventHandlers(eventName) {
    const result = { main: null, before: [], after: [], override: null };
    const base = this.baseModel.events.find((e) => e.name === eventName && !e.callType);
    if (base) result.main = base.handler;
    for (const { model } of this.extModels) {
      for (const e of model.events) {
        if (e.name !== eventName) continue;
        if (e.callType === 'Before') result.before.push(e.handler);
        else if (e.callType === 'After') result.after.push(e.handler);
        else if (e.callType === 'Override') result.override = e.handler;
        else if (!result.main) result.main = e.handler;
      }
    }
    // УстановитьДействие("ПриЧтенииНаСервере", "...") of the form replaces its own
    // handler; the extensions' handlers before and after it stay.
    const set = this.formActions && this.formActions.get(FORM_EVENT_RU[eventName] || eventName.toLowerCase());
    if (set) result.main = set;
    return result;
  }

  // The answer to a question of the code (args from `at`: Текст, Кнопки,
  // Таймаут, КнопкаПоУмолчанию, Заголовок): the button the user gave
  // (dialogAnswers of an interactive event, a value answer of the evaluation),
  // else the default one — in the check of code (options.dialogs 'unknown')
  // none: both branches run. The evaluation asks it (probe.dialogs); the
  // interactive form shows it as a window (dialogs).
  dialogAnswer(node, args, at) {
    const arg = (i) => (args[at + i] && args[at + i].value ? this.force(args[at + i].value) : null);
    const textV = arg(0);
    const text = textV && textV.k === 'str' ? textV.v : node.args[at] ? this.text(node.args[at]) : '';
    const key = DIALOG_QUESTION + text.replace(/\s+/g, ' ').trim().slice(0, 150);
    const listed = this.dialogButtons(arg(1));
    const buttons = listed || DIALOG_CODES.map(codeButton);
    const defV = arg(3);
    const def = (defV && defV.k !== 'undef' && buttons.find((b) => sameValue(b.value, defV))) || buttons[0];
    const given = this.dialogAnswers.has(mockKey(key)) ? this.dialogAnswers.get(mockKey(key))
      : this.mocks.values && this.mocks.values.has(mockKey(key)) ? this.mocks.values.get(mockKey(key)) : undefined;
    const chosen = given !== undefined && given !== null ? buttons.find((b) => mockKey(b.key) === mockKey(String(given))) : null;
    const titleV = arg(4);
    const title = titleV && titleV.k === 'str' ? titleV.v : '';
    const variants = buttons.map((b) => ({ value: b.key, text: b.text }));
    if (this.probe) {
      const own = !!(this.frame && this.frame.method === this.probe.method);
      const was = (this.probe.dialogs ||= new Map()).get(key);
      if (!was) this.probe.dialogs.set(key, { question: key, text, title, variants, default: def.key, own });
      else was.own = was.own || own;
    } else {
      this.dialogs.push({ key, kind: 'question', text, title, buttons: variants, answer: (chosen || def).key, answered: !!chosen, cond: this.cond.length > 0, src: this.srcHere(node) });
    }
    if (chosen) return chosen.value;
    if (this.options.dialogs === 'unknown') return unknown('ответ на вопрос «' + text + '»');
    this.note('assumption', 'вопрос «' + text + '»: ответ «' + def.text + '»');
    return def.value;
  }

  // The buttons of a question: РежимДиалогаВопрос or a СписокЗначений (its
  // values, by their presentations); null when the code computes them.
  dialogButtons(b) {
    if (!b) return null;
    if (b.k === 'enum') { const m = DIALOG_MODES[String(b.text).split('.').pop().toLowerCase()]; return m ? m.map(codeButton) : null; }
    if (b.k === 'array' && b.valueList && b.items.length && !b.conds.some(Boolean)) {
      const out = b.items.map((it) => {
        const f = (k) => (it && it.k === 'struct' && it.map.get(k) ? this.force(it.map.get(k).value) : UNDEF);
        const value = f('значение');
        const pres = f('представление');
        const key = value.k === 'enum' || value.k === 'mdenum' ? value.text : value.k === 'str' ? value.v : show(value);
        return { value, key, text: pres.k === 'str' && pres.v ? pres.v : plain(value) || key };
      });
      return out.every((x) => x.value.k !== 'unknown' && x.value.k !== 'lazy') ? out : null;
    }
    return null;
  }

  // Выполнить(Текст) / Выполнить Текст: the code of the text may assign any
  // variable of the method and any field of a structure it reaches (Параметры.Результат =).
  // A text the analysis knows runs as the method's own statements; any other may have written every variable.
  executeText(code, node) {
    const frame = this.frame;
    if (frame && code && code.k === 'str') {
      let parsed = null;
      try { parsed = parseModule('Процедура __Выполнить() ' + code.v + '\n;КонецПроцедуры'); } catch { parsed = null; }
      const method = parsed && parsed.methods.get('__выполнить');
      const body = method ? method.body : [];
      let wrong = !method || method.parseError ? 'Ожидается выражение' : '';
      // 1C compiles the text alone: Возврат has no method to leave.
      if (!wrong && holdsReturn(body)) wrong = 'Оператор Возврат (Return) не может употребляться вне процедуры или функции';
      if (!wrong) {
        // The conditions and the values of the text are asked by their words, read from it.
        const src = frame.src, probe = this.probe;
        const errors = this.strict;
        if (errors) frame.src = Object.assign(Object.create(Object.getPrototypeOf(parsed)), parsed, { name: '<Неизвестный модуль>' });
        else this.probe = null;
        // An exception of the text goes on to the method; a Перейти out of it cannot be.
        try { const status = this.execBlock(body); return status.kind === 'return' ? status : undefined; } finally { frame.src = src; this.probe = probe; }
      }
      if (this.strict && this.options.runText) this.fail('{<Неизвестный модуль>}: ' + wrong, node);
    }
    for (const [name, x] of frame ? [...frame.vars] : []) {
      const val = x && x.k === 'lazy' && x.done ? x.value : x;
      if (!val || KNOWN.has(val.k)) { frame.vars.set(name, unknown(name + ' (Выполнить)')); continue; }
      if (val.k === 'struct' && !val.isMap && !val.dcsType && !val.ofData) {
        val.open = true;
        for (const [lname, f] of [...val.map]) this.setField(val, lname, { ...f, value: unknown(name + '.' + f.name + ' (Выполнить)') });
      }
    }
  }

  // A warning of the code (Предупреждение, ПоказатьПредупреждение): the
  // interactive form shows it; it has nothing to answer.
  dialogWarning(node, args, at) {
    if (this.probe) return;
    const arg = (i) => (args[at + i] && args[at + i].value ? this.force(args[at + i].value) : null);
    const t = arg(0);
    const text = t && t.k === 'str' ? t.v : node.args[at] ? this.text(node.args[at]) : '';
    const titleV = arg(2);
    const title = titleV && titleV.k === 'str' ? titleV.v : '';
    this.dialogs.push({ key: 'warning:' + text, kind: 'warning', text, title, buttons: [{ value: 'ОК', text: 'ОК' }], answer: 'ОК', answered: false, cond: this.cond.length > 0, src: this.srcHere(node) });
  }

  // Runs the procedure of a ОписаниеОповещения with the result arguments and
  // its additional parameters; only continuations in the form are followed.
  // A dialog's continuation runs after the method ends (sync: ВыполнитьОбработкуОповещения
  // runs it at once): a value of the method (evaluateAt, deferContinuations) does not wait for it.
  continueWith(notify, results, what, sync = false) {
    if (!notify || notify.k !== 'notify' || !notify.proc) return UNDEF;
    const own = notify.owner.k === 'form';
    if (!own && !(notify.owner.k === 'module' && this.onClient())) return UNDEF;
    for (const x of results) this.askClient(x);
    const run = () => { this.checkNotify(notify, results.length + 1); if (own) this.invokeFormMethod(notify.proc, this.notifyArgs(results, notify)); else this.invokeNotify(notify.owner, notify.proc, this.notifyArgs(results, notify)); };
    // A run goes on with them when the method has ended, in their order.
    if (!sync && this.later) { this.later.push(run); return UNDEF; }
    if (!sync && this.options.deferContinuations) { this.note('assumption', what + ': продолжение ' + notify.proc + ' выполняется после метода'); return UNDEF; }
    this.note('assumption', what + ': выполнено продолжение ' + notify.proc);
    run();
    return UNDEF;
  }
  // How many values the procedure of a notification takes; 2 when it is not found.
  notifyCount(notify) {
    const module = notify.owner.k === 'form' ? this.formModule : notify.owner.k === 'module' ? this.index.commonModule(notify.owner.name) : null;
    const entry = module && module.get(notify.proc.toLowerCase()), method = entry && (entry.base || entry.ext || entry.change);
    return method ? method.params.length : 2;
  }
  // The procedure takes exactly the values of the event and the additional parameters (checked in a live client).
  checkNotify(notify, given) {
    if (!this.strict) return;
    const module = notify.owner.k === 'form' ? this.formModule : this.index.commonModule(notify.owner.name);
    const entry = module && module.get(notify.proc.toLowerCase()), method = entry && (entry.base || entry.ext || entry.change);
    const node = { line: notify.line || 0 };
    if (!module) return;
    if (!method || !method.exported) this.fail('Не найден экспортируемый метод: ' + notify.proc, node);
    if (method.params.length !== given) this.fail('В методе ' + notify.proc + ' количество параметров ' + method.params.length + '. Ожидаемое количество - ' + given + '.', node);
  }
  notifyArgs(results, notify) { return [...results.map((value) => ({ value, ref: null })), { value: notify.extra, ref: null }]; }

  // A procedure of a common module a ОписаниеОповещения names.
  invokeNotify(owner, proc, args) {
    const module = this.index.commonModule(owner.name), entry = module && module.get(proc.toLowerCase());
    if (!entry) { this.note('missing', 'обработчик ' + owner.name + '.' + proc); return UNDEF; }
    return this.callExternal(module, proc.toLowerCase(), args.map(() => ({ t: 'undef', line: 0 })), args, { line: 0, args: [], callee: { t: 'id', name: proc, lname: proc.toLowerCase() } });
  }

  // The method Начать… failed: the error handler of the notification, else the error is the run's own.
  continueFailed(notify, err) {
    const run = () => {
      if (!notify.onError) throw err;
      const text = err.message.replace(/^\{[^}]*\}: /, ''), info = this.hostSide().errorInfo({ error: text, full: err.message, info: err.errorInfo });
      let standard = { k: 'bool', v: true };
      const args = [{ value: info, ref: null }, { value: standard, ref: (v) => { if (v !== undefined) standard = v; } }, { value: notify.extra, ref: null }];
      if (notify.errorOwner.k === 'form') this.invokeFormMethod(notify.onError, args); else if (notify.errorOwner.k === 'module') this.invokeNotify(notify.errorOwner, notify.onError, args);
      if (standard.k === 'bool' && standard.v) throw err;
    };
    if (this.later) this.later.push(run); else if (!this.options.deferContinuations) run();
    return UNDEF;
  }

  // What was put off till the method ended: the continuations, and those they put off themselves.
  runLater() {
    while (this.later && this.later.length) this.later.shift()();
  }

  // The client's part of the platform runs in a run of the code and in its check.
  onClient() { return !!(this.options.computing || this.options.checking); }
  // A value the environment gives and nothing here knows is a question of the run.
  askClient(v) {
    if (this.probe && v && v.k === 'unknown' && v.text && !v.text.startsWith(DIALOG_QUESTION)) { this.probe.values.add(v.text); this.probe.kinds.set(v.text, 'any'); }
    return v;
  }

  // Forms the form's module opens by a literal name (also in handlers that
  // did not run): the data set's forms can give their results.
  formsInModule() {
    const out = new Set();
    for (const m of (this.formModule && this.formModule.modules ? this.formModule.modules() : [])) {
      for (const x of String(m.source || '').matchAll(/(?:ОткрытьФорму|OpenForm)(?:Асинх|Модально|Async|Modal)?\s*\(\s*"([^"]+)"/gi)) out.add(x[1]);
    }
    return out;
  }

  // What a form opened by the code returns, from the data set; undefined when not given.
  formResult(name) {
    if (name) this.openedForms.add(name);
    if (!name || !this.mocks.forms.size) return undefined;
    const key = mockKey(name);
    return this.mocks.forms.has(key) ? mockValue(this.mocks.forms.get(key)) : undefined;
  }

  // Runs the form's own event handlers (ОбработкаВыбора, ОбработкаОповещения)
  // with the arguments; a handler that raises the same event does not recurse.
  runFormEvent(eventName, values, what) {
    const h = this.eventHandlers(eventName);
    if (!(h.main || h.override || h.before.length || h.after.length) || this.formEventDepth > 2) return;
    this.formEventDepth = (this.formEventDepth || 0) + 1;
    try {
      this.note('assumption', what + ': ' + (h.override || h.main || h.before[0] || h.after[0]));
      const args = values.map((value) => ({ value, ref: null }));
      for (const x of h.before) this.invokeFormMethod(x, args);
      if (h.override) this.invokeFormMethod(h.override, args); else if (h.main) this.invokeFormMethod(h.main, args);
      for (const x of h.after) this.invokeFormMethod(x, args);
    } finally { this.formEventDepth--; }
  }

  invokeFormMethod(name, args) {
    const entry = this.formModule && this.formModule.get(name.toLowerCase());
    if (!entry) { this.note('missing', 'обработчик ' + name); return UNDEF; }
    return this.invokeEntry(this.formModule, entry, args, true, null);
  }

  // ---------- calls ----------
  invokeEntry(module, entry, args, formCtx, callNode) {
    let result = UNDEF;
    if (entry.base && entry.base.lname === 'идентификаторобъектаметаданных' && /ИдентификаторыОбъектовМетаданных|ОбщегоНазначения/.test(module.name)) {
      const id = dbMetadataId(this, args[0] && args[0].value && this.force(args[0].value));
      if (id !== undefined) return id;
    }
    const callLine = callNode && callNode.line ? callNode.line : 0;
    // A parameter the call leaves out has the default of the vendor's method in the handlers of the extensions too.
    if (entry.base && (entry.before.length || entry.instead.length || entry.after.length || entry.change)) {
      const left = (i) => !args[i] || args[i].value == null || args[i].value.omitted;
      if (entry.base.params.some((p, i) => p.def && left(i))) {
        const own = new Frame(module, entry.base, formCtx);
        args = entry.base.params.map((p, i) => (p.def && left(i) ? { value: this.evalIn(own, p.def), ref: null } : args[i]));
      }
    }
    const run = (method, a) => this.invokeMethod(module, method, a, formCtx, null, callLine);
    if (entry.change) result = run(entry.change, args);
    else {
      for (const m of entry.before) run(m, args);
      if (entry.instead.length) {
        const original = entry.base || entry.ext;
        result = this.invokeMethod(module, entry.instead[entry.instead.length - 1], args, formCtx,
          original ? (a) => run(original, a) : null, callLine);
      } else if (entry.base || entry.ext) result = run(entry.base || entry.ext, args);
      for (const m of entry.after) run(m, args);
    }
    return result;
  }

  // callLine: the line of the caller's method that made the call.
  // An Асинх method runs at once up to its end (the order of the code stays the
  // order it is written in) and gives an Обещание: its value, or the exception
  // that left it — the caller gets it only by Ждать. Its parameters are passed
  // by value: nothing it assigns goes back.
  invokeMethod(module, method, args, formCtx, continueCall = null, callLine = 0) {
    if (!method.isAsync) return this.invokeBody(module, method, args, formCtx, continueCall, callLine);
    const own = args.map((a) => (a ? { value: a.value, ref: null } : a));
    try {
      return promise(this.force(this.invokeBody(module, method, own, formCtx, continueCall, callLine)));
    } catch (err) {
      if (err instanceof BslException) return promise(UNDEF, err.message);
      throw err;
    }
  }

  invokeBody(module, method, args, formCtx, continueCall, callLine) {
    // A call of a run of the code under a condition not known: everything in it is tried both ways, and a parser or a
    // recursion over unknown data would take all the time of the run. What it gives is cut; the condition is a question.
    if (this.options.full && this.cond.length && !this.unsure && this.stack.length) {
      this.unsure = true;
      try {
        // The later ones get less: what such calls take together is limited too.
        const from = this.steps, share = Math.max(UNSURE_STEPS / 12, Math.floor((4 * UNSURE_STEPS - (this.unsureSteps || 0)) / 4));
        return this.bounded(share, () => this.invokeBody(module, method, args, formCtx, continueCall, callLine), module.name + '.' + method.name,
          () => { this.unsureSteps = (this.unsureSteps || 0) + this.steps - from; this.sessionWritesUnknown(module, method); return this.notEntered(module, method, args); });
      } finally { this.unsure = false; }
    }
    // Parsing is lazy: reading the body first must not turn a parse failure into
    // a successfully executed empty method. This is not a catchable BSL error.
    const body = method.body;
    if (method.parseError) throw new Error('Не выполнен разбор ' + module.name + '.' + method.name + ': ' + method.parseError.message);
    // A function with no code is a stub a library replaces (БТС: ОчередьЗаданий,
    // ПоставляемыеДанные — «@skip-warning ПустойМетод»): its value is not known.
    if (method.isFunc && !body.length) { this.note('stub', module.name + '.' + method.name); return unknown(method.name + '(...)'); }
    const exact = this.exact();
    if (exact && this.stack.length > this.options.maxDepth) throw new DepthExceeded(module.name + '.' + method.name);
    if (this.stack.length > (this.options.full ? Math.min(40, this.options.maxDepth) : this.options.maxDepth) && !exact) { this.note('depth', module.name + '.' + method.name); return this.notEntered(module, method, args); }
    // Recursion over known values ends by itself; over unknown ones it is cut early.
    const known = args.every((a) => !a || !a.value || KNOWN.has(a.value.k));
    if (!known && !exact && this.stack.reduce((n, f) => n + (f.method === method), 0) >= this.options.maxRecursion) { this.note('recursion', module.name + '.' + method.name); return this.notEntered(module, method, args); }
    const frame = new Frame(module, method, formCtx);
    // Where the method runs: a form method by its directive, any other one
    // where its caller runs.
    frame.ctx = module.kind === 'form' ? (isClientMethod(method) ? 'client' : 'server') : (this.frame && this.frame.ctx) || 'server';
    frame.continueCall = continueCall;
    // The method an &Вместо handler handed the call back to: its code is not the extension's.
    frame.proceeded = !!this.proceeding || this.copiedCall(this.frame, module, method);
    this.proceeding = false;
    frame.callLine = callLine;
    // The object of the base whose module runs (bsl-db-objects.mjs), else that of the form.
    const self = this.selves && (module.kind === 'object' || module.kind === 'recordset') && this.selves.findLast((x) => x.module === module);
    frame.self = self ? self.self : null;
    frame.objectCtx = module.kind === 'object' && !self;
    frame.condBase = this.cond.length;
    method.params.forEach((p, i) => {
      const a = args[i];
      let v = a && a.value != null ? a.value : null;
      if (v == null) v = p.def ? this.evalIn(frame, p.def) : UNDEF;
      frame.vars.set(p.lname, v);
    });
    const traced = this.traceEnter(module, method);
    this.stack.push(frame);
    let status;
    try {
      status = this.execBlock(body);
    } catch (err) {
      // An exception of a call on the path left after a conditional Возврат:
      // the method raises only on that path, the others gave their values.
      if (!(err instanceof BslException) || !frame.partialReturns.length) {
        this.traceLeave(traced, undefined, err instanceof BslException ? 'исключение: ' + err.message : err instanceof BudgetExceeded ? 'прерван по лимиту шагов' : 'ошибка анализа');
        throw err;
      }
      status = { kind: 'return', value: UNDEF, raised: true, error: err.message, errorInfo: err.errorInfo };
    } finally {
      // No statement after the cursor's line ran: the variable as the method leaves it.
      // Its stop does not replace an exception that leaves the method (the step budget).
      if (this.probe && !this.probe.taken && !this.probe.node && method === this.probe.method) {
        try { this.takeProbe(frame); } catch (e) { if (!(e instanceof ProbeTaken)) throw e; }
      }
      const paths = frame.failedPaths && status ? [...frame.returnConds, ...(status.raised ? [] : [this.cond.slice()])] : [];
      const surviving = paths.length ? joinPathConditions(paths, this.condAtoms ||= new Map()) : null;
      this.stack.pop();
      setLength(this.cond, frame.condBase);
      if (surviving) {
        setLength(this.cond, 0); this.cond.push(...surviving);
        if (this.frame && surviving.length > frame.condBase) this.frame.failedPaths = true;
      }
    }
    // write back by-reference parameters
    // (the next interceptor of the same call &После gets the value this one left)
    method.params.forEach((p, i) => {
      const a = args[i];
      if (p.byVal || !a) return;
      let v = frame.vars.get(p.lname);
      for (const rv of frame.returnVars) {
        const w = rv.get(p.lname);
        if (w !== undefined && v !== undefined && !sameValue(w, v)) { v = either(this.force(w), this.force(v), p.name + ' (зависит от условия)'); break; }
      }
      if (a.ref) a.ref(v);
      if (v !== undefined) a.value = v;
    });
    // Every path raises: the exception goes on to the caller.
    if (status.raised && !frame.partialReturns.length) { const err = new BslException(status.error || 'исключение'); err.captured = status.captured; err.errorInfo = status.errorInfo; throw err; }
    // The values of the paths that return one: a path that raises gives none.
    const values = status.raised ? frame.partialReturns : [...frame.partialReturns, status.kind === 'return' && status.value ? status.value : UNDEF];
    const result = !values.length ? UNDEF : values.every((v) => sameValue(v, values[0])) ? values[0]
      : joinStructs(values.map((v) => this.force(v)), method.name + '(...)') || unknown(method.name + '(...)');
    this.traceLeave(traced, method.isFunc ? result : undefined, status.raised ? 'исключение на части путей' : null);
    return result;
  }

  // A value of the probed method that a text is built from and the analysis
  // could not compute: the user can give it (mocks.values by its text).
  // Only a leaf is asked (a variable, a property, an element, a call): the
  // operands of an expression are asked where it is computed. The probed
  // variable itself is not, nor one it is computed from (probe.deps): their
  // values are what the questions are for. Nor is a value that depends on a
  // condition: answering the condition gives it. A parameter of the method is
  // asked as its value on entry. kind: what the value is used as — 'text'
  // (a query text is built of it), 'num', 'date' or 'any'; the dialog's
  // default answer follows it (Неопределено, 0, 01.01.0001).
  askValue(node, value, kind = 'any') {
    const v = value && value.k === 'lazy' && value.done ? value.value : value;
    // A value the analysis has (a reference, an enumeration, a type) is no question.
    if (!node || (v && (KNOWN.has(v.k) || v.ranWhole || heldByCondition(v) || knownWhole(v) || !['unknown', 'lazy', 'array', 'struct'].includes(v.k))) || !this.frame) return;
    // A comparison or a negation the method computes into a value (Есть = А = Б):
    // asked as a condition, its answer is the value (answeredValue).
    if (v && v.k === 'unknown' && this.frame.method === this.probe.method && isCondExpr(node)) { this.askCondition(node); return; }
    if (!LEAVES.has(node.t)) return;
    const p = this.probe;
    // A text built in a called method (a procedure given the text to add to)
    // comes after the method's own questions.
    const own = this.frame.method === p.method;
    let text = this.text(node);
    // A variable the method computes and still does not know: its own
    // assignments hold the questions. One it knows (a manager) is not why.
    const unknownVar = (name) => {
      const w = own ? this.frame.vars.get(name) : undefined;
      const x = w && w.k === 'lazy' && w.done ? w.value : w;
      return !x || x.k === 'unknown' || x.k === 'lazy';
    };
    for (const name of p.computed || p.deps) if (mentions(text, name) && (name === p.lname || unknownVar(name))) return;
    // A manager (РегистрыСведений.Х) is no value to give.
    if (node.t === 'member' && node.obj.t === 'id' && COLLECTIONS[node.obj.lname]) return;
    if (own && node.t === 'id' && p.params && p.params.has(node.lname)) text = PARAM_QUESTION + p.params.get(node.lname);
    if (text.length >= 200) return;
    if (p.exprText && text.includes(p.exprText)) return;
    const inRange = p.range && node.line >= p.range[0] && node.line <= p.range[1];
    // A variable of a called method: asked with that method's name, answered there only.
    if (!own && this.calleeLocal(node)) text = this.calleeQuestion(text);
    (own && (p.assigning || inRange) ? p.values : p.otherValues).add(text);
    if (own) this.noteSite(text, node, text.startsWith(PARAM_QUESTION) ? 'param' : 'value');
    if (this.relevant) this.relNote('values', text);
    if (p.kinds && (!p.kinds.has(text) || p.kinds.get(text) === 'any')) p.kinds.set(text, kind);
  }

  // A comparison of the probed method computed into a value: a condition question.
  askCondition(node) {
    // As answeredValue reads it: the expression inside its brackets.
    while (node.t === 'paren') node = node.e;
    const text = this.text(node);
    if (text.length >= 200 || !this.frame || this.frame.method !== this.probe.method) return;
    this.unknownConds.set(text, (this.unknownConds.get(text) || 0) + 1);
    this.probe.conds.add(text);
    this.noteSite(text, node, 'cond');
    if (this.relevant) this.relNote('conds', text);
  }

  // Where the probed method reads a question (debug-stop.mjs: whether a debugger's
  // stop shows the value the question needs): its node and the lines it is read at.
  noteSite(text, node, kind) {
    const sites = this.probe && this.probe.sites;
    if (!sites) return;
    let s = sites.get(text);
    if (!s) sites.set(text, s = { kind, node, lines: new Set() });
    if (node && node.line) s.lines.add(node.line);
  }

  // A node of a method the probe is not in, rooted at that method's own variable.
  calleeLocal(node) {
    const p = this.probe, f = this.frame;
    if (!p || !f || !f.method || f.method === p.method) return false;
    const root = rootName(node);
    return !!root && (methodLocals(f.method).has(root) || f.method.params.some((x) => x.lname === root));
  }

  calleeQuestion(text) { return 'В ' + this.frame.method.name + ': ' + text; }

  answered(node) {
    if (!this.mocks.values || !this.mocks.values.size) return null;
    const values = this.mocks.values;
    let known = node.s == null ? undefined : ANSWER_KEYS.get(node);
    if (!known) {
      const text = this.text(node);
      known = { text, own: mockKey(text), callee: this.frame && this.frame.method ? mockKey(this.calleeQuestion(text)) : '' };
      if (node.s != null) ANSWER_KEYS.set(node, known);
    }
    if (!values.has(known.own) && !values.has(known.callee)) return null;
    const key = this.calleeLocal(node) ? known.callee : known.own;
    return values.has(key) ? answerValue(values.get(key), known.text) : null;
  }

  takeProbe(frame) {
    this.probe.taken = true;
    this.probe.value = frame.vars.has(this.probe.lname) ? frame.vars.get(this.probe.lname) : this.probeName(frame);
    // The conditions the cursor's line is reached under (Возврат in a branch before
    // it, the branch it is in) and the loops it is in.
    this.probe.path = [...(this.probe.linePath || []), ...this.cond];
    this.probe.loops = [...(this.probe.lineLoops || []), ...(this.loopKeys || [])];
    // The debugger (a range of lines): every variable after the range.
    if (this.probe.range) this.probe.after = new Map(frame.vars);
    // The method's result is wanted at its end.
    if (this.probe.stop) throw new ProbeTaken();
  }

  // The probed name is no local of the method: a form attribute, a module or an
  // object's variable (an assignment to it writes it) — read as the code would.
  probeName(frame) {
    const p = this.probe;
    if (!p.lname || !p.variable) return undefined;
    // What an assignment to the name writes besides a local (assign).
    const l = p.lname;
    const outside = (frame.src && this.moduleVarNames(frame.src).has(l)) || (frame.formCtx && this.model.attributes.has(l))
      || (frame.objectCtx && this.objectAttrName(l));
    if (!outside) return undefined;
    try {
      return this.evalIn(frame, { t: 'id', name: p.variable, lname: p.lname, line: p.line });
    } catch (e) { if (e instanceof ProbeTaken) throw e; return undefined; }
  }

  evalIn(frame, expr) {
    this.stack.push(frame);
    try { return this.eval(expr); } finally { this.stack.pop(); }
  }

  // A call given the form or what it holds runs for what it changes there.
  // The form's data counts in an element's event only: there a procedure
  // given the object fills it (ЗаполнитьТекстНазначенияПлатежа(Объект)) and the
  // fields show it; at creation the data it fills changes no item.
  // At creation too: a procedure filling a new object (ЗаполнитьПоУмолчанию(Объект))
  // gives the values the visibility code reads after it.
  shouldDescend(argValues) {
    const fills = this.phase === 'Interactive' || this.options.fillsAtCreation !== false;
    return argValues.some((v) => v && FORM_RELATED.has(v.k) && (v.k !== 'data' || (fills && !String(v.path).includes('.'))));
  }

  // A function of a common module or a manager whose arguments are plain
  // values: the data set's evals give its result as the base computes it.
  // A result the analysis cannot compute itself is asked of the base (baseCalls).
  callExternal(module, lname, argNodes, args, node) {
    const call = this.baseCall(module, lname, argNodes, args);
    if (!call) return this.callExternalInner(module, lname, argNodes, args, node);
    const key = mockKey(call.key);
    if (this.mocks.evals.has(key)) {
      this.note('assumption', 'значение из базы: ' + call.key);
      this.traceLeaf(call.key, 'значение из базы: ' + show(mockValue(this.mocks.evals.get(key))));
      return mockValue(this.mocks.evals.get(key));
    }
    const v = this.callExternalInner(module, lname, argNodes, args, node);
    const want = (r) => { if (r && r.k === 'unknown') this.baseCalls.set(call.key, call.request); return r; };
    if (v && v.k === 'lazy' && !v.done) return this.lazy(() => want(this.force(v)), node);
    return want(this.force(v));
  }

  baseCall(module, lname, argNodes, args) {
    const entry = module.get(lname);
    const method = entry && (entry.base || entry.ext || entry.change);
    if (!method || !method.isFunc || argNodes.some((a) => !a)) return null;
    let target;
    if (module.kind === 'common') {
      const flags = this.index.commonModuleFlags ? this.index.commonModuleFlags(module.name) : null;
      if (!flags || flags.global || !(flags.server || flags.externalConnection)) return null;
      target = module.name;
    } else if (module.kind === 'manager') {
      const [dir, name] = module.name.split('.');
      const coll = MANAGER_COLLECTION[dir];
      if (!coll || /^(константы|constants)$/i.test(coll)) return null;
      target = coll + '.' + name;
    } else return null;
    const shown = [], sent = [];
    for (const a of args) {
      let v = a.value;
      if (v && v.k === 'lazy') { if (!v.done) return null; v = v.value; }
      const x = baseArg(v);
      if (x === undefined) return null;
      shown.push(show(v));
      sent.push(x);
    }
    // The rollback undoes the base's data only: nothing that reaches the network, files or programs runs.
    if (this.summary.reachesOutside(module, lname)) return null;
    return { key: target + '.' + method.name + '(' + shown.join(', ') + ')', request: { module: target, method: method.name, args: sent } };
  }

  // A function fixed by the session the form opens in (mocks SESSION_FACTS, the
  // data set's environment): its value, without running its code; else undefined.
  sessionFact(module, lname, args) {
    // The BSP checks that the identifiers of metadata objects are of this version of the configuration; in a base that
    // is at work they are: its check answers Истина or stops the start of the base.
    if (dbOn(this) && module.kind === 'common' && module.name === 'СтандартныеПодсистемыПовтИсп' && lname === 'идентификаторыобъектовметаданныхпроверкаиспользования' && !this.mocks.environment.has(mockKey(module.name + '.' + lname))) {
      this.action('assumed', 'Идентификаторы объектов метаданных соответствуют версии конфигурации');
      return TRUE;
    }
    const facts = this.mocks.environment;
    if (!facts || !facts.size || module.kind !== 'common' || args.some((a) => a && a.value)) return undefined;
    const entry = module.get(lname);
    const method = entry && (entry.change || entry.base || entry.ext);
    const name = module.name + '.' + (method ? method.name : lname);
    const key = mockKey(name);
    if (!facts.has(key)) return undefined;
    const raw = facts.get(key);
    this.note('assumption', 'сеанс: ' + name);
    return raw === UNKNOWN_VALUE ? unknown(name + '()') : mockValue(raw);
  }

  callExternalInner(module, lname, argNodes, args, node) {
    const fact = this.sessionFact(module, lname, args);
    if (fact !== undefined) return fact;
    if (dbOn(this) && lname === 'идентификаторыобъектовметаданных' && module.kind === 'common' && module.name === 'ОбщегоНазначения') {
      const list = args[0] && args[0].value && this.force(args[0].value);
      const ids = list && list.k === 'array' ? list.items.map((x) => { const v = this.force(x), id = dbMetadataId(this, v); return id && [str(dbMetadataName(v)), id]; }) : [null];
      if (ids.every(Boolean)) return this.hostSide().structOf(ids, true);
    }
    if (module.kind === 'common') {
      const v = bspIntrinsic(this, module.name, lname, args, node);
      if (v !== undefined) return v;
    }
    const entry = module.get(lname);
    if (!entry || !(entry.base || entry.ext || entry.change || entry.instead.length)) {
      this.note('missing', module.name + '.' + lname);
      this.traceLeaf(this.text(node), 'метода нет в выгрузке');
      return unknown(this.text(node));
    }
    // A computed lazy argument is its value: a structure carrying the form
    // decides like the structure itself.
    for (const a of args) if (a.value && a.value.k === 'lazy' && a.value.done) a.value = a.value.value;
    if (module.kind === 'common') {
      const reused = this.reuseCall(module, entry, args);
      if (reused !== undefined) return reused;
    }
    const values = args.map((a) => a.value);
    // A procedure gives nothing to wait for: what it does reaches its caller only
    // through parameters passed by reference, so it runs now when a variable is passed so.
    // So does a function that assigns such a parameter.
    const callee = entry.base || entry.ext || entry.change || {};
    // A parameter it assigns, or gives on to another call (which may assign it).
    const writes = callee.isFunc ? writtenNames(callee) : null;
    const procedure = (callee.params || []).some((p, i) => !p.byVal && args[i] && args[i].ref && (!writes || writes.has(p.lname))
      && (!args[i].value || ['array', 'struct', 'undef', 'str', 'num', 'bool', 'date', 'unknown'].includes(args[i].value.k)));
    if (this.shouldDescend(values) && !this.summary.mayAffect(module, lname)) {
      this.note('no effect', module.name + '.' + lname);
      if (procedure) return this.pureCall(module, entry, lname, args, node, false);
      return this.strict ? this.pureCall(module, entry, lname, args, node, false) : this.lazy(() => this.pureCall(module, entry, lname, args, node, false), node);
    }
    if (this.shouldDescend(values)) {
      // Each call from the form's own code gets its share of the budget, so a
      // heavy library branch cannot starve the calls after it.
      // Nested calls get a smaller share: a heavy subsystem is cut by itself
      // and does not starve the branches after it (often the extension's).
      const share = this.stack.length > 3 ? this.options.nestedCallSteps : this.options.callSteps;
      return this.bounded(share, () => this.invokeEntry(module, entry, args, false, node), module.name + '.' + lname, () => unknown(this.text(node)), args);
    }
    // A procedure given a variable for its result (Доступны = Ложь;
    // X.ОпределитьДоступность(Доступны)) runs for what it writes back.
    const method = entry.change || entry.base || entry.ext;
    if (method && !method.isFunc && args.some((a, i) => a.ref && a.value && KNOWN.has(this.force(a.value).k) && method.params[i] && !method.params[i].byVal)) {
      return this.bounded(this.options.nestedCallSteps, () => this.invokeEntry(module, entry, args, false, node), module.name + '.' + lname, () => UNDEF, args);
    }
    const constant = values.every((v) => !v || CONSTANT.has(v.k));
    if (procedure && values.every((v) => !v || CONSTANT.has(v.k) || ['unknown', 'data', 'lazy', 'array', 'struct'].includes(v.k))) {
      return this.pureCall(module, entry, lname, args, node, false);
    }
    if (constant || values.every((v) => !v || CONSTANT.has(v.k) || v.k === 'unknown' || v.k === 'data' || v.k === 'lazy')) {
      const call = () => this.pureCall(module, entry, lname, args.map((a) => ({ value: a.value ? this.force(a.value) : a.value, ref: null })), node,
        args.every((a) => !a.value || CONSTANT.has(this.force(a.value).k)), !callee.isFunc);
      // A procedure runs now: nothing waits for its value, but it may raise.
      if (!callee.isFunc) return call();
      return this.strict ? call() : this.lazy(call, node);
    }
    this.note('skipped', module.name + '.' + lname);
    this.traceLeaf(this.text(node), 'не выполнен: аргументы не известны, на форму не влияет');
    // What it would assign through a parameter by reference is not known either.
    const m = entry.change || entry.base || entry.ext;
    if (m && writes) args.forEach((a, i) => { const p = m.params[i]; if (a && a.ref && p && !p.byVal && writes.has(p.lname)) a.ref(unknown(p.name + ' (' + m.name + ')')); });
    this.touchedArgs(args, module.name + '.' + lname);
    return unknown(this.text(node));
  }

  // A call of a run cut before its end may have been about to write a session parameter: what it held before,
  // an answer given or a value the run wrote, is not its value any more.
  sessionWritesUnknown(module, method) {
    for (const name of sessionWritesOf(module, method)) {
      const path = 'ПараметрыСеанса.' + name;
      this.jset(this.dataValues, mockKey(path), { path, value: unknown(path + ' (' + method.name + ')'), partial: true }, 'data');
    }
  }

  // A method not entered (too deep, a recursion): what it would have written is not known. The variables it
  // assigns through its parameters and the collections given to it, which it may have filled.
  notEntered(module, method, args) {
    if (this.options.cutCallsWrite) {
      const writes = writtenNames(method);
      args.forEach((a, i) => {
        const p = method.params[i];
        if (!a || !a.ref || !p || p.byVal) return;
        const v = a.value && this.force(a.value);
        if (writes.has(p.lname) || (v && v.k === 'array' && !v.fixed)) a.ref(unknown(p.name + ' (' + method.name + ')'));
      });
      this.touchedArgs(args, module.name + '.' + method.name);
    }
    return unknown(method.name + '(...)');
  }

  // A call not run to its end may have filled a structure given to it
  // (ДополнитьСтруктуру(Параметры, ПараметрыЗаполнения)): a value is computed
  // alone (evaluateAt), so its fields are not known after it.
  touchedArgs(args, fn) {
    if (!this.options.cutCallsWrite) return;
    for (const a of args) {
      const v = a && a.value && this.force(a.value);
      if (!v || v.k !== 'struct' || v.fixed || v.mock) continue;
      const name = '⟨' + fn + '⟩';
      v.open = true;
      this.setField(v, name.toLowerCase(), { name, key: unknown(fn), value: unknown(name) });
    }
  }

  // Runs code on its own share of the step budget: when the share runs out
  // the call gives cut() and the analysis goes on. At most half of what is
  // left: a heavy call near the end is cut by itself, not the whole analysis.
  bounded(share, run, what, cut, args = null) {
    if (this.exact()) return run();
    const saved = this.options.maxSteps;
    this.options.maxSteps = Math.min(saved, this.steps + Math.min(share, Math.floor((saved - this.steps) / 2)));
    try {
      return run();
    } catch (err) {
      if (!(err instanceof BudgetExceeded) || this.steps >= saved) throw err;
      this.note('budget', what + ': вызов прерван по лимиту шагов');
      this.traceLeaf(what, 'прерван по лимиту шагов');
      if (args) this.touchedArgs(args, what);
      return cut();
    } finally {
      this.options.maxSteps = saved;
    }
  }

  // A call that gets no form and no mutable value cannot change the form: run
  // it on a small budget only for its return value (a settings structure, a
  // type description, a name). Results for constant arguments are cached.
  // rethrow: an exception of the code goes on to the caller (a procedure
  // called for itself); a value computed for later reads as unknown instead.
  pureCall(module, entry, lname, args, node, constant, rethrow = false) {
    const key = constant && !this.cond.length ? (this.options.pureCachePrefix || '') + (module.ctx === 'client' ? 'client:' : '') + module.name + '.' + lname + '(' + args.map((a) => (a.value ? show(a.value) : '')).join(',') + ')' : null;
    const fn = module.name + '.' + lname;
    // Constant calls are cached; a shared cache (options.pureCache) lives
    // across analyses of one configuration. Values are copied in and out:
    // callers change the structures they get.
    this.pureCache ||= this.options.pureCache || new Map();
    this.opaque ||= new Set();
    // A call not run to its end (cached, not entered, cut): a variable it may
    // assign through a parameter by reference is not known after it.
    const notRun = () => {
      const m = entry.change || entry.base || entry.ext;
      const writes = m && writtenNames(m);
      if (writes) args.forEach((a, i) => { const p = m.params[i]; if (a && a.ref && p && !p.byVal && writes.has(p.lname)) a.ref(unknown(p.name + ' (' + m.name + ')')); });
      this.touchedArgs(args, fn);
    };
    if (key && this.pureCache.has(key)) { notRun(); const c = this.pureCache.get(key); return c ? cloneValue(c) : unknown(this.text(node)); }
    // A function that once gave no value (it reads data) is not entered again,
    // and a value is not chased deeper than a few nested calls.
    const exact = this.exact();
    if (!exact && ((!constant && this.opaque.has(fn)) || (this.pureDepth || 0) >= this.options.pureDepth)) { notRun(); return unknown(this.text(node)); }
    this.pureDepth = (this.pureDepth || 0) + 1;
    const saved = { max: this.options.maxSteps, effects: this.effects.length, cond: this.cond.length };
    if (!exact) this.options.maxSteps = Math.min(saved.max, this.steps + Math.min(this.options.pureSteps, Math.floor((saved.max - this.steps) / 2)));
    let result = null;
    let raised = null;
    let ran = false;
    let surviving = [];
    try {
      const v = this.force(this.invokeEntry(module, entry, args, false, node));
      ran = true;
      result = v && v.k !== 'unknown' ? v : null;
      surviving = this.cond.slice(saved.cond);
    } catch (err) {
      if (err instanceof BslException) raised = err;
      else {
        if (!(err instanceof BudgetExceeded) || exact) throw err;
        if (this.steps >= saved.max) throw err;
      }
    } finally {
      this.options.maxSteps = saved.max;
      setLength(this.effects, saved.effects);
      setLength(this.cond, saved.cond);
      this.cond.push(...surviving);
      this.pureDepth--;
    }
    if (!ran && !raised) notRun();
    // In the strict mode (a value computed, the debugger, the check) the exception
    // goes on as in 1C, at the call.
    if (raised) { if (rethrow || this.strict) throw raised; return unknown(this.text(node)); }
    if (key && !surviving.length) this.pureCache.set(key, result ? cloneValue(result) : null);
    if (!result) { if (!constant) this.opaque.add(fn); this.note('opaque', fn); }
    return result || unknown(this.text(node));
  }

  // A function of a module with reuse of return values (ПовтИсп) gives one value
  // per argument values for the whole session: 1C runs it once. It runs here once
  // too, on its own budget and outside the caller's path — its value does not
  // depend on how the caller got there — and later calls take a copy. The cache
  // is the shared one of the configuration and the data set, like a session's.
  // undefined: not such a call (an argument not constant, a procedure).
  // What a function of a module with reuse does not take: the names of the fields that lead to it; null when it is taken.
  notReusable(v) {
    if (isPrimitive(v) || v.k === 'undef' || v.k === 'null' || v.k === 'mdenum') return null;
    if (v.k === 'struct' && argType(v) === 'структура') {
      for (const f of v.map.values()) { const no = this.notReusable(this.force(f.value)); if (no != null) return f.name + ' ' + no; }
      return null;
    }
    return v.k === 'array' || v.k === 'struct' && argType(v) || v.k === 'type' || v.k === 'typedesc' || v.k === 'md' || v.k === 'manager' || v.k === 'rec' && v.exactType || v.k === 'enum' && !v.mock && v.field == null ? '' : null;
  }
  reuseCall(module, entry, args) {
    const method = entry.change || entry.base || entry.ext;
    if (!method || !method.isFunc || method.isAsync || entry.before.length || entry.after.length) return undefined;
    const flags = this.index.commonModuleFlags ? this.index.commonModuleFlags(module.name) : null;
    if (!flags || !flags.reuse) return undefined;
    if (this.strict) args.forEach((a, i) => { const v = a && a.value ? this.force(a.value) : null, no = v && this.notReusable(v); if (no != null) this.fail("Несоответствие типов (параметр номер '" + (i + 1) + "') (" + no + 'Неверный тип параметра. Допустимы только примитивные типы, ссылки, Структура)', this.stmtNode || null); });
    // The debugger and «Вычислить значение» stop inside the code they run.
    // A run of the code up to its end does not stop: it takes the value once, as the session does.
    if (this.probe && !(this.options.full && !this.probe.stop && !this.coverage)) return undefined;
    const shown = [];
    for (const a of args) {
      const v = a && a.value ? this.force(a.value) : null;
      if (v && !CONSTANT.has(v.k)) return undefined;
      shown.push(v ? show(v) : '');
    }
    const fn = module.name + '.' + method.name;
    const key = (this.options.pureCachePrefix || '') + 'reuse:' + (module.ctx === 'client' ? 'client:' : '') + fn + '(' + shown.join(',') + ')';
    this.pureCache ||= this.options.pureCache || new Map();
    let slot = this.pureCache.get(key);
    if (!slot) {
      const saved = { cond: this.cond.slice(), depth: this.pureDepth, effects: this.effects.length, under: this.reusedUnder };
      // What it does is done under the conditions of the call, though its value does not depend on them.
      this.reusedUnder = this.reusedUnder || this.cond.length > 0;
      setLength(this.cond, 0);
      this.pureDepth = saved.depth || 0;
      try {
        const v = this.bounded(this.options.pureSteps, () => this.force(this.invokeEntry(module, entry, args.map((a) => ({ value: a && a.value, ref: null })), false, null)), fn,
          () => unknown(fn + '()'));
        slot = { value: v || UNDEF };
      } catch (err) {
        if (!(err instanceof BslException)) throw err;
        slot = { raised: err };
      } finally {
        setLength(this.cond, 0);
        this.cond.push(...saved.cond);
        this.pureDepth = saved.depth;
        this.reusedUnder = saved.under;
        setLength(this.effects, saved.effects);
      }
      this.pureCache.set(key, slot.raised ? slot : { value: cloneValue(slot.value) });
      this.note('reuse', fn);
    }
    if (slot.raised) {
      if (this.strict) throw slot.raised;
      return unknown(fn + '()');
    }
    return cloneValue(slot.value);
  }

  // A call made only for its value is computed when the value is used for
  // something about the form (a name, a title, a collection to walk), not
  // when it is only tested in a condition: an unknown condition is explored
  // both ways anyway.
  lazy(thunk, node) {
    return { k: 'lazy', thunk, text: this.text(node), done: false, value: null };
  }

  force(v) {
    if (!v || v.k !== 'lazy') return v;
    if (!v.done) {
      v.done = true;
      // Unknown while it runs (a value that needs itself) and when the run
      // is cut by the step budget, which still goes up to its owner.
      v.value = unknown(v.text);
      const r = this.force(v.thunk());
      v.value = r && r.k === 'unknown' ? unknown(v.text) : r;
    }
    return v.value;
  }

  // ---------- statements ----------
  get frame() { return this.stack[this.stack.length - 1]; }

  // A run of the code (options.full) on the path 1C takes itself: nothing here is an approximation,
  // so only the limits of the whole run hold, not the shares of calls and loops.
  exact() { return !!this.options.full && !this.cond.length; }
  loopLimit() { return this.exact() ? Infinity : LOOP_LIMIT; }
  // The loop runs longer than followed: a run with the limits of a whole one may know more (evaluateFully).
  pastLoops(n) { if (n < this.loopLimit()) return false; this.loopCut = true; return true; }

  step() {
    if (++this.steps > this.options.maxSteps) throw new BudgetExceeded();
    if (this.kept > this.options.maxKept) throw new MemoryBudgetExceeded();
    if ((this.steps & 31) === 0 && this.options.deadline && Date.now() > this.options.deadline) throw new TimeExceeded();
  }

  execBlock(stmts) {
    for (let i = 0; i < stmts.length; i++) {
      const s = this.exec(stmts[i]);
      // Перейти ~Метка: on from the label when this block has it, else further out.
      if (s.kind === 'goto') {
        const at = stmts.findIndex((x) => x.t === 'label' && x.lname === s.label);
        if (at >= 0) { i = at; continue; }
      }
      if (s.kind !== 'normal') return s;
    }
    return NORMAL;
  }

  exec(st) {
    this.step();
    // A probe (evaluateAt): the variable as the first statement of the method
    // after the cursor's line finds it.
    const probe = this.probe;
    if (probe && probe.range && !probe.before && st.line >= probe.range[0] && this.frame && this.frame.method === probe.method) probe.before = new Map(this.frame.vars);
    // A variable is taken after its line: where the line ran is what the questions need.
    if (probe && !probe.taken && !probe.node && !probe.range && st.line <= probe.line && this.frame && this.frame.method === probe.method) {
      probe.linePath = this.cond.slice();
      probe.lineLoops = [...(this.loopKeys || [])];
    }
    if (probe && !probe.taken && !probe.node && st.line > probe.line && this.frame && this.frame.method === probe.method && !this.roundPassedLine(probe)) this.takeProbe(this.frame);
    // The questions of a statement that changes what the value is computed from.
    if (probe && probe.rel && this.frame && this.frame.method === probe.method && touchesDeps(st, probe)) {
      this.relevant = (this.relevant || 0) + 1;
      try { return this.execStatement(st); } finally { this.relevant--; }
    }
    return this.execStatement(st);
  }

  execStatement(st) {
    switch (st.t) {
      case 'execute': return this.executeText(this.force(this.eval(st.e)), st) || NORMAL;
      case 'assign': {
        const p = this.probe;
        const mine = p && p.deps.has(rootName(st.target)) && this.frame && this.frame.method === p.method;
        if (mine) p.assigning = (p.assigning || 0) + 1;
        let value;
        try {
          value = this.eval(st.value);
          if (mine) this.askValue(st.value, value);
        } catch (e) {
          // The place assigned to is looked for before the value is counted: its error comes first.
          if (this.strict && e instanceof BslException) this.checkTarget(st.target, st);
          throw e;
        } finally { if (mine) p.assigning--; }
        this.assign(st.target, value, st);
        return NORMAL;
      }
      case 'expr': this.eval(st.e); return NORMAL;
      case 'if': return this.execIf(st, 0);
      case 'foreach': return this.execForEach(st);
      case 'for': return this.execFor(st);
      case 'while': return this.execWhile(st);
      case 'try': return this.execTry(st);
      case 'return': {
        // The value of a line after an unconditional Возврат (code that never
        // runs) is computed as if the run went on: the Возврат before it is passed.
        const p = this.probe;
        if (this.options.pastReturns && p && !p.taken && this.frame && this.frame.method === p.method && st.line < p.line) {
          (p.passedReturns ||= []).push(st.line);
          return NORMAL;
        }
        return { kind: 'return', value: st.value ? this.eval(st.value) : UNDEF };
      }
      case 'break': return { kind: 'break' };
      case 'goto': return { kind: 'goto', label: st.llabel };
      case 'continue': return { kind: 'continue' };
      // Leaves the method like Возврат but gives no value to its result.
      case 'raise': {
        // ВызватьИсключение без параметров в Исключение — та же ошибка дальше.
        const v = st.args[0] ? this.force(this.eval(st.args[0])) : null;
        if (!v) return { kind: 'return', value: UNDEF, raised: true, error: this.lastError || '', errorText: this.lastErrorText || '', errorInfo: this.lastErrorInfo };
        const text = KNOWN.has(v.k) ? plain(v) : show(v);
        // ВызватьИсключение(Текст, Категория, Код, ДополнительнаяИнформация)
        const more = st.args.slice(1).map((a) => (a ? this.force(this.eval(a)) : null));
        const part = (x) => (!x || x.omitted || x.k === 'undef' ? str('') : x);
        const errorInfo = more.length ? { code: part(more[1]), extra: part(more[2]) } : NO_ERROR_INFO;
        return { kind: 'return', value: UNDEF, raised: true, error: this.errorDescription(text, st.line), errorText: text, errorInfo, ...(this.strict && v.k === 'unknown' ? { errorUnknown: true } : {}) };
      }
      case 'var': for (const n of st.names) this.frame.vars.set(n.toLowerCase(), UNDEF); return NORMAL;
      default: return NORMAL;
    }
  }

  condText(node) { return this.text(node); }

  execIf(st, i) {
    if (i >= st.branches.length) return st.elseBody ? this.execBlock(st.elseBody) : NORMAL;
    const br = st.branches[i];
    const c = this.decide(br.cond);
    if (this.coverage) this.cover(st, i, br, c);
    if (c === true) return this.execBlock(br.body);
    if (c === false) return this.execIf(st, i + 1);
    return this.execIfFork(st, i, br);
  }

  // The way a branch went, by its line in its module: true, false or fork (both, the
  // condition undecided). The else of the last branch is the false of that branch.
  cover(st, i, br, c) {
    const src = this.frame && this.frame.src;
    const line = (br.cond && br.cond.line) || st.line || 0;
    const key = (src ? src.name : '') + '|' + line;
    let e = this.coverage.get(key);
    if (!e) this.coverage.set(key, e = { path: src ? src.name : '', line, method: this.frame && this.frame.method ? this.frame.method.name : '',
      text: this.condText(br.cond), last: i === st.branches.length - 1, hasElse: !!st.elseBody, ways: new Set() });
    e.ways.add(c === true ? 'true' : c === false ? 'false' : 'fork');
  }

  // A branch the condition does not decide: both paths run and join. Apart from
  // execIf, whose decided branches need none of its closures.
  execIfFork(st, i, br) {
    const text = this.lastCondKey || this.condText(br.cond);
    const frame = this.frame;
    const pr = this.probe;
    if (pr && pr.rel && frame && frame.method === pr.method && (this.relevant || branchMatters(st, pr))) this.relNote('conds', text);
    const before = new Map(frame.vars);
    // A branch's own guards (Если .. Тогда Возврат inside it) are what the
    // rest of that branch ran under (extraA, extraB); after the statement
    // they hold only on that branch's path.
    const saved = this.cond.length;
    this.cond.push(text);
    const assume = this.assumeEqual(this.lastCondNode || br.cond);
    const guard = assume && assume.guard;
    const jA = this.openJournal();
    let sA;
    if (guard) (this.guards ||= []).push({ ...guard, text });
    try { if (assume) assume(true); sA = this.branch(() => this.execBlock(br.body)); } finally { this.closeJournal(jA); if (guard) this.guards.pop(); }
    const afterA = this.rollback(jA);
    const pathA = this.cond.slice();
    const extraA = this.cond.slice(saved + 1);
    setLength(this.cond, saved);
    const varsA = frame.vars;
    // The copy made before the fork is no one else's: path B runs on it.
    frame.vars = before;
    this.cond.push(negate(text));
    const jB = this.openJournal();
    let sB;
    try { if (assume) assume(false); sB = this.branch(() => this.execIf(st, i + 1)); } finally { this.closeJournal(jB); }
    this.joinHeap(jA, afterA, jB);
    const pathB = this.cond.slice();
    const extraB = this.cond.slice(saved + 1);
    setLength(this.cond, saved);
    const varsB = frame.vars;
    const ret = (s) => s.kind === 'return';
    const leaves = (s) => s.kind !== 'normal';
    // A path that raises gives no value.
    const valueOf = (s) => (s.raised ? [] : [s.value || UNDEF]);
    if (ret(sA) && ret(sB)) {
      frame.vars = joinVars(varsA, varsB);
      if (sA.raised && sB.raised) return sA;
      if (sA.raised || sB.raised) {
        setLength(this.cond, 0); this.cond.push(...(sA.raised ? pathB : pathA));
        return sA.raised ? sB : sA;
      }
      return { kind: 'return', value: sameValue(sA.value, sB.value) ? sA.value : unknown('результат по условию') };
    }
    // Both leave the loop body the same way: so does the statement.
    if (leaves(sA) && sA.kind === sB.kind) { frame.vars = joinVars(varsA, varsB); return sA; }
    // What follows in this block runs only on the path that did not leave
    // (Возврат, Прервать, Продолжить, ВызватьИсключение). A path that returns
    // ends: its value joins the method result and its variables are gone; one
    // that leaves the loop body goes on after it (or with the next row), so
    // the variables of both join.
    // A guard on an opening parameter ("Если Параметры.Свойство(..) Тогда Возврат") is not a reason
    // to tag everything after it: the form is explored as opened without that mode.
    if ((leaves(sA) && !leaves(sB) && sA.kind === 'break') || (leaves(sB) && !leaves(sA) && sB.kind === 'break')) this.breaks = (this.breaks || 0) + 1;
    if (leaves(sA) && !leaves(sB)) {
      frame.vars = ret(sA) ? varsB : joinVars(varsA, varsB);
      if (!PARAM_PROBE.test(text)) this.cond.push(negate(text));
      this.cond.push(...extraB);
      if (ret(sA)) { frame.partialReturns.push(...valueOf(sA)); if (!sA.raised) { frame.returnVars.push(varsA); frame.returnConds.push(pathA); } }
    } else if (leaves(sB) && !leaves(sA)) {
      frame.vars = ret(sB) ? varsA : joinVars(varsA, varsB);
      this.cond.push(text, ...extraA);
      if (ret(sB)) { frame.partialReturns.push(...valueOf(sB)); if (!sB.raised) { frame.returnVars.push(varsB); frame.returnConds.push(pathB); } }
    } else if (leaves(sA) && leaves(sB)) {
      // One path returns, the other leaves the loop: the loop goes on the latter.
      frame.vars = ret(sA) ? varsB : varsA;
      const r = ret(sA) ? sA : sB;
      frame.partialReturns.push(...valueOf(r));
      if (!r.raised) frame.returnConds.push(ret(sA) ? pathA : pathB);
      if (ret(sA)) this.cond.push(negate(text), ...extraB); else this.cond.push(text, ...extraA);
      return ret(sA) ? sB : sA;
    } else {
      frame.vars = joinVars(varsA, varsB);
      // Both paths go on, one of them only past its own guards:
      // (A И guardsA) ИЛИ (НЕ A И guardsB).
      if (extraA.length || extraB.length) this.cond.push(this.eitherCond(text, extraA, extraB));
    }
    return NORMAL;
  }

  // The condition of the code after Если A .. КонецЕсли when a branch has
  // guards of its own; its parts (the conditions a data set decides) are kept
  // in condAtoms for the effects recorded under it.
  eitherCond(text, extraA, extraB) {
    const unit = (t) => (t[0] === '(' && closingBracket(t, 0) === t.length - 1) || (/^НЕ \(/.test(t) && closingBracket(t, 3) === t.length - 1);
    const wrap = (t) => (/\s(или|or)\s/i.test(t) && !unit(t) ? '(' + t + ')' : t);
    const all = (list) => list.map(wrap).join(' И ');
    let out;
    if (!extraB.length) out = extraA.length === 1 ? 'НЕ (' + wrap(text) + ' И ' + wrap(negate(extraA[0])) + ')' : negate(text) + ' ИЛИ ' + all(extraA);
    else if (!extraA.length) out = wrap(text) + ' ИЛИ ' + all(extraB);
    else out = '(' + all([text, ...extraA]) + ') ИЛИ (' + all([negate(text), ...extraB]) + ')';
    const atoms = [];
    for (const c of [text, ...extraA, ...extraB]) atoms.push(...this.atomsOf(c));
    (this.condAtoms ||= new Map()).set(out, [...new Set(atoms)]);
    return out;
  }

  atomsOf(c) { return (this.condAtoms && this.condAtoms.get(c)) || [c]; }

  execLoopBody(body) {
    (this.loopBodies ||= []).push({ frame: this.frame, body });
    try { return this.execBlock(body); } finally { this.loopBodies.pop(); }
  }

  // A round of a loop the cursor's line is in passed the line without running
  // it (a branch not taken) and the variable has no value yet: a later round
  // may run it, the variable is taken then (or after the loop).
  roundPassedLine(probe) {
    if (!probe.lname || this.frame.vars.has(probe.lname) || !this.loopBodies) return false;
    return this.loopBodies.some((x) => x.frame === this.frame && x.body.length && x.body[0].line <= probe.line);
  }

  // A loop the analysis cannot follow (a collection or a condition it does not
  // know, more rounds than it runs, a round that may have left the loop): the
  // body once under the loop's condition; afterwards the variables it assigns
  // and the objects it writes are unknown, since it may have run any number of
  // times, none included.
  abstractLoop(text, body, loopVar) {
    const key = this.askedLoopKey;
    this.askedLoopKey = null;
    if (!key) return this.abstractLoopInner(text, body, loopVar);
    (this.loopKeys ||= []).push(key);
    try { return this.abstractLoopInner(text, body, loopVar); } finally { this.loopKeys.pop(); }
  }

  abstractLoopInner(text, body, loopVar) {
    const frame = this.frame;
    // A variable of a primitive value given to a method of the code may be
    // assigned through its parameter by reference (СообщитьПользователю(..., Отказ)).
    const byRef = passedToCalls(body).map((x) => x.split('|')).filter(([owner, n]) => {
      const v = frame.vars.get(n);
      return (!owner || this.index.isCommonModule(owner)) && v && (KNOWN.has(v.k) || v.k === 'unknown');
    }).map(([, n]) => n);
    const names = [...assignedIn(body), ...byRef];
    const havoc = () => { for (const n of names) if (frame.vars.has(n)) frame.vars.set(n, unknown(n + ' (после цикла)')); };
    havoc();
    if (loopVar) frame.vars.set(loopVar.lname, unknown(loopVar.name));
    const saved = this.cond.length;
    // A round may read what an earlier round put into a structure of the method
    // (ЗаполнитьЗначенияСвойств(СтрокаОстатка, Выборка) on the first record, its
    // fields compared on the next ones): a first round, its errors and effects
    // dropped, gives the state the rounds start from — as it was or as a round left it.
    if (!this.warming && mutatesOuter(body)) {
      const kept = { errors: new Map(this.platformErrors), effects: this.effects.length, opens: this.formOpens.length, dialogs: this.dialogs.length };
      this.warming = true;
      this.cond.push(text);
      const j0 = this.openJournal();
      try { this.branch(() => this.execLoopBody(body)); } finally { this.closeJournal(j0); setLength(this.cond, saved); this.warming = false; }
      this.joinHeap(j0, this.rollback(j0), { slots: new Map(), kinds: new Map(), labels: new Map() });
      havoc();
      if (loopVar) frame.vars.set(loopVar.lname, unknown(loopVar.name));
      this.platformErrors = kept.errors;
      setLength(this.effects, kept.effects);
      setLength(this.formOpens, kept.opens);
      setLength(this.dialogs, kept.dialogs);
    }
    this.cond.push(text);
    const j = this.openJournal();
    try {
      const s = this.branch(() => this.execLoopBody(body));
      // A round that returns ends the method: its value is one of the results, the code below runs when no round did.
      if (s.kind === 'return' && !s.raised) {
        frame.partialReturns.push(s.value || UNDEF);
        frame.returnVars.push(new Map(frame.vars));
        frame.returnConds.push(this.cond.slice());
      }
    } finally { this.closeJournal(j); setLength(this.cond, saved); }
    const after = this.rollback(j);
    this.joinHeap(j, after, { slots: new Map(), kinds: new Map(), labels: new Map() });
    havoc();
    return NORMAL;
  }

  // A round that may have left the loop: Прервать under a condition the
  // analysis does not know (execIf counts them in this.breaks).
  round(run) {
    const b0 = this.breaks || 0;
    const saved = this.cond.length;
    const s = run();
    const left = (this.breaks || 0) > b0;
    setLength(this.cond, saved);
    this.breaks = b0;
    return { s, left };
  }

  // Для Каждого over a value that is no collection raises (strict).
  checkIterable(coll, st) {
    if (this.strict && (isPrimitive(coll) || coll.k === 'promise')) this.fail('Итератор для значения не определен', st);
  }

  execForEach(st) {
    const coll = this.force(this.eval(st.coll));
    this.checkIterable(coll, st);
    const text = 'для каждого ' + st.var + ' из ' + this.text(st.coll);
    const loopVar = { lname: st.lvar, name: st.var };
    // The rows as they are when the loop starts: a body adding to its own
    // collection does not run forever.
    // The columns of a value table: each with its Имя.
    const columns = coll.k === 'rec' && coll.type === 'КоллекцияКолонок' && coll.vt ? (this.strict && !coll.vt.columns.has(ANY_COLUMN) ? [...coll.vt.columns.keys()].map((c) => this.columnRec(coll.vt, c)) : columnItems(coll.vt)) : null;
    const schemaItems = coll.k === 'rec' && coll.qs ? qsItems(this.qsEnv(st), coll) : null;
    // Метаданные.РегистрыСведений.X.Ресурсы: the members of the object.
    // Для Каждого Вид Из Перечисления.ВидыОпераций: its values in the order of the metadata.
    const members = coll.k === 'manager' && /^(перечисления|enums)$/i.test(coll.coll) ? ((this.enumTable('перечисление.' + coll.name.toLowerCase()) || {}).rows || []).map((r) => r.get('ссылка')) : coll.k === 'md' ? mdChildren(this.index.source, coll) : coll.k === 'rec' && coll.host ? hostItems(this.hostSide(), coll) || null : coll.k === 'rec' && coll.indexesOf ? coll.items.slice() : null;
    // Для Каждого Элемент Из Элементы: the items the form has and the code added so far.
    const formItems = coll.k === 'items' ? [...this.model.items.values()].filter((n) => !n.missing && !ITEM_OWN_PARTS.test(n.tag || '')).map((n) => ({ k: 'item', node: n })) : null;
    // A row of a value table or tree gives its values.
    const cells = coll.k === 'struct' && coll.owner && (coll.owner.valueTable || coll.owner.treeRows) && coll.owner.columns && !coll.owner.columns.has(ANY_COLUMN)
      ? [...coll.owner.columns.keys()].map((c) => this.getMember(coll, c, c, st)) : null;
    // УсловноеОформление.Элементы.Добавить().Отбор.Элементы: what the code put there, all of it without a condition.
    const lookItems = coll.k === 'rec' && dbOn(this) && /^УсловноеОформление\.Элемент\..*Элементы$/.test(coll.type) && !coll.itemConds.some((c) => c && c.length) ? coll.items.slice() : null;
    const items = schemaItems || columns || members || formItems || cells || lookItems || (coll.k === 'array' && !coll.openList ? coll.items.slice() : coll.k === 'struct' ? (this.strict ? mapFields(coll) : [...coll.map.values()]).map((f) => this.keyValue(f)) : null);
    const itemConds = schemaItems || cells ? (schemaItems || cells).map(() => null) : columns ? columns.map(() => null) : members || formItems || lookItems ? items.map(() => null) : coll.k === 'array' ? coll.conds.slice() : coll.k === 'struct' ? [...coll.map.values()].map((f) => f.cond || null) : null;
    // A structure that may have keys the analysis does not know (filled by a
    // call it cut): one more round over such a key, so a copy made by the loop
    // (ОбщегоНазначения.ФиксированныеДанные) may have it too.
    if (coll.k === 'struct' && coll.open && items) {
      const rec = this.newRec('КлючИЗначение');
      rec.props.set('ключ', unknown(st.var + '.Ключ'));
      rec.props.set('значение', unknown(st.var + '.Значение'));
      items.push(rec);
      itemConds.push([text + ': ключ, не известный анализу']);
    }
    if (!items) {
      const asked = this.askedLoop('Для каждого ' + st.var + ' Из ' + this.text(st.coll), st.body, () => unknown(st.var), st.lvar, st);
      if (asked) return asked;
    }
    if (!items || this.pastLoops(items.length - 1)) return this.abstractLoop(text, st.body, loopVar);
    // The loop's variable is the method's even when the loop makes no round.
    if (!this.frame.vars.has(st.lvar)) this.frame.vars.set(st.lvar, UNDEF);
    // An array and a value table are walked by index as they are now: a row
    // the body adds is walked too (1C).
    const live = coll.k === 'array' && !schemaItems && !columns ? coll : null;
    for (let i = 0; i < (live ? live.items.length : items.length); i++) {
      if (this.pastLoops(i)) return this.abstractLoop(text, st.body, loopVar);
      const item = live ? live.items[i] : items[i];
      const conds = live ? live.conds[i] || null : itemConds ? itemConds[i] : null;
      // A row added on a path this one excludes is not in the collection here.
      if (conds && !this.feasible(conds)) continue;
      const { s, left } = this.round(() => {
        if (conds) for (const c of conds) if (!this.cond.includes(c)) this.cond.push(c);
        this.frame.vars.set(st.lvar, item);
        return this.execLoopBody(st.body);
      });
      if (s.kind === 'break') break;
      if (s.kind === 'return' || s.kind === 'goto') return s;
      if (left && i < (live ? live.items.length : items.length) - 1) return this.abstractLoop(text, st.body, loopVar);
    }
    return NORMAL;
  }

  // A loop of the probed method (evaluateAt) over a collection the analysis
  // does not know: how many rounds it makes is a question; with an answer the
  // body runs that many times on elements it does not know either.
  loopAnswered(header) {
    const given = this.mocks.values && this.mocks.values.get(mockKey(LOOP_QUESTION + header));
    const n = Number(given);
    return given !== undefined && given !== '' && Number.isInteger(n) && n >= 0 && n <= 50;
  }

  askedLoop(header, body, element, lvar, st) {
    const p = this.probe;
    if (!p || !this.frame || this.frame.method !== p.method) return null;
    const key = LOOP_QUESTION + header;
    const given = this.mocks.values && this.mocks.values.get(mockKey(key));
    const n = Number(given);
    if (given === undefined || given === '' || !Number.isInteger(n) || n < 0 || n > 50) {
      // A loop that does not assign the variable comes after the main questions.
      ([...p.deps].some((n) => assignsVar(body, n)) ? p.values : p.otherValues).add(key);
      this.noteSite(key, st, 'loop');
      if (p.rel && (this.relevant || body.some((x) => touchesDeps(x, p, true)))) this.relNote('values', key);
      // The body runs abstractly next: a value taken in it depends on the rounds.
      this.askedLoopKey = key;
      return null;
    }
    for (let i = 0; i < n; i++) {
      if (lvar) this.frame.vars.set(lvar, element(i));
      const s = this.execLoopBody(body);
      if (s.kind === 'break') break;
      if (s.kind === 'return' || s.kind === 'goto') return s;
    }
    return NORMAL;
  }

  keyValue(field) {
    const rec = this.newRec('КлючИЗначение');
    rec.exactType = true; rec.shown = rec.type;
    rec.props.set('ключ', field.key || str(field.name));
    rec.props.set('значение', field.value);
    return rec;
  }

  execFor(st) {
    const from = this.force(this.eval(st.from));
    const to = this.force(this.eval(st.to));
    const text = 'цикл ' + st.var + ' = ' + this.text(st.from) + ' по ' + this.text(st.to);
    const loopVar = { lname: st.lvar, name: st.var };
    if (!(from.k === 'num' && to.k === 'num')) {
      const asked = this.askedLoop('Для ' + st.var + ' = ' + this.text(st.from) + ' По ' + this.text(st.to), st.body,
        (i) => (from.k === 'num' ? num(from.v + i) : unknown(st.var)), st.lvar, st);
      if (asked) return asked;
    }
    if (!(from.k === 'num' && to.k === 'num' && !this.pastLoops(to.v - from.v - 1))) return this.abstractLoop(text, st.body, loopVar);
    // As 1C: the variable takes the start, each round ends adding 1 to what
    // the variable is then (the body may change it), the loop ends once it is
    // past the end — the variable keeps that value (Для Н = 1 По 3: 4 after it).
    // (frame.vars is read anew: a branch of the body may replace the map.)
    const frame = this.frame;
    frame.vars.set(st.lvar, from);
    for (let n = 0; ; n++) {
      const cur = this.force(frame.vars.get(st.lvar));
      if (!cur || cur.k !== 'num' || this.pastLoops(n - 1)) return this.abstractLoop(text, st.body, loopVar);
      if (decCompare(cur, to) > 0) break;
      const { s, left } = this.round(() => this.execLoopBody(st.body));
      if (s.kind === 'break') break;
      if (s.kind === 'return' || s.kind === 'goto') return s;
      const now = this.force(frame.vars.get(st.lvar));
      if (!now || now.k !== 'num') return this.abstractLoop(text, st.body, loopVar);
      const next = decOp('+', now, num(1));
      frame.vars.set(st.lvar, next);
      if (left && decCompare(next, to) <= 0) return this.abstractLoop(text, st.body, loopVar);
    }
    return NORMAL;
  }

  // Пока with a known condition runs round by round; once the condition is
  // not known (or the loop runs too long) the rest is a loop not followed.
  // A condition true by a mock or by the path, not by values, is true every
  // round: that loop is not followed either.
  execWhile(st) {
    const text = () => 'пока ' + this.text(st.cond);
    // In the probed method the rounds are one question: an answer to it decides
    // the loop, and its header is not asked again as a condition.
    const own = this.probe && this.frame && this.frame.method === this.probe.method;
    if (own && this.loopAnswered('Пока ' + this.text(st.cond))) return this.askedLoop('Пока ' + this.text(st.cond), st.body, null, null, st);
    for (let n = 0; ; n++) {
      this.loopHeader = own && !n;
      const c = this.decide(st.cond);
      this.loopHeader = false;
      if (c === false) return NORMAL;
      if (!n && (c === null || this.decidedBy !== 'value')) {
        const asked = this.askedLoop('Пока ' + this.text(st.cond), st.body, null, null, st);
        if (asked) return asked;
      }
      if (c === null || this.pastLoops(n) || this.decidedBy !== 'value') return this.abstractLoop(text(), st.body, null);
      const assumed = this.byPath || 0;
      const { s, left } = this.round(() => this.execLoopBody(st.body));
      if (s.kind === 'break') return NORMAL;
      if (s.kind === 'return' || s.kind === 'goto') return s;
      if (left) return this.abstractLoop(text(), st.body, null);
      // «Пока Истина» is left by a condition of its body. One taken from the path (the same text assumed before, maybe by
      // the caller that is this very method) says the same on every round: the loop would never end.
      if (n >= ENDLESS_ROUNDS && (this.byPath || 0) > assumed && literalTrue(st.cond)) return this.abstractLoop(text(), st.body, null);
    }
  }

  // ---------- assignment ----------
  hasStoppedInput(frame, lname) {
    if (!this.stoppedContext || this.stoppedContext.src !== frame.src || !this.stoppedContext.values.has(lname)) return false;
    if (!frame.method || !methodLocals(frame.method).has(lname)) return true;
    return this.moduleVarNames(frame.src).has(lname) || !!(frame.formCtx && this.model.attributes.has(lname)) || !!(frame.objectCtx && this.objectAttrName(lname));
  }

  assign(target, value, node) {
    const frame = this.frame;
    if (target.t === 'id') {
      const l = target.lname;
      if (frame.vars.has(l)) { frame.vars.set(l, value); return; }
      if (this.hasStoppedInput(frame, l)) { this.jset(this.stoppedContext.values, l, value, 'prop'); return; }
      const mod = frame.src;
      if (mod && this.moduleVarNames(mod).has(l)) { this.moduleVar(frame, l, value); return; }
      if (frame.self && dbOwns(this, frame.self, l)) { this.setMember(frame.self, target.name, l, value, node); return; }
      if (frame.formCtx && this.model.attributes.has(l)) { this.setFormAttr(l, value); return; }
      if (frame.objectCtx) { const a = this.objectAttrName(l); if (a) { this.setMember({ k: 'data', path: 'Объект' }, a, a.toLowerCase(), value, node); return; } }
      // A property of the form itself written bare in its module: ТолькоПросмотр = Истина.
      if (frame.formCtx && FORM_OWN_PROPS.has(l)) { this.emit({ op: 'setFormProp', prop: target.name, value: show(value) }, node); return; }
      if (frame.objectCtx) value = this.attributeValue(l, value);
      frame.vars.set(l, value);
      return;
    }
    if (target.t === 'member') {
      const obj = this.force(this.eval(target.obj));
      this.setMember(obj, target.name, target.lname, value, node);
      return;
    }
    if (target.t === 'index') {
      const obj = this.force(this.eval(target.obj));
      const key = this.force(this.eval(target.index));
      if (obj.k === 'items' && key.k === 'str') return; // Элементы["X"] = ... is not valid
      if (obj.k === 'struct' && (key.k === 'str' || obj.isMap)) {
        // A cell of a typed column: converted as by its name.
        if (!obj.isMap && obj.owner && (obj.owner.columnTypes || (this.strict && obj.owner.treeRows))) { this.setMember(obj, key.v, key.v.toLowerCase(), value, node); return; }
        if (this.strict && !obj.isMap) this.getIndex(obj, key, node);
        this.setField(obj, this.keyOf(obj, key), { name: key.k === 'str' ? key.v : show(key), key, value }); return;
      }
      // An index outside the array is an error in 1C: nothing is written.
      if (obj.k === 'array') { this.setIndex(obj, key, value, node); return; }
      if (this.strict) this.getIndex(obj, key, node);
      if (key.k === 'str') this.setMember(obj, key.v, key.v.toLowerCase(), value, node);
    }
  }

  // The names of a parsed module's variables (Перем), lower case.
  moduleVarNames(src) {
    let names = this.varNames && this.varNames.get(src);
    if (!names) {
      names = new Set(src.vars.map((v) => v.lname));
      (this.varNames ||= new WeakMap()).set(src, names);
    }
    return names;
  }

  // The form's value table attribute an expression names (Реквизит, ЭтотОбъект.Реквизит)
  // while its value is not known as rows: its declaration, else null.
  valueTableAttr(expr, value) {
    let l = null;
    if (value.k === 'data' && !String(value.path).includes('.')) l = String(value.path).toLowerCase();
    else if (value.k === 'undef' && expr.t === 'id' && !(this.frame.vars && this.frame.vars.has(expr.lname))) l = expr.lname;
    const attr = l && this.model.attributes.get(l);
    return attr && !attr.main && /ValueTable/i.test(attr.type || '') ? attr : null;
  }

  // A form attribute takes the value converted to its type (Булево to a number
  // attribute is 0 or 1); its field shows it.
  // An attribute of a form being opened, as the platform makes it: empty of its type; null: a kind not kept here.
  emptyAttribute(attr) {
    const all = attr.types || (attr.type ? [attr.type] : []), types = /ValueListType$/.test(all[0] || '') ? all.slice(0, 1) : all;
    // A type kept in a defined type, and those of the platform beside the plain ones.
    if (this.strict && attr.typeXml && (!all.length || (types.length === 1 && /^(v8ui|v8):(Color|Font|Picture|StandardPeriod|StandardBeginningDate|UUID)$/.test(types[0])))) {
      const td = all.length ? null : typeOfXml(this.index.source, attr.typeXml), one = all.length ? { Color: 'Цвет', Font: 'Шрифт', Picture: 'Картинка', StandardPeriod: 'СтандартныйПериод', StandardBeginningDate: 'СтандартнаяДатаНачала', UUID: 'УникальныйИдентификатор' }[types[0].split(':')[1]] : td && td.types.length === 1 ? td.types[0] : null;
      if (one) return (td && adjustValue(td, UNDEF)) || this.typedDefault(one);
    }
    if (types.length !== 1) return UNDEF;
    const type = types[0];
    if (/ValueListType$/.test(type)) return this.makeValue({ t: 'new', ltype: 'списокзначений', type: 'СписокЗначений', args: [], line: 0 });
    if (/ValueTable$|^ТаблицаЗначений$/.test(type)) {
      const columns = [...(attr.columns || [])];
      return { k: 'array', items: [], conds: [], tabular: true, valueTable: true, formData: true, columns: new Map(columns.map(([c, t]) => [c.toLowerCase(), t])), columnNames: new Map(columns.map(([c]) => [c.toLowerCase(), c])) };
    }
    if (/^cfg:\w+Ref\./.test(type)) return this.typedDefault(type);
    if (/^xs:/.test(type)) return emptyOfType(type);
    if (this.strict && /^v8:TypeDescription$/.test(type)) return { k: 'typedesc', types: [] };
    if (/FormattedString$/.test(type)) return this.makeValue({ t: 'new', ltype: 'форматированнаястрока', type: 'ФорматированнаяСтрока', args: [], line: 0 });
    if (/^cfg:DynamicList$/.test(type)) return { k: 'data', path: attr.name };
    if (/ValueTree$|^ДеревоЗначений$/.test(type)) {
      const tree = this.makeValue({ t: 'new', ltype: 'деревозначений', type: 'ДеревоЗначений', args: [], line: 0 });
      if (tree && tree.holder) {
        tree.holder.columnNames = new Map();
        for (const [c, t] of attr.columns || []) {
          const l = c.toLowerCase(), td = this.fieldTypes({ types: this.model.columnKinds.get((attr.name + '.' + c).toLowerCase()) || (t ? [t] : []) });
          tree.holder.columns.set(l, t); tree.holder.columnNames.set(l, c);
          if (td) (tree.holder.columnTypes ||= new Map()).set(l, td);
        }
      }
      return tree;
    }
    // The types of an attribute the code added are named as the code names them.
    if (attr.dynamic) { const simple = emptyOfType(type); return this.typedDefault(type) || (simple === EMPTY_REF ? null : simple); }
    return null;
  }

  setFormAttr(lname, value) {
    const a = this.model.attributes.get(lname);
    let v = value;
    const forced = this.force(value);
    if (a && /decimal/i.test(a.type || '') && forced && forced.k === 'bool') v = num(forced.v ? 1 : 0);
    // An attribute holds a value of its type: a day loses the time, a number the digits over its own.
    if (this.strict && a && !a.main && a.typeXml && forced && KNOWN.has(forced.k)) {
      if (a.td === undefined) a.td = typeOfXml(this.index.source, a.typeXml);
      if (a.td && a.td.types.length && a.td.types.every((t) => SIMPLE_TYPES[t.toLowerCase()] || /Ссылка\./.test(t))) v = this.converted(a.td, forced) || v;
    }
    this.jset(this.formAttrValues, lname, v, 'prop');
    this.jset(this.dataValues, mockKey(a.name), { path: a.name, value: this.force(v) }, 'data');
  }

  moduleVar(frame, lname, value) {
    const key = frame.module.name + ':' + lname;
    if (value === undefined) return this.moduleVars?.get(key);
    this.jset(this.moduleVars ||= new Map(), key, value, 'prop');
    return value;
  }

  // A field of a structure or of a value table row as getMember gives it when
  // it is an entry of known string keys (no frame or node needed); undefined
  // for the rest, which getMember decides.
  fieldGet(obj, l) {
    if (obj.k !== 'struct' || obj.isMap || (obj.owner && obj.owner.treeRows) || !allStrKeys(obj.map)) return undefined;
    const f = obj.map.get(l);
    return f && f.value && f.value.k !== 'lazy' ? f.value : undefined;
  }

  // Writes an existing field of a structure or a column of a row as setMember
  // does, outside branches and journals; false for what setMember decides (a
  // fixed structure, a new field, a typed or emptied cell).
  fieldSet(obj, name, l, value) {
    if (obj.k !== 'struct' || obj.isMap || obj.fixed || this.cond.length || (this.journals && this.journals.length)) return false;
    const column = obj.columns && obj.columns.has(l);
    const old = obj.map.get(l);
    if (!old && !column) return false;
    if (column && (!value || value.k === 'undef')) return false;
    if (obj.owner && this.cellType(obj, l)) return false;
    const was = this.strict ? obj.map.get(l) : null;
    obj.map.set(l, { name: was ? was.name : name, value, cond: null });
    return true;
  }

  // Methods and indices of plain collections for the compiled backend (no frame,
  // node or argument nodes): the subsets of callMethod, getIndex and assign that
  // give the same entries outside branches and journals. undefined (false): the
  // operation goes the full way, which also raises the errors.
  directReady(obj) {
    return !this.cond.length && !(this.journals && this.journals.length) && !obj.fixed && !obj.mock && !obj.open;
  }
  plainArray(obj) {
    return obj.k === 'array' && !obj.valueList && !obj.ofItem && !obj.dcsItems && !obj.tabular && !obj.treeRows && !obj.tree && !obj.parentRow && !obj.queryParams && !obj.columns;
  }
  plainStruct(obj) {
    return obj.k === 'struct' && !obj.ofData && !obj.columns && !obj.listItem && !obj.dcsType && !obj.owner && !obj.valueList;
  }
  directMethod(obj, l, args, statement, node, src) {
    if (!this.directReady(obj)) return undefined;
    const refusals = args.length ? argRefusals(argType(obj), l) : null;
    if (refusals && refusedArg(refusals, args)) return undefined;
    if (obj.k === 'array') {
      // A value table's new row (srcEffect: the module and line of the call).
      if ((l === 'добавить' || l === 'add') && obj.valueTable && !obj.dcsItems && !obj.treeRows && !obj.ofItem && !obj.valueList && !args.length) return this.addTableRow(obj, node, src);
      if (!this.plainArray(obj)) return undefined;
      if ((l === 'добавить' || l === 'add') && statement && args.length <= 1) { obj.items.push(args[0] || UNDEF); obj.conds.push(null); return UNDEF; }
      if ((l === 'количество' || l === 'count') && !args.length && !obj.conds.some(Boolean)) return num(obj.items.length);
      return undefined;
    }
    if (!this.plainStruct(obj)) return undefined;
    if ((l === 'вставить' || l === 'insert') && statement && args.length <= 2) {
      let key = args[0] || UNDEF;
      if (!obj.isMap) {
        if (key.k !== 'str') return undefined;
        if (key.v !== key.v.trim()) key = str(key.v.trim());
        if (!isIdentifier(key.v)) return undefined;
      }
      this.setField(obj, this.keyOf(obj, key), { name: key.k === 'str' ? key.v : show(key), key, value: args[1] || UNDEF });
      return UNDEF;
    }
    if ((l === 'количество' || l === 'count') && !args.length) {
      for (const f of obj.map.values()) if (f.cond) return undefined;
      return num(obj.map.size);
    }
    if ((l === 'получить' || l === 'get') && obj.isMap && args.length === 1) return this.directMapGet(obj, args[0] || UNDEF);
    return undefined;
  }
  // mapGet of a map whose keys are all values the analysis knows.
  directMapGet(obj, key) {
    if (obj.k !== 'struct' || !obj.isMap || obj.open || this.cond.length || !allKnownKeys(obj.map)) return undefined;
    const f = obj.map.get(this.keyOf(obj, key));
    if (!f) return definiteKey(key) ? UNDEF : undefined;
    return f.value && f.value.k !== 'lazy' ? f.value : undefined;
  }
  // Соответствие[Ключ] = Значение and М[Индекс] = Значение of an index within a plain array.
  directIndexSet(obj, key, value) {
    if (!this.directReady(obj)) return false;
    if (obj.k === 'struct' && obj.isMap && this.plainStruct(obj)) {
      this.setField(obj, this.keyOf(obj, key), { name: key.k === 'str' ? key.v : show(key), key, value });
      return true;
    }
    if (!this.plainArray(obj) || obj.valueTable || key.k !== 'num' || key.d !== undefined || !Number.isInteger(key.v) || key.v < 0 || key.v >= obj.items.length) return false;
    obj.items[key.v] = value;
    return true;
  }
  // Новый of the compiled backend: the cases of makeValue that need no frame or
  // node text and raise nothing (args given, none left out). undefined: construct.
  directConstruct(node, args) {
    if (this.cond.length || args.includes(null)) return undefined;
    switch (node.ltype) {
      case 'структура': case 'structure': {
        if (args.length && args[0].k !== 'str') return undefined;
        const keys = args.length ? structKeys(args[0].v) : [];
        if (!keys.every((key) => isIdentifier(key))) return undefined;
        const s = this.born({ k: 'struct', map: new Entries(), fixed: false });
        keys.forEach((key, i) => s.map.set(key.toLowerCase(), { name: key, value: args[i + 1] || UNDEF }));
        return s;
      }
      case 'соответствие': case 'map': return args.length ? undefined : this.born({ k: 'struct', isMap: true, map: new Entries() });
      case 'массив': case 'array': return args.length ? undefined : { k: 'array', items: [], conds: [] };
      case 'таблицазначений': case 'valuetable': return args.length ? undefined : { k: 'array', items: [], conds: [], tabular: true, valueTable: true, columns: new Map() };
      case 'записьjson': case 'jsonwriter': case 'чтениеjson': case 'jsonreader': {
        if (args.length) return undefined;
        const r = this.newRec(node.typeName, 'Новый ' + node.typeName);
        if (cyrillicName(node.typeName)) { r.exactType = true; r.shown = node.typeName; }
        return r;
      }
    }
    return undefined;
  }
  // УстановитьСтроку and Закрыть of ЗаписьJSON and ЧтениеJSON for the compiled
  // backend: the cases of callMethod and recMethod that raise nothing (a
  // procedure only as a statement). undefined: the full way.
  directRecMethod(rec, l, args, statement) {
    if (!this.directReady(rec) || rec.qs || rec.buffer || rec.bytes || args.includes(null)) return undefined;
    const type = lowerType(rec.type);
    const set = l === 'установитьстроку' || l === 'setstring', close = l === 'закрыть' || l === 'close';
    if (type === 'чтениеjson' || type === 'jsonreader') {
      if (!statement) return undefined;
      if (set && args.length === 1 && args[0].k === 'str') { jsonSource(rec, args[0].v); return UNDEF; }
      if (close && !args.length) { jsonSource(rec, undefined); return UNDEF; }
      return undefined;
    }
    if (type === 'записьjson' || type === 'jsonwriter') {
      if (set && statement && args.length <= 1) {
        const p = args[0];
        if (p && p.k !== 'undef' && !(p.k === 'rec' && p.jsonFmt !== undefined)) return undefined;
        jsonOpen(rec, !p || p.k === 'undef' ? JSON_DEFAULT : p.jsonFmt);
        return UNDEF;
      }
      if (close && !args.length && rec.jsonOut != null && !rec.toFile) return jsonWrite(rec, l, args);
    }
    return undefined;
  }
  // ЗаписатьJSON and ПрочитатьJSON of a text in memory for the compiled backend:
  // the cases of builtin that give a value and raise nothing. undefined: builtin.
  directBuiltin(l, args) {
    if (args.includes(null)) return undefined;
    if (l === 'записатьjson' || l === 'writejson') {
      const [writer, value] = args;
      if (args.length !== 2 || writer.k !== 'rec' || writer.jsonOut == null) return undefined;
      const text = jsonOf(value, (x) => this.force(x), writer.jsonFmt || JSON_DEFAULT);
      return text == null || writer.jsonDone || (writer.jsonStack || []).length || writer.jsonLoose ? undefined : jsonPut(writer, text);
    }
    if (l === 'прочитатьjson' || l === 'readjson') {
      const [reader, asMap = UNDEF] = args;
      if (args.length > 1 && asMap.k !== 'bool') return undefined;
      if (args.length < 1 || args.length > 2 || reader.k !== 'rec' || reader.jsonText == null || reader.jsonTokens !== undefined || reader.jsonWhole) return undefined;
      let parsed;
      try { parsed = jsonParse(reader.jsonText); } catch { return undefined; }
      if (!(asMap.k === 'bool' && asMap.v) && badJsonName(parsed) != null) return undefined;
      reader.jsonWhole = true;
      return this.fromJson(parsed, asMap.k === 'bool' && asMap.v);
    }
    return undefined;
  }

  // The value a property of a platform's object takes, converted to the property's type; a refusal as 1C words it.
  propertyValue(rule, value, name, node) {
    if (rule.readOnly) this.fail('Поле объекта недоступно для записи (' + name + ')', node);
    const x = this.force(value), kind = argKind(x);
    if (kind === 's' && rule.refused.includes('s') && rule.refused.includes('q') && !rule.refused.includes('b') && !rule.refused.includes('n') && ARG_YES.test(x.v)) return bool(/^\s*(да|истина|true|yes)\s*$/i.test(x.v));
    if (kind && rule.refused.includes(kind)) this.fail('Несоответствие типов', node);
    // Of a string it is its content that is refused (the text of a query, a name): not known from the kind.
    if (kind && x.k !== 'str' && rule.wrong.includes(kind)) this.fail('Недопустимое значение', node);
    if (rule.to === 'b') return x.k === 'num' ? bool(x.v !== 0) : x.k === 'undef' && !x.mock ? bool(false) : x;
    if (rule.to === 'n') return x.k === 'undef' && !x.mock ? num(0) : x.k === 'bool' ? num(x.v ? 1 : 0) : kind === 'q' ? num(Number(x.v.replace(',', '.'))) : x;
    if (rule.to === 's' && ['array', 'struct', 'rec', 'type', 'typedesc', 'enum', 'mdenum'].includes(x.k) && !x.mock) { const s = this.stringOf(x); return typeof s === 'string' ? str(s) : s || x; }
    if (rule.to === 's' && x.k !== 'str' && (isPrimitive(x) || x.k === 'type')) { const s = x.k === 'undef' ? '' : this.stringOf ? this.stringOf(x) : null; return s == null ? x : typeof s === 'string' ? str(s) : s; }
    return x;
  }

  stringValue(x) { const s = this.stringOf(x); return s == null ? str('') : typeof s === 'string' ? str(s) : s; }

  setMember(obj, name, lname, value, node) {
    if (isEnglish(lname)) { const ru = this.russianName(obj, lname); if (ru && ru.toLowerCase() !== lname) { this.saidAs(ru, name, () => this.setMember(obj, ru, ru.toLowerCase(), value, node)); return; } }
    if (this.strict && (isPrimitive(obj) || obj.k === 'promise')) this.fail('Значение не является значением объектного типа (' + name + ')', node);
    if (obj.extraKinds) { const key = dbExtraKind(obj, name); this.setField(obj, this.keyOf(obj, key), { name: show(key), key, value }); return; }
    if (this.strict) {
      const type = argType(obj), rule = type && propertyPut(type, lname);
      if (rule) value = this.propertyValue(rule, value, name, node);
      if (obj.k === 'array' && obj.valueList && !obj.ofItem && /^(типзначения|valuetype|доступныезначения|availablevalues)$/.test(lname)) { (obj.listProps ||= new Map()).set(/^(типзначения|valuetype)$/.test(lname) ? 'типзначения' : 'доступныезначения', value);
        // The values the list has are brought to the type.
        if (/^(типзначения|valuetype)$/.test(lname) && value.k === 'typedesc') for (const x of obj.items) if (x.k === 'struct' && x.map.get('значение')) { const v = this.force(x.map.get('значение').value); if (KNOWN.has(v.k)) this.setField(x, 'значение', { name: 'Значение', value: adjustValue(value, v) || v }); }
        return;
      }
      if (this.strict && obj.k === 'array' && !obj.ofItem && !obj.dcsItems && !obj.set && !obj.part && !obj.queryParams && (!obj.tabular || obj.valueTable)) this.fail('Поле объекта не обнаружено (' + name + ')', node);
      if (obj.k === 'md') this.fail('Поле объекта недоступно для записи (' + name + ')', node);
    }
    // Only a value that reaches the form is computed; a structure keeps it as is.
    if (obj.k === 'item' || obj.k === 'command' || obj.k === 'form') value = this.force(value);
    switch (obj.k) {
      case 'item': {
        this.jset(obj.node.props, lname, value, 'prop', 'Элементы.' + obj.node.name);
        const g = this.guards && this.guards.find((x) => x.node === obj.node && x.prop === lname && sameValue(x.value, value));
        this.emit({ op: 'setProp', item: obj.node.name, prop: name, value: value.formatted != null ? JSON.stringify(value.formatted) : show(value), known: isKnownish(value) || value.formatted != null }, node, g ? g.text : null);
        return;
      }
      case 'command':
        this.jset(obj.node.props, lname, value, 'prop', 'Элементы.' + obj.node.name);
        this.emit({ op: 'setCommandProp', command: obj.node.name, prop: name, value: show(value),
          handlerAt: /^(действие|action)$/.test(lname) && value.k === 'str' ? this.procedureAt(value.v) : null }, node);
        return;
      case 'form':
        if (this.model.attributes.has(lname)) { this.setFormAttr(lname, value); return; }
        this.emit({ op: 'setFormProp', prop: name, value: show(value) }, node);
        return;
      case 'struct':
        if (this.strict && !obj.isMap) {
          if (obj.fixed || (obj.owner && (obj.owner.part || obj.owner.set) && /^(номерстроки|linenumber)$/.test(lname))) this.fail('Поле объекта недоступно для записи (' + name + ')', node);
          this.getMember(obj, name, lname, node);
        }
        // A column of a value table with a type takes Неопределено as the empty
        // value of that type (Тип → Тип("Неопределено"), Строка → "").
        if (obj.columns && obj.columns.has(lname) && value && value.k === 'undef' && !value.empty) {
          const empty = emptyOfType(obj.columns.get(lname));
          if (empty !== EMPTY_REF) value = empty;
        }
        // A cell of a column with a type holds the value converted to it (С.Сумма = "12" is 12).
        {
          const td = this.cellType(obj, lname), typed = td && value ? this.converted(td, value) : null;
          if (obj.owner && obj.owner.set) this.jset(obj.owner.set.props, 'изменён', TRUE, 'prop');
          if (obj.owner && obj.owner.ofObject) dbChanged(this, obj.owner.ofObject);
          this.setField(obj, lname, { name: this.strict && obj.map.get(lname) ? obj.map.get(lname).name : name, value: typed || value });
        }
        return;
      // A session parameter the code of a run writes is read back by it.
      case 'sessionparams':
        if (this.strict) { const path = 'ПараметрыСеанса.' + name; this.jset(this.dataValues, mockKey(path), { path, value, ...(this.cond.length ? { partial: true } : {}) }, 'data'); }
        return;
      case 'data': {
        // Код заполняет реквизит: его значение показывается в поле формы.
        const path = obj.path + '.' + name;
        const key = mockKey(path);
        // The value type of a form attribute's value list (Список.ТипЗначения = Новый ОписаниеТипов(…)):
        // the attribute's Settings in Form.xml, the field's choice of values.
        if ((lname === 'типзначения' || lname === 'valuetype') && !String(obj.path).includes('.') && this.model.attributes.has(String(obj.path).toLowerCase())) {
          const td = this.force(value);
          if (td && td.k === 'typedesc') this.emit({ op: 'setAttributeValueType', name: this.model.attributes.get(String(obj.path).toLowerCase()).name || obj.path, type: td.text }, node);
        }
        // Under a condition the analysis cannot decide the write may not happen:
        // the value the data set or the code already gave stays.
        if (this.cond.some((c) => !/^(для каждого|цикл |пока )/i.test(c)) && (this.dataValues.has(key) || this.mocks.data.has(key))) {
          this.note('assumption', 'запись по условию не заменяет известное значение: ' + this.text(node));
          return;
        }
        value = this.force(value);
        // An attribute of one type takes Неопределено as its empty value (Валюта = Неопределено; Валюта.Пустая()).
        if (this.isMainData(obj) || obj.path === 'Объект') value = this.attributeValue(lname, value);
        this.jset(this.dataValues, key, { path, value }, 'data');
        return;
      }
      case 'array':
        if (obj.set) dbSetPut(this, obj, lname, value);
        return;
      case 'rec':
        if (obj.columnOf && !this.cond.length && /^(заголовок|title)$/.test(lname)) (obj.columnOf.columnTitles ||= new Map()).set(obj.columnKey, plain(this.force(value)));
        // Колонка.Имя = "Другое": the column of the table is renamed.
        if (obj.columnOf && (lname === 'имя' || lname === 'name')) {
          const v = this.force(value), was = obj.columnKey, now = v.k === 'str' ? v.v.toLowerCase() : null, vt = obj.columnOf;
          if (this.strict && now != null && (!isIdentifier(v.v) || (now !== was && vt.columns.has(now)))) this.fail('Неверное имя колонки', node);
          if (now != null && vt.columnRecs && !this.cond.length) { vt.columnRecs.delete(was); vt.columnRecs.set(now, obj); }
          if (now != null && !this.cond.length && vt.columns.has(was) && (now === was || !vt.columns.has(now))) {
            const renamed = (m, title) => m && new Map([...m].map(([c, x]) => (c === was ? [now, title ? v.v : x] : [c, x])));
            const names = vt.columnNames || new Map([...vt.columns.keys()].map((c) => [c, c]));
            const columns = renamed(vt.columns); vt.columns.clear(); for (const [c, x] of columns) vt.columns.set(c, x);
            vt.columnNames = renamed(names, true);
            for (const k of ['columnTypes', 'columnTitles', 'typeHas', 'columnWidths']) if (vt[k]) vt[k] = renamed(vt[k]);
            if (vt.typeUnknown) vt.typeUnknown = new Set([...vt.typeUnknown].map((c) => (c === was ? now : c)));
            for (const r of vt.items || []) if (r.k === 'struct' && r.map.has(was)) { const f = r.map.get(was); this.jdelete(r.map, was, 'struct'); this.jset(r.map, now, { ...f, name: v.v }, 'struct'); }
            obj.columnKey = now;
          }
        }
        if (obj.db) { value = this.typedValue(obj.db, lname, this.force(value)); dbChanged(this, obj); }
        if (obj.qs && qsSet(this.qsEnv(node), obj, lname, value)) return;
        if (obj.host) {
          if (hostSet(this.hostSide(), obj, lname, this.force(value), name, node)) return;
          if (obj.host.closed && this.strict && !obj.props.has(lname) && hostGet(this.hostSide(), obj, lname, node) === undefined) this.fail('Поле объекта не обнаружено (' + name + ')', node);
        }
        if (this.strict && (lname === 'отправитель' || lname === 'from') && argType(obj) === 'интернетпочтовоесообщение') { const h = this.hostSide(); h.hostNode = node; value = mailSender(h, this.force(value)); }
        // Other properties of a chart or a planner follow the one set.
        if (obj.fresh && /диаграмм|планировщик|шкал|серия/.test(argType(obj))) obj.fresh.on = false;
        this.jset(obj.props, lname, value, 'prop');
        // The name as the code writes it, for showing the value (Запрос.Текст, not «текст»).
        (obj.names ||= new Map()).set(lname, name);
        return;
      default: return;
    }
  }

  // ---------- expressions ----------
  text(node) { const f = this.frame; return f && f.src ? exprText(f.src, node) : '?'; }

  // The truth of a condition node: computed, else mocked by its text, else null.
  decide(node) {
    this.lastCondKey = null;
    this.lastCondNode = null;
    const value = this.force(this.eval(node));
    const c = this.truth(value, node);
    // How the condition was decided (execWhile iterates only a computed one).
    if (c !== null) { this.decidedBy = 'value'; return c; }
    // Of «Элемент <> Неопределено И Элемент.Видимость <> Значение» with the
    // first part known, the condition is the second part.
    node = this.residual(node, value);
    this.lastCondNode = node;
    const code = this.text(node);
    // A condition on a variable is what the variable holds (Константы.Флаг):
    // two procedures' «Значение» are two conditions.
    const text = this.condKey(node, value) || code;
    if (this.mocks.conditions.size) for (const t of text === code ? [code] : [text, code]) {
      const m = this.mocks.conditions.get(mockKey(t));
      // The answers the run went by, in order (a path the answers lead away from the line).
      if (typeof m === 'boolean') { this.decidedBy = 'mock'; this.usedAnswers.add(mockKey(t)); return m; }
      // A mock of X also decides «Не X».
      const neg = /^не\s+(.+)$/i.exec(t) || /^НЕ \((.+)\)$/.exec(t);
      const nk = neg && mockKey(neg[1].replace(/^\((.*)\)$/, '$1'));
      if (neg) { const b = this.mocks.conditions.get(nk); if (typeof b === 'boolean') { this.decidedBy = 'mock'; this.usedAnswers.add(nk); return !b; } }
    }
    // The path is already under this condition or its negation (a guard
    // before, a caller's branch): the same text holds the same way here.
    // Not a call moving an iterator (Выборка.Следующий()): each call is the next row.
    const onPath = movesIterator(node) ? null : this.onPath(text);
    if (onPath !== null) { this.decidedBy = 'path'; this.byPath = (this.byPath || 0) + 1; return onPath; }
    this.decidedBy = null;
    this.unknownConds.set(text, (this.unknownConds.get(text) || 0) + 1);
    if (!this.loopHeader) {
      if (this.probe && this.frame && this.frame.method === this.probe.method) { this.probe.conds.add(text); this.noteSite(text, node, 'cond'); }
      if (this.relevant) this.relNote('conds', text);
    }
    this.lastCondKey = text;
    return null;
  }

  residual(node, value) {
    for (;;) {
      if (node.t === 'paren') { node = node.e; continue; }
      if (node.t === 'bin' && (node.op === 'and' || node.op === 'or') && value && value.k === 'unknown') {
        const side = [node.l, node.r].find((x) => this.text(x) === value.text);
        if (side) { node = side; continue; }
      }
      return node;
    }
  }

  condKey(node, value) {
    let n = node;
    while (n.t === 'paren') n = n.e;
    if (n.t === 'id') return this.originOf(value);
    if (n.t === 'un' && n.op === 'not') {
      let e = n.e;
      while (e.t === 'paren') e = e.e;
      if (e.t === 'id') { const o = this.originOf(this.force(this.eval(e))); return o ? negate(o) : null; }
    }
    return null;
  }

  // Where an unknown value comes from, when that names it better than the variable holding it.
  originOf(v) {
    if (!v) return null;
    const t = v.k === 'data' ? v.path : v.k === 'unknown' || v.k === 'lazy' ? v.text : null;
    return t && t !== '?' && !/\((зависит от условия|после цикла)\)$/.test(t) ? t : null;
  }

  // Whether conditions recorded elsewhere can hold on this path.
  feasible(conds) { return conds.every((c) => /^(для каждого|цикл |пока )/i.test(c) || this.onPath(c) !== false); }

  // Whether they surely hold here: this path is under each of them.
  // A colour, a font or a picture of an item by Form.xml: one of the configuration by its name, none — the automatic one.
  itemLook({ value, given }) {
    if (!given) { const r = value.rec === 'Картинка' ? this.newRec('Картинка') : lookRec(this.newRec(value.rec, value.rec + '()'), []); r.exactType = true; return r; }
    const own = value.rec === 'Картинка' ? /^CommonPicture\.([\p{L}\d_]+)$/u.exec(value.text) : /^(?:ref=")?style:([\p{Script=Cyrillic}][\p{L}\d_]*)/u.exec(value.text);
    // One of the platform's library is named by its Russian name when the list of them is loaded.
    const std = !own && value.rec === 'Картинка' && /^StdPicture\.(\w+)$/.exec(value.text);
    if (std) { const names = ((globalThis.BslFormItemNames || {}).enums || {})['библиотекакартинок'] || {}, ru = Object.keys(names).find((n) => names[n] === std[1]); return { k: 'enum', text: 'БиблиотекаКартинок.' + (ru || std[1]) }; }
    // A font with attributes of its own: what they are; a system one is named by nothing.
    if (!own && value.rec === 'Шрифт') {
      const at = (n) => (new RegExp('\\b' + n + '="([^"]*)"').exec(value.text) || [])[1], flag = (n) => bool(at(n) === 'true');
      const r = lookRec(this.newRec('Шрифт', 'Шрифт()'), [str(at('faceName') || ''), num(at('height') ? Number(at('height')) : -1), flag('bold'), flag('italic'), flag('underline'), flag('strikeout'), num(Number(at('scale') || 100))]);
      r.exactType = true;
      return r;
    }
    return own ? { k: 'enum', text: { Картинка: 'БиблиотекаКартинок.', Цвет: 'ЦветаСтиля.', Шрифт: 'ШрифтыСтиля.' }[value.rec] + own[1] } : null;
  }

  certain(conds) { return !conds || conds.every((c) => this.cond.includes(c)); }

  // The conditions a collection's entry is added under, beyond those the
  // collection was made under (coll.base): an entry of a settings structure a
  // function fills under its own branch, not under its caller's (null when none).
  entryCond(coll) {
    if (!this.cond.length) return null;
    const base = coll && coll.base;
    const own = base ? this.cond.filter((c) => !base.includes(c)) : [...this.cond];
    return own.length ? own : null;
  }

  // The key of a structure's entry (its name in any case) or of a map's (the
  // value itself: strings by their case, references by what they name).
  keyOf(s, key) {
    key = this.force(key) || UNDEF;
    if (!s.isMap) return (key.k === 'str' ? key.v : show(key)).toLowerCase();
    return mapKeyName(key);
  }

  // A name given by a value of two paths ("X" on one, "" on the other): the
  // non-empty one, under the condition that the value is it.
  nameOf(v) {
    v = this.force(v);
    if (v && v.k === 'str') return { name: v.v, cond: null };
    const names = v && v.k === 'unknown' && v.alts ? v.alts.filter((x) => x.k === 'str' && x.v) : [];
    if (names.length !== 1) return null;
    return { name: names[0].v, cond: v.text.replace(/ \(зависит от условия\)$/, '') + ' = "' + names[0].v + '"' };
  }

  // A structure's field by its name: an entry by a key the analysis does not know
  // (Вставить(Элемент.Ключ, ...) over a collection it does not know) may be it.
  structField(obj, f, node) {
    if (obj.isMap || allStrKeys(obj.map)) return f.value;
    const others = [...obj.map.values()].filter((x) => x !== f && x.key && this.force(x.key).k !== 'str');
    return others.every((x) => sameValue(x.value, f.value)) ? f.value : unknown(this.text(node));
  }

  // A map's value by a key: Неопределено only when the key and every key of
  // the map are values the analysis knows; else a miss is not certain.
  mapGet(s, key, node) {
    const k = this.force(key);
    // A key of two paths: the values of both keys.
    if (k && k.k === 'unknown' && k.alts) {
      const values = k.alts.map((a) => this.mapGet(s, a, node));
      return values.every((v) => sameValue(v, values[0])) ? values[0] : values.slice(1).reduce((x, y) => either(x, y, this.text(node)), values[0]);
    }
    const f = s.map.get(this.keyOf(s, key));
    // Another entry by a key the analysis does not know may be the same key
    // (Результат.Вставить(Выборка.Владелец, ...) over Результат.Вставить(Владелец, ...)):
    // the value is the found one only when such entries hold the same.
    if (f) {
      // A key the analysis does not know, other than the one put (the same text
      // computed again: ПолучитьСсылку(Набор.Идентификатор) of the next set): maybe another value.
      const put = f.key && this.force(f.key);
      if (k && k.k === 'unknown' && put && put !== k) return unknown(this.text(node));
      // Put there on a path this one may not be on (only when it was missing): maybe not there.
      if (s.open && f.cond && !this.certain(f.cond)) return unknown(this.text(node));
      if (allKnownKeys(s.map)) return f.value;
      const others = [...s.map.values()].filter((x) => x !== f && x.key && !definiteKey(this.force(x.key)));
      return others.every((x) => sameValue(x.value, f.value)) ? f.value : unknown(this.text(node));
    }
    // A map others fill (ПараметрыПриложения): a key it has not been seen to get may be there.
    if (s.open) return unknown(this.text(node));
    if (!(definiteKey(k) || (k && k.k === 'rec' && k.uuid)) || !allKnownKeys(s.map) && [...s.map.values()].some((x) => x.key && !definiteKey(this.force(x.key)))) return unknown(this.text(node));
    return UNDEF;
  }

  // A new key of a structure gets the conditions it is added under; an
  // existing one keeps being there (unless added only conditionally before).
  setField(s, lname, field) {
    const old = s.map.get(lname);
    const here = this.entryCond(s);
    this.jset(s.map, lname, { ...field, cond: old ? (old.cond && here ? old.cond : null) : here }, 'struct');
  }

  // Entries of a collection that may be missing on this path (added under conditions it is not under).
  someUncertain(conds) { return conds.some((c) => c && !this.certain(c)); }

  onPath(text) {
    const cond = this.cond;
    if (!cond.length) return null;
    if (cond.includes(text)) return true;
    if (cond.includes(negate(text))) return false;
    // «Не X» of the code against X on the path (X one operand: «Не А И Б» is not «Не (А И Б)»).
    const inner = codeNegated(text);
    if (inner) {
      if (cond.includes(inner)) return false;
      if (cond.includes(negate(inner))) return true;
    }
    // X against «Не X» of the code on the path (false), else against «НЕ (Не X)»
    // on the path (true): after «Если Не X Тогда Возврат». Only a text starting
    // with «н» may be either (codeNegated).
    let twice = false;
    for (let i = 0; i < cond.length; i++) {
      const c = cond[i];
      if (typeof c === 'string' && text !== null) { const a = c.charCodeAt(0); if (a !== 0x43d && a !== 0x41d) continue; }
      const n = codeNegated(c);
      if (n === text) return false;
      if (!twice && n !== null && codeNegated(n) === text) twice = true;
    }
    return twice ? true : null;
  }

  truth(v, node) {
    if (v.k === 'bool') return v.v;
    // A number in a condition converts to Булево: 0 is Ложь; a string as Булево() takes it.
    if (v.k === 'num') return v.v !== 0;
    if (v.k === 'str' && strBool(v.v) !== null) return strBool(v.v);
    // An Обещание read without Ждать (Если ВопросАсинх(...) Тогда) is no Булево.
    if (v.k === 'promise') { if (this.strict && node) this.fail('Преобразование значения к типу Булево не может быть выполнено', node); return null; }
    if (this.strict && node && isPrimitive(v)) this.fail('Преобразование значения к типу Булево не может быть выполнено', node);
    return null;
  }

  // An expression the probe (evaluateAt) watches: its value where it is
  // computed; in it and in the assignments the value depends on, a leaf the
  // analysis does not know is a question (the outer one of a chain a.b.c).
  eval(node) {
    if (node.given) return node.given.value;
    const p = this.probe;
    if (!p || !this.frame || this.frame.method !== p.method) return this.evalInner(node);
    // A call of the method that the value needs: what it meets is its own (asked
    // only when the call itself is not). A call given nothing the value is computed
    // from changes none of it: what it meets is no question, its result or its
    // arguments are.
    if (p.rel && this.relevant && node.t === 'call') {
      const given = (node.args || []).some((x) => x && p.deps.has(rootName(x))) || (node.callee.t !== 'id' && p.deps.has(rootName(node.callee)));
      // Whether it changed one: it wrote to an object made before it (its journal).
      const call = { text: this.text(node), given, notes: [] };
      (this.relCalls ||= []).push(call);
      const j = given ? this.openJournal() : null;
      try { return this.evalProbed(node); } finally {
        if (j) this.closeJournal(j);
        this.relCalls.pop();
        // One that changed nothing: what it met helps only to compute its own value
        // (QUIET_OWNER: asked when the call is asked and they are few).
        const changed = given && j.slots.size;
        for (const [kind, text, owner] of call.notes) this.relNoteAs(kind, text, changed || owner.startsWith(QUIET_OWNER) ? owner : QUIET_OWNER + owner);
      }
    }
    return this.evalProbed(node);
  }

  // A question of the slice (evaluateAt) and the call of the method it was met in.
  relNote(kind, text) {
    const p = this.probe;
    if (!p || !p.rel) return;
    const top = this.relCalls && this.relCalls.length ? this.relCalls[this.relCalls.length - 1] : null;
    if (top) { top.notes.push([kind, text, top.text]); return; }
    this.relNoteAs(kind, text, '');
  }

  relNoteAs(kind, text, owner) {
    const top = this.relCalls && this.relCalls.length ? this.relCalls[this.relCalls.length - 1] : null;
    // A call within another one of the method: the outer one decides.
    if (top) { top.notes.push([kind, text, owner]); return; }
    const m = this.probe.rel[kind];
    if (!m.has(text)) m.set(text, new Set());
    m.get(text).add(owner);
  }

  evalProbed(node) {
    const p = this.probe;
    const target = node === p.node && !p.taken;
    const leaf = LEAVES.has(node.t) && (p.assigning > 0 || (p.range && node.line >= p.range[0] && node.line <= p.range[1]));
    if (!target && !leaf) return this.evalInner(node);
    if (target) { p.assigning++; this.relevant = (this.relevant || 0) + 1; }
    let v;
    try { v = this.evalInner(node); } finally { if (target) { p.assigning--; this.relevant--; } }
    if (target) {
      // The value is a comparison the analysis does not know: it is asked as a condition.
      if (v && v.k === 'unknown' && isCondExpr(node)) this.askCondition(node);
      p.taken = true; p.value = v; p.path = this.cond.slice(); p.loops = [...(this.loopKeys || [])]; throw new ProbeTaken();
    }
    if (leaf && v && (v.k === 'unknown' || (v.k === 'lazy' && v.done && v.value.k === 'unknown'))) {
      const text = this.text(node);
      for (const q of [...p.values]) if (q.length < text.length && text.startsWith(q) && /[.[]/.test(text[q.length])) { p.values.delete(q); p.kinds.delete(q); }
      this.askValue(node, v);
    }
    return v;
  }

  evalInner(node) {
    switch (node.t) {
      case 'lit': return node.v;
      case 'paren': return this.eval(node.e);
      // An answer (evaluateAt) gives a variable or a property only when the
      // analysis does not know it: an answer of an earlier run or a default
      // one does not override what the code computes.
      case 'id': {
        const v = this.resolveId(node);
        return isUnknownValue(v) || (v && v.notComputed) ? this.answered(node) || v : v;
      }
      case 'member': {
        const obj = this.eval(node.obj);
        // A property of a value not computed yet stays not computed.
        if (obj.k === 'lazy' && !obj.done) return this.answered(node) || this.lazy(() => this.getMember(this.force(obj), node.name, node.lname, node), node);
        const v = this.getMember(this.force(obj), node.name, node.lname, node);
        return isUnknownValue(v) || (v && v.notComputed) ? this.answered(node) || v : v;
      }
      case 'index': {
        const obj = this.eval(node.obj);
        const key = this.eval(node.index);
        // An element asked (Подграфы[0]) takes the user's answer, as a property does.
        if (obj.k === 'lazy' && !obj.done) return this.answered(node) || this.lazy(() => this.getIndex(this.force(obj), this.force(key), node), node);
        const v = this.getIndex(this.force(obj), this.force(key), node);
        return isUnknownValue(v) || (v && v.notComputed) ? this.answered(node) || v : v;
      }
      case 'call': return this.evalCall(node);
      case 'new': return this.construct(node);
      case 'newdyn': return this.constructBy(node);
      case 'un': return this.answeredValue(node, this.unary(node));
      case 'bin': return this.answeredValue(node, this.binary(node));
      case 'tern': {
        const c = this.decide(node.c);
        if (c === true) return this.eval(node.a);
        if (c === false) return this.eval(node.b);
        return this.forkValue(node.c, this.lastCondKey || this.text(node.c), () => this.eval(node.a), () => this.eval(node.b), this.text(node));
      }
      // Ждать: the value an Обещание is resolved with, its exception raised;
      // any other value is the value itself.
      case 'await': {
        const v = this.force(this.eval(node.e));
        if (!v || v.k !== 'promise') return v;
        // While the method waits, the continuations put off before it run.
        this.runLater();
        if (v.error) throw new BslException(v.error);
        return this.askClient(v.value);
      }
      default: return unknown(this.text(node));
    }
  }

  resolveId(node) {
    const l = node.lname;
    const frame = this.frame;
    if (frame.vars.has(l)) return frame.vars.get(l);
    if (this.hasStoppedInput(frame, l)) return this.stoppedContext.values.get(l);
    // A method computed alone (evaluateAt): a module variable it did not set was set
    // by the methods called before it.
    if (frame.src && this.moduleVarNames(frame.src).has(l)) return this.moduleVar(frame, l) || (this.options.moduleVarsUnknown ? unknown(node.name) : UNDEF);
    if (frame.self && dbOwns(this, frame.self, l)) return l === 'этотобъект' || l === 'thisobject' ? frame.self : this.getMember(frame.self, node.name, l, node);
    // The object module: ЭтотОбъект and the attributes are the form's object data.
    if (frame.objectCtx) {
      if (l === 'этотобъект' || l === 'thisobject') return { k: 'data', path: 'Объект' };
      const a = this.objectAttrName(l);
      if (a) return this.dataValue('Объект.' + a);
    }
    if (frame.formCtx) {
      const v = this.formMember(l, node.name);
      if (v) return v;
    }
    // An attribute the method assigns below is no local variable: what the object held is not known.
    if (frame.objectCtx && frame.method && methodLocals(frame.method).has(l) && this.ownAttribute(l)) return unknown(node.name);
    if (frame.method && methodLocals(frame.method).has(l)) return frame.formCtx && FORM_PROPS.has(l) ? unknown(node.name) : UNDEF;
    if (this.index.isCommonModule(l)) return { k: 'module', name: node.name };
    if (l === 'параметрысеанса' || l === 'sessionparameters') return { k: 'sessionparams' };
    const kept = dbSettings(this, l, node.name);
    if (kept) return kept;
    // The client's ПараметрыПриложения (a variable of the application module): a map
    // the session's code fills; what it holds when this code runs is not known.
    if (l === 'параметрыприложения' || l === 'applicationparameters') return (this.appParams ||= this.born({ k: 'struct', isMap: true, map: new Map(), open: true }));
    if (COLLECTIONS[l]) return { k: 'mdcoll', name: (isEnglish(l) && russianGlobal(l, 'p')) || node.name };
    if (l === 'метаданные' || l === 'metadata') return mdRoot();
    // The manager module of an enumeration calls its values by their own names.
    const list = frame.module && /^Enums[./]([^/.]+)/.exec(frame.module.name || '');
    if (list && this.index.source.read && mdChildFind(this.index.source, { k: 'md', path: ['Enums', list[1], 'ЗначенияПеречисления'] }, node.name)?.k === 'md') return { k: 'mdenum', text: 'Перечисления.' + list[1] + '.' + node.name };
    // The manager module of a catalog (chart) calls its predefined items so.
    const own = frame.module && /^(Catalogs|ChartsOfCharacteristicTypes|ChartsOfAccounts|ChartsOfCalculationTypes)[./]([^/.]+)(?:$|[/.](?:Ext[/.])?ManagerModule)/.exec(frame.module.name || '');
    if (own && !frame.self && !frame.objectCtx && this.index.source.read) {
      const held = (this.ownPredefined ||= new Map()), key = own[1] + '/' + own[2];
      if (!held.has(key)) held.set(key, new Map(['', ...this.index.source.extensions].flatMap((o) => [...(this.index.source.read(o, key + '/Ext/Predefined.xml') || '').matchAll(/<Name>([^<]+)<\/Name>/g)]).map((m) => [m[1].toLowerCase(), m[1]])));
      const name = held.get(key).get(l);
      if (name) return { k: 'mdenum', text: PLURALS_OF_DIR[own[1]] + '.' + own[2] + '.' + name };
    }
    // What the client was started with (/C): nothing, unless the mocks say.
    if (this.onClient() && (l === 'параметрзапуска' || l === 'launchparameter')) return this.answered(node) || str('');
    const ru = isEnglish(l) ? russianGlobal(l, 'p') : '';
    return hostGlobal(this.hostSide(), ru ? ru.toLowerCase() : l) || { k: 'global', name: ru || node.name };
  }

  // An enumeration value shows its synonym: Перечисления.СтатусыЗаказов.ВРаботе is «В работе».
  // A reference to a row of mocks.tables: its Наименование (Код where the catalog is shown by it).
  refShown(ref, parts) {
    if (!this.mocks.tables || !/^(Справочники|ПланыВидовХарактеристик|ПланыВидовРасчета|ПланыСчетов|ПланыОбмена)$/.test(parts[0])) return null;
    if (/^(ПустаяСсылка|EmptyRef)(\(\))?$/i.test(parts[2])) return '';
    dbTables(this);
    const table = this.mockTableSet.get(canonRef(ref.text.split('.').slice(0, 2).join('.')));
    const row = table && table.rows.find((r) => { const own = r.get('ссылка'); return own && own.k === 'mdenum' && canonRef(own.text) === canonRef(ref.text); });
    if (!row) return null;
    const xml = this.index.source.read('', COLLECTIONS[parts[0].toLowerCase()] + '/' + parts[1] + '.xml') || '';
    const shown = row.get(/<DefaultPresentation>AsCode</.test(xml) ? 'код' : 'наименование');
    return shown && shown.k === 'str' ? shown.v : null;
  }

  // Does the configuration make the presentations of these objects itself: the manager's
  // ОбработкаПолученияПредставления turns the standard one off, or a subscription of the documents.
  ownPresentation(ref) {
    const parts = refSpelling(ref.text).split('.'), dir = COLLECTIONS[parts[0].toLowerCase()];
    if (parts.length !== 3 || !dir || parts[0] === 'Перечисления') return false;
    const known = (this.ownPresentations ||= new Map()), key = dir + '/' + parts[1].toLowerCase();
    if (!known.has(key)) {
      const source = this.index.source, text = ['', ...source.extensions].map((o) => source.read(o, dir + '/' + parts[1] + '/Ext/ManagerModule.bsl') || '').join('\n');
      const own = /(?:Процедура|Procedure)\s+(?:ОбработкаПолученияПредставления|PresentationGetProcessing)\s*\([\s\S]*?(?:КонецПроцедуры|EndProcedure)/iu.exec(text);
      known.set(key, (own ? /(?:СтандартнаяОбработка|StandardProcessing)\s*=\s*(?:Ложь|False)/iu.test(own[0]) : false) || (dir === 'Documents' && documentPresentations(source, parts[1])));
    }
    return known.get(key);
  }

  // The standard presentation of a document: Заказ клиента ТД-000001 от 31.01.2024 12:00:00.
  /** What a message of the platform calls a metadata object: its presentation, synonym or name. */
  metaTitle(dir, name) {
    const xml = this.index.source.read('', dir + '/' + name + '.xml') || '';
    return ownText(xml, 'ObjectPresentation') || ownText(xml, 'Synonym') || name;
  }
  // An attribute of an object by its type («Справочник.X»): { name, title, td }; undefined — none, null — not known.
  attributeOfType(type, name) {
    const [kind, own] = type.split('.'), dir = FORM_KINDS[kind.toLowerCase()], meta = dir && this.index.objectMeta ? this.index.objectMeta(dir, own) : null;
    if (!meta) return null;
    if (/^(ссылка|ref)$/i.test(name)) return undefined;
    const a = meta.attributes.find((x) => x.name.toLowerCase() === name.toLowerCase()), cols = queryResultColumns('ВЫБРАТЬ Т.' + name + ' КАК А ИЗ ' + type + ' КАК Т', queryTypeMeta(this.index), new Map());
    if (!cols || qrPartial(cols[0])) return a ? null : undefined;
    const written = a ? a.name : name, said = a && a.synonym || (() => { const s = mdProperty(this.index.source, { k: 'md', path: [dir, own, 'СтандартныеРеквизиты', written] }, 'синоним', false); return s && s.k === 'str' ? s.v : ''; })();
    return { name: written, title: said || written.replace(/(\p{Ll})(\p{Lu})/gu, (_, x, y) => x + ' ' + y.toLowerCase()), td: typeDescriptionOf(cols[0]) };
  }

  synonymOf(xml) { return ownText(xml, 'Synonym'); }
  isEmptyValue(v) { const x = v && this.force(v); return !x || x.k === 'undef' || x.k === 'null' || (x.k === 'str' && !x.v.trim()) || (x.k === 'num' && !Number(x.v)) || (x.k === 'date' && x.v === EMPTY_DATE) || (x.k === 'mdenum' && /\.(ПустаяСсылка|EmptyRef)(\(\))?$/i.test(x.text)); }
  arrayOf(items) { return this.born({ k: 'array', items, conds: items.map(() => null) }); }
  // An error of a method of the platform with its cause, as ИнформацияОбОшибке gives them.
  causedFail(outer, cause, node) {
    try { this.fail(outer + ': ' + cause, node); }
    catch (err) { err.errorInfo = { ...NO_ERROR_INFO, outer, cause }; throw err; }
  }
  contextFail(method, cause, node) { this.causedFail('Ошибка при вызове метода контекста (' + method + ')', cause, node); }

  /** mocks.emptyTables: a table of the configuration the data do not hold, taken as empty; null: it is asked. */
  // Перечисление.X as a table: the values of the descriptor, given by no mock.
  enumTable(key) {
    const m = /^перечислени[ея]\.([^.]+)$/i.exec(key);
    if (!m) return undefined;
    const memo = (this.enumTables ||= new Map());
    if (memo.has(key)) return memo.get(key);
    const at = (mdChildren(this.index.source, { k: 'md', path: ['Enums'] }) || []).find((x) => x.path[1].toLowerCase() === m[1].toLowerCase());
    const values = at && mdChildren(this.index.source, { k: 'md', path: ['Enums', at.path[1], 'ЗначенияПеречисления'] });
    const table = values ? { columns: ['Ссылка', 'Порядок'], rows: values.map((v, i) => new Map([['ссылка', { k: 'mdenum', text: 'Перечисления.' + at.path[1] + '.' + v.path[3] }], ['порядок', num(i)]])) } : undefined;
    memo.set(key, table);
    return table;
  }

  assumedTable(name) {
    const parts = String(name).split('.');
    if (!this.mocks.emptyTables || parts.length < 2 || !this.tableMeta(parts.slice(0, 2).join('.'))) return null;
    this.action('assumed', 'Таблица ' + name + ': нет в данных, считается пустой');
    return { columns: dbColumns(this, parts), rows: [] };
  }

  // Колонки of a result or of a temporary table: the names, and the types the values are of.
  columnsOf(columns, rows, tds = null) {
    const names = columns.map((c) => c.toLowerCase()), known = knownColumnTypes(names, rows, tds);
    return { ...this.newRec('КоллекцияКолонок'), ofQuery: true, shown: 'КоллекцияКолонокРезультатаЗапроса', vt: { ofResult: true, k: 'array', items: [], conds: [], valueTable: true, columns: new Map(names.map((c) => [c, ''])), columnNames: new Map(names.map((c, i) => [c, columns[i]])), columnTypes: known, typeUnknown: new Set(names.filter((c) => !known.has(c))), typeHas: new Map(names.map((c) => [c, valueTypes(rows, c)])) } };
  }

  documentShown(ref, given) {
    const parts = refSpelling(ref.text).split('.');
    if (parts[0] !== 'Документы' || parts.length !== 3) return null;
    if (dbOn(this)) return dbShown(this, ref, given || null, !!given);
    if (/^(ПустаяСсылка|EmptyRef)(\(\))?$/i.test(parts[2])) return '';
    return given ? this.documentText('Documents', parts[1], given.get('номер') || given.get('number'), given.get('дата') || given.get('date'), true) : null;
  }
  documentText(dir, name, number, date, given) {
    if (!number || !date || date.k !== 'date' || (number.k !== 'str' && number.k !== 'num')) return null;
    const xml = this.index.source.read('', dir + '/' + name + '.xml');
    return xml ? (ownText(xml, 'ObjectPresentation') || ownText(xml, 'Synonym') || name) + ' ' + (number.k === 'str' ? number.v.trimEnd() : String(number.v)) + ' от ' + (!given && this.strict && date.v === EMPTY_DATE ? '' : this.stringOf(date)) : null;
  }

  enumShown(v) {
    const x = v && v.k === 'lazy' ? (v.done ? v.value : null) : v;
    if (!x || x.k !== 'mdenum') return null;
    const parts = refSpelling(x.text).split('.');
    if (parts.length !== 3) return null;
    if (this.strict && !x.mock && emptyRef(x)) return '';
    if (parts[0] !== 'Перечисления' && dbOn(this)) return dbShown(this, x);
    if (parts[0] === 'Документы') return null;
    if (parts[0] !== 'Перечисления') return this.refShown(x, parts);
    // The empty value of an enumeration shows nothing.
    if (/^(ПустаяСсылка|EmptyRef)(\(\))?$/i.test(parts[2])) return '';
    return enumValueSynonym(this.index.source, parts[1], parts[2].replace(/\(\)$/, ''));
  }

  // A value of the form's data as the report gives it. One an event's handler
  // computed but the analysis could not (a query, an unanswered condition) is
  // reported as unknown: the value the field had no longer holds.
  reportedValue({ key, path, value }) {
    const text = this.enumShown(value) ?? displayValue(value);
    const raw = rawValue(value);
    if (text === null && raw === undefined && this.eventWrites && this.eventWrites.has(key)) {
      const v = value && value.k === 'lazy' && value.done ? value.value : value;
      // The data itself given back (Объект after a procedure took it by reference) is no new value.
      if (v && v.k === 'data' && String(v.path).toLowerCase() === String(path).toLowerCase()) return { path, text, raw };
      if (v && v.k === 'enum' && v.mock) return { path, text: null, raw: '<заполнено>' };
      if (!v || !['array', 'struct', 'rec'].includes(v.k)) return { path, text: '?', raw: UNKNOWN_VALUE, why: unknownWhy(v) };
    }
    return { path, text, raw };
  }

  // Texts the mock set shows in the fields of attributes the code did not assign.
  mockDisplayValues() {
    return this.mocks.display
      .filter((d) => !this.dataValues.has(mockKey(d.path)))
      .map((d) => ({ path: d.path, text: d.text, raw: d.text }));
  }

  dataValue(path) {
    const key = mockKey(path);
    if (this.dataValues.has(key)) {
      const { value, partial } = this.dataValues.get(key);
      // Written on one path only: the field shows the value, a condition does not count on it.
      return partial && value && (KNOWN.has(value.k) || value.k === 'enum' || value.k === 'mdenum') ? byCondition(unknown(path + ' (зависит от условия)')) : value;
    }
    if (EXTERNAL_DATA.test(path)) this.externalReads.set(key, path);
    if (/^объект\.[^.]+$/i.test(path)) this.dataReads.add(path);
    // A new object's reference is the empty one of the form's owner: ТипЗнч gives
    // ДокументСсылка.X, Пустая() Истина (a data set's "<пусто>" says the same).
    if (key === 'объект.ссылка' && this.isNewObject() && [undefined, '<пусто>', '<empty>'].includes(this.mocks.data.get(key))) {
      const owner = /^(\S+?)\.([^.]+)\.(Форма|Form)\./i.exec(this.formName);
      if (owner) return { k: 'mdenum', text: refSpelling(owner[1] + '.' + owner[2]) + '.ПустаяСсылка' };
    }
    // A form opened without values to fill has an empty structure of them.
    if (dbOn(this) && /^параметры\.(значениязаполнения|fillingvalues)$/.test(key) && !this.mocks.data.has(key)) return (this.emptyFilling ||= { k: 'struct', map: new Map() });
    // The key of a stored object's form is its reference; of a new one, the empty one.
    if (key === 'параметры.ключ' && !this.mocks.data.has(key) && (this.mocks.data.has('объект.ссылка') || this.isNewObject())) {
      const ref = this.dataValue('Объект.Ссылка');
      const owner = /^(\S+?)\.([^.]+)\.(Форма|Form)\./i.exec(this.formName);
      if (ref.k === 'mdenum') return ref;
      if (owner) return { k: 'mdenum', text: refSpelling(owner[1] + '.' + owner[2]) + '.ПустаяСсылка' };
    }
    if (this.mocks.data.has(key)) {
      let v = mockValue(this.mocks.data.get(key), this.typeOfPath(path));
      if (this.strict && key.startsWith('параметрысеанса.')) fixedDeep(v);
      // The object's own filled reference has the type of the form's owner.
      if (v.mock && v.k === 'enum' && key === 'объект.ссылка') {
        const owner = /^(\S+?)\.([^.]+)\.(Форма|Form)\./i.exec(this.formName);
        if (owner) v = { k: 'mdenum', text: refSpelling(owner[1] + '.' + owner[2]) + '.<заполнено>' };
      }
      // A collection (a tabular section) is one value the code changes in place.
      if (v.k === 'array') this.dataValues.set(key, { path, value: this.tabularRows(path, v) });
      return v;
    }
    if (this.options.unknownInputData) return { k: 'data', path, declaredTypes: this.declaredTypesOfPath(path) };
    // A declared parameter the data set does not pass is empty of its type.
    const param = /^параметры\.([^.]+)$/i.exec(path);
    if (param && (this.options.newObject || !this.mocks.empty) && this.model.parameterTypes && this.model.parameterTypes.has(param[1].toLowerCase()))
      return emptyOfType(this.model.parameterTypes.get(param[1].toLowerCase()));
    if (param && dbOn(this) && (this.model.parameters.has(param[1].toLowerCase()) || STD_PARAMS.has(param[1].toLowerCase()))) return UNDEF;
    // The interactive preview models a new object, and a data set describes
    // the object's data in full: what nobody filled is empty.
    if (this.options.newObject || this.mocks.data.size) {
      const attr = path.includes('.') ? null : this.model.attributes.get(key);
      if (attr && !attr.main && dbOn(this)) {
        const v = this.emptyAttribute(attr);
        if (v && v.formData && v.columns) this.columnKinds(path, v);
        if (v) { if (v.k === 'array' || v.k === 'struct') this.dataValues.set(key, { path, value: v }); return v; }
      }
      if (attr && !attr.main) return emptyOfType(attr.type);
      // The object's own attributes from its metadata: empty of their type;
      // a tabular section has no rows (also known from the form's table).
      const own = /^объект\.([^.]+)$/i.exec(path);
      if (own) {
        const meta = this.ownerMeta();
        const l = own[1].toLowerCase();
        const attr = meta && meta.attributes.find((a) => a.name.toLowerCase() === l);
        // A new object starts with the attribute's fill value of the metadata.
        if (attr) return attr.fill !== undefined && this.isNewObject() ? mockValue(attr.fill, attr.types.length === 1 ? attr.types[0] : null) : emptyOfType(attr.types[0]);
        if ((meta && meta.tabular.some((t) => t.name.toLowerCase() === l)) || (this.model.tables && this.model.tables.has(path.toLowerCase()))) {
          const rows = { k: 'array', items: [], conds: [], tabular: true, columns: this.tabularColumns(path) };
          if (dbOn(this) && rows.columns) this.columnKinds(path, rows);
          this.dataValues.set(key, { path, value: rows });
          return rows;
        }
        return EMPTY_REF;
      }
    }
    if (key === 'объект.ссылка') return { k: 'data', path, declaredTypes: this.declaredTypesOfPath(path) };
    return { k: 'data', path };
  }

  // The row of a table's collection an event runs on: the same value as in
  // the collection, so what the handler writes stays in the data.
  currentRow(n) {
    const index = this.currentRows.get(n.name.toLowerCase());
    const path = this.model.tablePaths && this.model.tablePaths.get(n.name.toLowerCase());
    if (index == null || !path) return null;
    const rows = this.force(this.dataValue(path));
    if (!rows || rows.k !== 'array') return null;
    while (rows.items.length <= index) { rows.items.push(this.born({ k: 'struct', map: new Map(), columns: rows.columns })); rows.conds.push(null); }
    if (rows.items[index].k !== 'struct') rows.items[index] = this.born({ k: 'struct', map: new Map(), columns: rows.columns });
    return rows.items[index];
  }

  // Rows of a collection at a path from a data set: the tabular section's rows.
  tabularRows(path, v) {
    v.tabular = true;
    v.columns = this.tabularColumns(path);
    if (dbOn(this) && v.columns) this.columnKinds(path, v);
    v.items.forEach((row, i) => { if (row.k === 'struct') { row.columns = v.columns; row.ofData = true; row.readAs = i + 1; } });
    return v;
  }

  // The one type a path's value has in the metadata (an attribute of the object
  // or of the form, as Form.xml writes it), else null.
  typeOfPath(path) {
    const own = /^объект\.([^.]+)$/i.exec(path);
    if (own) {
      const meta = this.ownerMeta();
      const a = meta && meta.attributes.find((x) => x.name.toLowerCase() === own[1].toLowerCase());
      return a && a.types.length === 1 ? a.types[0] : null;
    }
    if (!path.includes('.')) { const a = this.model.attributes.get(path.toLowerCase()); return a ? a.type || null : null; }
    return null;
  }

  // Declared types do not imply an actual value of unread form data.
  declaredTypesOfPath(path) {
    const parts = String(path).split('.');
    const root = this.model.attributes.get(parts[0].toLowerCase());
    if (parts.length === 1) return root ? resolveTypes(root.types || (root.type ? [root.type] : []), rel => {
      for (const owner of ['', ...this.index.source.extensions]) { const text = this.index.source.read(owner, rel); if (text) return text; }
      return null;
    }) : [];
    if (/^объект$/i.test(parts[0]) && parts.length === 2) {
      const attr = this.ownerMeta()?.attributes.find(a => a.name.toLowerCase() === parts[1].toLowerCase());
      if (attr) return attr.types;
    }
    // The main attribute's Ссылка is a reference of the form's owner (СправочникОбъект.X -> СправочникСсылка.X),
    // filled or not: ТипЗнч(Объект.Ссылка) is known without data.
    if (root && root.main && parts.length === 2 && /^(ссылка|ref)$/i.test(parts[1])) {
      const m = /^cfg:(\w+)Object\.(.+)$/.exec(root.type || '');
      if (m) return ['cfg:' + m[1] + 'Ref.' + m[2]];
    }
    return [];
  }

  // Columns of the object's tabular section at a path (Объект.Товары): name (lower) -> type.
  // The types and the names of the columns of a table the form holds, for queries over it and Колонки of what it unloads.
  columnKinds(path, v) {
    const l = String(path).toLowerCase(), meta = l.startsWith('объект.') && this.ownerMeta(), section = meta && meta.tabular.find((x) => x.name.toLowerCase() === l.slice(7));
    const names = new Map([['номерстроки', 'НомерСтроки'], ...((section && section.attributes) || []).map((a) => [a.name.toLowerCase(), a.name]), ...[...(this.model.addedColumns.get(l) || (this.model.attributes.get(l) || {}).columns || [])].map(([n]) => [n.toLowerCase(), n])]);
    v.columnNames = new Map([...v.columns.keys()].map((c) => [c, (v.columnNames && v.columnNames.get(c)) || names.get(c) || c]));
    const types = (v.columnTypes ||= new Map());
    for (const c of v.columns.keys()) {
      if (types.has(c)) continue;
      const field = section && section.attributes.find((a) => a.name.toLowerCase() === c), kinds = field ? null : this.model.columnKinds.get(l + '.' + c);
      const td = c === 'номерстроки' && section ? { k: 'typedesc', types: ['Число'], text: 'Число' } : field ? this.fieldTypes(field) : kinds ? this.fieldTypes({ types: kinds }) : null;
      if (td) types.set(c, td);
    }
  }

  tabularColumns(path) {
    const m = /^объект\.([^.]+)$/i.exec(path);
    const meta = m && this.ownerMeta();
    const t = meta && meta.tabular.find((x) => x.name.toLowerCase() === m[1].toLowerCase());
    if (!t && !m && dbOn(this)) { const own = this.model.attributes.get(String(path).toLowerCase()); return own && own.columns ? new Map([...own.columns].map(([n, type]) => [n.toLowerCase(), type])) : null; }
    // The form's data have the number of the row and the additional columns of the form as well.
    return t ? new Map([...(dbOn(this) ? [['номерстроки', 'xs:decimal']] : []), ...t.attributes.map((a) => [a.name.toLowerCase(), a.types[0]]), ...(dbOn(this) ? [...(this.model.addedColumns.get(String(path).toLowerCase()) || [])].map(([n, type]) => [n.toLowerCase(), type]) : [])]) : null;
  }

  // The tabular sections of an object just made: no rows yet, the columns of the metadata. An object an extension
  // adopts has columns its descriptor does not name, so without the configuration nothing is taken as known.
  newSections(rec, obj, type) {
    if (!this.strict || !/Объект$/.test(type) || !this.index.objectMeta) return;
    const dir = COLLECTIONS[String(obj.coll).toLowerCase()], own = dir && this.index.source.read('', dir + '/' + obj.name + '.xml');
    if (!own || /<ObjectBelonging>\s*Adopted/.test(own)) return;
    const meta = this.index.objectMeta(dir, obj.name);
    for (const t of (meta && meta.tabular) || []) rec.props.set(t.name.toLowerCase(), this.sectionOf(type.replace(/Объект$/, 'ТабличнаяЧасть') + '.' + obj.name + '.' + t.name, t.attributes));
  }

  // What bsl-db-objects.mjs makes its objects of.
  addRow(arr, cells) {
    const row = ownRow(arr, this.born({ k: 'struct', map: new Map(cells.map(([n, v]) => [n.toLowerCase(), { name: n, value: v }])), columns: arr.columns }));
    arr.items.push(row); arr.conds.push(this.entryCond(arr));
    return row;
  }
  emptyOf(type) { return emptyOfType(type); }
  emptyByTypes(td) { return adjustValue(td, UNDEF); }
  emptyStorage() { const r = this.newRec('ХранилищеЗначения', 'ХранилищеЗначения'); r.exactType = true; r.shown = 'ХранилищеЗначения'; r.stored = UNDEF; return r; }
  emptyStruct() { return this.hostSide().structOf([], false); }
  newId() { this.idsMade = (this.idsMade || 0) + 1; return needOwnId('00000000-0000-4000-8000-' + String(this.idsMade).padStart(12, '0')); }
  withSelf(module, self, f) { (this.selves ||= []).push({ module, self }); try { return f(); } finally { this.selves.pop(); } }
  // An attribute takes the value converted to its type.
  typedValue(db, l, value) {
    const meta = !db.record && this.index.objectMeta(db.dir, db.name), a = meta && meta.attributes.find((x) => x.name.toLowerCase() === l);
    // A manager is of no type an attribute may have: the default value is kept.
    if (a && a.types.length && value.k === 'manager') value = UNDEF;
    if (!a || !a.types.length || !KNOWN.has(value.k)) return value;
    const full = this.fieldTypes(a), td = { k: 'typedesc', types: full ? full.types : a.types.map((x) => SECTION_TYPES[x] || x), ...(a.quals ? { q: a.quals } : {}) };
    return adjustValue(td, value) || (value.k === 'undef' && a.types.length === 1 ? emptyOfType(a.types[0]) : value);
  }
  sectionOf(part, fields) {
    return this.born({ k: 'array', items: [], conds: [], tabular: true, part, columns: new Map(fields.map((a) => [a.name.toLowerCase(), a.types.length === 1 ? a.types[0] : ''])),
      columnNames: new Map(fields.map((a) => [a.name.toLowerCase(), a.name])), columnTypes: new Map(fields.map((a) => [a.name.toLowerCase(), this.fieldTypes(a)]).filter(([, td]) => td)) });
  }

  // The type description of an attribute by its descriptor; null: its types are not all known.
  fieldTypes(field) {
    const memo = (this.fieldTypesOf ||= new Map());
    if (memo.has(field)) return memo.get(field);
    let quals = field.quals;
    const types = (field.types || []).flatMap((t) => {
      const chart = /^cfg:Characteristic\.(.+)$/.exec(t);
      if (!chart) return [t];
      const td = mdProperty(this.index.source, { k: 'md', path: ['ChartsOfCharacteristicTypes', chart[1]] }, 'тип', false);
      if (td && td.q) quals = td.q;
      return td && !td.widthless ? td.types : [''];
    });
    const names = types.map((t) => (/^(cfg|xs|v8):/.test(t) || !t ? typeName(t) : t));
    const td = names.length && names.every(Boolean) ? { ...typeDescriptionOf({ types: [], quals }), types: names, text: names.join(', ') } : null;
    memo.set(field, td);
    return td;
  }

  // The number of a row in the tabular section of an object, null when it depends on a condition.
  lineNumber(row) { const i = row.owner.items.indexOf(row); return i < 0 || this.someUncertain(row.owner.conds) ? null : num(i + 1); }

  ownerMeta() {
    if (this.ownerMetaCache === undefined) this.ownerMetaCache = this.index.formOwnerMeta ? this.index.formOwnerMeta(this.formName) : null;
    return this.ownerMetaCache;
  }

  // A reference in a message is its presentation, not the identifier it is kept by.
  messageText(v) { return v && v.k === 'mdenum' ? this.stringOf(v) : displayValue(v) ?? (v ? this.stringOf(v) : null); }
  // The metadata of the object whose module runs; null — another module.
  ownMd() {
    const m = this.frame.objectCtx && this.frame.module && /^(\w+)[./]([^/.]+)/.exec(this.frame.module.name || '');
    return m ? { k: 'md', path: [m[1], m[2]] } : null;
  }

  objectAttribute(refText, name) { return objectAttribute(this.mocks, refText, name); }
  copyValue(v) { return cloneValue(v); }
  valuesEqual(a, b) { return equalValues(this.force(a), this.force(b)); }

  // The form's main attribute holding an object (Объект): ДанныеФормыСтруктура.
  isMainData(v) {
    const a = !String(v.path).includes('.') && this.model.attributes.get(String(v.path).toLowerCase());
    return !!(a && a.main && /^cfg:\w+Object\./.test(a.type || ''));
  }

  formMember(l, name) {
    if (FORM_SELF.has(l)) return this.formValue;
    if (l === 'элементы' || l === 'items') return this.itemsValue;
    if (l === 'команды' || l === 'commands') return this.commandsValue;
    if (l === 'параметры' || l === 'parameters') return this.paramsValue;
    if (l === 'условноеоформление' || l === 'conditionalappearance') return this.ca;
    if (l === 'имяформы' || l === 'formname') return str(this.formName);
    if (l === 'команднаяпанель' || l === 'commandbar') {
      const bar = this.model.root.children.find((c) => c.tag === 'AutoCommandBar');
      if (bar) { if (!bar.props) bar.props = new Map(); return { k: 'item', node: bar }; }
    }
    if (l === 'положениекоманднойпанели' || l === 'commandbarlocation') {
      const loc = { None: 'Нет', Top: 'Верх', Bottom: 'Низ', Auto: 'Авто' }[this.model.commandBarLocation || 'Auto'];
      if (loc) return { k: 'enum', text: 'ПоложениеКоманднойПанелиФормы.' + loc };
    }
    if ((l === 'толькопросмотр' || l === 'readonly') && dbOn(this) && !this.formAttrValues.has(l)) return FALSE;
    if (this.formAttrValues.has(l)) return this.formAttrValues.get(l);
    const a = this.model.attributes.get(l);
    if (!a) return null;
    const v = this.dataValue(a.name);
    // A value table attribute of a form being created: empty, with the columns
    // of Form.xml, unless the data set gives its rows; the code fills it.
    const emptyTable = a.columns && /ValueTable/i.test(a.type || '') && !(v && v.k === 'array');
    if (emptyTable) this.newObjectSensitive = true;
    if (this.options.newObject && emptyTable) {
      const table = { k: 'array', items: [], conds: [], tabular: true, valueTable: true, columns: new Map([...a.columns].map(([c, t]) => [c.toLowerCase(), t])),
        columnNames: new Map([...a.columns.keys()].map((c) => [c.toLowerCase(), c])) };
      this.setFormAttr(l, table);
      return table;
    }
    return v;
  }

  // A parameter of the session nobody has set: the platform calls УстановкаПараметровСеанса of the session module with its name.
  startSessionParameter(name, node) {
    const key = mockKey('ПараметрыСеанса.' + name), tried = (this.sessionTried ||= new Set());
    if (!dbOn(this) || this.cond.length || tried.has(key) || this.dataValues.has(key) || this.mocks.data.has(key)) return;
    if (this.needs) this.needs.name('session', name);
    tried.add(key);
    const module = this.index.sessionModule && this.index.sessionModule(), entry = module && (module.get('установкапараметровсеанса') || module.get('sessionparameterssetting'));
    if (entry) this.invokeEntry(module, entry, [{ value: { k: 'array', items: [str(name)], conds: [null] }, ref: null }], false, node);
  }

  // The Russian name of a property (kind: 'properties') or a method the code writes in English; '' — none, or the value has one
  // of that very name (a key of a structure, a column, an attribute of the configuration).
  russianName(obj, l, kind = 'properties') {
    const props = kind === 'properties';
    if (props) {
      if ((obj.map && obj.map.has(l)) || (obj.columns && obj.columns.has && obj.columns.has(l)) || (obj.props && obj.props.has(l))) return '';
      if (obj.k === 'item') return '';
      if (obj.k === 'md' && /^(стандартныереквизиты|standardattributes)$/i.test(String(obj.path.at(-1)))) return russianAttribute(l);
      // Выборка.Ref reads the column «Ссылка»; the row of an unloaded table has only the names of its columns (1C 8.3.27).
      if (obj.rows) { const ru = russianAttribute(l), has = (n) => (obj.columnList || []).some((c) => c.toLowerCase() === n); return ru && !has(l) && has(ru.toLowerCase()) ? ru : ''; }
      const at = obj.k === 'mdenum' ? refSpelling(obj.text).split('.').slice(0, 2).join('.') : obj.db ? obj.db.kind + '.' + obj.db.name : obj.owner && obj.owner.part ? ' ' : obj.k === 'data' && /^объект(\.|$)/i.test(obj.path) ? 'Объект' : '';
      if (at) {
        const ru = russianAttribute(l);
        if (!ru) return obj.db ? russianMember(obj.db.kind.toLowerCase() + 'объект', l, kind) : '';
        const meta = at === 'Объект' ? this.ownerMeta() : at === ' ' ? null : obj.db && obj.db.record ? { attributes: this.tableMeta(at) || [], tabular: [] } : this.objectMetaOf(at);
        if (meta && (meta.attributes.some((a) => a.name.toLowerCase() === l) || meta.tabular.some((t) => t.name.toLowerCase() === l))) return '';
        return obj.k === 'data' && (this.dataValues.has(mockKey(obj.path + '.' + l)) || this.mocks.data.has(mockKey(obj.path + '.' + l))) ? '' : ru;
      }
    }
    const type = argType(obj), ru = russianMember(type, l, kind);
    // A type not known, or a method the syntax helper leaves out. An object of XDTO has properties of any name.
    return ru || (['rec', 'array', 'md', 'typedesc', 'mdenum'].includes(obj.k) && !obj.rows && !obj.extraKinds && !obj.vt && !obj.set && (!props || (!obj.host && !platformEntry(type))) ? russianMemberOfAny(l, kind) : '');
  }
  // Errors name a member as the code does: «Поле объекта не обнаружено (Length)».
  saidAs(ru, name, work) {
    const was = this.saidName;
    this.saidName = [' (' + ru + ')', ' (' + name + ')'];
    try { return work(); } finally { this.saidName = was; }
  }
  objectMetaOf(name) {
    const [coll, own] = canonRef(name).split('.'), dir = COLLECTIONS[coll];
    try { return (dir && this.index.objectMeta && this.index.objectMeta(dir, String(name).split('.')[1] || own)) || null; } catch { return null; }
  }

  getMember(obj, name, l, node) {
    if (isEnglish(l)) { const ru = this.russianName(obj, l); if (ru && ru.toLowerCase() !== l) return this.saidAs(ru, name, () => this.getMember(obj, ru, ru.toLowerCase(), node)); }
    if (this.strict && (isPrimitive(obj) || (obj.hintEnum && !obj.mock))) this.fail('Значение не является значением объектного типа (' + name + ')', node);
    // A value of a system enumeration has nothing of its own.
    if (this.strict && plainEnum(obj)) this.fail('Значение не является значением объектного типа (' + name + ')', node);
    if (obj.extraKinds) return this.mapGet(obj, dbExtraKind(obj, name), node);
    if (obj.k === 'notify') {
      const k = NOTIFY_FIELDS[l];
      if (k) return k === 'proc' || k === 'onError' ? str(obj[k] || '') : obj[k] || UNDEF;
      if (this.strict) this.fail('Поле объекта не обнаружено (' + name + ')', node);
    }
    // An Обещание has no properties: the value is the one Ждать gives.
    if (obj.k === 'promise') { if (this.strict) this.fail('Поле объекта не обнаружено (' + name + ')', node); return unknown(this.text(node)); }
    switch (obj.k) {
      case 'form': return this.formMember(l, name) || { k: 'data', path: name };
      case 'items': return this.itemRef(name, node);
      case 'item': {
        const n = obj.node;
        if (n.props.has(l)) return n.props.get(l);
        if (l === 'родитель' || l === 'parent') return n.parent ? (n.parent.parent === null ? this.formValue : { k: 'item', node: n.parent }) : UNDEF;
        if (l === 'имя' || l === 'name') return str(n.name);
        if (l === 'текущиеданные' || l === 'currentdata') return this.currentRow(n) || { k: 'data', path: 'Элементы.' + n.name + '.ТекущиеДанные' };
        if ((l === 'текущаястрока' || l === 'currentrow') && this.currentRows.has(n.name.toLowerCase())) return num(this.currentRows.get(n.name.toLowerCase()));
        // The field's choice list: a value list the code fills.
        // openList: what other code (the form's creation, not run) put there is not known.
        if (l === 'списоквыбора' || l === 'choicelist') {
          if (n.choiceList) return n.choiceList;
          // What Form.xml gives the list stands in it before the code.
          const items = dbOn(this) ? choiceOfXml(n, 'ChoiceList').map((x) => ({ k: 'struct', listItem: true, map: new Map([['значение', { name: 'Значение', value: this.choiceItemValue(x.value) }], ['представление', { name: 'Представление', value: str(x.text) }], ['пометка', { name: 'Пометка', value: bool(x.mark) }], ['картинка', { name: 'Картинка', value: UNDEF }]]) })) : [];
          return (n.choiceList = { k: 'array', items, conds: items.map(() => null), valueList: true, ofItem: n, openList: !!this.options.openChoiceLists });
        }
        if (dbOn(this) && n.fromXml && /^(параметрывыбора|choiceparameters|связипараметроввыбора|choiceparameterlinks)$/.test(l)) {
          const links = /связ|links/.test(l), at = !links && !(n.choice && n.choice.ChoiceParameters) && /^объект\.([^.]+)(?:\.([^.]+))?$/i.exec(n.dataPath || ''), owner = at && /^(\S+?)\.([^.]+)\.(Форма|Form)\./i.exec(this.formName), coll = owner && FORM_KINDS[owner[1].toLowerCase()];
          // A field without parameters of its own has those of the attribute it shows.
          const shown = coll ? { choice: { ChoiceParameters: memberChoice(this.index.source, at[2] ? [coll, owner[2], 'ТабличныеЧасти', at[1], 'Реквизиты', at[2]] : [coll, owner[2], 'Реквизиты', at[1]]) } } : n;
          return this.choiceParameters(shown, links);
        }
        if (dbOn(this) && n.fromXml && (l === 'вид' || l === 'type') && itemKindOfTag(n.tag)) return { k: 'enum', text: itemKindOfTag(n.tag) };
        if (dbOn(this) && n.fromXml && (l === 'путькданным' || l === 'datapath')) return str(n.dataPath || '');
        // A button of a standard command names no command of the form.
        if (dbOn(this) && n.fromXml && n.tag === 'Button' && (l === 'имякоманды' || l === 'commandname')) return str((/^Form\.Command\.(.+)$/.exec(n.commandName || '') || [])[1] || '');
        if (l === 'подчиненныеэлементы' || l === 'childitems') {
          const children = n.children.filter((c) => !ITEM_OWN_PARTS.test(c.tag || ''));
          return { k: 'array', items: children.map((c) => ({ k: 'item', node: c })), conds: children.map(() => null), childrenOf: n };
        }
        // The item's own command bar and context menu: the code adds buttons there.
        const own = { команднаяпанель: 'AutoCommandBar', commandbar: 'AutoCommandBar', контекстноеменю: 'ContextMenu', contextmenu: 'ContextMenu', расширеннаяподсказка: 'ExtendedTooltip', extendedtooltip: 'ExtendedTooltip' }[l];
        if (own) {
          const bar = n.children.find((c) => c.tag === own);
          if (bar) { if (!bar.props) bar.props = new Map(); return { k: 'item', node: bar }; }
          // Every item of the platform has its tooltip, one made by the code too.
          if (own === 'ExtendedTooltip' && dbOn(this) && !n.missing && !/Tooltip$|Form$/.test(n.tag || '')) {
            const part = { name: n.name + 'РасширеннаяПодсказка', tag: own, type: 'ДекорацияФормы', parent: n, children: [], fromXml: false, created: true, cond: [], props: new Map() };
            n.children.push(part);
            return { k: 'item', node: part };
          }
        }
        // Not set by the code yet: the value of Form.xml, else the platform's default.
        const state = ITEM_STATE_PROPS[l];
        if (state && !n.missing) return bool(n.state && n.state[state] !== undefined ? n.state[state] : state !== 'ReadOnly');
        // The other properties as Form.xml gives them, or the platform's default.
        const given = dbOn(this) && !n.missing ? itemPropOfXml(this.model.body, n, l) : null;
        if (given) {
          const x = given.value.rec ? this.itemLook(given) : given.value;
          if (x) return x;
        }
        return unknown('Элементы.' + n.name + '.' + name);
      }
      case 'formattr':
        if (l === 'имя' || l === 'name') return obj.name != null && !obj.nameCond ? str(obj.name) : unknown(this.text(node));
        if (l === 'путь' || l === 'path') return str(obj.path);
        if (l === 'заголовок' || l === 'title') return str(obj.title);
        if (l === 'типзначения' || l === 'valuetype') return obj.valueType || unknown(this.text(node));
        return unknown(this.text(node));
      case 'params': return this.model.parameters.has(l) || STD_PARAMS.has(l) ? this.dataValue('Параметры.' + name) : unknown('Параметры.' + name);
      case 'sessionparams': this.startSessionParameter(name, node); return this.dataValue('ПараметрыСеанса.' + name);
      case 'data': {
        // The form reads the records of the document with it.
        if (dbOn(this) && /^объект$/i.test(obj.path) && (l === 'движения' || l === 'registerrecords')) {
          if (!this.formMoves) {
            const ref = this.dataValue('Объект.Ссылка'), rec = ref.k === 'mdenum' && !ref.mock ? dbGetObject(this, ref) : null, moves = rec && rec.k === 'rec' ? this.getMember(rec, name, l, node) : null;
            if (moves && moves.k === 'rec') {
              dbReadMoves(this, moves, true); this.formMoves = moves;
              // The columns the form adds to the records: empty cells of their type.
              for (const [path, columns] of this.model.addedColumns) {
                const of = /^объект\.(?:движения|registerrecords)\.([^.]+)$/.exec(path), set = of ? this.getMember(moves, of[1], of[1], node) : null;
                if (!set || set.k !== 'array') continue;
                for (const [n, type] of columns) { const c = n.toLowerCase(); if (!set.columns) set.columns = new Map(); set.columns.set(c, type); if (set.columnNames) set.columnNames.set(c, n); for (const row of set.items) row.map.set(c, { name: n, value: this.typedDefault(type) || emptyOfType(type) }); }
              }
            }
          }
          if (this.formMoves) return this.formMoves;
        }
        // A dynamic list as Form.xml describes it, until the code sets another query.
        const list = dbOn(this) && !obj.path.includes('.') && (this.model.attributes.get(obj.path.toLowerCase()) || {}).list;
        if (list && !this.dataValues.has(mockKey(obj.path + '.' + name))) {
          if (l === 'текстзапроса' || l === 'querytext') return str(formXmlText(list.QueryText || ''));
          if (l === 'произвольныйзапрос' || l === 'customquery') return bool(list.ManualQuery === 'true');
        }
        // Its parameters: those of its query, not set until the code sets them.
        if (list && (l === 'параметры' || l === 'parameters')) {
          const key = obj.path.toLowerCase(), held = (this.listParams ||= new Map());
          if (!held.has(key)) {
            const h = this.hostSide(), settings = dcsNew(h, 'настройкикомпоновкиданных', []), params = settings && this.force(this.getMember(settings, 'ПараметрыДанных', 'параметрыданных', node));
            if (params && params.host) {
              const names = new Map([...formXmlText(list.QueryText || '').matchAll(/&([\p{L}_][\p{L}\d_]*)/gu)].map((m) => [m[1].toLowerCase(), m[1]]));
              for (const n of names.values()) params.host.method(h, params, 'установитьзначениепараметра', [str(n), UNDEF]);
              const items = this.force(this.getMember(params, 'Элементы', 'элементы', node));
              if (items.k === 'array') for (const x of items.items) this.setMember(x, 'Использование', 'использование', FALSE, node);
            }
            held.set(key, params || null);
          }
          if (held.get(key)) return held.get(key);
        }
        return this.dataValue(obj.path + '.' + name);
      }
      case 'struct': {
        // A row of a value tree: its rows and its parent.
        if (obj.owner && obj.owner.treeRows) {
          if (l === 'строки' || l === 'rows') return treeChildren(obj);
          if (l === 'родитель' || l === 'parent') return obj.owner.parentRow || UNDEF;
        }
        const f = obj.map.get(l);
        if (f) return this.structField(obj, f, node);
        if (obj.owner && obj.owner.part && !obj.owner.set && (l === 'номерстроки' || l === 'linenumber')) return this.lineNumber(obj) || unknown(this.text(node));
        // A row of a tabular section: a column nobody filled is empty of its type.
        if (obj.columns && obj.columns.has(l)) return emptyOfType(obj.columns.get(l));
        if (obj.columns && obj.columns.has(ANY_COLUMN)) return unknown(this.text(node));
        // A row the data set describes (a dynamic list too): a field it leaves out is empty.
        if (obj.ofData) return EMPTY_REF;
        // A schema of a template: only its data sets, their names and queries are read from it.
        if (obj.dcsTemplate) return unknown(this.text(node));
        // A property of a filter item nobody set: Неопределено.
        if (obj.dcsType) return UNDEF;
        if (obj.listItem && (l === 'картинка' || l === 'picture')) return unknown(this.text(node));
        if (this.strict && !obj.open) this.fail('Поле объекта не обнаружено (' + name + ')', node);
        return unknown(this.text(node));
      }
      case 'array':
        if (obj.set) { const r = dbSetMember(this, obj, l); if (r !== undefined) return r; }
        if (obj.valueTable && (l === 'колонки' || l === 'columns')) return { ...this.newRec('КоллекцияКолонок'), vt: obj, shown: 'КоллекцияКолонокТаблицыЗначений' };
        if (obj.valueList && !obj.ofItem && this.strict) {
          if (l === 'типзначения' || l === 'valuetype') return (obj.listProps && obj.listProps.get('типзначения')) || typeDescription([]);
          if (l === 'доступныезначения' || l === 'availablevalues') return (obj.listProps && obj.listProps.get('доступныезначения')) || UNDEF;
        }
        if (obj.valueTable && !obj.tabularOf && (l === 'индексы' || l === 'indexes') && this.strict) return this.tableIndexes(obj);
        // НаборыДанных.Имя: the data set of that name.
        if (obj.dcsSets) return this.dcsSetNamed(obj, name) || unknown(this.text(node));
        // ПодчиненныеЭлементы.Имя: the item's child of that name.
        if (obj.childrenOf) {
          const child = obj.childrenOf.children.find((c) => c.name.toLowerCase() === l);
          // One the code added (Элементы.Добавить) may be missing from the model.
          return child ? { k: 'item', node: child } : unknown(this.text(node));
        }
        if (obj.treeRows && (l === 'родитель' || l === 'parent')) return obj.parentRow || UNDEF;
        if (this.strict && (!obj.tabular || (obj.valueTable && !obj.part && !obj.set && !/^(индексы|indexes)$/.test(l))) && !obj.ofItem && !obj.dcsItems && !obj.queryParams && !obj.treeRows) this.fail('Поле объекта не обнаружено (' + name + ')', node);
        return unknown(this.text(node));
      case 'mdcoll':
        if (!this.hasMetadata(obj.name, name)) this.fail('Поле объекта не обнаружено (' + name + ')', node);
        return { k: 'manager', coll: obj.name, name };
      case 'manager':
        if (this.strict && /^(перечисления|enums)$/i.test(obj.coll) && this.index.source) {
          if (this.enumHas(obj.name, l) === false) this.fail('Поле объекта не обнаружено (' + name + ')', node);
        }
        if (/^(перечисления|enums)$/i.test(obj.coll)) return { k: 'mdenum', text: obj.coll + '.' + obj.name + '.' + name };
        // A predefined item: Справочники.Валюты.Рубль.
        if (/^(справочники|catalogs|планывидовхарактеристик|chartsofcharacteristictypes|планысчетов|chartsofaccounts|планывидоврасчета|chartsofcalculationtypes)$/i.test(obj.coll))
          return { k: 'mdenum', text: obj.coll + '.' + obj.name + '.' + name };
        return unknown(this.text(node));
      case 'global': {
        // Символы.ПС and the other characters are strings.
        if (/^(символы|chars)$/i.test(obj.name) && CHARS[l] !== undefined) return str(CHARS[l]);
        return { k: 'enum', text: russianEnum(obj.name, name) };
      }
      case 'undef':
        // An attribute of an empty reference is empty.
        if (obj.empty) return EMPTY_REF;
        // Inside Попытка the error of Неопределено.Поле goes to Исключение.
        if (this.tryDepth && !obj.mock) throw new BslException('Поле объекта не обнаружено (' + name + ')');
        return unknown(this.text(node));
      case 'typedesc': return typeQualifiers(obj, l) || unknown(this.text(node));
      case 'mdenum': {
        // An attribute of a referenced object the data set describes.
        const v = objectAttribute(this.mocks, obj.text, name) || (dbOn(this) && obj.k === 'mdenum' ? dbReference(this, obj, l) : null);
        if (!v && this.strict && dbOn(this)) dbFieldAsk(this, obj, l);
        return v || unknown(this.text(node));
      }
      case 'rec': {
        if (obj.qs) { const r = qsMember(this.qsEnv(node), obj, l); if (r !== undefined) return r === null ? unknown(this.text(node)) : r; }
        if (obj.db) { const r = dbMember(this, obj, l, name); if (r !== undefined) return r; }
        // The temporary tables of a manager the queries over the mock's tables made.
        if ((l === 'таблицы' || l === 'tables') && this.mocks.tables && /^(МенеджерВременныхТаблиц|TempTablesManager)$/i.test(obj.type || '')) return dbTempTables(this, obj);
        // The parameters of a query as the structure they are.
        if (this.strict && obj.params && !obj.host && (l === 'параметры' || l === 'parameters') && /^(Запрос|Query)$/i.test(obj.type)) return obj.params.struct || this.hostSide().structOf([...obj.params].map(([k, v]) => [str(k), v]), false);
        if (obj.host) {
          const r = hostGet(this.hostSide(), obj, l, node);
          if (r && r.k === 'unknown' && this.strict && !r.hint) return hinted(r, argType(obj), l, 'properties');
          if (r !== undefined) return r || (this.strict ? hinted(unknown(this.text(node)), argType(obj), l, 'properties') : unknown(this.text(node)));
          if (obj.host.closed && this.strict && !obj.props.has(l)) this.fail('Поле объекта не обнаружено (' + name + ')', node);
          // A property the model has not: what the platform keeps in it is not known.
          if (!obj.props.has(l)) return this.strict ? hinted(unknown(this.text(node)), argType(obj), l, 'properties') : unknown(this.text(node));
        }
        // A field of the current row of a query's selection.
        if (obj.rows) {
          const row = obj.rows[obj.pos];
          if (row && row.has(l)) return row.get(l);
          // Before the first Следующий() and after the last one the fields are Неопределено.
          if (!row && this.strict && (obj.columnList || []).some((c) => c.toLowerCase() === l)) return UNDEF;
          return unknown(this.text(node));
        }
        // A field of a selection known by its columns: a value not known, of the column's type.
        if (obj.queryColumns && obj.type === 'ВыборкаИзРезультатаЗапроса') {
          const c = obj.queryColumns.find((x) => x.name.toLowerCase() === l);
          if (c) return { ...unknown(this.text(node)), td: c.td };
        }
        // ЗаписьJSON, ЗаписьXML and the parameters of writing.
        if (/^(запись|параметрызаписи)(json|xml)$|^(json|xml)writer(settings)?$/i.test(obj.type || '')) {
          const r = obj.jsonFmt && /параметры|settings/i.test(obj.type) || obj.xmlParams ? markupSettings(obj, l) : markupProperty({ settings: (type, state) => Object.assign(this.newRec(type, this.text(node)), { exactType: true, shown: type }, state) }, obj, l);
          if (r !== undefined) return r || unknown(this.text(node));
        }
        if (this.strict && /^(текстовыйдокумент|textdocument)$/i.test(obj.type || '')) { const r = textDocProperty(this.hostSide(), obj, l); if (r !== undefined) return r; }
        // ЧтениеJSON read by steps: the current token.
        if (/^(чтениеjson|jsonreader)$/i.test(obj.type || '')) {
          const r = jsonReadProperty(obj, l);
          if (r && r.k === 'error') this.fail(r.text, node);
          if (r !== undefined) return r || unknown(this.text(node));
        }
        if (obj.resultColumns && obj.type === 'РезультатЗапроса' && (l === 'колонки' || l === 'columns')) {
          return this.columnsOf(obj.resultColumns, obj.result, obj.columnTds);
        }
        if (obj.type === 'КоллекцияКолонок' && obj.vt && obj.vt.columns.has(l)) return this.columnRec(obj.vt, l);
        if (obj.isTree) {
          if (l === 'строки' || l === 'rows') return obj.treeTop;
          if (l === 'колонки' || l === 'columns') return { ...this.newRec('КоллекцияКолонок'), vt: obj.holder, ofTree: true, shown: 'КоллекцияКолонокДереваЗначений' };
        }
        if (obj.buffer) {
          if (l === 'размер' || l === 'size') return num(obj.bytes.length);
          if (l === 'толькочтение' || l === 'readonly') return bool(!!obj.readOnly);
          if (l === 'порядокбайтов' || l === 'byteorder') return { k: 'enum', text: 'ПорядокБайтов.' + (obj.bigEndian ? 'BigEndian' : 'LittleEndian') };
        }
        if (obj.props.has(l)) return obj.props.get(l);
        if (this.strict && obj.type === 'КлючИЗначение') this.fail('Поле объекта не обнаружено (' + name + ')', node);
        if (this.strict) {
          if (obj.type === 'КоллекцияКолонок' && obj.vt && !obj.vt.columns.has(ANY_COLUMN)) this.fail('Поле объекта не обнаружено (' + name + ')', node);
          const own = obj.hint ? '' : argType(obj), entry = own && platformEntry(own);
          if (entry && !entry.properties.has(l) && !entry.entry.coll) this.fail('Поле объекта не обнаружено (' + name + ')', node);
        }
        if (this.strict && /^(Запрос|Query)$/i.test(obj.type) && (l === 'текст' || l === 'text')) return str('');
        if (this.strict && obj.hintEnum && !obj.mock) this.fail('Значение не является значением объектного типа (' + name + ')', node);
        const shaped = this.strict ? this.shapedMember(obj, name, l, node) : null;
        if (shaped) return shaped;
        const child = this.newRec(obj.type + '.' + name);
        // Not a value the code gave: a run asks for it when it is the result.
        child.notComputed = this.text(node);
        if (this.strict) hinted(child, argType(obj), l, 'properties');
        obj.props.set(l, child);
        (obj.names ||= new Map()).set(l, name);
        return child;
      }
      case 'command':
        if (dbOn(this) && !obj.node.props.has(l)) {
          if (l === 'имя' || l === 'name') return str(obj.node.name);
          const own = (l === 'действие' || l === 'action') && this.model.handlers.find((x) => x.command && x.command.toLowerCase() === obj.node.name.toLowerCase());
          if (own) return str(own.handler || '');
          const given = itemPropOfXml(this.model.body, this.model.commandsAt.get(obj.node.name.toLowerCase()) || { tag: 'Command' }, l), x = given && (given.value.rec ? this.itemLook(given) : given.value);
          if (x) return x;
        }
        return obj.node.props.get(l) || unknown('Команды.' + obj.node.name + '.' + name);
      case 'unknown': return this.strict && obj.hint ? hinted(unknown(obj.text + '.' + name), obj.hint, l, 'properties') : unknown(obj.text + '.' + name);
      case 'md': {
        if (this.strict && obj.path.length === 2 && obj.path[0] === 'ExchangePlans' && (l === 'состав' || l === 'content')) return dbPlanContent(this, obj.path[1]);
        if (this.strict && obj.path.length === 2 && obj.path[0] === 'FunctionalOptions' && (l === 'состав' || l === 'content')) return dbOptionContent(this, obj.path[1]);
        // What a criterion looks through: attributes of objects and of their tabular sections.
        if (this.strict && obj.path.length === 2 && obj.path[0] === 'FilterCriteria' && (l === 'состав' || l === 'content')) { const items = filterCriterionContent(this.index.source, obj.path[1]); if (items) return mdValueList(this, 'criterion|' + obj.path[1].toLowerCase(), items); }
        if (this.strict && (obj.path.length === 4 || obj.path.length === 6) && (l === 'параметрывыбора' || l === 'choiceparameters')) return this.choiceParameters({ choice: { ChoiceParameters: memberChoice(this.index.source, obj.path) } }, false);
        const v = mdProperty(this.index.source, obj, l, false, name);
        if (this.strict && this.index.source) {
          const all = [1, 3, 5].includes(obj.path.length) && mdChildren(this.index.source, obj);
          if (all && !all.some((m) => String(m.path[m.path.length - 1]).toLowerCase() === l)) this.fail('Поле объекта не обнаружено (' + name + ')', node);
          const conf = !obj.path.length && !v && platformEntry('объектметаданныхконфигурация');
          if (conf && !conf.properties.has(l)) this.fail('Поле объекта не обнаружено (' + name + ')', node);
        }
        return v || unknown(this.text(node));
      }
      default: return unknown(this.text(node));
    }
  }

  getIndex(obj, key, node) {
    if (obj.k === 'rec' && obj.type === 'КоллекцияКолонок' && obj.vt && key.k === 'str' && !obj.vt.columns.has(ANY_COLUMN)) {
      if (obj.vt.columns.has(key.v.toLowerCase())) return this.columnRec(obj.vt, key.v.toLowerCase());
      if (this.strict) this.fail('Поле объекта не обнаружено (' + key.v + ')', node);
    }
    if (this.strict && obj.k === 'rec' && obj.type === 'КоллекцияКолонок' && obj.vt && key.k === 'num' && !obj.vt.columns.has(ANY_COLUMN)) {
      const c = [...obj.vt.columns.keys()][Math.floor(key.v)];
      if (c === undefined) this.fail('Индекс находится за границами массива', node);
      return this.columnRec(obj.vt, c);
    }
    if (obj.k === 'rec' && obj.type === 'КоллекцияКолонок' && obj.vt && key.k === 'num') {
      const all = !obj.vt.columns.has(ANY_COLUMN) && columnItems(obj.vt);
      return (all && all[Math.trunc(key.v)]) || unknown(this.text(node));
    }
    // Метаданные.Документы[0], Метаданные.Документы.X.Реквизиты[1].
    if (obj.k === 'md' && key.k === 'num') { const all = mdChildren(this.index.source, obj); if (this.strict && all && (key.v < 0 || Math.floor(key.v) >= all.length)) this.fail('Индекс находится за границами массива', node); return (all && all[Math.floor(key.v)]) || unknown(this.text(node)); }
    if (obj.k === 'rec' && obj.qs && key.k === 'num') {
      const all = qsItems(this.qsEnv(node), obj);
      if (all) {
        const i = Math.trunc(key.v);
        if (i >= 0 && i < all.length) return all[i];
        if (this.strict) this.fail('Индекс находится за границами диапазона', node);
        return unknown(this.text(node));
      }
    }
    if (obj.k === 'rec' && obj.host && key.k === 'num') {
      if (this.strict && obj.host.noIndex) this.fail('Получение элемента по индексу для значения не определено', node);
      const all = hostItems(this.hostSide(), obj);
      if (all) {
        const i = Math.floor(key.v);
        if (i >= 0 && i < all.length) return all[i];
        if (this.strict) this.fail(obj.host.outOfRange || 'Индекс находится за границами диапазона', node);
      }
      return unknown(this.text(node));
    }
    if (obj.k === 'struct' && obj.isMap) return this.mapGet(obj, key, node);
    if (key.k === 'str') {
      if (obj.k === 'items') return this.itemRef(key.v, node);
      if (obj.k === 'global') return { k: 'enum', text: russianEnum(obj.name, key.v) };
      if (obj.k === 'commands') return this.commandRef(key.v);
      if (obj.k === 'struct') {
        const f = obj.map.get(this.keyOf(obj, key));
        if (f) return this.structField(obj, f, node);
        // As Строка.Имя: a column of a row, a field of the data set's row, a key the analysis does not know.
        if (obj.columns || obj.ofData || obj.dcsType) return this.getMember(obj, key.v, key.v.toLowerCase(), node);
        if (this.strict && !obj.open) this.fail('Поле объекта не обнаружено (' + key.v + ')', node);
        return obj.open ? unknown(this.text(node)) : UNDEF;
      }
      if (obj.k === 'mdcoll') return this.getMember(obj, key.v, key.v.toLowerCase(), node);
      if (obj.k === 'md') return this.getMember(obj, key.v, key.v.toLowerCase(), node);
      if (obj.k === 'form' || obj.k === 'data' || obj.k === 'rec' || obj.k === 'item' || ((obj.k === 'sessionparams' || obj.k === 'params') && dbOn(this))) return this.getMember(obj, key.v, key.v.toLowerCase(), node);
      if (obj.k === 'array' && (obj.dcsSets || obj.childrenOf)) return this.getMember(obj, key.v, key.v.toLowerCase(), node);
    }
    if (this.strict && obj.k === 'struct' && !obj.isMap && obj.owner && (obj.owner.valueTable || obj.owner.treeRows) && !obj.owner.part && !obj.owner.set && key.k === 'num' && obj.columns && !obj.columns.has(ANY_COLUMN)) {
      const c = [...obj.columns.keys()][Math.floor(key.v)];
      if (!c) this.fail('Индекс находится за границами массива', node);
      return this.getMember(obj, c, c, node);
    }
    if (this.strict && obj.k === 'array' && !obj.openList && isPrimitive(key) && key.k !== 'num' && key.k !== 'str') this.fail('Получение элемента по индексу для значения не определено', node);
    if (key.k === 'num' && obj.k === 'array') {
      // An index is rounded down (М[1.5] is М[1], М[-0.3] is out of the array; 1C).
      const i = Math.floor(key.v);
      if (obj.openList && (i < 0 || i >= obj.items.length)) return unknown(this.text(node));
      if (this.strict && (i < 0 || i >= obj.items.length) && !obj.conds.some(Boolean)) this.fail('Индекс находится за границами массива', node);
      return obj.items[i] || UNDEF;
    }
    if (this.strict && key.k === 'str' && obj.k === 'array' && (!obj.tabular || (obj.valueTable && !obj.part && !obj.set && !/^(колонки|индексы|columns|indexes)$/i.test(key.v))) && !obj.ofItem && !obj.dcsItems && !obj.treeRows && !obj.queryParams) {
      this.fail('Поле объекта не обнаружено (' + key.v + ')', node);
    }
    // Перечисления.X[Имя], Справочники.X[ИмяПредопределенного]; Ссылка["Реквизит"].
    if (key.k === 'str' && (obj.k === 'manager' || (obj.k === 'mdenum' && this.strict))) return this.getMember(obj, key.v, key.v.toLowerCase(), node);
    // A byte of БуферДвоичныхДанных.
    if (key.k === 'num' && obj.k === 'rec' && obj.buffer && Number.isInteger(key.v)) {
      if (key.v >= 0 && key.v < obj.bytes.length) return num(obj.bytes[key.v]);
      this.fail('Индекс находится за границами массива', node);
    }
    if (this.strict && (isPrimitive(obj) || (obj.k === 'struct' && !obj.isMap && key.k !== 'str' && key.k !== 'unknown' && key.k !== 'lazy'))) this.fail('Получение элемента по индексу для значения не определено', node);
    return unknown(this.text(node));
  }

  itemRef(name, node) {
    const l = String(name).toLowerCase();
    let n = this.model.items.get(l);
    if (!n) {
      n = { name, tag: null, type: null, parent: null, children: [], fromXml: false, missing: true, props: this.bornBox(new Map()) };
      this.model.items.set(l, n);
      this.note('unknown item', name + ' (' + this.text(node) + ')');
    }
    if (!n.props) n.props = new Map();
    return { k: 'item', node: n };
  }

  commandRef(name) {
    const l = name.toLowerCase();
    let c = this.createdCommands.get(l);
    if (!c) { c = { name, props: this.bornBox(new Map()), fromXml: this.model.commands.has(l) }; this.createdCommands.set(l, c); }
    return { k: 'command', node: c };
  }

  // A comparison or a logical expression the analysis does not know, answered as
  // a condition (Есть = Объект.Количество > 1, then Если Есть): its value is the answer.
  answeredValue(node, v) {
    if (!this.mocks.conditions.size || !v || (v.k !== 'unknown' && !(v.k === 'lazy' && v.done && v.value && v.value.k === 'unknown'))) return v;
    if (!isCondExpr(node)) return v;
    const key = mockKey(this.text(node));
    const m = this.mocks.conditions.get(key);
    if (typeof m !== 'boolean') return v;
    this.usedAnswers.add(key);
    return bool(m);
  }

  unary(node) {
    const v = this.force(this.eval(node.e));
    if (node.op === 'not') {
      if (v.k === 'bool') return bool(!v.v);
      if (v.k === 'num') return bool(v.v === 0);
      if (v.k === 'str' && strBool(v.v) !== null) return bool(!strBool(v.v));
      if (this.strict && isPrimitive(v)) this.fail('Преобразование значения к типу Булево не может быть выполнено', node);
      return unknown(this.text(node));
    }
    if (v.k === 'num') return node.op === '-' ? decNeg(v) : v;
    return unknown(this.text(node));
  }

  binary(node) {
    const op = node.op;
    if (op === 'and' || op === 'or') {
      const ta = this.decide(node.l);
      if (op === 'and' && ta === false) return FALSE;
      if (op === 'or' && ta === true) return TRUE;
      const right = () => { const b = this.force(this.eval(node.r)); const tb = this.truth(b, node); return tb === null ? b : bool(tb); };
      if (ta !== null) return right();
      const key = this.lastCondKey || this.text(node.l);
      return this.forkValue(node.l, key, op === 'and' ? right : () => TRUE, op === 'and' ? () => FALSE : right, this.text(node));
    }
    let a = this.eval(node.l);
    let b = this.eval(node.r);
    if (op === '=' || op === '<>') {
      a = this.force(a);
      b = this.force(b);
      // An Обещание compared with a value (ВопросАсинх(...) = КодВозвратаДиалога.Да)
      // is never equal to it: 1C raises nothing, the code is wrong.
      if ((a.k === 'promise') !== (b.k === 'promise')) {
        this.warn('Обещание сравнивается со значением: нет Ждать', node);
        return bool(op === '<>');
      }
      // The form's object is a structure of data, never a primitive value.
      const mainData = (v, w) => v.k === 'data' && this.isMainData(v) && KNOWN.has(w.k);
      // Strict: a primitive value is no enumeration value and no type.
      const otherKind = (v, w) => this.strict && isPrimitive(v) && ['enum', 'mdenum', 'type', 'typedesc'].includes(w.k);
      const eq = mainData(a, b) || mainData(b, a) || otherKind(a, b) || otherKind(b, a) ? false : equalValues(a, b);
      if (eq === null) return unknown(this.text(node));
      return bool(op === '=' ? eq : !eq);
    }
    a = this.force(a);
    b = this.force(b);
    // Numbers are decimal (bsl-builtins.mjs): a division by zero fails as in 1C.
    if (a.k === 'num' && b.k === 'num') {
      switch (op) {
        case '+': case '-': case '*': case '/': case '%': {
          const r = decOp(op, a, b);
          if (!r) this.fail('Деление на 0', node);
          return r;
        }
        case '<': return bool(decCompare(a, b) < 0);
        case '>': return bool(decCompare(a, b) > 0);
        case '<=': return bool(decCompare(a, b) <= 0);
        case '>=': return bool(decCompare(a, b) >= 0);
      }
    }
    // Dates: seconds are added and subtracted, two dates give the seconds between them.
    if (a.k === 'date' && b.k === 'num' && (op === '+' || op === '-')) return date(secondsDate(dateSeconds(a.v) + (op === '+' ? b.v : -b.v)));
    if (a.k === 'num' && b.k === 'date' && op === '+') return date(secondsDate(dateSeconds(b.v) + a.v));
    if (a.k === 'date' && b.k === 'date') {
      if (op === '-') return num(dateSeconds(a.v) - dateSeconds(b.v));
      if (['<', '>', '<=', '>='].includes(op)) return bool(op === '<' ? a.v < b.v : op === '>' ? a.v > b.v : op === '<=' ? a.v <= b.v : a.v >= b.v);
    }
    if (op === '+' && a.k === 'str' && b.k === 'rec' && b.qsText != null) return str(a.v + b.qsText);
    if (op === '+' && this.strict && a.k === 'str' && ((b.k === 'array' && b.valueList && !b.ofItem) || (b.k === 'struct' && b.listItem))) { const t = this.stringOf(b); if (t != null) return str(a.v + t); }
    if (op === '+' && a.k === 'str' && ((b.k === 'rec' && (b.host || b.uuid || b.shown != null || b.shownBy || b.db)) || (b.k === 'enum' && b.field != null) || (b.k === 'typedesc' && this.stringOf(b) != null) || sysEnumText(b) != null)) return str(a.v + this.stringOf(b));
    if (op === '+' && a.k === 'str' && b.k === 'mdenum' && !b.mock) { const t = this.enumShown(b); if (t != null) return str(a.v + t); }
    if (op === '+' && a.k === 'str' && (KNOWN.has(b.k) || b.k === 'type' || (b.k === 'array' && !b.valueList) || b.k === 'manager' || b.k === 'mdcoll' || (b.k === 'md' && (/^(Коллекция|ОбъектМетаданныхКонфигурация)/.test(valueTypeName(b) || '') || (this.strict && this.stringOf(b) != null))) || (b.k === 'struct' && !b.dcsType && !b.ofData))) { const t = b.k === 'array' || b.k === 'manager' || b.k === 'mdcoll' || b.k === 'md' || b.owner ? this.stringOf(b) : null; return str(a.v + (t == null ? plain(b) : t)); }
    if (this.strict && (a.formatted != null || b.formatted != null)) {
      if (op === '+' && a.k === 'str') return str(a.v + b.formatted);
      if (a.formatted != null && ['+', '-', '*', '/', '%'].includes(op)) this.fail('Преобразование значения к типу Число не может быть выполнено', node);
      if (['<', '>', '<=', '>='].includes(op) && (isPrimitive(a) || isPrimitive(b) || (a.formatted != null && b.formatted != null))) this.fail('Операции сравнения на больше-меньше допустимы только для значений совпадающих примитивных типов (Булево, Число, Строка, Дата)', node);
    }
    // Conversions of 1C: Булево is 1 or 0; a string in a sum after a number,
    // and in - * / %, is a number («5» - 1 = 4, 1 + «2» = 3); a date plus a
    // string adds its seconds.
    if (this.strict && ['+', '-', '*', '/', '%'].includes(op) && (isCollection(a) || (isCollection(b) && !(op === '+' && a.k === 'str')))) {
      this.fail('Преобразование значения к типу Число не может быть выполнено', node);
    }
    if (['+', '-', '*', '/', '%'].includes(op) && (isPrimitive(a) || a.k === 'date') && isPrimitive(b)) {
      const x = a.k === 'date' ? a : numberOf(a), y = numberOf(b);
      if (x === false || y === false) {
        if (this.strict) this.fail('Преобразование значения к типу Число не может быть выполнено', node);
      } else if (x && y && x.k === 'num') {
        const r = decOp(op, x, y);
        if (!r) this.fail('Деление на 0', node);
        return r;
      } else if (x && y && x.k === 'date' && (op === '+' || op === '-')) {
        return date(secondsDate(dateSeconds(x.v) + (op === '+' ? y.v : -y.v)));
      }
    }
    // Булево is 1 or 0 here too, beside a number as well (Ложь > 0; checked in 1C 8.3.27).
    if (['<', '>', '<=', '>='].includes(op) && ((a.k === 'bool' && b.k === 'bool') || (this.strict && ((a.k === 'bool' && b.k === 'num') || (a.k === 'num' && b.k === 'bool'))))) {
      const c = +a.v - +b.v;
      return bool(op === '<' ? c < 0 : op === '>' ? c > 0 : op === '<=' ? c <= 0 : c >= 0);
    }
    if (['<', '>', '<=', '>='].includes(op) && this.strict && (isPrimitive(a) || a.k === 'date') && (isPrimitive(b) || b.k === 'date') && a.k !== b.k) {
      this.fail('Операции сравнения на больше-меньше допустимы только для значений совпадающих примитивных типов (Булево, Число, Строка, Дата)', node);
    }
    if (this.probe && ['+', '-', '*', '/', '%', '<', '>', '<=', '>='].includes(op)) {
      const kindBy = (w) => (op === '+' && w.k === 'str' ? 'text' : w.k === 'date' ? 'date' : w.k === 'num' || (op !== '+' && !['<', '>', '<=', '>='].includes(op)) ? 'num' : 'any');
      this.askValue(node.l, a, kindBy(b));
      this.askValue(node.r, b, kindBy(a));
    }
    if (a.k === 'str' && b.k === 'str' && ['<', '>', '<=', '>='].includes(op)) {
      const r = compareStrings(a.v, b.v);
      return bool(op === '<' ? r < 0 : op === '>' ? r > 0 : op === '<=' ? r <= 0 : r >= 0);
    }
    return unknown(this.text(node));
  }

  argList(argNodes) {
    return argNodes.map((a) => {
      if (!a) return { value: null, ref: null };
      if (a.given) return a.given;
      const value = this.eval(a);
      let ref = null;
      if (a.t === 'id') {
        const frame = this.frame;
        // Written back where an assignment would write: a local, a module
        // variable, a form attribute; a name nothing declared becomes a local.
        ref = (v) => {
          if (v === undefined) return;
          if (frame.vars.has(a.lname)) frame.vars.set(a.lname, v);
          else if (frame.src && this.moduleVarNames(frame.src).has(a.lname)) this.moduleVar(frame, a.lname, v);
          else if (frame.formCtx && this.model.attributes.has(a.lname)) this.setFormAttr(a.lname, v);
          else if (value && value.k === 'global') frame.vars.set(a.lname, v);
        };
      } else if (a.t === 'member' || a.t === 'index') {
        // A property or an element given to a parameter by reference
        // (Процедура(Объект.Реквизит), (М[0]), (Т[0].Колонка)) takes what the
        // callee assigned to it (checked in 1C); one left as it was is not written.
        ref = (v) => {
          if (v === undefined || v === value || (value && sameValue(this.force(v), this.force(value)))) return;
          this.assign(a, v, a);
        };
      }
      return { value, ref };
    });
  }

  evalCall(node) {
    const given = this.answered(node);
    if (given) return given;
    if (this.mocks.calls.size) {
      const key = mockKey(this.text(node));
      if (this.mocks.calls.has(key)) return mockValue(this.mocks.calls.get(key));
    }
    const v = this.evalCallInner(errorManagerCall(node, this.frame) || node);
    if (isUnknownValue(v) && this.frame) {
      for (const a of node.args) {
        const cur = a && a.t === 'id' ? this.frame.vars.get(a.lname) : null;
        if (cur && cur.k === 'struct') cur.open = true;
      }
    }
    // A call of the form's own code whose result stays unknown: the data set's
    // calls can give it (a query, a function of a library that is not analysed).
    // So can those of the method a probe (evaluateAt) runs.
    const asks = this.frame && this.frame.module && (this.frame.module.kind === 'form' || (this.probe && this.frame.method === this.probe.method));
    if (v && v.k === 'unknown' && asks && this.mockableCall(node)) {
      const text = this.text(node);
      if (text.length < 160 && !/^(Элементы|Items)\./.test(text)) this.unknownCalls.set(text, (this.unknownCalls.get(text) || 0) + 1);
      if (this.relevant) this.relNote('values', text);
    }
    return v;
  }

  // A call a data set can answer: a procedure of the form, of a common module
  // or of a manager (not a built-in function or a method of a value).
  mockableCall(node) {
    const c = node.callee;
    if (c.t === 'id') return !!(this.formModule && this.formModule.get(c.lname));
    if (c.t === 'member' && c.obj.t === 'id') return this.index.isCommonModule(c.obj.lname);
    if (c.t === 'member' && c.obj.t === 'member' && c.obj.obj.t === 'id') return !!COLLECTIONS[c.obj.obj.lname];
    return false;
  }

  evalCallInner(node) {
    const callee = node.callee;
    if (callee.t === 'id') {
      const l = callee.lname;
      const frame = this.frame;
      if (l === 'продолжитьвызов' || l === 'proceedwithcall') {
        if (!frame.continueCall) return UNDEF;
        const args = this.argList(node.args);
        this.proceeding = true;
        try { return frame.continueCall(args); } finally { this.proceeding = false; }
      }
      const entry = frame.module && frame.module.get(l);
      if (entry && (entry.base || entry.ext || entry.change || entry.instead.length)) {
        const args = this.argList(node.args);
        const fact = this.sessionFact(frame.module, l, args);
        if (fact !== undefined) return fact;
        if (frame.formCtx || frame.module.kind !== 'form') return this.invokeEntry(frame.module, entry, args, frame.formCtx, node);
      }
      if (frame.self && dbOwnMethod(l, frame.self)) return this.callMethod(frame.self, callee.name, l, node);
      if (frame.formCtx) {
        const fm = this.formMethod(l, node);
        if (fm !== undefined) return fm;
      }
      if (this.unresolved('m', l)) {
        const module = this.globalModuleOf(l);
        if (module) return this.callExternal(module, l, node.args, this.argList(node.args), node);
      }
      // The manager module calls the methods of its manager by their own names: СоздатьЭлемент(), ПустаяСсылка().
      const own = OWN_MANAGER.has(l) && frame.module && frame.module.kind === 'manager' && /^(\w+)\.([^/.]+)$/.exec(frame.module.name || '');
      const coll = own && Object.keys(COLLECTIONS).find((c) => COLLECTIONS[c] === own[1]);
      if (coll) return this.callMethod({ k: 'manager', coll, name: own[2] }, callee.name, l, node);
      const client = this.onClient() ? this.answered(node) || clientCall(this, null, '', l, node) : undefined;
      if (client && client.again) node = client.again; else if (client) return client;
      const r = this.builtin(l, node);
      if (r && r.k === 'unknown' && this.unresolved('m', l)) this.loseGiven(node, callee.name);
      return r;
    }
    if (callee.t === 'member') {
      const obj = this.force(this.eval(callee.obj));
      // A value table attribute of the form not known yet takes the loaded rows.
      if ((callee.lname === 'загрузить' || callee.lname === 'load') && obj.k !== 'array') {
        const attr = this.valueTableAttr(callee.obj, obj);
        const from = attr && node.args[0] ? this.force(this.eval(node.args[0])) : null;
        if (from && from.k === 'array' && from.valueTable) {
          const rows = { k: 'array', items: [], conds: [], tabular: true, valueTable: true, columns: new Map() };
          // The attribute takes the table as a whole, as an assignment does: its rows carry no conditions.
          loadRows(rows, from, null);
          this.setFormAttr(attr.name.toLowerCase(), rows);
          return UNDEF;
        }
      }
      const r = this.callMethod(obj, callee.name, callee.lname, node);
      // A module the dump does not have, a method its module does not: the code there is not run.
      if (r && r.k === 'unknown' && (obj.k === 'global' ? this.unresolved('p', obj.name.toLowerCase()) : obj.k === 'module' && this.unresolved('p', obj.name.toLowerCase()) && !this.moduleHas(obj.name, callee.lname))) {
        this.loseGiven(node, obj.name + '.' + callee.name);
        return r;
      }
      // An object with a state given to a method not followed (ФабрикаXDTO.ЗаписатьXML(Запись, …)): its state is not known.
      if (r && r.k === 'unknown' && ['global', 'unknown', 'lazy', 'rec', 'data'].includes(obj.k) && node.args.length) this.loseState(node.args);
      // A method of an object the analysis does not know (a form, a data
      // processor) may assign a variable given to it by reference. The methods
      // of the platform's collections and of Запрос (Добавить, Вставить,
      // УстановитьПараметр) assign none: taken for them whatever the object.
      if ((obj.k === 'unknown' || obj.k === 'lazy') && this.frame && !KEEPS_ARGS.has(callee.lname)) {
        for (const a of node.args) {
          const cur = a && a.t === 'id' ? this.frame.vars.get(a.lname) : null;
          if (cur && KNOWN.has(cur.k)) this.frame.vars.set(a.lname, unknown(a.name + ' (' + callee.name + ')'));
        }
      }
      // A method of a platform object ...Асинх (ДиалогВыбораФайла.ВыбратьАсинх,
      // Файл.СуществуетАсинх) returns an Обещание of what the environment gives;
      // a method of the configuration's code is Асинх by its own declaration.
      if (ASYNC_NAME.test(callee.lname) && !['module', 'manager', 'form', 'promise'].includes(obj.k) && !(r && r.k === 'promise')) return promise(r);
      return r;
    }
    return unknown(this.text(node));
  }

  // A name of code (not of the platform) where a value is computed; the platform's names are in the catalog.
  unresolved(kind, l) {
    if (!this.options.computing && !this.options.checking) return false;
    const catalog = globalThis.BslPlatformCatalog;
    if (!catalog) return false;
    const names = catalog.knownNames ||= { m: new Set(), p: new Set() };
    if (!names.m.size) for (const k of ['m', 'p']) for (const [ru, x] of Object.entries(catalog.g[k])) { names[k].add(ru); names[k].add(String(x[1]).toLowerCase()); }
    return !names[kind].has(l);
  }
  // The global common module with an exported method of that name.
  globalModuleOf(l) {
    const index = this.index;
    if (!index.commonModuleNames || !index.commonModuleFlags) return null;
    index.globalModules ||= [...index.commonModuleNames.keys()].filter((name) => { const f = index.commonModuleFlags(name); return f && f.global; });
    for (const name of index.globalModules) {
      const module = index.commonModule(name), entry = module && module.get(l);
      if (entry && [entry.base, entry.ext, entry.change].some((m) => m && m.exported)) return module;
    }
    return null;
  }
  moduleHas(name, l) { return [this.index.commonModule(name, 'client'), this.index.commonModule(name)].some((m) => m && m.get(l)); }
  // Code not run may change everything given to it: the variables and what they hold. The result says it was not run.
  loseGiven(node, what) {
    for (const a of node.args) {
      if (!a || !['id', 'member', 'index'].includes(a.t)) continue;
      const v = this.force(this.eval(a));
      if (!v || !(KNOWN.has(v.k) || v.k === 'array' || v.k === 'struct' || v.k === 'rec')) continue;
      if (a.t === 'id' && !this.frame.vars.has(a.lname) && !(this.frame.src && this.moduleVarNames(this.frame.src).has(a.lname))) continue;
      if (v.k === 'array' && !v.fixed) { v.openList = true; v.conds = v.items.map(() => ['после вызова ' + what]); } else if (v.k === 'struct' && !v.fixed) v.open = true;
      this.assign(a, unknown(this.text(a) + ' (' + what + ')'), a);
    }
    if (this.options.full) (this.lostCalls ||= new Set()).add(this.text(node));
  }

  loseState(argNodes) {
    for (const a of argNodes) {
      const v = a && a.t === 'id' && this.frame ? this.frame.vars.get(a.lname) : null;
      const x = v && v.k === 'lazy' && v.done ? v.value : v;
      if (!x || x.k !== 'rec') continue;
      if (x.xmlOut != null) x.xmlOut = null;
      if (x.jsonOut != null) x.jsonOut = null;
      if (x.state && !x.domNode) for (const k of [...x.state.keys()]) this.jset(x.state, k, unknown(x.type), 'host');
    }
  }

  formMethod(l, node) {
    if (WRITE_METHODS.has(l)) this.action('write', this.text(node), node);
    else if (l === 'закрыть' || l === 'close' || l === 'оповеститьовыборе' || l === 'notifychoice') {
      this.action('close', this.text(node), node);
      // The window closes with its result (ОповеститьОВыборе: the choice); the
      // host gives it to the continuation of the form that opened this one.
      const value = node.args[0] ? this.force(this.eval(node.args[0])) : UNDEF;
      if (!this.closing) this.closing = { result: windowRaw(value) ?? null, choice: l === 'оповеститьовыборе' || l === 'notifychoice', cond: this.cond.length > 0, src: this.srcHere(node) };
      return UNDEF;
    }
    if (l === 'изменитьреквизиты' || l === 'changeattributes') {
      const args = node.args.map((a) => (a ? this.force(this.eval(a)) : UNDEF));
      this.changeAttributes(args[0], args[1], node);
      return UNDEF;
    }
    // The form's own event handler set by the code.
    if (l === 'установитьдействие' || l === 'setaction') {
      const args = node.args.map((a) => (a ? this.force(this.eval(a)) : UNDEF));
      if (args[0] && args[0].k === 'str' && args[1] && args[1].k === 'str') {
        (this.formActions ||= new Map()).set(args[0].v.toLowerCase(), args[1].v);
        this.emit({ op: 'setFormProp', prop: 'Действие ' + args[0].v, value: JSON.stringify(args[1].v) }, node);
      }
      return UNDEF;
    }
    // A value table or tree kept in a form attribute and read back.
    if (l === 'значениевреквизитформы' || l === 'valuetoformattribute') {
      const args = node.args.map((a) => (a ? this.force(this.eval(a)) : UNDEF));
      // The form holds a collection of its own, not the table given.
      if (args[1] && args[1].k === 'str') this.formAttrValues.set(args[1].v.toLowerCase(), dbOn(this) && args[0].k === 'array' && args[0].valueTable ? Object.assign(this.copyValue(args[0]), { formData: true }) : args[0]);
      return UNDEF;
    }
    if (l === 'реквизитформывзначение' || l === 'formattributetovalue') {
      const a = node.args[0] ? this.force(this.eval(node.args[0])) : UNDEF;
      let v = a.k === 'str' ? this.formAttrValues.get(a.v.toLowerCase()) : null;
      if (!v && dbOn(this) && a.k === 'str' && !/^объект$/i.test(a.v) && this.model.attributes.has(a.v.toLowerCase())) { const held = this.formMember(a.v.toLowerCase(), a.v); if (held && held.k !== 'data' && held.k !== 'unknown') v = held; }
      if (v && v.formData) { v = this.copyValue(v); delete v.formData; }
      if (v) return v;
      if (dbOn(this) && a.k === 'str' && /^объект$/i.test(a.v)) {
        // The object of the base with what the form holds.
        const ref = this.dataValue('Объект.Ссылка'), rec = ref.k === 'mdenum' && !ref.mock ? dbGetObject(this, ref) : null;
        if (rec && rec.k === 'rec') { for (const [key, x] of this.dataValues) if (/^объект\.[^.]+$/.test(key) && x.value && x.value.k !== 'array' && !x.partial && key !== 'объект.ссылка') this.setMember(rec, key.slice(7), key.slice(7), x.value, node); return rec; }
      }
      if (this.options.unknownInputData && a.k === 'str' && /^объект$/i.test(a.v) && this.ownerMeta()) {
        const meta = this.ownerMeta(), props = new Map();
        for (const attr of meta.attributes) props.set(attr.name.toLowerCase(), this.dataValue(a.v + '.' + attr.name));
        const titles = { Documents: 'ДокументОбъект', Catalogs: 'СправочникОбъект', BusinessProcesses: 'БизнесПроцессОбъект', Tasks: 'ЗадачаОбъект' };
        // Conversion yields a separate object. Writes to it must not mutate form data.
        const rec = this.newRec((titles[meta.kind] || meta.kind + 'Object') + '.' + meta.name);
        rec.props = props; rec.exactType = true;
        return rec;
      }
      if (this.options.unknownInputData && a.k === 'str' && this.model.attributes.has(a.v.toLowerCase())) return this.dataValue(a.v);
      // The object itself is not known, its type is the attribute's.
      const declared = a.k === 'str' && this.model.attributes.get(a.v.toLowerCase());
      return declared && /^cfg:\w+Object\./.test(declared.type || '') ? { ...unknown(this.text(node)), declaredTypes: [declared.type] } : unknown(this.text(node));
    }
    // ПолучитьРеквизиты(Путь): the columns of a table the code itself added.
    if (l === 'получитьреквизиты' || l === 'getattributes') {
      const at = node.args[0] ? this.force(this.eval(node.args[0])) : UNDEF;
      // The columns of a table of the form, the attributes of the object or the columns of its section.
      if (dbOn(this) && at.k === 'str' && at.v.trim()) {
        const path = at.v.trim().toLowerCase(), held = this.model.attributes.get(path), meta = this.ownerMeta(), names = [];
        const section = path.startsWith('объект.') && meta && meta.tabular.find((t) => t.name.toLowerCase() === path.slice(7));
        if (section) names.push('НомерСтроки', ...section.attributes.filter((a) => !a.standard).map((a) => a.name), ...(this.model.addedColumns.get(path) || new Map()).keys());
        else if (held && held.main && meta) names.push(...meta.attributes.map((a) => a.name), ...meta.tabular.map((t) => t.name));
        else if (held && held.columns) names.push(...held.columns.keys());
        else if (held) { const v = this.formMember(path, held.name); if (v && v.k === 'array' && v.columns) names.push(...[...v.columns.keys()].map((c) => (v.columnNames && v.columnNames.get(c)) || c)); }
        else this.fail('Несоответствие типов (параметр номер \'1\')', node);
        return { k: 'array', items: names.map((name) => ({ k: 'formattr', name, path: at.v.trim(), title: '', typeText: '', valueType: null })), conds: names.map(() => null) };
      }
      if (dbOn(this) && (at.k === 'undef' || (at.k === 'str' && !at.v.trim()))) {
        const added = [...(this.addedAttributes || new Map())].filter(([n, x]) => !x.removed && !this.model.attributes.has(n)).map(([n, x]) => x.name || n);
        const items = [...this.model.attributes.values(), ...added.map((name) => ({ name }))].map((a) => ({ k: 'formattr', name: a.name, path: '', title: '', typeText: '', valueType: a.types || a.type ? { k: 'typedesc', types: (a.types || [a.type]).map((t) => (/DynamicList$/.test(t) ? 'ДинамическийСписок' : /ValueListType$/.test(t) ? 'СписокЗначений' : /ValueTable$/.test(t) ? 'ТаблицаЗначений' : /ValueTree$/.test(t) ? 'ДеревоЗначений' : /FormattedString$/.test(t) ? 'ФорматированнаяСтрока' : typeName(t) || t)) } : null }));
        return { k: 'array', items, conds: items.map(() => null) };
      }
      const own = at.k === 'str' && this.addedAttributes && this.addedAttributes.get(at.v.toLowerCase());
      if (!own || own.removed) return unknown(this.text(node));
      return { k: 'array', items: own.items.slice(), conds: own.conds.slice() };
    }
    // Форма.ПодключитьОбработчикОжидания(...) of a library given the form (ПодключаемыеКомандыКлиент).
    if (l === 'подключитьобработчикожидания' || l === 'attachidlehandler' || l === 'отключитьобработчикожидания' || l === 'detachidlehandler') {
      const name = node.args[0] ? this.force(this.eval(node.args[0])) : UNDEF;
      if (name.k === 'str') { if (/^(подключить|attach)/.test(l)) this.attachIdle(name.v); else this.detachIdle(name.v); }
      return UNDEF;
    }
    return undefined;
  }

  // An idle handler runs once: after the event that attached it, as 1C runs it
  // when the event is over (ПриОткрытии's НачатьОбновлениеКоманд sees the data
  // every creation handler left), or at once outside an event.
  attachIdle(name) {
    const l = name && name.toLowerCase();
    if (!l || !this.formModule || !this.formModule.get(l) || this.idleRun.has(l)) return;
    this.idleRun.add(l);
    this.note('assumption', 'обработчик ожидания ' + name + ' выполнен один раз');
    if (this.idleQueue) this.idleQueue.push(name);
    else this.invokeFormMethod(name, []);
  }

  detachIdle(name) {
    const l = name && name.toLowerCase();
    const i = l && this.idleQueue ? this.idleQueue.findIndex((x) => x.toLowerCase() === l) : -1;
    if (i < 0) return;
    this.idleQueue.splice(i, 1);
    this.idleRun.delete(l);
  }

  // The idle handlers the event attached; an exception there does not undo the event.
  runIdle() {
    const queue = this.idleQueue || [];
    this.idleQueue = null;
    for (const name of queue) {
      try { this.invokeFormMethod(name, []); } catch (err) {
        if (err instanceof BudgetExceeded) throw err;
        this.note(err instanceof BslException ? 'исключение' : 'error', 'обработчик ожидания ' + name + ': ' + String(err && err.message || err));
      }
    }
  }

  // ИзменитьРеквизиты: a column added to a table of the form or to a section of the object.
  addColumn(a, kinds) {
    const path = a.path.toLowerCase(), type = kinds && kinds.length === 1 ? kinds[0] : '', own = this.model.attributes.get(path), kept = this.dataValues.get(path);
    if (own) (own.columns ||= new Map()).set(a.name, type);
    else { if (!this.model.addedColumns.has(path)) this.model.addedColumns.set(path, new Map()); this.model.addedColumns.get(path).set(a.name, type); }
    const v = kept && kept.value || this.formAttrValues.get(path);
    if (v && v.k === 'array' && v.valueTable && !v.columns) { v.columns = new Map(); v.columnNames = new Map(); }
    if (v && v.k === 'array' && v.columns && !v.columns.has(a.name.toLowerCase())) { v.columns.set(a.name.toLowerCase(), type); if (v.columnNames) v.columnNames.set(a.name.toLowerCase(), a.name); }
  }

  changeAttributes(added, removed, node) {
    if (added && added.k === 'array') {
      added.items.forEach((x, i) => {
        const a = this.force(x);
        if (!a || a.k !== 'formattr' || (added.conds[i] && !this.feasible(added.conds[i]))) return;
        const saved = this.cond.length;
        for (const c of added.conds[i] || []) if (!this.cond.includes(c)) this.cond.push(c);
        if (a.nameCond && !this.cond.includes(a.nameCond)) this.cond.push(a.nameCond);
        this.emit({ op: 'addAttribute', name: a.name, type: a.typeText, path: a.path, title: a.title }, node);
        setLength(this.cond, saved);
        const owner = a.path ? null : this.model.attributes;
        const kinds = a.valueType && a.valueType.types;
        if (owner) owner.set(a.name.toLowerCase(), { name: a.name, main: false, dynamic: true, ...(kinds ? { types: kinds, quals: a.valueType.q } : {}) });
        else if (dbOn(this)) this.addColumn(a, kinds);
        const tables = (this.addedAttributes ||= new Map());
        if (!a.path) tables.set(String(a.name).toLowerCase(), { items: [], conds: [] });
        const table = a.path && tables.get(a.path.toLowerCase());
        const under = [...(added.conds[i] || []), ...(a.nameCond ? [a.nameCond] : [])];
        if (table) { table.items.push(a); table.conds.push(under.length ? under : null); }
      });
    } else if (added && added.k !== 'undef') this.note('unresolved', 'ИзменитьРеквизиты: ' + this.text(node));
    if (removed && removed.k === 'array') for (const r of removed.items) {
      const name = this.force(r);
      const table = this.addedAttributes && this.addedAttributes.get(String(name.k === 'str' ? name.v : '').split('.')[0].toLowerCase());
      if (table) table.removed = true;
      this.emit({ op: 'removeAttribute', name: show(name) }, node);
    }
  }

  // A procedure (not a function) of a common module, of a manager or of a platform object the analysis knows exactly.
  isProcedureOf(obj, l) {
    const module = obj.k === 'module' ? this.index.commonModule(obj.name) : obj.k === 'manager' ? this.index.managerModule(obj.coll, obj.name) : null;
    if (module) {
      const entry = module.get(l);
      const method = entry && (entry.base || entry.ext || entry.change);
      return !!method && !method.isFunc && !method.isAsync;
    }
    if (obj.fixed || obj.mock || obj.open) return false;
    // A tabular section, the items of a form, the columns or the rows of a tree are no Массив; a data object is no Структура.
    if (obj.k === 'array' && !obj.valueTable && !obj.treeRows && (obj.tabular || obj.ofItem || obj.dcsItems || obj.tree || obj.parentRow || obj.columns)) return false;
    if (obj.k === 'struct' && (obj.ofData || obj.columns)) return false;
    const procedures = OBJECT_PROCEDURES.get(valueTypeName(obj));
    return (!!procedures && procedures.has(l)) || platformProcedure(argType(obj), l) === true;
  }

  // The arguments of a method against what it takes (bsl-arg-types.mjs): the first of a wrong kind raises. Gives the call
  // with the arguments computed, or as it is when the method takes anything.
  checkedCall(obj, l, node) {
    if (!node.args || isPrimitive(obj)) return node;
    const type = argType(obj), entry = type && platformEntry(type);
    if (entry) {
      // The method is there, and takes as many.
      const m = entry.methods.get(l), given = node.args.length;
      const wrong = (type.includes('компоновк') || obj.hint || obj.k === 'global') && !m ? '' : !m ? 'Метод объекта не обнаружен (' + node.callee.name + ')' : m[4] >= 0 && given > m[4] ? 'Слишком много фактических параметров' : (given < m[3] && !type.includes('компоновк')) || (m && given < platformLeast(type, m[0].toLowerCase())) ? 'Недостаточно фактических параметров' : '';
      if (wrong) { this.argList(node.args); this.fail(wrong, node); }
    }
    let refusals = type && node.args.length ? argRefusals(type, l) : null;
    // The place is looked at before the method: its value is computed once.
    if (!refusals && entry && entry.entry.coll && INDEXED.test(l) && node.args.length) refusals = [];
    if (!refusals) return node;
    const list = this.argList(node.args);
    for (const a of list) if (a.value) a.value = this.force(a.value);
    const at = refusedArg(refusals, list.map((a) => a.value), l);
    if (at > 1) this.placeRefusal(obj, type, l, list.map((a) => a.value), node);
    if (at) this.fail("Несоответствие типов (параметр номер '" + at + "')", node);
    list.forEach((a, i) => { if (a.value && refusals[i]) a.value = argConverted(refusals[i], a.value); });
    return { ...node, args: node.args.map((a, i) => (a ? { ...a, given: list[i] } : a)) };
  }

  // The reading methods of a collection nothing was put in, as 1C answers them (bsl-shapes.mjs); null — not known.
  emptyCollection(rec, l, args, node) {
    const type = argType(rec), entry = type && platformEntry(type), m = entry && entry.methods.get(l), own = m ? m[0].toLowerCase() : l;
    if (!/^(количество|получить|найти)$/.test(own)) return null;
    const x = args[0], code = shapeOf(type, own + '()');
    if (code === undefined || (own !== 'количество' && (!x || (own === 'получить' ? x.k !== 'num' : x.k !== 'str' || !x.v)))) return null;
    return code[0] === '!' ? this.fail(code.slice(1), node) : code === 'u' ? UNDEF : code === 'n0' ? num(0) : null;
  }

  // A property nothing here follows, as 1C gives it in a new object (bsl-shapes.mjs): its value while the code has called
  // nothing that changes the object (fresh.on, shared with the objects it is made of), its type always; null — not known.
  shapedMember(obj, name, l, node) {
    const type = argType(obj), entry = type && platformEntry(type), p = entry && entry.properties.get(l);
    const code = type ? shapeOf(type, p ? p[0].toLowerCase() : l) : undefined;
    if (code === undefined) return null;
    const root = obj.fresh, rest = code.slice(1);
    if (code === '!r') this.fail('Поле объекта недоступно для чтения (' + name + ')', node);
    if (code[0] === 'o') {
      const made = hostChild(this.hostSide(), rest);
      if (made) { obj.props.set(l, made); (obj.names ||= new Map()).set(l, name); return made; }
      const child = this.newRec(rest, this.text(node));
      child.exactType = true;
      child.shown = (TYPE_SHOWN[rest] && TYPE_SHOWN[rest][1]) || rest;
      if (root) child.fresh = root;
      if (!root || !root.on) child.notComputed = this.text(node);
      obj.props.set(l, child);
      (obj.names ||= new Map()).set(l, name);
      return child;
    }
    if (!root || !root.on) return null;
    switch (code[0]) {
      case '!': return this.fail(rest, node);
      case 'u': return UNDEF;
      case 'z': return { k: 'null' };
      case 'n': return num(Number(rest));
      case 's': return str(rest);
      case 'b': return bool(rest === '1');
      case 'e': return { k: 'enum', text: rest };
      case 'd': return date('00010101000000');
      default: return null;
    }
  }

  // What 1C looks at before the types of the parameters after the first: the name of a new column, the place in a buffer, the column asked for.
  placeRefusal(obj, type, l, values, node) {
    if (type === 'буфердвоичныхданных' && values[0] && values[0].k === 'num' && obj.bytes && /^(получитьсрез|getslice|прочитать|read|записать|write)/.test(l)) {
      const whole = /целое|int/.test(l), size = whole ? Number(/\d+$/.exec(l)[0]) / 8 : 0;
      if (values[0].v < 0 || (whole && values[0].v + size > obj.bytes.length)) this.fail('Значение индекса выходит за границы диапазона', node);
    }
    if (/^коллекцияколонок(таблицы|дерева)значений$/.test(type)) {
      const i = /^(добавить|add)$/.test(l) ? 0 : /^(вставить|insert)$/.test(l) ? 1 : -1, x = values[i];
      if (x && isPrimitive(x) && x.k !== 'undef' && !isIdentifier(x.k === 'str' ? x.v.trim() : (this.stringOf(x) ?? 'А'))) this.fail('Неверное имя колонки', node);
      if (/^(сдвинуть|move)$/.test(l) && values[0] && values[0].k === 'str') this.oneColumn({ columns: (obj.vt || obj.of || obj).columns }, values[0], node);
    }
  }

  callMethod(obj, name, l, node) {
    if (isEnglish(l)) { const ru = this.russianName(obj, l, 'methods'); if (ru) l = ru.toLowerCase(); }
    if (this.strict) node = this.checkedCall(obj, l, node);
    if (obj.k === 'promise') {
      this.argList(node.args);
      if (this.strict) this.fail('Метод объекта не обнаружен (' + name + ')', node);
      return unknown(this.text(node));
    }
    if (this.strict && isPrimitive(obj)) {
      // The arguments are computed before the call (their error comes first).
      this.argList(node.args);
      this.fail('Значение не является значением объектного типа (' + name + ')', node);
    }
    const clientApp = obj.k === 'global' && /^(клиентскоеприложение|clientapplication)$/i.test(obj.name);
    if (this.onClient() && (clientApp || !CLIENT_NOT.has(obj.k))) {
      const r = clientCall(this, obj, clientApp ? 'клиентскоеприложение' : argType(obj), l, node);
      if (r && r.again) node = r.again; else if (r !== undefined) return r;
    }
    if (this.options.skipBsp && obj.k === 'module' && isBspFormModule(obj.name)) {
      this.note('bsp', 'пропущен вызов ' + obj.name + '.' + name);
      this.traceLeaf(this.text(node), 'пропущен вызов БСП');
      return unknown(this.text(node));
    }
    // A procedure called in an expression: 1C raises at the call, the procedure does not run (checked in 1C).
    if (this.strict && !node.statement && !node.awaited && this.isProcedureOf(obj, l)) {
      this.argList(node.args);
      this.fail('Обращение к процедуре объекта как к функции (' + name + ')', node);
    }
    if ((l === 'метаданные' || l === 'metadata') && obj.k === 'data' && obj.path === 'Объект') { const md = this.ownMd(); if (md) return md; }
    // Объект.Ссылка.Метаданные(): a reference of one declared type is of that object, whatever its value.
    if ((l === 'метаданные' || l === 'metadata') && ((obj.declaredTypes && obj.declaredTypes.length === 1) || (obj.k === 'rec' && obj.exactType))) {
      const m = /^([\p{L}]+)(?:Ссылка|Объект)\.(.+)$/u.exec((obj.k === 'rec' ? obj.type : metadataRuntimeTypeName(obj.declaredTypes[0])) || '');
      const md = m && mdByFullName(m[1] + '.' + m[2]);
      if (md) return md;
    }
    // Свойство(Ключ, Значение) of a structure the analysis does not know: the
    // variable given for the value gets one it does not know either (not the
    // value it held before the call).
    // ДанныеФормыСтруктура.Свойство of the object's data: its attributes, sections and what the form adds.
    if ((l === 'свойство' || l === 'property') && dbOn(this) && obj.k === 'data' && /^объект$/i.test(obj.path) && this.ownerMeta()) {
      const args = this.argList(node.args), key = args[0] && this.force(args[0].value);
      if (key && key.k === 'str') {
        const meta = this.ownerMeta(), want = key.v.trim().toLowerCase(), same = (x) => x.name.toLowerCase() === want;
        const has = meta.attributes.some(same) || meta.tabular.some(same) || this.mocks.data.has('объект.' + want);
        if (args[1] && args[1].ref) args[1].ref(has ? this.dataValue('Объект.' + key.v.trim()) : UNDEF);
        return bool(has);
      }
    }
    if ((l === 'свойство' || l === 'property') && node.args.length > 1 && (obj.k === 'unknown' || obj.k === 'lazy' || obj.k === 'data')) {
      const args = this.argList(node.args);
      if (args[1] && args[1].ref) args[1].ref(unknown(this.text(node.args[1])));
      return unknown(this.text(node));
    }
    if (obj.k !== 'form') {
      if (WRITE_METHODS.has(l) && obj.db && !obj.db.record && !obj.db.tool) { if (dbWrite(this, obj, node.args.map((a) => (a ? this.force(this.eval(a)) : OMITTED)), node)) return UNDEF; this.action('write', this.text(node), node); }
      else if (WRITE_METHODS.has(l) && !(obj.db && obj.db.record && !this.cond.length) && !(obj.moves && !this.cond.length) && obj.k !== 'array' && obj.k !== 'struct') this.action('write', this.text(node), node);
      else if ((l === 'сообщить' || l === 'message') && obj.k === 'rec' && /^(СообщениеПользователю|UserMessage)$/i.test(obj.type || '')) {
        const t = obj.props.get('текст') || obj.props.get('text');
        this.keepMessage(obj);
        this.action('message', this.messageText(t && this.force(t)) ?? 'текст не вычислен', node);
      }
    }
    // ЭтотОбъект.ПолучитьМакет("Имя") in the object module: a template of the object.
    if ((l === 'получитьмакет' || l === 'gettemplate') && obj.k === 'data' && obj.path === 'Объект' && node.args.length === 1
        && this.frame && this.frame.module && this.frame.module.kind === 'object') {
      const template = this.ownTemplate(this.eval(node.args[0]), node);
      if (template) return template;
    }
    switch (obj.k) {
      case 'module': {
        // A client caller sees the module's client compilation; a server-call
        // module wrapped in #Если Сервер is found in the server one.
        const client = this.frame && this.frame.ctx === 'client';
        let module = this.index.commonModule(obj.name, client ? 'client' : 'server');
        if (client && (!module || !module.get(l))) module = this.index.commonModule(obj.name);
        if (!module) return unknown(this.text(node));
        return this.callExternal(module, l, node.args, this.argList(node.args), node);
      }
      case 'manager': {
        // The object's text template: its text is read from the dump.
        if ((l === 'получитьмакет' || l === 'gettemplate') && node.args.length === 1) {
          const a = this.force(this.eval(node.args[0]));
          const template = a.k === 'str' ? this.templateValue(obj.coll, obj.name, a.v, node) : null;
          if (template) return template;
        }
        // ХранилищаНастроек.X: the handlers of its module, with the settings as the storage of the platform is asked for them.
        if (this.strict && /^(хранилищанастроек|settingsstorages)$/i.test(obj.coll) && /^(загрузить|load|сохранить|save|удалить|delete)$/.test(l)) {
          const module = this.index.managerModule(obj.coll, obj.name), load = /^(загрузить|load)$/.test(l), save = /^(сохранить|save)$/.test(l);
          const entry = module && module.get(load ? 'обработказагрузки' : save ? 'обработкасохранения' : 'обработкаудаления');
          if (!entry) return unknown(this.text(node));
          const given = node.args.map((a) => ({ value: a ? this.force(this.eval(a)) : UNDEF, ref: null })), at = (i) => given[i] || { value: UNDEF, ref: null };
          let settings = UNDEF;
          this.invokeEntry(module, entry, load ? [at(0), at(1), { value: UNDEF, ref: (v) => { settings = v; } }, at(2), at(3)] : save ? [at(0), at(1), at(2), at(3), at(4)] : [at(0), at(1), at(2)], false, node);
          return load ? this.force(settings) : UNDEF;
        }
        if (/^(константы|constants)$/i.test(obj.coll) && dbOn(this) && /^(получить|get|установить|set|создатьменеджерзначения|createvaluemanager)$/.test(l)) {
          if (l === 'создатьменеджерзначения' || l === 'createvaluemanager') return dbValueManager(this, obj.name);
          const r = dbConstant(this, obj.name, l, node.args[0] ? this.force(this.eval(node.args[0])) : OMITTED, node);
          if (r !== undefined) return r;
        }
        if ((l === 'создатьключзаписи' || l === 'createrecordkey') && dbOn(this)) { const r = dbRecordKey(this, obj.coll, obj.name, node.args[0] ? this.force(this.eval(node.args[0])) : OMITTED, node); if (r !== undefined) return r || unknown(this.text(node)); }
        // РегистрыСведений.X.ПолучитьПоследнее(…), РегистрыНакопления.X.Остатки(…): over the tables of the data.
        if (dbRegisterAsks(obj.coll, l) && dbOn(this) && !(this.index.managerModule(obj.coll, obj.name) || new Map()).get(l)) {
          const r = dbRegister(this, obj, l, node.args.map((a) => (a ? this.force(this.eval(a)) : OMITTED)), (text, given) => {
            const q = this.newRec('Запрос', 'Новый Запрос'); q.params = queryParams();
            for (const [n, v] of given) q.params.set(n.toLowerCase(), v);
            const ran = this.mockQuery(q, str(text));
            return ran && ran[0] && ran[0].result ? ran[0] : null;
          }, node);
          if (r !== undefined) return r || unknown(this.text(node));
        }
        // Data outside the object: a constant, the last record of an information register.
        if (/^(константы|constants)$/i.test(obj.coll) && (l === 'получить' || l === 'get')) return this.dataValue('Константы.' + obj.name);
        if (/^(регистрысведений|informationregisters)$/i.test(obj.coll) && /^(получитьпоследнее|getlast|получить|get|получитьпервое|getfirst)$/.test(l))
          return this.dataValue('РегистрыСведений.' + obj.name);
        const module = this.index.managerModule(obj.coll, obj.name);
        if (module && module.get(l)) return this.callExternal(module, l, node.args, this.argList(node.args), node);
        // Документы.X.ПустаяСсылка(): the empty reference of the object's type.
        if ((l === 'пустаяссылка' || l === 'emptyref') && !node.args.length) return { k: 'mdenum', text: obj.coll + '.' + obj.name + '.ПустаяСсылка' };
        // Перечисления.X.Индекс(Значение), Количество(), Получить(Индекс): by the order of the descriptor.
        if (obj.coll === 'Перечисления' && /^(индекс|indexof|количество|count|получить|get)$/.test(l)) {
          const all = mdChildren(this.index.source, { k: 'md', path: ['Enums', obj.name, 'ЗначенияПеречисления'] }), own = all && all.map((m) => m.path[3]);
          const x = own && node.args[0] ? this.force(this.eval(node.args[0])) : null;
          if (own && (l === 'количество' || l === 'count')) return num(own.length);
          if (own && x && (l === 'получить' || l === 'get') && x.k === 'num') return own[x.v] ? { k: 'mdenum', text: 'Перечисления.' + obj.name + '.' + own[x.v] } : this.strict ? this.fail('Индекс находится за границами массива', node) : UNDEF;
          if (own && x && (l === 'индекс' || l === 'indexof')) {
            const m = x.k === 'mdenum' && /^Перечисления\.([^.]+)\.(.+)$/i.exec(x.text);
            if (m) return num(m[1].toLowerCase() === obj.name.toLowerCase() ? own.findIndex((n) => n.toLowerCase() === m[2].toLowerCase()) : -1);
          }
        }
        if (dbFinder(l) && dbOn(this) && !(this.index.managerModule(obj.coll, obj.name) || new Map()).get(l)) {
          const args = node.args.map((a) => (a ? this.force(this.eval(a)) : UNDEF)), found = dbFind(this, obj, l, args, node);
          if (found !== undefined) return found;
        }
        // Справочники.X.Выбрать(): the rows of the table (a selection by a parent, an owner, a period is not followed).
        if ((l === 'выбрать' || l === 'select') && !node.args.length && dbOn(this) && refTypeOf(obj.coll + '.' + obj.name + '.X')) {
          const q = this.newRec('Запрос', 'Новый Запрос'); q.params = queryParams();
          const ran = this.mockQuery(q, str('ВЫБРАТЬ * ИЗ ' + refTypeOf(obj.coll + '.' + obj.name + '.X').replace('Ссылка.', '.') + ' КАК Т'));
          if (ran && ran[0]) return { ...this.newRec('ВыборкаИзРезультатаЗапроса'), exactType: true, rows: ran[0].result, columnList: ran[0].resultColumns, pos: -1 };
        }
        // Документы.X.ПолучитьСсылку(УникальныйИдентификатор): a new identifier without it.
        if ((l === 'получитьссылку' || l === 'getref') && refTypeOf(obj.coll + '.' + obj.name + '.X') && !/^(перечисления|enums)$/i.test(obj.coll)) {
          const id = node.args[0] ? this.force(this.eval(node.args[0])) : null;
          if (!id) return refById(this.mocks, obj.coll + '.' + obj.name, this.hostSide().newUuid());
          return (id.k === 'rec' && id.uuid && refById(this.mocks, obj.coll + '.' + obj.name, id.uuid)) || unknown(this.text(node));
        }
        // A new object of the metadata object: Справочники.X.СоздатьЭлемент(), РегистрыСведений.X.СоздатьНаборЗаписей().
        const created = !node.args.length && MANAGER_CREATES[String(obj.coll).toLowerCase()];
        if (created && created[l] && dbOn(this)) {
          const reg = REGISTER_DIRS[created[l].replace(/(НаборЗаписей|МенеджерЗаписи)$/, '').toLowerCase()], own = reg ? (/НаборЗаписей$/.test(created[l]) ? dbSet(this, reg, obj.name) : dbRecord(this, reg, obj.name)) : dbObject(this, obj.coll, obj.name) || toolObject(this, obj.coll, obj.name);
          if (own) return own;
        }
        if (created && created[l]) { const rec = this.newRec(created[l] + '.' + obj.name); rec.exactType = true; this.newSections(rec, obj, created[l]); return rec; }
        return unknown(this.text(node));
      }
      case 'form': {
        const fm = this.formMethod(l, node);
        if (fm !== undefined) return fm;
        // Форма.ПолучитьФункциональнуюОпциюФормы(…) from a common module: what the form's own code would get.
        if (dbOn(this) && /^(получитьфункциональнуюопциюформы|getformfunctionaloption|установитьпараметрыфункциональныхопцийформы|setformfunctionaloptionparameters)$/.test(l)) return this.builtin(l, node);
        const entry = this.formModule && this.formModule.get(l);
        if (entry) return this.invokeEntry(this.formModule, entry, this.argList(node.args), true, node);
        return unknown(this.text(node));
      }
      case 'items': return this.itemsMethod(l, node);
      case 'item': {
        const args = node.args.map((a) => (a ? this.eval(a) : UNDEF));
        // ПолучитьДействие: what the code set, else the handler of Form.xml, else an empty string.
        if ((l === 'получитьдействие' || l === 'getaction') && dbOn(this) && obj.node.fromXml) {
          const event = node.args[0] ? this.force(this.eval(node.args[0])) : UNDEF, name = event.k === 'str' && itemEventOf(event.v);
          if (name) {
            const set = obj.node.actions && obj.node.actions.get(name);
            if (set) return set;
            const h = this.model.handlers.find((x) => x.name === name && String(x.owner || '').toLowerCase() === obj.node.name.toLowerCase());
            return str(h ? h.handler || '' : '');
          }
        }
        if (l === 'установитьдействие' || l === 'setaction') {
          const handler = plain(this.force(args[1]));
          if (itemEventOf(plain(args[0])) && !this.cond.length) (obj.node.actions ||= new Map()).set(itemEventOf(plain(args[0])), this.force(args[1]));
          this.emit({ op: 'setAction', item: obj.node.name, event: plain(args[0]), handler, handlerAt: /^⟨/.test(handler) ? null : this.procedureAt(handler) }, node);
          return UNDEF;
        }
        return unknown(this.text(node));
      }
      case 'commands': {
        const args = node.args.map((a) => (a ? this.force(this.eval(a)) : UNDEF));
        if ((l === 'добавить' || l === 'add') && args[0] && args[0].k === 'str') {
          const ref = this.commandRef(args[0].v);
          ref.node.created = true;
          this.emit({ op: 'addCommand', name: args[0].v }, node);
          return ref;
        }
        if ((l === 'найти' || l === 'find') && args[0] && args[0].k === 'str') {
          const l2 = args[0].v.toLowerCase();
          return this.createdCommands.has(l2) || this.model.commands.has(l2) ? this.commandRef(args[0].v) : UNDEF;
        }
        return unknown(this.text(node));
      }
      case 'params': {
        if (l === 'свойство' || l === 'property') {
          const args = this.argList(node.args);
          const key = args[0] && args[0].value;
          if (key && key.k === 'str') {
            const k = key.v.toLowerCase();
            // A form of an object has no parameters of a list, and the other way round (checked by БСП: «Отбор» and «ТекущаяСтрока» — a list).
            const list = dbOn(this) && this.ownerMeta() && this.model.attributes.has('объект') && /^(отбор|filter|текущаястрока|currentrow|множественныйвыбор|multipleselect|режимвыбора|choicemode)$/.test(k);
            const has = this.model.parameters.has(k) || (STD_PARAMS.has(k) && !list);
            // Not declared: where the method gives Истина the variable holds a value, so it is not known here.
            // With the data of a base the parameters given are among them: another one is not there.
            if (!has && dbOn(this) && !this.mocks.data.has('параметры.' + k)) { if (args[1] && args[1].ref) args[1].ref(UNDEF); return FALSE; }
            if (args[1] && args[1].ref) args[1].ref(has ? { k: 'data', path: 'Параметры.' + key.v } : unknown(this.text(node.args[1])));
            // A parameter the form does not declare may still be passed by the
            // opening code (extensions do it freely): both branches are explored,
            // the effects carry the condition, a mock "conditions" entry decides it.
            if (!has) {
              this.note('assumption', 'Параметры.Свойство("' + key.v + '"): параметр не объявлен в форме, передаётся при открытии; ветка условная');
              return unknown(this.text(node));
            }
            return bool(true);
          }
        }
        return unknown(this.text(node));
      }
      case 'array': return this.arrayMethod(obj, l, node);
      case 'mdenum': case 'enum':
        // A value of a system enumeration (ВидДвиженияНакопления.Приход) has no methods.
        if (this.exact() && plainEnum(obj)) throw new BslException('Значение не является значением объектного типа (' + name + ')');
        // A reference or an enumeration value from the data is filled, a data set's
        // "<заполнено>" too; the empty reference is the one named ПустаяСсылка.
        if ((l === 'пустая' || l === 'isempty') && (obj.k === 'mdenum' || obj.mock)) return bool(/\.(ПустаяСсылка|EmptyRef)(\(\))?$/i.test(obj.text));
        // Ссылка.МоментВремени(): the date of the document and the document itself.
        if ((l === 'моментвремени' || l === 'pointintime') && obj.k === 'mdenum' && /^Документы\./.test(refSpelling(obj.text)) && dbOn(this)) {
          const date = dbReference(this, obj, 'дата');
          if (date && this.force(date).k === 'date') return newMoment(this.hostSide(), this.force(date), obj);
        }
        if (obj.k === 'mdenum' && dbOn(this) && /^(принадлежитэлементу|belongstoitem|уровень|level)$/.test(l)) {
          const r = dbBranch(this, obj, l, l === 'уровень' || l === 'level' ? null : node.args[0] ? this.force(this.eval(node.args[0])) : UNDEF, node);
          if (r) return r;
        }
        if ((l === 'получитьобъект' || l === 'getobject') && obj.k === 'mdenum' && dbOn(this)) return dbGetObject(this, obj) || unknown(this.text(node));
        // The identifier of a reference given by it: zeros of the empty one.
        if ((l === 'уникальныйидентификатор' || l === 'uuid') && obj.k === 'mdenum' && !obj.mock && !/^(перечисления|enums)\./i.test(obj.text)) {
          const id = refId(this.mocks, obj.text);
          if (!id && this.needs) this.needs.object(obj.text);
          if (id) return this.hostSide().uuidOf(id);
        }
        // The reference's metadata object: Документы.X.<имя>.Метаданные() is Документ.X.
        if ((l === 'метаданные' || l === 'metadata') && obj.k === 'mdenum') {
          const t = refTypeOf(obj.text);
          const md = t ? mdByFullName(t.replace(/Ссылка\./, '.')) : null;
          if (md) return md;
        }
        return unknown(this.text(node));
      case 'global':
        // The interface the configuration is made for, where the client has not chosen another.
        if (/^(клиентскоеприложение|clientapplication)$/i.test(obj.name) && /^(текущийвариантинтерфейса|currentinterfacevariant)$/.test(l) && dbOn(this)) {
          const mode = (/<InterfaceCompatibilityMode>([^<]*)/.exec(this.index.source.read('', 'Configuration.xml') || '') || [])[1] || '';
          return { k: 'enum', text: 'ВариантИнтерфейсаКлиентскогоПриложения.' + (/^Taxi/.test(mode) ? 'Такси' : /^Version8_5/.test(mode) ? 'Версия8_5' : 'Версия8_2') };
        }
        if (/^(пользователиинформационнойбазы|infobaseusers)$/i.test(obj.name) && (l === 'текущийпользователь' || l === 'currentuser') && dbOn(this)) return this.baseUser();
        return unknown(this.text(node));
      case 'mdcoll':
        if (l === 'типвсессылки' || l === 'allrefstype') return this.allRefsType(obj.name) || unknown(this.text(node));
        if (/^(типвсессылкиточекмаршрута|типвсессылкиточекмаршрутабизнеспроцессов|routepointrefsalltype)/.test(l)) {
          const all = this.allRefsType('БизнесПроцессы'), types = all ? all.types.map((t) => t.replace('БизнесПроцессСсылка.', 'ТочкаМаршрутаБизнесПроцессаСсылка.')) : [];
          return { k: 'typedesc', types, text: types.join(', ') };
        }
        return unknown(this.text(node));
      case 'undef':
        if (l === 'пустая' || l === 'isempty') return bool(true);
        if (this.tryDepth && !obj.mock && !obj.empty) throw new BslException('Метод объекта не обнаружен (' + name + ')');
        return unknown(this.text(node));
      case 'struct': return this.structMethod(obj, l, node);
      case 'rec': return this.recMethod(obj, name, l, node);
      case 'typedesc': {
        if ((l === 'типы' || l === 'types') && obj.types.some((t) => /^⟨тип колонки/.test(t))) return unknown(this.text(node));
        if (l === 'типы' || l === 'types') return { k: 'array', items: this.typesOf(obj).map((t) => ({ k: 'type', name: t })), conds: this.typesOf(obj).map(() => null) };
        if (l === 'привестизначение' || l === 'adjustvalue') {
          const value = node.args[0] ? this.force(this.eval(node.args[0])) : UNDEF;
          const r = this.typedObject(obj, value) || adjustValue(obj, this.saidValue(obj, value) || value);
          return r || unknown(this.text(node));
        }
        if (l === 'содержиттип' || l === 'containstype') {
          const t = node.args[0] ? this.force(this.eval(node.args[0])) : UNDEF;
          if (t.k === 'type' && obj.types.every((x) => !/^⟨/.test(x))) {
            // A composite type (two types or more) holds Неопределено too, though
            // Типы() does not list it (checked in 1C).
            if (/^(неопределено|undefined)$/i.test(t.name) && new Set(obj.types.map((x) => x.toLowerCase())).size > 1) return TRUE;
            return bool(obj.types.some((x) => x.toLowerCase() === t.name.toLowerCase()));
          }
        }
        return unknown(this.text(node));
      }
      case 'md': {
        if ((l === 'найтипополномуимени' || l === 'findbyfullname') && obj.path.length === 0) {
          const a = node.args[0] ? this.eval(node.args[0]) : UNDEF;
          if (this.strict && a.k === 'str' && this.index.source) { const m = mdFindFull(this.index.source, a.v); return m === undefined ? unknown(this.text(node)) : m || UNDEF; }
          return a.k === 'str' ? mdByFullName(a.v) || (mdOtherKind(a.v) ? unknown(this.text(node)) : UNDEF) : unknown(this.text(node));
        }
        if ((l === 'получитьименапредопределенных' || l === 'getpredefinednames') && obj.path.length === 2 && PREDEFINED_DIRS.has(obj.path[0]) && this.index.source) {
          const names = ['', ...this.index.source.extensions].flatMap((o) => parsePredefined(this.index.source.read(o, obj.path[0] + '/' + obj.path[1] + '/Ext/Predefined.xml') || '')).map((p) => p.name).filter(Boolean);
          return { k: 'array', items: [...new Set(names)].map(str), conds: [...new Set(names)].map(() => null), fixed: true };
        }
        // Метаданные.НайтиПоТипу(ТипЗнч(Ссылка)): ДокументСсылка.X is Документ.X.
        if ((l === 'найтипотипу' || l === 'findbytype') && obj.path.length === 0) {
          const a = node.args[0] ? this.force(this.eval(node.args[0])) : UNDEF;
          if (this.strict && (isPrimitive(a) || isCollection(a)) && !a.mock) this.fail("Несоответствие типов (параметр номер '1')", node);
          return a.k === 'type' && !/^⟨/.test(a.name) ? mdOfType(this.index.source, a.name) || UNDEF : unknown(this.text(node));
        }
        if (/^(количество|count|содержит|contains|получить|get|индекс|indexof)$/.test(l) && (obj.path.length === 1 || obj.path.length === 3 || obj.path.length === 5 || obj.path[0] === 'DefaultRoles' || obj.path[0] === 'Subsystems' || obj.path[0] === 'CommonAttributes')) {
          const all = mdChildren(this.index.source, obj), x = node.args[0] ? this.force(this.eval(node.args[0])) : UNDEF;
          if (this.strict && node.args[0] && /^(содержит|contains|индекс|indexof)$/.test(l) && !x.mock && (isPrimitive(x) || isCollection(x))) this.fail("Несоответствие типов (параметр номер '1')", node);
          if (all) {
            if (l === 'количество' || l === 'count') return num(all.length);
            if (this.strict && /^(получить|get)$/.test(l) && x.k !== 'num' && (isPrimitive(x) || isCollection(x) || ['undef', 'null', 'type', 'typedesc'].includes(x.k))) this.fail("Несоответствие типов (параметр номер '1')", node);
            if (this.strict && /^(получить|get)$/.test(l) && x.k === 'num' && (x.v < 0 || Math.floor(x.v) >= all.length)) this.fail('Значение индекса выходит за границы диапазона', node);
            if (l === 'получить' || l === 'get') return (x.k === 'num' && all[Math.floor(x.v)]) || unknown(this.text(node));
            if (this.strict && x.k !== 'md' && (isPrimitive(x) || x.k === 'undef' || isCollection(x))) this.fail("Несоответствие типов (параметр номер '1')", node);
            const at = x.k === 'md' ? all.findIndex((m) => mdEqual(m, x)) : x.k === 'undef' ? -1 : null;
            if (at !== null) return /^(содержит|contains)$/.test(l) ? bool(at >= 0) : num(at);
          }
        }
        // Метаданные.Документы.Содержит(ОбъектМетаданных): the object is of that collection.
        if ((l === 'содержит' || l === 'contains') && obj.path.length === 1) {
          const x = node.args[0] ? this.force(this.eval(node.args[0])) : UNDEF;
          if (x.k === 'md') return bool(String(x.path[0]).toLowerCase() === String(obj.path[0]).toLowerCase());
          if (x.k === 'undef') return FALSE;
        }
        // Метаданные.ОбщиеМодули.Найти(Имя): the object when its descriptor is in the
        // configuration or an extension, Неопределено otherwise.
        if (this.strict && (l === 'найти' || l === 'find') && obj.path.length && node.args.length === 1) { const x = this.force(this.eval(node.args[0])); if ((isPrimitive(x) && x.k !== 'str') || isCollection(x)) return UNDEF; }
        if ((l === 'найти' || l === 'find') && obj.path.length === 1 && /^[A-Z]/.test(String(obj.path[0]))) {
          const a = node.args[0] ? this.force(this.eval(node.args[0])) : UNDEF;
          if (a.k === 'str') {
            if (!/^[\p{L}_][\p{L}\d_]*$/u.test(a.v)) return UNDEF;
            const src = this.index.source;
            const has = ['', ...src.extensions].some((o) => src.read(o, obj.path[0] + '/' + a.v + '.xml') != null);
            return has ? { k: 'md', path: [obj.path[0], a.v] } : UNDEF;
          }
        }
        if ((l === 'найти' || l === 'find') && (obj.path.length === 3 || obj.path.length === 5 || obj.path[0] === 'DefaultRoles' || obj.path[0] === 'Subsystems' || obj.path[0] === 'CommonAttributes')) {
          const a = node.args[0] ? this.force(this.eval(node.args[0])) : UNDEF;
          const found = a.k === 'str' ? mdChildFind(this.index.source, obj, a.v) : undefined;
          if (found) return found;
        }
        const v = mdProperty(this.index.source, obj, l, true);
        return v || unknown(this.text(node));
      }
      default:
        // Evaluate arguments: they may still carry effects (nested calls).
        for (const a of node.args) if (a) this.eval(a);
        return unknown(this.text(node));
    }
  }

  itemsMethod(l, node) {
    const args = node.args.map((a) => (a ? this.force(this.eval(a)) : UNDEF));
    const parentNode = (v) => (v && v.k === 'item' ? v.node : v && v.k === 'form' ? this.model.root : null);
    if (l === 'добавить' || l === 'add' || l === 'вставить' || l === 'insert') {
      const named = this.nameOf(args[0]);
      const name = named ? named.name : null;
      const type = args[1] && args[1].k === 'type' ? args[1].name : show(args[1]);
      const savedCond = this.cond.length;
      if (named && named.cond) this.cond.push(named.cond);
      const parent = parentNode(args[2]) || (args[2] && args[2].k !== 'undef' ? null : this.model.root);
      const before = (l === 'вставить' || l === 'insert') && args[3] && args[3].k === 'item' ? args[3].node : null;
      if (!name) { this.note('unresolved', 'имя нового элемента: ' + this.text(node)); return unknown(this.text(node)); }
      const n = { name, tag: null, type, parent, children: [], fromXml: false, created: true, cond: [...this.cond], props: this.bornBox(new Map()) };
      if (parent) insertChild(parent, n, before);
      this.model.items.set(name.toLowerCase(), n);
      // The platform gives a new table its command bar, context menu and additions: Элементы.<Таблица>КоманднаяПанель exists
      // (the overlay writes them as the Designer does).
      if (/^(таблицаформы|formtable)$/i.test(type)) {
        for (const [suffix, tag] of [['КонтекстноеМеню', 'ContextMenu'], ['КоманднаяПанель', 'AutoCommandBar'], ['СтрокаПоиска', 'SearchStringAddition'],
          ['СостояниеПросмотра', 'ViewStatusAddition'], ['УправлениеПоиском', 'SearchControlAddition']]) {
          const part = { name: name + suffix, tag, type: null, parent: n, children: [], fromXml: false, created: true, cond: [...this.cond], props: this.bornBox(new Map()) };
          n.children.push(part);
          this.model.items.set(part.name.toLowerCase(), part);
        }
      }
      this.emit({ op: 'addItem', name, itemType: type, parent: parent ? parent.name || '(форма)' : show(args[2]), before: before ? before.name : null }, node);
      setLength(this.cond, savedCond);
      return { k: 'item', node: n };
    }
    if (l === 'переместить' || l === 'move') {
      const item = args[0] && args[0].k === 'item' ? args[0].node : null;
      const parent = parentNode(args[1]);
      const before = args[2] && args[2].k === 'item' ? args[2].node : null;
      if (item && parent) {
        if (item.parent) item.parent.children = item.parent.children.filter((c) => c !== item);
        insertChild(parent, item, before);
      }
      this.emit({ op: 'move', item: item ? item.name : show(args[0]), parent: parent ? parent.name || '(форма)' : show(args[1]), before: before ? before.name : null }, node);
      return UNDEF;
    }
    if (l === 'удалить' || l === 'delete') {
      const item = args[0] && args[0].k === 'item' ? args[0].node : null;
      if (item && item.parent) item.parent.children = item.parent.children.filter((c) => c !== item);
      this.emit({ op: 'removeItem', item: item ? item.name : show(args[0]) }, node);
      return UNDEF;
    }
    if (l === 'найти' || l === 'find') {
      if (args[0] && args[0].k === 'str') return this.model.items.has(args[0].v.toLowerCase()) && !this.model.items.get(args[0].v.toLowerCase()).missing ? this.itemRef(args[0].v, node) : UNDEF;
      return unknown(this.text(node));
    }
    return unknown(this.text(node));
  }

  arrayMethod(arr, l, node) {
    // A fixed collection has no methods that change it.
    if (this.strict && arr.fixed && FIXED_CHANGES.test(l)) this.fail('Метод объекта не обнаружен (' + node.callee.name + ')', node);
    if (this.strict && !arr.set && !arr.part) this.checkIndex(arr, l, node);
    // An exported method of the module of a set of records.
    if (arr.set && dbOn(this)) {
      const module = this.index.recordSetModule(arr.set.dir, arr.set.name), entry = module && module.get(l);
      if (entry) return this.withSelf(module, arr, () => this.force(this.invokeEntry(module, entry, this.argList(node.args), false, node)));
    }
    if (arr.valueList) {
      const r = this.valueListMethod(arr, l, node);
      if (r !== undefined) return r;
    }
    const args = node.args.map((a) => (a ? this.eval(a) : UNDEF));
    if (arr.set) { const r = dbSetMethod(this, arr, l, args.map((a, n) => (node.args[n] ? this.force(a) : OMITTED)), node); if (r !== undefined) return r; }
    const out = (l === 'добавить' || l === 'add') && arr.valueTable && !arr.dcsItems && !args.length ? this.addTableRow(arr, node) : this.collectionMethod(arr, l, node, args);
    if (/^(очистить|clear)$/.test(l)) arr.openList = false;
    if (arr.ofItem && /^(очистить|clear|удалить|delete|вставить|insert)$/.test(l)) this.emitChoiceList(arr, node);
    return out;
  }

  // Получить, Удалить, Установить, Сдвинуть by a place the collection has not.
  checkIndex(arr, l, node) {
    if (!INDEXED.test(l) || !node.args.length || !argType(arr) || arr.openList || arr.conds.some(Boolean) || this.cond.length) return;
    const given = node.args.map((a) => a && (a.given ? a.given.value : null));
    const at = given[0] && this.force(given[0]), out = 'Значение индекса выходит за границы диапазона';
    if (!at) return;
    const remove = /^(удалить|delete)$/.test(l), insert = /^(вставить|insert)$/.test(l);
    if (at.k === 'num') {
      const i = at.v > -1 && at.v < 0 ? 0 : Math.floor(at.v);
      if (insert ? arr.valueList && i > arr.items.length : i < 0 || i >= arr.items.length) this.fail(out, node);
    } else if (!insert && at.k === 'struct' && (arr.valueTable || arr.treeRows || arr.valueList) && !arr.items.includes(at)) {
      this.fail(arr.treeRows && remove ? "Недопустимое значение параметра (параметр номер '1') (Строка не принадлежит коллекции)" : out, node);
    } else if (remove && arr.valueTable && isPrimitive(at)) this.fail("Несоответствие типов (параметр номер '2')", node);
  }

  // СписокЗначений: elements { Значение, Представление }. The choice list of a
  // field is recorded as its property after each change.
  valueListMethod(arr, l, node) {
    const args = node.args.map((a) => (a ? this.force(this.eval(a)) : UNDEF));
    const element = (value, text, mark) => this.born({ k: 'struct', listItem: true, map: new Map([['значение', { name: 'Значение', value }], ['представление', { name: 'Представление', value: text }], ['пометка', { name: 'Пометка', value: mark && mark.k === 'bool' ? mark : FALSE }]]) });
    const td = this.strict && arr.listProps && arr.listProps.get('типзначения');
    const typed = (x) => (td && td.k === 'typedesc' && KNOWN.has(x.k) ? adjustValue(td, x) || x : x);
    const words = (x) => (x && x.k === 'str' ? x : this.strict && x && !x.omitted && (isPrimitive(x) || ['array', 'struct', 'rec', 'type', 'typedesc', 'enum', 'mdenum'].includes(x.k)) && x.k !== 'undef' ? this.stringValue(x) : str(''));
    const valueOf = (x) => (x.k === 'struct' && x.map.get('значение') ? this.force(x.map.get('значение').value) : UNDEF);
    let out;
    switch (l) {
      case 'добавить': case 'add':
        out = element(typed(args[0] || UNDEF), words(args[1]), args[2]);
        arr.items.push(out); arr.conds.push(this.cond.length ? [...this.cond] : null);
        break;
      case 'вставить': case 'insert':
        if (!args[0] || args[0].k !== 'num') return UNDEF;
        out = element(typed(args[1] || UNDEF), words(args[2]), this.strict ? args[3] : undefined);
        args[0] = num(Math.trunc(args[0].v));
        if (this.strict && !arr.openList && !arr.open && (args[0].v < 0 || args[0].v > arr.items.length)) this.fail('Значение индекса выходит за границы диапазона', node);
        arr.items.splice(args[0].v, 0, out); arr.conds.splice(args[0].v, 0, this.cond.length ? [...this.cond] : null);
        break;
      case 'загрузитьзначения': case 'loadvalues':
        if (!args[0] || args[0].k !== 'array') return unknown(this.text(node));
        arr.items.length = 0; arr.conds.length = 0; arr.openList = false;
        for (const x of args[0].items) { const y = this.force(x); arr.items.push(element((td && this.converted(td, y)) || y, str(''))); arr.conds.push(null); }
        out = UNDEF;
        break;
      case 'найтипозначению': case 'findbyvalue': {
        let unsure = false;
        for (const x of arr.items) { const eq = equalValues(valueOf(x), args[0] || UNDEF); if (eq) return x; if (eq === null) unsure = true; }
        return unsure || arr.openList ? unknown(this.text(node)) : UNDEF;
      }
      // A list other code filled: an element past those known, their number are not known.
      case 'получить': case 'get':
        if (arr.openList && !(args[0] && args[0].k === 'num' && args[0].v >= 0 && args[0].v < arr.items.length)) return unknown(this.text(node));
        return undefined;
      case 'количество': case 'count':
        return arr.openList ? unknown(this.text(node)) : undefined;
      case 'удалить': case 'delete':
        // An element of the list, or its index.
        if (args[0] && args[0].k === 'struct') {
          if (this.cond.length) { this.note('assumption', 'удаление из коллекции по условию не применено: ' + this.text(node)); return UNDEF; }
          const i = indexOfValue(arr.items, args[0]);
          if (i >= 0) { arr.items.splice(i, 1); arr.conds.splice(i, 1); }
          out = UNDEF;
          break;
        }
        return undefined;
      case 'выгрузитьзначения': case 'unloadvalues':
        return { k: 'array', items: arr.items.map(valueOf), conds: arr.items.map(() => null) };
      // Sorting by the value or the presentation; Убыв reverses it.
      case 'сортироватьпозначению': case 'sortbyvalue':
      case 'сортироватьпопредставлению': case 'sortbypresentation': {
        if (arr.conds.some(Boolean)) return unknown(this.text(node));
        const key = /значению|value/.test(l) ? 'значение' : 'представление';
        const keyOf = (x) => (x.k === 'struct' && x.map.get(key) ? this.force(x.map.get(key).value) : UNDEF);
        if (!arr.items.every((x) => KNOWN.has(keyOf(x).k))) return unknown(this.text(node));
        const desc = args[0] && args[0].k === 'enum' && /(Убыв|Desc)$/i.test(args[0].text);
        arr.items.sort((x, y) => compareValues(keyOf(x), keyOf(y)) * (desc ? -1 : 1));
        out = UNDEF;
        break;
      }
      case 'индекс': case 'indexof': {
        // An item the analysis does not know may be any of them: no -1.
        const i = indexOfValue(arr.items, args[0]);
        return i < 0 && ((args[0] && isUnknownValue(args[0])) || arr.openList) ? unknown(this.text(node)) : num(i);
      }
      case 'скопировать': case 'copy': return { ...arr, items: [...arr.items], conds: [...arr.conds], ofItem: null };
      // ЗаполнитьПометки(Пометка): the mark of every element.
      case 'заполнитьпометки': case 'fillchecks':
        if (!args[0] || args[0].k !== 'bool') return unknown(this.text(node));
        for (const x of arr.items) if (x.k === 'struct') x.map.set('пометка', { name: 'Пометка', value: args[0] });
        out = UNDEF;
        break;
      default: return undefined;
    }
    if (arr.ofItem) this.emitChoiceList(arr, node);
    return out;
  }

  // The whole list goes out on every change of it, so a list filled in a loop
  // would format its earlier elements again for each new one. The line of an
  // element is kept by its place: the same element with the same value and
  // presentation entries (and settled values) gives the same line.
  emitChoiceList(arr, node) {
    const memo = (this.choiceLines ||= new WeakMap());
    let lines = memo.get(arr);
    if (!lines) memo.set(arr, lines = []);
    const items = arr.items;
    const list = new Array(items.length);
    const settled = (v) => !v || v.k !== 'lazy' || v.done;
    let texts = '';
    for (let i = 0; i < items.length; i++) {
      const x = items[i];
      const ve = x.k === 'struct' ? x.map.get('значение') : undefined;
      const te = x.k === 'struct' ? x.map.get('представление') : undefined;
      const vv = ve && ve.value, tv = te && te.value;
      const c = lines[i];
      let line;
      if (c && c.x === x && c.ve === ve && c.te === te && c.vv === vv && c.tv === tv) line = c.line;
      else {
        const value = ve ? this.force(vv) : UNDEF;
        const text = te ? this.force(tv) : UNDEF;
        // A presentation set on two paths shows both.
        const alts = text.k === 'unknown' && text.alts ? text.alts.map(plain).join(' / ') : null;
        line = { value: rawValue(value), text: text.k === 'str' && text.v ? text.v : alts || (this.enumShown(value) ?? displayValue(value)) };
        lines[i] = settled(vv) && settled(tv) ? { x, ve, te, vv, tv, line } : undefined;
      }
      list[i] = line;
      // As Array.join: no text is an empty one.
      texts += (i ? ', ' : '') + (line.text ?? '');
    }
    lines.length = items.length;
    this.emit({ op: 'setProp', item: arr.ofItem.name, prop: 'СписокВыбора', value: texts, known: true, list }, node);
  }

  checkTarget(target, st) {
    const plain = (n) => n.t === 'id' || (n.t === 'member' && plain(n.obj));
    if (!['member', 'index'].includes(target.t) || !plain(target.obj)) return;
    const obj = this.force(this.eval(target.obj));
    if (target.t === 'member') {
      if (isPrimitive(obj) || obj.k === 'undef') this.fail('Значение не является значением объектного типа (' + target.name + ')', st);
      if (obj.k === 'struct' && !obj.isMap && !obj.open && !obj.columns && !obj.owner && !obj.ofData && !obj.dcsType && !obj.map.has(target.lname)) this.fail('Поле объекта не обнаружено (' + target.name + ')', st);
    } else if (argType(obj) === 'массив' && target.index && target.index.t === 'lit' && target.index.v.k === 'num' && target.index.v.v >= obj.items.length) this.fail('Индекс находится за границами массива', st);
  }
  zeroUuid() {
    const rec = this.newRec('УникальныйИдентификатор', 'Новый УникальныйИдентификатор');
    rec.exactType = true;
    rec.uuid = '00000000-0000-0000-0000-000000000000';
    return rec;
  }

  // What a column of one type holds in a new row and ПривестиЗначение gives of nothing (1C 8.5.4): an empty reference, the
  // first value of a system enumeration, a new object. null: a plain type or one not known here.
  typedDefault(type) {
    if (/^cfg:\w+Ref\./.test(type)) type = typeName(type) || type;
    if (/^[\p{L}]+Ссылка\.[\p{L}\d_]+$/u.test(type)) return emptyRefByType(type);
    const first = enumDefault(type);
    if (first) return { k: 'enum', text: type + '.' + first };
    const l = type.toLowerCase();
    if (l === 'уникальныйидентификатор' || l === 'uuid') return this.zeroUuid();
    if (l === 'картинка' || l === 'picture') return { k: 'enum', text: 'БиблиотекаКартинок.ПустаяКартинка' };
    const part = this.strict && this.options.computing && /КомпоновкиДанных$/i.test(type) ? dcDefault(this.hostSide(), type) : null;
    if (part) return part;
    if (/^(параметрвыбора|choiceparameter)$/.test(l)) return this.construct({ t: 'new', ltype: l, type, typeName: type, name: type, args: [str(''), UNDEF].map((v) => ({ t: 'lit', v })), line: 0 });
    const make = /^(массив|структура|соответствие|списокзначений|таблицазначений|деревозначений|описаниетипов|стандартныйпериод|стандартнаядатаначала|компоновщикнастроеккомпоновкиданных|цвет|шрифт|array|structure|map|valuelist|valuetable|valuetree|typedescription|standardperiod|color|font)$/.test(l);
    if (!make) return null;
    const color = l === 'цвет' || l === 'color';
    const v = this.makeValue({ t: 'new', ltype: l, type, typeName: type, name: type, args: color ? [0, 0, 0].map(() => ({ t: 'lit', v: num(0) })) : [], line: 0 });
    if (l === 'шрифт' || l === 'font') { v.exactType = true; v.shown = 'Шрифт диалогов и меню'; }
    return v.k === 'unknown' ? null : v;
  }
  // The type of a cell of a value table's or a tree's row, or undefined.
  cellType(row, l) {
    const owner = row.owner, types = owner && (owner.columnTypes || (this.strict && owner.tree && owner.tree.holder && owner.tree.holder.columnTypes));
    return types ? types.get(l) : undefined;
  }
  // Where a string is among the types and the value's own is not: the value's text; null — not so.
  saidValue(td, value) {
    if (!this.strict || !td.types.some((t) => /^(строка|string)$/i.test(t)) || isPrimitive(value) || value.k === 'undef' || value.k === 'null') return null;
    const own = value.k === 'mdenum' ? refTypeOf(value.text) : value.k === 'enum' && value.field == null ? value.text.split('.')[0] : valueTypeName(value);
    if (!own || td.types.some((t) => t.toLowerCase() === own.toLowerCase() || /⟨|^(любаяссылка|anyref)$/i.test(t))) return null;
    const text = this.stringOf(value);
    return text == null ? null : str(text);
  }
  // A value put into a place of the type; undefined: as it is.
  converted(td, value) {
    const x = this.force(value);
    const said = this.saidValue(td, x);
    return said || this.typedObject(td, x) || (KNOWN.has(x.k) ? adjustValue(td, x) : null) || undefined;
  }
  // A value put where objects of a type are kept: itself when it is of the type, else the default one. null: not known.
  typedObject(td, value) {
    if (!this.strict || !td || td.k !== 'typedesc' || !td.types.length || td.types.some((t) => /⟨/.test(t))) return null;
    const kind = value.k === 'enum' && value.field == null && !value.mock ? /^[^.]+/.exec(value.text || '') : null;
    const own = isPrimitive(value) || value.k === 'undef' || value.k === 'null' ? '' : kind ? kind[0] : value.k === 'typedesc' ? 'ОписаниеТипов' : value.k === 'mdenum' ? null : valueTypeName(value);
    if (own == null) return null;
    if (own && td.types.some((t) => t.toLowerCase() === own.toLowerCase())) return value;
    if (td.types.length > 1) return null;
    return SIMPLE_TYPES[td.types[0].toLowerCase()] || /Ссылка\./.test(td.types[0]) ? null : this.typedDefault(td.types[0]);
  }
  // The rows there are take the default of a column added.
  fillColumn(rows, c, type) {
    for (const row of rows) {
      const v = type && !row.map.has(c) ? this.typedDefault(type) : null;
      if (v) this.setField(row, c, { name: c, value: v });
      if (row.treeChildren) this.fillColumn(row.treeChildren.items, c, type);
    }
  }

  // The references of a new row of a tabular section or of a set: the empty one of their type, of several types — Неопределено.
  emptyReferences(arr, row) {
    if (!this.strict) return;
    for (const [c, type] of arr.columns || []) {
      if (row.map.has(c) || emptyOfType(type) !== EMPTY_REF) continue;
      const td = arr.columnTypes && arr.columnTypes.get(c), name = arr.columnNames && arr.columnNames.get(c) || c;
      const v = td && td.types ? (td.types.length === 1 ? this.typedDefault(td.types[0]) : UNDEF) : this.typedDefault(type);
      if (v) row.map.set(c, { name, value: v });
    }
  }

  // A value table's new row: its columns of a collection type hold a new one.
  addTableRow(arr, node, src = this.frame && this.frame.src ? this.frame.src.name : '?') {
    // Where the row was added: adapters show it as the source of what the row gives.
    const row = this.born(new TableRow(new Entries(), arr.columns, { src, line: node.line }));
    for (const [c, type] of arr.columns) {
      if (c === ANY_COLUMN) continue;
      const kind = rowCollectionKind(type);
      const v = kind === 'array' ? { k: 'array', items: [], conds: [] }
        : kind === 'struct' || kind === 'map' ? this.born({ k: 'struct', map: new Entries(), ...(kind === 'map' ? { isMap: true } : {}) })
        : kind === 'filter' && this.options.computing ? dcDefault(this.hostSide(), 'ОтборКомпоновкиДанных')
        : kind === 'filter' ? this.born(dcsNode('ОтборКомпоновкиДанных'))
        : this.strict && kind === 'list' ? { k: 'array', items: [], conds: [], valueList: true }
        : this.strict && kind === 'table' ? { k: 'array', items: [], conds: [], tabular: true, valueTable: true, columns: new Map() }
        : this.strict ? (type ? this.typedDefault(type) : null) : null;
      if (v) row.map.set(c, { name: c, value: v });
    }
    row.owner = arr;
    arr.items.push(row); arr.conds.push(this.entryCond(arr));
    return row;
  }

  collectionMethod(arr, l, node, args) {
    if (arr.ofObject && DB_CHANGES.test(l)) dbChanged(this, arr.ofObject);
    // НаборыДанных.Найти("Имя"): the data set, or Неопределено.
    if (arr.dcsSets && (l === 'найти' || l === 'find') && args.length === 1) {
      const x = this.force(args[0]);
      return x.k === 'str' ? this.dcsSetNamed(arr, x.v) || UNDEF : unknown(this.text(node));
    }
    switch (l) {
      case 'добавить': case 'add': {
        // An item of a data composition filter: an element or a group of the given type.
        if (arr.dcsItems) {
          const t = this.force(args[0] || UNDEF);
          const item = this.born(dcsNode(t.k === 'type' ? t.name : 'ЭлементОтбораКомпоновкиДанных'));
          arr.items.push(item); arr.conds.push(this.entryCond(arr));
          return item;
        }
        // A value table's new row: its columns of a collection type hold a new one.
        if (arr.valueTable && !args.length) return this.addTableRow(arr, node);
        // A tabular section's Добавить() makes a row and returns it.
        const row = arr.tabular && !args.length ? this.born({ k: 'struct', map: new Map(), columns: arr.columns }) : null;
        if (row) ownRow(arr, row);
        if (row && this.strict && arr.treeRows) for (const [c, type] of arr.columns || []) this.fillColumn([row], c, type);
        if (row && !arr.set) this.emptyReferences(arr, row);
        if (row && arr.set) dbNewRecord(this, arr, row);
        arr.items.push(row || args[0] || UNDEF); arr.conds.push(this.entryCond(arr));
        return row || UNDEF;
      }
      case 'вставить': case 'insert': {
        const at = args[0] && this.force(args[0]);
        if (!at || at.k !== 'num') return UNDEF;
        // A value table's Вставить(Индекс) makes a row there and returns it.
        if ((arr.valueTable || arr.tabular) && args.length === 1) {
          const row = ownRow(arr, this.born({ k: 'struct', map: new Map(), columns: arr.columns }));
          if (this.strict) for (const [c, type] of arr.columns || []) this.fillColumn([row], c, type);
          if (arr.tabular && !arr.set) this.emptyReferences(arr, row);
          if (arr.set) dbNewRecord(this, arr, row);
          const place = at.v < 0 ? arr.items.length : at.v;
          arr.items.splice(place, 0, row); arr.conds.splice(place, 0, this.entryCond(arr));
          return row;
        }
        // Past the end the array grows with Неопределено up to the index (1C).
        const i = Math.floor(at.v);
        if (i < 0) { if (this.strict) this.fail("Недопустимое значение параметра (параметр номер '1')", node); return UNDEF; }
        while (arr.items.length < i && !arr.valueTable && !arr.tabular) { arr.items.push(UNDEF); arr.conds.push(this.entryCond(arr)); }
        arr.items.splice(i, 0, args[1] || UNDEF); arr.conds.splice(i, 0, this.entryCond(arr));
        return UNDEF;
      }
      // Rows added under a condition this path is not under may be missing.
      case 'загрузить': case 'load': {
        // The rows of another value table replace the rows (their columns join).
        const from = this.force(args[0] || UNDEF);
        if (!(arr.valueTable || arr.tabular) || from.k !== 'array' || !from.valueTable) return unknown(this.text(node));
        // The same rows again (a template loaded on another path) change nothing.
        const rows = (x) => JSON.stringify(x.items.map((r) => rawValue({ k: 'array', tabular: true, items: [r], conds: [null] })));
        if (!arr.conds.some(Boolean) && rows(arr) === rows(from)) return UNDEF;
        loadRows(arr, from, this.entryCond(arr));
        // The records put in have no number until they are written.
        if (arr.set) for (const row of arr.items) { row.map.delete('номерстроки'); dbNewRecord(this, arr, row); }
        // The data of a form keep values of their types: Null of a query is the empty one.
        if (this.strict && !arr.part && !arr.set && arr.columnTypes && (arr.formData || !arr.valueTable)) for (const row of arr.items) for (const [c, td] of arr.columnTypes) { const f = row.map.get(c), x = f && this.force(f.value), v = x && x.k === 'null' && td && this.converted(td, x); if (v) row.map.set(c, { ...f, value: v }); }
        // A column the table loaded has not is empty of its type in the section (checked in 1C 8.3.27).
        if (this.strict && !arr.set && (arr.part || arr.formData || !arr.valueTable) && arr.columnTypes) for (const [c, td] of arr.columnTypes) {
          if (!td || td.k !== 'typedesc' || td.types.length !== 1 || /^номерстроки$/.test(c)) continue;
          const v = adjustValue(td, UNDEF) || this.typedDefault(td.types[0]);
          if (v && v.k !== 'undef') for (const row of arr.items) if (!row.map.has(c)) row.map.set(c, { name: (arr.columnNames && arr.columnNames.get(c)) || c, value: v });
        }
        return UNDEF;
      }
      case 'количество': case 'count': return this.someUncertain(arr.conds) ? unknown(this.text(node)) : num(arr.items.length);
      case 'итог': case 'total': {
        // The sum of a column over the rows (empty cells count as 0).
        const col = args[0] ? this.oneColumn(arr, this.force(args[0]), node) : null;
        if (!col || arr.conds.some(Boolean)) return unknown(this.text(node));
        let sum = num(0);
        const deep = arr.treeRows && args[1] && this.truth(this.force(args[1])) === true;
        for (const row of deep ? treeRowsOf(arr, true) : arr.items) {
          const f = row.k === 'struct' ? row.map.get(col) : null;
          // A column the tabular section does not store is the form's additional
          // one, which the code fills in ways not followed here: unknown in a row of
          // the data set. A stored column a row leaves out is empty.
          if (!f && row.ofData && arr.columns && !arr.columns.has(col)) return unknown(this.text(node));
          const x = f ? this.force(f.value) : null;
          if (!f || x.k === 'undef') continue;
          // What is no number adds nothing.
          if (this.strict && (isPrimitive(x) || CONSTANT.has(x.k)) && x.k !== 'num') continue;
          if (x.k !== 'num') return unknown(this.text(node));
          sum = decOp('+', sum, x);
        }
        return sum;
      }
      case 'найтистроки': case 'findrows': {
        // The rows whose columns hold all the values of the filter structure.
        const filter = this.force(args[0] || UNDEF);
        if (arr.treeRows) {
          const deep = args[1] ? this.force(args[1]) : FALSE;
          if (filter.k !== 'struct' || deep.k !== 'bool') return unknown(this.text(node));
          this.checkFilter(arr, filter, node);
          const found = [];
          for (const row of treeRowsOf(arr, deep.v)) {
            let all = true;
            for (const [k, f] of filter.map) {
              const eq = equalValues(this.force(cellOf(row, k)), this.force(f.value));
              if (eq === null) return unknown(this.text(node));
              if (!eq) { all = false; break; }
            }
            if (all) found.push(row);
          }
          return { k: 'array', items: found, conds: found.map(() => null) };
        }
        if (!arr.valueTable && !arr.tabular || filter.k !== 'struct') return unknown(this.text(node));
        this.checkFilter(arr, filter, node);
        // By an empty structure nothing is found.
        if (this.strict && arr.valueTable && !arr.part && !filter.map.size && !filter.open) return { k: 'array', items: [], conds: [] };
        const found = [];
        for (const row of arr.items) {
          let all = true;
          for (const [k, f] of filter.map) {
            const eq = equalValues(this.force(cellOf(row, k)), this.force(f.value));
            if (eq === null) return unknown(this.text(node));
            if (!eq) { all = false; break; }
          }
          if (all) found.push(row);
        }
        return { k: 'array', items: found, conds: found.map(() => null) };
      }
      case 'найтипоидентификатору': case 'findbyid':
        if (this.strict && arr.valueList) return arr.items.find((x) => { const id = args[0] && this.force(args[0]); return id && sameValue(this.listItemId(arr, x), id.k === 'num' ? num(Math.trunc(id.v)) : id); }) || UNDEF;
        return args[0] && args[0].k === 'num' ? arr.items[args[0].v] || UNDEF : unknown(this.text(node));
      // No dialog where a value is computed.
      case 'выбратьстроку': case 'chooserow': if (this.strict && arr.valueTable) { if (args[1] && !args[1].omitted && !['struct', 'undef', 'unknown'].includes(args[1].k)) this.fail("Несоответствие типов (параметр номер '2')", node); return UNDEF; } return unknown(this.text(node));
      case 'получить': case 'get': return args[0] && args[0].k === 'num' ? arr.items[Math.floor(args[0].v)] || UNDEF : unknown(this.text(node));
      case 'установить': case 'set': {
        const i = args[0] && this.force(args[0]);
        if (!i) return unknown(this.text(node));
        this.setByMethod(arr, i, args[1] || UNDEF, node);
        return UNDEF;
      }
      // Under an unknown condition a removal may not happen: the data keeps its
      // rows (a known branch pushes no condition, so this.cond holds only unknowns).
      case 'очистить': case 'clear':
        if (this.cond.length) { this.note('assumption', 'очистка коллекции по условию не применена: ' + this.text(node)); return UNDEF; }
        arr.items.length = 0; arr.conds.length = 0; return UNDEF;
      case 'найти': case 'find': {
        if (arr.queryParams) {
          const name = this.force(args[0] || UNDEF);
          if (name.k !== 'str') return unknown(this.text(node));
          return arr.items.find((p) => String(this.force(p.props.get('имя')).v).toLowerCase() === name.v.toLowerCase()) || UNDEF;
        }
        // A value tree: the first row (the rows below too, when asked) whose column holds the value.
        if (arr.treeRows) {
          const cols = args[1] ? this.force(args[1]) : null;
          const deep = args[2] ? this.force(args[2]) : FALSE;
          if ((cols && cols.k !== 'str' && cols.k !== 'undef') || deep.k !== 'bool' || this.someUncertain(arr.conds)) return unknown(this.text(node));
          const names = cols && cols.k === 'str' ? this.columnList(arr, cols.v, node) : [...arr.columns.keys()].filter((c) => c !== ANY_COLUMN);
          const value = this.force(args[0] || UNDEF);
          let unsure = arr.columns.has(ANY_COLUMN);
          for (const row of treeRowsOf(arr, deep.v)) for (const c of names) {
            const eq = equalValues(this.force(cellOf(row, c)), value);
            if (eq === true) return row;
            if (eq === null) unsure = true;
          }
          return unsure ? unknown(this.text(node)) : UNDEF;
        }
        // A value table: the first row whose column (of the listed ones) holds the value.
        if (((arr.valueTable || arr.part) && args[1]) || (arr.valueTable && arr.columns && !arr.columns.has(ANY_COLUMN) && !this.someUncertain(arr.conds))) {
          const cols = args[1] ? this.force(args[1]) : UNDEF;
          if (cols.k !== 'str' && cols.k !== 'undef') return unknown(this.text(node));
          // Without columns: all of them.
          const names = cols.k === 'str' && cols.v.trim() ? this.columnList(arr, cols.v, node) : [...arr.columns.keys()];
          const value = this.force(args[0] || UNDEF);
          let unsure = false;
          for (const row of arr.items) for (const c of names) {
            const f = row.k === 'struct' && row.map.get(c);
            const eq = equalValues(f ? this.force(f.value) : arr.part ? this.force(cellOf(row, c)) : UNDEF, value);
            if (eq === true) return row;
            if (eq === null) unsure = true;
          }
          return unsure ? unknown(this.text(node)) : UNDEF;
        }
        // Rows of a value tree the adapters build (Источники.Строки): the same by row fields.
        const columns = args[1] && this.force(args[1]);
        if (columns && columns.k === 'str' && arr.items.every((x) => x.k === 'rec')) {
          const names = columns.v.split(',').map((c) => c.trim().toLowerCase()).filter(Boolean);
          const value = this.force(args[0]);
          const hits = arr.items.map((x) => names.map((c) => (x.props.has(c) ? equalValues(this.force(x.props.get(c)), value) : false)));
          const i = hits.findIndex((h) => h.some((r) => r === true));
          if (i >= 0) return arr.items[i];
          return hits.every((h) => h.every((r) => r === false)) ? UNDEF : unknown(this.text(node));
        }
        const same = (x, y) => { x = this.force(x); y = this.force(y || UNDEF); return (x.k === 'bool' && y.k === 'num') || (x.k === 'num' && y.k === 'bool') ? false : equalValues(x, y); };
        const i = arr.items.findIndex((x) => same(x, args[0]) === true);
        if (i >= 0) return num(i);
        return arr.items.every((x) => same(x, args[0]) === false) ? UNDEF : unknown(this.text(node));
      }
      case 'удалить': case 'delete':
        if (this.cond.length) {
          this.note('assumption', 'удаление из коллекции по условию не применено: ' + this.text(node));
          // In a run what is removed on one path is there on the other one only.
          const at = !this.strict || !args[0] ? -1 : args[0].k === 'num' ? Math.floor(args[0].v) : arr.items.indexOf(args[0]);
          if (at >= 0 && at < arr.items.length) arr.conds[at] = [...(arr.conds[at] || []), negate(this.cond.length === 1 ? this.cond[0] : this.cond.map((c) => '(' + c + ')').join(' И '))];
          return UNDEF;
        }
        {
          // Удалить(Индекс) or Удалить(Строка): the row itself is found by identity.
          const at = args[0] && args[0].k === 'num' ? Math.floor(args[0].v) : arr.items.indexOf(args[0]);
          if (Number.isInteger(at) && at >= 0 && at < arr.items.length) { arr.items.splice(at, 1); arr.conds.splice(at, 1); }
          else this.note('assumption', 'удаление из коллекции не применено: ' + this.text(node));
        }
        return UNDEF;
      case 'вграница': case 'ubound': return num(arr.items.length - 1);
      // Индекс(Строка): the row's place in the table, -1 when it is not there.
      case 'индекс': case 'indexof': {
        if (!args[0]) return unknown(this.text(node));
        const x = this.force(args[0]);
        const i = indexOfValue(arr.items, x);
        return i < 0 && isUnknownValue(x) ? unknown(this.text(node)) : num(i);
      }
      // A value table's copies: the columns only, or the rows with them (of the
      // listed columns when given).
      // Выгрузить(Отбор, Колонки) of a tabular section or a form's collection: a value table, as Скопировать.
      case 'выгрузитьколонки': case 'unloadcolumns':
      case 'скопироватьколонки': case 'copycolumns': case 'скопировать': case 'copy': case 'выгрузить': case 'unload': {
        if (!arr.valueTable && !arr.tabular) return unknown(this.text(node));
        if (l === 'выгрузить') l = 'скопировать';
        if (l === 'unload') l = 'copy';
        const names = args[l === 'скопировать' || l === 'copy' ? 1 : 0];
        if (this.strict && arr.valueTable && names && this.force(names).k !== 'undef' && this.force(names).k !== 'str' && (isPrimitive(this.force(names)) || isCollection(this.force(names)))) this.fail('Неверное имя колонки', node);
        const list = names && this.force(names).k === 'str' && this.force(names).v.trim() ? this.columnList(arr, this.force(names).v, node) : null;
        const columns = list && this.strict ? new Map(list.filter((c) => (arr.columns || new Map()).has(c)).map((c) => [c, arr.columns.get(c)])) : new Map([...(arr.columns || new Map())].filter(([c]) => !list || list.includes(c)));
        // A section of the form's object is put out with the numbers its rows had when read, last of all.
        const ofForm = dbOn(this) && arr.tabular && !arr.valueTable && !arr.part && !arr.set && columns.size && (arr.columns || columns).has('номерстроки'), source = ofForm && !columns.has('исходныйномерстроки') && (!list || list.includes('исходныйномерстроки'));
        if (source) columns.set('исходныйномерстроки', 'xs:decimal');
        // Выгрузить() of an object's tabular section has the numbers of the rows first.
        const line = arr.part && !arr.set && (!list || list.includes('номерстроки'));
        if (line) { const rest = [...columns]; columns.clear(); columns.set('номерстроки', 'xs:decimal'); for (const [c, t] of rest) columns.set(c, t); }
        const copy = { k: 'array', items: [], conds: [], tabular: true, valueTable: true, columns, columnNames: line ? new Map([['номерстроки', 'НомерСтроки'], ...arr.columnNames]) : source ? new Map([...(arr.columnNames || []), ['исходныйномерстроки', 'ИсходныйНомерСтроки']]) : arr.columnNames, columnTypes: line ? new Map([['номерстроки', { k: 'typedesc', types: ['Число'], text: 'Число' }], ...(arr.columnTypes || [])]) : arr.columnTypes, typeUnknown: arr.typeUnknown, typeHas: arr.typeHas };
        if (l === 'скопировать' || l === 'copy') {
          // Скопировать(Отбор): the rows whose cells equal the structure's values;
          // Скопировать(МассивСтрок): those rows.
          const by = args[0] ? this.force(args[0]) : UNDEF;
          let keep = null;
          if (this.strict && by.k === 'struct' && !by.isMap && arr.valueTable && !arr.part) this.checkFilter(arr, by, node);
          if (this.strict && by.k === 'struct' && !by.isMap && !by.open && !by.map.size && arr.valueTable && !arr.part) return copy;
          if (by.k === 'struct' && !by.isMap && !by.open && !this.someUncertain(arr.conds)) {
            keep = [];
            for (const row of arr.items) {
              let all = true;
              for (const [k, f] of by.map) {
                const eq = row.k === 'struct' ? equalValues(this.force(cellOf(row, k)), this.force(f.value)) : null;
                if (eq === null) return unknown(this.text(node));
                if (!eq) { all = false; break; }
              }
              keep.push(all);
            }
          } else if (this.strict && by.k === 'array' && !by.valueTable && arr.valueTable && !arr.part && by.items.some((x) => { const v = this.force(x); return isPrimitive(v) || (v.k === 'struct' && !arr.items.includes(v)); })) this.fail("Недопустимое значение параметра (параметр номер '1')", node);
          else if (by.k === 'array' && !by.valueTable) keep = arr.items.map((row) => by.items.includes(row));
          else if (by.k !== 'undef') return unknown(this.text(node));
          arr.items.forEach((row, i) => {
            if (row.k !== 'struct' || (keep && !keep[i])) return;
            const map = new Map([...row.map].filter(([c]) => !list || list.includes(c)).map(([c, f]) => [c, { ...f }]));
            if (line) map.set('номерстроки', { name: 'НомерСтроки', value: this.lineNumber(row) || unknown(this.text(node)) });
            // What the form's data cannot keep (Null) is the empty value of the column too.
            if (ofForm) for (const [c, f] of map) if (f.value && this.force(f.value).k === 'null') map.delete(c);
            if (ofForm) for (const [c, type] of columns) if (!map.has(c) && type && !(arr.columnTypes && arr.columnTypes.has(c))) { const v = this.typedDefault(type) || emptyOfType(type); if (v !== EMPTY_REF) map.set(c, { name: (arr.columnNames && arr.columnNames.get(c)) || c, value: v }); }
            if (ofForm && arr.columnTypes) for (const [c, td] of arr.columnTypes) if (!map.has(c) && columns.has(c) && td && td.k === 'typedesc' && td.types.length === 1) { const v = adjustValue(td, UNDEF) || this.typedDefault(td.types[0]); if (v && v.k !== 'undef') map.set(c, { name: (arr.columnNames && arr.columnNames.get(c)) || c, value: v }); }
            if ((ofForm || (arr.set && dbOn(this))) && columns.has('номерстроки')) map.set('номерстроки', { name: 'НомерСтроки', value: num(i + 1) });
            if (source) map.set('исходныйномерстроки', { name: 'ИсходныйНомерСтроки', value: num(row.readAs || 0) });
            copy.items.push(ownRow(copy, this.born({ k: 'struct', map, columns })));
            copy.conds.push(arr.conds[i]);
          });
        }
        return copy;
      }
      // ЗаполнитьЗначения(Значение, "Колонка1, Колонка2"): every row (all columns when none given).
      case 'заполнитьзначения': case 'fillvalues': {
        if (!arr.valueTable && !arr.tabular) return unknown(this.text(node));
        const value = this.force(args[0] || UNDEF);
        const names = args[1] && this.force(args[1]).k === 'str' && this.force(args[1]).v.trim() ? this.columnList(arr, this.force(args[1]).v, node, true)
          : [...(arr.columns || new Map()).keys()];
        for (const row of arr.items) if (row.k === 'struct') for (const n of names) { const td = this.strict && this.cellType(row, n.toLowerCase()); this.setField(row, n.toLowerCase(), { name: n, value: (td && this.converted(td, value)) || value }); }
        return UNDEF;
      }
      // Свернуть("Группы", "Суммы"): a row per distinct group, the sums added up.
      case 'свернуть': case 'groupby': {
        if (!(arr.valueTable || arr.tabular) || arr.conds.some(Boolean)) return unknown(this.text(node));
        if (this.strict && arr.valueTable && !arr.part) for (const a of args.slice(0, 2)) { const x = a && this.force(a); if (x && x.k !== 'str' && x.k !== 'undef' && (isPrimitive(x) || isCollection(x) || ['type', 'typedesc'].includes(x.k))) this.fail('Неверное имя колонки', node); }
        const cols = (i) => (args[i] && this.force(args[i]).k === 'str' ? this.columnList(arr, this.force(args[i]).v, node) : []);
        const groups = cols(0);
        const sums = cols(1);
        const out = new Map();
        for (const row of arr.items) {
          const key = groups.map((c) => { const x = this.force(cellOf(row, c)); return x.k === 'num' && x.d !== undefined ? decText(x.d, x.s, '.', '') : show(x); }).join('|');
          if (groups.some((c) => ['unknown', 'lazy', 'data'].includes(this.force(cellOf(row, c)).k))) return unknown(this.text(node));
          let g = out.get(key);
          if (!g) {
            g = this.born({ k: 'struct', map: new Map(), columns: null });
            for (const c of groups) g.map.set(c, { name: c, value: this.force(cellOf(row, c)) });
            for (const c of sums) g.map.set(c, { name: c, value: num(0), sum: true });
            out.set(key, g);
          }
          for (const c of sums) {
            const x = this.force(cellOf(row, c));
            const acc = g.map.get(c).value, td = arr.columnTypes && arr.columnTypes.get(c), own = td && td.types.length === 1 ? td.types[0].toLowerCase() : '';
            // Numbers add up, a string or a date adds nothing; a column of strings adds the numbers they hold, one of
            // booleans is Истина when a row has it (1C 8.3.27).
            const add = x.k === 'num' ? x : x.k === 'bool' ? num(Number(x.v)) : x.k === 'str' ? (own === 'строка' && numberOf(x)) || num(0) : ['undef', 'null', 'date', 'mdenum', 'enum'].includes(x.k) && !x.mock ? num(0) : null;
            g.map.get(c).value = add !== null && acc.k === 'num' ? decOp('+', acc, add) : unknown(c);
          }
        }
        // The sum goes into the column by its type: that of references gets the empty one.
        for (const g of out.values()) for (const c of sums) { const cell = g.map.get(c), td = arr.columnTypes && arr.columnTypes.get(c), v = td && KNOWN.has(cell.value.k) ? adjustValue(td, cell.value) : null; g.map.set(c, { name: cell.name, value: v || cell.value }); }
        // A tabular section keeps the columns it has: those neither grouped nor summed are empty cells of their type.
        if (this.strict && arr.part && arr.columnTypes) for (const g of out.values()) for (const [c, td] of arr.columnTypes) {
          if (g.map.has(c) || c === 'номерстроки') continue;
          const one = td && td.types && td.types.length === 1 ? td.types[0] : '', v = td && td.types ? (one ? this.typedDefault(one) || emptyOfType(one) : UNDEF) : null;
          if (v) g.map.set(c, { name: (arr.columnNames && arr.columnNames.get(c)) || c, value: v });
        }
        if (!arr.part) arr.columns = new Map((this.strict && arr.columns ? [...arr.columns.keys()].filter((c) => groups.includes(c) || sums.includes(c)) : [...groups, ...sums]).map((c) => [c, (arr.columns && arr.columns.get(c)) || '']));
        arr.items.length = 0; arr.conds.length = 0;
        for (const g of out.values()) { g.columns = arr.columns; arr.items.push(ownRow(arr, g)); arr.conds.push(null); }
        return UNDEF;
      }
      // Сортировать("Порядок Возр, Представление Убыв") over values the analysis knows.
      case 'сортировать': case 'sort': {
        if (this.strict && (arr.valueTable || arr.treeRows) && !arr.part && args[0] && this.force(args[0]).k !== 'str' && this.force(args[0]).k !== 'undef' && (isPrimitive(this.force(args[0])) || isCollection(this.force(args[0])) || ['type', 'typedesc'].includes(this.force(args[0]).k))) this.fail('Неверное имя колонки', node);
        if (!(arr.valueTable || arr.tabular) || !args[0] || this.force(args[0]).k !== 'str') return UNDEF;
        if (this.strict && !this.force(args[0]).v.trim()) this.fail("Недопустимое значение параметра (параметр номер '1')", node);
        const keys = this.force(args[0]).v.split(',').map((x) => x.trim().split(/\s+/)).filter((x) => x[0]).map(([c, dir]) => ({ c: c.toLowerCase(), desc: /^(убыв|desc)/i.test(dir || '') }));
        if (this.strict) for (const k of keys) this.columnList(arr, k.c, node);
        // Each row's keys read once, not at every comparison; a key of no order leaves the rows as they are.
        const order = [];
        for (let i = 0; i < arr.items.length; i++) {
          const row = arr.items[i], values = [];
          for (const k of keys) {
            const x = this.force(cellOf(row, k.c));
            if (!(x.k in SORT_RANK)) return UNDEF;
            values.push(x);
          }
          order.push({ row, i, cond: arr.conds[i], keys: values });
        }
        order.sort((a, b) => {
          for (let j = 0; j < keys.length; j++) {
            const r = compareValues(a.keys[j], b.keys[j]);
            if (r) return keys[j].desc ? -r : r;
          }
          return a.i - b.i;
        });
        arr.items.splice(0, arr.items.length, ...order.map((o) => o.row));
        arr.conds.splice(0, arr.conds.length, ...order.map((o) => o.cond));
        if (arr.treeRows && args[1] && this.truth(this.force(args[1])) === true) for (const row of arr.items) if (row.treeChildren) this.collectionMethod(row.treeChildren, l, node, args);
        return UNDEF;
      }
      // ЗагрузитьКолонку(Массив, Колонка): the array's values in the first rows, one each.
      case 'загрузитьколонку': case 'loadcolumn': {
        const from = this.force(args[0] || UNDEF);
        const col = args[1] ? (this.strict ? this.oneColumn(arr, this.force(args[1]), node) : this.force(args[1]).k === 'str' ? this.force(args[1]).v : null) : null;
        if (!col || !(arr.valueTable || arr.tabular) || from.k !== 'array' || this.someUncertain(arr.conds) || this.someUncertain(from.conds)
          || (!this.strict && from.items.length > arr.items.length)) return unknown(this.text(node));
        from.items.slice(0, arr.items.length).forEach((x, i) => { const row = arr.items[i]; if (row.k === 'struct') { const td = this.strict && this.cellType(row, col.toLowerCase()); this.setField(row, col.toLowerCase(), { name: col, value: (td && this.converted(td, x)) || x }); } });
        return UNDEF;
      }
      // Сдвинуть(Строка или индекс, Смещение): the row moves among the rows.
      case 'сдвинуть': case 'move': {
        const what = this.force(args[0] || UNDEF);
        const by = this.force(args[1] || UNDEF);
        const i = what.k === 'num' ? what.v : arr.items.indexOf(what);
        const j = by.k === 'num' ? i + by.v : NaN;
        if (!Number.isInteger(i) || !Number.isInteger(j) || i < 0 || i >= arr.items.length || this.someUncertain(arr.conds) || this.cond.length) return unknown(this.text(node));
        if (j < 0 || j >= arr.items.length) this.fail(arr.valueList ? "Недопустимое значение параметра (параметр номер '2')" : 'Неправильное смещение внутри коллекции', node);
        const [item] = arr.items.splice(i, 1);
        const [cond] = arr.conds.splice(i, 1);
        arr.items.splice(j, 0, item);
        arr.conds.splice(j, 0, cond);
        if (arr.ofItem) this.emitChoiceList(arr, node);
        return UNDEF;
      }
      case 'выгрузитьколонку': case 'unloadcolumn': {
        const at = args[0] && this.force(args[0]);
        const col = at ? this.oneColumn(arr, at, node) : null;
        if (!col || !(arr.valueTable || arr.tabular)) return unknown(this.text(node));
        const items = arr.items.map((row) => cellOf(row, col));
        return { k: 'array', items, conds: [...arr.conds] };
      }
      default:
        if (this.strict && !arr.valueTable && !arr.tabular && !arr.valueList && !arr.ofItem && !arr.dcsItems) this.fail('Метод объекта не обнаружен (' + node.callee.name + ')', node);
        return unknown(this.text(node));
    }
  }

  // The names of columns a parameter lists, lower case: one the table does not have raises.
  columnList(arr, text, node, plainNames = false) {
    const names = text.split(',').map((x) => x.trim()).filter(Boolean);
    if (this.strict && arr.columns && !arr.columns.has(ANY_COLUMN) && !arr.part && !arr.ofItem) {
      for (const c of names) if (!arr.columns.has(c.toLowerCase())) this.fail('Неверное имя колонки', node);
    }
    return plainNames ? names : names.map((x) => x.toLowerCase());
  }
  // The filter of НайтиСтроки: its keys are columns.
  checkFilter(arr, filter, node) { if (filter.k === 'struct' && !filter.isMap && !filter.open) for (const c of filter.map.keys()) this.columnList(arr, c, node); }
  // One column by its name or number; an unknown one raises.
  oneColumn(arr, x, node) {
    const known = arr.columns && !arr.columns.has(ANY_COLUMN), all = known ? [...arr.columns.keys()] : [];
    const col = x.k === 'str' ? x.v.trim().toLowerCase() : x.k === 'num' && known ? all[Math.floor(x.v)] : null;
    if (this.strict && known && !arr.part && ['str', 'num'].includes(x.k) && !all.includes(col)) {
      this.fail("Недопустимое значение параметра (параметр номер '1') (Колонка не принадлежит коллекции)", node);
    }
    return col;
  }

  // ПолучитьКоличествоИспользуемых() of a filter (8.5.4): its items on, those of a group off left out, groups not counted.
  usedFilterItems(s) {
    const all = s.map.get('элементы');
    const list = all && this.force(all.value);
    if (!list || !list.dcsItems || this.someUncertain(list.conds)) return null;
    let n = 0;
    for (const x of list.items) {
      const item = this.force(x);
      if (!item || !item.map) return null;
      const f = item.map.get('использование');
      const on = f ? this.force(f.value) : TRUE;
      if (on.k !== 'bool' || (f && !this.certain(f.cond))) return null;
      if (!on.v) continue;
      const more = item.map.has('элементы') ? this.usedFilterItems(item) : 1;
      if (more == null) return null;
      n += more;
    }
    return n;
  }

  // An element of a value list keeps the number it was made with.
  listItemId(list, item) {
    if (item.itemId == null) Object.defineProperty(item, 'itemId', { value: (this.listIds = (this.listIds || 0) + 1), enumerable: false });
    return num(item.itemId);
  }
  // The column a place in a row of a value table or a tree is of; '' for another key, a table not known.
  cellPlace(s, key, node) {
    const t = s.owner;
    if (!this.strict || key.k !== 'num' || !t || !(t.valueTable || t.treeRows) || t.part || t.set || !s.columns || s.columns.has(ANY_COLUMN)) return '';
    const c = [...s.columns.keys()][Math.floor(key.v)];
    if (c === undefined) this.fail('Значение индекса выходит за границы диапазона', node);
    return c;
  }

  structMethod(s, l, node) {
    if ((l === 'получитьколичествоиспользуемых' || l === 'getusedcount') && /^ОтборКомпоновки/.test(s.dcsType || '')) { const n = this.usedFilterItems(s); return n == null ? unknown(this.text(node)) : num(n); }
    if (this.strict && s.fixed && FIXED_CHANGES.test(l)) this.fail('Метод объекта не обнаружен (' + node.callee.name + ')', node);
    // A row of a value table: its table.
    if (s.owner && s.owner.treeRows) {
      if (l === 'уровень' || l === 'level') { let n = 0; for (let r = s.owner.parentRow; r; r = r.owner.parentRow) n++; return num(n); }
      if (l === 'владелец' || l === 'owner') return s.owner.tree;
    }
    if ((l === 'владелец' || l === 'owner') && s.owner) return s.owner;
    if (s.owner && s.owner.set && (l === 'моментвремени' || l === 'pointintime')) return dbRowMoment(this, s) || unknown(this.text(node));
    const args = this.argList(node.args);
    const v = (i) => (args[i] && args[i].value) || UNDEF;
    if (s.listItem && this.strict && /^(получитьидентификатор|getid)$/.test(l)) return this.listItemId(null, s);
    switch (l) {
      case 'получитьидентификатор': case 'getid': {
        if (s.stoppedRowId) return s.stoppedRowId;
        // A row of a tabular section: its place in the collection.
        for (const d of this.dataValues.values()) {
          const i = d.value && d.value.k === 'array' ? d.value.items.indexOf(s) : -1;
          if (i >= 0) return num(i);
        }
        return unknown(this.text(node));
      }
      case 'вставить': case 'insert': {
        // A structure's key loses its leading and trailing blanks (spaces, tabs,
        // line feeds — checked in 1C); that of Свойство and Удалить too, [] takes the text as given.
        let key = v(0);
        if (!s.isMap && key.k === 'str' && key.v !== key.v.trim()) key = str(key.v.trim());
        // A key of another type is its text.
        if (this.strict && !s.isMap && !s.dcsType && !s.ofData && (isPrimitive(key) || key.k === 'undef') && !key.mock && key.k !== 'str') key = str(this.stringOf(key) ?? '');
        const name = key.k === 'str' ? key.v : show(key);
        if (this.strict && !s.isMap && key.k === 'str' && !isIdentifier(key.v)) this.fail('Задано неправильное имя атрибута структуры', node);
        if (key.k !== 'str' && !s.isMap) s.open = true;
        this.setField(s, this.keyOf(s, key), { name, key, value: v(1) });
        return UNDEF;
      }
      case 'свойство': case 'property': {
        const plainOne = !s.dcsType && !s.ofData && !s.columns && !s.owner && !s.listItem;
        if (this.strict && s.isMap) this.fail('Метод объекта не обнаружен (' + node.callee.name + ')', node);
        const key = v(0).k === 'str' ? str(v(0).v.trim()) : v(0);
        if (this.strict && plainOne && (key.k === 'str' ? !isIdentifier(key.v) : isPrimitive(key) && !isIdentifier((this.stringOf(key) ?? 'А')))) this.fail('Задано неправильное имя атрибута структуры', node);
        if (key.k !== 'str') {
          if (this.strict && !s.isMap && key.k !== 'unknown' && key.k !== 'lazy') { if (args[1] && args[1].ref) args[1].ref(UNDEF); return FALSE; }
          // A key the analysis does not know: the value given back is not known either.
          if (args[1] && args[1].ref) args[1].ref(unknown(this.text(node.args[1] || node)));
          return unknown(this.text(node));
        }
        const f = s.map.get(key.v.toLowerCase());
        if (args[1] && args[1].ref) args[1].ref(f ? f.value : UNDEF);
        // A key added under a condition this path is not under may be missing.
        if (f && !this.certain(f.cond)) return unknown(this.text(node));
        return bool(!!f);
      }
      case 'получить': case 'get': {
        const key = v(0);
        if (s.isMap) return this.mapGet(s, key, node);
        if (this.strict && !s.dcsType && !s.ofData && !s.columns && !s.owner) this.fail('Метод объекта не обнаружен (' + node.callee.name + ')', node);
        const place = this.cellPlace(s, key, node);
        if (place) return this.getMember(s, place, place, node);
        const f = s.map.get(this.keyOf(s, key));
        return f ? f.value : UNDEF;
      }
      case 'установить': case 'set': {
        const place = this.cellPlace(s, v(0), node);
        if (!place) return unknown(this.text(node));
        this.setMember(s, (s.owner.columnNames && s.owner.columnNames.get(place)) || place, place, v(1), node);
        return UNDEF;
      }
      case 'количество': case 'count':
        return this.someUncertain([...s.map.values()].map((f) => f.cond)) ? unknown(this.text(node)) : num(s.map.size);
      case 'удалить': case 'delete': {
        const key = !s.isMap && v(0).k === 'str' ? str(v(0).v.trim()) : v(0);
        if (this.strict && !s.isMap && !s.dcsType && (key.k === 'str' ? !isIdentifier(key.v) : isPrimitive(key) && !isIdentifier((this.stringOf(key) ?? 'А')))) this.fail('Задано неправильное имя атрибута структуры', node);
        if (key.k === 'str' || s.isMap) this.jdelete(s.map, this.keyOf(s, key), 'struct');
        return UNDEF;
      }
      case 'очистить': case 'clear': for (const k of [...s.map.keys()]) this.jdelete(s.map, k, 'struct'); return UNDEF;
      default:
        if (this.strict && !s.dcsType && !s.ofData && !s.columns && !s.owner) this.fail('Метод объекта не обнаружен (' + node.callee.name + ')', node);
        return unknown(this.text(node));
    }
  }

  // A column Найти, Получить gave: its own properties, and the key it is deleted by.
  columnRec(vt, key) {
    const own = this.strict && (vt.columnRecs ||= new Map()), known = own && own.get(key);
    const c = known || this.newRec(vt.ofResult ? 'КолонкаРезультатаЗапроса' : vt.valueTable ? 'КолонкаТаблицыЗначений' : 'КолонкаДереваЗначений');
    if (own && !known) own.set(key, c);
    c.exactType = true; c.shown = c.type;
    if (this.strict && !c.props.has('ширина')) c.props.set('ширина', num((vt.columnWidths && vt.columnWidths.get(key)) || 0));
    for (const [l, f] of columnItems({ ...vt, columns: new Map([[key, vt.columns.get(key)]]) })[0].map) c.props.set(l, f.value);
    c.columnKey = key; c.columnOf = vt;
    return c;
  }

  // Колонки.Удалить(), Очистить(), Индекс(), Получить(), Сдвинуть() of a table whose columns are known; undefined: another method, or not known.
  columnsMethod(vt, l, args) {
    if (vt.columns.has(ANY_COLUMN)) return undefined;
    const names = [...vt.columns.keys()], at = args[0];
    const index = !at ? -1 : at.k === 'num' ? at.v : at.k === 'str' ? names.indexOf(at.v.toLowerCase()) : at.columnKey ? names.indexOf(at.columnKey) : at.k === 'struct' && at.map.has('имя') ? names.indexOf(String(this.force(at.map.get('имя').value).v).toLowerCase()) : -1;
    if (this.strict && !this.cond.length) {
      const none = /^(удалить|delete|сдвинуть|move)$/.test(l) && !names[Math.floor(index)];
      if (/^(получить|get)$/.test(l) && at && at.k === 'num' && !names[Math.floor(index)]) this.fail('Значение индекса выходит за границы диапазона', this.stmtNode || null);
      if (none) this.fail("Недопустимое значение параметра (параметр номер '1') (Колонка не принадлежит коллекции)", this.stmtNode || null);
      if (/^(сдвинуть|move)$/.test(l) && args[1] && args[1].k === 'num' && (index + args[1].v < 0 || index + args[1].v >= names.length)) this.fail('Неправильное смещение внутри коллекции', this.stmtNode || null);
    }
    if (l === 'получить' || l === 'get') return names[index] ? this.columnRec(vt, names[index]) : undefined;
    if (l === 'индекс' || l === 'indexof') return num(index);
    if (this.cond.length) return undefined;
    const drop = (c) => { vt.columns.delete(c); if (vt.columnRecs) vt.columnRecs.delete(c); for (const r of vt.items || []) if (r.k === 'struct') this.jdelete(r.map, c, 'struct'); };
    if (l === 'очистить' || l === 'clear') { names.forEach(drop); return UNDEF; }
    if (l === 'удалить' || l === 'delete') { if (!names[index]) return undefined; drop(names[index]); return UNDEF; }
    if ((l === 'сдвинуть' || l === 'move') && names[index] && args[1] && args[1].k === 'num') {
      const all = [...vt.columns], [own] = all.splice(index, 1);
      all.splice(index + args[1].v, 0, own);
      vt.columns.clear();
      for (const [c, t] of all) vt.columns.set(c, t);
      return UNDEF;
    }
    return undefined;
  }

  // A query the data set answers: the attributes of one object by its reference
  // (ВЫБРАТЬ Т.Поле КАК Имя ИЗ Справочник.X КАК Т ГДЕ Т.Ссылка = &Параметр).
  // Any other query stays unknown. undefined: not a query method.
  queryMethod(rec, l, args) {
    if (rec.isTree && this.strict && !rec.holder.columns.has(ANY_COLUMN) && /^(скопировать|copy|скопироватьколонки|copycolumns)$/.test(l)) {
      const rows = /^(скопировать|copy)$/.test(l), list = args[rows ? 1 : 0], by = rows && args[0] && args[0].k !== 'undef' ? args[0] : null;
      const names = list && list.k === 'str' && list.v.trim() ? this.columnList({ columns: rec.holder.columns }, list.v, this.stmtNode || null) : null;
      if (!by || by.k === 'array') return treeCopy(this, rec, rows ? (by ? by.items : rec.treeTop.items) : null, names);
    }
    if (rec.type === 'КоллекцияКолонок' && rec.vt) {
      // A column by a name the analysis does not know (Измерение.Имя of a register's
      // metadata): the table may have any column — ANY_COLUMN among its columns.
      if ((l === 'добавить' || l === 'add') && args[0] && args[0].k !== 'str') { rec.vt.columns.set(ANY_COLUMN, ''); return UNDEF; }
      if ((l === 'добавить' || l === 'add') && args[0] && args[0].k === 'str') {
        const td = args[1];
        if (this.strict && (!isIdentifier(args[0].v) || rec.vt.columns.has(args[0].v.toLowerCase()))) this.fail('Неверное имя колонки', this.stmtNode || null);
        if (args[3] && args[3].k === 'num') (rec.vt.columnWidths ||= new Map()).set(args[0].v.toLowerCase(), args[3].v);
        rec.vt.columns.set(args[0].v.toLowerCase(), td && td.k === 'typedesc' && td.types.length === 1 ? td.types[0] : '');
        if (td && td.k === 'typedesc' && td.types.length) (rec.vt.columnTypes ||= new Map()).set(args[0].v.toLowerCase(), td);
        if (args[2] && args[2].k === 'str') (rec.vt.columnTitles ||= new Map()).set(args[0].v.toLowerCase(), args[2].v);
        (rec.vt.columnNames ||= new Map()).set(args[0].v.toLowerCase(), args[0].v);
        if (this.strict && rec.vt.columns.get(args[0].v.toLowerCase())) this.fillColumn(rec.vt.items || (rec.ofTree && rec.ofTree.treeTop ? rec.ofTree.treeTop.items : []), args[0].v.toLowerCase(), rec.vt.columns.get(args[0].v.toLowerCase()));
        return this.strict ? this.columnRec(rec.vt, args[0].v.toLowerCase()) : UNDEF;
      }
      // Вставить(Индекс, Имя, Тип, Заголовок): the same, in its place.
      if ((l === 'вставить' || l === 'insert') && args.length > 1) {
        const vt = rec.vt, before = [...vt.columns];
        this.queryMethod(rec, 'добавить', args.slice(1));
        const added = [...vt.columns].filter(([c]) => !before.some(([b]) => b === c));
        if (args[0] && args[0].k === 'num' && added.length) {
          before.splice(args[0].v, 0, ...added);
          vt.columns.clear();
          for (const [c, t] of before) vt.columns.set(c, t);
        }
        if (this.strict && added.length) return this.columnRec(vt, added[0][0]);
        return UNDEF;
      }
      if (rec.vt.columns.has(ANY_COLUMN) && (l === 'количество' || l === 'count' || l === 'найти' || l === 'find')) return unknown('Колонки.' + l);
      if (l === 'количество' || l === 'count') return num(rec.vt.columns.size);
      if (l === 'найти' || l === 'find') return args[0] && args[0].k === 'str' && rec.vt.columns.has(args[0].v.toLowerCase()) ? this.columnRec(rec.vt, args[0].v.toLowerCase()) : UNDEF;
      return this.columnsMethod(rec.vt, l, args);
    }
    if (rec.type === 'Запрос') {
      if (l === 'установитьпараметр' || l === 'setparameter') {
        if (args[0] && args[0].k === 'str') {
          rec.params.set(args[0].v.toLowerCase(), args[1] || UNDEF, args[0].v);
          (rec.paramNames ||= new Map()).set(args[0].v.toLowerCase(), args[0].v);
        }
        return UNDEF;
      }
      if (l === 'выполнить' || l === 'execute') {
        const text = rec.props.get('текст') || rec.props.get('text');
        if (this.strict && (!text || (text.k === 'str' && !text.v.trim()))) this.fail('{(1, 1)}: Ожидается выражение "ВЫБРАТЬ"', this.stmtNode || null);
        const ran = this.mockQuery(rec, text);
        // Of a package: the last ВЫБРАТЬ without ПОМЕСТИТЬ, whatever tables are made and dropped after it (checked in 1C 8.3.27).
        if (ran) return ran.findLast((r) => r && !r.placed) || ran[ran.length - 1] || UNDEF;
        if (this.strict && text && text.k === 'str' && sdblCore()) { let e = null; try { parsedQuery(text.v); } catch (x) { e = x; } if (e) this.refuseQuery(text.v, e, this.stmtNode || null); else this.checkQueryTables(text.v, this.stmtNode || null); }
        const rows = text && text.k === 'str' ? this.objectQuery(text.v, rec.params) : null;
        if (rows) return { ...this.newRec('РезультатЗапроса'), result: rows };
        // Asked for (options.queryColumns: text, parameters -> [{ name, td }] | null):
        // a result whose rows are not known, its columns typed by the metadata.
        const columns = text && text.k === 'str' && this.options.queryColumns ? this.options.queryColumns(text.v, rec.params) : null;
        return columns ? { ...this.newRec('РезультатЗапроса'), queryColumns: columns } : unknown('Запрос.Выполнить()');
      }
      // НайтиПараметры: the parameters of the text, in their order (outside strings and comments).
      if (l === 'найтипараметры' || l === 'findparameters') {
        const text = rec.props.get('текст') || rec.props.get('text');
        if (this.strict && text && text.k === 'str' && !text.v.trim()) this.fail('{(1, 1)}: Ожидается выражение "ВЫБРАТЬ"', this.queryNode || null);
        const q = text && text.k === 'str' ? queryText(text.v) : null;
        if (!q) return unknown('Запрос.НайтиПараметры()');
        // By the alphabet, as 1C gives them.
        const items = (this.strict ? [...q.params].sort((x, y) => (x.toLowerCase() < y.toLowerCase() ? -1 : 1)) : q.params).map((name) => {
          const p = this.newRec('ОписаниеПараметраЗапроса', 'ОписаниеПараметраЗапроса');
          p.exactType = true;
          p.shown = 'ОписаниеПараметраЗапроса';
          p.props.set('имя', str(name));
          p.props.set('name', str(name));
          return p;
        });
        return { k: 'array', items, conds: items.map(() => null), queryParams: true };
      }
      // ВыполнитьПакет: a result of each query of the text.
      const inner = l === 'выполнитьпакетспромежуточнымиданными' || l === 'executebatchwithintermediatedata';
      if (inner || l === 'выполнитьпакет' || l === 'executebatch') {
        const text = rec.props.get('текст') || rec.props.get('text');
        const ran = this.mockQuery(rec, text, inner);
        if (ran) return { k: 'array', items: ran.map((r) => r || UNDEF), conds: ran.map(() => null), ranWhole: true };
        if (inner) return undefined;
        const q = text && text.k === 'str' ? queryText(text.v) : null;
        if (!q) return unknown('Запрос.ВыполнитьПакет()');
        const items = q.parts.map((part) => {
          const sub = this.newRec('Запрос', 'Новый Запрос');
          sub.props.set('текст', str(part));
          sub.params = rec.params;
          // The package has not run as a whole: its temporary tables are not known here, neither missing nor to be asked for.
          sub.ofPackage = true;
          return this.queryMethod(sub, 'выполнить', []);
        });
        return { k: 'array', items, conds: items.map(() => null) };
      }
      return undefined;
    }
    // Выгрузить of a result known by its columns: a table with them and no rows the analysis knows of.
    if (rec.type === 'РезультатЗапроса' && rec.queryColumns) {
      if ((l === 'выгрузить' || l === 'unload') && !args.length) {
        const t = { k: 'array', items: [], conds: [], tabular: true, valueTable: true, columns: new Map(), columnNames: new Map(), columnTypes: new Map(), rowsUnknown: true };
        for (const c of rec.queryColumns) {
          const key = c.name.toLowerCase();
          t.columns.set(key, c.td.types.length === 1 ? c.td.types[0] : '');
          t.columnNames.set(key, c.name);
          if (c.td.types.length) t.columnTypes.set(key, c.td);
        }
        return t;
      }
      // Выбрать: a selection whose rows are not known, its fields the result's columns.
      if ((l === 'выбрать' || l === 'select') && !args.length) return { ...this.newRec('ВыборкаИзРезультатаЗапроса'), queryColumns: rec.queryColumns };
      return unknown('РезультатЗапроса.' + l);
    }
    if (rec.type === 'ВыборкаИзРезультатаЗапроса' && rec.queryColumns) return unknown('ВыборкаИзРезультатаЗапроса.' + l);
    if (rec.type === 'РезультатЗапроса' && rec.result) {
      if (l === 'пустой' || l === 'isempty') return bool(rec.result.length === 0);
      if (l === 'выбрать' || l === 'select') return this.selectionOf(rec, null, args) || unknown('РезультатЗапроса.' + l);
      if ((l === 'выгрузить' || l === 'unload') && rec.resultColumns && args[0] && args[0].k === 'enum' && !/\.(Прямой|Linear)$/i.test(args[0].text)) {
        const tree = this.makeValue({ ltype: 'деревозначений', typeName: 'ДеревоЗначений', args: [] });
        for (const c of rec.resultColumns) { tree.holder.columns.set(c.toLowerCase(), ''); (tree.holder.columnNames ||= new Map()).set(c.toLowerCase(), c); }
        const fill = (rows, nodes) => {
          for (const x of nodes) {
            const row = ownRow(rows, this.born({ k: 'struct', columns: rows.columns, map: new Map(rec.resultColumns.map((c) => [c.toLowerCase(), { name: c, value: x.row.get(c.toLowerCase()) }])) }));
            rows.items.push(row); rows.conds.push(null);
            fill(treeChildren(row), nested ? x.children : rec.totals ? rec.totals.rows(x) : []);
          }
        };
        const nested = /(СИерархией|WithHierarchy)$/i.test(args[0].text);
        fill(tree.treeTop, rec.totals ? (nested ? rec.totals.roots : rec.totals.rows(null)) : rec.result.map((row) => ({ row, children: [] })));
        return tree;
      }
      // A result the tables gave: a value table of its columns.
      if ((l === 'выгрузить' || l === 'unload') && rec.resultColumns) {
        const t = { k: 'array', items: [], conds: [], tabular: true, valueTable: true, columns: new Map(rec.resultColumns.map((c) => [c.toLowerCase(), ''])), columnNames: new Map(rec.resultColumns.map((c) => [c.toLowerCase(), c])) };
        // The types the metadata tell; a cell nobody fills is Неопределено, each column takes Null too.
        t.columnTypes = knownColumnTypes([...t.columns.keys()], rec.result, rec.columnTds);
        // Of ПОМЕСТИТЬ: the number of the rows, a number alone (checked in 1C 8.3.27).
        if (rec.placed) t.columnTypes.set('количество', { k: 'typedesc', types: ['Число'], text: 'Число' });
        t.typeUnknown = new Set([...t.columns.keys()].filter((c) => !t.columnTypes.has(c)));
        t.typeHas = new Map([...t.typeUnknown].map((c) => [c, valueTypes(rec.result, c)]));
        for (const r of rec.result) {
          const row = ownRow(t, this.born({ k: 'struct', map: new Map(rec.resultColumns.map((c) => [c.toLowerCase(), { name: c, value: ((v) => (v && v.nestedRows ? this.queryMethod(v, 'выгрузить', []) : v))(r.get(c.toLowerCase())) }])), columns: t.columns }));
          t.items.push(row); t.conds.push(null);
        }
        return t;
      }
      if (l === 'выгрузить' || l === 'unload') return { k: 'array', items: rec.result.map((r) => ({ k: 'struct', map: new Map([...r].map(([k, v]) => [k, { name: k, value: v }])) })), conds: rec.result.map(() => null) };
      return undefined;
    }
    if (rec.type === 'ВыборкаИзРезультатаЗапроса' && rec.rows) {
      // СледующийПоЗначениюПоля holds the records to the values of the fields already walked by; a level (and Следующий
      // after it) starts at the record the outer one stands on. Checked in 1C 8.3.27.
      const held = (levels, at) => at < rec.rows.length && levels.every((f) => this.valuesEqual(rec.rows[at].get(f) || UNDEF, rec.rows[rec.pos].get(f) || UNDEF) === true);
      if ((l === 'следующийпозначениюполя' || l === 'nextbyfieldvalue') && args[0] && args[0].k === 'str') {
        const field = args[0].v.trim().toLowerCase(), was = rec.levels || [], i = was.indexOf(field), outer = i < 0 ? was : was.slice(0, i);
        if (rec.rows.length && !rec.rows[0].has(field)) return this.strict ? this.fail('Неверное значение аргумента', null) : unknown('ВыборкаИзРезультатаЗапроса.' + l);
        let at = rec.pos < 0 ? 0 : i < 0 ? rec.pos : rec.pos + 1;
        if (i >= 0 && rec.pos >= 0 && rec.pos < rec.rows.length) while (held([...outer, field], at)) at++;
        if (at >= rec.rows.length || (rec.pos >= 0 && !held(outer, at))) { if (!outer.length) rec.pos = rec.rows.length; return bool(false); }
        rec.pos = at; rec.levels = [...outer, field]; rec.fresh = true;
        return bool(true);
      }
      if (l === 'следующий' || l === 'next') {
        if (rec.fresh) { rec.fresh = false; return bool(true); }
        if (rec.levels && rec.levels.length && rec.pos >= 0 && rec.pos < rec.rows.length && !held(rec.levels, rec.pos + 1)) return bool(false);
        rec.pos++; return bool(rec.pos < rec.rows.length);
      }
      if ((l === 'получить' || l === 'get') && args[0] && args[0].k === 'num' && rec.columnList) {
        const c = rec.columnList[Math.trunc(args[0].v)], row = rec.rows[rec.pos];
        if (c === undefined && this.strict) this.fail('Значение индекса выходит за границы диапазона', null);
        if (c !== undefined) return row ? row.get(c.toLowerCase()) || UNDEF : UNDEF;
      }
      if (l === 'количество' || l === 'count') return num(rec.rows.length);
      if (l === 'сбросить' || l === 'reset') { rec.pos = -1; rec.levels = null; rec.fresh = false; return UNDEF; }
      const node = rec.nodes ? rec.nodes[rec.pos] : null;
      if (l === 'типзаписи' || l === 'recordtype') {
        if (rec.pos < 0 || rec.pos >= rec.rows.length) return unknown('ВыборкаИзРезультатаЗапроса.' + l);
        return { k: 'enum', text: 'ТипЗаписиЗапроса.' + (!node || node.type === 'detail' ? 'ДетальнаяЗапись' : node.type === 'group' ? 'ИтогПоГруппировке' : node.type === 'hier' ? 'ИтогПоИерархии' : 'ОбщийИтог') };
      }
      if (l === 'группировка' || l === 'group') return str(node ? node.name : '');
      if (l === 'уровень' || l === 'level') return num(node ? node.level : 0);
      // On no record, or walked record by record, there is nothing under it (checked in 1C 8.3.27).
      if ((l === 'выбрать' || l === 'select') && rec.columnList && (rec.pos < 0 || rec.pos >= rec.rows.length || (rec.linear && !args.length))) return { ...this.newRec('ВыборкаИзРезультатаЗапроса'), exactType: true, rows: [], columnList: rec.columnList, pos: -1, linear: true };
      if (l === 'выбрать' || l === 'select') return rec.totals && node ? this.selectionOf(rec, node, args) || unknown('ВыборкаИзРезультатаЗапроса.' + l) : unknown('ВыборкаИзРезультатаЗапроса.' + l);
      // НайтиСледующий(Значение, "Поля") or (Структура): the next record with these values.
      if (l === 'найтиследующий' || l === 'findnext') {
        const names = args[1] && args[1].k === 'str' ? args[1].v.split(',').map((x) => x.trim().toLowerCase()) : null;
        const want = args[0] && args[0].k === 'struct' && !args[0].open ? [...args[0].map].map(([k, f]) => [k, this.force(f.value)]) : names && names.length === 1 ? [[names[0], args[0]]] : null;
        if (!want) return unknown('ВыборкаИзРезультатаЗапроса.' + l);
        const none = this.strict && rec.rows.length ? want.find(([k]) => !rec.rows[0].has(k)) : null;
        if (none) this.fail('Поле не найдено : "' + (names ? args[1].v.trim() : args[0].map.get(none[0]).name) + '"', null);
        for (let i = rec.pos + 1; i < rec.rows.length; i++) {
          const eq = want.map(([k, v]) => equalValues(this.force(rec.rows[i].get(k) || UNDEF), v || UNDEF));
          if (eq.includes(false)) continue;
          if (eq.includes(null)) return unknown('ВыборкаИзРезультатаЗапроса.' + l);
          rec.pos = i;
          return TRUE;
        }
        return FALSE;
      }
      return undefined;
    }
    return undefined;
  }

  // Выбрать(ТипОбхода, Группировки, ЗначенияГруппировок) of a result (node null) or of a record
  // of a selection with totals; null — a way not followed.
  selectionOf(rec, node, args) {
    const [way, names, values] = args;
    const given = (x) => x && !x.omitted && x.k !== 'undef';
    if (given(way) && way.k !== 'enum') return null;
    const all = given(values) && values.k === 'str' && /^(все|all)$/i.test(values.v.trim());
    if (given(values) && !(all && given(names) && names.k === 'str')) return null;
    const plainWay = !given(way) || /\.(Прямой|Linear)$/i.test(way.text);
    let nodes;
    if (!rec.totals) nodes = null;
    else if (plainWay) nodes = node && node.type === 'hier' ? [] : rec.totals.flat(node ? node.children : rec.totals.roots);
    else if (given(names) && (names.k !== 'str' || names.v.includes(','))) return null;
    else {
      const name = given(names) ? names.v.trim() : null;
      const nested = /(СИерархией|WithHierarchy)$/i.test(way.text);
      nodes = all ? rec.totals.every(node, name) : nested ? rec.totals.nested(node, name) : name ? rec.totals.by(node, name) : rec.totals.rows(node);
      if (!nodes) return null;
    }
    return { ...this.newRec('ВыборкаИзРезультатаЗапроса'), exactType: true, rows: nodes ? nodes.map((x) => x.row) : rec.result, columnList: rec.resultColumns || rec.columnList, pos: -1, linear: plainWay, ...(nodes ? { nodes, totals: rec.totals } : {}) };
  }

  // The query run over the data set's tables (mocks.tables, query-run.mjs): a РезультатЗапроса of each
  // query of the package, as a base holding just those rows gives. null — no tables given, the text
  // not known or a construct not evaluated (a note); a table, a field or a parameter not given is
  // asked (queryGaps) and the result stays unknown.
  // inner: a query into a temporary table gives its rows, not their number.
  mockQuery(rec, text, inner = false) {
    if (!text || text.k !== 'str' || (!this.mocks.tables && !this.mocks.generate && !(this.strict && BARE_QUERY(text.v)))) return null;
    const core = sdblCore();
    if (!core) return null;
    let ast;
    try { ast = this.russianAst(text.v, (() => { const m = this.force(rec.props.get('менеджервременныхтаблиц') || rec.props.get('temptablesmanager') || UNDEF); return (m && m.k === 'rec' ? m : rec).mockTemp; })()); } catch (e) { this.note('запрос', 'текст не разобран: ' + (e.message || e)); return null; }
    dbTables(this);
    if (this.mocks.generate) this.tableGenerator ||= new TableGenerator(this.mocks.generate, (name) => this.tableMeta(name));
    const mgr = this.force(rec.props.get('менеджервременныхтаблиц') || rec.props.get('temptablesmanager') || UNDEF);
    const holder = mgr && mgr.k === 'rec' ? mgr : rec;
    const temp = holder.mockTemp || new Map();
    const params = new Map([...(rec.params || new Map())].map(([k, v]) => [k, v]));
    const env = {
      temp,
      inner,
      source: text.v,
      tick: this.options.deadline ? () => { if (Date.now() > this.options.deadline) throw new TimeExceeded(); } : null,
      ownTemp: rec.text === 'Новый Запрос' && !rec.ofPackage && (!mgr || mgr.k === 'undef'),
      table: (key) => this.mockTableSet.get(key) || this.enumTable(key),
      assumed: (name) => this.assumedTable(name),
      absent: (name, field) => dbAbsent(this, name, field),
      partial: (name, field) => dbPartial(this, name, field),
      gone: (ref) => dbGone(this, ref),
      needs: this.needs || null,
      star: this.strict && dbOn(this) ? (name, columns) => dbStar(this, name, columns) : null,
      generator: this.tableGenerator || null,
      param: (name) => {
        if (!params.has(name.toLowerCase())) return undefined;
        const v = this.force(params.get(name.toLowerCase()));
        return v && v.k === 'unknown' ? undefined : v;
      },
      cell: (row, c) => this.force(cellOf(row, c)),
      attribute: (ref, field) => this.objectAttribute(ref.text, field) || undefined,
      meta: (name) => this.tableMeta(name),
      shown: (v, row) => (dbOn(this) && row && !/^перечислен/i.test(v.text) ? dbShown(this, v, row) : this.enumShown(v) ?? this.documentShown(v, row)),
      shownFirst: dbOn(this),
      ownPresentation: (v) => !dbOn(this) && this.ownPresentation(v),
      typeOrder: this.mocks.typeOrder,
      uuid: (t) => this.hostSide().uuidOf(t),
      refId: (t) => refId(this.mocks, t),
      moment: (date, ref) => newMoment(this.hostSide(), date, ref),
    };
    // The types of the columns by the metadata: worked out when a column is asked for its type.
    const before = new Map(temp), given = dosParamTypes(params);
    let typed;
    const types = () => (typed ??= queryPackageColumns(this.russianAst(text.v, before), queryTypeMeta(this.index), given, new Map([...before].map(([k, t]) => [k, t.columnTds ? [...t.columnTds()].map(([name, c]) => ({ ...c, name })) : t.columns.map((name) => ({ name, types: [], quals: null }))]))) || { results: [], temps: new Map() });
    const tdsOf = (columns, names) => new Map((names || (columns || []).map((c) => c.name)).map((n) => [n.toLowerCase(), qrColumnNamed(columns, n)]).filter(([, c]) => c));
    let results;
    try { const reserved = this.strict && queryReservedName(text.v); if (reserved) throw new QueryFailure(reserved); results = runQueryPackage(ast, env); }
    catch (e) {
      if (e instanceof QueryGap) {
        if (rec.ofPackage && e.kind === 'table' && !/[.&]/.test(e.name)) return null;
        (this.queryGaps ||= new Map()).set(e.kind + ':' + e.name.toLowerCase(), { kind: e.kind, name: e.name });
        return null;
      }
      // Values made up for a table without data refuse nothing.
      if (e instanceof QueryFailure && /^Неверные параметры "(НЕ|И|ИЛИ|[-+*/])"/.test(e.message) && this.tableGenerator && this.tableGenerator.tables.size) { this.note('запрос', 'не вычислен по придуманным данным: ' + e.message); return null; }
      if (e instanceof QueryFailure) {
        if (!this.strict) { this.note('запрос', e.message); return null; }
        const outer = 'Ошибка при вызове метода контекста (' + ((this.queryNode && this.queryNode.callee && this.queryNode.callee.name) || 'Выполнить') + ')';
        this.causedFail(outer, e.message, this.queryNode);
      }
      if (e instanceof QueryUnsupported) { this.note('запрос', 'не вычислен по таблицам: ' + e.message); return null; }
      throw e;
    }
    holder.mockTemp = temp;
    for (const [k, t] of temp) if (before.get(k) !== t) t.columnTds = () => tdsOf(types().temps.get(k), t.columns);
    return results.map((r, i) => {
      if (!r) return null;
      // A nested table is a result of its own; Выгрузить() gives it as a value table.
      const nested = (rows) => { for (const row of rows) for (const [k, v] of row) if (v && v.k === 'rows') row.set(k, { ...this.newRec('РезультатЗапроса'), exactType: true, nestedRows: true, result: v.rows, resultColumns: v.columns, columnTds: () => new Map() }); };
      nested(r.rows);
      for (const row of r.totals ? [] : r.rows) for (const [k, v] of row) { const x = ofTable(v); if (x !== v) row.set(k, x); }
      if (!r.totals) return { ...this.newRec('РезультатЗапроса'), exactType: true, result: r.rows, resultColumns: r.columns, columnTds: () => tdsOf(types().results[i]?.columns, r.columns), ...(r.placed ? { placed: true } : {}) };
      const nodes = r.totals.flat(r.totals.roots);
      return { ...this.newRec('РезультатЗапроса'), exactType: true, result: nodes.map((x) => x.row), resultColumns: r.columns, columnTds: () => tdsOf(types().results[i]?.columns, r.columns), totals: r.totals };
    });
  }

  // The attributes of a table of the query (Документ.Заказ) from the configuration: [{ name, types }] | null.
  // The tree of a query, the English names of the platform in it made Russian.
  russianAst(text, temp) {
    return russianQuery(parsedQuery(text), text, (table, l) => (this.tableMeta(table) || []).some((f) => f.name.toLowerCase() === l), (name) => temp && temp.get(name.toLowerCase())?.columns);
  }

  tableMeta(name) {
    const parts = canonRef(name).split('.');
    const dir = parts.length >= 2 && parts.length <= 3 && (COLLECTIONS[parts[0]] || REGISTER_DIRS[parts[0]]);
    if (!dir) return null;
    const own = String(name).split('.');
    try {
      if (/Registers$/.test(dir)) return this.index.registerFields(dir, own[1]);
      const meta = this.index.objectMeta(dir, own[1]);
      if (!meta || own.length === 2) return meta ? meta.attributes : null;
      const part = meta.tabular.find((t) => t.name.toLowerCase() === own[2].toLowerCase());
      return part ? part.attributes : null;
    } catch { return null; }
  }

  objectQuery(text, params) {
    const t = text.replace(/^\s*\|/gm, ' ').replace(/\/\/[^\n]*/g, ' ').replace(/\s+/g, ' ').trim();
    const m = /^ВЫБРАТЬ (?:РАЗРЕШЕННЫЕ )?(?:ПЕРВЫЕ \d+ )?(.+?) ИЗ (Справочник|Документ|ПланВидовХарактеристик|ПланСчетов|ПланВидовРасчета)\.([\wА-Яа-яЁё]+)(?: КАК ([\wА-Яа-яЁё]+))? ГДЕ (?:([\wА-Яа-яЁё]+)\.)?Ссылка = &([\wА-Яа-яЁё]+) ?;?$/i.exec(t);
    if (!m || /[()]/.test(m[1])) return null;
    const alias = (m[4] || m[3]).toLowerCase();
    if (m[5] && m[5].toLowerCase() !== alias) return null;
    const ref = params.get(m[6].toLowerCase());
    if (!ref) return null;
    if (ref.k === 'undef') return [];
    if (ref.k !== 'mdenum') return null;
    const [coll, type] = refSpelling(ref.text).split('.');
    if (refSpelling(m[2] + '.' + m[3]).toLowerCase() !== (coll + '.' + type).toLowerCase()) return [];
    if (!this.objectAttribute(ref.text, 'Ссылка')) return null;
    const row = new Map();
    for (const f of m[1].split(',')) {
      const fm = /^(?:([\wА-Яа-яЁё]+)\.)?([\wА-Яа-яЁё]+)(?: КАК ([\wА-Яа-яЁё]+))?$/i.exec(f.trim());
      if (!fm || (fm[1] && fm[1].toLowerCase() !== alias)) return null;
      const v = this.objectAttribute(ref.text, fm[2]);
      if (!v) return null;
      row.set((fm[3] || fm[2]).toLowerCase(), v);
    }
    return [row];
  }

  // A value of parsed JSON: objects as Структура (Соответствие when asked).
  fromJson(x, asMap) {
    if (x === null) return UNDEF;
    if (typeof x === 'boolean') return bool(x);
    if (typeof x === 'number') return num(x);
    if (typeof x === 'string') return str(x);
    if (x instanceof JsonNumber) return numberIn(x.text);
    if (Array.isArray(x)) return { k: 'array', items: x.map((i) => this.fromJson(i, asMap)), conds: x.map(() => null) };
    const s = this.born({ k: 'struct', isMap: !!asMap, map: new Entries() });
    for (const [name, value] of Object.entries(x)) { const key = str(name); s.map.set(this.keyOf(s, key), { name, key, value: this.fromJson(value, asMap) }); }
    return s;
  }

  recMethod(rec, name, l, node) {
    const args = node.args.map((a) => (a ? this.eval(a) : OMITTED));
    if (rec.qs) {
      // A text put in may have indexes and totals the schema here does not follow.
      if (rec.fresh && /текст|text/.test(l)) rec.fresh.on = false;
      const r = qsMethod(this.qsEnv(node), rec, l, args.map((a) => (a === OMITTED ? null : this.force(a))));
      if (r !== undefined) return r === null ? unknown(this.text(node)) : r;
    }
    if (rec.indexesOf) {
      const list = rec.indexesOf.indexes.items, first = args[0] && args[0] !== OMITTED ? this.force(args[0]) : UNDEF;
      if (l === 'количество' || l === 'count') return num(list.length);
      if (l === 'очистить' || l === 'clear') { list.length = 0; return UNDEF; }
      if ((l === 'добавить' || l === 'add') && first.k === 'str') {
        const names = this.columnList(rec.indexesOf, first.v, node), of = rec.indexesOf.columnNames;
        const made = this.newRec('ИндексКоллекции', names.map((c) => (of && of.get(c)) || c).join(', '));
        made.exactType = true; made.shown = names.map((c) => (of && of.get(c)) || c).join(', ');
        list.push(made);
        return made;
      }
      if (l === 'удалить' || l === 'delete') { const i = first.k === 'num' ? Math.floor(first.v) : list.indexOf(first); if (i >= 0 && i < list.length) list.splice(i, 1); else this.fail('Значение индекса выходит за границы диапазона', node); return UNDEF; }
    }
    // An identifier has no methods of its own.
    if (this.strict && rec.uuid && !rec.host && !rec.mock) { const m = 'Метод объекта не обнаружен (' + name + ')'; if (this.tryDepth) throw new BslException(m); this.fail(m, node); }
    if (rec.db && rec.db.record && (l === 'модифицированность' || l === 'modified')) return dbModified(this, rec);
    if (rec.db && rec.db.record) { const r = dbRecordMethod(this, rec, l, node); if (r !== undefined) return r || unknown(this.text(node)); }
    else if (rec.db) {
      if ((l === 'этоновый' || l === 'isnew') && !rec.db.tool) return bool(!rec.db.ref);
      if (l === 'модифицированность' || l === 'modified') return dbModified(this, rec);
      const module = this.index.objectModuleOf(rec.db.dir, rec.db.name), entry = module && module.get(l);
      if (entry) return this.withSelf(module, rec, () => this.force(this.invokeEntry(module, entry, this.argList(node.args), false, node)));
      const own = dbObjectMethod(this, rec, l, args.map((a) => this.force(a)), node);
      if (own !== undefined) return own;
    }
    const type = lowerType(rec.type);
    if (rec.valueOf) {
      const module = dbValueModule(this, rec), entry = module && module.get(l);
      if (entry) return this.withSelf(module, rec, () => this.force(this.invokeEntry(module, entry, this.argList(node.args), false, node)));
    }
    if (this.strict && type === 'интернетпочтовоесообщение') mailCalled(this.hostSide(), rec, l);
    if (rec.host) {
      const r = hostMethod(this.hostSide(), rec, l, args.map((a) => this.force(a)), node);
      if (r === undefined && rec.host.sealed && this.strict) this.fail('Метод объекта не обнаружен (' + name + ')', node);
      if (r !== undefined) return r || unknown(this.text(node));
    }
    if (rec.buffer) {
      const r = bufferMethod(rec, l, args.map((a) => this.force(a)));
      if (r && r.k === 'error') this.fail(r.text, node);
      if (r !== undefined) return r || unknown(this.text(node));
    }
    if (rec.bytes && (l === 'размер' || l === 'size')) return binOwnZip(rec.bytes) ? unknown('Размер архива') : num(rec.bytes.length);
    if (rec.bytes && !rec.buffer && (l === 'записать' || l === 'write')) {
      const to = this.force(args[0] || UNDEF);
      if (to.k === 'str') { this.hostSide().hostNode = node; this.hostSide().writeFile(to.v, rec.bytes); return UNDEF; }
      if (to.k === 'rec' && to.host) { this.hostSide().streamPut(to, rec.bytes); return UNDEF; }
    }
    if (rec.bytes && !rec.buffer && (l === 'открытьпотокдлячтения' || l === 'openstreamforread')) return this.hostSide().streamOf(rec.bytes);
    // ЗаписьJSON and ЗаписьXML to a file: written as to a string, the file takes the text at Закрыть.
    const stream = l === 'открытьпоток' || l === 'openstream';
    if ((stream && /json|записьxml|xmlwriter/.test(type)) || l === 'открытьфайл' || l === 'openfile') {
      const h = this.hostSide();
      h.hostNode = node;
      const file = this.force(args[0] || UNDEF);
      if (type === 'чтениеjson' || type === 'jsonreader') { jsonSource(rec, stream ? h.hostStreamText(file, 'utf-8') : h.hostText(file, 'utf-8')); return UNDEF; }
      if (['записьjson', 'jsonwriter', 'записьxml', 'xmlwriter'].includes(type)) {
        const p = args.slice(1).map((a) => this.force(a));
        const json = type === 'записьjson' || type === 'jsonwriter';
        if (json) {
          const fmt = p.find((x) => x.k === 'rec' && x.jsonFmt !== undefined);
          jsonOpen(rec, fmt ? fmt.jsonFmt : JSON_DEFAULT);
        } else { rec.xmlOut = undefined; xmlWriteMethod(rec, 'установитьстроку', [p[0] && !p[0].omitted && p[0].k !== 'undef' ? p[0] : str('UTF-8')]); }
        rec.outFile = file.k === 'str' ? file.v : stream && file.k === 'rec' ? file : null;
        rec.outEnc = json ? (p[0] && p[0].k === 'str' ? p[0].v : 'utf-8') : rec.xmlEncoding;
        // JSON has no mark of the encoding unless asked, XML has it unless refused.
        rec.outMark = p[1] && p[1].k === 'bool' ? p[1].v : !json;
        rec.toFile = true;
        return UNDEF;
      }
    }
    if (rec.toFile && (l === 'закрыть' || l === 'close')) {
      const json = rec.jsonOut !== undefined;
      const out = json ? jsonWrite(rec, l, []) : xmlWriteMethod(rec, l, []);
      const enc = binEncoding(str(rec.outEnc || 'utf-8'));
      this.hostSide().hostNode = node;
      if (rec.outFile != null) writeTextFile(this.hostSide(), rec.outFile, enc && out && out.k === 'str' ? out.v : null, enc, rec.outMark);
      rec.toFile = false;
      return UNDEF;
    }
    if ((type === 'чтениеjson' || type === 'jsonreader') && (l === 'установитьстроку' || l === 'setstring')) {
      const text = this.force(args[0] || UNDEF);
      if (this.strict && text.k !== 'str' && (isPrimitive(text) || isCollection(text))) this.fail("Несоответствие типов (параметр номер '1')", node);
      jsonSource(rec, text.k === 'str' ? text.v : null);
      return UNDEF;
    }
    if (type === 'записьxml' || type === 'xmlwriter' || type === 'записьузловdom') {
      if (l === 'записатьтекущий' || l === 'writecurrent') { const h = this.hostSide(); h.hostNode = node; const r = xmlWriteCurrent(h, rec, this.force(args[0] || UNDEF)); if (r && r.k === 'error') this.fail(r.text, node); return r || unknown(this.text(node)); }
      const r = xmlWriteMethod(rec, l, args.map((a) => this.force(a)));
      if (r && r.k === 'error') this.fail(r.text, node);
      if (r !== undefined) return r || unknown(this.text(node));
    }
    if ((type === 'цвет' || type === 'color') && (l === 'получитьабсолютный' || l === 'getabsolute') && !/^-/.test(rec.shown || '-') && rec.shown !== 'Авто') return rec;
    if (type === 'записьjson' || type === 'jsonwriter') {
      // Parameters of writing (line breaks, indents) the analysis does not follow: the text is unknown.
      if (l === 'установитьстроку' || l === 'setstring') {
        const p = node.args[0] ? this.force(args[0]) : null;
        if (p && (isPrimitive(p) || isCollection(p)) && p.k !== 'undef') this.fail("Несоответствие типов (параметр номер '1')", node);
        jsonOpen(rec, !p || p.k === 'undef' ? JSON_DEFAULT : p.k === 'rec' && p.jsonFmt !== undefined ? p.jsonFmt : null);
        return UNDEF;
      }
      const w = jsonWrite(rec, l, args.map((a) => this.force(a)), (x) => this.force(x));
      if (w && w.k === 'error') this.fail(w.text, node);
      if (w !== undefined) return w || (l === 'закрыть' || l === 'close' ? unknown(this.text(node)) : UNDEF);
    }
    if (type === 'чтениеjson' || type === 'jsonreader') {
      const r = jsonReadMethod(rec, l);
      if (r && r.k === 'error') this.fail(r.text, node);
      if (r !== undefined) return r || unknown(this.text(node));
    }
    if (type === 'текстовыйдокумент' || type === 'textdocument') {
      if (l === 'прочитать' || l === 'read' || l === 'записать' || l === 'write') {
        const h = this.hostSide();
        h.hostNode = node;
        const file = this.force(args[0] || UNDEF), enc = args[1] ? this.force(args[1]) : null, sep = args[2] && this.force(args[2]);
        if (l === 'прочитать' || l === 'read') { rec.docText = sep && sep.k !== 'undef' ? null : h.readText(file, enc); rec.templateText = null; }
        else if (file.k === 'str') h.writeText(file.v, sep && sep.k !== 'undef' ? null : rec.docText !== undefined ? rec.docText : rec.templateText ?? '', enc);
        return UNDEF;
      }
      // A line of any value is its text; a number of a line stays a number.
      const at = /^(установитьтекст|settext|добавитьстроку|addline)$/.test(l) ? 0 : /^(вставитьстроку|insertline|заменитьстроку|replaceline)$/.test(l) ? 1 : -1;
      const given = args.map((a, i) => { const x = this.force(a); return i === at && this.strict && x.k !== 'str' && !x.omitted && (isPrimitive(x) || ['array', 'struct', 'rec', 'type', 'typedesc', 'enum', 'mdenum'].includes(x.k)) ? this.stringValue(x) : x; });
      const r = textDocMethod(rec, l, given);
      if (r && r.k === 'error') this.fail(r.text, node);
      if (r && r.k === 'area') {
        const area = this.newRec('ТекстовыйДокумент', 'ТекстовыйДокумент');
        if (r.text === undefined) return unknown(this.text(node));
        return Object.assign(area, { exactType: true, docText: r.text, textArea: true, textParams: new Map(rec.textParams || []) });
      }
      if (r !== undefined) return r || unknown(this.text(node));
    }
    if ((l === 'получитьтекст' || l === 'gettext') && rec.templateText != null) return str(rec.templateText);
    if ((l === 'получить' || l === 'get') && 'stored' in rec && !node.args.length) return cloneValue(this.force(rec.stored));
    if ((l === 'получитьгруппы' || l === 'getgroups') && rec.regexGroups) return { k: 'array', items: [...rec.regexGroups], conds: rec.regexGroups.map(() => null) };
    this.queryNode = node;
    const q = this.queryMethod(rec, l, args.map((a) => this.force(a)));
    if (q !== undefined) return q;
    if (l === 'добавить' || l === 'add') {
      const lock = /^(БлокировкаДанных|DataLock)$/i.test(rec.type), child = this.newRec(lock ? 'ЭлементБлокировкиДанных' : rec.type.replace(/\.Элементы$/i, '') + '.Элемент');
      if (lock) { child.exactType = true; child.shown = child.type; }
      // What a collection of the platform makes: the type the help says, as new.
      const own = this.strict && !lock && platformEntry(argType(rec)), made = own && own.methods.get(l), gives = made && made[5] && made[5].length === 1 ? made[5][0] : null;
      if (rec.fresh) rec.fresh.on = false;
      if (gives && platformEntry(gives.toLowerCase()) && !/^Произвольн/.test(gives)) { child.type = child.shown = gives; child.exactType = true; if (!args.length) child.fresh = { on: true }; }
      child.args = args;
      rec.items.push(child);
      rec.itemConds.push([...this.cond]);
      child.srcEffect = { src: this.frame.src ? this.frame.src.name : '?', line: node.line, byExtension: this.calledByExtension() === true };
      return child;
    }
    if (l === 'установитьзначениепараметра' || l === 'setparametervalue') {
      const key = args[0] && args[0].k === 'str' ? args[0].v : show(args[0]);
      rec.props.set('param:' + key.toLowerCase(), { name: key, value: args[1] });
      return UNDEF;
    }
    const empty = this.strict && rec.fresh && rec.fresh.on ? this.emptyCollection(rec, l, args, node) : null;
    if (empty) return empty;
    rec.calls.push({ name, args });
    const gives = (x) => (this.strict ? hinted(x, argType(rec), l, 'methods') : x);
    if (rec.fresh && !/^(получить|get|найти|find|количество|count|индекс|indexof)/.test(l)) rec.fresh.on = false;
    // A method of the object not followed here (Заполнить, one of its module) may change its rows.
    if (!/^(записать|write|проверитьзаполнение|checkfilling|заблокировать|lock|разблокировать|unlock|установитьновый(номер|код)|setnew(number|code)|(установить|получить)ссылкунового|[gs]etnewobjectref|этоновый|isnew|модифицированность|modified|скопировать|copy|метаданные|metadata)$/.test(l))
      for (const [k, x] of [...rec.props]) if (x && x.k === 'array' && x.part) this.jset(rec.props, k, unknown(this.text(node.callee.object || node) + '.' + x.part.split('.').pop()), 'prop');
    return gives(unknown(this.text(node)));
  }

  construct(node) {
    const given = this.answered(node);
    if (given) return given;
    const made = this.makeValue(node);
    // The conditions a collection is made under: its entries carry only the ones added after (entryCond).
    if (made && (made.k === 'array' || made.k === 'struct') && this.cond.length) made.base = [...this.cond];
    return made;
  }

  // Новый(Тип[, Параметры]): a value of the type given; of a reference type — its empty reference.
  constructBy(node) {
    const given = this.answered(node), args = node.args.map((a) => (a ? this.force(this.eval(a)) : UNDEF)), [of, list] = args;
    if (given) return given;
    const name = of && (of.k === 'type' ? of.name : of.k === 'str' ? of.v : null), items = !list || list.k === 'undef' ? [] : list.k === 'array' && !list.openList && !list.conds.some(Boolean) ? list.items : null;
    if (!name || !items) return unknown(this.text(node));
    const ref = /^(Справочник|Документ|Перечисление|ПланВидовХарактеристик|ПланОбмена|ПланСчетов|ПланВидовРасчета|БизнесПроцесс|Задача)Ссылка\.(.+)$/u.exec(name);
    if (ref) return { k: 'mdenum', text: { Справочник: 'Справочники', Документ: 'Документы', Перечисление: 'Перечисления', ПланВидовХарактеристик: 'ПланыВидовХарактеристик', ПланОбмена: 'ПланыОбмена', ПланСчетов: 'ПланыСчетов', ПланВидовРасчета: 'ПланыВидовРасчета', БизнесПроцесс: 'БизнесПроцессы', Задача: 'Задачи' }[ref[1]] + '.' + ref[2] + '.ПустаяСсылка' };
    if (/^(строка|число|дата|булево|неопределено|null|string|number|date|boolean|undefined)$/i.test(name)) { if (this.strict) this.fail('С помощью встроенной функции Новый (New) не могут создаваться значения примитивных типов (' + name + ')', node); return unknown(this.text(node)); }
    const noWay = 'Конструктор не обнаружен (' + name + ')', entry = this.strict && platformEntry(name.toLowerCase());
    if (this.strict && this.options.computing && ((/КомпоновкиДанных$/i.test(name) && dcDefault(this.hostSide(), name) && !dcsNew(this.hostSide(), name.toLowerCase(), items)) || (!items.length && (/^(параметрвыбора|связьпараметравыбора|choiceparameter|choiceparameterlink)$/i.test(name) || (entry && entry.entry.c && entry.entry.c[0] > 0))))) this.fail(noWay, node);
    const vars = this.frame.vars, names = items.map((_, i) => '⟨' + i + '⟩');
    names.forEach((n, i) => vars.set(n, items[i]));
    try { return this.construct({ t: 'new', name, type: name, typeName: name, ltype: name.toLowerCase(), line: node.line, args: names.map((n) => ({ t: 'id', name: n, lname: n, line: node.line })) }); }
    finally { for (const n of names) vars.delete(n); }
  }

  // An object of the configuration the code names: whether the dump has it (what is not looked up is taken as there).
  hasMetadata(coll, name) {
    const dir = COLLECTIONS[String(coll).toLowerCase()], source = this.index && this.index.source;
    if (!this.strict || !dir || !source || source.read('', 'Configuration.xml') == null) return true;
    const names = metadataNames(source, dir);
    // A configuration that lists none of the kind is a made-up one.
    return !names || namesInLower(names).has(name.toLowerCase()) || ['', ...(source.extensions || [])].some((o) => source.read(o, dir + '/' + name + '.xml') != null);
  }

  // Whether a catalog or a document has the tabular section (a table of a query by its third name).
  hasSection(coll, own, section) {
    const dir = COLLECTIONS[String(coll).toLowerCase()];
    if (!section || !/^(Catalogs|Documents)$/.test(dir) || /^(изменения|changes|представления|presentations)$/i.test(section)) return true;
    const list = mdChildren(this.index.source, { k: 'md', path: [dir, own, 'ТабличныеЧасти'] });
    return !list || list.some((m) => m.path[m.path.length - 1].toLowerCase() === section.toLowerCase());
  }

  // Whether an enumeration of the configuration has the value; null — its values are not in the dump.
  enumHas(own, value) {
    const source = this.index && this.index.source;
    if (!source) return null;
    const xml = ['', ...(source.extensions || [])].map((o) => source.read(o, 'Enums/' + own + '.xml') || '').join('');
    if (!/<EnumValue[\s>]/.test(xml)) return null;
    return [...xml.matchAll(/<EnumValue[^>]*>\s*(?:<InternalInfo\/>\s*)?<Properties>\s*(?:<ObjectBelonging>[^<]*<\/ObjectBelonging>\s*)?<Name>([^<]*)</g)].some((m) => m[1].toLowerCase() === value.toLowerCase());
  }

  // The constructors of the collections against what they take (1C 8.5.4).
  checkNew(node, args) {
    const l = node.ltype, x = args[0], bad = (text) => this.fail(text, node), kind = x && !(node.args[0] == null) ? x.k : '';
    const mismatch = "Несоответствие типов (параметр номер '1')", wrong = "Недопустимое значение параметра (параметр номер '1')";
    const count = platformEntry(l) && platformEntry(l).entry.c;
    if (!count && this.index && node.typeName && !node.typeName.includes('.') && !platformType(l)) bad('Тип не определен (' + node.typeName + ')');
    // The help has only the constructor of a document with its element.
    if (count && !/структур|structure|^(документ(dom|html)|(dom|html)document|описаниеисточникаданных|datasourcedescription)$/.test(l) && (args.length < count[0] || (count[1] >= 0 && args.length > count[1]))) bad('Конструктор не найден');
    if (!kind) return;
    if (l === 'массив' || l === 'array') {
      if (kind !== 'num' && (isPrimitive(x) || kind === 'struct' || (kind === 'array' && !x.fixed))) bad(mismatch);
      if (kind === 'num' && x.v < 0) bad(wrong);
    } else if (/^квалификаторы(строки|числа|даты)$/.test(l)) {
      if (l.endsWith('даты') ? isPrimitive(x) && kind !== 'undef' : !['num', 'bool', 'undef'].includes(kind) && (isPrimitive(x) || kind === 'array' || kind === 'struct') && !(kind === 'str' && argKind(x) === 'q')) bad(mismatch);
    } else if (/^(фиксированныймассив|fixedarray)$/.test(l)) { if (isPrimitive(x) || kind === 'struct') bad(mismatch); }
    else if (/^(соответствие|map|фиксированноесоответствие|fixedmap)$/.test(l)) { if (isPrimitive(x) || kind === 'array' || (kind === 'struct' && !x.isMap)) bad(mismatch); }
    else if (/^(уникальныйидентификатор|uuid)$/.test(l)) { if (kind === 'str' ? !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x.v.trim()) : isPrimitive(x)) bad(wrong); }
    else if (/^(описаниетипов|typedescription)$/.test(l)) {
      if (['num', 'bool', 'date', 'null'].includes(kind) || kind === 'struct') bad(mismatch);
      if (x.k !== 'typedesc' && args[1] && isPrimitive(args[1]) && args[1].k !== 'undef') bad("Несоответствие типов (параметр номер '2')");
      if (kind === 'array' && x.items.every((t) => isPrimitive(t))) args[0] = { k: 'array', items: [], conds: [] };
      if (kind === 'str') for (const t of x.v.split(',').map((n) => n.trim()).filter(Boolean)) if (!this.typeExists(t)) bad(wrong + ' (' + t + ')');
    }
  }
  makeValue(node) {
    if (isEnglish(node.ltype)) { const ru = canonType(node.ltype); if (ru.toLowerCase() !== node.ltype) node = { ...node, typeName: ru, ltype: ru.toLowerCase() }; }
    const args = node.args.map((a) => (a ? this.force(this.eval(a)) : UNDEF));
    if (this.strict) this.checkNew(node, args);
    switch (node.ltype) {
      case 'схемазапроса': case 'queryschema': return sdblCore() ? this.newQuerySchema() : unknown(this.text(node));
      case 'массив': case 'array': case 'фиксированныймассив': case 'fixedarray': {
        const fixed = node.ltype === 'фиксированныймассив' || node.ltype === 'fixedarray';
        if (args[0] && args[0].k === 'array') return { k: 'array', items: [...args[0].items], conds: [...args[0].conds], ...(fixed ? { fixed } : {}) };
        // Новый Массив(3): three Неопределено; Новый Массив(2, 3): two arrays of three.
        if (!fixed && args.length && args.every((a) => a.k === 'num' && a.v > 0) && args.reduce((p, a) => p * Math.floor(a.v), 1) <= 2000) {
          const make = (i) => {
            const n = Math.floor(args[i].v);
            const items = Array.from({ length: n }, () => (i + 1 < args.length ? make(i + 1) : UNDEF));
            return { k: 'array', items, conds: new Array(n).fill(null) };
          };
          return make(0);
        }
        // Of a collection or a size the analysis does not know: an array it does not know either.
        if (args.length && args[0] && !['undef', 'num'].includes(args[0].k)) return unknown(this.text(node));
        // Larger than the analysis builds: not known, rather than empty.
        if (!fixed && args.some((a) => a.k === 'num' && a.v > 0)) return unknown(this.text(node));
        return { k: 'array', items: [], conds: [] };
      }
      case 'структура': case 'structure': case 'фиксированнаяструктура': case 'fixedstructure': {
        const fixed = node.ltype === 'фиксированнаяструктура' || node.ltype === 'fixedstructure';
        // Новый Структура takes a fixed structure; another value is its text (a
        // Структура is «Структура» — one key).
        if (args[0] && args[0].k === 'struct' && !(this.strict && !fixed && (!args[0].fixed || args[0].isMap))) return this.born({ k: 'struct', map: Entries.of(args[0].map), fixed, open: args[0].open });
        if (args[0] && args[0].k === 'struct' && this.strict) { const name = this.stringOf(args[0]); args[0] = str(typeof name === 'string' ? name : plain(args[0])); }
        const s = this.born({ k: 'struct', map: new Entries(), fixed });
        if (this.strict && args[0] && isPrimitive(args[0]) && args[0].k !== 'str' && args[0].k !== 'undef') this.fail("Недопустимое значение параметра (параметр номер '1')", node);
        if (this.strict && args[0] && ['array', 'type', 'typedesc'].includes(args[0].k)) { if (fixed) this.fail("Несоответствие типов (параметр номер '1')", node); const name = this.stringOf(args[0]); if (typeof name === 'string' && isIdentifier(name)) args[0] = str(name); }
        if (args[0] && !['str', 'struct', 'undef'].includes(args[0].k) && !isPrimitive(args[0])) s.open = true;
        if (args[0] && args[0].k === 'str') {
          const keys = structKeys(args[0].v);
          if (this.strict && keys.some((key) => !isIdentifier(key))) this.fail("Недопустимое значение параметра (параметр номер '1')", node);
          keys.forEach((key, i) => s.map.set(key.toLowerCase(), { name: key, value: args[i + 1] || UNDEF }));
        }
        return s;
      }
      case 'соответствие': case 'map': case 'фиксированноесоответствие': case 'fixedmap': {
        const fixed = node.ltype === 'фиксированноесоответствие' || node.ltype === 'fixedmap';
        return this.born({ k: 'struct', isMap: true, map: args[0] && args[0].k === 'struct' ? (this.strict ? Entries.inOrderOf(args[0]) : Entries.of(args[0].map)) : new Entries(), ...(fixed ? { fixed } : {}) });
      }
      case 'описаниетипов': case 'typedescription':
        if (this.strict && args[0] && args[0].k === 'type') this.fail("Несоответствие типов (параметр номер '1')", node);
        return typeDescription(args[0] && args[0].valueList ? [UNDEF, ...args.slice(1)] : args);
      case 'описаниепередаваемогофайла': case 'transferablefiledescription': return clientFileToMove(this, args[0], args[1]);
      case 'описаниеоповещения': case 'notifydescription':
        // A continuation: the procedure, its module (the form or a common module) and its parameters.
        return { k: 'notify', proc: args[0] && args[0].k === 'str' ? args[0].v : '', owner: args[1] || UNDEF, extra: args[2] || UNDEF, line: node.line, ...(args[3] && args[3].k === 'str' ? { onError: args[3].v, errorOwner: args[4] || args[1] || UNDEF } : {}) };
      case 'параметрвыбора': case 'choiceparameter': case 'связьпараметравыбора': case 'choiceparameterlink': {
        const link = /^связь|link$/.test(node.ltype), r = this.newRec(link ? 'СвязьПараметраВыбора' : 'ПараметрВыбора'), put = (k, x) => r.props.set(k, x);
        r.exactType = true; r.shown = r.type; put('имя', args[0] || str(''));
        if (link) { put('путькданным', args[1] || str('')); put('изменениезначения', args[2] || { k: 'enum', text: 'РежимИзмененияСвязанногоЗначения.Очищать' }); } else put('значение', args[1] || UNDEF);
        return r;
      }
      case 'реквизитформы': case 'formattribute': {
        const td = args[1];
        const named = this.nameOf(args[0]);
        return {
          k: 'formattr', name: named ? named.name : plain(args[0]), nameCond: named && named.cond, typeText: td ? (td.k === 'typedesc' ? td.text : show(td)) : '',
          path: args[2] && args[2].k === 'str' ? args[2].v : '', title: args[3] && args[3].k === 'str' ? args[3].v : '',
          valueType: td && td.k === 'typedesc' ? td : null,
        };
      }
      case 'цвет': case 'color': return lookRec(this.newRec('Цвет', 'Цвет(' + args.map(show).join(', ') + ')'), args);
      case 'шрифт': case 'font': return lookRec(this.newRec('Шрифт', 'Шрифт(' + args.map(show).join(', ') + ')'), args);
      case 'линия': case 'line': return lookRec(this.newRec('Линия', 'Линия(' + args.map(show).join(', ') + ')'), args);
      case 'полекомпоновкиданных': case 'datacompositionfield': return { k: 'enum', text: 'Поле(' + plain(args[0]) + ')', field: plain(args[0]) };
      // More digits than 64 or fewer than none are not kept, nor more of the fraction than there are.
      case 'квалификаторычисла': case 'numberqualifiers': {
        if (this.strict && node.args[2] && args[2] && args[2].k !== 'enum' && (isPrimitive(args[2]) || args[2].k === 'undef')) this.fail("Несоответствие типов (параметр номер '3')", node);
        const n = (a, most) => (a && a.k === 'num' ? Math.min(most, Math.max(0, Math.trunc(a.v))) : 0), digits = n(args[0], 64);
        return madeQualifiers('квалификаторычисла', { num: { digits, frac: n(args[1], digits), nonNegative: !!(args[2] && args[2].k === 'enum' && /(Неотрицательный|Nonnegative)$/i.test(args[2].text)) } });
      }
      case 'квалификаторыстроки': case 'stringqualifiers':
        return madeQualifiers('квалификаторыстроки', { str: { length: args[0] && args[0].k === 'num' ? Math.max(0, args[0].v) : 0, ...(args[1] && args[1].k === 'enum' && /(Фиксированная|Fixed)$/i.test(args[1].text) ? { fixed: true } : {}) } });
      case 'квалификаторыдаты': case 'datequalifiers':
        return madeQualifiers('квалификаторыдаты', { date: !args[0] || args[0].k !== 'enum' || /(ДатаВремя|DateTime)$/i.test(args[0].text) ? 'DateTime' : /(Время|Time)$/i.test(args[0].text) ? 'Time' : 'Date' });
      case 'списокзначений': case 'valuelist': return { k: 'array', items: [], conds: [], valueList: true };
      // A new identifier: random as the platform's; Строка() gives its text.
      case 'уникальныйидентификатор': case 'uuid': {
        const rec = this.newRec('УникальныйИдентификатор', 'Новый УникальныйИдентификатор');
        rec.exactType = true;
        rec.uuid = args[0] && args[0].k === 'str' ? args[0].v.toLowerCase() : newUuid();
        if (!args.length) rec.freshUid = true;
        return rec;
      }
      case 'таблицазначений': case 'valuetable':
        return { k: 'array', items: [], conds: [], tabular: true, valueTable: true, columns: new Map() };
      // Новый ПараметрыЗаписиJSON(ПереносСтрок, СимволыОтступа, ИспользоватьДвойныеКавычки,
      // ЭкранированиеСимволов, ...): the format of writing; one the analysis does not
      // reproduce (single quotes, other escaping) leaves the written text unknown.
      case 'параметрызаписиjson': case 'jsonwritersettings': {
        const r = this.newRec(node.typeName, 'Новый ' + node.typeName);
        r.exactType = true;
        r.shown = node.typeName;
        const given = (i) => node.args[i] && args[i];
        const lines = given(0) ? (args[0].k === 'enum' ? /\.([^.]+)$/.exec(args[0].text)[1].toLowerCase() : null) : 'авто';
        const nl = { 'авто': '\r\n', auto: '\r\n', windows: '\r\n', unix: '\n', 'нет': '', none: '' }[lines];
        const indent = given(1) ? (args[1].k === 'str' ? args[1].v : null) : '';
        const flag = (i, or = false) => (!given(i) ? or : args[i].k === 'bool' ? args[i].v : null);
        const quotes = flag(2, true);
        const esc = given(3) ? (args[3].k === 'enum' ? /\.([^.]+)$/.exec(args[3].text)[1].toLowerCase() : null) : 'нет';
        const ascii = esc === 'символывнеascii' || esc === 'notascii' ? true : /^(нет|none|символывнеbmp|notbmp)$/.test(esc || '') ? false : null;
        // Angle brackets, line separators (always written so), ampersands, single quotes, the slash.
        const flags = [flag(4), flag(5, true), flag(6), flag(7), flag(8)];
        const known = nl != null && indent != null && quotes != null && ascii != null && !flags.includes(null);
        const marks = known ? (flags[0] ? '<>' : '') + (flags[2] ? '&' : '') + (flags[3] || !quotes ? "'" : '') : '';
        r.jsonFmt = known ? jsonFormat(nl, indent, ascii, { ...(marks ? { escape: new RegExp('[' + marks + ']', 'g') } : {}), ...(quotes ? {} : { quote: "'" }), ...(flags[4] ? { slash: true } : {}), ...(flags[1] ? {} : { bare: true }), ...(/^windows$/.test(lines) ? { lines: 'Windows' } : {}), ...(/bmp$/.test(esc) ? { planes: true } : {}) }) : null;
        return r;
      }
      // Новый ПараметрыЗаписиXML(Кодировка, Версия, Отступ, ОтступАтрибутов, СимволыОтступа):
      // the encoding and the indent of elements; others leave the text unknown.
      case 'параметрызаписиxml': case 'xmlwritersettings': {
        const r = this.newRec(node.typeName, 'Новый ' + node.typeName);
        r.exactType = true;
        r.shown = node.typeName;
        const given = (i) => node.args[i] && args[i];
        const encoding = given(0) ? (args[0].k === 'str' ? args[0].v : null) : 'UTF-8';
        const version = !given(1) ? '1.0' : args[1].k === 'str' ? args[1].v : null;
        const indented = !given(2) || args[2].k === 'bool';
        const attrs = !given(3) || args[3].k === 'bool';
        const indent = given(4) ? (args[4].k === 'str' ? args[4].v : null) : '\t';
        r.xmlParams = encoding != null && version && indented && attrs && indent != null ? { encoding, version, split: !!given(3) && args[3].v, indent: given(2) && !args[2].v ? null : indent } : null;
        return r;
      }
      // Новый ДеревоЗначений: rows with rows below them; the columns are shared by all.
      case 'деревозначений': case 'valuetree': {
        const r = this.newRec('ДеревоЗначений', 'Новый ДеревоЗначений');
        r.exactType = true;
        r.shown = 'ДеревоЗначений';
        r.isTree = true;
        r.holder = { columns: new Map() };
        r.treeTop = { k: 'array', items: [], conds: [], tabular: true, treeRows: true, columns: r.holder.columns, tree: r, parentRow: null };
        return r;
      }
      // The version: that of the data, else what the compatibility mode of the configuration calls for.
      case 'системнаяинформация': case 'systeminfo': {
        if (!this.strict) break;
        const names = { версияприложения: 'ВерсияПриложения', appversion: 'ВерсияПриложения', версияос: 'ВерсияОС', osversion: 'ВерсияОС', типплатформы: 'ТипПлатформы', platformtype: 'ТипПлатформы', идентификаторклиента: 'ИдентификаторКлиента', clientid: 'ИдентификаторКлиента', оперативнаяпамять: 'ОперативнаяПамять', ram: 'ОперативнаяПамять', процессор: 'Процессор', processor: 'Процессор', информацияпрограммыпросмотра: 'ИнформацияПрограммыПросмотра', useragentinformation: 'ИнформацияПрограммыПросмотра' };
        return hostRec(this.hostSide(), 'СистемнаяИнформация', { get: (h, rec, l) => {
          // A platform that is no protected build has an empty one.
          if (/^(вариантприложения|applicationvariant)$/.test(l) && !this.mocks.data.has(mockKey('СистемнаяИнформация.ВариантПриложения'))) return str('');
          const name = names[l];
          if (!name) return undefined;
          if (name === 'ВерсияПриложения' && !this.mocks.data.has(mockKey('СистемнаяИнформация.ВерсияПриложения'))) {
            const mode = /<CompatibilityMode>Version(\d+)_(\d+)_(\d+)</.exec(this.index.source.read('', 'Configuration.xml') || '');
            if (mode) { const v = mode.slice(1).join('.') + '.0'; this.action('assumed', 'Версия платформы — по режиму совместимости: ' + v, node); return str(v); }
          }
          return this.dataValue('СистемнаяИнформация.' + name);
        }, fields: (h, rec) => ['ВариантПриложения', ...new Set(Object.values(names))].map((n) => [n, rec.host.get(h, rec, n.toLowerCase())]) }, {});
      }
      // Новый ХранилищеЗначения(Значение, Сжатие): Получить() gives a copy of the value.
      case 'хранилищезначения': case 'valuestorage': {
        const r = this.newRec('ХранилищеЗначения', 'Новый ХранилищеЗначения');
        r.exactType = true;
        r.shown = 'ХранилищеЗначения';
        r.stored = args[0] || UNDEF;
        if (args[1] && args[1].k !== 'undef') r.packed = true;
        return r;
      }
      // Новый БуферДвоичныхДанных(Размер, ПорядокБайтов): zero bytes.
      case 'буфердвоичныхданных': case 'binarydatabuffer': {
        const size = args[0] && args[0].k === 'num' ? args[0].v : null;
        if (size == null || !Number.isInteger(size) || size < 0 || size > 1 << 20) return this.newRec(node.typeName, 'Новый ' + node.typeName);
        return binBuffer(new Uint8Array(size), !!(args[1] && args[1].k === 'enum' && /\.BigEndian$/i.test(args[1].text)));
      }
      case 'отборкомпоновкиданных': case 'datacompositionfilter': return this.options.computing ? dcsNew(this.hostSide(), 'отборкомпоновкиданных', []) : this.born(dcsNode('ОтборКомпоновкиДанных'));
      case 'запрос': case 'query': {
        const q = this.newRec('Запрос', 'Новый Запрос'); q.exactType = true;
        if (args[0] && !args[0].omitted && args[0].k !== 'undef') { q.props.set('текст', args[0]); q.names = new Map([['текст', 'Текст']]); }
        q.params = queryParams();
        if (this.strict) q.shown = 'Запрос';
        return q;
      }
      case 'форматированнаястрока': case 'formattedstring': {
        const r = this.newRec('ФорматированнаяСтрока', 'Новый ФорматированнаяСтрока');
        r.exactType = true;
        // (Строка, Шрифт, ЦветТекста, ЦветФона, Ссылка) or any number of parts.
        const part = (x) => (!x ? null : x.k === 'str' ? x.v : x.k === 'rec' && x.formatted != null ? x.formatted : x.k === 'array' && !x.conds.some(Boolean) ? joined(x.items.map((y) => this.force(y))) : null);
        const joined = (list) => { const t = list.map(part); return t.some((x) => x == null) ? null : t.join(''); };
        const text = joined(args.length > 1 && (part(args[1]) != null || isUnknownValue(args[1])) ? args : args.slice(0, 1));
        if (this.strict && args[0] && ['num', 'date', 'bool', 'undef', 'null', 'type'].includes(args[0].k)) this.fail("Несоответствие типов (параметр номер '1')", node);
        if (text != null) r.formatted = text;
        r.richParts = formattedParts(this.hostSide(), args);
        if (args.length === 1 && args[0].k === 'str') r.plainText = true;
        return r;
      }
      default: {
        const own = hostNew(this.hostSide(), node.ltype, node.args.map((a, i) => (a ? args[i] : OMITTED)), node);
        if (own) return own;
        // Новый gives exactly its type (the name as Тип("...") writes it).
        const r = this.newRec(node.typeName, 'Новый ' + node.typeName);
        // An object of the environment: what it is and gives is outside the code.
        if (ENVIRONMENT_TYPES.has(node.ltype)) r.notComputed = this.text(node);
        // Строка() of such an object is its type's name.
        if (cyrillicName(node.typeName) || (this.strict && shapeOf(node.ltype) !== undefined)) { r.exactType = true; r.shown = node.typeName; if (!node.args.length) r.fresh = { on: true }; }
        return r;
      }
    }
  }

  builtin(l, node) {
    if (isEnglish(l)) l = russianGlobal(l).toLowerCase() || l;
    const args = this.argList(node.args);
    // A formatted string is its text to the functions of strings.
    if (this.strict && /^(стр(длина|заменить|найти|шаблон|разделить|начинаетсяс|заканчиваетсяна|числострок|получитьстроку|числовхождений|сравнить)|врег|нрег|трег|пустаястрока|лев|прав|сред|сокрл|сокрп|сокрлп|кодсимвола)$/.test(l)) for (const a of args) { const x = a.value && this.force(a.value); if (x && x.formatted != null) a.value = str(x.formatted); }
    // Only functions that build names, texts and types need the value now;
    // the rest only feed conditions and stay unknown over a lazy value.
    if (FORCING_BUILTINS.has(l)) for (const a of args) if (a.value) a.value = this.force(a.value);
    const v = (i) => (args[i] && args[i].value) || UNDEF;
    const s0 = (x) => { const t = x && ['str', 'num', 'bool', 'date'].includes(this.force(x).k) ? plain(this.force(x)) : null; return typeof t === 'string' ? t : null; };
    if (this.strict && args.length) {
      // What the platform looks at before the kinds of the other parameters.
      if (/^(смещение(стандартного|летнего)времени|(standardtime|daylighttime)offset)$/.test(l) && args[0].value) this.zoneOf(args[0].value, node);
      if (/^(получитьданныевыбора|getchoicedata)$/.test(l) && ['str', 'num', 'bool', 'date', 'array', 'type', 'typedesc'].includes(v(0).k) && !v(0).mock) this.fail("Недопустимое значение параметра (параметр номер '1') (Не указан объект метаданных)", node);
      if (/^(безопасныйрежимразделенияданных|dataseparationsafemode)$/.test(l)) { const t = s0(args[0].value); if (t != null && !/^[\p{L}_][\p{L}\d_]*$/u.test(t)) this.fail('Неверное имя разделителя ' + t, node); }
      const refusals = argRefusals('*', l), at = refusals ? refusedArg(refusals, args.map((a) => (a.value ? this.force(a.value) : null)), '*') : 0;
      if (refusals && !at) args.forEach((a, i) => { if (a.value && refusals[i]) a.value = argConverted(refusals[i], this.force(a.value)); });
      if (at) this.fail("Несоответствие типов (параметр номер '" + at + "')", node);
    }
    const all = () => args.map((a) => a.value || UNDEF);
    // A string argument: a number, a date, Булево or Неопределено as its text
    // (СтрДлина(5) = 1, СтрДлина(Неопределено) = 0); an argument left out — null.
    const s = (i) => {
      if (!args[i] || !args[i].value) return null;
      const x = v(i);
      if (x.k === 'str') return x.v;
      if (['num', 'bool', 'date', 'undef', 'null', 'type'].includes(x.k)) return plain(x);
      if (this.strict && x.k === 'typedesc') { const t = this.stringOf(x); return typeof t === 'string' ? t : null; }
      // A value of an enumeration is its synonym.
      if (x.k === 'mdenum') return this.enumShown(x) ?? null;
      // That of a system enumeration: its name (one of several words may be shown apart, but for РежимСовместимости).
      if (x.k === 'enum' && !x.mock) { const t = this.strict ? sysEnumText(x) : null; if (t != null) return t; const m = /^(РежимСовместимости)\.([\p{L}\d_]+)$|^[\p{L}]+\.(\p{Lu}\p{Ll}+)$/u.exec(x.text); if (m) return m[2] || m[3]; }
      // A collection the code made converts to its name (Строка(Новый Структура) = «Структура»).
      if ((x.k === 'array' && !x.ofItem && !x.dcsItems) || (x.k === 'struct' && !x.dcsType && !x.ofData)) return plain(x);
      return null;
    };
    // The places where a number stands: Булево and a string of digits become it, any other known value is refused.
    if (this.strict && NUMBER_AT[l]) for (const i of NUMBER_AT[l]) {
      const x = args[i] && args[i].value && this.force(args[i].value);
      if (!x || x.mock || x.k === 'num') continue;
      const n = numberOf(x);
      if (n) args[i].value = n;
      else if (x.k === 'str' || isPrimitive(x) || isCollection(x) || ['undef', 'null', 'type', 'typedesc'].includes(x.k) || (x.k === 'rec' && x.exactType)) this.fail('Преобразование значения к типу Число не может быть выполнено', node);
    }
    // A number argument given as a string, a date as «ГГГГММДД[ччммсс]».
    if (NUMBER_ARGS.has(l) || DATE_ARG.has(l)) {
      args.forEach((a, i) => {
        const x = a && a.value && this.force(a.value);
        if (this.strict && i === 0 && /^(окр|round|цел|int)$/.test(l) && x && x.k === 'bool') { a.value = num(x.v ? 1 : 0); return; }
        if (this.strict && i === 0 && /^(окр|round|цел|int)$/.test(l) && x && x.k !== 'str' && x.k !== 'num' && !x.mock && (isPrimitive(x) || x.k === 'undef' || isCollection(x))) this.fail('Преобразование значения к типу Число не может быть выполнено', node);
        if (this.strict && DATE_ARG.has(l) && i === 0 && x && !x.mock && x.k !== 'date' && !(x.k === 'str' && /^\d{8}(\d{6})?$/.test(x.v.trim())) && (isPrimitive(x) || x.k === 'undef' || isCollection(x))) this.fail('Преобразование значения к типу Дата не может быть выполнено', node);
        if (this.strict && i === 1 && /^(добавитьмесяц|addmonth)$/.test(l) && x && x.k === 'str') { const n = numberOf(x); if (!n) this.fail('Преобразование значения к типу Число не может быть выполнено', node); a.value = n; return; }
        if (!x || x.k !== 'str') return;
        if (DATE_ARG.has(l) && i === 0) { if (/^\d{8}(\d{6})?$/.test(x.v.trim())) a.value = date((x.v.trim() + '000000').slice(0, 14)); return; }
        if (NUMBER_ARGS.has(l)) {
          const n = numberOf(x);
          if (n) a.value = n;
          else if (this.strict) this.fail('Преобразование значения к типу Число не может быть выполнено', node);
        }
      });
    }
    switch (l) {
      // A message to the user: 1C shows it in the messages window.
      // The messages shown so far, each a copy; Истина takes them away.
      case 'получитьсообщенияпользователю': case 'getusermessages': {
        const clear = node.args[0] ? v(0) : FALSE, kept = this.userMessages || { items: [] };
        if (!this.strict || kept.open || clear.k !== 'bool') return unknown(this.text(node));
        if (clear.v) { if (this.cond.length) kept.open = true; else this.userMessages = null; }
        return { k: 'array', items: kept.items.slice(), conds: kept.items.map(() => null), fixed: true };
      }
      case 'сообщить': case 'message':
        this.keepMessage(null, v(0));
        this.action('message', this.messageText(this.force(v(0))) ?? (node.args[0] ? 'текст не вычислен: ' + this.text(node.args[0]) : ''), node);
        return UNDEF;
      case 'значениезаполнено': case 'valueisfilled': {
        const x = v(0);
        if (x.k === 'str') return bool(x.v.trim() !== '');
        if (x.k === 'num') return bool(x.v !== 0);
        if (x.k === 'typedesc' && this.strict) return bool(x.types.length > 0);
        // An empty picture or formatted string is not filled, another one is; a font and a colour are, set or not (1C 8.5.4).
        if (this.strict && x.k === 'rec' && x.type === 'Картинка' && x.exactType) return bool(!!(x.bytes || (x.text && x.text !== 'Новый Картинка') || (x.args && x.args.length)));
        if (this.strict && x.k === 'rec' && x.type === 'ФорматированнаяСтрока' && x.formatted != null) return bool(x.formatted !== '');
        if (this.strict && x.k === 'rec' && /^(Шрифт|Цвет|ХранилищеЗначения|ДеревоЗначений|ТабличныйДокумент|ДвоичныеДанные)$/.test(x.type)) return TRUE;
        if (x.k === 'bool') return TRUE;
        if (x.k === 'date') return bool(x.v !== EMPTY_DATE);
        if (x.k === 'undef' || x.k === 'null') return FALSE;
        if (x.k === 'rec' && x.uuid && !x.host) return bool(!/^[0-]+$/.test(x.uuid));
        // A result of a query and its selection are filled whatever they hold (1C 8.3.27).
        if (x.k === 'rec' && /^(РезультатЗапроса|ВыборкаИзРезультатаЗапроса)$/.test(x.type)) return TRUE;
        // Filled when an entry is surely there; only conditional entries: unknown.
        if (x.k === 'array' || x.k === 'struct') {
          const conds = x.k === 'array' ? x.conds : [...x.map.values()].map((f) => f.cond || null);
          if (!conds.length) return FALSE;
          return conds.some((c) => this.certain(c)) ? TRUE : unknown(this.text(node));
        }
        if (x.k === 'mdenum' && !x.mock && /\.(ПустаяСсылка|EmptyRef)(\(\))?$/i.test(x.text)) return FALSE;
        if (x.host && x.host.filled) { const f = x.host.filled(this.hostSide(), x); return f == null ? unknown(this.text(node)) : bool(f); }
        if (x.k === 'item' || x.k === 'form' || x.k === 'enum' || x.k === 'mdenum' || x.k === 'type') return TRUE;
        return unknown(this.text(node));
      }
      // In the module of an object: of the object itself.
      case 'метаданные': case 'metadata': return this.ownMd() || unknown(this.text(node));
      case 'типзнч': case 'typeof': {
        const x = v(0);
        if (x.k === 'data' && x.path === 'Объект') { const md = this.ownMd(), name = md && mdProperty(this.index.source, md, 'полноеимя', false); if (name) return { k: 'type', name: name.v.replace('.', 'Объект.') }; }
        const t = valueTypeName(x);
        if (t) return { k: 'type', name: t };
        if (x.k === 'item') return x.node.type ? { k: 'type', name: x.node.type } : unknown(this.text(node));
        // A reference of the data set: Документы.X.<имя> is a ДокументСсылка.X.
        if (x.k === 'mdenum') { const t = refTypeOf(x.text); if (t) return { k: 'type', name: t }; }
        if (x.k === 'rec' && /^УсловноеОформление(\.|$)/.test(x.type)) {
          const part = x.type.split('.'), last = part[part.length - 1], given = x.args && x.args[0];
          const name = part.length === 1 ? 'УсловноеОформлениеКомпоновкиДанных' : last === 'Элемент' ? (part.length === 2 ? 'ЭлементУсловногоОформленияКомпоновкиДанных' : given && given.k === 'type' ? given.name : null)
            : { Отбор: 'ОтборКомпоновкиДанных', Поля: 'ОформляемыеПоляКомпоновкиДанных', Оформление: 'ОформлениеКомпоновкиДанных' }[last];
          if (name) return { k: 'type', name };
        }
        if (x.k === 'data' && this.isMainData(x)) return { k: 'type', name: 'ДанныеФормыСтруктура' };
        if (x.k === 'data' && /^cfg:DynamicList$/.test((this.model.attributes.get(String(x.path).toLowerCase()) || {}).type || '')) return { k: 'type', name: 'ДинамическийСписок' };
        if (x.declaredTypes && x.declaredTypes.length === 1) {
          const t = metadataRuntimeTypeName(x.declaredTypes[0]);
          if (t) return { k: 'type', name: t };
        }
        if (x.k === 'enum' && x.field != null) return { k: 'type', name: x.dcsParam ? 'ПараметрКомпоновкиДанных' : 'ПолеКомпоновкиДанных' };
        // A system enumeration's value is of the enumeration's type; a style item of its kind.
        if (x.k === 'enum' && !x.mock && /^[\p{L}]+\.[\p{L}\d_]+$/u.test(x.text)) {
          const kind = x.text.split('.')[0];
          const styled = /^(ЦветаСтиля|WebЦвета|WebColors|WindowsЦвета|WindowsColors|ЦветаПалитры|PaletteColors)$/i.test(kind) ? 'Цвет' : /^ШрифтыСтиля$/i.test(kind) ? 'Шрифт' : /^БиблиотекаКартинок$/i.test(kind) ? 'Картинка' : null;
          return styled ? { k: 'type', name: styled } : { k: 'type', name: kind, sysEnum: true };
        }
        return unknown(this.text(node));
      }
      case 'тип': case 'type':
        if (this.strict && s(0) != null && (!s(0).trim() || !this.typeExists(s(0).trim()))) this.fail('Тип не определен' + (s(0).trim() ? ' (' + s(0).trim() + ')' : ''), node);
        return s(0) ? { k: 'type', name: canonType(s(0).trim()) } : unknown(this.text(node));
      case 'нстр': case 'nstr': {
        if (s(0) == null) return unknown(this.text(node));
        if (!this.strict) return str(nstr(s(0)));
        const lang = args[1] && args[1].value && !['undef'].includes(v(1).k) ? s(1) : '';
        return lang == null ? unknown(this.text(node)) : str(nstrOf(s(0), lang.trim() || 'ru'));
      }
      case 'местноевремя': case 'tolocaltime': case 'универсальноевремя': case 'touniversaltime': {
        const d = v(0), z = this.zoneOf(v(1), node);
        if (!this.strict || d.k !== 'date' || z == null) break;
        const ms = dateSeconds(d.v) * 1000, back = l === 'универсальноевремя' || l === 'touniversaltime';
        const sec = dateSeconds(d.v) + (back ? -zoneShiftLocal(z, ms) : zoneShift(z, ms));
        return sec < dateSeconds(EMPTY_DATE) ? d : date(secondsDate(sec));
      }
      case 'часовойпояс': case 'timezone': case 'часовойпояссеанса': case 'sessiontimezone':
        if (this.strict) return str(this.zoneOf(UNDEF, node));
        break;
      case 'смещениестандартноговремени': case 'standardtimeoffset': case 'смещениелетнеговремени': case 'daylighttimeoffset': {
        const z = this.zoneOf(v(0), node), d = v(1);
        if (!this.strict || z == null || !['date', 'undef'].includes(d.k)) break;
        const ms = d.k === 'date' ? dateSeconds(d.v) * 1000 : (this.mocks.now ? this.mocks.now.ms : Date.now() + 62135596800000) - 62135596800000, standard = zoneStandard(z, ms);
        return num(/^(станд|смещениест|stand)/.test(l) ? standard : zoneShift(z, ms) - standard);
      }
      case 'стршаблон': case 'strtemplate': {
        if (s(0) != null && this.probe) all().forEach((a, i) => { if (i) this.askValue(node.args[i], a, 'text'); });
        const texts = this.strict && all().map((a) => (KNOWN.has(a.k) && a.k !== 'enum' && a.k !== 'mdenum' ? null : this.stringOf(a)));
        if (s(0) == null || !all().slice(1).every((a, i) => KNOWN.has(a.k) || (texts && typeof texts[i + 1] === 'string'))) return unknown(this.text(node));
        // %N and %(N) are parameters 1..10, %% is %; any other % fails at its
        // place, a number out of 1..10 at its last digit (1C).
        const t = s(0);
        let out = '', used = 0;
        for (let i = 0; i < t.length; i++) {
          if (t[i] !== '%') { out += t[i]; continue; }
          if (t[i + 1] === '%') { out += '%'; i++; continue; }
          const open = t[i + 1] === '(';
          let k = i + (open ? 2 : 1);
          const from = k;
          while (k < t.length && t[k] >= '0' && t[k] <= '9') k++;
          const digits = t.slice(from, k);
          if (!digits || (open && t[k] !== ')')) { if (this.strict) this.fail('Ошибка синтаксиса шаблона в позиции ' + (i + 1), node); return unknown(this.text(node)); }
          const n = Number(digits);
          if (n < 1 || n > 10) { if (this.strict) this.fail('Ошибка синтаксиса шаблона в позиции ' + k, node); return unknown(this.text(node)); }
          used = Math.max(used, n);
          out += args[n] ? (texts && texts[n] != null ? texts[n] : plain(args[n].value)) : '';
          i = open ? k : k - 1;
        }
        // A parameter given past the last one the text names is refused, but for Неопределено.
        if (this.strict && all().some((a, i) => i > used && a.k !== 'undef')) this.fail('Слишком много фактических параметров', node);
        return str(out);
      }
      case 'строка': case 'string': { const t = this.stringOf(v(0)); return t == null ? unknown(this.text(node)) : str(t); }
      case 'стрзаменить': case 'strreplace':
        if (s(0) != null && this.probe) { this.askValue(node.args[1], v(1), 'text'); this.askValue(node.args[2], v(2), 'text'); }
        // The replacement is converted to a string (Неопределено to "").
        {
          const by = s(2) ?? (KNOWN.has(v(2).k) || emptyRef(v(2)) ? plain(v(2)) : this.strict ? this.stringOf(v(2)) : sysEnumText(v(2)));
          return s(0) != null && s(1) != null && by != null ? str(BSL_STRING_OPS.replace(s(0), s(1), by)) : unknown(this.text(node));
        }
      case 'пустаястрока': case 'isblankstring': return s(0) != null ? bool(BSL_STRING_OPS.blank(s(0))) : unknown(this.text(node));
      case 'сокрлп': case 'trimall': return s(0) != null ? str(BSL_STRING_OPS.trim(s(0))) : unknown(this.text(node));
      case 'сокрл': case 'triml': return s(0) != null ? str(BSL_STRING_OPS.trimLeft(s(0))) : unknown(this.text(node));
      case 'сокрп': case 'trimr': return s(0) != null ? str(BSL_STRING_OPS.trimRight(s(0))) : unknown(this.text(node));
      // A letter whose other case is longer (ß, İ) stays as it is (1C).
      case 'врег': case 'upper': return s(0) != null ? str(BSL_STRING_OPS.upper(s(0))) : unknown(this.text(node));
      case 'нрег': case 'lower': return s(0) != null ? str(BSL_STRING_OPS.lower(s(0))) : unknown(this.text(node));
      case 'стрдлина': case 'strlen': return s(0) != null ? num(BSL_STRING_OPS.length(s(0))) : unknown(this.text(node));
      case 'лев': case 'left': return s(0) != null && v(1).k === 'num' ? str(BSL_STRING_OPS.left(s(0), v(1).v)) : unknown(this.text(node));
      case 'прав': case 'right': return s(0) != null && v(1).k === 'num' ? str(BSL_STRING_OPS.right(s(0), v(1).v)) : unknown(this.text(node));
      case 'сред': case 'mid': {
        if (s(0) == null || v(1).k !== 'num') return unknown(this.text(node));
        return str(BSL_STRING_OPS.mid(s(0), v(1).v, v(2).k === 'num' ? v(2).v : undefined));
      }
      case 'стрнайти': case 'strfind': {
        // СтрНайти(Строка, Подстрока, Направление, НачальнаяПозиция, НомерВхождения)
        if (s(0) == null || s(1) == null) return unknown(this.text(node));
        const dir = args[2] && args[2].value ? this.force(args[2].value) : UNDEF;
        const fromEnd = dir.k === 'enum' && /\.(СКонца|FromEnd)$/i.test(dir.text);
        if (dir.k !== 'undef' && !(dir.k === 'enum' && /\.(СКонца|FromEnd|СНачала|FromBegin)$/i.test(dir.text))) return unknown(this.text(node));
        const start = v(3).k === 'num' ? v(3).v : v(3).k === 'undef' ? (fromEnd ? s(0).length : 1) : null;
        const nth = v(4).k === 'num' ? v(4).v : v(4).k === 'undef' ? 1 : null;
        if (start == null || nth == null || nth < 1) return unknown(this.text(node));
        let at = start - 1;
        let found = -1;
        for (let k = 0; k < nth; k++) {
          found = fromEnd ? s(0).lastIndexOf(s(1), at - (k ? 1 : s(1).length - 1)) : s(0).indexOf(s(1), at + (k ? 1 : 0));
          if (found < 0) break;
          at = found;
        }
        return num(found + 1);
      }
      case 'стрначинаетсяс': case 'strstartswith': if (this.strict && args[1] && s(1) === '') this.fail("Недопустимое значение параметра (параметр номер '2')", node); return s(0) != null && s(1) != null ? bool(BSL_STRING_OPS.starts(s(0), s(1))) : unknown(this.text(node));
      case 'стрзаканчиваетсяна': case 'strendswith': if (this.strict && args[1] && s(1) === '') this.fail("Недопустимое значение параметра (параметр номер '2')", node); return s(0) != null && s(1) != null ? bool(BSL_STRING_OPS.ends(s(0), s(1))) : unknown(this.text(node));
      case 'стрразделить': case 'strsplit': {
        if (s(0) == null || s(1) == null) return unknown(this.text(node));
        const parts = bslStringSplit(s(0), s(1), !(v(2).k === 'bool' && !v(2).v));
        return { k: 'array', items: parts.map(str), conds: parts.map(() => null) };
      }
      case 'стрсоединить': case 'strconcat': {
        const a = v(0);
        // References and types join by their presentations.
        if (a.k === 'array' && !this.someUncertain(a.conds) && a.items.some((x) => !KNOWN.has(x.k))) {
          const all = a.items.map((x) => { const y = this.force(x); return y.k === 'array' || y.k === 'struct' ? null : this.stringOf(y); });
          if (all.every((x) => x != null)) return str(all.join(s(1) || ''));
        }
        if (a.k !== 'array' || !a.items.every((x) => KNOWN.has(x.k))) {
          if (this.probe) this.askValue(node.args[0], a, 'any');
          // Texts a condition decides: so does their join.
          return heldByCondition(a) ? byCondition(unknown(this.text(node))) : unknown(this.text(node));
        }
        // Items added under a condition this path is not under: the join is the condition's.
        if (this.someUncertain(a.conds)) return byCondition(unknown(this.text(node)));
        return str(a.items.map(plain).join(s(1) || ''));
      }
      // A string: a sign, digits with «.» or «,»; blanks only are 0, an empty one fails.
      case 'число': case 'number': {
        const x = v(0);
        if (x.k === 'num') return x;
        if (x.k === 'bool') return num(x.v ? 1 : 0);
        if (this.strict && !x.mock && (['array', 'struct', 'type', 'typedesc', 'undef', 'null', 'date'].includes(x.k) || x.formatted != null) && node.args.length) this.fail('Преобразование значения к типу Число не может быть выполнено', node);
        if (x.k !== 'str') return unknown(this.text(node));
        if (x.v !== '' && !x.v.trim()) return num(0);
        const n = numberOf(x);
        if (n) return n;
        this.fail('Преобразование значения к типу Число не может быть выполнено', node);
      }
      case 'булево': case 'boolean': {
        const x = v(0);
        if (x.k === 'bool') return x;
        if (x.k === 'num') return bool(x.v !== 0);
        if (x.k !== 'str' && !(this.strict && (x.k === 'date' || x.k === 'null'))) return unknown(this.text(node));
        if (x.k === 'str' && strBool(x.v) !== null) return bool(strBool(x.v));
        this.fail('Преобразование значения к типу Булево не может быть выполнено', node);
      }
      // Dates.
      case 'дата': case 'date': {
        const a = all();
        if (a.length === 1 && a[0].k === 'date') return a[0];
        if (this.strict && a.length === 1 && a[0].k === 'str' && dateOfText(a[0].v)) return dateOfText(a[0].v);
        if (!this.strict && a.length === 1 && a[0].k === 'str' && /^\d{8,14}$/.test(a[0].v)) return date((a[0].v + '000000').slice(0, 14));
        if (this.strict && a.length === 1 && !a[0].mock && ['str', 'num', 'bool', 'undef', 'null', 'array', 'struct', 'type', 'typedesc'].includes(a[0].k)) this.fail('Преобразование значения к типу Дата не может быть выполнено', node);
        if (a.length >= 3 && a.every((x) => isPrimitive(x)) && !a.every((x) => x.k === 'num')) {
          const parts = a.map(numberOf);
          if (parts.some((x) => x === false)) { if (this.strict) this.fail('Преобразование значения к типу Число не может быть выполнено', node); return unknown(this.text(node)); }
          a.splice(0, a.length, ...parts);
        }
        if (a.length >= 3 && a.every((x) => x.k === 'num')) {
          const [y, mo, d, h = num(0), mi = num(0), sec = num(0)] = a;
          const valid = y.v >= 1 && y.v <= 9999 && mo.v >= 1 && mo.v <= 12 && d.v >= 1 && d.v <= new Date(Date.UTC(y.v, mo.v, 0)).getUTCDate()
            && h.v >= 0 && h.v < 24 && mi.v >= 0 && mi.v < 60 && sec.v >= 0 && sec.v < 60;
          if (!valid) this.fail('Преобразование значения к типу Дата не может быть выполнено', node);
          return date(secondsDate(utcSeconds(y.v, mo.v - 1, d.v, h.v, mi.v, sec.v)));
        }
        return unknown(this.text(node));
      }
      case 'началодня': case 'begofday': return v(0).k === 'date' ? date(v(0).v.slice(0, 8) + '000000') : unknown(this.text(node));
      case 'конецдня': case 'endofday': return v(0).k === 'date' ? date(v(0).v.slice(0, 8) + '235959') : unknown(this.text(node));
      case 'началомесяца': case 'begofmonth': return v(0).k === 'date' ? date(v(0).v.slice(0, 6) + '01000000') : unknown(this.text(node));
      case 'конецмесяца': case 'endofmonth': {
        if (v(0).k !== 'date') return unknown(this.text(node));
        const y = +v(0).v.slice(0, 4), m = +v(0).v.slice(4, 6);
        return date(secondsDate(utcSeconds(y, m, 1) - 1));
      }
      case 'добавитьмесяц': case 'addmonth': {
        if (v(0).k !== 'date' || v(1).k !== 'num') return unknown(this.text(node));
        const d = v(0).v;
        const first = secondsDate(utcSeconds(+d.slice(0, 4), +d.slice(4, 6) - 1 + v(1).v, 1));
        const last = +secondsDate(utcSeconds(+first.slice(0, 4), +first.slice(4, 6), 1) - 1).slice(6, 8);
        return date(first.slice(0, 6) + String(Math.min(+d.slice(6, 8), last)).padStart(2, '0') + d.slice(8));
      }
      case 'год': case 'year': return v(0).k === 'date' ? num(+v(0).v.slice(0, 4)) : unknown(this.text(node));
      case 'месяц': case 'month': return v(0).k === 'date' ? num(+v(0).v.slice(4, 6)) : unknown(this.text(node));
      case 'день': case 'day': return v(0).k === 'date' ? num(+v(0).v.slice(6, 8)) : unknown(this.text(node));
      // Monday is 1, Sunday 7.
      case 'деньнедели': case 'weekday': return v(0).k === 'date' ? num(((Math.floor(dateSeconds(v(0).v) / 86400) % 7) + 10) % 7 + 1) : unknown(this.text(node));
      // Numbers, dates and Булево by a format string (bsl-builtins.mjs).
      case 'формат': case 'format': {
        const spec = args.length > 1 ? v(1) : null, x = v(0);
        const r = (args.length < 2 || node.args[1]) && formatValue(x, this.strict && spec && spec.k === 'num' ? null : spec);
        if (r) return r;
        // Another value is its presentation.
        const shown = this.strict && !isPrimitive(x) && x.k !== 'unknown' ? this.stringOf(x) : null;
        return shown != null ? str(shown) : unknown(this.text(node));
      }
      // Of numbers, dates or strings (one kind).
      case 'мин': case 'min': case 'макс': case 'max': {
        const list = all();
        if (this.strict && list.length > 1 && list.every((a) => isPrimitive(a) || a.k === 'undef') && !(['num', 'date', 'str', 'bool'].includes(list[0].k) && list.every((a) => a.k === list[0].k))) this.fail('Операции сравнения на больше-меньше допустимы только для значений совпадающих примитивных типов (Булево, Число, Строка, Дата)', node);
        if (!list.length || !['num', 'date', 'str', 'bool'].includes(list[0].k) || !list.every((a) => a.k === list[0].k)) return unknown(this.text(node));
        if (list[0].k === 'bool') return bool(l === 'макс' || l === 'max' ? list.some((a) => a.v) : list.every((a) => a.v));
        const max = l === 'макс' || l === 'max';
        const cmp = (a, b) => (a.k === 'str' ? compareStrings(a.v, b.v) : compareValues(a, b));
        return list.reduce((best, a) => ((max ? cmp(a, best) > 0 : cmp(a, best) < 0) ? a : best));
      }
      case 'заполнитьзначениясвойств': case 'fillpropertyvalues': {
        const target = v(0);
        const source = v(1);
        if (this.strict && isPrimitive(target)) this.fail("Недопустимое значение параметра (параметр номер '1')", node);
        if (this.strict && isPrimitive(source)) this.fail("Недопустимое значение параметра (параметр номер '2')", node);
        // A key of the source the analysis does not know (Вставить(СтрЗаменить(Реквизит, ...)))
        // is not copied under its text: the target may get any key instead.
        const unnamed = source.k === 'struct' && [...source.map.values()].some((f) => f.key && f.key.k !== 'str' && !source.isMap);
        if ((unnamed || (source.k === 'struct' && source.open && !source.isMap)) && target.k === 'struct' && !target.isMap) target.open = true;
        let fields = source.k === 'struct' ? [...source.map.values()].filter((f) => source.isMap || !f.key || f.key.k === 'str').map((f) => [f.name, f.value])
          : source.k === 'rec' && source.host && source.host.fields ? (source.host.fields(this.hostSide(), source) || []).map(([n, x]) => [n, x || unknown(this.text(node) + '.' + n)])
          : source.k === 'rec' && source.rows ? [...(source.rows[source.pos] || (this.strict ? (source.columnList || []).map((c) => [c.toLowerCase(), UNDEF]) : []))]
          : source.k === 'rec' ? [...source.props.entries()].filter(([k]) => !k.startsWith('param:')) : [];
        // From an object of СхемаЗапроса: those of the target's keys it has as properties.
        if (source.k === 'rec' && source.qs && target.k === 'struct') {
          fields = [...target.map.values()].map((f) => { const x = qsMember(this.qsEnv(node), source, f.name.toLowerCase()); return [f.name, x === null ? unknown(this.text(node) + '.' + f.name) : x]; }).filter(([, x]) => x);
        }
        // From the form: the target's keys as the form's attributes and values.
        if (source.k === 'form' && target.k === 'struct') {
          // A key the form has neither as an attribute nor as a property of its own keeps its value.
          const has = (l) => !dbOn(this) || this.model.attributes.has(l) || FORM_SELF.has(l) || ['элементы', 'items', 'команды', 'commands', 'параметры', 'parameters', 'имяформы', 'formname', 'заголовок', 'title', 'толькопросмотр', 'readonly', 'уникальныйидентификатор', 'uuid', 'модифицированность', 'modified'].includes(l);
          fields = [...target.map.values()].filter((f) => has(f.name.toLowerCase())).map((f) => [f.name, this.formMember(f.name.toLowerCase(), f.name) || (this.strict && /^(модифицированность|modified)$/i.test(f.name) ? FALSE : null)]).filter(([, x]) => x);
        }
        if (source.k === 'md' && target.k === 'struct') {
          // Представление() is a method: not filled.
          fields = [...target.map.values()].filter((f) => !this.strict || !/^(представление|presentation|полноеимя|fullname)$/i.test(f.name)).map((f) => [f.name, mdProperty(this.index.source, source, f.name.toLowerCase(), !this.strict) || (this.strict && source.path.length === 2 && (MD_OBJECT_LISTS.test(f.name) || MD_VALUE_LISTS.test(f.name)) ? mdMember(source, f.name) : null)])
            // A name nothing is known of comes back as a path: such a key keeps its value.
            .filter(([n, x]) => x && !(this.strict && x.k === 'md' && source.path.length % 2 === 0 && x.path.length === source.path.length + 1 && !MD_OBJECT_LISTS.test(n) && !MD_VALUE_LISTS.test(n)));
        }
        // From a form item (a new group made like an existing one): the listed properties.
        // One the code did not set is named as Элементы.X.Свойство: the overlay takes it from Form.xml.
        if (source.k === 'item' && target.k === 'item' && args.length > 2) {
          const list = this.force(v(2));
          if (list.k === 'str') fields = list.v.split(',').map((n) => n.trim()).filter(Boolean)
            .map((n) => [n, this.force(this.getMember(source, n, n.toLowerCase(), node))]);
        }
        // The keys of a structure from an item: the properties every item has are there (whatever their
        // values), any other may be one of its kind's.
        if (source.k === 'item' && target.k === 'struct' && !target.isMap) {
          fields = [...target.map.values()].map((f) => {
            const x = this.force(this.getMember(source, f.name, f.name.toLowerCase(), node));
            return [f.name, isUnknownValue(x) && ITEM_COMMON.has(f.name.toLowerCase()) ? { ...x, present: true } : x];
          });
        }
        // From data: the target's keys as the data's fields. Of the form's
        // object only those its metadata has (a key it lacks keeps its value:
        // ЕстьРеквизитИлиСвойствоОбъекта); of other data each one may be there.
        if (source.k === 'data' && target.k === 'struct') {
          const meta = this.isMainData(source) ? this.ownerMeta() : null;
          const has = (n) => !meta || meta.attributes.some((a) => a.name.toLowerCase() === n) || meta.tabular.some((t) => t.name.toLowerCase() === n);
          fields = [...target.map.values()].filter((f) => has(f.name.toLowerCase())).map((f) => [f.name, meta ? this.dataValue(source.path + '.' + f.name) : unknown(source.path + '.' + f.name)]);
        }
        // From an object of the platform (Новый Файл(Имя)): a key it was not seen to
        // get may be one of its properties (Имя, Расширение) the analysis does not compute.
        if (source.k === 'rec' && target.k === 'struct' && !source.rows && !source.qs && !(source.host && source.host.fields)) {
          const own = this.strict ? platformEntry(String(source.type).toLowerCase()) : null;
          for (const f of target.map.values()) {
            const l = f.name.toLowerCase();
            if (own && !own.properties.has(l)) continue;
            if (!source.props.has(l)) fields.push([f.name, own ? this.force(this.getMember(source, f.name, l, node)) : unknown(this.text(node) + '.' + f.name)]);
          }
        }
        // From a value nothing is known of: each key may be overwritten.
        if ((source.k === 'unknown' || source.k === 'lazy') && target.k === 'struct') {
          // A key the analysis does not know keeps being that key (not its text).
          for (const [lname, f] of [...target.map]) if (f.key && f.key.k !== 'str' && !target.isMap) this.setField(target, lname, { ...f, value: unknown(this.text(node) + '.' + f.name) });
          fields = [...target.map.values()].filter((f) => target.isMap || !f.key || f.key.k === 'str').map((f) => [f.name, unknown(this.text(node) + '.' + f.name)]);
        }
        // A row of a tabular section has its number as well.
        if (this.strict && source.k === 'struct' && source.owner && source.owner.part && !source.owner.set && target.k === 'struct') {
          const no = this.lineNumber(source);
          if (no) fields = [...fields.filter(([n]) => String(n).toLowerCase() !== 'номерстроки'), ['НомерСтроки', no]];
        }
        let refused = [];
        if (dbOn(this) && (source.k === 'mdenum' || source.db || target.db)) ({ fields, refused } = dbFill(this, source, target, fields, (n) => this.force(this.getMember(source, n, n.toLowerCase(), node))));
        // The key «Description» takes Наименование of a reference, an object or a selection; of the two names of one attribute the first key does (1C 8.3.27).
        if (target.k === 'struct' && !target.isMap && (source.k === 'mdenum' || source.db || source.rows)) {
          const keys = [...new Set([...target.map.keys(), ...((target.columns && target.columns.keys()) || [])])];
          keys.forEach((key, i) => {
            const ru = isEnglish(key) && russianAttribute(key).toLowerCase(), of = ru && !fields.some(([n]) => String(n).toLowerCase() === key) && this.russianName(source, key) ? this.force(this.getMember(source, key, key, node)) : null;
            if (!of || isUnknownValue(of)) return;
            if (!keys.slice(0, i).includes(ru)) { fields = fields.filter(([n]) => String(n).toLowerCase() !== ru); fields.push([(target.map.get(key) || {}).name || key, of]); }
          });
        }
        // A map is filled neither from nor to: it has no properties.
        if (this.strict && ((target.k === 'struct' && target.isMap) || (source.k === 'struct' && source.isMap))) fields = [];
        // A structure gets only the keys it has (a new one is not added).
        if (target.k === 'struct' && !target.isMap && !target.ofData && !target.dcsType) {
          fields = fields.filter(([name]) => target.map.has(String(name).toLowerCase()) || (target.columns && (target.columns.has(String(name).toLowerCase()) || target.columns.has(ANY_COLUMN))));
        }
        // СписокСвойств and ИсключаяСвойства ("Имя, Код"): only the listed
        // properties are filled, the excluded ones keep their values.
        const names = (x) => (x.k === 'str' ? new Set(x.v.split(',').map((n) => n.trim().toLowerCase()).filter(Boolean)) : null);
        const only = args.length > 2 ? names(this.force(v(2))) : null;
        // Those listed win over those excluded; an empty list fills nothing.
        const except = args.length > 3 && !(this.strict && only) ? names(this.force(v(3))) : null;
        if (only && this.strict && target.k === 'struct' && !target.isMap && !target.ofData && !target.dcsType && !target.open && !(target.columns && target.columns.has(ANY_COLUMN))) {
          for (const n of this.force(v(2)).v.split(',').map((x) => x.trim()).filter(Boolean)) if (!target.map.has(n.toLowerCase()) && !(target.columns && target.columns.has(n.toLowerCase())) && argType(target) === 'структура') this.fail("Недопустимое значение параметра (параметр номер '3') (Поле '" + n + "' объекта 'Структура' не обнаружено)", node);
        }
        if (only && this.strict && (argType(source) === 'структура' || argType(source) === 'соответствие')) {
          for (const n of this.force(v(2)).v.split(',').map((x) => x.trim()).filter(Boolean)) if (source.k === 'struct' && !source.open && !source.isMap && !source.map.has(n.toLowerCase())) this.fail("Недопустимое значение параметра (параметр номер '3') (Поле '" + n + "' объекта 'Структура' не обнаружено)", node);
        }
        if (only && (only.size || this.strict)) fields = fields.filter(([name]) => only.has(String(name).toLowerCase()));
        if (except) fields = fields.filter(([name]) => !except.has(String(name).toLowerCase()));
        // A row of a tabular section: НомерСтроки and Ссылка are read only, never filled.
        if (target.ofData || (target.k === 'struct' && target.owner && target.owner.part)) fields = fields.filter(([name]) => !['номерстроки', 'linenumber', 'ссылка', 'ref'].includes(String(name).toLowerCase()));
        // An object of XDTO takes the properties it has; one whose filling is not known leaves it unknown.
        if (target.k === 'rec' && target.host && target.host.takes) {
          const h = this.hostSide();
          h.hostNode = node;
          fields = fields.filter(([name, value]) => { const t = target.host.takes(h, target, String(name), this.force(value)); if (t === null) target.host.spoil(h, target); return t; });
        }
        // A collection property (a filter group's Элементы) is read only: not copied.
        for (const [name, value] of fields) if (!(value && value.k === 'array' && value.dcsItems)) this.setMember(target, name, String(name).toLowerCase(), value, node);
        const no = refused.find((n) => !(only && only.size && !only.has(n.toLowerCase())) && !(except && except.has(n.toLowerCase())));
        if (no) this.fail("Ошибка установки значения свойства '" + no + "': " + (no === 'Родитель' ? 'Справочник не многоуровневый' : 'Справочник не имеет владельца'), node);
        return UNDEF;
      }
      // Dialogs: the continuation runs as if the user agreed (Да, ОК); a
      // question asked synchronously answers Да.
      // Dialogs: the answer is the button the user pressed (a question of the
      // evaluation, a window of the interactive form), else the default one.
      case 'показатьвопрос': case 'showquerybox': {
        const answer = this.dialogAnswer(node, args, 1);
        return this.continueWith(this.force(v(0)), [answer], 'ответ на вопрос');
      }
      case 'показатьпредупреждение': case 'showmessagebox':
        this.dialogWarning(node, args, 1);
        return this.continueWith(this.force(v(0)), [], 'предупреждение закрыто');
      case 'выполнитьобработкуоповещения': case 'executenotifyprocessing':
        return this.continueWith(this.force(v(0)), [v(1)], 'обработка оповещения', true);
      // The session: the current date and user are data of the data set.
      // A run (mocks.now, code-run.mjs) computes them.
      case 'текущаядата': case 'currentdate': case 'текущаядатасеанса': case 'currentsessiondate':
        return this.mocks.now && !this.mocks.data.has('текущаядата') ? { k: 'date', v: this.mocks.now.local } : this.dataValue('ТекущаяДата');
      case 'текущаяуниверсальнаядата': case 'currentuniversaldate':
        return this.mocks.now && !this.mocks.data.has('текущаядата') ? { k: 'date', v: this.mocks.now.universal } : this.dataValue('ТекущаяДата');
      case 'текущаяуниверсальнаядатавмиллисекундах': case 'currentuniversaldateinmilliseconds':
        return num(this.mocks.now ? this.mocks.now.ms : Date.now() + 62135596800000);
      // The language of the session: the configuration's own; the connection: not a slow one.
      case 'текущийязык': case 'currentlanguage': {
        const main = this.strict && /<DefaultLanguage>Language\.([^<]+)</.exec(this.index.source.read('', 'Configuration.xml') || '');
        return main ? { k: 'md', path: ['Languages', main[1]] } : unknown(this.text(node));
      }
      case 'получитьскоростьклиентскогосоединения': case 'getclientconnectionspeed':
        return this.strict ? { k: 'enum', text: 'СкоростьКлиентскогоСоединения.Обычная' } : unknown(this.text(node));
      // The parameters of the session in the data are of the one they were taken in: it has no client.
      case 'текущийрежимзапуска': case 'currentrunmode':
        return this.onClient() && this.frame && this.frame.ctx === 'client' ? { k: 'enum', text: 'РежимЗапускаКлиентскогоПриложения.УправляемоеПриложение' } : dbOn(this) ? UNDEF : unknown(this.text(node));
      case 'имяпользователя': case 'username': return this.dataValue('ИмяПользователя');
      case 'полноеимяпользователя': case 'userfullname': return this.dataValue('ПолноеИмяПользователя');
      // Other forms: what a form opened by the code returns is data of the data
      // set (forms); with it the continuation or the form's ОбработкаВыбора runs.
      case 'открытьформу': case 'openform': {
        const name = s(0);
        const result = this.formResult(name);
        const notify = this.force(v(6));
        const owner = this.force(v(2));
        this.requestForm(name, v(1), notify, owner, node, { answered: result !== undefined });
        // What it returns is the form opened (an object the analysis does not
        // have): the strict mode must not read it as Неопределено.
        const opened = this.strict ? unknown(this.text(node)) : UNDEF;
        if (result === undefined) { this.note('assumption', 'ОткрытьФорму(' + (name || '?') + '): результат формы не задан набором данных'); return opened; }
        if (notify.k === 'notify') { this.continueWith(notify, [result], 'форма ' + name + ' закрыта'); return opened; }
        // An owner (the form or one of its items) gets the choice.
        if (owner.k === 'form' || owner.k === 'item') this.runFormEvent('ChoiceProcessing', [result, { k: 'unknown', text: name }], 'выбор из формы ' + name);
        return opened;
      }
      case 'открытьформуасинх': case 'openformasync': case 'открытьформумодально': case 'openformmodal': {
        // The result is needed right here: the window opens, its result does not come back.
        const result = this.formResult(s(0));
        this.requestForm(s(0), v(1), null, null, node, { answered: result !== undefined, modal: true });
        return result === undefined ? unknown(this.text(node)) : result;
      }
      case 'вопросасинх': case 'doqueryboxasync': return promise(this.dialogAnswer(node, args, 0));
      case 'предупреждениеасинх': case 'domessageboxasync': this.dialogWarning(node, args, 0); return promise(UNDEF);
      case 'предупреждение': case 'domessagebox': this.dialogWarning(node, args, 0); return UNDEF;
      // Оповестить reaches the form itself too: its ОбработкаОповещения runs.
      case 'оповестить': case 'notify':
        this.runFormEvent('NotificationProcessing', [v(0), v(1), v(2)], 'оповещение ' + (s(0) || ''));
        return UNDEF;
      case 'подключитьобработчикожидания': case 'attachidlehandler':
        this.attachIdle(s(0));
        return UNDEF;
      case 'отключитьобработчикожидания': case 'detachidlehandler':
        this.detachIdle(s(0));
        return UNDEF;
      case 'вопрос': case 'doquerybox': return this.dialogAnswer(node, args, 0);
      // Выполнить(Текст): the code of the text may assign any variable of the
      // method and any field of a structure it reaches (Параметры.Результат =).
      case 'выполнить': case 'execute': {
        const status = this.executeText(this.force(v(0)), node);
        if (status && status.raised) { const err = new BslException(status.error || 'исключение'); err.captured = status.captured; err.errorInfo = status.errorInfo; throw err; }
        return UNDEF;
      }
      case 'рольдоступна': case 'isinrole': {
        const role = s(0) && this.mocks.roles.get(mockKey(s(0)));
        if (this.strict && s(0) != null && !/^[\p{L}_][\p{L}\d_]*$/u.test(s(0))) this.fail("Недопустимое значение параметра (параметр номер '1')", node);
        if (typeof role === 'boolean') return bool(role);
        // Roles the set does not list follow its full rights flag.
        if (this.mocks.fullRights) { this.note('assumption', 'ПравоДоступа/РольДоступна = Истина: показ для полных прав'); return TRUE; }
        return FALSE;
      }
      // All rights given: every field is open with no condition.
      case 'параметрыдоступа': case 'accessparameters': {
        if (!dbOn(this) || !this.mocks.fullRights) return unknown(this.text(node));
        const r = this.newRec('ПараметрыДоступа');
        r.exactType = true; r.props.set('доступность', TRUE); r.props.set('ограничениеусловием', FALSE);
        return r;
      }
      case 'праводоступа': case 'accessright':
        if (this.strict && s(0)) {
          const right = s(0).trim(), object = v(1);
          if (!ACCESS_RIGHTS.has(right.toLowerCase())) this.fail('Указанное право не существует: ' + s(0), node);
          if (object.k === 'md' && object.path.length === 2 && object.path[0] === 'Catalogs' && NO_CATALOG_RIGHTS.has(right.toLowerCase())) this.fail('Право ' + right + ' неприменимо к ' + mdFullName(object), node);
        }
        if (this.mocks.fullRights) { this.note('assumption', 'ПравоДоступа/РольДоступна = Истина: показ для полных прав'); return TRUE; }
        return FALSE;
      case 'установитьпараметрыфункциональныхопцийформы': case 'setformfunctionaloptionparameters': if (dbOn(this)) this.jset((this.formOptions ||= new Map()), 'параметры', v(0)); return UNDEF;
      case 'получитьфункциональнуюопциюформы': case 'getformfunctionaloption': {
        if (!dbOn(this)) return unknown(this.text(node));
        const given = this.formOptions && this.formOptions.get('параметры'), own = given && dbOption(this, s(0), given);
        if (own) return own;
        const option = s(0) ? this.mocks.options.get(mockKey(s(0))) : undefined;
        return option !== undefined ? mockValue(option) : dbOption(this, s(0), null) || unknown(this.text(node));
      }
      case 'получитьфункциональнуюопцию': case 'getfunctionaloption': {
        if (s(0)) this.optionReads.set(mockKey(s(0)), s(0));
        // With parameters of its own the value is another one than the set's (read without them).
        if (node.args.length > 1 && node.args[1]) return dbOption(this, s(0), v(1)) || unknown(this.text(node));
        const option = s(0) ? this.mocks.options.get(mockKey(s(0))) : undefined;
        if (option !== undefined) return mockValue(option);
        if (this.needs) this.needs.name('option', s(0));
        return dbOption(this, s(0), null) || unknown(this.text(node));
      }
      // The error caught by the nearest Исключение.
      case 'описаниеошибки': case 'errordescription':
      case 'подробноепредставлениеошибки': case 'detailerrordescription':
        if (node.args[0] && v(0).errorTexts) return v(0).errorTexts.detail;
        if (this.lastErrorUnknown) return unknown(this.text(node));
        return str(this.lastError || '');
      case 'краткоепредставлениеошибки': case 'brieferrordescription':
        if (node.args[0] && v(0).errorTexts) return v(0).errorTexts.brief;
        if (this.lastErrorUnknown) return unknown(this.text(node));
        if (this.lastErrorInfo && this.lastErrorInfo.cause) return str(this.lastErrorInfo.cause);
        return str(this.lastErrorText != null ? this.lastErrorText : this.lastError || '');
      case 'информацияобошибке': case 'errorinfo': {
        const info = Object.assign(this.newRec('ИнформацияОбОшибке'), { exactType: true });
        const deep = !this.lastErrorUnknown && this.lastErrorInfo && this.lastErrorInfo.cause ? this.lastErrorInfo : null;
        const text = this.lastErrorUnknown ? unknown(this.text(node) + '.Описание') : deep ? str(deep.outer) : str(this.lastErrorText != null ? this.lastErrorText : this.lastError || '');
        info.errorTexts = {
          brief: this.lastErrorUnknown ? unknown('КраткоеПредставлениеОшибки(…)') : deep ? str(deep.cause) : text,
          detail: this.lastErrorUnknown ? unknown('ПодробноеПредставлениеОшибки(…)') : str(this.lastError || ''),
        };
        info.props.set('описание', text);
        info.props.set('description', text);
        if (this.lastErrorInfo && !this.lastErrorUnknown) {
          for (const n of ['код', 'code']) info.props.set(n, this.lastErrorInfo.code);
          for (const n of ['дополнительнаяинформация', 'additionalinfo']) info.props.set(n, this.lastErrorInfo.extra);
        }
        let cause = UNDEF;
        if (deep) {
          cause = Object.assign(this.newRec('ИнформацияОбОшибке'), { exactType: true });
          for (const n of ['описание', 'description']) cause.props.set(n, str(deep.cause));
          for (const n of ['причина', 'cause']) cause.props.set(n, UNDEF);
        }
        info.props.set('причина', cause);
        info.props.set('cause', cause);
        return info;
      }
      // The temporary storage: a value put there is the one got back.
      case 'поместитьвовременноехранилище': case 'puttotempstorage': {
        const address = s(1) && /^e1cib\/tempstorage\//i.test(s(1)) ? s(1) : 'e1cib/tempstorage/' + newUuid();
        this.tempStorage.set(address, v(0));
        return str(address);
      }
      case 'получитьизвременногохранилища': case 'getfromtempstorage':
        if (s(0) != null && this.tempStorage.has(s(0))) return this.tempStorage.get(s(0));
        if (this.strict && s(0) != null && !/^e1cib\/tempstorage\//i.test(s(0))) this.fail("Неправильный путь к файлу '" + s(0) + "'", node);
        // An address of another session: nothing there.
        if (this.strict && s(0) != null) return UNDEF;
        return unknown(this.text(node));
      case 'удалитьизвременногохранилища': case 'deletefromtempstorage':
        if (s(0) != null) this.tempStorage.delete(s(0));
        return UNDEF;
      case 'начатьтранзакцию': case 'begintransaction': this.transactions++; return UNDEF;
      case 'зафиксироватьтранзакцию': case 'committransaction':
      case 'отменитьтранзакцию': case 'rollbacktransaction': this.transactions = Math.max(0, this.transactions - 1); return UNDEF;
      case 'получитьнавигационнуюссылку': case 'geturl': {
        const x = v(0), at = v(1), bad = "Недопустимое значение параметра (параметр номер '1')";
        if (!this.strict || x.mock || x.k === 'unknown') return unknown(this.text(node));
        if (at.k === 'str' && at.v && (['str', 'num', 'bool', 'date', 'null'].includes(x.k))) this.fail('Ошибка получения навигационной ссылки. Возможно передана некорректная ссылка.', node);
        if (x.k === 'undef') this.fail(bad, node);
        if (x.k === 'md') {
          const full = mdFullName(x), kind = String(x.path[0] || '');
          if (x.path.length === 2 && full) return str('e1cib/' + (/^(Reports|DataProcessors)$/.test(kind) ? 'app' : 'list') + '/' + full);
          if (x.path.length > 2 && full) this.fail(bad + ' (Нельзя получить навигационную ссылку на объект метаданных ' + full + ')', node);
          return unknown(this.text(node));
        }
        const type = x.k === 'mdenum' ? /^([\p{L}]+)Ссылка\.(.+)$/u.exec(refTypeOf(x.text) || '') : null;
        if (type && type[1] !== 'Перечисление') {
          const id = x.uuid || refId(this.mocks, x.text), part = at.k === 'str' && at.v ? '.' + at.v : '';
          const [a, b, c, d, e] = String(id || '').split('-');
          return e && (at.k === 'str' || at.k === 'undef') ? str('e1cib/data/' + type[1] + '.' + type[2] + part + '?ref=' + d + e + c + b + a) : unknown(this.text(node));
        }
        const shown = isPrimitive(x) || type ? this.stringOf({ k: 'type', name: type ? type[0] : { str: 'Строка', num: 'Число', bool: 'Булево', date: 'Дата', null: 'Null' }[x.k] }) : null;
        if (shown) this.fail(bad + ' (Нельзя получить навигационную ссылку от значения типа ' + shown + ')', node);
        return unknown(this.text(node));
      }
      case 'транзакцияактивна': case 'transactionactive': return bool(this.transactions > 0);
      // The form's data outside a form: the value itself.
      case 'данныеформывзначение': case 'formdatatovalue':
        if (this.strict && (isPrimitive(v(0)) || v(0).valueList || v(0).k === 'undef')) this.fail("Несоответствие типов (параметр номер '1')", node);
        return v(0);
      case 'значениевданныеформы': case 'valuetoformdata':
      case 'копироватьданныеформы': case 'copyformdata':
        if (this.strict && args[0] && (isPrimitive(v(0)) || v(0).k === 'undef' || v(0).k === 'type') && !v(0).mock) this.fail("Несоответствие типов (параметр номер '1')", node);
        if (args[1] && args[1].ref) args[1].ref(v(0));
        return UNDEF;
      // The privileged, safe and exclusive modes: what the code set it reads back;
      // the mode the caller gave stays unknown (privileged calls nest).
      case 'установитьпривилегированныйрежим': case 'setprivilegedmode':
        { const f = this.force(v(0)); this.privileged = f.k === 'bool' ? Math.max(0, (this.privileged || 0) + (f.v ? 1 : -1)) : 0; }
        return UNDEF;
      case 'привилегированныйрежим': case 'privilegedmode': return this.privileged > 0 ? TRUE : dbOn(this) ? FALSE : unknown(this.text(node));
      case 'установитьбезопасныйрежим': case 'setsafemode':
        { const f = this.force(v(0)); this.safeMode = f.k === 'bool' && f.v ? TRUE : null; }
        return UNDEF;
      case 'получитьотключениебезопасногорежима': case 'getsafemodedisabled': if (dbOn(this)) return FALSE; return unknown(this.text(node));
      case 'безопасныйрежим': case 'safemode': return this.safeMode || (dbOn(this) ? FALSE : unknown(this.text(node)));
      case 'установитьмонопольныйрежим': case 'setexclusivemode':
        { const f = this.force(v(0)); this.exclusive = f.k === 'bool' ? f : null; }
        return UNDEF;
      // The code run is that of the configuration of the base.
      case 'конфигурацияизменена': case 'configurationchanged': case 'конфигурациябазыданныхизмененадинамически': case 'databaseconfigurationchangeddynamically':
        return dbOn(this) ? FALSE : unknown(this.text(node));
      case 'монопольныйрежим': case 'exclusivemode': return this.exclusive || (dbOn(this) ? FALSE : unknown(this.text(node)));
      // Procedures that change nothing the code reads back.
      case 'состояние': case 'status':
      case 'очиститьсообщения': case 'clearmessages':
      case 'записьжурналарегистрации': case 'writelogevent':
      case 'заблокироватьданныедляредактирования': case 'lockdataforedit':
      case 'разблокироватьданныедляредактирования': case 'unlockdataforedit':
      case 'показатьзначение': case 'showvalue':
      case 'показатьоповещениепользователя': case 'shownotificationuser': case 'showusernotification':
      case 'установитьотключениебезопасногорежима': case 'setsafemodedisabled':
      case 'оповеститьобизменении': case 'notifychanged':
      case 'обновитьповторноиспользуемыезначения': case 'refreshreusablevalues':
      case 'установитьпараметрыфункциональныхопцийформы': case 'setformfunctionaloptionparameters':
      case 'установитьпараметрыфункциональныхопцийинтерфейса': case 'setinterfacefunctionaloptionparameters':
        return UNDEF;
      // Rights to data: as ПравоДоступа.
      case 'значениеразрешено': case 'valueisallowed':
      case 'чтениеобъектаразрешено': case 'objectreadingallowed':
      case 'изменениеобъектаразрешено': case 'objectmodificationallowed':
        if (this.mocks.fullRights) { this.note('assumption', 'ПравоДоступа/РольДоступна = Истина: показ для полных прав'); return TRUE; }
        return unknown(this.text(node));
      // JSON through ЧтениеJSON / ЗаписьJSON.
      case 'прочитатьjson': case 'readjson': {
        if (this.strict && args[1] && args[1].value && v(1).k !== 'bool' && v(1).k !== 'undef' && (isPrimitive(v(1)) || isCollection(v(1)))) this.fail("Несоответствие типов (параметр номер '2')", node);
        if (this.strict && args.length > 2 && args[2] && args[2].value && !['str', 'array', 'undef'].includes(v(2).k) && (isPrimitive(v(2)) || isCollection(v(2)))) this.fail("Несоответствие типов (параметр номер '3')", node);
        if (this.strict && args.length > 3 && args[3] && args[3].value && v(3).k !== 'undef' && (isPrimitive(v(3)) || isCollection(v(3)))) this.fail("Несоответствие типов (параметр номер '4')", node);
        const reader = v(0);
        if (reader.k !== 'rec' || !/^(чтениеjson|jsonreader)$/i.test(reader.type || '') || reader.jsonText === null) return unknown(this.text(node));
        const asMap = v(1).k === 'bool' && v(1).v, whole = reader.jsonText !== undefined && reader.jsonTokens === undefined && !reader.jsonWhole;
        let parsed = BROKEN_JSON;
        try { if (whole) parsed = jsonParse(reader.jsonText); } catch { /* 1C takes more than JSON has: by the tokens */ }
        if (parsed === BROKEN_JSON) {
          const r = jsonReadValue(reader, {
            array: (items) => ({ k: 'array', items, conds: items.map(() => null) }),
            object: (pairs) => {
              const s = this.born({ k: 'struct', isMap: asMap, map: new Entries() });
              for (const [name, value] of pairs) { if (!asMap && !JSON_NAME.test(name)) this.fail(badJsonText(name), node); const key = str(name); s.map.set(this.keyOf(s, key), { name, key, value }); }
              return s;
            },
          });
          if (r && r.error) this.fail(r.error, node);
          return r ? r.value : unknown(this.text(node));
        }
        reader.jsonWhole = true;
        const wrong = asMap ? null : badJsonName(parsed);
        if (wrong != null && this.strict) this.fail(badJsonText(wrong), node);
        return this.fromJson(parsed, asMap);
      }
      // A value as a text of JSON, without an object of writing (8.5.4): a structure and an array, no Соответствие, date or Null.
      case 'записатьзначениеjson': case 'writejsonvalue': {
        if (!this.strict || args.length > 1) return unknown(this.text(node));
        const fits = (y) => { const x = this.force(y); return !x || x.k === 'unknown' || x.mock ? null : x.k === 'struct' ? !x.isMap && all3(mapFields(x).map((f) => fits(f.value))) : x.k === 'array' ? !x.valueTable && !x.valueList && all3(x.items.map(fits)) : ['str', 'num', 'bool', 'undef'].includes(x.k); };
        const all3 = (list) => (list.includes(false) ? false : list.includes(null) ? null : true);
        const ok = fits(v(0));
        if (ok === false) this.fail('Значение содержит данные недопустимых типов.', node);
        const text = ok ? jsonOf(v(0), (x) => this.force(x), JSON_DEFAULT) : null;
        return text == null ? unknown(this.text(node)) : str(text);
      }
      case 'прочитатьзначениеjson': case 'readjsonvalue': {
        if (!this.strict || args.length > 1 || v(0).k !== 'str') { if (this.strict && !v(0).mock && ['num', 'bool', 'date', 'array', 'struct'].includes(v(0).k)) this.fail("Несоответствие типов (параметр номер '1')", node); return unknown(this.text(node)); }
        let parsed;
        // What stands after the value is not read.
        try { parsed = jsonParse(v(0).v); } catch { const t = v(0).v, m = /^\s*(?:-?\d+(?:\.\d+)?(?:e[-+]?\d+)?|true|false|null|"(?:[^"\\]|\\.)*")(?=\s)/i.exec(t); try { parsed = jsonParse(m ? m[0] : jsonHead(t)); } catch { this.fail('Строка не является допустимой строкой JSON.', node); } }
        const wrong = badJsonName(parsed);
        if (wrong != null) this.fail(badJsonText(wrong), node);
        return this.fromJson(parsed, false);
      }
      case 'записатьjson': case 'writejson': {
        const writer = v(0);
        const text = writer.k === 'rec' && writer.jsonOut != null ? jsonOf(v(1), (x) => this.force(x), writer.jsonFmt || JSON_DEFAULT) : null;
        if (text == null) {
          if (this.strict && writer.k === 'rec' && writer.jsonOut != null && isWritable(this.force(v(1)))) this.fail('Значение содержит данные недопустимых типов.', node);
          if (writer.k === 'rec' && writer.jsonOut === undefined && /^(записьjson|jsonwriter)$/i.test(writer.type || '')) this.fail('Приемник данных JSON не открыт', node);
          if (writer.k === 'rec') writer.jsonOut = null;
          return UNDEF;
        }
        const put = jsonPut(writer, text);
        if (put.k === 'error') this.fail(put.text, node);
        return UNDEF;
      }
      // Вычислить: the expression of the text in this method's variables.
      case 'вычислить': case 'eval': {
        if (s(0) == null) return unknown(this.text(node));
        const wrong = this.strict && this.options.runText !== false ? expressionError(s(0)) : null;
        if (wrong) this.fail('{<Неизвестный модуль>(' + wrong.line + ',' + wrong.col + ')}: ' + wrong.message, node);
        let expr;
        try { expr = parseModule('Функция __Вычислить()\nВозврат ' + s(0) + ';\nКонецФункции').methods.get('__вычислить').body[0].value; } catch { expr = null; }
        if (!expr) return unknown(this.text(node));
        // Its nodes are of another text: no question names them.
        const probe = this.probe;
        this.probe = null;
        let r;
        try { r = this.force(this.eval(expr)); } finally { this.probe = probe; }
        return r.k === 'unknown' ? unknown(this.text(node)) : r;
      }
      case 'предопределенноезначение': case 'predefinedvalue':
        if (this.strict && s(0) != null) {
          const parts = s(0).split('.'), plural = QUERY_COLLECTIONS[parts[0].toLowerCase()], missing = 'Предопределенное значение "' + s(0) + '" не найдено.';
          if (!/^[\p{L}\d_.]+$/u.test(s(0))) this.fail(missing, node);
          if (/^[\p{L}\d_.]*$/u.test(s(0)) && /^(справочник|документ|перечисление|план|бизнес|задача)/i.test(parts[0]) === false && !/^[A-Za-z]/.test(s(0))) this.fail(missing, node);
          if (plural && parts.length >= 2 && !this.hasMetadata(plural, parts[1])) this.fail(missing, node);
          if (plural === 'перечисления' && parts.length === 3 && !/^(пустаяссылка|emptyref)$/i.test(parts[2]) && this.enumHas(parts[1], parts[2]) === false) this.fail(missing, node);
        }
        return s(0) ? { k: 'mdenum', text: this.strict ? refSpelling(s(0)) : s(0) } : unknown(this.text(node));
      // ИзXMLТипа("CatalogRef.Валюты", ""): the type of an object the configuration has,
      // Неопределено for one it has not (the dump answers); the rest — bsl-platform.mjs.
      case 'изxmlтипа': case 'fromxmltype': {
        const name = this.force(v(0)), ns = this.force(v(1));
        const m = name.k === 'str' && ns.k === 'str' ? /^(CatalogRef|CatalogObject|DocumentRef|DocumentObject|EnumRef|ChartOfCharacteristicTypesRef|ChartOfAccountsRef|ChartOfCalculationTypesRef|BusinessProcessRef|TaskRef|ExchangePlanRef)\.([\p{L}_][\p{L}\d_]*)$/u.exec(name.v) : null;
        if (m && this.index.source) {
          if (ns.v !== '') return UNDEF;
          const kind = m[1].replace(/(Ref|Object)$/, '');
          const dir = { Catalog: 'Catalogs', Document: 'Documents', Enum: 'Enums', ChartOfCharacteristicTypes: 'ChartsOfCharacteristicTypes', ChartOfAccounts: 'ChartsOfAccounts',
            ChartOfCalculationTypes: 'ChartsOfCalculationTypes', BusinessProcess: 'BusinessProcesses', Task: 'Tasks', ExchangePlan: 'ExchangePlans' }[kind];
          const ru = { Catalog: 'Справочник', Document: 'Документ', Enum: 'Перечисление', ChartOfCharacteristicTypes: 'ПланВидовХарактеристик', ChartOfAccounts: 'ПланСчетов',
            ChartOfCalculationTypes: 'ПланВидовРасчета', BusinessProcess: 'БизнесПроцесс', Task: 'Задача', ExchangePlan: 'ПланОбмена' }[kind];
          const src = this.index.source;
          const has = ['', ...src.extensions].some((o) => src.read(o, dir + '/' + m[2] + '.xml') != null);
          return has ? { k: 'type', name: ru + (/Ref$/.test(m[1]) ? 'Ссылка' : 'Объект') + '.' + m[2] } : UNDEF;
        }
        const r = GLOBAL_FUNCTIONS[l]([name, ns]);
        return r || unknown(this.text(node));
      }
      // A template of the object of the module (its object or manager module): ПолучитьМакет("Имя").
      case 'получитьмакет': case 'gettemplate':
        return (args.length === 1 && this.ownTemplate(v(0), node)) || unknown(this.text(node));
      // A common text template: its text from the dump (an extension's first).
      case 'получитьобщиймакет': case 'getcommontemplate': {
        const x = this.force(v(0));
        const name = x.k === 'str' ? x.v : x.k === 'md' && x.path.length === 2 && /^(ОбщиеМакеты|CommonTemplates)$/i.test(x.path[0]) ? x.path[1] : null;
        const src = this.index.source;
        if (!name || !/^[\p{L}_][\p{L}\d_]*$/u.test(name) || !src) return unknown(this.text(node));
        return this.templateValue('ОбщиеМакеты', name, name, node) || unknown(this.text(node));
      }
      default: {
        // The rest of the global context the platform computes (bsl-builtins.mjs).
        // A reference named (a predefined item): its identifier is among the data.
        if ((l === 'xmlстрока' || l === 'xmlstring') && node.args[0]) {
          const x = v(0);
          if (this.strict && x.k === 'rec' && x.type === 'ХранилищеЗначения') { const b = storageBytes(this.hostSide(), x); return b ? str(binBase64(b, true).replace(/\r/g, '')) : unknown(this.text(node)); }
          if (x.k === 'mdenum' && !x.mock && !/^(перечисления|enums)\./i.test(x.text)) { const id = refId(this.mocks, x.text); if (!id && this.needs) this.needs.object(x.text); return id ? str(id) : unknown(this.text(node)); }
        }
        if ((l === 'xmlзначение' || l === 'xmlvalue') && node.args.length > 1) {
          const t = v(0), x = v(1), m = t.k === 'type' && x.k === 'str' && /^(\p{L}+)Ссылка\.(.+)$/u.exec(t.name), md = m && mdByFullName(m[1] + '.' + m[2]);
          if (md) {
            const owner = refSpelling(m[1] + '.' + m[2] + '.X').split('.').slice(0, 2).join('.');
            if (m[1] === 'Перечисление') return { k: 'mdenum', text: owner + '.' + (x.v || 'ПустаяСсылка') };
            return refById(this.mocks, owner, x.v) || unknown(this.text(node));
          }
        }
        const fn = GLOBAL_FUNCTIONS[l];
        const given = args.map((a) => (a && a.value ? this.force(a.value) : OMITTED));
        if (isHostFunction(l)) return hostFunction(this.hostSide(), l, given, node) || unknown(this.text(node));
        for (const i of STRING_ARGS[l] || []) if (given[i] && i < args.length) {
          if (['num', 'bool', 'date', 'undef', 'null'].includes(given[i].k)) given[i] = str(plain(given[i]));
          else if (this.strict && !given[i].mock && ['array', 'struct', 'type', 'typedesc'].includes(given[i].k)) { const t = this.stringOf(given[i]); if (typeof t === 'string') given[i] = str(t); }
          // A reference and an item of an enumeration are taken by their presentation (8.3.27).
          else if (this.strict && /^(md)?enum$/.test(given[i].k)) { const t = s(i); if (t != null) given[i] = str(t); }
        }
        const r = fn && fn(given);
        if (r && r.k === 'array' && /^(получитьсклонениястроки|getstringdeclensions)$/.test(l) && given.length > 2 && given[0].v !== r.items[0].v && this.strict) this.action('assumed', 'Склонение составлено по правилам языка, у платформы может отличаться: ' + given[0].v, node);
        if (r && r.k === 'error') this.fail(r.text, node);
        // A function of the environment ...Асинх (ПоместитьФайлНаСерверАсинх,
        // ПодключитьРасширениеРаботыСФайламиАсинх): an Обещание of what it gives.
        if (!r && ASYNC_NAME.test(l)) return promise(unknown(this.text(node)));
        return r || unknown(this.text(node));
      }
    }
    return unknown(this.text(node));
  }

  // An error of the platform at a node: raised as 1C raises it.
  // Each one is recorded (platformErrors): the analysis of code for an agent
  // lists the errors of every path it ran, the path's conditions with them, and
  // whether a Попытка of the code takes it.
  fail(text, node) {
    if (this.saidName && text.endsWith(this.saidName[0])) text = text.slice(0, -this.saidName[0].length) + this.saidName[1];
    if (text.endsWith('не обнаружено ()')) text = text.slice(0, -3);
    const line = node ? node.line : 0;
    const src = this.frame && this.frame.src;
    const where = moduleTitle(src && src.name);
    const key = where + '|' + line + '|' + text;
    const conds = this.cond.filter(Boolean);
    const was = this.platformErrors.get(key);
    // An error on every path wins over the same error under conditions.
    if (!was || (was.conds.length && !conds.length)) {
      this.platformErrors.set(key, {
        message: text, module: where, path: src ? src.name : '', line,
        method: this.frame && this.frame.method ? this.frame.method.name : '',
        conds, handled: this.tryDepth > 0,
        // In the method the run started from (its values are its own), or in one
        // it calls with the caller's values (an approximation of them may be wrong).
        top: !!(this.probe && this.frame && this.frame.method === this.probe.method),
      });
    }
    const err = new BslException(this.errorDescription(text, line));
    err.errorInfo = NO_ERROR_INFO;
    throw err;
  }

  // A mistake of the code 1C does not raise (an Обещание used without Ждать):
  // recorded as the errors are, marked as a warning; the run goes on.
  warn(text, node) {
    const line = node ? node.line : 0;
    const src = this.frame && this.frame.src;
    const where = moduleTitle(src && src.name);
    const key = where + '|' + line + '|' + text;
    const conds = this.cond.filter(Boolean);
    const was = this.platformErrors.get(key);
    if (!was || (was.conds.length && !conds.length)) {
      this.platformErrors.set(key, {
        message: text, module: where, path: src ? src.name : '', line,
        method: this.frame && this.frame.method ? this.frame.method.name : '',
        conds, handled: false, warning: true,
        top: !!(this.probe && this.frame && this.frame.method === this.probe.method),
      });
    }
  }

  // ОписаниеОшибки of an error raised at a line of the current module.
  errorDescription(text, line) {
    const src = this.frame && this.frame.src;
    return '{' + moduleTitle(src && src.name) + '(' + line + ')}: ' + text;
  }

  caCount() {
    const items = this.ca.props.get('элементы') || this.ca.props.get('items');
    return items && items.k === 'rec' ? items.items.length : 0;
  }

  collectConditionalAppearance(from = 0) {
    const items = this.ca.props.get('элементы') || this.ca.props.get('items');
    if (!items || items.k !== 'rec') return;
    items.items.forEach((rule, i) => {
      if (i < from) return;
      const effect = { op: 'conditionalAppearance', fields: [], filter: [], filterItems: [], appearance: {} };
      const fields = rule.props.get('поля') || rule.props.get('fields');
      const fieldItems = fields && (fields.props.get('элементы') || fields.props.get('items'));
      if (fieldItems) for (const f of fieldItems.items) { const p = f.props.get('поле') || f.props.get('field'); effect.fields.push(p ? (p.field || show(p)) : '?'); }
      const filter = rule.props.get('отбор') || rule.props.get('filter');
      const filterItems = filter && (filter.props.get('элементы') || filter.props.get('items'));
      if (filterItems) {
        for (const f of filterItems.items) {
          const left = f.props.get('левоезначение') || f.props.get('leftvalue');
          const cmp = f.props.get('видсравнения') || f.props.get('comparisontype');
          const right = f.props.get('правоезначение') || f.props.get('rightvalue');
          effect.filter.push([left ? (left.field || show(left)) : '?', cmp ? show(cmp).replace(/^ВидСравненияКомпоновкиДанных\./, '') : '?', right ? show(right) : ''].join(' ').trim());
          effect.filterItems.push({
            left: left && left.field ? left.field : null,
            cmp: cmp ? show(cmp).replace(/^ВидСравненияКомпоновкиДанных\./, '') : null,
            right: !right ? null : right.k === 'bool' ? String(right.v) : right.k === 'num' || right.k === 'str' ? String(right.v)
              : right.k === 'undef' ? 'Неопределено' : right.k === 'mdenum' || right.k === 'enum' ? right.text : null,
          });
        }
      }
      const app = rule.props.get('оформление') || rule.props.get('appearance');
      if (app) for (const [k, p] of app.props) if (k.startsWith('param:')) effect.appearance[p.name] = show(p.value);
      effect.cond = items.itemConds[i] || [];
      this.withAtoms(effect);
      effect.src = rule.srcEffect ? rule.srcEffect.src.replace(/\/Ext\/.*$/, '') + ':' + rule.srcEffect.line : '?';
      if (rule.srcEffect && rule.srcEffect.byExtension) effect.byExtension = true;
      this.effects.push(effect);
    });
  }

  // The procedure of the form module (an extension's own one first) that a
  // handler name calls; null when the module has no such procedure.
  procedureAt(name) {
    const entry = name && this.formModule ? this.formModule.get(String(name).toLowerCase()) : null;
    const m = entry ? entry.ext || entry.base : null;
    return m && m.module ? moduleAt(m.module.name, m.line) : null;
  }

  // Every procedure of the form module and its extensions, for links from
  // handlers declared in Form.xml or assigned by code.
  formProcedures() {
    const out = [];
    for (const mod of this.formModule ? this.formModule.modules() : []) {
      for (const m of mod.methods.values()) if (!m.lname.includes('#')) out.push({ name: m.name, at: moduleAt(mod.name, m.line) });
    }
    return out;
  }

  report(handlers, events) {
    // Header errors can prevent a method from being registered at all.
    const parsed = new Set([...this.index.cache.values()].filter((m) => m && Array.isArray(m.errors)));
    for (const m of parsed) for (const e of m.errors) this.note('parse', m.name + '(' + e.line + '): ' + e.message);
    const effects = dedupeEffects(this.effects);
    return {
      procedures: this.formProcedures(),
      // The form does not open (Отказ, an exception): true; may not open (Отказ under a condition): null.
      refused: this.refused ? true : this.maybeRefused ? null : false,
      dependsOn: dependsOn(effects),
      form: this.formName,
      handlers,
      events,
      steps: this.steps,
      effects,
      unknowns: [...this.unknownConds.entries()].sort((a, b) => b[1] - a[1]).slice(0, 400).map(([text, count]) => ({ text, count })),
      dataReads: [...this.dataReads].sort(),
      externalReads: [...this.externalReads.values()].sort(),
      optionReads: [...this.optionReads.values()].sort(),
      openedForms: [...new Set([...this.openedForms, ...this.formsInModule()])].sort(),
      formOpens: this.formOpens,
      dialogs: this.dialogs,
      closing: this.closing,
      baseCalls: [...this.baseCalls.entries()].map(([key, c]) => ({ key, ...c })),
      actions: [...this.actions.values()],
      unknownCalls: [...this.unknownCalls.entries()].sort((a, b) => b[1] - a[1]).slice(0, 60).map(([text, count]) => ({ text, count })),
      values: [...[...this.dataValues].map(([key, v]) => ({ key, path: v.path, value: v.value })),
        ...[...this.formAttrValues].map(([l, value]) => ({ key: 'attr:' + l, path: (this.model.attributes.get(l) || { name: l }).name, value }))]
        .map((v) => this.reportedValue(v))
        .filter((v) => v.text !== null || v.raw !== undefined)
        .concat(this.mockDisplayValues()),
      notes: [...this.notes.entries()].map(([k, n]) => (n > 1 ? k + ' ×' + n : k)),
    };
  }
}

// Deep copy of the mutable values a call can return (structures, arrays,
// recorded objects); everything else is immutable or identity-bound.
// The copy keeps what a value is (a value table, a tabular section's row, a
// filter item) and where an adapter's row was added.
// A query of no table of the base (constants, its own temporary tables) needs no data.
const BARE_QUERY = (t) => !/(?:^|[^\p{L}\p{N}_.&])(?:Справочник|Документ|ЖурналДокументов|Регистр\p{L}+|Перечисление|План\p{L}+|Константа|Константы|Задача|БизнесПроцесс|Последовательность|ВнешнийИсточникДанных|КритерийОтбора|Catalog|Document|\p{L}+Register|Enum|ChartOf\p{L}+|ExchangePlan|Constant|Constants|Task|BusinessProcess|DocumentJournal|Sequence|ExternalDataSource|FilterCriterion)\s*[.\s]/iu.test(t);
// A name JSON gives a Структура: an identifier (ПрочитатьJSON fails on another); the first wrong one of a parsed value.
const BROKEN_JSON = Symbol('json');
const JSON_NAME = /^[\p{L}_][\p{L}\p{N}_]*$/u;
const badJsonText = (name) => "Недопустимое имя свойства: '" + name + "' для чтения JSON в объект Структура";
// The first array or object of a text, whatever follows it.
function jsonHead(t) {
  let depth = 0, quoted = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) { if (c === '\\') i++; else if (c === '"') quoted = false; } else if (c === '"') quoted = true;
    else if (c === '[' || c === '{') depth++;
    else if ((c === ']' || c === '}') && --depth === 0) return t.slice(0, i + 1);
  }
  return t;
}

function badJsonName(x) {
  if (!x || typeof x !== 'object' || x instanceof JsonNumber) return null;
  for (const name of Object.keys(x)) {
    if (!Array.isArray(x) && !JSON_NAME.test(name)) return name;
    const inner = badJsonName(x[name]);
    if (inner != null) return inner;
  }
  return null;
}

function cloneValue(v, seen = new Map()) {
  if (!v || typeof v !== 'object') return v;
  if (seen.has(v)) return seen.get(v);
  const columns = (m) => {
    if (!m) return m;
    if (!seen.has(m)) seen.set(m, new Map(m));
    return seen.get(m);
  };
  const keepSource = (c) => { if (v.srcEffect && !c.srcEffect) Object.defineProperty(c, 'srcEffect', { value: v.srcEffect, enumerable: false }); return c; };
  switch (v.k) {
    case 'array': {
      const c = keepSource({ ...v, items: [], conds: [...v.conds], columns: columns(v.columns), ...(v.set ? { set: { ...v.set, props: new Map(v.set.props) } } : {}) });
      seen.set(v, c);
      c.items = v.items.map((x) => cloneValue(x, seen));
      v.items.forEach((x, i) => { if (x && x.owner === v) ownRow(c, c.items[i]); });
      return c;
    }
    case 'struct': {
      const c = keepSource({ ...v, map: new Entries(), columns: columns(v.columns) });
      seen.set(v, c);
      for (const [k, f] of v.map) c.map.set(k, { ...f, value: cloneValue(f.value, seen) });
      return c;
    }
    case 'rec': {
      const c = { ...v, props: new Map(), calls: [...v.calls], items: [], itemConds: [...v.itemConds] };
      if (v.names) c.names = new Map(v.names);
      if (v.paramNames) c.paramNames = new Map(v.paramNames);
      // A buffer's bytes change in place: the copy has its own.
      if (v.buffer) c.bytes = v.bytes.slice();
      if (v.state) c.state = new Map(v.state);
      seen.set(v, c);
      for (const [k, x] of v.props) c.props.set(k, x && x.name !== undefined && x.value !== undefined && k.startsWith('param:') ? { ...x, value: cloneValue(x.value, seen) } : cloneValue(x, seen));
      c.items = v.items.map((x) => cloneValue(x, seen));
      return c;
    }
    case 'lazy': return v.done ? cloneValue(v.value, seen) : v;
    default: return v;
  }
}

// The conditions the form's effects depend on, without negation, with the
// number of effects each one guards: what a mock set should decide.
// Paths of data outside the object (constants, session parameters, registers,
// the session's date and user): the data set gives them.
const EXTERNAL_DATA = /^(Константы|ПараметрыСеанса|РегистрыСведений)\.[^.]+$|^(ТекущаяДата|ИмяПользователя|ПолноеИмяПользователя|ТекущийПользователь)$/;

function dependsOn(effects) {
  const byText = new Map();
  for (const e of effects) {
    const seen = new Set();
    for (const c of e.condAtoms || e.cond || []) {
      if (/^(для каждого|цикл |пока )/i.test(c)) continue;
      let base = /^НЕ \(/.test(c) && closingBracket(c, 3) === c.length - 1 ? c.slice(4, -1) : c;
      if (/^не\s+/i.test(base)) base = base.replace(/^не\s+/i, '').replace(/^\((.*)\)$/, '$1');
      if (seen.has(base)) continue;
      seen.add(base);
      const d = byText.get(base) || { text: base, effects: 0, sample: e.item || e.name || e.op };
      d.effects++;
      byText.set(base, d);
    }
  }
  return [...byText.values()].sort((a, b) => b.effects - a.effects);
}

// The text a form field would show for a value, or null when unknown.
// A value as a mock value (what the interactive preview carries between
// events), undefined when it is not a plain known value.
// ТаблицаЗначений.Загрузить: copies of the source rows replace the target's,
// the source columns join the target's.
// A row of a value table knows its table (Строка.Владелец()).
// The rows below a row of a value tree (made when first asked for).
function treeChildren(row) {
  if (!row.treeChildren) {
    const own = row.owner;
    Object.defineProperty(row, 'treeChildren', { value: { k: 'array', items: [], conds: [], tabular: true, treeRows: true, columns: own.columns, tree: own.tree, parentRow: row },
      writable: true, configurable: true, enumerable: false });
  }
  return row.treeChildren;
}

// ДеревоЗначений.Скопировать(Строки, Колонки): the rows with those below them, in a tree of its own.
function treeCopy(interp, tree, rows, names) {
  const own = tree.holder, copy = interp.newRec('ДеревоЗначений', 'Новый ДеревоЗначений');
  copy.exactType = true; copy.shown = 'ДеревоЗначений'; copy.isTree = true;
  copy.holder = { columns: new Map([...own.columns].filter(([c]) => !names || names.includes(c))) };
  for (const k of ['columnNames', 'columnTypes', 'columnTitles', 'columnWidths']) if (own[k]) copy.holder[k] = new Map(own[k]);
  copy.treeTop = { k: 'array', items: [], conds: [], tabular: true, treeRows: true, columns: copy.holder.columns, tree: copy, parentRow: null };
  const put = (to, list) => {
    for (const row of list) {
      const made = interp.born({ k: 'struct', map: new Map([...row.map].filter(([c]) => !names || names.includes(c)).map(([c, f]) => [c, { ...f }])), columns: copy.holder.columns });
      to.items.push(ownRow(to, made)); to.conds.push(null);
      if (row.treeChildren && row.treeChildren.items.length) put(treeChildren(made), row.treeChildren.items);
    }
  };
  if (rows) put(copy.treeTop, rows);
  return copy;
}

// The rows of a collection of a value tree, with the rows below each (deep) first.
function* treeRowsOf(coll, deep) {
  for (const row of coll.items) {
    yield row;
    if (deep && row.treeChildren) yield* treeRowsOf(row.treeChildren, true);
  }
}

// A parameter of the session holds only collections that are fixed.
function fixedDeep(v) {
  if (!v || v.fixed || (v.k !== 'struct' && v.k !== 'array') || v.tabular || v.valueList) return;
  v.fixed = true;
  for (const x of v.k === 'array' ? v.items : [...v.map.values()].map((f) => f.value)) fixedDeep(x);
}
function ownRow(table, row) {
  if (row instanceof TableRow) row.owner = table;
  else if (row && typeof row === 'object') Object.defineProperty(row, 'owner', { value: table, writable: true, configurable: true, enumerable: false });
  return row;
}

// The columns of a value table as Для Каждого gives them: Имя, Заголовок, ТипЗначения.
function columnItems(vt) {
  return [...vt.columns].filter(([c]) => c !== ANY_COLUMN).map(([c, type]) => {
    const name = (vt.columnNames && vt.columnNames.get(c)) || c;
    const field = (n, value) => [n.toLowerCase(), { name: n, value }];
    return { k: 'struct', map: new Map([field('Имя', str(name)), field('Заголовок', str((vt.columnTitles && vt.columnTitles.get(c)) || '')),
      field('ТипЗначения', vt.typeUnknown && vt.typeUnknown.has(c) ? someTypes(vt.typeHas && vt.typeHas.get(c)) : vt.columnTypes && vt.columnTypes.get(c) ? vt.columnTypes.get(c) : type ? { k: 'typedesc', types: [type], text: type } : { k: 'typedesc', types: [], text: '' })]) };
  });
}

function loadRows(target, from, cond) {
  // A tabular section of an object takes the columns it has.
  if (target.part) {
    target.items.length = 0; target.conds.length = 0;
    // Неопределено and NULL in a column of one simple type are its empty value.
    const typed = ([c, f]) => {
      const v = f.value, td = v && target.columnTypes && target.columnTypes.get(c);
      const own = td && (v.k === 'undef' || v.k === 'null' || v.k === 'num' || v.k === 'str' || v.k === 'date' || v.k === 'bool') ? adjustValue(td, v) : null;
      return [c, own ? { ...f, value: own } : f];
    };
    for (const row of from.items) { target.items.push(ownRow(target, { k: 'struct', map: new Map([...row.map].filter(([c]) => target.columns.has(c)).map(typed)), columns: target.columns })); target.conds.push(cond); }
    return;
  }
  if (!target.columns) target.columns = new Map();
  for (const [c, type] of from.columns || []) if (!target.columns.has(c)) target.columns.set(c, type);
  if (from.columnNames) target.columnNames = new Map([...(target.columnNames || []), ...from.columnNames]);
  target.items.length = 0; target.conds.length = 0;
  for (const row of from.items) {
    target.items.push(row.k === 'struct' ? ownRow(target, { k: 'struct', map: new Map(row.map), columns: target.columns }) : row);
    target.conds.push(cond);
  }
}

// A value passed to or returned from another window, in the data set's
// spelling: what rawValue gives, a filled reference, a structure's fields.
function windowRaw(v) {
  if (v && v.k === 'lazy') return v.done ? windowRaw(v.value) : undefined;
  if (v && v.k === 'enum' && v.mock) return '<заполнено>';
  if (v && v.k === 'struct' && !v.isMap) return Object.fromEntries([...v.map.values()].map((f) => [f.name, windowRaw(f.value)]).filter(([, x]) => x !== undefined));
  // An array (ТаблицаЗначенийВМассив: of structures), a value table: their items
  // as the data set spells them; one whose items are not all certain is not passed.
  if (v && v.k === 'array' && !v.tabular && !v.valueList && !v.ofItem && !v.conds.some(Boolean)) {
    const items = v.items.map(windowRaw);
    return items.every((x) => x !== undefined) ? items : undefined;
  }
  if (v && v.k === 'array' && v.valueTable && !v.conds.some(Boolean)) return v.items.map((row) => windowRaw(row) ?? {});
  return rawValue(v);
}

function rawValue(v) {
  if (!v) return undefined;
  switch (v.k) {
    case 'str': case 'num': case 'bool': return v.v;
    case 'date': return v.v === EMPTY_DATE ? '01.01.0001' : dateText(v.v);
    case 'undef': return '<пусто>';
    case 'mdenum': case 'enum': return v.mock ? undefined : v.k === 'mdenum' ? refSpelling(v.text) : v.text;
    case 'lazy': return v.done ? rawValue(v.value) : undefined;
    // Rows of a tabular section: their fields; a field the code made unknown
    // (set under a condition the analysis could not decide) shows «?», not empty.
    case 'array': return v.tabular && !v.conds.some(Boolean) ? v.items.map((row) => (row.k === 'struct'
      ? Object.fromEntries([...row.map.values()].map((f) => [f.name, f.value && f.value.k === 'unknown' ? UNKNOWN_VALUE : rawValue(f.value)]).filter(([, x]) => x !== undefined)) : {})) : undefined;
    default: return undefined;
  }
}

// An empty reference of a new object: Неопределено that reads as empty and
// whose attributes are empty too.
const EMPTY_REF = Object.freeze({ k: 'undef', empty: true });

function emptyOfType(type) {
  const t = String(type || '');
  if (/boolean|^Булево$/i.test(t)) return FALSE;
  if (/decimal|^(Число|Number)$/i.test(t)) return num(0);
  if (/xs:string|^(Строка|String)$/i.test(t)) return { k: 'str', v: '' };
  if (/xs:dateTime|^(Дата|Date)$/i.test(t)) return date(EMPTY_DATE);
  // The empty Тип is Тип("Неопределено") (БСП: «Если Строка.ТипГруппЗначений = Тип("Неопределено")»).
  if (/^(Тип|Type)$/i.test(t)) return { k: 'type', name: 'Неопределено' };
  return EMPTY_REF;
}

// A cell of a row: its value, or the empty value of its column's type (a new
// row of a value table holds them), or Неопределено.
function cellOf(row, col) {
  if (row.k !== 'struct') return UNDEF;
  const f = row.map.get(col);
  if (f) return f.value;
  return row.columns && row.columns.has(col) ? emptyOfType(row.columns.get(col)) : UNDEF;
}

// Why a value stayed unknown, for the view: the expression the analysis could
// not compute (a query, a call it does not know), when there is one.
function unknownWhy(v) {
  const t = v && (v.k === 'unknown' || v.k === 'lazy') ? v.text : null;
  return typeof t === 'string' && t !== '?' ? t.replace(/\s+/g, ' ').slice(0, 200) : '';
}

function displayValue(v) {
  if (!v) return null;
  switch (v.k) {
    case 'str': return v.v;
    case 'num': return numberText(v.v);
    case 'bool': return v.v ? 'Да' : 'Нет';
    case 'date': return dateText(v.v);
    case 'mdenum': case 'enum': return v.mock ? null : String(v.text).split('.').pop().replace(/\(\)$/, '');
    case 'lazy': return v.done ? displayValue(v.value) : null;
    default: return null;
  }
}

// A parsed module's name is '<extension>:<path>' or '<path>' for the
// configuration: where an effect was made, for opening the module there.
function moduleAt(name, line) {
  const s = String(name);
  const m = /^([^/:]+):(.+)$/.exec(s);
  return { owner: m ? m[1] : '', rel: m ? m[2] : s, line: Number(line) || 0 };
}

// Every effect asks it for its module: once per module name.
const shortSrcs = new Map();
function shortSrc(name) {
  let s = shortSrcs.get(name);
  if (s === undefined) {
    s = String(name).replace(/\/Ext\/.*$/, '').replace(/\/Forms\//, '.Форма.').replace(/^CommonModules\//, '').replace(/:CommonModules\//, ':');
    if (shortSrcs.size > 50_000) shortSrcs.clear();
    shortSrcs.set(name, s);
  }
  return s;
}

// The same effect reached on several paths (both branches of an unknown
// condition, a helper called twice) is one effect; its conditions are the
// alternatives, and an unconditional path makes it unconditional.
function dedupeEffects(effects) {
  const byKey = new Map();
  const out = [];
  // The last value written to a property wins: a repeat after another value of
  // the same property is kept in its place, not merged into the earlier one.
  const target = (e) => (e.op === 'setProp' ? 'p|' + e.item + '|' + e.prop : e.op === 'setCommandProp' ? 'c|' + e.command + '|' + e.prop : e.op === 'setFormProp' ? 'f|' + e.prop : null);
  const lastAt = new Map(); // target -> index in out of its latest effect
  for (const e of effects) {
    const { cond, src, condAtoms, ...rest } = e;
    const key = JSON.stringify(rest);
    let seen = byKey.get(key);
    const t = target(e);
    if (seen && t && lastAt.get(t) !== out.indexOf(seen.effect)) seen = null;
    if (!seen) {
      const copy = { ...e, cond: [...cond] };
      byKey.set(key, { effect: copy, alts: [cond] });
      out.push(copy);
      if (t) lastAt.set(t, out.length - 1);
      continue;
    }
    seen.alts.push(cond);
    if (condAtoms || seen.effect.condAtoms) seen.effect.condAtoms = [...new Set([...(seen.effect.condAtoms || seen.effect.cond), ...(condAtoms || cond)])];
    // Unconditional already; alternatives without a common part still take the new one.
    if (seen.effect.cond.length === 0 && !seen.effect.alts) continue;
    if (!cond.length) { seen.effect.cond = []; delete seen.effect.alts; continue; }
    const common = seen.effect.cond.filter((c) => cond.includes(c));
    const restA = seen.alts[0].filter((c) => !common.includes(c));
    const restB = cond.filter((c) => !common.includes(c));
    // X and НЕ (X) under the same prefix cancel out.
    if (restA.length === 1 && restB.length === 1 && (restA[0] === 'НЕ (' + restB[0] + ')' || restB[0] === 'НЕ (' + restA[0] + ')')) {
      seen.effect.cond = common;
      delete seen.effect.alts;
    } else {
      seen.effect.alts = seen.alts.map((a) => a.join(' И '));
      seen.effect.cond = common;
    }
  }
  return out;
}

function insertChild(parent, node, before) {
  if (node.parent && node.parent !== parent) node.parent.children = node.parent.children.filter((c) => c !== node);
  node.parent = parent;
  parent.children = parent.children.filter((c) => c !== node);
  const i = before ? parent.children.indexOf(before) : -1;
  if (i >= 0) parent.children.splice(i, 0, node); else parent.children.push(node);
}

// A data composition filter or one of its items: a structure of its properties;
// a filter and a group hold their items in Элементы.
// The types of a schema's data sets by their XML types.
const DCS_SET_TYPES = { DataSetQuery: 'НаборДанныхЗапросСхемыКомпоновкиДанных', DataSetObject: 'НаборДанныхОбъектСхемыКомпоновкиДанных',
  DataSetUnion: 'НаборДанныхОбъединениеСхемыКомпоновкиДанных' };

function dcsNode(type) {
  const map = new Map();
  if (!/^ЭлементОтбора/i.test(type)) map.set('элементы', { name: 'Элементы', value: { k: 'array', items: [], conds: [], dcsItems: true } });
  if (/^ЭлементОтбора/i.test(type)) map.set('использование', { name: 'Использование', value: TRUE });
  return { k: 'struct', map, dcsType: type };
}

// The name of an object's type in the table of the arguments refused.
const INDEXED = /^(получить|get|удалить|delete|установить|set|сдвинуть|move|вставить|insert)$/;
const QUERY_TYPES = /^(Запрос|РезультатЗапроса|ВыборкаИзРезультатаЗапроса)$/;
// A value of a system enumeration (ВидЦвета.Авто), not a library of colours or pictures.
function plainEnum(x) {
  if (x.k !== 'enum' || x.mock || x.field != null || !/^[\p{L}\d]+\.[\p{L}\d_]+$/u.test(x.text || '') || /^(Цвета|Шрифты|Рамки|Web|Windows|Библиотека)/.test(x.text)) return false;
  const [type, value] = x.text.split('.'), entry = platformEntry(type.toLowerCase());
  return enumTitle(type, value) != null || !!(entry && entry.entry.en);
}
// A value not known of a type the help names for the property or the method: its methods still refuse what they do not take.
function hinted(value, type, l, kind) {
  const entry = type && platformEntry(type), m = entry && entry[kind].get(l), types = m && m[kind === 'methods' ? 5 : 3];
  const t = types && types.length === 1 ? types[0].toLowerCase() : '', own = t && platformEntry(t);
  if (own && !own.entry.en && !HINT_NOT.test(t) && (own.methods.size || own.properties.size)) value.hint = t;
  // A property of a value of an enumeration, whichever it is: there is none.
  else if (types && types.length && types.every((x) => { const e = platformEntry(x.toLowerCase()); return e && e.entry.en; })) value.hintEnum = true;
  return value;
}
const HINT_NOT = /^(произвольн|строка|число|булево|дата|массив|структура|соответствие|фиксированн|тип$|описаниетипов|таблицазначений|деревозначений|списокзначений)/;
function argType(obj) {
  if (obj.hint) return obj.hint;
  if (obj.k === 'global') { const c = globalThis.BslPlatformCatalog, p = c && c.g.p[obj.name.toLowerCase()]; return p && p[3] && p[3].length === 1 && !HINT_NOT.test(p[3][0].toLowerCase()) ? p[3][0].toLowerCase() : ''; }
  if (obj.k === 'rec') return obj.type === 'КоллекцияКолонок' && obj.vt ? (obj.ofQuery ? '' : obj.ofTree ? 'коллекцияколонокдеревазначений' : 'коллекцияколоноктаблицызначений') : (obj.exactType || QUERY_TYPES.test(obj.type)) ? String(obj.type).toLowerCase() : '';
  if (obj.k === 'array') {
    if (obj.fixed) return 'фиксированныймассив';
    if (obj.formData) return '';
    if (obj.treeRows) return 'коллекциястрокдеревазначений';
    if (obj.valueTable) return 'таблицазначений';
    if (obj.valueList) return 'списокзначений';
    return obj.tabular || obj.ofItem || obj.dcsItems || obj.part || obj.queryParams ? '' : 'массив';
  }
  if (obj.k === 'struct') {
    if (obj.owner) return obj.owner.treeRows ? 'строкадеревазначений' : obj.owner.valueTable && !obj.owner.part && !obj.owner.set ? 'строкатаблицызначений' : '';
    if (obj.listItem) return 'элементсписказначений';
    return obj.dcsType || obj.ofData || obj.columns ? '' : obj.isMap ? (obj.fixed ? 'фиксированноесоответствие' : 'соответствие') : obj.fixed ? 'фиксированнаяструктура' : 'структура';
  }
  return obj.k === 'typedesc' ? 'описаниетипов' : '';
}

function typeDescription(args) {
  const types = [];
  const quals = [];
  const first = args[0];
  if (first) {
    if (first.k === 'str') for (const name of first.v.split(',').map((x) => canonType(x.trim()))) { if (name && !types.some((t) => t.toLowerCase() === name.toLowerCase())) types.push(name); }
    else if (first.k === 'typedesc') types.push(...first.types);
    else if (first.k === 'array') types.push(...first.items.filter((x) => x.k !== 'str').map((x) => (x.k === 'type' ? x.name : show(x))));
    else if (first.k === 'type') types.push(first.name);
    // A value the analysis does not know: a type it cannot name, not "no types".
    else if (first.k !== 'undef') types.push(/^⟨/.test(show(first)) ? show(first) : '⟨' + show(first) + '⟩');
  }
  // ОписаниеТипов(Исходное, Добавляемые, Вычитаемые): the types taken away.
  const names = (x) => (!x ? [] : x.k === 'array' ? x.items.map((t) => (t.k === 'type' ? t.name : t.k === 'str' ? t.v : '')) : x.k === 'str' ? x.v.split(',') : []).map((t) => canonType(t.trim()).toLowerCase()).filter(Boolean);
  const gone = first && first.k === 'typedesc' && args[2] ? names(args[2]) : [];
  if (gone.length) for (let i = types.length - 1; i >= 0; i--) if (gone.includes(types[i].toLowerCase())) types.splice(i, 1);
  // ОписаниеТипов(Исходное, ДобавляемыеТипы): the added types.
  const added = first && first.k === 'typedesc' ? args[1] : null;
  if (added && added.k === 'array') types.push(...added.items.map((x) => (x.k === 'type' ? x.name : x.k === 'str' ? x.v : '⟨' + show(x) + '⟩')));
  else if (added && added.k === 'str') types.push(...added.v.split(',').map((x) => canonType(x.trim())).filter(Boolean));
  else if (added && added.k !== 'undef' && added.k !== 'rec') types.push('⟨' + show(added) + '⟩');
  // Those of the description it is made of stay.
  const q = first && first.k === 'typedesc' && first.q ? { ...first.q } : {};
  for (const a of args.slice(1)) if (a && a.k === 'rec' && /^Квалификаторы/.test(a.type)) {
    quals.push(a.text);
    if (a.q) Object.assign(q, a.type === 'КвалификаторыЧисла' ? { num: a.q } : a.type === 'КвалификаторыДаты' ? a.q : { str: a.q });
  }
  const text = types.length ? types.join(', ') + (quals.length ? quals.join('') : '') : 'Произвольный';
  return { k: 'typedesc', types, text, ...(q.num || q.str || q.date ? { q } : {}) };
}

// НСтр of a run: «язык = 'текст'» divided by «;»; a text in no such form, a language it does not have — an empty string (1C 8.5.4).
function nstrOf(s, lang) {
  const item = /\s*([\p{L}\d_]+)\s*=\s*(?:'((?:[^']|'')*)'|"((?:[^"]|"")*)"|([^;'"]*))\s*(;|$)/uy;
  let out = null, at = 0;
  while (at < s.length && s.slice(at).trim()) {
    item.lastIndex = at;
    const m = item.exec(s);
    if (!m) return '';
    if (out == null && m[1].toLowerCase() === lang.toLowerCase()) out = m[2] != null ? m[2].replace(/''/g, "'") : m[3] != null ? m[3].replace(/""/g, '"') : m[4].trim();
    at = item.lastIndex;
  }
  return out ?? '';
}
function nstr(s) {
  const m = /(?:^|;)\s*ru\s*=\s*'((?:[^']|'')*)'/i.exec(s);
  return m ? m[1].replace(/''/g, "'") : s;
}

// The variables a block assigns (a loop's body), lower case.
const assignedInCache = new WeakMap();
// Whether a loop's body changes a value it did not make itself: a property or
// an element assigned, ЗаполнитьЗначенияСвойств, Вставить into a variable of the method.
const mutatesCache = new WeakMap();
function mutatesOuter(body) {
  if (mutatesCache.has(body)) return mutatesCache.get(body);
  const own = assignedIn(body);
  const root = (n) => { while (n && (n.t === 'member' || n.t === 'index')) n = n.obj; return n && n.t === 'id' && !own.has(n.lname) ? n : null; };
  let found = false;
  const walk = (n) => {
    if (found || !n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n.t === 'assign' && n.target && n.target.t !== 'id' && root(n.target)) found = true;
    if (n.t === 'call' && n.callee && n.callee.t === 'id' && /^(заполнитьзначениясвойств|fillpropertyvalues)$/.test(n.callee.lname) && n.args && root(n.args[0])) found = true;
    if (n.t === 'call' && n.callee && n.callee.t === 'member' && /^(вставить|insert)$/.test(n.callee.lname) && root(n.callee.obj)) found = true;
    for (const k in n) if (n[k] && typeof n[k] === 'object') walk(n[k]);
  };
  walk(body);
  mutatesCache.set(body, found);
  return found;
}

// The variables given as arguments to calls ('owner|name': owner '' — a method
// of the module, else the variable the method is called on).
const passedCache = new WeakMap();
function passedToCalls(body) {
  if (passedCache.has(body)) return passedCache.get(body);
  const out = new Set();
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    const owner = n.t === 'call' && n.callee ? (n.callee.t === 'id' ? '' : n.callee.t === 'member' && n.callee.obj && n.callee.obj.t === 'id' ? n.callee.obj.lname : null) : null;
    if (owner !== null) for (const a of n.args || []) if (a && a.t === 'id') out.add(owner + '|' + a.lname);
    for (const k in n) if (n[k] && typeof n[k] === 'object') walk(n[k]);
  };
  walk(body);
  const list = [...out];
  passedCache.set(body, list);
  return list;
}

function assignedIn(body) {
  if (assignedInCache.has(body)) return assignedInCache.get(body);
  const out = assignedNames({ body });
  assignedInCache.set(body, out);
  return out;
}

// The session parameters a method writes, itself or through the methods of its module it calls.
const sessionWritesCache = new WeakMap();
function sessionWritesOf(module, method) {
  if (sessionWritesCache.has(method)) return sessionWritesCache.get(method);
  const names = new Set(), seen = new Set([method]), queue = [method];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    const to = n.t === 'assign' && n.target && n.target.t === 'member' ? n.target : null;
    if (to && to.obj && to.obj.t === 'id' && /^(параметрысеанса|sessionparameters)$/.test(to.obj.lname)) names.add(to.name);
    const entry = n.t === 'call' && n.callee && n.callee.t === 'id' ? module.get(n.callee.lname) : null;
    const called = entry && (entry.change || entry.base || entry.ext);
    if (called && !seen.has(called)) { seen.add(called); queue.push(called); }
    for (const k in n) if (n[k] && typeof n[k] === 'object') walk(n[k]);
  };
  for (const m of queue) walk(m.body);
  sessionWritesCache.set(method, names);
  return names;
}

// The variables a method assigns (a parameter assigned is written back to the caller).
const assignedCache = new WeakMap();
// The names a method assigns or gives on to a call (which may assign them):
// its parameters by reference that may change. Of the code alone, kept per method.
const writtenCache = new WeakMap();
function writtenNames(method) {
  let out = writtenCache.get(method);
  if (!out) {
    out = new Set([...assignedNames(method), ...passedToCalls(method.body).map((x) => x.split('|')[1])]);
    writtenCache.set(method, out);
  }
  return out;
}

function assignedNames(method) {
  if (assignedCache.has(method)) return assignedCache.get(method);
  const out = new Set();
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n.t === 'assign' && n.target && n.target.t === 'id') out.add(n.target.lname);
    // Структура.Свойство(Ключ, Значение) writes the variable given for the value.
    if (n.t === 'call' && n.callee && n.callee.t === 'member' && /^(свойство|property)$/.test(n.callee.lname)
      && n.args && n.args[1] && n.args[1].t === 'id') out.add(n.args[1].lname);
    for (const k in n) if (k !== 'target' && n[k] && typeof n[k] === 'object') walk(n[k]);
  };
  walk(method.body);
  assignedCache.set(method, out);
  return out;
}

// Документы.Х.ПустаяСсылка(): as a string it is empty.
function emptyRef(v) {
  return !!v && v.k === 'mdenum' && /.(ПустаяСсылка|EmptyRef)$/i.test(v.text || '');
}

// Строка() of a system enumeration's value: its presentation, which is its name
// when the name is one word (ТипЕдиницыИнтервалаВремениАнализаДанных.День — «День»);
// a name of several words is presented with spaces the analysis does not know.
// Enumerations whose names of several words were read from 1C (НачалоЭлемента — «Начало элемента»).
// What Цвет, Шрифт and Линия of the code tell of themselves; a form of the constructor not known tells nothing.
function lookRec(r, given) {
  const args = given.map((a) => (a && (a.omitted || (a.k === 'undef' && r.type === 'Шрифт')) ? undefined : a));
  const put = (list) => { r.exactType = true; for (const [ru, en, v] of list) { r.props.set(ru.toLowerCase(), v); r.props.set(en.toLowerCase(), v); } return r; };
  const kind = (t) => ({ k: 'enum', text: t });
  if (r.type === 'Цвет') {
    if (args.length && !(args.length === 3 && args.every((a) => a && a.k === 'num'))) return r;
    const v = args.length ? args : [num(-1), num(-1), num(-1)];
    r.shown = args.length ? v.map((a) => a.v).join(', ') : 'Авто';
    return put([['Красный', 'R', v[0]], ['Зеленый', 'G', v[1]], ['Синий', 'B', v[2]], ['Вид', 'Type', kind(args.length ? 'ВидЦвета.Абсолютный' : 'ВидЦвета.АвтоЦвет')]]);
  }
  if (r.type === 'Линия') {
    const [t, w] = args;
    if (!t || t.k !== 'enum' || !w || w.k !== 'num' || !/\.(Сплошная|НетЛинии)$/.test(t.text)) return r;
    r.shown = 'Линия';
    return put([['ТипЛинии', 'LineType', t], ['Толщина', 'Width', w]]);
  }
  const base = args[0] && args[0].k === 'rec' ? args[0] : null;
  if (base && !base.fontOf) return r;
  if (args[0] && !base && args[0].k !== 'str') return r;
  const own = (base ? args.slice(1) : args).map((x) => (x && x.k === 'undef' ? undefined : x));
  // Without a name it is the font of the style with what is given changed (checked in 1C 8.5.4).
  const styled = base ? base.styledFont : !own[0], off = styled ? UNDEF : FALSE, was = base ? base.fontOf : [str(''), num(styled ? -1 : 0), off, off, off, off, num(100)];
  const f = was.map((x, i) => own[i] || x);
  if (f.some((x, i) => x && x.k !== 'undef' && x.k !== ['str', 'num', 'bool', 'bool', 'bool', 'bool', 'num'][i])) return r;
  r.fontOf = f; r.styledFont = !!styled && !f[0].v;
  const auto = !args.length || (base && base.autoFont && !own.some(Boolean));
  r.autoFont = !!auto;
  r.shown = auto ? 'Авто' : (r.styledFont ? 'стиль: Обычный шрифт текста' + (f[1].v > 0 ? ', ' + f[1].v : '') : f[0].v + ', ' + f[1].v) + ['полужирный', 'наклонный', 'подчеркнутый', 'зачеркнутый'].map((t, i) => (f[i + 2].v ? ', ' + t : '')).join('') + (f[6].v === 100 ? '' : ', ' + f[6].v + '%');
  return put([['Вид', 'Type', kind(auto ? 'ВидШрифта.АвтоШрифт' : r.styledFont ? 'ВидШрифта.ЭлементСтиля' : 'ВидШрифта.Абсолютный')], ['Имя', 'Name', f[0]], ['Размер', 'Size', f[1]], ['Жирный', 'Bold', f[2]], ['Наклонный', 'Italic', f[3]], ['Подчеркивание', 'Underline', f[4]], ['Зачеркивание', 'Strikeout', f[5]], ['Масштаб', 'Scale', f[6]]].filter((x) => x[2]));
}
// A schedule: how often by days and by the time of a day; null — of the weeks, months or anything else it has set.
function scheduleText(v) {
  const at = new Map([...v.props].map(([l, x]) => [l, x && x.k === 'lazy' ? x.value : x])), used = ['периодповторадней', 'времяначала', 'времяконца', 'периодповторавтечениедня'];
  if ([...at].some(([l, x]) => !used.includes(l) && !(x && (x.k === 'undef' || (x.k === 'num' && !x.v) || (x.k === 'date' && x.v === EMPTY_DATE))))) return null;
  if (used.some((l) => at.has(l) && !['num', 'date', 'undef'].includes((at.get(l) || {}).k))) return null;
  const n = (l) => (at.get(l) && at.get(l).k === 'num' ? at.get(l).v : 0), t = (l, word) => { const x = at.get(l); return x && x.k === 'date' && x.v !== EMPTY_DATE ? word + ' ' + Number(x.v.slice(8, 10)) + ':' + x.v.slice(10, 12) + ':' + x.v.slice(12, 14) + ' ' : ''; };
  const days = n(used[0]), every = n(used[3]);
  return (days === 0 ? 'один день' : days === 1 ? 'каждый день' : 'каждый ' + days + '-й день') + '; ' + t(used[1], 'с') + t(used[2], 'по') + (every ? 'каждые ' + every + ' секунд' : 'один раз в день');
}
const holdsReturn = (x) => !!x && typeof x === 'object' && (x.t === 'return' || Object.values(x).some(holdsReturn));
function sysEnumText(v) {
  const own = v && v.k === 'enum' && v.field == null && !v.mock && /^([^.()]+)\.([\p{L}\d_]+)$/u.exec(v.text || '');
  const title = own ? enumTitle(own[1], own[2]) : null;
  if (title != null) return title;
  const m = v && v.k === 'enum' && v.field == null && !v.mock && /^([^.()]+)\.([A-ZА-ЯЁ][a-zа-яё0-9]*)$/.exec(v.text || '');
  return m && globalThis.BslSystemEnums && globalThis.BslSystemEnums.has(m[1]) ? m[2] : null;
}

// The parameters of a query: the map the engine reads and Запрос.Параметры, the structure the code may fill, are one.
class QueryParams {
  constructor(struct) { this.struct = struct; }
  get size() { return this.struct.map.size; }
  has(l) { return this.struct.map.has(l); }
  get(l) { const f = this.struct.map.get(l); return f && f.value; }
  set(l, value, name = l) { const f = this.struct.map.get(l); this.struct.map.set(l, { name: f ? f.name : name, value }); return this; }
  delete(l) { return this.struct.map.delete(l); }
  keys() { return this.struct.map.keys(); }
  * entries() { for (const [l, f] of this.struct.map) yield [l, f.value]; }
  [Symbol.iterator]() { return this.entries(); }
}
function queryParams(all = []) {
  const p = new QueryParams({ k: 'struct', map: new Entries() });
  for (const [l, value, name] of all) p.set(l, value, name);
  return p;
}

function plain(v) {
  if (!v) return '';
  // ВыражениеСхемыЗапроса: its text.
  if (v.k === 'rec' && v.qsText != null) return v.qsText;
  if (emptyRef(v)) return '';
  if (v.k === 'str') return v.v;
  if (v.k === 'num') return v.d !== undefined ? decText(v.d, v.s) : numberText(v.v);
  // An element of a value list: its presentation, else its value.
  if (v.k === 'struct' && v.listItem) {
    const f = (k) => (v.map.get(k) ? v.map.get(k).value : UNDEF);
    const text = f('представление');
    return text && text.k === 'str' && text.v ? text.v : plain(f('значение'));
  }
  if (v.k === 'bool') return v.v ? 'Да' : 'Нет';
  if (v.k === 'undef' || v.k === 'null') return '';
  if (v.k === 'date') return dateTimeText(v.v);
  // A type and a collection are their names (Строка(Новый Массив) = «Массив»).
  // A system enumeration's type is shown by its name (Строка(ТипЗнч(ВидДвиженияНакопления.Приход))).
  if (v.k === 'type') return v.sysEnum ? v.name : typeTitle(v.name);
  if (v.k === 'typedesc') return v.types.join(', ');
  // A value list: its items' presentations (or values) through «; ».
  if (v.k === 'array' && v.valueList) return v.items.map((x) => {
    const f = (k) => (x && x.k === 'struct' && x.map.get(k) ? x.map.get(k).value : UNDEF);
    const p = f('представление');
    return p && p.k === 'str' && p.v ? p.v : plain(f('значение'));
  }).join('; ');
  if (v.k === 'array') return v.valueTable ? 'ТаблицаЗначений' : 'Массив';
  if (v.k === 'struct') return v.isMap ? 'Соответствие' : 'Структура';
  if (v.k === 'promise') return 'Обещание';
  return show(v);
}

// A date as Строка() gives it: «ДД.ММ.ГГГГ Ч:мм:сс», the time always.
function dateTimeText(digits) {
  const d = literalDate(digits);
  return d.slice(6, 8) + '.' + d.slice(4, 6) + '.' + d.slice(0, 4) + ' ' + Number(d.slice(8, 10)) + ':' + d.slice(10, 12) + ':' + d.slice(12, 14);
}

// The join of two values of two paths: unknown, keeping the known alternatives.
// Structures the paths of a function return: one with the keys of them all,
// a field the paths give differently unknown. A key no path has is still
// missing; one some path has is not reported as missing. null when not all are structures.
function joinStructs(all, text) {
  // Paths the analysis could not follow to the end (an unknown value) give no keys.
  const values = all.filter((v) => !(v && v.k === 'unknown'));
  if (!values.length || !values.every((v) => v && v.k === 'struct' && !v.isMap && !v.dcsType && !v.ofData && !v.columns && !v.owner)) return null;
  const map = new Map();
  for (const v of values) {
    for (const [key, f] of v.map) {
      if (map.has(key)) continue;
      const all = values.map((w) => w.map.get(key));
      const same = all.every((g) => g && sameValue(g.value, f.value));
      map.set(key, same ? f : { ...f, value: unknown(text + '.' + f.name) });
    }
  }
  return { k: 'struct', map, open: values.some((v) => v.open) };
}

function either(a, b, text) {
  const alts = (v) => (v && v.k === 'unknown' && v.alts ? v.alts : v && KNOWN.has(v.k) ? [v] : null);
  const x = alts(a);
  const y = alts(b);
  const u = unknown(text);
  if (x && y) u.alts = [...x, ...y.filter((v) => !x.some((w) => sameValue(v, w)))];
  return byCondition(u);
}

// A value unknown only because a condition is (the paths give different
// values): the condition is the question, not the value.
function byCondition(u) {
  u.byCondition = true;
  return u;
}

// An array or a structure the analysis has whole (Новый Массив, its known
// items): no question — an answer would replace what the code built.
function knownWhole(v, depth = 0) {
  if (!v || (v.k !== 'array' && v.k !== 'struct') || v.open || depth > 3) return false;
  const parts = (v.k === 'array' ? v.items : [...v.map.values()].map((f) => f.value)).map((p) => (p && p.k === 'lazy' && p.done ? p.value : p));
  // A reference, an enumeration value, a type are known as they are.
  return parts.every((p) => p && (KNOWN.has(p.k) || ((p.k === 'mdenum' || p.k === 'enum' || p.k === 'type' || p.k === 'md') && !p.mock) || (p.k === 'typedesc' && !p.types.some((t) => t.includes('⟨'))) || (p.k === 'rec' && (!!p.host || !!p.uuid || p.exactType && !p.items?.length)) || knownWhole(p, depth + 1)));
}

// So is an array or a structure whose unknown parts all are (Тексты.Добавить(Текст)
// of a Текст a branch decides).
// The objects a manager's method without parameters creates, by the collection.
const RECORDS = (kind) => ({ создатьнаборзаписей: kind + 'НаборЗаписей', createrecordset: kind + 'НаборЗаписей' });
// СправочникСсылка.X -> Справочники.X.ПустаяСсылка; null: not a reference.
function emptyRefByType(type) {
  const kind = Object.keys(COLLECTIONS).find((c) => /[а-я]/.test(c) && normType(refTypeOf(c + '.X.Y') || '') === normType(String(type).replace(/\..*$/, '.X')));
  return kind ? { k: 'mdenum', text: refSpelling(kind + '.' + String(type).split('.')[1] + '.ПустаяСсылка') } : null;
}
const OWN_MANAGER = new Set(['создатьэлемент', 'создатьгруппу', 'создатьдокумент', 'создатьузел', 'создатьсчет', 'создатьвидрасчета', 'создатьбизнеспроцесс', 'создатьзадачу', 'создатьнаборзаписей', 'создатьменеджерзаписи',
  'пустаяссылка', 'получитьссылку', 'выбрать', 'найтипокоду', 'найтипонаименованию', 'найтипореквизиту', 'найтипономеру', 'получитьмакет']);
const MANAGER_CREATES = {
  справочники: { создатьэлемент: 'СправочникОбъект', createitem: 'СправочникОбъект', создатьгруппу: 'СправочникОбъект', createfolder: 'СправочникОбъект' },
  catalogs: { создатьэлемент: 'СправочникОбъект', createitem: 'СправочникОбъект', создатьгруппу: 'СправочникОбъект', createfolder: 'СправочникОбъект' },
  документы: { создатьдокумент: 'ДокументОбъект', createdocument: 'ДокументОбъект' },
  documents: { создатьдокумент: 'ДокументОбъект', createdocument: 'ДокументОбъект' },
  планывидовхарактеристик: { создатьэлемент: 'ПланВидовХарактеристикОбъект', createitem: 'ПланВидовХарактеристикОбъект', создатьгруппу: 'ПланВидовХарактеристикОбъект' },
  планысчетов: { создатьсчет: 'ПланСчетовОбъект', createaccount: 'ПланСчетовОбъект' },
  планыобмена: { создатьузел: 'ПланОбменаОбъект', createnode: 'ПланОбменаОбъект' },
  бизнеспроцессы: { создатьбизнеспроцесс: 'БизнесПроцессОбъект', createbusinessprocess: 'БизнесПроцессОбъект' },
  задачи: { создатьзадачу: 'ЗадачаОбъект', createtask: 'ЗадачаОбъект' },
  обработки: { создать: 'ОбработкаОбъект', create: 'ОбработкаОбъект' },
  отчеты: { создать: 'ОтчетОбъект', create: 'ОтчетОбъект' },
  регистрысведений: { ...RECORDS('РегистрСведений'), создатьменеджерзаписи: 'РегистрСведенийМенеджерЗаписи', createrecordmanager: 'РегистрСведенийМенеджерЗаписи' },
  informationregisters: { ...RECORDS('РегистрСведений'), createrecordmanager: 'РегистрСведенийМенеджерЗаписи' },
  регистрынакопления: RECORDS('РегистрНакопления'), accumulationregisters: RECORDS('РегистрНакопления'),
  регистрыбухгалтерии: RECORDS('РегистрБухгалтерии'), регистрырасчета: RECORDS('РегистрРасчета'),
};

// The first and the last line of statements, nested blocks included.
function blockSpan(stmts) {
  let lo = Infinity, hi = -Infinity;
  const scan = (list) => { for (const x of list || []) { if (!x) continue; if (x.line < lo) lo = x.line; if (x.line > hi) hi = x.line; childBlocks(x).forEach(scan); } };
  scan(stmts);
  return [lo, hi];
}

// A comparison, a logical operation or a negation: a value that is a condition.
function isCondExpr(node) {
  while (node && node.t === 'paren') node = node.e;
  return !!node && ((node.t === 'bin' && ['=', '<>', '<', '>', '<=', '>=', 'and', 'or'].includes(node.op)) || (node.t === 'un' && node.op === 'not'));
}

function heldByCondition(v, depth = 0) {
  const x = v && v.k === 'lazy' && v.done ? v.value : v;
  if (!x || x.byCondition) return !!x;
  if (depth > 3 || (x.k !== 'array' && x.k !== 'struct')) return false;
  const parts = (x.k === 'array' ? x.items : [...x.map.values()].map((f) => f.value)).map((p) => (p && p.k === 'lazy' && p.done ? p.value : p));
  const open = parts.filter((p) => !p || !KNOWN.has(p.k));
  return open.length > 0 && open.every((p) => heldByCondition(p, depth + 1));
}

// The empty reference of a type (Документы.X.ПустаяСсылка): a new object's own one.
function isEmptyRef(v) { return !!v && v.k === 'mdenum' && /\.(ПустаяСсылка|EmptyRef)$/i.test(v.text); }

// Whether an expression calls a method that moves an iterator
// (Выборка.Следующий(), ЧтениеXML.Прочитать()): its text is not one value.
const ITERATOR_METHODS = new Set(['следующий', 'next', 'следующийпозначениюполя', 'nextbyfieldvalue', 'прочитать', 'read']);
const iteratorMemo = new WeakMap();
function movesIterator(n) {
  if (!n || typeof n !== 'object') return false;
  if (iteratorMemo.has(n)) return iteratorMemo.get(n);
  let result = n.t === 'call' && n.callee && n.callee.t === 'member' && ITERATOR_METHODS.has(n.callee.lname);
  if (!result) for (const k in n) if (n[k] && typeof n[k] === 'object' && movesIterator(n[k])) { result = true; break; }
  iteratorMemo.set(n, !!result);
  return !!result;
}

// An expression evaluated again without effects: names, properties, indexes and literals.
function plainExpr(n) {
  if (!n) return false;
  if (n.t === 'lit' || n.t === 'id') return true;
  if (n.t === 'paren') return plainExpr(n.e);
  if (n.t === 'member') return plainExpr(n.obj);
  if (n.t === 'index') return plainExpr(n.obj) && plainExpr(n.index);
  return false;
}

function isKnownish(v) { return v && !['unknown', 'data'].includes(v.k); }

// Новый КвалификаторыЧисла(…): as a description of types gives them.
function madeQualifiers(l, own) {
  const rec = typeQualifiers({ types: [], q: own }, l);
  rec.shown = rec.type;
  rec.qualifiers = JSON.stringify(rec.q);
  return rec;
}
// КвалификаторыЧисла, КвалификаторыСтроки, КвалификаторыДаты, КвалификаторыДвоичныхДанных of a description of types;
// null: another property, or a type is not known.
function typeQualifiers(td, l) {
  const rec = (type, text, props, q) => ({ k: 'rec', type, text, props: new Map(props), calls: [], items: [], itemConds: [], exactType: true, q });
  const own = td.q || {}, kind = (v) => ({ k: 'enum', text: v });
  if (td.types.some((t) => /⟨/.test(t))) return null;
  if (l === 'квалификаторычисла' || l === 'numberqualifiers') {
    const n = own.num || { digits: 0, frac: 0, nonNegative: false };
    return rec('КвалификаторыЧисла', '(' + n.digits + ',' + (n.frac || 0) + ')', [['разрядность', num(n.digits)], ['разрядностьдробнойчасти', num(n.frac || 0)], ['допустимыйзнак', kind('ДопустимыйЗнак.' + (n.nonNegative ? 'Неотрицательный' : 'Любой'))]], n);
  }
  if (l === 'квалификаторыстроки' || l === 'stringqualifiers') {
    const s = own.str || { length: 0 };
    return rec('КвалификаторыСтроки', '(' + s.length + ')', [['длина', num(s.length)], ['допустимаядлина', kind('ДопустимаяДлина.' + (s.fixed ? 'Фиксированная' : 'Переменная'))]], s);
  }
  if (l === 'квалификаторыдаты' || l === 'datequalifiers') {
    const d = { Date: 'Дата', Time: 'Время' }[own.date] || 'ДатаВремя';
    return rec('КвалификаторыДаты', '(' + d + ')', [['частидаты', kind('ЧастиДаты.' + d)]], { date: own.date || 'DateTime' });
  }
  if (l === 'квалификаторыдвоичныхданных' || l === 'binarydataqualifiers') return rec('КвалификаторыДвоичныхДанных', '()', [['длина', num(0)], ['допустимаядлина', kind('ДопустимаяДлина.Переменная')]], {});
  return null;
}

// The columns whose types the metadata tell in full: lower name -> type description. A type of a value that is not
// among them (the text is typed by its fields, the rows are what the run gave) leaves the column out.
function knownColumnTypes(names, rows, tds) {
  const out = new Map(), given = tds && tds();
  for (const c of names) {
    const t = given && given.get(c);
    if (!t || qrPartial(t) || t.types.some((x) => !typeName(x))) continue;
    // Every column takes Null besides its types; НЕОПРЕДЕЛЕНО alone has none at all.
    const td = typeDescriptionOf(t), own = new Set(td.types.map(normType));
    if (td.types.length || !t.undef) td.text = (td.types = [...td.types, 'Null']).join(', ');
    if ([...valueTypes(rows, c)].every((x) => own.has(x))) out.set(c, td);
  }
  return out;
}

// The description of a column of a result the metadata do not tell in full: the types seen, Null and one not known.
function someTypes(seen) {
  const types = [...(seen || []), 'Null', '⟨тип колонки⟩'];
  return { k: 'typedesc', types, text: types.join(', ') };
}

// The types the values of a column are of: the column's description has at least these.
function valueTypes(rows, column) {
  const out = new Set();
  for (const r of rows || []) {
    const v = r.get(column), t = v && (v.k === 'mdenum' ? refTypeOf(v.text) : { num: 'Число', str: 'Строка', date: 'Дата', bool: 'Булево' }[v.k]);
    if (t) out.add(normType(t));
  }
  return out;
}

export function equalValues(a, b) {
  if (!a || !b) return null;
  // Новый УникальныйИдентификатор is no value that was there before it (ЕстьРеквизитИлиСвойствоОбъекта).
  if ((a.freshUid && (b.present || b.k === 'data')) || (b.freshUid && (a.present || a.k === 'data'))) return false;
  if (a.k === 'num' && b.k === 'num') return decCompare(a, b) === 0;
  // A collection the code made is never a primitive value.
  if ((KNOWN.has(a.k) && (b.k === 'struct' || b.k === 'array')) || (KNOWN.has(b.k) && (a.k === 'struct' || a.k === 'array'))) return false;
  // Nor a reference or an item of an enumeration: РасширенныеВидыПродукции(Массив) asks of an array whether it is one.
  if ((['struct', 'array'].includes(a.k) && ['enum', 'mdenum'].includes(b.k) && !b.mock) || (['struct', 'array'].includes(b.k) && ['enum', 'mdenum'].includes(a.k) && !a.mock)) return false;
  // Булево equals a number as 1 or 0 (Истина = 1).
  if ((a.k === 'bool' && b.k === 'num') || (a.k === 'num' && b.k === 'bool')) return (a.k === 'bool' ? +a.v : a.v) === (b.k === 'bool' ? +b.v : b.v);
  if (KNOWN.has(a.k) && KNOWN.has(b.k)) return a.k === b.k && (a.v === b.v || (a.k === 'undef') || (a.k === 'null'));
  if (a.k === 'type' && b.k === 'type') return normType(a.name) === normType(b.name);
  // A type is no value of another kind (ОписаниеСтроки <> Тип("Строка")).
  if ((a.k === 'type') !== (b.k === 'type')) { const x = a.k === 'type' ? b : a; if (KNOWN.has(x.k) || ['struct', 'array', 'typedesc', 'md'].includes(x.k) || (['mdenum', 'enum'].includes(x.k) && !x.mock)) return false; }
  // Descriptions of types: of different types they differ; of the same ones the qualifiers may tell them apart.
  if (a.k === 'typedesc' && b.k === 'typedesc') {
    const set = (x) => new Set(x.types.map(normType).filter((t) => !/^(неопределено|undefined)$/i.test(t))), x = set(a), y = set(b), some = (z) => [...z].some((t) => /⟨/.test(t));
    if ([[x, y], [y, x]].some(([p, q]) => !some(q) && [...p].some((t) => !/⟨/.test(t) && !q.has(t)))) return false;
    if (some(x) || some(y)) return null;
    if (a === b || ![...x].some((t) => SIMPLE_TYPES[t] && !/^(булево|boolean)$/.test(t))) return true;
    // Widths as each says them; a description that tells none may have lost them.
    const width = (z) => {
      const has = (t) => [...x].some((n) => normType(n) === normType(t)), { num = {}, str = {}, date } = z.q || {};
      return JSON.stringify([has('Число') && [num.digits || 0, num.frac || 0, !!num.nonNegative], has('Строка') && [str.length || 0, !!str.fixed && !!str.length], has('Дата') && (date || 'DateTime')]);
    };
    return a.widthless || b.widthless ? null : width(a) === width(b);
  }
  if ((a.k === 'enum' || a.k === 'mdenum') && (b.k === 'enum' || b.k === 'mdenum')) return enumText(a.text) === enumText(b.text);
  if (a.k === 'item' && b.k === 'item') return a.node === b.node;
  // An attribute of the form, an item or the form is no primitive value: ПолучитьРеквизиты().Найти("Имя") finds none.
  if ((['formattr', 'item', 'form'].includes(a.k) && ['str', 'num', 'bool', 'date'].includes(b.k)) || (['formattr', 'item', 'form'].includes(b.k) && ['str', 'num', 'bool', 'date'].includes(a.k))) return false;
  if (a.k === 'md' && b.k === 'md') return mdEqual(a, b);
  // An object of metadata is no value of an enumeration, of the system neither.
  if ((a.k === 'md' && ((b.k === 'enum' && !b.mock) || b.k === 'mdenum')) || (b.k === 'md' && ((a.k === 'enum' && !a.mock) || a.k === 'mdenum'))) return false;
  // Nor is a manager (Справочники.Товары) a reference, an item of an enumeration or a primitive value.
  if ((a.k === 'manager' && (KNOWN.has(b.k) || (['enum', 'mdenum'].includes(b.k) && !b.mock))) || (b.k === 'manager' && (KNOWN.has(a.k) || (['enum', 'mdenum'].includes(a.k) && !a.mock)))) return false;
  // An object of the base is no value: neither its reference nor a primitive one.
  if ((a.k === 'rec' && a.db && (KNOWN.has(b.k) || (b.k === 'mdenum' && !b.mock))) || (b.k === 'rec' && b.db && (KNOWN.has(a.k) || (a.k === 'mdenum' && !a.mock)))) return false;
  // Nor is a result of a query, a selection or another object of the platform a string, a number or a date.
  if ((a.k === 'rec' && (a.exactType || QUERY_TYPES.test(a.type)) && isPrimitive(b)) || (b.k === 'rec' && (b.exactType || QUERY_TYPES.test(b.type)) && isPrimitive(a))) return false;
  // A value known to exist is never Неопределено or NULL.
  if (DEFINITE.has(a.k) && (b.k === 'undef' || b.k === 'null')) return false;
  if (DEFINITE.has(b.k) && (a.k === 'undef' || a.k === 'null')) return false;
  if (a === b) return true;
  // An Обещание is no other value: not the one it is resolved with.
  if ((a.k === 'promise') !== (b.k === 'promise')) return false;
  if (a.sameAs && b.sameAs) return a.sameAs(b);
  // An identifier is a value: equal to the same one, and to nothing of another type.
  if (a.uuid || b.uuid) {
    if (a.uuid && b.uuid) return String(a.uuid).toLowerCase() === String(b.uuid).toLowerCase();
    const other = a.uuid ? b : a;
    if (KNOWN.has(other.k) || (['mdenum', 'enum'].includes(other.k) && !other.mock) || ['struct', 'array', 'type', 'typedesc', 'md'].includes(other.k) || (other.k === 'rec' && other.exactType)) return false;
  }
  // A formatted string is a value: of plain ones the texts tell, one of looks is not a plain one.
  if (a.k === 'rec' && b.k === 'rec' && a.formatted != null && b.formatted != null && (a.formatted !== b.formatted || a.plainText || b.plainText)) return a.formatted === b.formatted && !!a.plainText && !!b.plainText;
  // A color or a font is a value: equal when made the same way.
  // ДвоичныеДанные are equal by their bytes.
  if (a.k === 'rec' && b.k === 'rec' && a.bytes && b.bytes && !a.buffer && !b.buffer) return a.bytes.length === b.bytes.length && a.bytes.every((x, i) => x === b.bytes[i]);
  if (a.k === 'rec' && b.k === 'rec' && a.qualifiers && b.qualifiers) return a.type === b.type && a.qualifiers === b.qualifiers;
  if (a.k === 'rec' && b.k === 'rec' && a.type === b.type && /^(Цвет|Шрифт)$/.test(a.type)) return a.text && b.text ? a.text === b.text : null;
  // Collections and objects the code made compare by reference: two of them are different values.
  if (BY_REFERENCE.has(a.k) && BY_REFERENCE.has(b.k)) return false;
  return null;
}
const BY_REFERENCE = new Set(['array', 'struct', 'rec', 'formattr', 'notify', 'promise']);

// Перечисления.X.Y, Перечисление.X.Y, Enums.X.Y and Form.xml's Enum.X.EnumValue.Y are one value.
export function enumText(text) {
  return canonRef(text);
}

// A call as the code writes it: «процедура» or «модуль.процедура», lower case; null for other callees.
export function calleeKey(c) {
  return c.t === 'id' ? c.lname : c.t === 'member' && c.obj.t === 'id' ? c.obj.lname + '.' + c.lname : null;
}

function sameValue(a, b) {
  if (a === b) return true;
  return equalValues(a, b) === true;
}

// The keys of A in its order, then those only B has.
function joinVars(a, b) {
  const out = new Map();
  for (const [key, x] of a) out.set(key, joinVar(key, x, b.get(key)));
  for (const [key, y] of b) if (!a.has(key)) out.set(key, joinVar(key, undefined, y));
  return out;
}
// The place of a value among the elements: an item of the form is the same one however it was reached.
function indexOfValue(items, x) {
  return items.findIndex((y) => y === x || (x && y && x.k === 'item' && y.k === 'item' && x.node === y.node));
}

function joinVar(key, x, y) {
  if (x && y && sameValue(x, y)) return x;
  if (x && !y) return x;
  if (y && !x) return y;
  return byCondition(unknown(key + ' (зависит от условия)'));
}

// Exact reduction of path cubes: X and НЕ(X) cover their common prefix.
// Remaining alternatives retain an explicit disjunction, never lose a guard.
function joinPathConditions(paths, atoms) {
  let cubes = paths.map((p) => new Set(p));
  for (let changed = true; changed;) {
    changed = false;
    outer: for (let i = 0; i < cubes.length; i++) for (let j = i + 1; j < cubes.length; j++) {
      const a = [...cubes[i]].filter((c) => !cubes[j].has(c));
      const b = [...cubes[j]].filter((c) => !cubes[i].has(c));
      if (!a.length || !b.length || (a.length === 1 && b.length === 1 && negate(a[0]) === b[0])) {
        const common = !a.length ? cubes[i] : !b.length ? cubes[j] : new Set([...cubes[i]].filter((c) => cubes[j].has(c)));
        cubes.splice(j, 1); cubes[i] = common; changed = true; break outer;
      }
    }
  }
  if (cubes.length === 1) return [...cubes[0]];
  const common = [...cubes[0]].filter((c) => cubes.every((p) => p.has(c)));
  const rest = cubes.map((p) => [...p].filter((c) => !common.includes(c)));
  const text = rest.map((p) => '(' + p.join(' И ') + ')').join(' ИЛИ ');
  atoms.set(text, [...new Set(rest.flat())]);
  return [...common, text];
}

// НЕ (X) back to X only when the bracket after НЕ closes at the end: not for
// a condition written as «НЕ (А) ИЛИ Б».
// Kept per text, as codeNegated: a branch's condition is negated at each fork.
const negations = new Map();
function negate(text) {
  let x = negations.get(text);
  if (x === undefined) {
    x = /^НЕ \(/.test(text) && closingBracket(text, 3) === text.length - 1 ? text.slice(4, -1) : 'НЕ (' + text + ')';
    if (negations.size > 50000) negations.clear();
    negations.set(text, x);
  }
  return x;
}

// X of a condition the code writes «Не X» (X one operand: «Не А И Б» is not
// «Не (А И Б)»); null for any other text.
// Kept per text: the path's conditions are asked about at every branch. A text
// not starting with «не» (any case) is none, without a look into the cache;
// another entry of a path (not a text) is tested as its string.
const negatedTexts = new Map();
function codeNegated(text) {
  if (typeof text === 'string') {
    const a = text.charCodeAt(0), b = text.charCodeAt(1);
    if (!((a === 0x43d || a === 0x41d) && (b === 0x435 || b === 0x415))) return null;
  }
  let x = negatedTexts.get(text);
  if (x === undefined) {
    const neg = /^не\s+(.+)$/i.exec(text);
    x = !neg || !singleOperand(neg[1]) ? null
      : neg[1][0] === '(' && closingBracket(neg[1], 0) === neg[1].length - 1 ? neg[1].slice(1, -1) : neg[1];
    if (negatedTexts.size > 50000) negatedTexts.clear();
    negatedTexts.set(text, x);
  }
  return x;
}

// An expression text without a space outside brackets and strings: one operand.
function singleOperand(text) {
  let depth = 0;
  let quoted = false;
  for (const c of text) {
    if (c === '"') quoted = !quoted;
    else if (quoted) continue;
    else if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (depth === 0 && /\s/.test(c)) return false;
  }
  return true;
}

function closingBracket(text, open) {
  let depth = 0;
  let quoted = false;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '"') quoted = !quoted;
    else if (quoted) continue;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
  }
  return -1;
}

export { itemTypeOfTag, cloneValue, columnItems };
