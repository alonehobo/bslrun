// A read-only `Метаданные` model over the dump: enough for code that asks an
// object for its full name, name, synonym or presentation, finds an object by
// full name, or compares metadata objects. Values: { k: 'md', path: [...] }
// where path is [] (root), [collection] or [collection, name, ...member].
import { COLLECTIONS, FORM_KINDS } from './config-index.mjs';

const SINGULAR = {};
for (const [ru, dir] of Object.entries(FORM_KINDS)) if (/[а-я]/.test(ru) && !SINGULAR[dir]) SINGULAR[dir] = ru;
const SINGULAR_TITLE = {
  Documents: 'Документ', Catalogs: 'Справочник', InformationRegisters: 'РегистрСведений', AccumulationRegisters: 'РегистрНакопления',
  DataProcessors: 'Обработка', Reports: 'Отчет', Enums: 'Перечисление', ChartsOfCharacteristicTypes: 'ПланВидовХарактеристик',
  ChartsOfAccounts: 'ПланСчетов', DocumentJournals: 'ЖурналДокументов', BusinessProcesses: 'БизнесПроцесс', Tasks: 'Задача',
  ExchangePlans: 'ПланОбмена', Constants: 'Константа', AccountingRegisters: 'РегистрБухгалтерии', CalculationRegisters: 'РегистрРасчета',
  ChartsOfCalculationTypes: 'ПланВидовРасчета', CommonModules: 'ОбщийМодуль', CommonCommands: 'ОбщаяКоманда', CommonForms: 'ОбщаяФорма', Subsystems: 'Подсистема', CommonAttributes: 'ОбщийРеквизит', EventSubscriptions: 'ПодпискаНаСобытие', Languages: 'Язык', DefinedTypes: 'ОпределяемыйТип',
};
const CONFIG_TAGS = { Languages: 'Language', Documents: 'Document', Catalogs: 'Catalog', InformationRegisters: 'InformationRegister', AccumulationRegisters: 'AccumulationRegister', AccountingRegisters: 'AccountingRegister', CalculationRegisters: 'CalculationRegister',
  Enums: 'Enum', DataProcessors: 'DataProcessor', Reports: 'Report', ChartsOfCharacteristicTypes: 'ChartOfCharacteristicTypes', ChartsOfAccounts: 'ChartOfAccounts', ChartsOfCalculationTypes: 'ChartOfCalculationTypes',
  BusinessProcesses: 'BusinessProcess', Tasks: 'Task', ExchangePlans: 'ExchangePlan', Constants: 'Constant', DocumentJournals: 'DocumentJournal', CommonModules: 'CommonModule', EventSubscriptions: 'EventSubscription', DefinedTypes: 'DefinedType' };
// The other kinds of objects: the collection and the kind in a full name, Russian and English -> the folder of the export.
const PLAIN_KINDS = [['Роли', 'Роль', 'Roles', 'Role'], ['ОбщиеМакеты', 'ОбщийМакет', 'CommonTemplates', 'CommonTemplate'], ['ОбщиеКартинки', 'ОбщаяКартинка', 'CommonPictures', 'CommonPicture'],
  ['ГруппыКоманд', 'ГруппаКоманд', 'CommandGroups', 'CommandGroup'], ['ФункциональныеОпции', 'ФункциональнаяОпция', 'FunctionalOptions', 'FunctionalOption'],
  ['ПараметрыФункциональныхОпций', 'ПараметрФункциональныхОпций', 'FunctionalOptionsParameters', 'FunctionalOptionsParameter'], ['ПараметрыСеанса', 'ПараметрСеанса', 'SessionParameters', 'SessionParameter'],
  ['КритерииОтбора', 'КритерийОтбора', 'FilterCriteria', 'FilterCriterion'], ['РегламентныеЗадания', 'РегламентноеЗадание', 'ScheduledJobs', 'ScheduledJob'],
  ['ХранилищаНастроек', 'ХранилищеНастроек', 'SettingsStorages', 'SettingsStorage'], ['ПакетыXDTO', 'ПакетXDTO', 'XDTOPackages', 'XDTOPackage'], ['WebСервисы', 'WebСервис', 'WebServices', 'WebService'],
  ['HTTPСервисы', 'HTTPСервис', 'HTTPServices', 'HTTPService'], ['WSСсылки', 'WSСсылка', 'WSReferences', 'WSReference'], ['ЭлементыСтиля', 'ЭлементСтиля', 'StyleItems', 'StyleItem'], ['Стили', 'Стиль', 'Styles', 'Style'],
  ['НумераторыДокументов', 'НумераторДокументов', 'DocumentNumerators', 'DocumentNumerator'], ['Последовательности', 'Последовательность', 'Sequences', 'Sequence']];
const PLAIN_COLLECTIONS = {}, PLAIN_SINGULAR = { общийреквизит: 'CommonAttributes', commonattribute: 'CommonAttributes', подписканасобытие: 'EventSubscriptions', eventsubscription: 'EventSubscriptions', язык: 'Languages', language: 'Languages',
  подсистема: 'Subsystems', subsystem: 'Subsystems', общиймодуль: 'CommonModules', commonmodule: 'CommonModules', общаяформа: 'CommonForms', commonform: 'CommonForms', общаякоманда: 'CommonCommands', commoncommand: 'CommonCommands',
  определяемыйтип: 'DefinedTypes', definedtype: 'DefinedTypes', константа: 'Constants', constant: 'Constants' };
for (const [many, one, dir, en] of PLAIN_KINDS) { SINGULAR_TITLE[dir] = one; CONFIG_TAGS[dir] = en; PLAIN_COLLECTIONS[many.toLowerCase()] = PLAIN_COLLECTIONS[dir.toLowerCase()] = dir; PLAIN_SINGULAR[one.toLowerCase()] = PLAIN_SINGULAR[en.toLowerCase()] = dir; }
const COLLECTION_TITLE = {
  Documents: 'Документы', Catalogs: 'Справочники', InformationRegisters: 'РегистрыСведений', AccumulationRegisters: 'РегистрыНакопления',
  AccountingRegisters: 'РегистрыБухгалтерии', CalculationRegisters: 'РегистрыРасчета', Enums: 'Перечисления', DataProcessors: 'Обработки',
  Reports: 'Отчеты', ChartsOfCharacteristicTypes: 'ПланыВидовХарактеристик', ChartsOfAccounts: 'ПланыСчетов',
  ChartsOfCalculationTypes: 'ПланыВидовРасчета', BusinessProcesses: 'БизнесПроцессы', Tasks: 'Задачи', ExchangePlans: 'ПланыОбмена',
  Constants: 'Константы', DocumentJournals: 'ЖурналыДокументов', DefinedTypes: 'ОпределяемыеТипы',
};
// A member collection of an object and its singular in a full name:
// Метаданные.Справочники.X.Реквизиты.ИНН is Справочник.X.Реквизит.ИНН.
const MEMBER_SINGULAR = {
  'реквизиты': 'Реквизит', 'attributes': 'Реквизит', 'табличныечасти': 'ТабличнаяЧасть', 'tabularsections': 'ТабличнаяЧасть',
  'формы': 'Форма', 'forms': 'Форма', 'команды': 'Команда', 'commands': 'Команда', 'макеты': 'Макет', 'templates': 'Макет',
  'измерения': 'Измерение', 'dimensions': 'Измерение', 'ресурсы': 'Ресурс', 'resources': 'Ресурс',
  'значенияперечисления': 'ЗначениеПеречисления', 'enumvalues': 'ЗначениеПеречисления',
  'стандартныереквизиты': 'СтандартныйРеквизит', 'standardattributes': 'СтандартныйРеквизит',
};
const MEMBER_PLURAL = new Map([['реквизит', 'Реквизиты'], ['табличнаячасть', 'ТабличныеЧасти'], ['форма', 'Формы'], ['команда', 'Команды'], ['макет', 'Макеты'], ['измерение', 'Измерения'], ['ресурс', 'Ресурсы'], ['значениеперечисления', 'ЗначенияПеречисления'], ['стандартныйреквизит', 'СтандартныеРеквизиты'],
  ['attribute', 'Реквизиты'], ['tabularsection', 'ТабличныеЧасти'], ['form', 'Формы'], ['command', 'Команды'], ['template', 'Макеты'], ['dimension', 'Измерения'], ['resource', 'Ресурсы'], ['enumvalue', 'ЗначенияПеречисления'], ['standardattribute', 'СтандартныеРеквизиты']]);
