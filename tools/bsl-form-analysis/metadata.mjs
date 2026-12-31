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
  ChartsOfCalculationTypes: 'ПланВидовРасчета', CommonModules: 'ОбщийМодуль', CommonCommands: 'ОбщаяКоманда', CommonForms: 'ОбщаяФорма', Subsystems: 'Подсистема',
};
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
const canonPath = (path) => path.map((p, i) => (i === 2 && MEMBER_SINGULAR[String(p).toLowerCase()]) || p);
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
    const dir = dirOf(name);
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
  return { k: 'md', path: [dir, ...parts.slice(1)] };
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
  const at = String(name).indexOf('.');
  if (at < 0) return null;
  const prefix = name.slice(0, at), objectName = name.slice(at + 1);
  const kind = Object.keys(FORM_KINDS).filter((k) => prefix.toLowerCase().startsWith(k)).sort((a, b) => b.length - a.length)[0];
  if (!kind) return null;
  const md = { k: 'md', path: [FORM_KINDS[kind], objectName] };
  const syn = synonym(source, md);
  if (prefix.slice(kind.length).toLowerCase() === 'ссылка') return objectPresentation(source, md) || syn || objectName;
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
const XS_TYPE = { 'xs:string': 'Строка', 'xs:decimal': 'Число', 'xs:boolean': 'Булево', 'xs:dateTime': 'Дата' };
function definedType(source, name) {
  return remember(source, 'defined|' + String(name).toLowerCase(), () => readDefinedType(source, name));
}
function readDefinedType(source, name) {
  const types = new Set();
  let found = false;
  for (const owner of ['', ...source.extensions]) {
    const text = source.read(owner, 'DefinedTypes/' + name + '.xml');
    if (!text) continue;
    found = true;
    if (/<v8:TypeSet>/.test(text)) return null;
    for (const m of text.matchAll(/<v8:Type>\s*([^<\s]+)\s*<\/v8:Type>/g)) {
      const x = /^cfg:(\w+)\.(.+)$/.exec(m[1]);
      const t = x ? (XML_TYPE[x[1]] ? XML_TYPE[x[1]] + '.' + x[2] : null) : XS_TYPE[m[1]];
      if (!t) return null;
      types.add(t);
    }
  }
  return found ? { k: 'typedesc', types: [...types], text: [...types].join(', ') } : null;
}

// The types of an <Type> block of a descriptor: v8:Type entries and defined
// types (v8:TypeSet cfg:DefinedType.X); null when one cannot be named.
function typeBlock(source, block) {
  const types = new Set();
  for (const m of block.matchAll(/<v8:(Type|TypeSet)>\s*([^<\s]+)\s*<\/v8:\1>/g)) {
    if (m[1] === 'TypeSet') {
      const d = /^cfg:DefinedType\.(.+)$/.exec(m[2]);
      const dt = d && definedType(source, d[1]);
      if (!dt) return null;
      for (const t of dt.types) types.add(t);
      continue;
    }
    const x = /^cfg:(\w+)\.(.+)$/.exec(m[2]);
    const t = x ? (XML_TYPE[x[1]] ? XML_TYPE[x[1]] + '.' + x[2] : null) : XS_TYPE[m[2]];
    if (!t) return null;
    types.add(t);
  }
  return types.size ? { k: 'typedesc', types: [...types], text: [...types].join(', ') } : null;
}

// Метаданные.Документы.X.Реквизиты.Р.Тип (and dimensions, resources): the type
// of the object's own member from its descriptor or an extension's.
const TYPED_MEMBERS = { 'реквизиты': 'Attribute', 'attributes': 'Attribute', 'измерения': 'Dimension', 'dimensions': 'Dimension', 'ресурсы': 'Resource', 'resources': 'Resource' };
function memberType(source, md) {
  const tag = TYPED_MEMBERS[String(md.path[2]).toLowerCase()];
  if (!tag) return null;
  return remember(source, 'membertype|' + md.path.join('/').toLowerCase(), () => {
    for (const owner of ['', ...source.extensions]) {
      const text = source.read(owner, md.path[0] + '/' + md.path[1] + '.xml');
      if (!text) continue;
      const at = text.indexOf('<ChildObjects>');
      // The object's own members, not the tabular sections'.
      const own = at < 0 ? '' : text.slice(at).replace(/<TabularSection\b[\s\S]*?<\/TabularSection>/g, '');
      const re = new RegExp('<' + tag + '\\b[^>]*>\\s*<Properties>\\s*<Name>\\s*([^<]+?)\\s*</Name>([\\s\\S]*?)</' + tag + '>', 'g');
      for (const m of own.matchAll(re)) {
        if (m[1].toLowerCase() !== String(md.path[3]).toLowerCase()) continue;
        const type = /<Type>([\s\S]*?)<\/Type>/.exec(m[2]);
        return type ? typeBlock(source, type[1]) : null;
      }
    }
    return null;
  });
}

