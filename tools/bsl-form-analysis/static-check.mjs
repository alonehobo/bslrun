// The static check of a module, without running it: the names its code uses
// (variables, procedures, common modules, metadata), the members it reads,
// writes and calls on values whose type is known from the code itself
// (Справочники.X.СоздатьЭлемент(), Объект of a form, a reference attribute
// of an object, Новый Запрос ...) and the number of parameters of each call.
// A call goes one step: the method called is looked up (it exists, is
// exported, takes so many parameters), its body is not analyzed and its
// result has no type. A value of an unknown type ends the check of its chain:
// what the check does not know is no error.
// The platform's types and the global context come from the syntax helper
// (bsl-platform-catalog.js), the configuration's objects from the dump.
//
// Errors: { message, line, col, endCol, method, kind, path } — kind: 'compile'
// (1C does not compile the module), 'runtime' (1C raises it when the line runs),
// 'context' (not available where the method is compiled: the client or the server),
// 'type' (assignment loses a form attribute's expected value type).
import '../../packages/1c-preview-core/browser/bsl-platform-catalog.js';
import '../../packages/1c-preview-core/browser/bsl-system-enums.js';
import { COLLECTIONS, FORM_KINDS, INTERCEPT, INTERCEPT_WORD } from './config-index.mjs';
import { parseFormXml, unassignedHandlers } from './form-model.mjs';
import { mergeExtensions } from './form-overlay.mjs';
import { memberTypes, parseEnumValues, parsePredefined } from './object-meta.mjs';
import { checkQuery, extraFields, literalText, looksLikeQuery, registerFields } from './query-check.mjs';
import { sdblCore } from './bsl-query-schema.mjs';
import { divisions, keptFields } from './division-check.mjs';
import { assembledTexts } from './query-assemble.mjs';
import { exprText } from './bsl-parser.mjs';
import { guardRegions, guardAsk, inRegion } from './meta-guard.mjs';
import { templateUsage } from './template-check.mjs';
import { SpellLexicon, declaredNames, moduleIdentifiers, platformLexicon, suspectNames } from './identifier-spelling.mjs';
import { checkFormAssignments } from './form-assignment-check.mjs';

const nameTable = (o) => Object.assign(Object.create(null), o);

// The platform's types by a lower-case Russian or English name; a member by
// either name too. Built once, on the first check (a worker loads the catalog after this script).
const TYPES = new Map();
const GLOBAL_METHODS = new Map();
const GLOBAL_PROPS = new Map();
const SYSTEM_ENUMS = new Set();
// A form attribute of a value table or tree is the form's data, not the value itself: ПолучитьЭлементы,
// НайтиПоИдентификатору, Выгрузить and Загрузить are its methods (ДанныеФормыДерево, ДанныеФормыКоллекция).
const FORM_XML_PLATFORM_TYPES = new Map([['chart', 'диаграмма'], ['valuetree', 'данныеформыдерево'], ['valuetable', 'данныеформыколлекция']]);
// The names of the system the run refuses to assign, by the compilation (the catalog's assign).
const ASSIGN = { tested: new Set(), server: new Set(), client: new Set() }; // the platform's enumerations, for certain
const ENUM_LIKE = new Set(); // and the types that look like ones: a name read is no error
// Members of the platform its syntax helper (8.3.27, 8.5.1) does not describe: [type, name, enName, min, max].
const UNDOCUMENTED_METHODS = [
  ...['справочникменеджер', 'планвидовхарактеристикменеджер', 'плансчетовменеджер', 'планвидоврасчетаменеджер']
    .map((t) => [t, 'ПолучитьИмяПредопределенного', 'GetPredefinedItemName', 1, 1]),
  ['вариантынастроеккомпоновкиданных', 'Найти', 'Find', 1, 1],
];
// Properties so: [type, name, enName]; the helper's Russian name of НастройкиСериализацииJSON.DateSerializationFormat
// (ФорматСериализацииДат) is not the one the platform takes and the configurations write.
const UNDOCUMENTED_PROPS = [['настройкисериализацииjson', 'ФорматСериализацииДаты', 'DateSerializationFormat']];
const UNDOCUMENTED_GLOBALS = [['ПолучитьИнформациюОСетевыхАдаптерах', 'GetNetworkAdaptersInformation', 0, -1]];
const UNDOCUMENTED_ENUMS = ['ТипЭлементаФорматированногоДокумента', 'FormattedDocumentItemType'];
// System enumerations whose values the configuration adds (its style items): their names are not checked.
const OPEN_SYSTEM_ENUMS = new Set(['цветастиля', 'stylecolors', 'шрифтыстиля', 'stylefonts', 'рамкистиля', 'styleborders']);
// The values of a system enumeration, lower case: its chapter's, a range of the help (Клавиша: A...Z, _0..._9, F1...F12) one by one.
// Values the help of 8.3.25–8.5.4 does not list that the typical configurations set in code that runs (УТ: ПоложениеСтрокиПоиска.Нет).
const UNDOCUMENTED_ENUM_VALUES = [['положениестрокипоиска', 'Нет', 'None']];
const sysEnumCache = new Map();
function sysEnumValues(key) {
  if (sysEnumCache.has(key)) return sysEnumCache.get(key);
  const x = membersOf(TYPES.get(key));
  const out = new Map();
  for (const v of (x ? x.p.values() : [])) for (const name of [v[0], v[1]]) {
    if (!name) continue;
    const r = /^(.*?)(\d+|[A-Za-z])\.\.\.\1(\d+|[A-Za-z])$/.exec(name);
    if (!r) { out.set(name.toLowerCase(), v[0]); continue; }
    const num = /\d/.test(r[2]), from = num ? +r[2] : r[2].charCodeAt(0), to = num ? +r[3] : r[3].charCodeAt(0);
    for (let i = from; i <= to; i++) { const one = r[1] + (num ? i : String.fromCharCode(i)); out.set(one.toLowerCase(), one); }
  }
  const own = TYPES.get(key)?.key;
  for (const [t, ru, en] of UNDOCUMENTED_ENUM_VALUES) if (t === own) { out.set(ru.toLowerCase(), ru); out.set(en.toLowerCase(), ru); }
  sysEnumCache.set(key, out);
  return out;
}
let catalogLoaded = false;
function loadCatalog() {
  if (catalogLoaded) return;
  catalogLoaded = true;
  const catalog = globalThis.BslPlatformCatalog || { g: { m: {}, p: {} }, t: {} };
  for (const [key, t] of Object.entries(catalog.t)) {
    const entry = { key, ...t, members: null };
    TYPES.set(key, entry);
    if (t.e && !TYPES.has(t.e.toLowerCase())) TYPES.set(t.e.toLowerCase(), entry);
    // «Табличная часть» is ТабличнаяЧасть to the code.
    if (/\s/.test(key) && !TYPES.has(key.replace(/\s+/g, ''))) TYPES.set(key.replace(/\s+/g, ''), entry);
  }
  for (const [l, m] of Object.entries(catalog.g.m)) { GLOBAL_METHODS.set(l, m); if (m[1]) GLOBAL_METHODS.set(m[1].toLowerCase(), m); }
  for (const [l, p] of Object.entries(catalog.g.p)) { GLOBAL_PROPS.set(l, p); if (p[1]) GLOBAL_PROPS.set(p[1].toLowerCase(), p); }
  for (const k of ['tested', 'server', 'client']) for (const l of (catalog.assign && catalog.assign[k]) || []) ASSIGN[k].add(l);
  for (const [name, en, min, max] of UNDOCUMENTED_GLOBALS) {
    const x = [name, en, 31, min, max, []];
    GLOBAL_METHODS.set(name.toLowerCase(), x); GLOBAL_METHODS.set(en.toLowerCase(), x);
  }
  for (const x of globalThis.BslSystemEnums || []) SYSTEM_ENUMS.add(String(x).toLowerCase());
  // A system enumeration: the syntax helper lists its values (some pages without the chapter: a type of values only).
  const enumLike = (t) => t.en || (!Object.keys(t.m).length && Object.keys(t.p).length && !t.c && !t.coll);
  for (const t of TYPES.values()) {
    const set = t.en || SYSTEM_ENUMS.has(t.key) ? SYSTEM_ENUMS : enumLike(t) ? ENUM_LIKE : null;
    if (set) { set.add(t.key); if (t.e) set.add(String(t.e).toLowerCase()); }
  }
  for (const n of UNDOCUMENTED_ENUMS) SYSTEM_ENUMS.add(n.toLowerCase());
}

// Whether an assignment to a property the syntax helper calls «Только чтение» fails. The run
// decides where measured (the catalog's readOnly, platform-readonly-record.mjs: «тип.свойство» of
// the types made by Новый and of the objects they hold; 643 of 665 refused in 8.3.27). A type made by
// Новый, measured or not, keeps the helper's word. Elsewhere — the objects the platform hands out:
// form items, РасширениеКонфигурации, ПользовательСистемыВзаимодействия — the helper is trusted only
// for a property holding an object of the platform no Новый makes, a part of its owner (no assignment
// replaces such a collection), not for a value: an enumeration, a string, a number (ОтображениеСостояния.
// ДополнительныйРежимОтображения, ПользовательСистемыВзаимодействия.Имя, written by the БСП), or an
// object of a type with a constructor, made to be assigned (РасширениеКонфигурации.ЗащитаОтОпасныхДействий
// = Новый ОписаниеЗащитыОтОпасныхДействий, ВыгрузкаЗагрузкаДанныхСлужебный).
const ASSEMBLE_MS = 3000;
const EXECUTE = /^(выполнить|execute|выполнитьпакет|executebatch|выполнитьпакетспромежуточнымиданными|executebatchwithintermediatedata)$/;

// Pieces of a text around a syntax error, longest first, to find the literal that writes it.
function syntaxNeedles(text, syntax) {
  const line = text.split(/\r?\n/)[syntax.line - 1] || '';
  const at = Math.max(0, syntax.col - 1);
  return [24, 16, 10, 6].map((k) => line.slice(Math.max(0, at - k), at + 1)).filter((x) => x.trim().length >= 2);
}

// The branch of a text: the conditions true in it, else the ones false (at most three named).
function branchText(answers) {
  const yes = Object.keys(answers).filter((c) => answers[c]);
  const list = yes.length ? yes : Object.keys(answers).map((c) => 'НЕ ' + c);
  return ' (при ' + list.slice(0, 3).join(' И ') + (list.length > 3 ? ' И …' : '') + ')';
}

// The names Тип("…") takes beside the catalog's types: a family the catalog keeps by kind
// («объектметаданных: документ» is ОбъектМетаданных) and the former name of a managed form.
let typeNames = null;
const TYPE_NAMES = () => {
  if (typeNames) return typeNames;
  typeNames = new Set(['управляемаяформа', 'managedform']);
  for (const key of TYPES.keys()) if (key.includes(':')) typeNames.add(key.split(':')[0].trim());
  return typeNames;
};
// Constructors that take any number of values after their first parameter: Новый Структура("А, Б", 1, 2).
const VARIADIC = new Set(['структура', 'structure', 'фиксированнаяструктура', 'fixedstructure']);
const PRIMITIVE_TYPES = /^(строка|число|булево|дата|тип|произвольный|уникальныйидентификатор|двоичныеданные|string|number|boolean|date)$/;
let measuredReadOnly = null;
function readOnlyHolds(typeKey, lname, valueTypes) {
  const measured = globalThis.BslPlatformCatalog && globalThis.BslPlatformCatalog.readOnly;
  if (measured && !measuredReadOnly) measuredReadOnly = { readOnly: new Set(measured.readOnly || []), writable: new Set(measured.writable || []) };
  if (typeKey) {
    const key = typeKey + '.' + lname;
    if (measuredReadOnly && measuredReadOnly.readOnly.has(key)) return true;
    if (measuredReadOnly && measuredReadOnly.writable.has(key)) return false;
    if (TYPES.has(typeKey) && TYPES.get(typeKey).c) return true;
  }
  const list = (valueTypes || []).map((t) => String(t).toLowerCase()).filter((t) => !/^(неопределено|null|undefined)$/.test(t));
  return list.length > 0 && list.every((t) => TYPES.has(t) && !TYPES.get(t).c && !SYSTEM_ENUMS.has(t) && !ENUM_LIKE.has(t) && !PRIMITIVE_TYPES.test(t));
}

// Members of a platform type (and of its extensions): { m: Map, p: Map } by both names.
function membersOf(entry) {
  if (!entry) return null;
  if (entry.members) return entry.members;
  const m = new Map(), p = new Map();
  for (const [t, name, en, min, max] of UNDOCUMENTED_METHODS) {
    if (t !== entry.key) continue;
    const x = [name, en, 31, min, max, []];
    m.set(name.toLowerCase(), x); m.set(en.toLowerCase(), x);
  }
  for (const [t, name, en] of UNDOCUMENTED_PROPS) {
    if (t !== entry.key) continue;
    const x = entry.p[en.toLowerCase()] || Object.values(entry.p).find((y) => y[1] === en) || [name, en, 30, []];
    p.set(name.toLowerCase(), [name, en, x[2], x[3]]);
  }
  for (const [l, x] of Object.entries(entry.m)) { m.set(l, x); if (x[1]) m.set(x[1].toLowerCase(), x); }
  for (const [l, x] of Object.entries(entry.p)) { p.set(l, x); if (x[1]) p.set(x[1].toLowerCase(), x); }
  entry.members = { m, p };
  return entry.members;
}

// The members of several platform types together: a form item of any kind
// (ПолеФормы and its extensions for each kind of field) is checked against all.
const unions = new Map();
function unionOf(keys) {
  const id = keys.join('|');
  if (unions.has(id)) return unions.get(id);
  const m = new Map(), p = new Map();
  for (const k of keys) {
    const x = membersOf(TYPES.get(k));
    if (!x) continue;
    for (const [l, v] of x.m) if (!m.has(l)) m.set(l, v);
    // Read only when it is so in every kind that has it (a field of input sets what a label field reads).
    for (const [l, v] of x.p) if (!p.has(l) || ((p.get(l)[2] & 1) && !(v[2] & 1))) p.set(l, v);
  }
  const out = { m, p };
  unions.set(id, out);
  return out;
}
const extensionsOf = (prefix) => [...TYPES.keys()].filter((k) => k.startsWith(prefix));
const FORM_TYPES = () => ['формаклиентскогоприложения', ...extensionsOf('расширение формы клиентского приложения')];
const ITEM_TYPES = {
  ПолеФормы: () => ['полеформы', ...extensionsOf('расширение поля формы')],
  ТаблицаФормы: () => ['таблицаформы', ...extensionsOf('расширение таблицы формы')],
  ГруппаФормы: () => ['группаформы', ...extensionsOf('расширение группы формы')],
  ДекорацияФормы: () => ['декорацияформы', ...extensionsOf('расширение декорации формы')],
  КнопкаФормы: () => ['кнопкаформы', ...extensionsOf('расширение кнопки формы')],
};
// A field's kind by its tag: its own extension, as the method's parameters differ between them
// (ПолучитьГраницыВыделения takes four of an input field, two of a formatted document's).
const FIELD_EXTENSIONS = {
  InputField: 'ввода', LabelField: 'надписи', CheckBoxField: 'флажка', RadioButtonField: 'переключателя', PictureField: 'картинки',
  CalendarField: 'календаря', TextDocumentField: 'текстового документа', SpreadSheetDocumentField: 'табличного документа',
  HTMLDocumentField: 'html-документа', ChartField: 'диаграммы', GanttChartField: 'диаграммы ганта', DendrogramField: 'дендрограммы',
  PeriodField: 'периода', ProgressBarField: 'индикатора', TrackBarField: 'полосы регулирования', FormattedDocumentField: 'форматированного документа',
  GraphicalSchemaField: 'графической схемы', GeographicalSchemaField: 'географической схемы', PlannerField: 'планировщика',
  PDFDocumentField: 'pdf-документа', RepresentableDocumentField: 'отображаемого документа',
};
function fieldTypes(tag) {
  const ext = FIELD_EXTENSIONS[tag] && 'расширение поля формы для поля ' + FIELD_EXTENSIONS[tag];
  return ext && TYPES.has(ext) ? ['полеформы', ext] : ITEM_TYPES.ПолеФормы();
}

// Types whose properties are not a closed list: fields of a row, of a
// selection, keys of a structure, an object of COM ... Collections are read
// by the name of an item too, except these.
const OPEN_PROPS = new Set(['структура', 'фиксированнаяструктура', 'строкатаблицызначений', 'строкадереваначений', 'строкадеревазначений', 'comобъект', 'объектxdto',
  'ключизначение', 'данныеформыструктура', 'данныеформыэлементколлекции', 'данныеформыэлементдерева', 'данныеформыструктурасколлекцией', 'внешняякомпонента',
  'описаниеоповещения', 'произвольный', 'внешняяобработкаобъект', 'внешнийотчетобъект', 'внешняяобработка', 'внешнийотчет', 'внешнийобъект']);
const CLOSED_COLLECTIONS = new Set(['массив', 'фиксированныймассив', 'списокзначений', 'таблицазначений', 'деревозначений', 'соответствие', 'фиксированноесоответствие']);
// An external data processor (report) object: the export methods of its module.
const OPEN_METHODS = new Set(['comобъект', 'внешняякомпонента', 'объектxdto', 'произвольный', 'внешнийобъект',
  'внешняяобработкаобъект', 'внешнийотчетобъект', 'внешняяобработка', 'внешнийотчет']);
const propsOpen = (key) => OPEN_PROPS.has(key) || /выборка/.test(key) || (TYPES.get(key) && TYPES.get(key).coll && !CLOSED_COLLECTIONS.has(key));