const canonPath = (path) => path.map((p, i) => ((i === 2 || i === 4) && MEMBER_SINGULAR[String(p).toLowerCase()]) || p);
// Text of a descriptor as written in XML.
const xmlText = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
// The Russian text of a multilingual property (<Synonym>) of the descriptor's own properties, not of its members.
export function ownText(text, tag) {
  const end = text.indexOf('<ChildObjects>');
  const own = end >= 0 ? text.slice(0, end) : text;
  const block = new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>').exec(own);
  const ru = block && /<v8:item>\s*<v8:lang>ru<\/v8:lang>\s*<v8:content>([^<]*)<\/v8:content>/.exec(block[1]);
  return ru ? xmlText(ru[1]) : null;
}
// Results per source: descriptors are read again and again by the code.
const memo = new WeakMap();
function remember(source, key, compute) {
  let m = memo.get(source);
  if (!m) { m = new Map(); memo.set(source, m); }
  if (!m.has(key)) m.set(key, compute());
  return m.get(key);
}

export function mdRoot() { return { k: 'md', path: [] }; }

function dirOf(collection) { return COLLECTIONS[String(collection).toLowerCase()] || null; }

export function mdMember(md, name) {
  if (md.path.length === 0) {
    // Subsystems are nested: [Subsystems, A, Подсистемы, B]; the settings of the metadata (СвойстваОбъектов.X.Y) are enumerations.
    const own = { 'языки': 'Languages', 'languages': 'Languages', 'подпискинасобытия': 'EventSubscriptions', 'eventsubscriptions': 'EventSubscriptions', 'основныероли': 'DefaultRoles', 'defaultroles': 'DefaultRoles', 'подсистемы': 'Subsystems', 'subsystems': 'Subsystems', 'общиереквизиты': 'CommonAttributes', 'commonattributes': 'CommonAttributes', 'свойстваобъектов': 'ObjectProperties', 'objectproperties': 'ObjectProperties' }[String(name).toLowerCase()];
    if (own) return { k: 'md', path: [own] };
    const dir = dirOf(name) || PLAIN_COLLECTIONS[String(name).toLowerCase()];
    return dir ? { k: 'md', path: [dir] } : null;
  }
  if (md.path.length === 1) return { k: 'md', path: [md.path[0], name] };
  return { k: 'md', path: [...md.path, name] };
}

export function mdFullName(md) {
  if (md.path.length < 2) return null;
  const head = (SINGULAR_TITLE[md.path[0]] || md.path[0]) + '.' + md.path[1];
  return md.path.length > 2 ? head + '.' + canonPath(md.path).slice(2).join('.') : head;
}

// "Документ.X" / "Документ.X.Форма.Y" -> md value
export function mdByFullName(fullName) {
  const parts = String(fullName).split('.');
  const dir = FORM_KINDS[(parts[0] || '').toLowerCase()];
  if (!dir || !parts[1]) return null;
  // «Документ.X.ТабличнаяЧасть.Y.Реквизит.Z»: the collections as the tree of metadata names them.
  return { k: 'md', path: [dir, ...parts.slice(1).map((p, i) => (i % 2 && MEMBER_PLURAL.get(p.toLowerCase())) || p)] };
}