// Property or method of a metadata value; returns undefined when unknown.
export function mdProperty(source, md, lname, isCall, name = lname) {
  if ((lname === 'тип' || lname === 'type') && md.path.length === 2 && md.path[0] === 'DefinedTypes') return definedType(source, md.path[1]) || undefined;
  if ((lname === 'тип' || lname === 'type') && md.path.length === 4) return memberType(source, md) || undefined;
  // A collection of members (Реквизиты, Измерения...) has no Имя or Синоним of its
  // own: Реквизиты.Имя is the attribute named so.
  if (!isCall && md.path.length >= 3 && CHILD_TAGS[String(md.path[md.path.length - 1]).toLowerCase()]) return mdMember(md, name);
  // The configuration itself: Метаданные.Имя, .Синоним, .Версия from Configuration.xml.
  if (md.path.length === 0) {
    const conf = remember(source, 'configuration', () => source.read('', 'Configuration.xml') || '');
    const tag = { 'имя': 'Name', 'name': 'Name', 'версия': 'Version', 'version': 'Version', 'поставщик': 'Vendor', 'vendor': 'Vendor' }[lname];
    if (tag) { const m = new RegExp('<' + tag + '>([^<]*)</' + tag + '>').exec(conf); return m ? { k: 'str', v: xmlText(m[1]) } : undefined; }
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
  switch (lname) {
    case 'полноеимя': case 'fullname': { const v = mdFullName(md); return v ? { k: 'str', v } : undefined; }
    case 'имя': case 'name': return md.path.length ? { k: 'str', v: md.path[md.path.length - 1] } : undefined;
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
    case 'родитель': case 'parent': return md.path.length > 2 ? { k: 'md', path: md.path.slice(0, 2) } : undefined;
    default: return isCall ? undefined : mdMember(md, name);
  }
}

// Метаданные.Документы.X.Реквизиты.Найти(Имя): the member of the object's own
// collection by its descriptor (and the extensions'), Неопределено when absent;
// undefined when the collection or the descriptor is not known.
const CHILD_TAGS = { 'реквизиты': 'Attribute', 'attributes': 'Attribute', 'табличныечасти': 'TabularSection', 'tabularsections': 'TabularSection',
  'измерения': 'Dimension', 'dimensions': 'Dimension', 'ресурсы': 'Resource', 'resources': 'Resource',
  'формы': 'Form', 'forms': 'Form', 'макеты': 'Template', 'templates': 'Template', 'команды': 'Command', 'commands': 'Command',
  'значенияперечисления': 'EnumValue', 'enumvalues': 'EnumValue' };
// The members of the object's own collection in the descriptor's order, then those
// the extensions add: lower-case name -> { name, text }; null when not known.
function mdChildMap(source, md) {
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
      else for (const m of own.matchAll(new RegExp('<' + tag + '\\b[^>]*>\\s*<Properties>\\s*<Name>([^<]+)</Name>([\\s\\S]*?)</' + tag + '>', 'g'))) add(m[1], m[2]);
    }
    return known ? out : null;
  });
}

export function mdChildFind(source, md, name) {
  if (typeof name !== 'string') return undefined;
  const members = mdChildMap(source, md);
  if (!members) return undefined;
  return members.has(name.toLowerCase()) ? { k: 'md', path: [...md.path, name] } : { k: 'undef' };
}

// Для Каждого Ресурс Из Метаданные.РегистрыСведений.X.Ресурсы: the members as metadata
// values; null when the collection or the descriptor is not known.
export function mdChildren(source, md) {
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