// A metadata collection's directory -> the Russian singular of its types (СправочникОбъект).
const SC_SINGULAR = nameTable({});
for (const [k, dir] of Object.entries(FORM_KINDS)) if (/[а-я]/.test(k) && !SC_SINGULAR[dir]) SC_SINGULAR[dir] = k;
SC_SINGULAR.Constants = 'константа';
const COLLECTION_RU = nameTable({});
for (const [k, dir] of Object.entries(COLLECTIONS)) if (/[а-я]/.test(k) && !COLLECTION_RU[dir]) COLLECTION_RU[dir] = k;
const MD_TAG = nameTable({
  Documents: 'Document', Catalogs: 'Catalog', InformationRegisters: 'InformationRegister', AccumulationRegisters: 'AccumulationRegister',
  AccountingRegisters: 'AccountingRegister', CalculationRegisters: 'CalculationRegister', Enums: 'Enum', DataProcessors: 'DataProcessor',
  Reports: 'Report', ChartsOfCharacteristicTypes: 'ChartOfCharacteristicTypes', ChartsOfAccounts: 'ChartOfAccounts',
  ChartsOfCalculationTypes: 'ChartOfCalculationTypes', BusinessProcesses: 'BusinessProcess', Tasks: 'Task', ExchangePlans: 'ExchangePlan',
  Constants: 'Constant', DocumentJournals: 'DocumentJournal', SessionParameters: 'SessionParameter', CommonModules: 'CommonModule',
  CommonPictures: 'CommonPicture', StyleItems: 'StyleItem', WSReferences: 'WSReference', SettingsStorages: 'SettingsStorage',
  Sequences: 'Sequence', FilterCriteria: 'FilterCriterion', CommonAttributes: 'CommonAttribute', ExternalDataSources: 'ExternalDataSource', IntegrationServices: 'IntegrationService',
  Queues: 'Queue', WebSocketClients: 'WebSocketClient',
  DefinedTypes: 'DefinedType', CommonForms: 'CommonForm', CommonCommands: 'CommonCommand',
});
// Global properties whose members are objects of the configuration: БиблиотекаКартинок.X is a common picture or one of the platform's.
const CONFIG_PROPS = nameTable({
  'библиотекакартинок': 'CommonPictures', 'picturelib': 'CommonPictures', 'библиотекастилей': 'StyleItems', 'stylelib': 'StyleItems',
  'wsссылки': 'WSReferences', 'wsreferences': 'WSReferences', 'хранилищанастроек': 'SettingsStorages', 'settingsstorages': 'SettingsStorages',
  'последовательности': 'Sequences', 'sequences': 'Sequences', 'критерииотбора': 'FilterCriteria', 'filtercriteria': 'FilterCriteria',
  'внешниеисточникиданных': 'ExternalDataSources', 'externaldatasources': 'ExternalDataSources', 'сервисыинтеграции': 'IntegrationServices', 'очереди': 'Queues', 'queues': 'Queues', 'websocketклиенты': 'WebSocketClients', 'websocketclients': 'WebSocketClients', 'integrationservices': 'IntegrationServices',
});
// The kind of a metadata-bound platform type: СправочникОбъект -> 'объект' of Catalogs.
// The objects whose Реквизиты, ТабличныеЧасти (ЗначенияПеречисления) the metadata tree is checked by.
const MD_OBJECT_DIRS = new Set(['Catalogs', 'Documents', 'ChartsOfCharacteristicTypes', 'ChartsOfAccounts', 'ChartsOfCalculationTypes',
  'ExchangePlans', 'BusinessProcesses', 'Tasks', 'DataProcessors', 'Reports', 'Enums']);
const MD_KINDS = ['менеджерзаписи', 'наборзаписей', 'ключзаписи', 'менеджерзначения', 'менеджер', 'объект', 'ссылка', 'выборка', 'запись', 'список'];
function mdKindOf(key) {
  for (const [dir, s] of Object.entries(SC_SINGULAR)) {
    if (!key.startsWith(s)) continue;
    const rest = key.slice(s.length);
    if (MD_KINDS.includes(rest)) return { dir, kind: rest };
  }
  return null;
}
const REF_DIRS = nameTable({ CatalogRef: 'Catalogs', DocumentRef: 'Documents', EnumRef: 'Enums', ChartOfCharacteristicTypesRef: 'ChartsOfCharacteristicTypes',
  ChartOfAccountsRef: 'ChartsOfAccounts', ChartOfCalculationTypesRef: 'ChartsOfCalculationTypes', BusinessProcessRef: 'BusinessProcesses', TaskRef: 'Tasks', ExchangePlanRef: 'ExchangePlans' });
const OBJ_DIRS = nameTable({ CatalogObject: 'Catalogs', DocumentObject: 'Documents', ChartOfCharacteristicTypesObject: 'ChartsOfCharacteristicTypes',
  ChartOfAccountsObject: 'ChartsOfAccounts', ChartOfCalculationTypesObject: 'ChartsOfCalculationTypes', BusinessProcessObject: 'BusinessProcesses',
  TaskObject: 'Tasks', ExchangePlanObject: 'ExchangePlans', DataProcessorObject: 'DataProcessors', ReportObject: 'Reports' });

// A value type of the descriptor ('cfg:CatalogRef.X', 'xs:string') -> a type of the check, or null.
function xmlType(types) {
  if (!types || types.length !== 1) return null;
  const m = /^(?:cfg:)?(\w+)\.(.+)$/.exec(types[0]);
  if (m && REF_DIRS[m[1]]) return { k: 'md', dir: REF_DIRS[m[1]], name: m[2], kind: 'ссылка' };
  return null;
}