/** Состав of a criterion of the configuration and its extensions; null — there is none in the export. */
export function filterCriterionContent(source, name) {
  return remember(source, 'criterion|' + name.toLowerCase(), () => {
    const texts = ['', ...source.extensions].map((o) => source.read(o, 'FilterCriteria/' + name + '.xml')).filter(Boolean);
    if (!texts.length) return null;
    return [...new Set(texts.flatMap((t) => [...((/<Content>([\s\S]*?)<\/Content>/.exec(t) || [])[1] || '').matchAll(/MDObjectRef">\s*([^<\s]+)/g)].map((m) => m[1])))].map((x) => mdByFullName(x)).filter(Boolean);
  });
}

/** НайтиПоТипу over the export: the object a type of the configuration belongs to; null — a type of the platform. */
export function mdOfType(source, name) {
  const at = String(name).indexOf('.');
  if (at < 0) return null;
  const prefix = name.slice(0, at).toLowerCase(), rest = name.slice(at + 1).split('.');
  const kind = Object.keys(FORM_KINDS).filter((k) => prefix.startsWith(k)).sort((a, b) => b.length - a.length)[0];
  if (/^(константаменеджер|constantmanager)$/.test(prefix)) return { k: 'md', path: ['Constants', rest[0]] };
  if (!kind) return null;
  const md = mdByFullName((SINGULAR_TITLE[FORM_KINDS[kind]] || kind) + '.' + rest[0]);
  return md && rest[1] && /^(табличнаячасть|tabularsection)/.test(prefix.slice(kind.length)) ? { k: 'md', path: [...md.path, 'ТабличныеЧасти', rest[1]] } : md;
}

/** НайтиПоПолномуИмени over the export: the object by its name as the configuration writes it; null — no such object,
 *  undefined — of a kind not read here. */
export function mdFindFull(source, fullName) {
  const parts = String(fullName).split('.'), head = parts[0].toLowerCase(), dir = FORM_KINDS[head] || PLAIN_SINGULAR[head];
  if (!dir) return OTHER_MD_KINDS.test(String(fullName)) ? undefined : null;
  if (!parts[1]) return null;
  const nested = dir === 'Subsystems';
  if (parts.length > 2 && !(nested && parts.length % 2 === 0)) return mdByFullName(fullName) || undefined;
  const names = parts.filter((_, i) => i % 2 === 1), rel = nested ? 'Subsystems/' + names.join('/Subsystems/') : dir + '/' + parts[1];
  const text = ['', ...source.extensions].map((o) => source.read(o, rel + '.xml')).find((t) => t != null);
  // Without the configuration's own file the export is a part of one: not known.
  if (text == null) return PLAIN_SINGULAR[head] && source.read('', 'Configuration.xml') == null ? undefined : null;
  const name = /<Name>\s*([^<]+?)\s*<\/Name>/.exec(text);
  names[names.length - 1] = name ? name[1] : names[names.length - 1];
  return { k: 'md', path: [dir, ...names.flatMap((n, i) => (i ? ['Подсистемы', n] : [n]))] };
}

// A full name of an object of a kind not followed here (Подсистема.X, Роль.X): not the same as none.
const OTHER_MD_KINDS = /^(подсистема|роль|общий(модуль|макет|реквизит)|общая(форма|команда|картинка)|группакоманд|функциональнаяопция|параметрфункциональныхопций|определяемыйтип|параметрсеанса|критерийотбора|подписканасобытие|регламентноезадание|хранилищенастроек|пакетxdto|webсервис|httpсервис|wsссылка|элементстиля|стиль|язык|интерфейс|нумератордокументов|последовательность|внешнийисточникданных|сервисинтеграции|бот|цветоваяпалитра|ключаналитики|subsystem|role|common\w+|commandgroup|functionaloptions?\w*|definedtype|sessionparameter|filtercriterion|eventsubscription|scheduledjob|settingsstorage|xdtopackage|webservice|httpservice|wsreference|styleitem|style|language|interface|documentnumerator|sequence|externaldatasource|integrationservice|bot|palettecolor)\../i;
export const mdOtherKind = (fullName) => OTHER_MD_KINDS.test(String(fullName));

function ownProperty(source, md, tag) {
  if (md.path.length !== 2) return null;
  const rel = md.path[0] + '/' + md.path[1] + '.xml';
  return remember(source, tag + '|' + rel.toLowerCase(), () => {
    for (const owner of ['', ...source.extensions]) {
      const text = source.read(owner, rel);
      const v = text ? ownText(text, tag) : null;
      if (v != null) return v;
    }
    return null;
  });
}
const synonym = (source, md) => ownProperty(source, md, 'Synonym');
// A plain property of the object's descriptor (not a multilingual one).
function ownTextRaw(source, md, tag) {
  const rel = md.path[0] + '/' + md.path[1] + '.xml';
  return remember(source, 'raw|' + tag + '|' + rel.toLowerCase(), () => {
    for (const owner of ['', ...source.extensions]) {
      const text = source.read(owner, rel);
      const m = text && new RegExp('<' + tag + '>([^<]*)</' + tag + '>').exec(text.slice(0, Math.max(0, text.indexOf('<ChildObjects>')) || text.length));
      if (m && m[1].trim()) return m[1].trim();
    }
    return null;
  });
}
const objectPresentation = (source, md) => ownProperty(source, md, 'ObjectPresentation');

// What Строка(Тип) gives for a type of a metadata object (checked in 1C): a
// reference type is the object's presentation or its synonym («Валюта», «Ставки
// НДС»); another one is its kind and the synonym («Справочник объект: Валюты»).
// null when the type is not of an object of the configuration.
export function objectTypeTitle(source, name, kindTitle) {
  return remember(source, 'title|' + name, () => objectTypeTitleOf(source, name, kindTitle));
}
function objectTypeTitleOf(source, name, kindTitle) {
  const at = String(name).indexOf('.');
  if (at < 0) return null;
  const prefix = name.slice(0, at), objectName = name.slice(at + 1);
  const kind = Object.keys(FORM_KINDS).filter((k) => prefix.toLowerCase().startsWith(k)).sort((a, b) => b.length - a.length)[0];
  if (!kind && /^Константа/.test(prefix)) return kindTitle(prefix) + ': ' + (synonym(source, { k: 'md', path: ['Constants', objectName] }) || objectName);
  if (!kind) return null;
  const md = { k: 'md', path: [FORM_KINDS[kind], objectName] };
  const syn = synonym(source, md);
  if (prefix.slice(kind.length).toLowerCase() === 'ссылка') return objectPresentation(source, md) || syn || objectName;
  // A tabular section and its row: by the section alone (checked in 1C 8.3.27).
  const part = objectName.indexOf('.');
  if (part > 0) return kindTitle(prefix) + ': ' + ((mdProperty(source, { k: 'md', path: [FORM_KINDS[kind], objectName.slice(0, part), 'ТабличныеЧасти', objectName.slice(part + 1)] }, 'синоним', false) || {}).v || objectName.slice(part + 1));
  return kindTitle(prefix) + ': ' + (syn || objectName);
}

// The synonym of an enumeration value (what a field shows): Перечисления.X.Y.
// Do subscriptions make the presentation of this document (ПолучениеПредставления of its manager)?
export function documentPresentations(source, name) {
  const covered = remember(source, 'presentations', () => {
    const out = new Set();
    for (const owner of ['', ...source.extensions]) {
      const conf = source.read(owner, 'Configuration.xml') || '';
      for (const m of conf.matchAll(/<EventSubscription>([^<]+)<\/EventSubscription>/g)) {
        const text = source.read(owner, 'EventSubscriptions/' + m[1].trim() + '.xml') || '';
        if (!/<Event>PresentationGetProcessing<\/Event>/.test(text)) continue;
        for (const t of text.matchAll(/>cfg:DocumentManager(?:\.([^<]+))?</g)) out.add(t[1] ? t[1].trim().toLowerCase() : '*');
      }
    }
    return out;
  });
  return covered.has('*') || covered.has(String(name).toLowerCase());
}

export function enumValueSynonym(source, enumName, valueName) {
  return remember(source, 'enum|' + String(enumName).toLowerCase() + '|' + String(valueName).toLowerCase(), () => {
    for (const owner of ['', ...source.extensions]) {
      const text = source.read(owner, 'Enums/' + enumName + '.xml');
      if (!text) continue;
      let at = -1;
      for (const m of text.matchAll(/<EnumValue\b[^>]*>\s*<Properties>\s*(?:<ObjectBelonging>[^<]*<\/ObjectBelonging>\s*)?<Name>([^<]*)<\/Name>/g)) {
        if (m[1].trim().toLowerCase() === String(valueName).toLowerCase()) { at = m.index; break; }
      }
      if (at < 0) continue;
      const v = ownText(text.slice(at, text.indexOf('</EnumValue>', at)), 'Synonym');
      return v != null ? v : valueName;
    }
    return null;
  });
}

// The types of a defined type (Метаданные.ОпределяемыеТипы.X.Тип) as a type
// description, over the configuration and its extensions; null when a type
// cannot be named (a type set).
const XML_TYPE = { CatalogRef: 'СправочникСсылка', DocumentRef: 'ДокументСсылка', EnumRef: 'ПеречислениеСсылка',
  ChartOfCharacteristicTypesRef: 'ПланВидовХарактеристикСсылка', ChartOfAccountsRef: 'ПланСчетовСсылка', ChartOfCalculationTypesRef: 'ПланВидовРасчетаСсылка',
  BusinessProcessRef: 'БизнесПроцессСсылка', TaskRef: 'ЗадачаСсылка', ExchangePlanRef: 'ПланОбменаСсылка' };
const XML_OWNER = Object.fromEntries([...Object.entries(XML_TYPE).map(([k, v]) => [k.slice(0, -3), v.slice(0, -6)]), ['InformationRegister', 'РегистрСведений'], ['AccumulationRegister', 'РегистрНакопления'],
  ['AccountingRegister', 'РегистрБухгалтерии'], ['CalculationRegister', 'РегистрРасчета'], ['Constant', 'Константа']]);
// cfg:DocumentObject.X as the code names the type; null: not one of these.
function cfgType(kind, name) {
  if (XML_TYPE[kind]) return XML_TYPE[kind] + '.' + name;
  const m = /^(\w+?)(Object|RecordSet|Manager|ValueManager)$/.exec(kind);
  return m && XML_OWNER[m[1]] ? XML_OWNER[m[1]] + { Object: 'Объект', RecordSet: 'НаборЗаписей', Manager: 'Менеджер', ValueManager: 'МенеджерЗначения' }[m[2]] + '.' + name : null;
}
const XS_TYPE = { 'v8:ValueStorage': 'ХранилищеЗначения', 'v8:UUID': 'УникальныйИдентификатор', 'xs:base64Binary': 'ДвоичныеДанные', 'v8:Type': 'ОписаниеТипов', 'xs:string': 'Строка', 'xs:decimal': 'Число', 'xs:boolean': 'Булево', 'xs:dateTime': 'Дата' };
function definedType(source, name) {
  return remember(source, 'defined|' + String(name).toLowerCase(), () => readDefinedType(source, name));
}
function readDefinedType(source, name) {
  const types = new Set(), widths = [];
  let found = false;
  for (const owner of ['', ...source.extensions]) {
    const text = source.read(owner, 'DefinedTypes/' + name + '.xml');
    if (!text) continue;
    found = true;
    if (/<v8:TypeSet>/.test(text)) return null;
    widths.push(blockWidths(/<Type>([\s\S]*?)<\/Type>/.exec(text)?.[1] || ''));
    for (const m of text.matchAll(/<v8:Type>\s*([^<\s]+)\s*<\/v8:Type>/g)) {
      const x = /^cfg:(\w+)\.(.+)$/.exec(m[1]);
      const t = x ? cfgType(x[1], x[2]) : XS_TYPE[m[1]];
      if (!t) return null;
      types.add(t);
    }
  }
  return found ? { k: 'typedesc', types: [...types], text: [...types].join(', '), ...sameWidths(widths) } : null;
}

// The types of an <Type> block of a descriptor: v8:Type entries and defined
// types (v8:TypeSet cfg:DefinedType.X); null when one cannot be named.
// The qualifiers of an <Type> block; a defined type keeps its own out of sight.
const sameWidths = (all) => { const own = all.filter((w) => w.q), first = own[0]; return !first ? {} : own.every((w) => JSON.stringify(w) === JSON.stringify(first)) ? first : { widthless: true }; };
// The types of the values of a chart of characteristic types (Характеристика.X), with those the extensions add.
function characteristicType(source, name) {
  return remember(source, 'characteristic|' + String(name).toLowerCase(), () => {
    const parts = [];
    for (const owner of ['', ...source.extensions]) {
      const text = source.read(owner, 'ChartsOfCharacteristicTypes/' + name + '.xml');
      if (!text) continue;
      const block = /<Type>([\s\S]*?)<\/Type>/.exec(text.slice(0, Math.max(0, text.indexOf('<ChildObjects>')) || text.length)), own = block && typeBlock(source, block[1]);
      if (own) parts.push(own); else if (block || !owner) return null;
    }
    const types = [...new Set(parts.flatMap((p) => p.types))];
    return types.length ? { k: 'typedesc', types, text: types.join(', '), ...(parts.some((p) => p.widthless) ? { widthless: true } : sameWidths(parts.map((p) => (p.q ? { q: p.q } : {})))) } : null;
  });
}
function blockWidths(block) {
  const value = (tag) => new RegExp('<v8:' + tag + '>([^<]*)</v8:' + tag + '>').exec(block)?.[1];
  const q = {};
  if (/<v8:NumberQualifiers>/.test(block)) q.num = { digits: Number(value('Digits')) || 0, frac: Number(value('FractionDigits')) || 0, nonNegative: value('AllowedSign') === 'Nonnegative' };
  if (/<v8:StringQualifiers>/.test(block)) q.str = { length: Number(value('Length')) || 0, fixed: value('AllowedLength') === 'Fixed' };
  if (/<v8:DateQualifiers>/.test(block)) q.date = value('DateFractions') || 'DateTime';
  return Object.keys(q).length ? { q } : {};
}
const SET_DIRS = { CatalogRef: 'Catalogs', DocumentRef: 'Documents', EnumRef: 'Enums', ChartOfCharacteristicTypesRef: 'ChartsOfCharacteristicTypes', ChartOfAccountsRef: 'ChartsOfAccounts', ChartOfCalculationTypesRef: 'ChartsOfCalculationTypes', BusinessProcessRef: 'BusinessProcesses', TaskRef: 'Tasks', ExchangePlanRef: 'ExchangePlans' };
/** The type description of a block <v8:Type>…; null — a type not known is in it. */
export const typeOfXml = (source, xml) => typeBlock(source, xml);
function typeBlock(source, block) {
  const types = new Set(), widths = [blockWidths(block)];
  let widthless = false;
  for (const m of block.matchAll(/<v8:(Type|TypeSet)>\s*([^<\s]+)\s*<\/v8:\1>/g)) {
    if (m[1] === 'TypeSet') {
      const d = /^cfg:(DefinedType|Characteristic)\.(.+)$/.exec(m[2]);
      const dt = d && (d[1] === 'DefinedType' ? definedType : characteristicType)(source, d[2]);
      // «ДокументСсылка»: every document of the configuration; «ЛюбаяСсылка»: every reference.
      const any = !d && /^cfg:(\w+Ref)$/.exec(m[2]), kinds = any && (/^Any(IB)?Ref$/.test(any[1]) ? Object.keys(XML_TYPE) : XML_TYPE[any[1]] ? [any[1]] : []);
      if (any && kinds.length) { for (const k of kinds) for (const n of metadataNames(source, SET_DIRS[k]) || []) types.add(cfgType(k, n)); continue; }
      if (!dt) return null;
      for (const t of dt.types) types.add(t);
      if (dt.widthless) widthless = true; else if (dt.q) widths.push({ q: dt.q });
      continue;
    }
    const x = /^cfg:(\w+)\.(.+)$/.exec(m[2]);
    const t = x ? cfgType(x[1], x[2]) : XS_TYPE[m[2]];
    if (!t) return null;
    types.add(t);
  }
  return types.size ? { k: 'typedesc', types: [...types], text: [...types].join(', '), ...(widthless ? { widthless } : sameWidths(widths)) } : null;
}

// Метаданные.Документы.X.Реквизиты.Р.Тип (and dimensions, resources): the type
// of the object's own member from its descriptor or an extension's.
const TYPED_MEMBERS = { 'реквизиты': 'Attribute', 'attributes': 'Attribute', 'измерения': 'Dimension', 'dimensions': 'Dimension', 'ресурсы': 'Resource', 'resources': 'Resource' };
function memberType(source, md) {
  if (md.path.length === 4 && isStandard(md.path[2])) {
    const l = String(md.path[3]).toLowerCase(), std = (standardMembers(source, md.path[0], md.path[1]) || []).find(([ru, en]) => ru.toLowerCase() === l || en.toLowerCase() === l);
    if (!std || !std[2]) return null;
    const [types, size] = [std[2], std[3]], q = size ? (types[0] === 'Число' ? { num: { digits: size, frac: 0, nonNegative: std[0] !== 'НомерСтроки' } } : { str: { length: size, fixed: false } }) : null;
    return { k: 'typedesc', types: [...types], text: types.join(', '), ...(q ? { q } : {}) };
  }
  const part = md.path.length === 6 ? String(md.path[3]).toLowerCase() : null, tag = TYPED_MEMBERS[String(md.path[part ? 4 : 2]).toLowerCase()];
  if (!tag) return null;
  return remember(source, 'membertype|' + md.path.join('/').toLowerCase(), () => {
    for (const owner of ['', ...source.extensions]) {
      const text = source.read(owner, md.path[0] + '/' + md.path[1] + '.xml');
      if (!text) continue;
      const at = text.indexOf('<ChildObjects>');
      // The object's own members, not the tabular sections'.
      const own = at < 0 ? '' : part ? (text.slice(at).match(/<TabularSection\b[\s\S]*?<\/TabularSection>/g) || []).filter((t) => (/<Name>\s*([^<]+?)\s*<\/Name>/.exec(t) || [])[1]?.toLowerCase() === part).map((t) => t.slice(t.indexOf('<ChildObjects>'))).join('') : text.slice(at).replace(/<TabularSection\b[\s\S]*?<\/TabularSection>/g, '');
      const re = new RegExp('<' + tag + '\\b[^>]*>\\s*<Properties>\\s*<Name>\\s*([^<]+?)\\s*</Name>([\\s\\S]*?)</' + tag + '>', 'g');
      for (const m of own.matchAll(re)) {
        if (m[1].toLowerCase() !== String(md.path[part ? 5 : 3]).toLowerCase()) continue;
        const type = /<Type>([\s\S]*?)<\/Type>/.exec(m[2]);
        return type ? typeBlock(source, type[1]) : null;
      }
    }
    return null;
  });
}

// Property or method of a metadata value; returns undefined when unknown.
// Subsystems, common attributes, the settings of the metadata, the registers of a document; null: another object.
const MD_SPLIT = { Separate: 'Разделять', DontUse: 'НеИспользовать' };
function mdSpecial(source, md, lname, isCall, name) {
  const [dir] = md.path, n = md.path.length;
  if (dir === 'ObjectProperties') return n === 1 ? { k: 'md', path: [dir, name] } : { k: 'enum', text: md.path[1] + '.' + name };
  if (dir === 'Documents' && n === 2 && !isCall && (lname === 'движения' || lname === 'registerrecords')) return { k: 'md', path: [...md.path, 'Движения'] };
  if (dir !== 'Subsystems' && dir !== 'CommonAttributes') return null;
  if (n % 2) { const found = mdChildFind(source, md, name); return found && found.k === 'md' ? found : undefined; }
  if (isCall) return null;
  const text = source.read('', mdSpecialFile(md)) ?? source.extensions.map((o) => source.read(o, mdSpecialFile(md))).find((x) => x != null);
  if (text == null) return undefined;
  if (lname === 'имя' || lname === 'name') return { k: 'str', v: md.path[n - 1] };
  if (lname === 'синоним' || lname === 'synonym') return { k: 'str', v: ownText(text, 'Synonym') ?? '' };
  if (dir === 'Subsystems') {
    if (lname === 'состав' || lname === 'content') return { k: 'md', path: [...md.path, 'Состав'] };
    if (lname === 'подсистемы' || lname === 'subsystems') return { k: 'md', path: [...md.path, 'Подсистемы'] };
    if (lname === 'включатьвкомандныйинтерфейс' || lname === 'includeincommandinterface') { const m = /<IncludeInCommandInterface>(true|false)</.exec(text); return m ? { k: 'bool', v: m[1] === 'true' } : undefined; }
  } else if (lname === 'разделениеданных' || lname === 'dataseparation') { const m = /<DataSeparation>(\w+)</.exec(text); return m && MD_SPLIT[m[1]] ? { k: 'enum', text: 'РазделениеДанныхОбщегоРеквизита.' + MD_SPLIT[m[1]] } : undefined; }
  return undefined;
}
const mdSpecialFile = (md) => md.path.filter((_, i) => i % 2 || !i).reduce((p, x, i) => (i ? p + (i > 1 ? '/Subsystems/' : '/') + x : x), '') + '.xml';
// Their members: lower-case name -> { name, md }.
function mdSpecialMap(source, md) {
  const [dir] = md.path, moves = dir === 'Documents' && md.path.length === 3 && String(md.path[2]).toLowerCase() === 'движения';
  if (!moves && !((dir === 'Subsystems' || dir === 'CommonAttributes') && md.path.length % 2)) return null;
  return remember(source, 'special|' + md.path.join('/').toLowerCase(), () => {
    const out = new Map(), content = dir === 'Subsystems' && md.path[md.path.length - 1] === 'Состав', file = moves ? 'Documents/' + md.path[1] + '.xml' : md.path.length === 1 ? 'Configuration.xml' : mdSpecialFile({ path: md.path.slice(0, -1) });
    for (const owner of ['', ...source.extensions]) {
      const text = source.read(owner, file) || '';
      // The objects of a subsystem, in the order of its content; one that is no more is written by its identifier.
      if (content) { for (const m of (/<Content>([\s\S]*?)<\/Content>/.exec(text) || ['', ''])[1].matchAll(/>([^<>.\s]+\.[^<>\s]+)</g)) { const found = mdFindFull(source, m[1]) || mdByFullName(m[1]); if (found) out.set(m[1].toLowerCase(), { name: m[1], md: found }); } continue; }
      if (moves) { const list = /<RegisterRecords>([\s\S]*?)<\/RegisterRecords>/.exec(text); for (const m of list ? list[1].matchAll(/>(\w+Register)\.([^<]+)</g) : []) if (!out.has(m[2].toLowerCase())) out.set(m[2].toLowerCase(), { name: m[2], md: { k: 'md', path: [m[1] + 's', m[2]] } }); }
      else for (const m of text.matchAll(dir === 'Subsystems' ? /<Subsystem>([^<]+)<\/Subsystem>/g : /<CommonAttribute>([^<]+)<\/CommonAttribute>/g)) { const x = m[1].trim(); if (!out.has(x.toLowerCase())) out.set(x.toLowerCase(), { name: x, md: { k: 'md', path: [...md.path, x] } }); }
    }
    return out;
  });
}

// The properties of an object and of its members the descriptor holds as they are: lower name -> [tag, values]. A list of names —
// an enumeration of СвойстваОбъектов; checked in 1C 8.3.27.
const MD_LEVELS = { 'ВидРегистра': ['RegisterType', 'ВидРегистраНакопления', { Balance: 'Остатки', Turnovers: 'Обороты' }],
  'ПериодичностьРегистраСведений InformationRegisterPeriodicity': ['InformationRegisterPeriodicity', 'ПериодичностьРегистраСведений', { Nonperiodical: 'Непериодический', Second: 'Секунда', Day: 'День', Month: 'Месяц', Quarter: 'Квартал', Year: 'Год', RecorderPosition: 'ПозицияРегистратора' }],
  'РежимЗаписи WriteMode': ['WriteMode', 'РежимЗаписиРегистра', { Independent: 'Независимый', RecorderSubordinate: 'ПодчинениеРегистратору' }],
  'Проведение Posting': ['Posting', 'Проведение', { Allow: 'Разрешить', Deny: 'Запретить' }],
  'ВидИерархии HierarchyType': ['HierarchyType', 'ВидИерархии', { HierarchyFoldersAndItems: 'ИерархияГруппИЭлементов', HierarchyOfItems: 'ИерархияЭлементов' }],
  'ТипКода CodeType': ['CodeType', 'ТипКодаСправочника', { String: 'Строка', Number: 'Число' }], 'ТипНомера NumberType': ['NumberType', 'ТипНомераДокумента', { String: 'Строка', Number: 'Число' }],
  'ПовторноеИспользованиеВозвращаемыхЗначений ReturnValuesReuse': ['ReturnValuesReuse', 'ПовторноеИспользованиеВозвращаемыхЗначений', { DontUse: 'НеИспользовать', DuringRequest: 'НаВремяВызова', DuringSession: 'НаВремяСеанса' }],
  'ЗаписьДвиженийПриПроведении RegisterRecordsWritingOnPost': ['RegisterRecordsWritingOnPost', 'ЗаписьДвиженийПриПроведении', { WriteModified: 'ЗаписыватьМодифицированные', WriteSelected: 'ЗаписыватьВыбранные' }],
  'УдалениеДвижений RegisterRecordsDeletion': ['RegisterRecordsDeletion', 'УдалениеДвижений', { AutoDelete: 'УдалятьАвтоматически', AutoDeleteOnUnpost: 'УдалятьАвтоматическиПриОтменеПроведения', AutoDeleteOff: 'НеУдалятьАвтоматически' }],
  'РежимУправленияБлокировкойДанных DataLockControlMode': ['DataLockControlMode', 'РежимУправленияБлокировкойДанныхПоУмолчанию', { Automatic: 'Автоматический', Managed: 'Управляемый', AutomaticAndManaged: 'АвтоматическийИУправляемый' }],
  'ДлинаКода CodeLength': ['CodeLength'], 'ДлинаНаименования DescriptionLength': ['DescriptionLength'], 'ДлинаНомера NumberLength': ['NumberLength'], 'КоличествоУровней LevelCount': ['LevelCount'],
  'Иерархический Hierarchical': ['Hierarchical'], 'Автонумерация Autonumbering': ['Autonumbering'], 'КонтрольУникальности CheckUnique': ['CheckUnique'], 'ОграничиватьКоличествоУровней LimitLevelCount': ['LimitLevelCount'],
  'РазрешитьРазделениеИтогов EnableTotalsSplitting': ['EnableTotalsSplitting'], 'Сервер Server': ['Server'], 'Глобальный Global': ['Global'], 'Привилегированный Privileged': ['Privileged'], 'РаспределеннаяИнформационнаяБаза DistributedInfoBase': ['DistributedInfoBase'] };
const MD_MEMBERS = { 'ПроверкаЗаполнения FillChecking': ['FillChecking', '=ПроверкаЗаполнения', { DontCheck: 'НеПроверять', ShowError: 'ВыдаватьОшибку' }],
  'Индексирование Indexing': ['Indexing', 'Индексирование', { DontIndex: 'НеИндексировать', Index: 'Индексировать', IndexWithAdditionalOrder: 'ИндексироватьСДопУпорядочиванием' }],
  'ЗапрещатьНезаполненныеЗначения DenyIncompleteValues': ['DenyIncompleteValues'], 'Ведущее Master': ['Master'], 'ОсновнойОтбор MainFilter': ['MainFilter'], 'ИспользованиеВИтогах UseInTotals': ['UseInTotals'],
  'МногострочныйРежим MultiLine': ['MultiLine'], 'РежимПароля PasswordMode': ['PasswordMode'], 'РасширенноеРедактирование ExtendedEdit': ['ExtendedEdit'], 'Балансовый Balance': ['Balance'] };
/** How 1C titles the types of the settings of the metadata (СвойстваОбъектов.X; checked in 8.3.27). */
export const MD_SETTING_TITLES = { ПериодичностьРегистраСведений: 'Периодичность регистра сведений', РежимЗаписиРегистра: 'Режим записи', ВидРегистраНакопления: 'Вид регистра накопления', ТипКодаСправочника: 'Тип кода',
  ВидИерархии: 'Вид иерархии', ПовторноеИспользованиеВозвращаемыхЗначений: 'Повторное использование возвращаемых значений', РежимСовместимости: 'Режим совместимости', ЗаписьДвиженийПриПроведении: 'Запись движений при проведении',
  УдалениеДвижений: 'Удаление движений', РежимУправленияБлокировкойДанныхПоУмолчанию: 'Режим управления блокировкой данных по умолчанию', ПериодичностьНомераДокумента: 'Периодичность номера' };
const byName = (all) => new Map(Object.entries(all).flatMap(([names, v]) => names.split(' ').map((n) => [n.toLowerCase(), v])));
const MD_LEVEL_OF = byName(MD_LEVELS), MD_MEMBER_OF = byName(MD_MEMBERS);
/** The text of an attribute's <ChoiceParameters> in the descriptor of its object, '' — none. */
export function memberChoice(source, path) {
  const members = mdChildMap(source, { k: 'md', path: path.slice(0, -1) }), member = members && members.get(String(path[path.length - 1]).toLowerCase());
  const m = member && member.text && /<ChoiceParameters>([\s\S]*?)<\/ChoiceParameters>/.exec(member.text);
  return m ? m[1].replace(/<(\/?)app:value\b/g, '<$1Value') : '';
}
function descriptorProperty(source, md, lname) {
  const [tag, kind, values] = (md.path.length === 2 ? MD_LEVEL_OF : MD_MEMBER_OF).get(lname) || [];
  if (!tag) return undefined;
  let raw = null;
  if (md.path.length === 2) raw = ownTextRaw(source, md, tag);
  else {
    const members = mdChildMap(source, { k: 'md', path: md.path.slice(0, -1) }), member = members && members.get(String(md.path[md.path.length - 1]).toLowerCase());
    raw = member && member.text ? new RegExp('<' + tag + '>\\s*([^<]*?)\\s*</' + tag + '>').exec(member.text)?.[1] : null;
  }
  if (!raw) return undefined;
  if (raw === 'true' || raw === 'false') return { k: 'bool', v: raw === 'true' };
  if (/^\d+$/.test(raw)) return { k: 'num', v: Number(raw) };
  return values && values[raw] ? { k: 'enum', text: (kind[0] === '=' ? kind.slice(1) : kind) + '.' + values[raw], title: kind[0] === '=' ? { НеПроверять: 'Не проверять', ВыдаватьОшибку: 'Выдавать ошибку' }[values[raw]] : values[raw] } : undefined;
}

// The names of the objects of a kind by Configuration.xml, then those the extensions add; null: a kind not read so.
export function metadataNames(source, dir) {
  const tag = CONFIG_TAGS[dir];
  if (!tag) return null;
  return remember(source, 'names|' + dir, () => {
    const out = new Map();
    for (const owner of ['', ...source.extensions]) for (const m of (source.read(owner, 'Configuration.xml') || '').matchAll(new RegExp('<' + tag + '>([^<]+)</' + tag + '>', 'g'))) {
      const name = m[1].trim(), l = name.toLowerCase();
      if (!out.has(l)) out.set(l, name);
    }
    return out.size ? [...out.values()] : null;
  });
}

export function mdProperty(source, md, lname, isCall, name = lname) {
  if (!isCall && md.path.length === 2 && md.path[0] === 'Languages' && (lname === 'кодязыка' || lname === 'languagecode')) {
    const code = ownTextRaw(source, md, 'LanguageCode');
    return code ? { k: 'str', v: code } : undefined;
  }
  if ((lname === 'тип' || lname === 'type') && md.path.length === 2 && md.path[0] === 'DefinedTypes') return definedType(source, md.path[1]) || undefined;
  // Метаданные.ПланыВидовХарактеристик.X.Тип, Метаданные.Константы.X.Тип.
  if (!isCall && (lname === 'тип' || lname === 'type') && md.path.length === 2 && md.path[0] === 'ChartsOfCharacteristicTypes') return characteristicType(source, md.path[1]) || undefined;
  if (!isCall && (lname === 'тип' || lname === 'type') && md.path.length === 2 && ( md.path[0] === 'Constants')) {
    const text = ['', ...source.extensions].map((o) => source.read(o, md.path[0] + '/' + md.path[1] + '.xml')).find(Boolean) || '', block = /<Type>([\s\S]*?)<\/Type>/.exec(text.slice(0, Math.max(0, text.indexOf('<ChildObjects>')) || text.length));
    return (block && typeBlock(source, block[1])) || undefined;
  }
  if ((lname === 'тип' || lname === 'type') && (md.path.length === 4 || (md.path.length === 6 && /^(табличныечасти|tabularsections)$/i.test(md.path[2])))) return (!isCall && /^(стандартн|standard)/i.test(md.path[2]) && /^(регистратор|recorder)$/i.test(md.path[3]) && recorderType(source, md.path[0], md.path[1])) || memberType(source, md) || undefined;
  // Метаданные.ОбщиеКоманды.X.ТипПараметраКоманды, of a command of an object too.
  if (!isCall && (lname === 'типпараметракоманды' || lname === 'commandparametertype') && ((md.path.length === 2 && md.path[0] === 'CommonCommands') || (md.path.length === 4 && /^(команды|commands)$/i.test(md.path[2])))) {
    const text = ['', ...source.extensions].map((o) => source.read(o, md.path[0] + '/' + md.path[1] + '.xml')).find(Boolean) || '';
    const own = md.path.length === 2 ? text : (text.match(/<Command uuid="[^"]*">[\s\S]*?<\/Command>/g) || []).find((x) => (/<Name>([^<]+)</.exec(x) || [])[1]?.toLowerCase() === String(md.path[3]).toLowerCase()) || '';
    const block = /<CommandParameterType>([\s\S]*?)<\/CommandParameterType>/.exec(own);
    return (block && typeBlock(source, block[1])) || undefined;
  }
  // Метаданные.КритерииОтбора.X.Тип.
  if (!isCall && (lname === 'тип' || lname === 'type') && md.path.length === 2 && md.path[0] === 'FilterCriteria') {
    const block = /<Type>([\s\S]*?)<\/Type>/.exec(['', ...source.extensions].map((o) => source.read(o, 'FilterCriteria/' + md.path[1] + '.xml')).find(Boolean) || '');
    return (block && typeBlock(source, block[1])) || undefined;
  }
  // Метаданные.ПодпискиНаСобытия.X.Источник: the types of the objects it listens to.
  if (!isCall && (lname === 'источник' || lname === 'source') && md.path.length === 2 && md.path[0] === 'EventSubscriptions') {
    const block = /<Source>[\s\S]*?<\/Source>/.exec(['', ...source.extensions].map((o) => source.read(o, 'EventSubscriptions/' + md.path[1] + '.xml')).find(Boolean) || '');
    return (block && typeBlock(source, block[0])) || undefined;
  }
  // Метаданные.ФункциональныеОпции.X.Хранение: the constant, the resource or the attribute that holds it.
  if (!isCall && (lname === 'хранение' || lname === 'location') && md.path.length === 2 && md.path[0] === 'FunctionalOptions') {
    const at = /<Location>([^<]+)</.exec(['', ...source.extensions].map((o) => source.read(o, 'FunctionalOptions/' + md.path[1] + '.xml')).find(Boolean) || '');
    return (at && mdFindFull(source, at[1].trim())) || undefined;
  }
  // A form or a template of an object keeps its synonym in a descriptor of its own.
  if (!isCall && md.path.length === 4 && /^(формы|forms|макеты|templates)$/i.test(md.path[2]) && /^(синоним|synonym)$/.test(lname)) {
    const rel = md.path[0] + '/' + md.path[1] + (/^(формы|forms)$/i.test(md.path[2]) ? '/Forms/' : '/Templates/') + md.path[3] + '.xml', text = ['', ...source.extensions].map((o) => source.read(o, rel)).find(Boolean);
    if (text) return { k: 'str', v: ownText(text, 'Synonym') ?? '' };
  }
  const special = mdSpecial(source, md, lname, isCall, name);
  if (special !== null) return special;
  // A collection of members (Реквизиты, Измерения...) has no Имя or Синоним of its
  // own: Реквизиты.Имя is the attribute named so.
  if (!isCall && md.path.length >= 3 && CHILD_TAGS[String(md.path[md.path.length - 1]).toLowerCase()]) return mdMember(md, name);
  // The configuration itself: Метаданные.Имя, .Синоним, .Версия from Configuration.xml.
  if (md.path.length === 0) {
    const conf = remember(source, 'configuration', () => source.read('', 'Configuration.xml') || '');
    const tag = { 'имя': 'Name', 'name': 'Name', 'версия': 'Version', 'version': 'Version', 'поставщик': 'Vendor', 'vendor': 'Vendor' }[lname];
    if (tag) { const m = new RegExp('<' + tag + '>([^<]*)</' + tag + '>').exec(conf); return m ? { k: 'str', v: xmlText(m[1]) } : undefined; }
    if (lname === 'режимсовместимости' || lname === 'compatibilitymode') { const m = /<CompatibilityMode>(DontUse|Version\w+)</.exec(conf); return m ? { k: 'enum', text: 'РежимСовместимости.' + (m[1] === 'DontUse' ? 'НеИспользовать' : m[1].replace('Version', 'Версия')) } : undefined; }
    const setting = { использоватьуправляемыеформывобычномприложении: ['UseManagedFormInOrdinaryApplication', Boolean], использоватьобычныеформывуправляемомприложении: ['UseOrdinaryFormInManagedApplication', Boolean],
      основнойрежимзапуска: ['DefaultRunMode', { ManagedApplication: 'РежимЗапускаКлиентскогоПриложения.УправляемоеПриложение', OrdinaryApplication: 'РежимЗапускаКлиентскогоПриложения.ОбычноеПриложение' }],
      режимиспользованиямодальности: ['ModalityUseMode', { Use: 'РежимИспользованияМодальности.Использовать', UseWithWarnings: 'РежимИспользованияМодальности.ИспользоватьСПредупреждениями', DontUse: 'РежимИспользованияМодальности.НеИспользовать' }],
      режимуправленияблокировкойданных: ['DataLockControlMode', { Managed: 'РежимУправленияБлокировкойДанныхПоУмолчанию.Управляемый', Automatic: 'РежимУправленияБлокировкойДанныхПоУмолчанию.Автоматический', AutomaticAndManaged: 'РежимУправленияБлокировкойДанныхПоУмолчанию.АвтоматическийИУправляемый' }] }[lname];
    if (setting) {
      const m = new RegExp('<' + setting[0] + '>([^<]*)</').exec(conf);
      if (!m) return undefined;
      return setting[1] === Boolean ? { k: 'bool', v: m[1] === 'true' } : setting[1][m[1]] ? { k: 'enum', text: setting[1][m[1]] } : undefined;
    }
    if (lname === 'основнойязык' || lname === 'defaultlanguage') { const m = /<DefaultLanguage>Language\.([^<]+)</.exec(conf); return m ? { k: 'md', path: ['Languages', m[1]] } : undefined; }
    if (lname === 'краткаяинформация' || lname === 'briefinformation') { const v = ownText(conf, 'BriefInformation'); return v != null ? { k: 'str', v } : undefined; }
    if (lname === 'вариантвстроенногоязыка' || lname === 'scriptvariant') { const m = /<ScriptVariant>(Russian|English)</.exec(conf); return m ? { k: 'enum', text: 'ВариантВстроенногоЯзыка.' + (m[1] === 'Russian' ? 'Русский' : 'Английский') } : undefined; }
    if (lname === 'синоним' || lname === 'synonym') { const v = ownText(conf, 'Synonym'); return v != null ? { k: 'str', v } : undefined; }
  }
  // The default forms of an object (ОсновнаяФормаОбъекта...): the descriptor's Default*Form.
  const DEFAULT_FORM = { 'основнаяформаобъекта': 'DefaultObjectForm', 'defaultobjectform': 'DefaultObjectForm', 'основнаяформасписка': 'DefaultListForm',
    'defaultlistform': 'DefaultListForm', 'основнаяформавыбора': 'DefaultChoiceForm', 'defaultchoiceform': 'DefaultChoiceForm',
    'основнаяформазаписи': 'DefaultRecordForm', 'defaultrecordform': 'DefaultRecordForm', 'основнаяформа': 'DefaultForm', 'defaultform': 'DefaultForm' };
  if (DEFAULT_FORM[lname] && md.path.length === 2) {
    const text = ownTextRaw(source, md, DEFAULT_FORM[lname]);
    if (!text) return { k: 'undef' };
    const m = /^([A-Za-z]+)\.([^.]+)\.Form\.(.+)$/.exec(text);
    return m ? { k: 'md', path: [md.path[0], m[2], 'Форма', m[3]] } : { k: 'undef' };
  }
  if (!isCall && (lname === 'периодичностьномера' || lname === 'numberperiodicity') && md.path.length === 2) {
    const own = { Nonperiodical: 'Непериодический', Year: 'Год', Quarter: 'Квартал', Month: 'Месяц', Day: 'День', WholeCatalog: null }[ownTextRaw(source, md, 'NumberPeriodicity')];
    if (own) return { k: 'enum', text: (md.path[0] === 'Documents' ? 'ПериодичностьНомераДокумента' : 'ПериодичностьНомераБизнесПроцесса') + '.' + own, title: own };
  }
  if (!isCall && (md.path.length === 2 || md.path.length === 4 || md.path.length === 6)) {
    const own = descriptorProperty(source, md, lname);
    if (own !== undefined) return own;
  }
  switch (lname) {
    case 'полноеимя': case 'fullname': { const e = source.external, own = e && md.path[0] === e.dir && String(md.path[1]).toLowerCase() === e.name, v = own ? mdFullName(md).replace(/^/, 'Внешн' + (e.dir === 'Reports' ? 'ий' : 'яя')) : mdFullName(md); return v ? { k: 'str', v } : undefined; }
    case 'имя': case 'name': return md.path.length ? { k: 'str', v: md.path[md.path.length - 1] } : undefined;
    case 'комментарий': case 'comment': {
      if (isCall || md.path.length !== 2) return undefined;
      const text = ['', ...source.extensions].map((o) => source.read(o, md.path[0] + '/' + md.path[1] + '.xml')).find(Boolean), m = text && /<Comment(?:\/>|>([^<]*)<)/.exec(text);
      return m ? { k: 'str', v: (m[1] || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&') } : undefined;
    }
    case 'представлениесписка': case 'listpresentation': case 'расширенноепредставлениесписка': case 'extendedlistpresentation':
    case 'представлениеобъекта': case 'objectpresentation': case 'расширенноепредставлениеобъекта': case 'extendedobjectpresentation': case 'пояснение': case 'explanation': {
      if (isCall || md.path.length !== 2) return undefined;
      const tag = { 'представлениесписка': 'ListPresentation', 'расширенноепредставлениесписка': 'ExtendedListPresentation', 'представлениеобъекта': 'ObjectPresentation', 'расширенноепредставлениеобъекта': 'ExtendedObjectPresentation', 'пояснение': 'Explanation' };
      const names = Object.values(tag), own = tag[lname] || names.find((t) => t.toLowerCase() === lname);
      const text = ['', ...source.extensions].map((o) => source.read(o, md.path[0] + '/' + md.path[1] + '.xml')).find(Boolean);
      return text && new RegExp('<' + own + '[>/]').test(text) ? { k: 'str', v: ownText(text, own) ?? '' } : undefined;
    }
    case 'синоним': case 'synonym': case 'представление': case 'presentation': {
      if (md.path.length === 4 || md.path.length === 6) {
        const own = memberSynonym(source, md);
        // The presentation of a member without a synonym is its name.
        if (own != null) return { k: 'str', v: own || (lname === 'синоним' || lname === 'synonym' ? '' : md.path[md.path.length - 1]) };
      }
      const v = synonym(source, md);
      return v != null ? { k: 'str', v } : (md.path.length >= 2 ? { k: 'str', v: md.path[md.path.length - 1] } : undefined);
    }
    case 'представлениеобъекта': case 'objectpresentation': {
      const v = objectPresentation(source, md) || synonym(source, md);
      return v != null ? { k: 'str', v } : undefined;
    }
    case 'расширениеконфигурации': case 'configurationextension': {
      // An object of the main configuration belongs to no extension.
      if (!isCall || md.path.length !== 2) return undefined;
      const file = md.path[0] + '/' + md.path[1] + '.xml', own = source.read('', file) == null && source.extensions.find((o) => source.read(o, file) != null);
      if (!own) return { k: 'undef' };
      const text = source.read(own, 'Configuration.xml') || '', name = (/<Name>([^<]+)<\/Name>/.exec(text) || [])[1] || own, props = new Map();
      for (const n of ['имя', 'name']) props.set(n, { k: 'str', v: name });
      for (const n of ['синоним', 'synonym']) props.set(n, { k: 'str', v: ownText(text, 'Synonym') || '' });
      return { k: 'rec', type: 'РасширениеКонфигурации', text: name, exactType: true, shown: name, props, calls: [], items: [], itemConds: [] };
    }
    case 'родитель': case 'parent': return md.path.length > 2 ? { k: 'md', path: md.path.slice(0, 2) } : undefined;
    default: return isCall ? undefined : mdMember(md, name);
  }
}

// СтандартныеРеквизиты.Регистратор.Тип of a register: the documents that name it among their movements.
function recorderType(source, dir, name) {
  if (!/Registers$/.test(dir)) return null;
  const all = remember(source, 'recorders', () => {
    const out = new Map(), seen = new Set();
    for (const owner of ['', ...source.extensions]) for (const m of (source.read(owner, 'Configuration.xml') || '').matchAll(/<Document>([^<]+)<\/Document>/g)) {
      const list = /<RegisterRecords>([\s\S]*?)<\/RegisterRecords>/.exec(source.read(owner, 'Documents/' + m[1] + '.xml') || '');
      for (const r of list ? list[1].matchAll(/>\s*(\w+Register\.[^<\s]+)\s*</g) : []) {
        const key = r[1].toLowerCase();
        if (seen.has(key + '|' + m[1])) continue;
        seen.add(key + '|' + m[1]);
        if (!out.has(key)) out.set(key, []);
        out.get(key).push('ДокументСсылка.' + m[1]);
      }
    }
    return out;
  });
  const types = all.get((dir.slice(0, -1) + '.' + name).toLowerCase());
  return types ? { k: 'typedesc', types, text: types.join(', ') } : null;
}

// Метаданные.Документы.X.Реквизиты.Найти(Имя): the member of the object's own
// collection by its descriptor (and the extensions'), Неопределено when absent;
// undefined when the collection or the descriptor is not known.
const CHILD_TAGS = { 'реквизиты': 'Attribute', 'attributes': 'Attribute', 'табличныечасти': 'TabularSection', 'tabularsections': 'TabularSection',
  'измерения': 'Dimension', 'dimensions': 'Dimension', 'ресурсы': 'Resource', 'resources': 'Resource',
  'формы': 'Form', 'forms': 'Form', 'макеты': 'Template', 'templates': 'Template', 'команды': 'Command', 'commands': 'Command',
  'значенияперечисления': 'EnumValue', 'enumvalues': 'EnumValue' };
// СтандартныеРеквизиты of an object of the configuration in the platform's order (read in 1C 8.3.27): [name, name in the descriptor, types, digits or length].
const STD_REF = { Catalogs: 'СправочникСсылка', Documents: 'ДокументСсылка', Enums: 'ПеречислениеСсылка', ChartsOfCharacteristicTypes: 'ПланВидовХарактеристикСсылка', ChartsOfAccounts: 'ПланСчетовСсылка',
  ChartsOfCalculationTypes: 'ПланВидовРасчетаСсылка', ExchangePlans: 'ПланОбменаСсылка', BusinessProcesses: 'БизнесПроцессСсылка', Tasks: 'ЗадачаСсылка' };
function standardMembers(source, dir, name) {
  return remember(source, 'standard|' + dir + '/' + String(name).toLowerCase(), () => {
    const text = ['', ...source.extensions].map((o) => source.read(o, dir + '/' + name + '.xml')).find(Boolean);
    if (!text) return null;
    const own = text.slice(0, Math.max(0, text.indexOf('<ChildObjects>')) || text.length);
    const prop = (t) => new RegExp('<' + t + '>([^<]*)</' + t + '>').exec(own)?.[1].trim() ?? '', flag = (t) => prop(t) === 'true';
    const self = ['Ссылка', 'Ref', [STD_REF[dir] + '.' + name]], mark = ['ПометкаУдаления', 'DeletionMark', ['Булево']], date = ['Дата', 'Date', ['Дата']];
    const sized = (ru, en, type, length) => [ru, en, [prop(type) === 'Number' ? 'Число' : 'Строка'], Number(prop(length)) || 0];
    const code = Number(prop('CodeLength')) ? [sized('Код', 'Code', 'CodeType', 'CodeLength')] : [], descr = Number(prop('DescriptionLength')) ? [['Наименование', 'Description', ['Строка'], Number(prop('DescriptionLength'))]] : [];
    const number = Number(prop('NumberLength')) ? [sized('Номер', 'Number', 'NumberType', 'NumberLength')] : [], predefined = [['ИмяПредопределенныхДанных', 'PredefinedDataName', ['Строка'], 256], ['Предопределенный', 'Predefined', ['Булево']]];
    const parent = ['Родитель', 'Parent', self[2]], folder = ['ЭтоГруппа', 'IsFolder', ['Булево']], groups = flag('Hierarchical') && prop('HierarchyType') !== 'HierarchyOfItems';
    const records = [['Активность', 'Active', ['Булево']], ['НомерСтроки', 'LineNumber', ['Число'], 9], ['Регистратор', 'Recorder', null], ['Период', 'Period', ['Дата']]];
    switch (dir) {
      case 'AccumulationRegisters': return [...(prop('RegisterType') === 'Balance' ? [['ВидДвижения', 'RecordType', ['ВидДвиженияНакопления']]] : []), ...records];
      case 'InformationRegisters': {
        const timed = !/^(Nonperiodical)?$/.test(prop('InformationRegisterPeriodicity'));
        return prop('WriteMode') === 'RecorderSubordinate' ? records.filter(([n]) => n !== 'Период' || timed) : timed ? [records[3]] : [];
      }
      case 'Documents': return [['Проведен', 'Posted', ['Булево']], self, mark, date, ...number];
      case 'Enums': return [['Порядок', 'Order', ['Число']], self];
      case 'Catalogs': {
        const owners = [...(/<Owners>([\s\S]*?)<\/Owners>/.exec(own)?.[1] || '').matchAll(/>\s*(\w+)\.([^<\s]+)\s*</g)].map((m) => (XML_TYPE[m[1] + 'Ref'] ? XML_TYPE[m[1] + 'Ref'] + '.' + m[2] : null));
        return [...predefined, self, mark, ...(groups ? [folder] : []), ...(owners.length ? [['Владелец', 'Owner', owners.every(Boolean) ? owners : null]] : []), ...(flag('Hierarchical') ? [parent] : []), ...descr, ...code];
      }
      case 'ChartsOfCharacteristicTypes': return [predefined[0], ['ТипЗначения', 'ValueType', ['ОписаниеТипов']], ...descr, ...code, ...(groups ? [folder] : []), ...(flag('Hierarchical') ? [parent] : []), predefined[1], mark, self];
      default: return null;
    }
  });
}
const isStandard = (x) => /^(стандартныереквизиты|standardattributes)$/i.test(String(x));

// The members of the object's own collection in the descriptor's order, then those
// the extensions add: lower-case name -> { name, text }; null when not known.
function mdChildMap(source, md) {
  if (md.path.length === 3 && isStandard(md.path[2])) {
    const all = standardMembers(source, md.path[0], md.path[1]);
    if (!all) return null;
    return remember(source, 'standardmap|' + md.path[0] + '/' + String(md.path[1]).toLowerCase(), () => {
      const text = ['', ...source.extensions].map((o) => source.read(o, md.path[0] + '/' + md.path[1] + '.xml')).find(Boolean) || '', head = text.slice(0, Math.max(0, text.indexOf('<ChildObjects>')) || text.length);
      const block = (en) => (new RegExp('<xr:StandardAttribute name="' + en + '">([\\s\\S]*?)</xr:StandardAttribute>').exec(head)?.[1] || '<Synonym/>').replace(/(<\/?)xr:/g, '$1');
      return new Map(all.map(([ru, en]) => [ru.toLowerCase(), { name: ru, text: block(en) }]));
    });
  }
  if (md.path.length === 5 && CHILD_TAGS[String(md.path[2]).toLowerCase()] === 'TabularSection' && isStandard(md.path[4])) return new Map([['номерстроки', { name: 'НомерСтроки', text: '<Synonym/>' }]]);
  // Метаданные.Документы.X.ТабличныеЧасти.Т.Реквизиты: the columns of one tabular section.
  if (md.path.length === 5 && CHILD_TAGS[String(md.path[2]).toLowerCase()] === 'TabularSection' && CHILD_TAGS[String(md.path[4]).toLowerCase()] === 'Attribute') {
    const section = String(md.path[3]).toLowerCase();
    return remember(source, 'columns|' + md.path[0] + '/' + String(md.path[1]).toLowerCase() + '|' + section, () => {
      let known = false;
      const out = new Map();
      for (const owner of ['', ...source.extensions]) {
        const text = source.read(owner, md.path[0] + '/' + md.path[1] + '.xml') || '';
        for (const m of text.matchAll(/<TabularSection\b[\s\S]*?<\/TabularSection>/g)) {
          if ((/<Name>([^<]+)<\/Name>/.exec(m[0])?.[1] || '').trim().toLowerCase() !== section) continue;
          known = true;
          for (const a of m[0].matchAll(/<Attribute\b[^>]*>\s*<Properties>\s*<Name>([^<]+)<\/Name>([\s\S]*?)<\/Attribute>/g)) {
            const l = a[1].trim().toLowerCase();
            if (!out.has(l)) out.set(l, { name: a[1].trim(), text: a[2] });
          }
        }
      }
      return known ? out : null;
    });
  }
  const tag = md.path.length === 3 && CHILD_TAGS[String(md.path[2]).toLowerCase()];
  if (!tag) return null;
  return remember(source, 'children|' + tag + '|' + md.path[0] + '/' + String(md.path[1]).toLowerCase(), () => {
    let known = false;
    const out = new Map();
    const add = (name, text) => { const l = name.trim().toLowerCase(); if (!out.has(l)) out.set(l, { name: name.trim(), text }); };
    for (const owner of ['', ...source.extensions]) {
      const text = source.read(owner, md.path[0] + '/' + md.path[1] + '.xml');
      if (!text) continue;
      known = true;
      const at = text.indexOf('<ChildObjects>');
      if (at < 0) continue;
      // The object's own members: the tabular sections' attributes are left out.
      const own = text.slice(at).replace(/<TabularSection\b[\s\S]*?<\/TabularSection>/g, (m) => {
        if (tag !== 'TabularSection') return '';
        const end = m.indexOf('<ChildObjects>');
        return end < 0 ? m : m.slice(0, end) + '</TabularSection>';
      });
      if (tag === 'Form' || tag === 'Template') for (const m of own.matchAll(new RegExp('<' + tag + '>([^<]+)</' + tag + '>', 'g'))) add(m[1], '');
      else for (const m of own.matchAll(new RegExp('<' + tag + '\\b[^>]*>\\s*(?:<InternalInfo>[\\s\\S]*?</InternalInfo>\\s*)?<Properties>\\s*<Name>([^<]+)</Name>([\\s\\S]*?)</' + tag + '>', 'g'))) add(m[1], m[2]);
    }
    return known ? out : null;
  });
}

export function mdChildFind(source, md, name) {
  if (typeof name !== 'string') return undefined;
  const special = mdSpecialMap(source, md);
  if (special) return special.get(name.toLowerCase())?.md || { k: 'undef' };
  const members = mdChildMap(source, md);
  if (!members) return undefined;
  return members.has(name.toLowerCase()) ? { k: 'md', path: [...md.path, name] } : { k: 'undef' };
}

// Для Каждого Ресурс Из Метаданные.РегистрыСведений.X.Ресурсы: the members as metadata
// values; null when the collection or the descriptor is not known.
export function mdChildren(source, md) {
  if (md.path.length === 1 && md.path[0] === 'DefaultRoles') {
    const list = /<DefaultRoles>([\s\S]*?)<\/DefaultRoles>/.exec(source.read('', 'Configuration.xml') || '');
    return list ? [...list[1].matchAll(/>\s*Role\.([^<\s]+)\s*</g)].map((m) => ({ k: 'md', path: ['Roles', m[1]] })) : [];
  }
  const special = mdSpecialMap(source, md);
  if (special) return [...special.values()].map((m) => m.md);
  if (md.path.length === 1) { const names = metadataNames(source, md.path[0]); return names && names.map((n) => ({ k: 'md', path: [md.path[0], n] })); }
  const members = mdChildMap(source, md);
  return members && [...members.values()].map((m) => ({ k: 'md', path: [...md.path, m.name] }));
}

// The synonym of an object's own member (an empty one is an empty string); null when not known.
function memberSynonym(source, md) {
  const members = mdChildMap(source, { k: 'md', path: md.path.slice(0, -1) });
  const member = members && members.get(String(md.path[md.path.length - 1]).toLowerCase());
  return member && member.text ? ownText(member.text, 'Synonym') ?? '' : null;
}

export function mdEqual(a, b) {
  return canonPath(a.path).join('.').toLowerCase() === canonPath(b.path).join('.').toLowerCase();
}

export function mdShow(md) {
  if (!md.path.length) return 'Метаданные';
  if (md.path.length === 1) return 'Метаданные.' + (COLLECTION_TITLE[md.path[0]] || md.path[0]);
  return 'Метаданные.' + (COLLECTION_TITLE[md.path[0]] || md.path[0]) + '.' + md.path.slice(1).join('.');
}