// Each metadata object's names, from Configuration.xml of the configuration and the extensions.
const EMPTY_NAMES = new Map();
class Names {
  constructor(index) { this.index = index; this.lists = null; this.cache = new Map(); }
  list(dir) {
    if (!this.lists) {
      this.lists = new Map();
      const src = this.index.source;
      for (const owner of ['', ...src.extensions]) {
        const conf = src.read(owner, 'Configuration.xml') || '';
        const at = conf.indexOf('<ChildObjects>');
        if (at < 0) continue;
        for (const m of conf.slice(at).matchAll(/<([A-Za-z]+)>([^<]+)<\/\1>/g)) {
          const tag = m[1];
          if (!this.lists.has(tag)) this.lists.set(tag, new Map());
          this.lists.get(tag).set(m[2].trim().toLowerCase(), m[2].trim());
        }
      }
    }
    return this.lists.get(MD_TAG[dir] || dir) || (this.lists.size && MD_TAG[dir] ? EMPTY_NAMES : null);
  }
  has(dir, name) { const l = this.list(dir); return l ? l.get(String(name).toLowerCase()) || null : undefined; }
  read(rel) {
    const src = this.index.source;
    for (const owner of ['', ...src.extensions]) { const t = src.read(owner, rel); if (t) return t; }
    return null;
  }
  all(rel) { const src = this.index.source; return ['', ...src.extensions].map((o) => src.read(o, rel)).filter(Boolean); }
  memo(key, fn) { if (!this.cache.has(key)) this.cache.set(key, fn()); return this.cache.get(key); }
  // Values of an enumeration, predefined items, register fields: lower name -> name.
  enumValues(name) { return this.memo('enum:' + name, () => new Map(this.all('Enums/' + name + '.xml').flatMap((t) => parseEnumValues(t)).map((v) => [v.name.toLowerCase(), v.name]))); }
  predefined(dir, name) { return this.memo('pre:' + dir + name, () => new Map(this.all(dir + '/' + name + '/Ext/Predefined.xml').flatMap((t) => parsePredefined(t)).map((v) => [v.name.toLowerCase(), v.name]))); }
  // The names of an object's own blocks the data shape does not list: addressing attributes of a
  // task, accounting flags of a chart of accounts, dimensions and resources.
  childNames(dir, name) {
    return this.memo('child:' + dir + name, () => {
      const out = new Set();
      for (const t of this.all(dir + '/' + name + '.xml')) {
        for (const m of t.matchAll(/<(AddressingAttribute|AccountingFlag|ExtDimensionAccountingFlag|Dimension|Resource|Attribute) uuid="[^"]*">\s*<Properties>\s*(?:<ObjectBelonging>[^<]*<\/ObjectBelonging>\s*)?<Name>([^<]+)<\/Name>/g)) out.add(m[2].trim().toLowerCase());
      }
      return out;
    });
  }
  registerFields(dir, name) {
    return this.memo('reg:' + dir + name, () => {
      const out = new Map();
      for (const t of this.all(dir + '/' + name + '.xml')) {
        for (const m of t.matchAll(/<(Dimension|Resource|Attribute) uuid="[^"]*">[\s\S]*?<Name>([^<]+)<\/Name>/g)) out.set(m[2].trim().toLowerCase(), m[2].trim());
      }
      return out;
    });
  }
}

// What a module of the configuration offers to others: its methods (exported
// or not) and its exported variables, or null when it has no text.
function moduleExports(index, kind, dir, name) {
  const key = 'exports:' + kind + ':' + dir + '/' + String(name).toLowerCase();
  if (index.cache.has(key)) return index.cache.get(key);
  let merged = null;
  // A method of a common module in a branch of the client (#Если Клиент): the client's compilation has it.
  const client = kind === 'common' ? index.commonModule(name, 'client') : null;
  if (kind === 'common') merged = index.commonModule(name);
  else if (kind === 'manager') merged = index.managerModule(COLLECTION_RU[dir] || dir, name);
  else if (kind === 'value') merged = index.merged('val:' + dir + '/' + String(name).toLowerCase(), 'object', dir + '.' + name + '.МодульМенеджераЗначения', dir + '/' + name + '/Ext/ValueManagerModule.bsl');
  else if (kind === 'object') merged = index.merged('obj:' + dir + '/' + String(name).toLowerCase(), 'object', dir + '.' + name + '.МодульОбъекта', dir + '/' + name + '/Ext/ObjectModule.bsl');
  let out = null;
  if (merged) {
    out = { methods: new Map(), vars: new Map() };
    for (const mod of merged.modules()) {
      for (const [l, m] of mod.methods) if (!l.includes('#') && !out.methods.has(l)) out.methods.set(l, m);
      for (const v of mod.vars) if (v.exported) out.vars.set(v.lname, v);
    }
    if (client && client !== merged) for (const mod of client.modules()) for (const [l, m] of mod.methods) if (!l.includes('#') && !out.methods.has(l)) out.methods.set(l, m);
  }
  index.cache.set(key, out);
  return out;
}

// A syntax error of the parser («expected ENDIF at line 4», at the method's line) as the
// Designer words it, at the line it names: { line, message }.
const END_WORDS = { ENDIF: ['КонецЕсли', 'EndIf'], ENDDO: ['КонецЦикла', 'EndDo'], ENDTRY: ['КонецПопытки', 'EndTry'],
  ENDPROC: ['КонецПроцедуры', 'EndProcedure'], ENDFUNC: ['КонецФункции', 'EndFunction'], EXCEPT: ['Исключение', 'Except'] };
export function parseErrorText(e) {
  const m = /^([\s\S]*?) at line (\d+)$/.exec(String(e.message || ''));
  if (!m) return { line: e.line, message: e.message };
  const w = /^expected (\w+)$/.exec(m[1]);
  const message = w && END_WORDS[w[1]] ? "Ожидается ключевое слово '" + END_WORDS[w[1]][0] + "' ('" + END_WORDS[w[1]][1] + "')"
    : m[1] === 'expected end of method' ? 'Ожидается завершение процедуры или функции'
      : /[а-яё]/i.test(m[1]) ? m[1] : 'Синтаксическая ошибка: ' + m[1];
  return { line: Number(m[2]), message };
}

// The flag of a compilation in the catalog's availability: the thin client, the server.
const CTX_FLAG = { client: 2, server: 4 };
const params = (m) => [m.params.filter((p) => !p.def).length, m.params.length];
// The arity of a method's last required parameter: skipped arguments at the end count as given.
function arityError(name, args, min, max, allowed = null) {
  if (allowed && !allowed.includes(args.length)) return 'Неверное количество параметров (' + name + '): допустимо ' + allowed.join(', ') + ', передано ' + args.length;
  if (max >= 0 && args.length > max) return 'Слишком много фактических параметров (' + name + ')';
  if (args.length < min) return 'Недостаточно фактических параметров (' + name + ')';
  return null;
}

// Compilation directives of a method: 'client', 'server', 'nocontext' (&НаСервереБезКонтекста),
// 'both' (&НаКлиентеНаСервереБезКонтекста), or '' (none: the module's own).
function directiveOf(m) {
  for (const a of m.annotations || []) {
    switch (a.lname) {
      case 'наклиенте': case 'atclient': return 'client';
      case 'насервере': case 'atserver': return 'server';
      case 'насерверебезконтекста': case 'atservernocontext': return 'nocontext';
      case 'наклиентенасерверебезконтекста': case 'atclientatservernocontext': return 'both';
      case 'наклиентенасервере': case 'atclientatserver': return 'both';
      default:
    }
  }
  return '';
}

// The module a dump path names: { kind, dir, name, form, ctxs }.
export function moduleKind(rel) {
  const p = String(rel).replace(/\\/g, '/');
  let m = /^CommonModules\/([^/]+)\/Ext\/Module\.bsl$/i.exec(p);
  if (m) return { kind: 'common', name: m[1] };
  m = /^CommonForms\/([^/]+)\/Ext\/Form\/Module\.bsl$/i.exec(p);
  if (m) return { kind: 'form', form: 'ОбщаяФорма.' + m[1], formDir: 'CommonForms/' + m[1] };
  m = /^(\w+)\/([^/]+)\/Forms\/([^/]+)\/Ext\/Form\/Module\.bsl$/i.exec(p);
  if (m) return { kind: 'form', dir: m[1], name: m[2], formDir: m[1] + '/' + m[2] + '/Forms/' + m[3] };
  m = /^(\w+)\/([^/]+)\/Commands\/[^/]+\/Ext\/CommandModule\.bsl$/i.exec(p);
  if (m) return { kind: 'command', dir: m[1], name: m[2] };
  if (/^CommonCommands\/[^/]+\/Ext\/CommandModule\.bsl$/i.test(p)) return { kind: 'command' };
  m = /^(\w+)\/([^/]+)\/Ext\/(ObjectModule|ManagerModule|RecordSetModule|ValueManagerModule)\.bsl$/i.exec(p);
  if (m) return { kind: { objectmodule: 'object', managermodule: 'manager', recordsetmodule: 'recordset', valuemanagermodule: 'value' }[m[3].toLowerCase()], dir: m[1], name: m[2] };
  if (/^Ext\/(ManagedApplicationModule|OrdinaryApplicationModule)\.bsl$/i.test(p)) return { kind: 'application' };
  return { kind: 'other' };
}

class Checker {
  constructor(index, rel, owner) {
    this.index = index;
    this.rel = String(rel).replace(/\\/g, '/');
    this.owner = owner;
    this.names = index.staticNames ||= new Names(index);
    this.mod = moduleKind(this.rel);
    this.errors = new Map();
    this.formModel = null;
    this.formAssignmentUsage = new WeakMap();
  }

  // own: a bare name the module itself leaves undefined — not a name of the configuration's objects.
  error(node, message, kind, method, source = 'config', own = false) {
    if (source === 'config' && kind !== 'compile' && this.guarded && this.guarded.length && inRegion(this.guarded, node.region ?? node.s)) return null;
    const line = node.line || 1;
    const key = line + '|' + message;
    if (this.errors.has(key)) return null;
    const src = this.source;
    let col = 1, endCol = 0;
    if (src && node.s != null) {
      const bol = src.lastIndexOf('\n', node.s - 1) + 1;
      col = node.s - bol + 1;
      const eol = src.indexOf('\n', node.s);
      endCol = Math.min(node.en ?? node.s + 1, eol < 0 ? src.length : eol) - bol + 1;
    }
    const e = { message, line, col, endCol, method: method ? method.name : '', kind, source, path: this.rel };
    // guarded: a run-time error in a Попытка body — the developer may expect it (another configuration's
    // object), or it is a typo; a warning, not hidden. A compile error stops the module all the same.
    if (kind === 'runtime' && this.tryDepth > 0) e.guarded = true;
    if (own) e.own = true;
    this.errors.set(key, e);
    return e;
  }

  // An error of a name not found, with the names close to it in the place it was looked up (suggest).
  miss(node, message, kind, source, own, candidates) {
    const e = this.error(node, message, kind, this.method, source, own);
    if (e) { const s = closestNames(node.name, candidates()); if (s.length) e.suggest = s; }
    return e;
  }

  // The form's description: attributes, items, parameters; items and attributes of extensions too.
  form() {
    if (this.formModel) return this.formModel;
    const src = this.index.source;
    const rel = this.mod.formDir + '/Ext/Form.xml';
    const own = src.read('', rel);
    const exts = src.extensions.map((o) => ({ name: o, text: src.read(o, rel) })).filter((e) => e.text);
    // An extension's Form.xml keeps what it adopted or changed against its BaseForm snapshot: of the
    // attributes, commands and parameters only its own, the items as they were when adopted. The
    // resulting form is merged over the configuration's as the platform (and the preview) does: items
    // the configuration added since stay; an item of the snapshot the extension dropped is gone.
    const resulting = exts.length ? mergeExtensions(own, exts).xml : own;
    const x = resulting ? parseFormXml(resulting) : null;
    const model = { attributes: new Map(x ? x.attributes : []), items: new Map(x ? x.items : []), parameters: new Set(), commands: new Set() };
    for (const e of exts) {
      const snapshot = /<BaseForm[^>]*>([\s\S]*)<\/BaseForm>/.exec(e.text);
      if (!snapshot) continue;
      const kept = parseFormXml(e.text).items;
      for (const name of parseFormXml('<Form>' + snapshot[1] + '</Form>').items.keys()) if (!kept.has(name)) model.items.delete(name);
    }
    for (const p of x ? x.parameters : []) model.parameters.add(String(p).toLowerCase());
    for (const c of x ? x.commands : []) model.commands.add(String(c).toLowerCase());
    model.found = !!x;
    model.baseItems = own ? new Map(parseFormXml(own).items) : new Map();
    // The procedures the configuration's form names (an extension's own: its module's interceptors).
    model.handlers = own ? parseFormXml(own).handlers : [];
    model.text = own;
    this.formModel = model;
    return model;
  }

  // ---- types -------------------------------------------------------------

  platform(key) { return TYPES.has(key) ? { k: 'p', key: TYPES.get(key).key } : null; }

  // A platform return or property type, bound to the metadata object of the
  // value it came from (СправочникМенеджер.X.СоздатьЭлемент() is СправочникОбъект.X).
  bind(typeNames, from) {
    const list = (typeNames || []).filter((t) => !/^(неопределено|null)$/i.test(t));
    if (list.length !== 1) return null;
    const key = list[0].toLowerCase();
    const md = mdKindOf(key);
    if (md) {
      if (from && from.k === 'md' && from.dir === md.dir) return { k: 'md', dir: md.dir, name: from.name, kind: md.kind };
      return null;
    }
    if (key === 'строка табличной части' && from && from.k === 'ts') return { ...from, k: 'tsrow' };
    // A set of constants: its properties are the constants.
    if (key === 'константынабор') return { k: 'cfgcoll', dir: 'Constants', key };
    if (/^(строка|число|дата|булево|тип|произвольный)$/.test(key)) return null;
    return this.platform(key);
  }

  // The members of a value of the type: { m: Map(lname -> info), p: Map(lname -> info),
  // openProps, openMethods }; info: { kind: 'platform'|'config'|'attr'|..., min, max, type }.
  lookup(type, l, isCall) {
    const r = this.lookupMember(type, l, isCall);
    // Without the configuration (openGlobals) its objects are known in part (an extension's adopted
    // ones, none for an external data processor): a member they lack is not a miss, but the module's own object's is.
    if (this.openGlobals && r && !r.found && !r.context && /^(md|mgrs|cfgcoll|mdcoll|ts|tsrow)$/.test(type.k)
      && !(type.k === 'md' && type.dir === this.mod.dir && type.name === this.mod.name)) return null;
    return r;
  }

  lookupMember(type, l, isCall) {
    switch (type.k) {
      case 'p': {
        const entry = TYPES.get(type.key);
        const x = membersOf(entry);
        if (isCall) {
          const m = x.m.get(l);
          if (m) return { found: true, min: m[3], max: m[4], name: m[0], type: this.bind(m[5], type), platform: true };
          return OPEN_METHODS.has(type.key) || !x.m.size ? null : { found: false, platform: true };
        }
        const p = x.p.get(l);
        if (p) return { found: true, type: this.bind(p[3], type), platform: true, readOnly: !!(p[2] & 1) && readOnlyHolds(type.key, p[0].toLowerCase(), p[3]) };
        // A method read as a property: 1C reads no method so.
        return propsOpen(type.key) || (!x.p.size && !x.m.size) ? null : { found: false, platform: true };
      }
      case 'union': {
        const x = unionOf(type.keys);
        if (isCall) {
          const m = x.m.get(l);
          if (m) return { found: true, min: m[3], max: m[4], name: m[0], type: null, platform: true };
          const extra = type.extraMethod && type.extraMethod(l);
          if (extra) return extra;
          return type.openMethods ? null : { found: false, platform: true };
        }
        const p = x.p.get(l);
        if (p) return { found: true, type: type.items && /^(подчиненныеэлементы|childitems)$/.test(l) ? null : this.bind(p[3]), platform: true, readOnly: !!(p[2] & 1), helperReadOnly: !!(p[2] & 1) && !readOnlyHolds(null, p[0].toLowerCase(), p[3]) };
        if (type.extraProp) { const r = type.extraProp(l); if (r !== undefined) return r; }
        return type.openProps ? null : { found: false, platform: !type.items };
      }
      case 'mgrs': {
        if (isCall) return this.platformMember(COLLECTION_RU[type.dir] + 'менеджер', l, isCall, type);
        const name = this.names.has(type.dir, l);
        if (name === undefined) return null;
        if (name) return { found: true, type: { k: 'md', dir: type.dir, name, kind: type.dir === 'Constants' ? 'менеджер' : 'менеджер' } };
        return this.platformMember(COLLECTION_RU[type.dir] + 'менеджер', l, isCall, type) || { found: false };
      }
      case 'md': return this.mdMember(type, l, isCall);
      // A value of a system enumeration: one its chapter lists (the catalog joins the installed versions).
      // 1C: «Поле объекта не обнаружено» when the line runs. A call on it is left unchecked.
      case 'sysenum': {
        if (isCall) return null;
        const values = sysEnumValues(type.key);
        if (!values.size) return null;
        return values.has(l) ? { found: true, type: null, platform: true } : { found: false, platform: true };
      }
      // Метаданные.Справочники: a collection of the configuration's objects by name (the Designer's
      // extended check: «Возможно ошибочное свойство»); the other properties of the tree are not checked.
      case 'mdtree': {
        const dir = !isCall && COLLECTIONS[l];
        return dir && MD_TAG[dir] ? { found: true, type: { k: 'mdcoll', dir } } : null;
      }
      case 'mdcoll': {
        if (isCall) return null;
        const name = this.names.has(type.dir, l);
        if (name === undefined) return null;
        return name ? { found: true, type: MD_OBJECT_DIRS.has(type.dir) ? { k: 'mdobj', dir: type.dir, name } : null } : { found: false };
      }
      // Метаданные.Документы.Заказ: its Реквизиты, ТабличныеЧасти and an enumeration's values are
      // collections of the dump's names; the other properties of the object are not followed.
      case 'mdobj': {
        if (isCall) return null;
        if (/^(реквизиты|attributes)$/.test(l) && type.dir !== 'Enums') return { found: true, type: { k: 'mdnames', of: 'attributes', dir: type.dir, name: type.name } };
        if (/^(табличныечасти|tabularsections)$/.test(l) && type.dir !== 'Enums') return { found: true, type: { k: 'mdnames', of: 'tabular', dir: type.dir, name: type.name } };
        if (/^(значенияперечисления|enumvalues)$/.test(l) && type.dir === 'Enums') return { found: true, type: { k: 'mdnames', of: 'enum', dir: type.dir, name: type.name } };
        return null;
      }
      case 'mdnames': {
        if (isCall) return null;
        const names = this.mdNames(type);
        if (!names) return null;
        return names.has(l) ? { found: true, type: null } : { found: false };
      }
      case 'ts': return this.platformMember('табличнаячасть', l, isCall, type) || (isCall ? { found: false } : { found: false });
      case 'tsrow': {
        if (!isCall) {
          const meta = this.index.objectMeta(type.dir, type.name);
          const ts = meta && meta.tabular.find((t) => t.name.toLowerCase() === type.ts);
          const a = ts && ts.attributes.find((x) => x.name.toLowerCase() === l);
          if (a) return { found: true, type: xmlType(a.types) };
          if (/^(номерстроки|linenumber|ссылка|ref)$/.test(l)) return { found: true, type: null };
          return ts ? { found: false } : null;
        }
        return this.platformMember('строкатабличнойчасти', l, isCall, type) || { found: false };
      }
      case 'fdata': {
        if (isCall) return null;
        const meta = this.index.objectMeta(type.dir, type.name);
        if (!meta) return null;
        const a = meta.attributes.find((x) => x.name.toLowerCase() === l);
        if (a) return { found: true, type: xmlType(a.types) };
        const ts = meta.tabular.find((t) => t.name.toLowerCase() === l);
        if (ts) return { found: true, type: { k: 'fts', dir: type.dir, name: type.name, ts: l } };
        // The object's standard attributes the platform has (Ссылка, ПометкаУдаления, Код ...).
        const obj = SC_SINGULAR[type.dir] && TYPES.get(SC_SINGULAR[type.dir] + 'объект');
        if (obj && membersOf(obj).p.has(l)) return { found: true, type: null };
        if (membersOf(TYPES.get('данныеформыструктура'))?.p.has(l)) return { found: true, type: null };
        return { found: false };
      }
      case 'fts': {
        if (isCall) return this.platformMember('данныеформыколлекция', l, isCall, type);
        return this.platformMember('данныеформыколлекция', l, isCall, type);
      }
      // A row of Объект.Товары in a form: the columns of the tabular section; a form that adds columns
      // to it (AdditionalColumns) keeps the row open.
      case 'ftsrow': {
        const own = this.platformMember('данныеформыэлементколлекции', l, isCall, null);
        if (own) return own;
        if (isCall) return null;
        if (this.formAddsColumns(type.ts)) return null;
        const meta = this.index.objectMeta(type.dir, type.name);
        const ts = meta && meta.tabular.find((t) => t.name.toLowerCase() === type.ts);
        if (!ts) return null;
        if (ts.attributes.some((x) => x.name.toLowerCase() === l) || /^(номерстроки|linenumber|ссылка|ref)$/.test(l)) return { found: true, type: null };
        return { found: false };
      }
      case 'cfgcoll': {
        if (!isCall && this.names.has(type.dir, l)) return { found: true, type: null };
        const own = this.platformMember(type.key, l, isCall, null);
        if (own) return own;
        return this.names.list(type.dir) || isCall ? { found: false, platform: !!type.key } : null;
      }
      case 'cm': {
        if (!isCall) return { found: false };
        const ex = moduleExports(this.index, 'common', '', type.name);
        if (!ex) return null;
        const m = ex.methods.get(l);
        if (!m && this.declaredInText('CommonModules/' + type.name + '/Ext/Module.bsl', l)) return null;
        if (!m || !m.exported) return { found: false, compile: true };
        const [min, max] = params(m);
        return { found: true, min, max, name: m.name, type: null, config: m };
      }
      default: return null;
    }
  }

  // Whether a module's text declares a method of the name in any branch of the preprocessor.
  declaredInText(rel, l) {
    const key = 'static:text:' + rel;
    let names = this.index.cache.get(key);
    if (!names) {
      names = new Set();
      for (const owner of ['', ...this.index.source.extensions]) {
        const text = this.index.source.read(owner, rel) || '';
        for (const m of text.matchAll(/^[ \t]*(?:(?:Асинх|Async)[ \t]+)?(?:Процедура|Функция|Procedure|Function)[ \t]+([\p{L}\d_]+)/gimu)) names.add(m[1].toLowerCase());
      }
      this.index.cache.set(key, names);
    }
    return names.has(l);
  }

  platformMember(key, l, isCall, from) {
    const entry = TYPES.get(key);
    if (!entry) return null;
    const x = membersOf(entry);
    if (isCall) {
      const m = x.m.get(l);
      return m ? { found: true, min: m[3], max: m[4], name: m[0], type: this.bind(m[5], from), platform: true } : null;
    }
    const p = x.p.get(l);
    return p ? { found: true, type: this.bind(p[3], from), platform: true, readOnly: !!(p[2] & 1) } : null;
  }

  // A member of a metadata object's manager, object, reference, record set ...
  mdMember(type, l, isCall) {
    const { dir, name, kind } = type;
    // A reference on the client has no fields: they are read on the server (the Designer's extended check).
    if (kind === 'ссылка' && !isCall && this.ctx === 'client') return { found: false, source: 'config', context: true };
    const key = SC_SINGULAR[dir] + kind;
    const own = this.platformMember(key, l, isCall, type);
    if (own) return own;
    if (!TYPES.has(key)) return null;
    // A mounted external data processor (report) is the helper's ВнешняяОбработка (ВнешнийОтчет) as well (ИспользуемоеИмяФайла).
    const ext = this.index.source && this.index.source.external;
    if (kind === 'объект' && ext && ext.dir === dir && ext.name === name.toLowerCase()) {
      const outer = this.platformMember(ext.type, l, isCall, null);
      if (outer && outer.found) return outer;
    }
    if (kind === 'менеджер') {
      if (isCall) return this.configMethod(moduleExports(this.index, 'manager', dir, name), l, true) || { found: false, platform: true };
      if (dir === 'Enums') { const v = this.names.enumValues(name).get(l); return v ? { found: true, type: { ...type, kind: 'ссылка' } } : { found: false }; }
      if (/^(Catalogs|ChartsOfCharacteristicTypes|ChartsOfAccounts|ChartsOfCalculationTypes)$/.test(dir)) {
        const v = this.names.predefined(dir, name).get(l);
        return v ? { found: true, type: { ...type, kind: 'ссылка' } } : { found: false };
      }
      return { found: false };
    }
    if (/Registers$/.test(dir) && (kind === 'запись' || kind === 'менеджерзаписи' || kind === 'ключзаписи' || kind === 'выборка')) {
      if (isCall) return { found: false, platform: true };
      return this.names.registerFields(dir, name).has(l) || this.commonAttribute(l) ? { found: true, type: null } : { found: false };
    }
    if (kind === 'объект' || kind === 'ссылка' || kind === 'выборка') {
      if (!isCall) {
        const meta = this.index.objectMeta(dir, name);
        if (meta) {
          const a = meta.attributes.find((x) => x.name.toLowerCase() === l);
          if (a) return { found: true, type: xmlType(a.types), readOnly: kind !== 'объект' };
          const ts = meta.tabular.find((t) => t.name.toLowerCase() === l);
          if (ts) return { found: true, type: { k: 'ts', dir, name, ts: l }, readOnly: kind !== 'объект' };
        }
        if (this.commonAttribute(l) || this.names.childNames(dir, name).has(l)) return { found: true, type: null };
      }
      if (kind === 'объект') {
        const ex = moduleExports(this.index, 'object', dir, name);
        if (isCall) return this.configMethod(ex, l, true) || { found: false, platform: true };
        if (ex && ex.vars.has(l)) return { found: true, type: null };
      }
      if (dir === 'Enums' && kind === 'ссылка') return { found: false };
      return this.index.objectMeta(dir, name) ? { found: false } : null;
    }
    if (kind === 'менеджерзначения' && isCall) return this.configMethod(moduleExports(this.index, 'value', dir, name), l, true);
    return isCall ? { found: false } : null;
  }

  // The names of a collection of the metadata tree (mdnames): lower name -> name, or null when unknown.
  mdNames(type) {
    if (type.of === 'enum') { const v = this.names.enumValues(type.name); return v && v.size ? v : null; }
    const meta = this.index.objectMeta(type.dir, type.name);
    if (!meta) return null;
    const list = type.of === 'attributes' ? meta.attributes : meta.tabular;
    return new Map(list.map((x) => [x.name.toLowerCase(), x.name]));
  }

  // A common attribute: a separator of data areas too, which objects and records have as a field.
  commonAttribute(l) {
    if (!this.commonAttrs) this.commonAttrs = new Set([...(this.names.list('CommonAttributes') || new Map()).keys()]);
    return this.commonAttrs.has(l);
  }

  configMethod(ex, l, needExport) {
    if (!ex) return null;
    const m = ex.methods.get(l);
    if (!m || (needExport && !m.exported)) return { found: false, platform: !m };
    const [min, max] = params(m);
    return { found: true, min, max, name: m.name, type: null, config: m };
  }

  // ---- the module ----------------------------------------------------------

  // The compilations to check: [{ ctx: 'client'|'server', methods: (m) => bool }].
  contexts() {
    const k = this.mod.kind;
    if (k === 'common') {
      const f = this.index.commonModuleFlags(this.mod.name) || { server: true };
      const out = [];
      // The ordinary application's client alone (a server module of БСП) is not compiled by a managed configuration.
      if (f.client && (f.managedClient || !this.index.managedOnly() || !(f.server || f.externalConnection))) out.push({ ctx: 'client', all: true });
      if (f.server || f.serverCall || f.externalConnection || !f.client) out.push({ ctx: 'server', all: true });
      return out;
    }
    if (k === 'form') return [{ ctx: 'client', dirs: ['client', 'both'] }, { ctx: 'server', dirs: ['server', 'nocontext', 'both', ''] }];
    // A command module compiles on the client only: a server directive there is excluded (its method does
    // not exist at run time), so there is no server compilation to check and the default directive is client.
    if (k === 'command') return [{ ctx: 'client', dirs: ['client', ''] }];
    if (k === 'application') return [{ ctx: 'client', all: true }];
    return [{ ctx: 'server', all: true }];
  }

  run() {
    const ownerModule = this.index.parseFile(this.owner, this.rel, 'server');
    if (!ownerModule) throw new Error('Нет текста модуля: ' + this.rel);
    const parsed = [ownerModule];
    for (const c of this.contexts()) {
      const mod = this.index.parseFile(this.owner, this.rel, c.ctx);
      if (!mod) continue;
      if (!parsed.includes(mod)) parsed.push(mod);
      this.module = mod;
      this.source = mod.source;
      this.ctx = c.ctx;
      // The methods of the module in this compilation; an extension's module sees the configuration's too.
      this.localMethods = new Map(mod.methods);
      if (this.owner) {
        const base = this.index.parseFile('', this.rel, c.ctx);
        if (base) for (const [l, m] of base.methods) if (!this.localMethods.has(l)) this.localMethods.set(l, m);
      }
      this.moduleVars = new Set(mod.vars.map((v) => v.lname));
      if (this.owner) { const base = this.index.parseFile('', this.rel, c.ctx); if (base) for (const v of base.vars) this.moduleVars.add(v.lname); }
      for (const m of mod.methods.values()) {
        if (m.lname.includes('#')) continue;
        const d = directiveOf(m);
        if (!c.all && !c.dirs.includes(d)) continue;
        this.checkMethod(m, d);
      }
      if (mod.body.length) this.checkMethod({ name: '', params: [], body: mod.body, line: 1 }, '');
      this.checkInterceptors(mod);
      // Two methods of one name in a compilation (the parser keeps the second as «имя#строка»);
      // an extension's interceptors are not checked so.
      if (!this.owner) {
        for (const [l, m] of mod.methods) {
          if (l.includes('#')) this.error({ line: m.line }, 'Процедура или функция с указанным именем уже определена (' + m.name + ')', 'compile', m);
        }
      }
    }
    if (this.mod.kind === 'form' && !this.owner) this.checkFormHandlers(parsed);
    if (this.mod.kind === 'command' && !this.owner) this.checkCommandDirectives(ownerModule);
    this.source = ownerModule.source;
    this.checkModuleRules(ownerModule);
    this.checkDirectives();
    if (this.typos) this.checkSpelling(parsed);
    // A body is parsed when it is read: its syntax errors are known after the check (the methods
    // no compilation checks are read now). The same error of two compilations is one.
    const seen = new Set();
    this.parseErrors = [];
    for (const mod of parsed) {
      for (const m of mod.methods.values()) void m.body;
      for (const e of mod.errors) {
        const key = e.line + '|' + e.message;
        if (!seen.has(key)) { seen.add(key); this.parseErrors.push({ ...e, ...parseErrorText(e), path: this.rel }); }
      }
    }
    return [...this.errors.values()].sort((a, b) => a.line - b.line || a.col - b.col);
  }

  // Typos in the names the module declares (identifier-spelling.mjs): a name once, where first written,
  // with the name corrected (suggest). A local or a variable of the module no other module sees is renamed
  // in each place by the fix (fix.at: [line, col, endCol]), unless the corrected name is in the text
  // already; a method or an exported variable may be named elsewhere (Form.xml, another module, a
  // string of ОписаниеОповещения) — the suggestion only.
  checkSpelling(parsed) {
    const declared = declaredNames(parsed);
    if (!declared.size) return;
    const found = suspectNames([...declared.values()], { lexicon: spellingLexicon(this.index, this.rel, this.owner), spell: this.typos.spell || null });
    if (!found.length) return;
    const { ids, methods } = moduleIdentifiers(this.source);
    for (const f of found) {
      const l = f.name.toLowerCase();
      const uses = ids.filter((t) => t.l === l && !t.member);
      if (!uses.length) continue;
      const first = uses[0];
      const method = methods.find((m) => first.line >= m.from && first.line <= m.to);
      const e = this.error({ line: first.line, s: first.s, en: first.s + first.text.length }, 'Возможна опечатка в имени ' + f.name + ': ' + f.word + ' → ' + f.to,
        'spelling', method ? { name: (parsed[0].methods.get(method.l) || { name: '' }).name } : null, 'spelling');
      if (!e) continue;
      e.suggest = [f.fixed];
      e.basis = f.basis;
      // The word the dictionary does not know: the user may add it to the dictionary.
      if (f.basis === 'dictionary') e.word = f.word;
      const fixed = f.fixed.toLowerCase();
      if ((f.kind === 'local' || (f.kind === 'var' && !f.exported)) && !ids.some((t) => t.l === fixed)) {
        e.fix = { text: f.fixed, at: uses.map((t) => [t.line, t.col, t.col + t.text.length]) };
      }
    }
  }

  // Interceptors of one method that the platform does not take together («Несовместимые описания расширения
  // метода», measured on 8.3.27): two of a kind, and &Вместо beside &Перед or &После. Only the first one runs,
  // the others are dropped when the module is first used: neither the Designer nor the load says so.
  // &Перед with &После and &ИзменениеИКонтроль with any other kind are fine. Each of them gets the error:
  // a check of some lines (lines) shows it from either side.
  checkInterceptors(mod) {
    const byTarget = new Map();
    for (const m of mod.methods.values()) {
      for (const a of m.annotations || []) {
        const kind = INTERCEPT[a.lname];
        if (!kind || !a.args.length) continue;
        const target = String(a.args[0]).trim();
        const key = target.toLowerCase();
        if (!byTarget.has(key)) byTarget.set(key, []);
        byTarget.get(key).push({ m, kind, target, text: '&' + INTERCEPT_WORD[kind] + '("' + target + '")' });
      }
    }
    const clash = (x, y) => x === y || (x === 'instead' && (y === 'before' || y === 'after')) || (y === 'instead' && (x === 'before' || x === 'after'));
    for (const list of byTarget.values()) {
      for (const h of list) {
        const others = list.filter((o) => o !== h && clash(h.kind, o.kind));
        if (!others.length) continue;
        this.error({ line: h.m.line }, 'Несовместимые описания расширения метода «' + h.target + '»: ' + h.text + ' и '
          + others.map((o) => o.text + ' (строка ' + o.m.line + ')').join(', ')
          + '. Платформа выдаст ошибку применения модуля и выполнит только первый перехват: объедините их в один', 'compile', h.m);
      }
    }
  }

  // A command module takes &НаКлиенте, &НаСервере and &НаКлиентеНаСервере (shlang «Директивы компиляции»;
  // BSP calls an &НаСервере function of the command module from ОбработкаКоманды). The out-of-context ones,
  // &НаСервереБезКонтекста and &НаКлиентеНаСервереБезКонтекста, are the form module's: the method is not
  // compiled there, and at run time a call to it is «не определена» while the build is silent.
  checkCommandDirectives(ownerModule) {
    const WORD = { насерверебезконтекста: '&НаСервереБезКонтекста', atservernocontext: '&AtServerNoContext',
      наклиентенасерверебезконтекста: '&НаКлиентеНаСервереБезКонтекста', atclientatservernocontext: '&AtClientAtServerNoContext' };
    for (const m of ownerModule.methods.values()) {
      if (m.lname.includes('#')) continue;
      const bad = (m.annotations || []).find((a) => WORD[a.lname]);
      if (bad)
        this.error({ line: m.line }, 'Директива компиляции ' + WORD[bad.lname] + ' недопустима в модуле команды: в нем доступны &НаКлиенте, &НаСервере и &НаКлиентеНаСервере (' + m.name + ')', 'compile', m);
    }
  }

  // What a method compiled for the client can call: the client's own and the server's (a call).
  methodReachable(target, from) {
    const d = directiveOf(target);
    const k = this.mod.kind;
    if (k !== 'form' && k !== 'command') return true;
    // A command module: its client and server methods call each other as a form's do (a server call from the
    // client); the out-of-context directives are not compiled there (checkCommandDirectives), so a call fails.
    if (k === 'command') return !(target.annotations || []).some((a) => /безконтекста|nocontext/.test(a.lname));
    const td = d || 'server';
    if (from === 'client') return true;
    if (from === 'both') return td === 'both' || td === 'nocontext';
    if (from === 'nocontext') return td === 'nocontext' || td === 'both';
    return td !== 'client';
  }

  checkMethod(method, directive) {
    this.method = method;
    // The branches the configuration never takes (ПодсистемаСуществует(…) of a subsystem it lacks) and those
    // of a question it cannot answer: their run-time errors are not this configuration's (meta-guard.mjs).
    const regions = guardRegions(method.body, this.guardAsk ||= guardAsk(this.index));
    this.guarded = [...regions.dead, ...regions.unsure];
    this.directive = directive || (this.mod.kind === 'form' ? 'server' : this.mod.kind === 'command' ? 'client' : '');
    // The variables of the method: parameters, Перем, the ones assigned anywhere in it.
    const locals = new Set(method.params.map((p) => p.lname));
    const assigned = new Map(); // lname -> [expr | {foreach: expr} | null (unknown)]
    const passed = new Set();
    const declaredVars = new Set();
    const byRef = (e) => {
      if (!e || typeof e !== 'object') return;
      if (Array.isArray(e)) { for (const x of e) byRef(x); return; }
      // A method of the configuration may assign its parameter; the platform's functions and the
      // methods of its objects keep a variable's type (their output parameters take no typed value).
      if (e.t === 'call' && this.mayAssign(e.callee)) for (const a of e.args) if (a && a.t === 'id') passed.add(a.lname);
      for (const [k, v] of Object.entries(e)) if (k !== 'module' && v && typeof v === 'object') byRef(v);
    };
    const walk = (list) => {
      for (const st of list || []) {
        if (!st) continue;
        switch (st.t) {
          case 'var': for (const n of st.names) { locals.add(String(n).toLowerCase()); declaredVars.add(String(n).toLowerCase()); } break;
          case 'assign':
            if (st.target.t === 'id') { locals.add(st.target.lname); (assigned.get(st.target.lname) || assigned.set(st.target.lname, []).get(st.target.lname)).push(st.value); }
            byRef(st.value);
            break;
          case 'expr': byRef(st.e); break;
          case 'for': locals.add(st.lvar); (assigned.get(st.lvar) || assigned.set(st.lvar, []).get(st.lvar)).push(null); walk(st.body); break;
          case 'foreach': locals.add(st.lvar); (assigned.get(st.lvar) || assigned.set(st.lvar, []).get(st.lvar)).push({ foreach: st.coll }); walk(st.body); break;
          case 'if': for (const b of st.branches) { byRef(b.cond); walk(b.body); } walk(st.elseBody); break;
          case 'while': byRef(st.cond); walk(st.body); break;
          case 'return': byRef(st.value); break;
          case 'try': walk(st.body); walk(st.except); break;
          default:
        }
      }
    };
    walk(method.body);
    this.checkStatements(method);
    for (const l of passed) (assigned.get(l) || assigned.set(l, []).get(l)).push(null);
    this.locals = locals;
    this.declared = new Set([...method.params.map((p) => p.lname), ...declaredVars]);
    this.params = new Set(method.params.map((p) => p.lname));
    // The type of each variable: the one every assignment gives (two passes: a variable from a variable).
    this.varTypes = new Map();
    for (let pass = 0; pass < 2; pass++) {
      for (const [l, values] of assigned) {
        if (this.params.has(l)) continue;
        let t = null, same = true;
        for (const v of values) {
          const vt = v === null ? null : v.foreach ? this.elementType(this.typeOf(v.foreach)) : this.typeOf(v);
          if (!vt || (t && !sameType(t, vt))) { same = false; break; }
          t = vt;
        }
        if (same && t) this.varTypes.set(l, t); else this.varTypes.delete(l);
      }
    }
    this.checkBlock(method.body);
    if(this.mod.kind==='form'&&this.directive!=='nocontext'&&this.directive!=='both'&&this.form().found){
      if(!this.formAssignmentUsage.has(this.module))this.formAssignmentUsage.set(this.module,{});
      const diagnostics=checkFormAssignments({method,attributes:this.form().attributes,declared:this.declared,moduleVars:this.moduleVars,assigned,
        usageCache:this.formAssignmentUsage.get(this.module),
        methods:[...this.localMethods.values()],platformName:name=>TYPES.get(name)?.key,
        displayType:type=>({булево:'Булево',число:'Число',строка:'Строка',дата:'Дата',неопределено:'Неопределено'}[type]||TYPES.get(type)?.n||type),
        knownTypes:node=>this.formAssignmentTypes(node)});
      for(const diagnostic of diagnostics){
        const {node,...details}=diagnostic;
        const issue=this.error(node,details.message,'type',method,details.severity==='warning'?'form':'config',details.severity!=='warning');
        if(issue)Object.assign(issue,details);
      }
    }
    this.checkQueries(method);
    this.checkDivisions(method);
  }

  // The rules of the language the parser leaves: Прервать and Продолжить inside a loop only,
  // a value returned by a function only, a variable declared once (Перем of the method and its parameters).
  checkStatements(method) {
    const names = new Set(method.params.map((p) => p.lname));
    // Перем of a method comes before its statements, at its top level; a label named by Перейти exists in it.
    const labels = new Set(), gotos = [];
    let statements = false;
    for (const st of method.body || []) {
      if (!st) continue;
      if (st.t !== 'var') { statements = true; continue; }
      if (!method.name) continue;
      if (st.exported) this.error(st, 'Экспорт у локальной переменной недопустим (' + st.names.join(', ') + ')', 'compile', method);
      else if (statements) this.error(st, 'Объявление локальных переменных (Перем) должно предшествовать операторам метода', 'compile', method);
    }
    const visit = (list, loop, top = true) => {
      for (const st of list || []) {
        if (!st) continue;
        switch (st.t) {
          case 'label': labels.add(st.lname); break;
          case 'goto': gotos.push(st); break;
          case 'break': case 'continue':
            if (!loop) this.error(st, st.t === 'break' ? 'Оператор Прервать (Break) может употребляться только внутри цикла'
              : 'Оператор Продолжить (Continue) может употребляться только внутри цикла', 'compile', method);
            break;
          case 'return':
            if (st.value && method.name && !method.isFunc) this.error(st, 'Процедура не может возвращать значение', 'compile', method);
            else if (!st.value && method.isFunc) this.error(st, 'Функция должна возвращать значение: Возврат без выражения', 'compile', method);
            break;
          case 'var':
            if (!top && method.name) this.error(st, st.exported ? 'Экспорт у локальной переменной недопустим (' + st.names.join(', ') + ')' : 'Объявление локальных переменных (Перем) должно предшествовать операторам метода', 'compile', method);
            for (const n of st.names) {
              const l = String(n).toLowerCase();
              if (names.has(l)) this.error(st, 'Переменная с указанным именем уже определена (' + n + ')', 'compile', method);
              names.add(l);
            }
            break;
          case 'if': for (const b of st.branches) visit(b.body, loop, false); visit(st.elseBody, loop, false); break;
          case 'for': case 'foreach': case 'while': visit(st.body, true, false); break;
          case 'try': visit(st.body, loop, false); visit(st.except, loop, false); break;
          default:
        }
      }
    };
    visit(method.body, false);
    for (const g of gotos) if (!labels.has(g.llabel)) this.error(g, 'Метка не определена (' + g.label + ')', 'compile', method);
    // Ждать outside an asynchronous method: 1C reads no Ждать there.
    if (method.name && !method.isAsync) {
      let found = null;
      const walk = (node) => {
        if (found || !node || typeof node !== 'object') return;
        if (Array.isArray(node)) { for (const x of node) walk(x); return; }
        if (node.t === 'await') { found = node; return; }
        for (const [k, v] of Object.entries(node)) if (k !== 'module' && v && typeof v === 'object') walk(v);
      };
      walk(method.body);
      if (found) this.error(found, 'Оператор Ждать (Await) может употребляться только в асинхронной процедуре или функции (Асинх)', 'compile', method);
    }
  }

  // The module's own rules: its Перем before its methods, once each, none in a common module; the
  // preprocessor's #Если … #КонецЕсли and #Область … #КонецОбласти closed (the raw text of the module).
  checkModuleRules(mod) {
    const seen = new Set();
    for (const v of mod.vars) {
      const at = { line: v.line || 1 };
      if (this.mod.kind === 'common') this.error(at, 'Переменные модуля не допускаются в общем модуле (' + v.name + ')', 'compile', null);
      else if (v.afterMethods) this.error(at, 'Объявление переменных модуля (Перем) должно предшествовать процедурам и функциям (' + v.name + ')', 'compile', null);
      if (seen.has(v.lname) && this.mod.kind !== 'form' && this.mod.kind !== 'command') this.error(at, 'Переменная с указанным именем уже определена (' + v.name + ')', 'compile', null);
      seen.add(v.lname);
    }
  }

  checkDirectives() {
    const text = (this.index.source.read(this.owner, this.rel) || '').replace(/\r\n?/g, '\n');
    const stacks = { if: [], region: [], insert: [], delete: [] };
    const OPEN = { 'если': 'if', 'if': 'if', 'область': 'region', 'region': 'region', 'вставка': 'insert', 'insert': 'insert', 'удаление': 'delete', 'delete': 'delete' };
    const CLOSE = { 'конецесли': 'if', 'endif': 'if', 'конецобласти': 'region', 'endregion': 'region', 'конецвставки': 'insert', 'endinsert': 'insert', 'конецудаления': 'delete', 'enddelete': 'delete' };
    const WORD = { if: '#Если', region: '#Область', insert: '#Вставка', delete: '#Удаление' };
    const END = { if: '#КонецЕсли', region: '#КонецОбласти', insert: '#КонецВставки', delete: '#КонецУдаления' };
    let line = 0;
    for (const raw of text.split('\n')) {
      line++;
      const m = /^[ \t﻿]*#[ \t]*([\p{L}_]+)/u.exec(raw);
      if (!m) continue;
      const w = m[1].toLowerCase();
      if (OPEN[w]) stacks[OPEN[w]].push(line);
      else if (CLOSE[w]) { if (!stacks[CLOSE[w]].pop()) this.error({ line }, 'Ошибка препроцессора: ' + END[CLOSE[w]] + ' без ' + WORD[CLOSE[w]], 'compile', null); }
      else if ((w === 'иначе' || w === 'else' || w === 'иначеесли' || w === 'elsif') && !stacks.if.length) this.error({ line }, 'Ошибка препроцессора: #' + m[1] + ' без #Если', 'compile', null);
    }
    for (const k of Object.keys(stacks)) for (const l of stacks[k]) this.error({ line: l }, 'Ошибка препроцессора: ' + WORD[k] + ' без ' + END[k], 'compile', null);
  }

  // Whether a call may be one of a method of the configuration: of the module, of a common
  // module, of a manager (Справочники.X.Метод), not a global function of the platform.
  mayAssign(callee) {
    if (callee.t === 'id') return this.localMethods.has(callee.lname) || !GLOBAL_METHODS.has(callee.lname);
    if (callee.t !== 'member') return true;
    let root = callee.obj;
    while (root.t === 'member' || root.t === 'call' || root.t === 'index') root = root.t === 'call' ? root.callee : root.obj;
    if (root.t !== 'id') return true;
    return this.index.isCommonModule(root.lname) || !!COLLECTIONS[root.lname] || /^(этотобъект|thisobject|этаформа|thisform)$/.test(root.lname);
  }

  elementType(t) {
    if (!t) return null;
    if (t.k === 'ts') return { ...t, k: 'tsrow' };
    if (t.k === 'fts') return { ...t, k: 'ftsrow' };
    return null;
  }

  // Whether the form (or an extension's) adds columns to the tabular section <ts> of a form attribute.
  formAddsColumns(ts) {
    const key = 'static:addcols:' + this.mod.formDir;
    let tables = this.index.cache.get(key);
    if (!tables) {
      tables = new Set();
      const src = this.index.source;
      for (const o of ['', ...src.extensions]) {
        const text = src.read(o, this.mod.formDir + '/Ext/Form.xml') || '';
        for (const m of text.matchAll(/<AdditionalColumns\s+table="[^".]*\.([^"]+)"\s*(\/?)>/g)) if (!m[2]) tables.add(m[1].toLowerCase());
        if (o) for (const m of text.matchAll(/<AdditionalColumns\s+table="[^".]*\.([^"]+)"/g)) tables.add(m[1].toLowerCase());
      }
      this.index.cache.set(key, tables);
    }
    return tables.has(ts);
  }

  checkBlock(list) {
    for (const st of list || []) {
      if (!st) continue;
      switch (st.t) {
        case 'assign':
          if (st.target.t === 'id') this.checkAssignName(st.target);
          else this.checkExpr(st.target, { write: true });
          this.checkExpr(st.value);
          break;
        case 'expr': this.checkExpr(st.e); break;
        case 'if': for (const b of st.branches) { this.checkExpr(b.cond, { operand: true }); this.checkBlock(b.body); } this.checkBlock(st.elseBody); break;
        case 'for': this.checkExpr(st.from); this.checkExpr(st.to); this.checkBlock(st.body); break;
        case 'foreach': this.checkExpr(st.coll); this.checkBlock(st.body); break;
        case 'while': this.checkExpr(st.cond, { operand: true }); this.checkBlock(st.body); break;
        case 'try':
          // Run-time errors of the body are caught: marked guarded (error()).
          this.tryDepth = (this.tryDepth || 0) + 1;
          try { this.checkBlock(st.body); } finally { this.tryDepth--; }
          this.checkBlock(st.except);
          break;
        case 'return': if (st.value) this.checkExpr(st.value); break;
        case 'raise': for (const a of st.args) if (a) this.checkExpr(a); break;
        case 'execute': this.checkExpr(st.e); break;
        // ДобавитьОбработчик Объект.Событие, Обработчик: the event is not a property to read.
        case 'handler': if (st.a.t === 'member') this.checkExpr(st.a.obj); this.checkExpr(st.b); break;
        default:
      }
    }
  }

  checkExpr(e, opts = {}) {
    if (!e || typeof e !== 'object') return;
    switch (e.t) {
      case 'id': this.checkName(e, opts); return;
      case 'member': {
        this.checkExpr(e.obj);
        const t = this.typeOf(e.obj);
        if (t) {
          const r = this.lookup(t, e.lname, false);
          if (r && !r.found) this.miss(e, 'Поле объекта не обнаружено (' + e.name + ')', r.context ? 'context' : r.compile ? 'compile' : 'runtime', r.source || (r.platform ? 'platform' : 'config'), false, () => (r.context ? [] : this.memberNames(t, false)));
          // A platform type's member read-only to the syntax helper only where readOnlyHolds
          // (helperReadOnly: not so); a metadata object's (Ссылка) always.
          else if (r && opts.write && r.readOnly && !r.helperReadOnly) this.error(e, 'Поле объекта недоступно для записи (' + e.name + ')', 'runtime', this.method, r.platform ? 'platform' : 'config');
        }
        return;
      }
      case 'index': this.checkExpr(e.obj); this.checkExpr(e.index); return;
      case 'call': this.checkCall(e); return;
      case 'new': {
        for (const a of e.args) if (a) this.checkExpr(a);
        const type = TYPES.get(e.ltype);
        if (!type) this.error(e, 'Тип не определен (' + e.typeName + ')', 'runtime', this.method, 'platform');
        // A type of the server on the client (Запрос). The other way the syntax helper is not to be
        // trusted: СочетаниеКлавиш, a type of «the client» by its page, is made on the server too.
        // The platform's words; because says that the type exists, only not on the client.
        else if (this.thinClient() && type.a && (type.a & 4) && !(type.a & 2)) {
          const err = this.error(e, 'Тип не определен (' + e.typeName + ')', 'context', this.method, 'platform');
          if (err) err.because = 'тип ' + e.typeName + ' есть только на сервере: создайте его в серверном методе (&НаСервере) или в общем модуле';
        }
        else {
          // The constructors' parameters: the most and the fewest of all the type's constructors.
          if (Array.isArray(type.c) && type.c.length === 2) {
            const msg = arityError(type.n || e.typeName, e.args, type.c[0], type.c[1] == null || VARIADIC.has(e.ltype) ? -1 : type.c[1]);
            if (msg) this.error(e, msg, 'runtime', this.method, 'platform');
          }
          if (e.ltype === 'описаниеоповещения' || e.ltype === 'notifydescription') this.checkNotifyHandler(e.args[0], e.args[1]);
        }
        return;
      }
      case 'newdyn': for (const a of e.args) if (a) this.checkExpr(a); return;
      case 'bin': this.checkExpr(e.l, { operand: true }); this.checkExpr(e.r, { operand: true }); return;
      case 'un': this.checkExpr(e.e, { operand: true }); return;
      case 'paren': this.checkExpr(e.e, { operand: !!opts.operand }); return;
      case 'await': this.checkExpr(e.e); return;
      case 'tern': this.checkExpr(e.c, { operand: true }); this.checkExpr(e.a); this.checkExpr(e.b); return;
      default:
    }
  }

  // A name assigned: a variable of the method, unless it is a name of the
  // system (a global property, a system enumeration, a common module,
  // ЭтотОбъект, the form's Элементы ...). The Designer compiles such an
  // assignment without a word; the line fails when it runs with «Поле объекта
  // недоступно для записи» (1C:Enterprise 8.3.27, syntax-compare/runtime-probes.mjs:
  // Метаданные, ПараметрыСеанса, Справочники, Константы, ВидСравнения, a common module,
  // ЭтотОбъект, ЭтаФорма, Элементы, Параметры, Команды). A global function's name
  // (ТекущаяДата = 1) makes a variable of the method.
  checkAssignName(e) {
    const l = e.lname;
    if (this.declared.has(l) || this.moduleVars.has(l)) return;
    const say = (kind, source) => this.error(e, 'Поле объекта недоступно для записи (' + e.name + ')', kind, this.method, source);
    if (/^(этотобъект|thisobject)$/.test(l)) return say('runtime', 'config');
    const k = this.mod.kind;
    // Заголовок = "…" in a method without context: the form is not there, the name makes a local
    // variable nobody reads — the form's property or attribute is never set.
    if (k === 'form' && this.directive === 'nocontext' && this.form().found && !this.readNames().has(l)
      && (this.form().attributes.has(l) || unionOf(FORM_TYPES()).p.has(l))) {
      this.error(e, 'Свойство или реквизит формы недоступен в методе без контекста (' + e.name + '): присваивается локальной переменной', 'context', this.method);
      return;
    }
    if (k === 'form' && this.directive !== 'nocontext' && this.directive !== 'both') {
      if (/^(этаформа|thisform|элементы|items|параметры|parameters|команды|commands)$/.test(l)) return say('runtime', 'config');
      const a = this.form().attributes.get(l);
      // The main attribute holds the form's data object: the run refuses to replace it (8.3.27).
      if (a && a.main) this.error(e, 'Нельзя изменять поле, содержащее объект данных формы (' + e.name + ')', 'runtime', this.method, 'config');
      if (a) return;
      const p = unionOf(FORM_TYPES()).p.get(l);
      if (p) { if (p[2] & 1) this.error(e, 'Поле объекта недоступно для записи (' + e.name + ')', 'runtime', this.method, 'platform'); return; }
    }
    const self = this.selfType();
    if (self) {
      const r = this.lookup(self, l, false);
      if (r && r.found) { if (r.readOnly) this.error(e, 'Поле объекта недоступно для записи (' + e.name + ')', 'runtime', this.method, r.platform ? 'platform' : 'config'); return; }
    }
    // The names of the system measured in 1C:Enterprise (the catalog's assign), by the compilation;
    // a name not measured: a property of the global context the syntax helper calls read-only.
    if (ASSIGN.tested.has(l)) { if (ASSIGN[this.ctx].has(l)) return say('runtime', 'config'); }
    else if (GLOBAL_PROPS.has(l) && (GLOBAL_PROPS.get(l)[2] & 1)) return say('runtime', 'platform');
    if (this.index.isCommonModule(l) && this.commonModuleVisible(l) !== false) return say('runtime', 'config');
  }

  // The names the method reads (every name but a variable assigned whole).
  readNames() {
    if (this.readSet && this.readSet.method === this.method) return this.readSet.names;
    const names = new Set();
    const walk = (node, target) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { for (const x of node) walk(x); return; }
      if (node.t === 'assign') { if (node.target.t !== 'id') walk(node.target); walk(node.value); return; }
      if (node.t === 'id') names.add(node.lname);
      for (const [k, v] of Object.entries(node)) if (k !== 'module' && v && typeof v === 'object') walk(v);
    };
    walk(this.method.body);
    this.readSet = { method: this.method, names };
    return names;
  }

  // A name read: a variable of the method or the module, a property of the
  // module's own object (a form, an object), a global name.
  // Without the configuration (openGlobals) a name nobody declares may be its common module (a field of the
  // global context) or, on the client, an exported variable of its application module. An operand of an
  // operator or a condition on the server is neither: a common module there fails in any base, and the
  // server sees no application module — an undefined variable of an external object or a fragment.
  checkName(e, opts = {}) {
    const l = e.lname;
    if (this.locals.has(l) || this.moduleVars.has(l)) return;
    // Справочники, ПараметрыСеанса, Метаданные … are not compiled in the thin client (a form's attribute
    // of the name is the form's).
    const g = GLOBAL_PROPS.get(l);
    if (g && this.thinClient() && (g[2] & CTX_FLAG.server) && !(g[2] & CTX_FLAG.client) && !this.applicationVars().has(l) && this.contextName(l, e) === null) {
      // The managers of the configuration's objects are certain; the rest of the list is the syntax helper's word.
      this.error(e, 'Переменная не определена (' + e.name + ')', 'context', this.method, COLLECTIONS[l] || CONFIG_PROPS[l] || /^(параметрысеанса|sessionparameters)$/.test(l) ? 'config' : 'platform');
      return;
    }
    const own = this.contextName(l, e);
    if (own === false) { this.error(e, 'Переменная не определена (' + e.name + ')', this.directive === 'nocontext' ? 'context' : 'compile', this.method); return; }
    if (own) return;
    if (this.globalName(l)) return;
    // A YAxUnit test names the engine's common modules (ЮТест, ЮТТесты…) of another extension: without its dump the
    // name stays undefined, and the message says where the context comes from instead of looking like a typo.
    const engine = /^ют[а-яё]/.test(l) && /ИсполняемыеСценарии/i.test(this.source || '')
      ? ': модули движка YAxUnit не в контексте проверки — выгрузите его расширение в src/cfe базы, переданной в base' : '';
    if (!this.openGlobals) this.miss(e, 'Переменная не определена (' + e.name + ')' + engine, 'compile', 'config', true, () => this.bareNames(false));
    else if (opts.operand && this.ctx === 'server' && !this.owner && (this.index.source.external || this.index.source.loose)) this.miss(e, 'Переменная не определена (' + e.name + ')', 'compile', 'config', true, () => this.bareNames(false));
  }

  // A name of the module's context: true (known), false (known but not here:
  // the form in a method without context), null (not the context's).
  contextName(l, node) {
    const k = this.mod.kind;
    if (k === 'form') {
      const form = this.form();
      const known = /^(этаформа|thisform|этотобъект|thisobject|элементы|items|параметры|parameters|команды|commands)$/.test(l)
        || form.attributes.has(l) || !!unionOf(FORM_TYPES()).p.get(l);
      if (known) return this.directive === 'nocontext' || this.directive === 'both' ? false : true;
      if (!form.found) return true;
      return null;
    }
    if (k === 'object' || k === 'recordset' || k === 'value') {
      if (/^(этотобъект|thisobject)$/.test(l)) return true;
      const t = this.selfType();
      if (!t) return true;
      const r = this.lookup(t, l, false);
      if (r === null) return true;
      return r.found ? true : null;
    }
    if (k === 'manager') {
      if (!SC_SINGULAR[this.mod.dir]) return true;
      const r = this.lookup({ k: 'md', dir: this.mod.dir, name: this.mod.name, kind: 'менеджер' }, l, false);
      return r === null ? true : r.found ? true : null;
    }
    return null;
  }

  // The thin client's compilation (a managed form's client method, a client common module); the ordinary
  // application's module runs in the thick client, where the managers are.
  thinClient() {
    if (this.ctx !== 'client' || /OrdinaryApplicationModule\.bsl$/i.test(this.rel)) return false;
    // A common module on the ordinary application's client only (БСП marks its server modules so) is compiled
    // by the thick client, where Метаданные, Справочники and the other server globals exist.
    if (this.mod && this.mod.kind === 'common') {
      const f = this.index.commonModuleFlags(this.mod.name);
      if (f && f.client && !f.managedClient) return false;
    }
    return true;
  }

  // НайтиПоРеквизиту("Имя", …) of a manager: Имя is an attribute of the object.
  checkAttributeArg(t, arg) {
    if (!arg || arg.t !== 'lit' || !arg.v || arg.v.k !== 'str') return;
    const text = String(arg.v.v).trim();
    if (!/^[\p{L}_][\p{L}\d_]*$/u.test(text)) return;
    const meta = this.index.objectMeta(t.dir, t.name);
    if (!meta) return;
    const l = text.toLowerCase();
    if (meta.attributes.some((a) => a.name.toLowerCase() === l) || this.commonAttribute(l)) return;
    const obj = TYPES.get(SC_SINGULAR[t.dir] + 'объект');
    if (obj && membersOf(obj).p.has(l)) return;
    this.miss({ line: arg.line, s: arg.s, en: arg.en, name: text }, 'Реквизит не найден (' + text + ')', 'runtime', 'config', false, () => meta.attributes.map((a) => a.name));
  }

  // The object of an object module, the record set of a record set module.
  selfType() {
    const { kind, dir, name } = this.mod;
    if (kind === 'object') return SC_SINGULAR[dir] ? { k: 'md', dir, name, kind: 'объект' } : null;
    if (kind === 'recordset') return { k: 'md', dir, name, kind: 'наборзаписей' };
    if (kind === 'value') return { k: 'md', dir, name, kind: 'менеджерзначения' };
    return null;
  }

  // Global names: properties of the global context (Справочники, Метаданные),
  // system enumerations, common modules visible in this compilation, exported
  // methods of global common modules.
  globalName(l) {
    if (GLOBAL_PROPS.has(l) || SYSTEM_ENUMS.has(l) || ENUM_LIKE.has(l) || l === 'этотобъект' || l === 'thisobject') return true;
    if (this.ctx === 'client' && this.applicationVars().has(l)) return true;
    if (this.index.isCommonModule(l)) return this.commonModuleVisible(l) !== false;
    return false;
  }

  // Whether a common module is compiled where the code is: the client sees the
  // client ones and the server's called from it (Вызов сервера).
  commonModuleVisible(l) {
    const f = this.index.commonModuleFlags(l);
    if (!f) return true;
    if (this.ctx === 'client') return f.client || f.serverCall;
    return f.server || f.serverCall || f.externalConnection || f.global;
  }

  checkCall(e) {
    for (const a of e.args) if (a) this.checkExpr(a);
    const c = e.callee;
    if (c.t === 'id' || (c.t === 'member' && c.obj.t === 'id' && /^(этаформа|thisform|этотобъект|thisobject)$/.test(c.obj.lname))) this.checkStringArgs(c.lname, e.args);
    if (c.t === 'id') {
      const l = c.lname;
      const own = this.localMethods.get(l);
      if (own) {
        if (!this.methodReachable(own, this.directive)) {
          this.error(c, 'Процедура или функция с указанным именем не определена (' + c.name + ')', 'context', this.method);
          return;
        }
        const [min, max] = params(own);
        const msg = arityError(own.name, e.args, min, max);
        if (msg) this.error(e, msg, 'compile', this.method);
        return;
      }
      // A method of the module's own object (the form's Закрыть, the object's Записать).
      const ctxMethod = this.contextMethod(l);
      // A form's method of the server only (РеквизитФормыВЗначение) in its client method.
      if (ctxMethod && ctxMethod.flags != null && this.thinClient() && (ctxMethod.flags & 30) && !(ctxMethod.flags & CTX_FLAG.client)) {
        this.error(c, 'Процедура или функция с указанным именем не определена (' + c.name + ')', 'context', this.method, 'platform');
        return;
      }
      if (ctxMethod) {
        const msg = ctxMethod.min != null ? arityError(ctxMethod.name, e.args, ctxMethod.min, ctxMethod.max) : null;
        if (msg) this.error(e, msg, 'compile', this.method, ctxMethod.config ? 'config' : 'platform');
        return;
      }
      // Выполнить(Текст): the statement, written with parentheses.
      if (l === 'выполнить' || l === 'execute') return;
      const g = GLOBAL_METHODS.get(l);
      if (g) {
        // A method of the server on the client, of the client on the server (ПоказатьПредупреждение). The thick
        // client (the ordinary application's) has the server's methods too: ТекущаяДатаСеанса, ПравоДоступа.
        if ((g[2] & 30) && !(g[2] & CTX_FLAG[this.ctx]) && !(this.ctx === 'client' && !this.thinClient() && (g[2] & CTX_FLAG.server))) {
          this.error(c, 'Процедура или функция с указанным именем не определена (' + c.name + ')', 'context', this.method, 'platform');
          return;
        }
        // Date's syntax helper admits the time components only together, despite marking each optional.
        const msg = arityError(g[0], e.args, g[3], g[4], g[0] === 'Дата' ? [1, 3, 6] : null);
        if (msg) this.error(e, msg, 'compile', this.method, 'platform');
        return;
      }
      const gm = this.globalModuleMethod(l);
      if (gm) {
        const [min, max] = params(gm);
        const msg = arityError(gm.name, e.args, min, max);
        if (msg) this.error(e, msg, 'compile', this.method);
        return;
      }
      // A variable is no method: Локальная() is a compile error as any name not defined.
      if ((this.locals.has(l) || this.moduleVars.has(l)) && this.openGlobals) return;
      // Without the configuration the call may be a global common module's method: a warning, not silence.
      const miss = this.miss(c, 'Процедура или функция с указанным именем не определена (' + c.name + ')', 'compile', 'config', true, () => this.bareNames(true));
      if (miss && this.openGlobals) miss.noBase = true;
      return;
    }
    if (c.t === 'member') {
      this.checkExpr(c.obj);
      const t = this.typeOf(c.obj);
      if (!t) return;
      const r = this.lookup(t, c.lname, true);
      if (!r) return;
      if (!r.found) { this.miss(c, 'Метод объекта не обнаружен (' + c.name + ')', 'runtime', r.platform ? 'platform' : 'config', false, () => this.memberNames(t, true)); return; }
      if (r.config && t.k === 'cm' && this.ctx === 'client' && !this.commonModuleVisible(t.lname)) return;
      // ОбщийМодуль.Процедура() in an expression: the module is compiled with the caller, as its own methods.
      if (r.config && t.k === 'cm' && !r.config.isFunc && !r.config.isAsync && !e.statement && !e.awaited) {
        this.error(c, 'Обращение к процедуре как к функции (' + r.name + ')', 'compile', this.method);
        return;
      }
      if (t.k === 'md' && t.kind === 'менеджер' && /^(найтипореквизиту|findbyattribute)$/.test(c.lname)) this.checkAttributeArg(t, e.args[0]);
      if (r.min != null) {
        const msg = arityError(r.name || c.name, e.args, r.min, r.max);
        if (msg) this.error(e, msg, 'runtime', this.method, r.platform ? 'platform' : 'config');
      }
      return;
    }
    this.checkExpr(c);
  }

  contextMethod(l) {
    const k = this.mod.kind;
    if (k === 'form') {
      const m = unionOf(FORM_TYPES()).m.get(l);
      return m ? { name: m[0], min: m[3], max: m[4], flags: m[2] } : null;
    }
    const t = this.selfType();
    if (t) { const r = this.lookup(t, l, true); return r && r.found ? r : null; }
    if (k === 'manager') { const r = this.platformMember(SC_SINGULAR[this.mod.dir] + 'менеджер', l, true, null); return r; }
    return null;
  }

  // The exported variables of the application modules: global names of the client.
  applicationVars() {
    if (this.index.cache.has('static:appvars')) return this.index.cache.get('static:appvars');
    const out = new Set();
    for (const rel of ['Ext/ManagedApplicationModule.bsl', 'Ext/OrdinaryApplicationModule.bsl']) {
      const mod = this.index.parseFile('', rel, 'client');
      if (mod) for (const v of mod.vars) if (v.exported) out.add(v.lname);
    }
    this.index.cache.set('static:appvars', out);
    return out;
  }

  // An exported method of a global common module, or of the application module.
  globalModuleMethod(l) {
    if (!this.globalModules) {
      this.globalModules = [];
      for (const lname of this.index.commonModuleNames.keys()) {
        const f = this.index.commonModuleFlags(lname);
        if (f && f.global) this.globalModules.push(lname);
      }
    }
    for (const name of this.globalModules) {
      const ex = moduleExports(this.index, 'common', '', name);
      const m = ex && ex.methods.get(l);
      if (m && m.exported) return m;
    }
    if (this.ctx === 'client') {
      for (const rel of ['Ext/ManagedApplicationModule.bsl', 'Ext/OrdinaryApplicationModule.bsl']) {
        const mod = this.index.parseFile('', rel, 'client');
        const m = mod && mod.methods.get(l);
        if (m && m.exported) return m;
      }
    }
    return null;
  }

  // Known value types for fixed form assignments, including primitive return
  // types the member-existence checker deliberately leaves unbound.
  formAssignmentTypes(node) {
    if(node.t==='new')return TYPES.has(node.ltype)?[TYPES.get(node.ltype).key]:null;
    const type=this.typeOf(node);
    if(type?.k==='p')return [type.key];
    if(type?.k==='md'&&MD_TAG[type.dir]){
      const suffix={ссылка:'Ref',объект:'Object',наборзаписей:'RecordSet',менеджерзаписи:'RecordManager'}[type.kind];
      if(suffix)return ['cfg:'+MD_TAG[type.dir]+suffix+'.'+type.name];
    }
    if(node.t==='call'){
      if(node.callee.t==='id')return GLOBAL_METHODS.get(node.callee.lname)?.[5]||null;
      if(node.callee.t==='member'){
        const owner=this.typeOf(node.callee.obj);
        if(owner?.k==='p')return membersOf(TYPES.get(owner.key))?.m.get(node.callee.lname)?.[5]||null;
      }
    }
    return null;
  }

  // The type of an expression, or null when the check does not know it.
  typeOf(e) {
    if (!e) return null;
    switch (e.t) {
      case 'paren': return this.typeOf(e.e);
      case 'new': return this.platform(e.ltype);
      case 'id': {
        const l = e.lname;
        if (this.varTypes.has(l)) return this.varTypes.get(l);
        if (this.locals.has(l) || this.moduleVars.has(l)) return null;
        const own = this.contextType(l);
        if (own !== undefined) return own;
        if (CONFIG_PROPS[l]) return { k: 'cfgcoll', dir: CONFIG_PROPS[l], key: (GLOBAL_PROPS.get(l)?.[3]?.[0] || '').toLowerCase() };
        if (GLOBAL_PROPS.has(l)) {
          const p = GLOBAL_PROPS.get(l);
          const coll = COLLECTIONS[l];
          if (coll && MD_TAG[coll] && SC_SINGULAR[coll]) return { k: 'mgrs', dir: coll };
          if (/^(константы|constants)$/.test(l)) return { k: 'mgrs', dir: 'Constants' };
          if (/^(параметрысеанса|sessionparameters)$/.test(l)) return { k: 'sessionparams' };
          // The metadata tree: Метаданные.Справочники.Имя is checked, the rest of it is not.
          if (/^(метаданные|metadata)$/.test(l)) return { k: 'mdtree' };
          return this.bind(p[3]);
        }
        if (this.index.isCommonModule(l) && this.commonModuleVisible(l) !== false) return { k: 'cm', name: this.index.commonModuleNames.get(l), lname: l };
        // A system enumeration of the syntax helper (its chapter lists the values): ВидДвиженияНакопления.Приход.
        if (SYSTEM_ENUMS.has(l) && TYPES.get(l)?.en && !OPEN_SYSTEM_ENUMS.has(l)) return { k: 'sysenum', key: l };
        return null;
      }
      case 'member': {
        const t = this.typeOf(e.obj);
        if (!t) return null;
        if (t.k === 'sessionparams') return null;
        const r = this.lookup(t, e.lname, false);
        return r && r.found ? r.type || null : null;
      }
      case 'call': {
        if (e.callee.t !== 'member') return null;
        const t = this.typeOf(e.callee.obj);
        if (!t) return null;
        const r = this.lookup(t, e.callee.lname, true);
        return r && r.found ? r.type || null : null;
      }
      case 'index': {
        const t = this.typeOf(e.obj);
        return t && (t.k === 'ts' || t.k === 'fts') ? this.elementType(t) : null;
      }
      default: return null;
    }
  }

  // The type of a name of the module's context; undefined: not one.
  contextType(l) {
    const k = this.mod.kind;
    if (k === 'form') {
      if (this.directive === 'nocontext') return undefined;
      const form = this.form();
      if (/^(элементы|items)$/.test(l)) return form.found ? this.itemsType() : null;
      if (/^(этаформа|thisform|этотобъект|thisobject)$/.test(l)) return form.found ? this.formType() : null;
      const a = form.attributes.get(l);
      if (a) return this.formAttrType(a);
      if (form.attributes.size || unionOf(FORM_TYPES()).p.has(l)) return unionOf(FORM_TYPES()).p.has(l) ? null : undefined;
      return undefined;
    }
    const self = this.selfType();
    if (self) {
      if (/^(этотобъект|thisobject)$/.test(l)) return self;
      const r = this.lookup(self, l, false);
      if (r && r.found) return r.type || null;
    }
    return undefined;
  }

  formAttrType(a) {
    const m = /^cfg:(\w+)\.(.+)$/.exec(a.type || '');
    if (m && OBJ_DIRS[m[1]] && a.main) return { k: 'fdata', dir: OBJ_DIRS[m[1]], name: m[2] };
    if (m && REF_DIRS[m[1]]) return { k: 'md', dir: REF_DIRS[m[1]], name: m[2], kind: 'ссылка' };
    if (!a.type || a.types?.length > 1 || m) return null;
    // A constants form's attribute: its properties are the configuration's constants.
    if (a.type === 'cfg:ConstantsSet') return { k: 'cfgcoll', dir: 'Constants', key: 'константынабор' };
    const typeName = a.type.slice(a.type.indexOf(':') + 1).toLowerCase();
    return this.platform(FORM_XML_PLATFORM_TYPES.get(typeName) || typeName);
  }

  formType() {
    const form = this.form();
    // ЭтаФорма.Х: an attribute the code adds (ИзменитьРеквизиты) is read so; the form's properties are not a closed list.
    // ЭтаФорма.Метод(): the form's own and the module's (the Designer's extended check warns of the rest);
    // a form not found in the dump keeps its methods open.
    const own = (l) => {
      const m = this.localMethods && this.localMethods.get(l);
      if (!m) return undefined;
      const [min, max] = params(m);
      return { found: true, min, max, name: m.name, type: null, config: m };
    };
    return { k: 'union', keys: FORM_TYPES(), openMethods: !form.found, extraMethod: own, openProps: true, extraProp: (l) => (form.attributes.has(l) ? { found: true, type: this.formAttrType(form.attributes.get(l)) } : undefined) };
  }

  // ПриСозданииНаСервере written in the module and assigned to no event: the form opens as if it were not there.
  checkUnassignedHandlers(parsed, form) {
    if (!form.text) return;
    const find = (l) => parsed.map((mod) => mod.methods.get(l)).find(Boolean);
    this.method = null;
    for (const u of unassignedHandlers(form.handlers, find, this.index.source.read('', this.rel))) {
      this.error({ line: u.method.line }, 'Процедура ' + u.method.name + ' не назначена событию формы ' + u.event + ' (Events в Form.xml): при открытии формы она не выполнится', 'runtime', u.method, 'form');
    }
  }

  // The procedures Form.xml names — the form's and its items' event handlers, its commands' actions —
  // exist in the module, on the client, or on the server for an event of the server (…AtServer): else
  // the form fails when it opens or the event comes. Reported at the line 1 of the module, by the
  // handler's name (Form.xml has no lines of the module).
  checkFormHandlers(parsed) {
    const form = this.form();
    this.checkUnassignedHandlers(parsed, form);
    if (!form.handlers.length) return;
    // A module supplied without its text (an empty file beside a form that names handlers) is not checked.
    const text = this.index.source.read('', this.rel);
    if (text != null && !String(text).replace(/^﻿/, '').trim()) return;
    const methods = new Map();
    const commands = new Set();
    for (const mod of parsed) for (const [l, m] of mod.methods) if (!l.includes('#') && !methods.has(l)) methods.set(l, m);
    const line = (from) => (form.text ? form.text.slice(0, from).split('\n').length : 1);
    for (const h of form.handlers) {
      const name = String(h.handler || '').trim();
      if (!name || h.callType) continue;
      // A command's first action is its handler: a second one of the dump is an extension's left behind.
      if (h.command) { if (commands.has(h.command)) continue; commands.add(h.command); }
      const where = h.command ? 'действие команды ' + h.command : (h.owner ? 'событие ' + h.name + ' элемента ' + h.owner : 'событие формы ' + h.name);
      const m = methods.get(name.toLowerCase());
      const node = { line: 1, name };
      this.method = null;
      // A handler of a branch no compilation here reads (#Если МобильныйКлиент) is there all the same.
      if (!m && this.declaredInText(this.rel, name.toLowerCase())) continue;
      if (!m) {
        const e = this.miss(node, 'Не найден обработчик ' + name + ' (' + where + ', Form.xml:' + line(h.from) + ')', 'runtime', 'config', false,
          () => [...methods.values()].map((x) => x.name));
        // validate_object reports it at this line of Form.xml (object-check.mjs).
        if (e) e.formLine = line(h.from);
        continue;
      }
      // A handler may declare fewer parameters than the event has (ПриСозданииНаСервере(), a command's action
      // without Команда): the platform passes what it declares — working configurations have such handlers.
      const server = /AtServer$/.test(h.name || '');
      const d = directiveOf(m);
      // No directive in a form module: the server's.
      const onClient = d === 'client' || d === 'both';
      const onServer = d === 'server' || d === 'nocontext' || d === '';
      if (server ? !onServer : !onClient) {
        this.error({ line: m.line }, 'Обработчик ' + m.name + ' должен быть ' + (server ? '&НаСервере' : '&НаКлиенте') + ' (' + where + ')', 'runtime', m);
      }
    }
  }

  // ---- division by zero ------------------------------------------------

  // A literal 0 divides for certain. A divisor that is a field of data (Строка.Количество, Выборка.Коэффициент,
  // Т["Сумма"]) the code does not test before: one warning a method and divisor, with its lines.
  checkDivisions(method) {
    const mod = this.module;
    const byDivisor = new Map();
    // The fields every structure of the module keeps from zero, once a module.
    if (mod && !this.keptFieldsOf) this.keptFieldsOf = new WeakMap();
    let fields = mod ? this.keptFieldsOf.get(mod) : undefined;
    if (mod && !fields) { fields = keptFields([mod.body, ...[...mod.methods.values()].map((m) => m.body)]); this.keptFieldsOf.set(mod, fields); }
    for (const d of divisions(method.body, fields)) {
      if (d.zero) { const e = this.error(d.node, 'Деление на 0', 'runtime', method, 'config'); if (e && d.inTry) e.guarded = true; continue; }
      const v = d.divisor;
      if (!v || (v.t !== 'member' && v.t !== 'index')) continue;
      let root = v;
      while (root.t === 'member' || root.t === 'index') root = root.obj;
      if (root.t !== 'id') continue;
      const text = mod ? exprText(mod, v) : '';
      if (!text) continue;
      (byDivisor.get(text) || byDivisor.set(text, []).get(text)).push({ line: d.node.line, s: d.node.s, en: d.node.en, inTry: d.inTry });
    }
    for (const [text, nodes] of byDivisor) {
      const lines = [...new Set(nodes.map((n) => n.line))];
      const e = this.error(nodes[0], 'Деление на ' + text + ' без проверки на 0' + (lines.length > 1 ? ' (строки ' + lines.join(', ') + ')' : ''), 'data', method, 'config');
      if (e && nodes.every((n) => n.inTry)) e.guarded = true;
    }
  }

  // ---- query texts -------------------------------------------------------

  // The query texts of the method written as literals (query-check.mjs): the tables and fields of
  // each; the syntax and the parameters of a text that reaches its query whole — the argument of
  // Новый Запрос, assigned to Запрос.Текст once, or a variable assigned once and used only there.
  checkQueries(method) {
    const found = [];
    const up = new Map(); // node -> { parent, key }
    const uses = new Map(); // lname -> [id nodes]
    const assigns = new Map(); // lname -> count of «lname = …»
    const textSets = new Map(); // lname -> count of «lname.Текст = …»
    const textUses = new Map(); // lname -> count of lname.Текст read or assigned
    const bump = (m, l) => m.set(l, (m.get(l) || 0) + 1);
    const strings = []; // the string literals of the method: where a piece of an assembled text is written
    const executes = new Map(); // lname of a query -> its first Выполнить
    const newQueries = new Set(); // lname of «lname = Новый Запрос»: a query of this method
    const needles = []; // what СтрЗаменить replaces in a text: a name there is not the text's own
    const transformed = new Set(); // «Т = Функция(Т)», «З.Текст = Функция(З.Текст)»: the text a function gives runs, not this one
    let managers = false; // МенеджерВременныхТаблиц named in the method: temporary tables may come from another query
    const mentions = (e, l) => { if (!e || typeof e !== 'object') return false; if (Array.isArray(e)) return e.some((x) => mentions(x, l)); if (e.t === 'id' && e.lname === l) return true; return Object.entries(e).some(([k, v]) => k !== 'module' && v && typeof v === 'object' && mentions(v, l)); };
    const holder = (t) => (t.t === 'id' ? t.lname : t.t === 'member' && /^(текст|text)$/.test(t.lname) && t.obj.t === 'id' ? t.obj.lname : null);
    const visit = (n, parent, key, tryDepth) => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) { for (const x of n) visit(x, parent, key, tryDepth); return; }
      up.set(n, { parent, key });
      if (n.t === 'lit' && n.v && n.v.k === 'str') strings.push(n);
      if (n.t === 'try') { visit(n.body, n, 'body', tryDepth + 1); visit(n.except, n, 'except', tryDepth); return; }
      if (n.t === 'lit' || (n.t === 'bin' && n.op === '+')) {
        const q = literalText(n);
        if (q) {
          if (looksLikeQuery(q.text)) found.push({ ...q, node: n, tryDepth });
          // The literals of a sum of literals: pieces an assembled text may hold.
          const leaves = (x) => { if (!x) return; if (x.t === 'bin') { leaves(x.l); leaves(x.r); } else if (x.t === 'paren') leaves(x.e); else if (x !== n) strings.push(x); };
          if (n.t === 'bin' || n.t === 'paren') leaves(n);
          return;
        }
      }
      if ((n.t === 'member' && /^(менеджервременныхтаблиц|temptablesmanager)$/.test(n.lname)) || (n.t === 'new' && /^(менеджервременныхтаблиц|temptablesmanager)$/.test(n.ltype || ''))) managers = true;
      if (n.t === 'id') (uses.get(n.lname) || uses.set(n.lname, []).get(n.lname)).push(n);
      if (n.t === 'call' && n.callee.t === 'member' && n.callee.obj.t === 'id' && EXECUTE.test(n.callee.lname) && !executes.has(n.callee.obj.lname)) executes.set(n.callee.obj.lname, { name: n.callee.obj.name, line: n.line, s: n.s });
      if (n.t === 'assign' && n.target.t === 'id') {
        bump(assigns, n.target.lname);
        if (n.value && n.value.t === 'call' && !/^(стрзаменить|strreplace)$/.test(n.value.callee.lname || '') && n.value.args.some((a) => mentions(a, n.target.lname))) transformed.add(n.target.lname);
        if (n.value && n.value.t === 'new' && /^(запрос|query)$/.test(n.value.ltype)) newQueries.add(n.target.lname);
      }
      if (n.t === 'call') {
        const l = n.callee.t === 'member' ? n.callee.lname : n.callee.t === 'id' ? n.callee.lname : '';
        if (/^(стрзаменить|strreplace)$/.test(l) && n.args[1] && n.args[1].t === 'lit' && n.args[1].v && n.args[1].v.k === 'str') {
          const core = String(n.args[1].v.v).replace(/^[&_\s]+|[_\s]+$/g, '').toLowerCase();
          if (core.length >= 3) needles.push(core);
        }
      }
      if (n.t === 'member' && /^(текст|text)$/.test(n.lname) && n.obj.t === 'id') bump(textUses, n.obj.lname);
      if (n.t === 'assign' && n.target.t === 'member' && /^(текст|text)$/.test(n.target.lname) && n.target.obj.t === 'id' && n.value && n.value.t === 'call'
        && !/^(стрзаменить|strreplace)$/.test(n.value.callee.lname || '') && n.value.args.some((a) => mentions(a, n.target.obj.lname))) transformed.add(n.target.obj.lname);
      if (n.t === 'assign' && n.target.t === 'member' && /^(текст|text)$/.test(n.target.lname) && n.target.obj.t === 'id') bump(textSets, n.target.obj.lname);
      for (const [k, v] of Object.entries(n)) if (k !== 'module' && v && typeof v === 'object') visit(v, n, k, tryDepth);
    };
    visit(method.body, null, '', 0);
    if (!found.length && !executes.size) return;
    const meta = this.queryMeta();
    const whole = new Set();
    // The names a text of the method may lack and still run: those СтрЗаменить puts another name in (the
    // branches the configuration does not take are left by error(), meta-guard.mjs).
    const own = (problems) => problems.filter((p) => !needles.some((x) => p.message.toLowerCase().includes(x)));
    const parentOf = (n) => (up.get(n) || {}).parent || null;
    // The variable a node is assigned to whole (Запрос = Новый Запрос(…)), when assigned once.
    const varOf = (n) => { const p = parentOf(n); return p && p.t === 'assign' && p.value === n && p.target.t === 'id' && assigns.get(p.target.lname) === 1 ? p.target.lname : null; };
    const newQuery = (n) => { const p = parentOf(n); return p && p.t === 'new' && /^(запрос|query)$/.test(p.ltype) && p.args[0] === n ? p : null; };
    const textSet = (n) => { const p = parentOf(n); return p && p.t === 'assign' && p.value === n && p.target.t === 'member' && /^(текст|text)$/.test(p.target.lname) ? p : null; };
    // The query a whole text reaches: { q: its variable or null } or null.
    const reach = (n) => {
      const nq = newQuery(n);
      // The text changed after (Запрос.Текст = СтрЗаменить(Запрос.Текст, "&Условие", …)) is another text.
      if (nq) { const q = varOf(nq); return q && textUses.get(q) ? null : { q }; }
      const ts = textSet(n);
      // Assigned once and never read, or each time whole and never read back (no «З.Текст = З.Текст + …»):
      // each literal is a text the query takes whole.
      if (ts) { const o = ts.target.obj; return o.t === 'id' && textSets.get(o.lname) === textUses.get(o.lname) && !transformed.has(o.lname) ? { q: textSets.get(o.lname) === 1 ? o.lname : null } : null; }
      return null;
    };
    for (const q of found) {
      let where = reach(q.node);
      const v = varOf(q.node);
      if (!where && v) {
        const all = (uses.get(v) || []).filter((u) => { const p = parentOf(u); return !(p && p.t === 'assign' && p.target === u); });
        if (all.length === 1) where = reach(all[0]);
      }
      // A text the query takes whole has its shape checked; a query of this method used only to run
      // has no temporary tables of another one.
      const closed = !!(where && where.q && newQueries.has(where.q) && !managers && this.onlyRuns(where.q, uses.get(where.q) || [], parentOf, assigns));
      const r = checkQuery(q.text, meta, { whole: !!where && !/[%#]/.test(q.text), closed });
      this.tryDepth = q.tryDepth;
      const at = (line, name) => ({ line: q.lit.line + line - 1, name, region: q.node.s });
      if (r.syntax) {
        // The text's own syntax: the same in any base (own).
        if (where && !/[%#]/.test(q.text)) this.error(at(r.syntax.line), 'Ошибка в тексте запроса: ' + r.syntax.message, 'runtime', method, 'config', true);
        continue;
      }
      // The literal's text goes through a function before it runs: what runs is checked assembled.
      const p0 = parentOf(q.node);
      const into = p0 && p0.t === 'assign' && p0.value === q.node ? holder(p0.target) : null;
      if (into && transformed.has(into)) continue;
      for (const p of own(r.problems)) this.miss(at(p.line, p.name), 'Ошибка в тексте запроса: ' + p.message, 'runtime', 'config', false, p.candidates);
      if (where && where.q) whole.add(where.q);
      if (where && where.q && r.params.size && newQueries.has(where.q)) this.checkQueryParams(method, where.q, r.params, uses.get(where.q) || [], parentOf, assigns);
      if (where && where.q && r.balancePeriods.size) this.checkBalancePeriods(method, r.balancePeriods, uses.get(where.q) || [], parentOf, assigns);
    }
    this.tryDepth = 0;
    for (const [q, run] of executes) if (!whole.has(q)) this.checkAssembled(method, run, meta, strings, own);
  }

  // A text the method assembles on its branches (query-assemble.mjs): each text it can get is checked,
  // an error is shown at the literal that writes its piece, with the conditions of the branch when
  // some texts have it and some do not.
  checkAssembled(method, run, meta, strings, own = (x) => x) {
    // A module's runs share a budget of time: the check stays a check of names, not a run of the module.
    if ((this.assembleMs || 0) > this.assembleLimit) return;
    const started = Date.now();
    const texts = assembledTexts(this.index, { rel: this.rel, owner: this.owner, line: run.line, expression: run.name + '.Текст', deadline: started + this.assembleLimit - (this.assembleMs || 0) });
    this.assembleMs = (this.assembleMs || 0) + Date.now() - started;
    if (!texts.length) return;
    const issues = new Map(); // message -> { needle, name, candidates, conditions: [answers] }
    for (const t of texts) {
      if (!looksLikeQuery(t.text) || /[%#]/.test(t.text)) continue;
      const r = checkQuery(t.text, meta);
      const list = r.syntax
        ? [{ message: r.syntax.message, needles: syntaxNeedles(t.text, r.syntax) }]
        : own(r.problems).map((p) => ({ message: p.message, needle: (/"([^"]+)"/.exec(p.message) || [])[1] || '', name: p.name, candidates: p.candidates }));
      for (const x of list) {
        const i = issues.get(x.message) || issues.set(x.message, { ...x, conditions: [] }).get(x.message);
        i.conditions.push(t.conditions);
      }
    }
    for (const [message, i] of issues) {
      // The literal that writes the piece, and its line.
      let line = run.line, region = run.s;
      for (const needle of (i.needles || [i.needle]).map((x) => String(x || '').toLowerCase())) {
        const lit = needle && strings.find((n) => String(n.v.v).toLowerCase().includes(needle));
        if (!lit) continue;
        line = lit.line + String(lit.v.v).slice(0, String(lit.v.v).toLowerCase().indexOf(needle)).split(/\r?\n/).length - 1;
        region = lit.s;
        break;
      }
      const base = 'Ошибка в тексте запроса: ' + message;
      if (this.errors.has(line + '|' + base)) continue;
      // A name a piece writes is wrong on any branch that takes it; a syntax error of some branches only
      // may come of a value the branch leaves unset (ИмяТаблицы of neither case): of the data that leads there.
      const when = i.conditions.length < texts.length ? branchText(i.conditions[0]) : '';
      const kind = when && i.needles ? 'data' : 'runtime';
      const at = { line, name: i.name, region };
      if (i.candidates) this.miss(at, base + when, kind, 'config', false, i.candidates);
      else this.error(at, base + when, kind, method, 'config');
    }
  }

  // The parameters of a query's text left unset when it runs: every use of the query variable is
  // known — its text, УстановитьПараметр by a literal name, Выполнить, МенеджерВременныхТаблиц.
  checkQueryParams(method, q, params, ids, parentOf, assigns) {
    if (assigns.get(q) !== 1) return;
    const set = new Set();
    let run = null;
    for (const id of ids) {
      const p = parentOf(id);
      if (p && p.t === 'assign' && p.target === id) continue;
      if (!p || p.t !== 'member' || p.obj !== id) return;
      const call = parentOf(p);
      const isCall = call && call.t === 'call' && call.callee === p;
      if (/^(текст|text|менеджервременныхтаблиц|tempTablesManager)$/i.test(p.lname) && !isCall) continue;
      if (!isCall) return;
      if (/^(установитьпараметр|setparameter)$/.test(p.lname)) {
        const a = call.args[0];
        if (!a || a.t !== 'lit' || !a.v || a.v.k !== 'str') return;
        set.add(String(a.v.v).trim().toLowerCase());
        continue;
      }
      if (/^(выполнить|execute|выполнитьпакет|executebatch|выполнитьпакетспромежуточнымиданными|executebatchwithintermediatedata)$/.test(p.lname)) { run ||= call; continue; }
      return;
    }
    if (!run) return;
    for (const [l, name] of params) if (!set.has(l)) this.error({ line: run.line, s: run.s, en: run.en }, 'Не задано значение параметра "' + name + '" запроса', 'runtime', method, 'config');
  }

  // The Период of a virtual table Остатки given a date where a boundary is meant: a date excludes its own
  // moment (the balance before it), so КонецДня(Д) loses the movements of 23:59:59, Объект.Дата the
  // document's own and ТекущаяДатаСеанса() those of this second. НачалоДня(Д), a boundary or a moment
  // (Новый Граница, МоментВремени()) and what the code does not tell are left alone.
  checkBalancePeriods(method, periods, ids, parentOf, assigns) {
    const assigned = new Map();
    const collect = (n) => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) { for (const x of n) collect(x); return; }
      if (n.t === 'assign' && n.target.t === 'id') assigned.set(n.target.lname, assigns.get(n.target.lname) === 1 ? n.value : null);
      for (const [k, v] of Object.entries(n)) if (k !== 'module' && v && typeof v === 'object') collect(v);
    };
    collect(method.body);
    const callee = (e) => (e && e.t === 'call' ? (e.callee.t === 'id' ? e.callee.lname : '') : '');
    const date = (e, depth = 0) => {
      if (!e) return null;
      if (e.t === 'paren') return date(e.e, depth);
      if (e.t === 'id' && depth < 2) return date(assigned.get(e.lname), depth + 1);
      const c = callee(e);
      if (/^(конец(минуты|часа|дня|недели|декады|месяца|квартала|полугодия|года)|endof(minute|hour|day|week|tenday|month|quarter|halfyear|year))$/.test(c)) return 'конец периода';
      if (/^(текущаядата|текущаядатасеанса|currentdate|currentsessiondate)$/.test(c)) return 'текущий момент';
      if (e.t === 'member' && /^(дата|date)$/.test(e.lname)) return 'дата документа';
      if (e.t === 'lit' && e.v && e.v.k === 'date') return 'дата';
      return null;
    };
    for (const id of ids) {
      const p = parentOf(id);
      const call = p && p.t === 'member' && p.obj === id ? parentOf(p) : null;
      if (!call || call.t !== 'call' || call.callee !== p || !/^(установитьпараметр|setparameter)$/.test(p.lname)) continue;
      const a = call.args[0];
      if (!a || a.t !== 'lit' || !a.v || a.v.k !== 'str') continue;
      const table = periods.get(String(a.v.v).trim().toLowerCase());
      const what = table && date(call.args[1]);
      if (!what) continue;
      const v = call.args[1];
      const issue = this.error({ line: v.line || call.line, s: v.s ?? call.s, en: v.en ?? call.en },
        'Параметр "' + String(a.v.v).trim() + '" — период виртуальной таблицы ' + table + ' — получает дату (' + what + '): остатки берутся до этого момента, '
        + 'его движения не входят. Нужна граница: Новый Граница(Дата, ВидГраницы.Включая) или МоментВремени()', 'runtime', method, 'config');
      if (issue) issue.advice = true; // the code runs, its result is not what was meant
    }
  }

  // A query variable assigned once and used only to take its text, its parameters and to run: no other
  // code gives it a text, a temporary table or reads it.
  onlyRuns(q, ids, parentOf, assigns) {
    if (assigns.get(q) !== 1) return false;
    for (const id of ids) {
      const p = parentOf(id);
      if (p && p.t === 'assign' && p.target === id) continue;
      if (!p || p.t !== 'member' || p.obj !== id) return false;
      const up = parentOf(p);
      if (/^(текст|text)$/.test(p.lname) && up && up.t === 'assign' && up.target === p) continue;
      if (!(up && up.t === 'call' && up.callee === p)) return false;
      if (!/^(установитьпараметр|setparameter|выполнить|execute|выполнитьпакет|executebatch)$/.test(p.lname)) return false;
    }
    return true;
  }

  // The metadata the query check reads: the objects' names, attributes, tabular sections, registers' fields.
  queryMeta() { return queryMeta(this.index); }

  // ---- names in strings --------------------------------------------------

  // A method named by a string that runs later, when the platform calls it — not found then.
  methodByName(node, name, where, candidates) {
    const l = name.toLowerCase();
    if (this.localMethods.has(l) || this.declaredInText(this.rel, l)) return;
    this.miss({ line: node.line, s: node.s, en: node.en, name }, 'Метод объекта не обнаружен (' + name + ')' + (where ? ' — ' + where : ''), 'runtime', 'config', false, candidates);
  }

  // Новый ОписаниеОповещения("Имя", Модуль): the procedure of this module (ЭтотОбъект, ЭтаФорма)
  // or an export method of the common module named.
  checkNotifyHandler(nameArg, moduleArg) {
    if (!nameArg || nameArg.t !== 'lit' || !nameArg.v || nameArg.v.k !== 'str' || !moduleArg || moduleArg.t !== 'id') return;
    const name = String(nameArg.v.v).trim();
    if (!/^[\p{L}_][\p{L}\d_]*$/u.test(name)) return;
    const l = moduleArg.lname;
    if (/^(этотобъект|thisobject|этаформа|thisform)$/.test(l)) {
      this.methodByName(nameArg, name, 'обработчик оповещения', () => [...this.localMethods.values()].map((m) => m.name));
      return;
    }
    if (this.locals.has(l) || this.moduleVars.has(l) || !this.index.isCommonModule(l)) return;
    const ex = moduleExports(this.index, 'common', '', moduleArg.name);
    if (!ex) return;
    const m = ex.methods.get(name.toLowerCase());
    if (m && m.exported) return;
    if (!m && this.declaredInText('CommonModules/' + moduleArg.name + '/Ext/Module.bsl', name.toLowerCase())) return;
    this.miss({ line: nameArg.line, s: nameArg.s, en: nameArg.en, name }, (m ? 'Метод не экспортный' : 'Метод объекта не обнаружен') + ' (' + name + ') — обработчик оповещения в модуле ' + moduleArg.name,
      'runtime', 'config', false, () => [...ex.methods.values()].filter((x) => x.exported).map((x) => x.name));
  }

  // Strings the platform reads as names: a handler of waiting in a form, Тип("…"), ПредопределенноеЗначение("…").
  checkStringArgs(l, args) {
    const lit = args[0] && args[0].t === 'lit' && args[0].v && args[0].v.k === 'str' ? args[0] : null;
    if (!lit) return;
    const text = String(lit.v.v).trim();
    const at = { line: lit.line, s: lit.s, en: lit.en };
    if (/^(подключитьобработчикожидания|attachidlehandler|отключитьобработчикожидания|detachidlehandler)$/.test(l)) {
      // In a form: its procedure on the client; elsewhere the global modules' exports (not checked).
      if (this.mod.kind === 'form' && /^[\p{L}_][\p{L}\d_]*$/u.test(text) && !this.globalModuleMethod(text.toLowerCase())) this.methodByName(lit, text, 'обработчик ожидания', () => [...this.localMethods.values()].map((m) => m.name));
      return;
    }
    if (l === 'тип' || l === 'type') {
      if (!/^[\p{L}_][\p{L}\d_]*(\.[\p{L}_][\p{L}\d_]*)?$/u.test(text) || /^[A-Za-z_.\d]+$/.test(text)) return;
      const [head, name] = text.split('.');
      const lh = head.toLowerCase();
      if (!name) {
        if (!TYPES.has(lh) && !TYPE_NAMES().has(lh) && !/^(строка|число|дата|булево|неопределено|null|тип|произвольный)$/.test(lh)) this.miss({ ...at, name: text }, 'Тип не определен (' + text + ')', 'runtime', 'platform', false, () => [...TYPES.values()].map((t) => t.n));
        return;
      }
      const dir = Object.keys(SC_SINGULAR).find((d) => MD_KINDS.some((k) => SC_SINGULAR[d] + k === lh));
      if (!dir) { if (!TYPES.has(lh)) this.error({ ...at, name: text }, 'Тип не определен (' + text + ')', 'runtime', this.method, 'platform'); return; }
      const list = this.names.list(dir);
      if (list && !list.has(name.toLowerCase())) this.miss({ ...at, name }, 'Тип не определен (' + text + ')', 'runtime', 'config', false, () => [...list.values()]);
      return;
    }
    if (l === 'предопределенноезначение' || l === 'predefinedvalue') {
      const parts = text.split('.');
      if (parts.length !== 3 || /^[A-Za-z_.\d]+$/.test(text)) return;
      const dir = Object.keys(SC_SINGULAR).find((d) => SC_SINGULAR[d] === parts[0].toLowerCase());
      if (!dir) return;
      const list = this.names.list(dir);
      if (list && !list.has(parts[1].toLowerCase())) { this.miss({ ...at, name: parts[1] }, 'Предопределенное значение не найдено (' + text + ')', 'runtime', 'config', false, () => [...list.values()]); return; }
      if (!list) return;
      const value = parts[2].toLowerCase();
      if (value === 'пустаяссылка' || value === 'emptyref') return;
      const values = dir === 'Enums' ? this.names.enumValues(parts[1]) : this.names.predefined(dir, parts[1]);
      if (values && !values.has(value)) this.miss({ ...at, name: parts[2] }, 'Предопределенное значение не найдено (' + text + ')', 'runtime', 'config', false, () => [...values.values()]);
    }
  }

  // ---- suggestions -------------------------------------------------------

  // The names a member could have had on the type the miss was looked up on (lookupMember's places):
  // the agent's typo or another form of the name, offered so it need not open the syntax helper.
  memberNames(type, isCall) {
    const out = [];
    const plat = (key) => { const x = membersOf(TYPES.get(key)); if (x) for (const v of (isCall ? x.m : x.p).values()) out.push(v[0], v[1]); };
    const names = (map) => { if (map) for (const v of map.values()) out.push(typeof v === 'string' ? v : v && v.name); };
    const exports = (ex, all) => { if (!ex) return; if (isCall) { for (const m of ex.methods.values()) if (all || m.exported) out.push(m.name); } else for (const v of ex.vars.values()) out.push(v.name); };
    const meta = (dir, name) => { const m = this.index.objectMeta(dir, name); if (m) { out.push(...m.attributes.map((a) => a.name), ...m.tabular.map((t) => t.name)); } };
    switch (type.k) {
      case 'p': plat(type.key); break;
      case 'sysenum': if (!isCall) out.push(...sysEnumValues(type.key).values()); break;
      case 'union': {
        const x = unionOf(type.keys);
        for (const v of (isCall ? x.m : x.p).values()) out.push(v[0], v[1]);
        if (type.items && !isCall) for (const [l, it] of this.form().items) out.push(it && it.name || l);
        break;
      }
      case 'mgrs': if (!isCall) names(this.names.list(type.dir)); plat(COLLECTION_RU[type.dir] + 'менеджер'); break;
      case 'md': {
        const { dir, name, kind } = type;
        plat(SC_SINGULAR[dir] + kind);
        const ext = this.index.source && this.index.source.external;
        if (kind === 'объект' && ext && ext.dir === dir && ext.name === name.toLowerCase()) plat(ext.type);
        if (kind === 'менеджер') {
          if (isCall) exports(moduleExports(this.index, 'manager', dir, name));
          else if (dir === 'Enums') names(this.names.enumValues(name));
          else names(this.names.predefined(dir, name));
        } else if (/Registers$/.test(dir) && !isCall) names(this.names.registerFields(dir, name));
        else if (kind === 'объект' || kind === 'ссылка' || kind === 'выборка') {
          if (!isCall) { meta(dir, name); names(this.names.list('CommonAttributes')); }
          if (kind === 'объект') exports(moduleExports(this.index, 'object', dir, name));
        }
        break;
      }
      case 'ts': plat('табличнаячасть'); break;
      case 'tsrow': {
        if (!isCall) {
          const m = this.index.objectMeta(type.dir, type.name);
          const ts = m && m.tabular.find((t) => t.name.toLowerCase() === type.ts);
          if (ts) out.push(...ts.attributes.map((a) => a.name), 'НомерСтроки');
        }
        plat('строкатабличнойчасти');
        break;
      }
      case 'fdata': meta(type.dir, type.name); if (SC_SINGULAR[type.dir]) plat(SC_SINGULAR[type.dir] + 'объект'); plat('данныеформыструктура'); break;
      case 'fts': plat('данныеформыколлекция'); break;
      case 'ftsrow': {
        if (!isCall) {
          const m = this.index.objectMeta(type.dir, type.name);
          const ts = m && m.tabular.find((t) => t.name.toLowerCase() === type.ts);
          if (ts) out.push(...ts.attributes.map((a) => a.name), 'НомерСтроки');
        }
        plat('данныеформыэлементколлекции');
        break;
      }
      case 'mdnames': if (!isCall) names(this.mdNames(type)); break;
      case 'cfgcoll': if (!isCall) names(this.names.list(type.dir)); if (type.key) plat(type.key); break;
      case 'cm': if (isCall) exports(moduleExports(this.index, 'common', '', type.name)); break;
      default:
    }
    return out;
  }

  // The names a bare name could have had here: the method's variables, the module's, the context's
  // (the form's attributes, the object's members), global names; methods for a call.
  bareNames(isCall) {
    const out = [];
    const spelled = (set) => { for (const l of set || []) out.push(this.spelling().get(l) || l); };
    if (isCall) {
      for (const m of this.localMethods.values()) out.push(m.name);
      for (const g of GLOBAL_METHODS.values()) out.push(g[0], g[1]);
    } else {
      spelled(this.locals); spelled(this.moduleVars);
      for (const g of GLOBAL_PROPS.values()) out.push(g[0], g[1]);
      for (const n of (this.names.list('CommonModules') || new Map()).values()) out.push(n);
    }
    if (this.mod.kind === 'form') {
      const form = this.form();
      if (!isCall) for (const [l, a] of form.attributes) out.push(a && a.name || l);
      const x = unionOf(FORM_TYPES());
      for (const v of (isCall ? x.m : x.p).values()) out.push(v[0], v[1]);
    }
    const self = this.selfType();
    if (self) out.push(...this.memberNames(self, isCall));
    return out;
  }

  // The module's identifiers as written: lower -> the first spelling.
  spelling() {
    if (!this.spelled) {
      this.spelled = new Map();
      for (const m of String(this.module.source || '').matchAll(/[\p{L}_][\p{L}\d_]*/gu)) { const l = m[0].toLowerCase(); if (!this.spelled.has(l)) this.spelled.set(l, m[0]); }
    }
    return this.spelled;
  }

  // Элементы of the form: its items by name; a form that adds items in code
  // (Элементы.Добавить with a name not written in it) is not checked.
  itemsType() {
    const form = this.form();
    if (this.itemsOpen === undefined) this.itemsOpen = /(элементы|items)\s*\.\s*(добавить|add|вставить|insert)\s*\(/i.test(this.module.source) || /(элементы|items)\s*\[/i.test(this.module.source);
    return {
      k: 'union', keys: ['всеэлементыформы', 'элементыформы'], openMethods: false, items: true,
      extraProp: (l) => {
        const it = form.items.get(l);
        if (it) {
          const kind = it.type || 'ГруппаФормы';
          const keys = kind === 'ПолеФормы' ? fieldTypes(it.tag) : ITEM_TYPES[kind] ? ITEM_TYPES[kind]() : null;
          return { found: true, type: keys ? { k: 'union', keys, openMethods: false, openProps: false } : null };
        }
        // Unrelated dynamic additions cannot conceal a configuration's item the extension dropped.
        return this.itemsOpen && !form.baseItems.has(l) ? null : { found: false, source: 'form' };
      },
    };
  }
}

function sameType(a, b) {
  return a.k === b.k && a.key === b.key && a.dir === b.dir && a.name === b.name && a.kind === b.kind && a.ts === b.ts;
}

// job: { rel, owner } -> { errors: [...], parseErrors: [...] }.
// openGlobals: the configuration the module runs in is not at hand (an external data processor
// without its base, an extension alone) — a name nobody declares may be the base's common module or
// global method, so it is not reported.
// The metadata the query check reads (query-check.mjs): the objects' names, attributes, tabular sections,
// registers' fields; one of an index.
export function queryMeta(index) {
  const names = index.staticNames ||= new Names(index);
  const read = (dir, name) => ['', ...index.source.extensions].map((o) => index.source.read(o, dir + '/' + name + '.xml'));
  const readAny = (rel) => { for (const o of ['', ...index.source.extensions]) { const t = index.source.read(o, rel); if (t) return t; } return null; };
  const registers = new Map();
  // With no base configuration an external report may call base common modules unknown here.
  const complete = !!index.source.read('', 'Configuration.xml');
  loadCatalog();
  const dcsFunction = complete ? (name) => {
    const l = String(name).toLowerCase();
    if (GLOBAL_METHODS.has(l)) return true;
    for (const moduleName of index.commonModuleNames.keys()) {
      if (!index.commonModuleFlags(moduleName)?.global) continue;
      if (moduleExports(index, 'common', '', moduleName)?.methods.get(l)?.exported) return true;
    }
    return false;
  } : undefined;
  return index.staticQueryMeta ||= {
    core: sdblCore(),
    list: (dir) => names.list(dir),
    object: (dir, name) => index.objectMeta(dir, name),
    extra: (dir, name) => extraFields(read(dir, name), [...(names.list('CommonAttributes') || new Map()).values()]),
    register: (dir, name) => {
      const key = dir + '/' + name;
      if (!registers.has(key)) registers.set(key, registerFields(read(dir, name), (xml) => memberTypes(xml, readAny)));
      return registers.get(key);
    },
    // Values of an enumeration, predefined items of a catalog or chart: lower -> name.
    values: (dir, name) => (dir === "Enums" ? names.enumValues(name) : names.predefined(dir, name)),
    dcsFunction,
    dcsModule: complete ? (name) => index.isCommonModule(String(name).toLowerCase()) : undefined,
  };
}

// The names of the configuration's objects of a kind (Catalogs, Documents, CommonForms …): lower -> name.
export function objectNames(index, dir) {
  return (index.staticNames ||= new Names(index)).list(dir);
}

// spelling: { spell } — also typos in the names the module declares (checkSpelling): spell the host's
// dictionary (identifier-spelling.mjs) or null — the lookalikes alone; absent — not checked.
export function staticCheck(index, { rel, owner = '', openGlobals = false, spelling = null, assembleMs = ASSEMBLE_MS }) {
  loadCatalog();
  const c = new Checker(index, rel, owner);
  c.openGlobals = openGlobals;
  c.typos = spelling;
  c.assembleLimit = assembleMs; // the time the assembled query texts of the module may take
  const found = c.run();
  // The spreadsheet templates the module reads (template-check.mjs).
  const known = new Set(found.map((e) => e.line + '|' + e.message));
  for (const e of templateUsage(index, { rel: c.rel, owner, kind: c.mod, mod: index.parseFile(owner, c.rel, 'server') })) {
    if (!known.has(e.line + '|' + e.message)) found.push(e);
  }
  found.sort((a, b) => a.line - b.line || a.col - b.col);
  const errors = found.map((e) => contextOf(e, index.source || {}, openGlobals));
  return { errors, parseErrors: c.parseErrors };
}

// The words of names right in a configuration: the platform's and the language's (identifier-spelling.mjs)
// and its objects' (Configuration.xml and its extensions'); once an index.
export function configSpellLexicon(index) {
  if (!index.spellLexicon) {
    const names = index.staticNames ||= new Names(index);
    const lex = new SpellLexicon(platformLexicon());
    names.list('Catalogs');
    for (const list of (names.lists || new Map()).values()) for (const n of list.values()) lex.addName(n);
    index.spellLexicon = lex;
  }
  return index.spellLexicon;
}

// The words of names right for a module's spelling check: the platform's and the language's
// (identifier-spelling.mjs), the configuration's objects, and the names around the module — its object's
// attributes, tabular sections, forms, commands; its form's attributes, items and commands: the module
// names them, it does not declare them. The configuration's part once an index.
function spellingLexicon(index, rel, owner) {
  const lex = new SpellLexicon(configSpellLexicon(index));
  const kind = moduleKind(rel);
  const around = [];
  if (kind.dir && kind.name) around.push(kind.dir + '/' + kind.name + '.xml');
  if (kind.kind === 'form') around.push(String(rel).replace(/\\/g, '/').replace(/\/Ext\/Form\/Module\.bsl$/i, '/Ext/Form.xml'));
  for (const r of around) {
    for (const o of new Set([owner, '', ...(index.source.extensions || [])])) {
      const t = index.source.read(o, r);
      if (t) for (const m of t.matchAll(/<Name>([^<]+)<\/Name>|\sname="([^"]+)"/g)) lex.addName(m[1] || m[2]);
    }
  }
  return lex;
}

// The distance of two names: insertions, deletions, substitutions and swaps of neighbours.
function editDistance(a, b, cap) {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2] + 1);
      cur.push(d);
      if (d < best) best = d;
    }
    if (best > cap) return cap + 1;
    prev2 = prev; prev = cur;
  }
  return prev[b.length];
}

// Up to three names close to a miss, nearest first: a typo (a quarter of the letters at most) or one
// name inside the other (Колонк / Колонки, КоличествоСтрок / Количество), in the miss's alphabet.
export function closestNames(miss, names, limit = 3) {
  const l = String(miss).toLowerCase();
  const latin = /^[a-z_\d]+$/.test(l);
  const best = new Map();
  for (const n of names) {
    if (!n) continue;
    const nl = String(n).toLowerCase();
    if (nl === l || best.has(nl) || /^[a-z_\d]+$/.test(nl) !== latin) continue;
    const cap = Math.max(1, Math.floor(Math.max(l.length, nl.length) / 4));
    const short = Math.min(l.length, nl.length), long = Math.max(l.length, nl.length);
    const inside = short >= 4 && short * 2 >= long && (nl.includes(l) || l.includes(nl));
    const d = editDistance(l, nl, inside ? long : cap);
    if (d <= cap || inside) best.set(nl, { name: String(n), d: inside ? Math.min(d, long - short) : d });
  }
  return [...best.values()].sort((a, b) => a.d - b.d || a.name.localeCompare(b.name)).slice(0, limit).map((x) => x.name);
}

// certain: follows from the module and its export alone. Otherwise context names what it depends on:
// 'синтакс-помощник' (the helper has gaps), 'форма' (code may create the item), 'попытка' (a Попытка body
// may fail on purpose), 'база' (an external object or code of no export checked against the base bound
// or given: another base, another answer — but for a bare name the module leaves undefined (own)).
// 'без базы' — a call no one declares, checked with no configuration: a global common module may have it.
// 'опечатка' — a typo in a name (checkSpelling): the module runs as written; basis tells why.
const CONTEXT_ORDER = ['синтакс-помощник', 'форма', 'попытка', 'база', 'без базы', 'данные', 'опечатка'];
function contextOf(e, source, openGlobals) {
  const context = [];
  if (e.kind === 'spelling') context.push('опечатка');
  if (e.source === 'platform') context.push('синтакс-помощник');
  if (e.source === 'form') context.push('форма');
  if (e.guarded) context.push('попытка');
  if (e.kind === 'data') context.push('данные');
  if (e.noBase) context.push('без базы');
  if (e.source === 'config' && !e.own && !openGlobals && (source.external || source.loose)) context.push('база');
  const { own, noBase, ...rest } = e;
  return { ...rest, certain: !context.length, context: CONTEXT_ORDER.filter((x) => context.includes(x)) };
}

export function staticErrorLine(e) {
  return e.path + '(' + e.line + ')' + (e.method ? ' [' + e.method + ']' : '') + ': ' + e.message + (e.kind === 'context' ? ' — недоступно в контексте' : e.kind === 'runtime' ? ' — при выполнении' : '')
    + (e.suggest && e.suggest.length ? '; возможно: ' + e.suggest.join(', ') : '')
    + (e.context && e.context.length ? ' [зависит от контекста: ' + e.context.join(', ') + ']' : '');
}
