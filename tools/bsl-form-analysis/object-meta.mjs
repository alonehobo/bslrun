// The data shape of a metadata object from its dump descriptor
// (Documents/X.xml, Catalogs/X.xml, DataProcessors/X.xml ...): attributes with
// their value types and synonyms, tabular sections with their columns. The
// interactive preview models a new object from it (each attribute empty of its
// type) and the data set template lists it.
//   { kind, name, synonym, attributes: [{ name, synonym, types: ['xs:boolean', 'cfg:CatalogRef.X', ...] }],
//     tabular: [{ name, synonym, attributes: [...] }] }

// Standard attributes of an object kind, from the descriptor's properties: a
// code and a description only when their length is not zero, Родитель of a
// hierarchical one, ЭтоГруппа with folders, Владелец of a subordinate catalog
// (typed by its owners). Before the own attributes: the ones forms show;
// after them: ПометкаУдаления and Ссылка.
const SELF_REF = {
  Catalogs: 'CatalogRef', Documents: 'DocumentRef', ChartsOfCharacteristicTypes: 'ChartOfCharacteristicTypesRef',
  ChartsOfAccounts: 'ChartOfAccountsRef', ChartsOfCalculationTypes: 'ChartOfCalculationTypesRef', ExchangePlans: 'ExchangePlanRef',
  BusinessProcesses: 'BusinessProcessRef', Tasks: 'TaskRef',
};
const OWNER_REF = { Catalog: 'CatalogRef', ExchangePlan: 'ExchangePlanRef', ChartOfCharacteristicTypes: 'ChartOfCharacteristicTypesRef', ChartOfAccounts: 'ChartOfAccountsRef' };

function propOf(text, name) {
  const m = new RegExp('<' + name + '>([^<]*)</' + name + '>').exec(text);
  return m ? m[1].trim() : null;
}

function standardAttributes(text, kind) {
  const self = SELF_REF[kind];
  if (!self) return { head: [], tail: [] };
  const ref = 'cfg:' + self + '.' + nameOf(text);
  const head = [];
  const add = (name, type, quals) => head.push([name, Array.isArray(type) ? type : [type], quals]);
  // A code or a number: a string of its length, or a number of its digits.
  const sized = (name, typeProp, lengthProp) => {
    const length = Number(propOf(text, lengthProp)) || 0;
    if (propOf(text, typeProp) === 'Number') add(name, 'xs:decimal', length ? { num: { digits: length, frac: 0, nonNegative: true } } : null);
    else add(name, 'xs:string', length ? { str: { length, fixed: false } } : null);
  };
  const coded = ['Catalogs', 'ChartsOfCharacteristicTypes', 'ChartsOfAccounts', 'ChartsOfCalculationTypes', 'ExchangePlans'].includes(kind);
  if (coded) {
    const descr = propOf(text, 'DescriptionLength');
    if (descr !== '0') add('Наименование', 'xs:string', Number(descr) ? { str: { length: Number(descr), fixed: false } } : null);
    if (propOf(text, 'CodeLength') !== '0') sized('Код', 'CodeType', 'CodeLength');
  }
  if (kind === 'Documents' || kind === 'BusinessProcesses' || kind === 'Tasks') { sized('Номер', 'NumberType', 'NumberLength'); add('Дата', 'xs:dateTime'); }
  if (kind === 'Documents') add('Проведен', 'xs:boolean');
  if (kind === 'Tasks') { add('Наименование', 'xs:string'); add('Выполнена', 'xs:boolean'); }
  if (kind === 'BusinessProcesses') { add('Стартован', 'xs:boolean'); add('Завершен', 'xs:boolean'); }
  if (kind === 'Catalogs') {
    const owners = /<Owners>([\s\S]*?)<\/Owners>/.exec(text);
    const types = owners ? [...owners[1].matchAll(/>(\w+)\.([^<]+)</g)].filter((m) => OWNER_REF[m[1]]).map((m) => 'cfg:' + OWNER_REF[m[1]] + '.' + m[2]) : [];
    if (types.length) add('Владелец', types);
  }
  const hierarchical = kind === 'ChartsOfAccounts' || propOf(text, 'Hierarchical') === 'true';
  if (hierarchical && (coded || kind === 'Catalogs')) add('Родитель', ref);
  if (hierarchical && (kind === 'Catalogs' || kind === 'ChartsOfCharacteristicTypes') && propOf(text, 'HierarchyType') !== 'HierarchyOfItems') add('ЭтоГруппа', 'xs:boolean');
  if (kind === 'ExchangePlans') add('ЭтотУзел', 'xs:boolean');
  return { head, tail: [['ПометкаУдаления', ['xs:boolean']], ['Ссылка', [ref]]] };
}

// The dimensions, resources and attributes of a register: [{ name, types, resource }].
export function registerFieldsOf(text) {
  const out = [];
  for (const m of String(text || '').matchAll(/<(Dimension|Resource|Attribute) uuid="[^"]*">([\s\S]*?)<\/\1>/g)) {
    const name = nameOf(m[2]);
    const quals = qualifiersOf(m[2]);
    if (name) out.push({ name, types: typesOf(m[2]), ...(quals ? { quals } : {}), resource: m[1] === 'Resource', dimension: m[1] === 'Dimension', ...(/<Balance>\s*false/.test(m[2]) ? { sides: true } : {}) });
  }
  return out;
}

// The block's own synonym: not the first one of its members when its own is empty (<Synonym/>).
function synonymOf(text) {
  const end = text.indexOf('<ChildObjects>');
  const own = end >= 0 ? text.slice(0, end) : text;
  const m = /<Synonym>\s*<v8:item>\s*<v8:lang>ru<\/v8:lang>\s*<v8:content>([^<]*)<\/v8:content>/.exec(own);
  return m ? m[1] : '';
}

// The direct <Name> of a block's Properties.
function nameOf(text) {
  const m = /<Properties>\s*(?:<ObjectBelonging>[^<]*<\/ObjectBelonging>\s*)?<Name>([^<]+)<\/Name>/.exec(text);
  return m ? m[1] : '';
}

function typesOf(text) {
  const t = /<Type>([\s\S]*?)<\/Type>/.exec(text);
  // v8:TypeSet: a defined type (cfg:DefinedType.X), resolved by resolveTypes.
  return t ? [...t[1].matchAll(/<v8:Type(?:Set)?>([^<]+)<\/v8:Type(?:Set)?>/g)].map((m) => m[1].trim()) : [];
}

// The qualifiers of a value type (its <Type> block): { str: { length, fixed },
// num: { digits, frac, nonNegative }, date: 'Date' | 'Time' | 'DateTime' }, the
// parts the block has; null without any.
export function qualifiersOf(text) {
  const t = /<Type>([\s\S]*?)<\/Type>/.exec(String(text || ''));
  if (!t) return null;
  const q = {};
  const s = /<v8:StringQualifiers>\s*<v8:Length>(\d+)<\/v8:Length>\s*<v8:AllowedLength>(\w+)</.exec(t[1]);
  if (s) q.str = { length: Number(s[1]), fixed: s[2] === 'Fixed' };
  const n = /<v8:NumberQualifiers>\s*<v8:Digits>(\d+)<\/v8:Digits>\s*<v8:FractionDigits>(\d+)<\/v8:FractionDigits>\s*<v8:AllowedSign>(\w+)</.exec(t[1]);
  if (n) q.num = { digits: Number(n[1]), frac: Number(n[2]), nonNegative: n[3] === 'Nonnegative' };
  const d = /<v8:DateFractions>(\w+)</.exec(t[1]);
  if (d) q.date = d[1];
  return Object.keys(q).length ? q : null;
}

function attributesOf(text) {
  const out = [];
  for (const m of text.matchAll(/<Attribute uuid="[^"]*">([\s\S]*?)<\/Attribute>/g)) {
    const name = nameOf(m[1]);
    if (name) {
      const a = { name, synonym: synonymOf(m[1]), types: typesOf(m[1]) };
      const quals = qualifiersOf(m[1]);
      if (quals) a.quals = quals;
      const fill = fillValueOf(m[1]);
      if (fill !== undefined) a.fill = fill;
      out.push(a);
    }
  }
  return out;
}

// FillValue of an attribute as a data set writes values: a new object starts
// with it. Empty references and nil give nothing (the empty value of the type).
const DESIGN_REF = { Enum: 'Перечисления', Catalog: 'Справочники', Document: 'Документы', ChartOfCharacteristicTypes: 'ПланыВидовХарактеристик',
  ChartOfAccounts: 'ПланыСчетов', ChartOfCalculationTypes: 'ПланыВидовРасчета' };
function fillValueOf(text) {
  const m = /<FillValue xsi:type="([^"]+)"(?:\s*\/>|>([^<]*)<\/FillValue>)/.exec(text);
  if (!m) return undefined;
  const [, type, raw = ''] = m;
  if (type === 'xs:boolean') return raw.trim() === 'true';
  if (type === 'xs:decimal') { const n = Number(raw); return Number.isFinite(n) && n !== 0 ? n : undefined; }
  if (type === 'xs:string') return raw ? raw : undefined;
  if (type === 'xr:DesignTimeRef') {
    const r = /^(\w+)\.([^.]+)\.(?:EnumValue\.)?(.+)$/.exec(raw.trim());
    if (!r || /^EmptyRef$/i.test(r[3]) || !DESIGN_REF[r[1]]) return undefined;
    return DESIGN_REF[r[1]] + '.' + r[2] + '.' + r[3];
  }
  return undefined;
}

export function parseObjectMeta(text, kind = '') {
  if (!text) return null;
  const tabular = [];
  // Tabular sections first: their columns are Attribute blocks too.
  const own = text.replace(/<TabularSection uuid="[^"]*">([\s\S]*?)<\/TabularSection>/g, (_, body) => {
    tabular.push({ name: nameOf(body), synonym: synonymOf(body), attributes: attributesOf(body) });
    return '';
  });
  const std = standardAttributes(own, kind);
  const standard = ([name, types, quals]) => ({ name, synonym: '', types, standard: true, ...(quals ? { quals } : {}) });
  const attributes = std.head.map(standard);
  for (const a of attributesOf(own)) if (!attributes.some((x) => x.name === a.name)) attributes.push(a);
  for (const s of std.tail) if (!attributes.some((x) => x.name === s[0])) attributes.push(standard(s));
  return { kind, name: nameOf(text), synonym: synonymOf(text), attributes, tabular };
}

// Common attributes (CommonAttributes/X.xml): the names the configuration
// lists, and each one's use by object. A separator of data areas is no
// attribute the code or a form works with.
export function commonAttributeNames(configurationText) {
  return configurationText ? [...configurationText.matchAll(/<CommonAttribute>([^<]+)<\/CommonAttribute>/g)].map((m) => m[1].trim()) : [];
}

export function parseCommonAttribute(text) {
  if (!text) return null;
  const content = new Map();
  for (const m of text.matchAll(/<xr:Item>\s*<xr:Metadata>([^<]+)<\/xr:Metadata>\s*<xr:Use>([^<]+)<\/xr:Use>/g)) content.set(m[1].trim(), m[2].trim());
  return { name: nameOf(text), synonym: synonymOf(text), types: typesOf(text), autoUse: propOf(text, 'AutoUse'), separation: propOf(text, 'DataSeparation'), together: propOf(text, 'SeparatedDataUse') === 'IndependentlyAndSimultaneously', content };
}

export const MD_SINGULAR = {
  Catalogs: 'Catalog', Documents: 'Document', ChartsOfCharacteristicTypes: 'ChartOfCharacteristicTypes', ChartsOfAccounts: 'ChartOfAccounts',
  ChartsOfCalculationTypes: 'ChartOfCalculationTypes', ExchangePlans: 'ExchangePlan', BusinessProcesses: 'BusinessProcess', Tasks: 'Task',
};

// Runtime type name for a single declared metadata type; null when unresolved.
export function metadataRuntimeTypeName(type) {
  const primitive = { 'xs:boolean': 'Булево', 'xs:decimal': 'Число', 'xs:string': 'Строка', 'xs:dateTime': 'Дата' };
  if (primitive[type]) return primitive[type];
  const kinds = { CatalogRef: 'СправочникСсылка', DocumentRef: 'ДокументСсылка', EnumRef: 'ПеречислениеСсылка', DocumentObject: 'ДокументОбъект', CatalogObject: 'СправочникОбъект', ChartOfCharacteristicTypesRef: 'ПланВидовХарактеристикСсылка', ChartOfAccountsRef: 'ПланСчетовСсылка', ChartOfCalculationTypesRef: 'ПланВидовРасчетаСсылка', BusinessProcessRef: 'БизнесПроцессСсылка', TaskRef: 'ЗадачаСсылка', ExchangePlanRef: 'ПланОбменаСсылка' };
  const m = /^cfg:([^.]+)\.(.+)$/.exec(type || '');
  return m && kinds[m[1]] ? kinds[m[1]] + '.' + m[2] : null;
}

/** Whether the data of the object have the common attribute; a separator: only for the tables of a register (records = true) and only one used along with the data of all areas. */
export function commonApplies(c, md, records = false) {
  if (!c || !c.name || (c.separation === 'Separate' && !(records && c.together))) return false;
  const use = c.content.get(md) || 'Auto';
  return use === 'Use' || (use === 'Auto' && c.autoUse === 'Use');
}

// An added attribute goes before the standard tail (ПометкаУдаления, Ссылка).
function insertAttribute(meta, a) {
  if (meta.attributes.some((x) => x.name === a.name)) return;
  const tail = meta.attributes.findIndex((x) => x.standard && x.name === 'ПометкаУдаления');
  if (tail < 0) meta.attributes.push(a); else meta.attributes.splice(tail, 0, a);
}

// One object over the descriptors of the configuration and the extensions
// (texts in that order, null where absent): the extensions add attributes and
// tabular columns; the common attributes used by the object join them;
// defined types are resolved through read(rel).
export function mergeObjectMeta(texts, kind, read, commons = []) {
  let meta = null;
  for (const text of texts) {
    const m = parseObjectMeta(text, kind);
    if (!m) continue;
    if (!meta) { meta = m; continue; }
    for (const a of m.attributes) if (!a.standard) insertAttribute(meta, a);
    for (const t of m.tabular) {
      const own = meta.tabular.find((x) => x.name === t.name);
      if (!own) meta.tabular.push(t);
      else for (const a of t.attributes) if (!own.attributes.some((x) => x.name === a.name)) own.attributes.push(a);
    }
  }
  if (meta && MD_SINGULAR[kind]) {
    const md = MD_SINGULAR[kind] + '.' + meta.name;
    for (const c of commons || []) if (commonApplies(c, md)) insertAttribute(meta, { name: c.name, synonym: c.synonym, types: [...c.types], common: true });
  }
  if (meta) {
    for (const a of meta.attributes) resolveTyped(a, read);
    for (const t of meta.tabular) for (const a of t.attributes) resolveTyped(a, read);
  }
  return meta;
}

// The metadata object a reference type points to: 'cfg:CatalogRef.Договоры' ->
// { dir: 'Catalogs', name: 'Договоры', collection: 'Справочники' }; enumerations too.
const REF_KINDS = {
  CatalogRef: ['Catalogs', 'Справочники'], DocumentRef: ['Documents', 'Документы'], EnumRef: ['Enums', 'Перечисления'],
  ChartOfCharacteristicTypesRef: ['ChartsOfCharacteristicTypes', 'ПланыВидовХарактеристик'],
  ChartOfAccountsRef: ['ChartsOfAccounts', 'ПланыСчетов'], BusinessProcessRef: ['BusinessProcesses', 'БизнесПроцессы'],
  TaskRef: ['Tasks', 'Задачи'], ExchangePlanRef: ['ExchangePlans', 'ПланыОбмена'],
};
export function refTarget(type) {
  const m = /^(?:cfg:)?(\w+Ref)\.(.+)$/.exec(String(type || ''));
  if (!m || !REF_KINDS[m[1]]) return null;
  return { dir: REF_KINDS[m[1]][0], collection: REF_KINDS[m[1]][1], name: m[2] };
}

// Predefined items of a catalog, a chart of characteristic types or of
// accounts (Ext/Predefined.xml), nested groups included: [{ name, description, code }].
export function parsePredefined(text) {
  const out = [];
  for (const m of String(text || '').matchAll(/<Item\b[^>]*>\s*<Name>([^<]+)<\/Name>([\s\S]*?)(?=<Item\b|<\/ChildItems>|<\/PredefinedData>)/g)) {
    const d = /<Description>([^<]*)<\/Description>/.exec(m[2]);
    const c = /<Code>([^<]*)<\/Code>/.exec(m[2]);
    out.push({ name: m[1].trim(), description: d ? d[1] : '', code: c ? c[1] : '' });
  }
  return out;
}

// The values of an enumeration descriptor: [{ name, synonym }].
export function parseEnumValues(text) {
  const out = [];
  for (const m of String(text || '').matchAll(/<EnumValue uuid="[^"]*">([\s\S]*?)<\/EnumValue>/g)) {
    const name = nameOf(m[1]);
    if (name) out.push({ name, synonym: synonymOf(m[1]) });
  }
  return out;
}

// An attribute's defined type replaced by its value types; the qualifiers of a
// defined type of one type are the attribute's.
function resolveTyped(a, read) {
  const defined = a.types.length === 1 && /^(?:cfg:)?DefinedType\.(.+)$/.exec(a.types[0]);
  a.types = resolveTypes(a.types, read);
  if (defined && !a.quals) {
    const quals = qualifiersOf(read('DefinedTypes/' + defined[1] + '.xml'));
    if (quals) a.quals = quals;
  }
}

// The types of one member from its XML, defined types replaced.
export function memberTypes(text, read) {
  return resolveTypes(typesOf(text), read);
}

// Defined types replaced by their value types: read(rel) gives a descriptor
// (DefinedTypes/X.xml) or null.
export function resolveTypes(types, read) {
  const out = [];
  for (const t of types) {
    const m = /^(?:cfg:)?DefinedType\.(.+)$/.exec(t);
    if (!m) { out.push(t); continue; }
    const text = read('DefinedTypes/' + m[1] + '.xml');
    const inner = text ? typesOf(text).filter((x) => !/DefinedType\./.test(x)) : [];
    out.push(...(inner.length ? inner : [t]));
  }
  return out;
}

// A constant or a session parameter: { name, synonym, types }.
export function parseTypedObject(text) {
  if (!text) return null;
  const props = /<Properties>([\s\S]*?)<\/Properties>/.exec(text);
  return props ? { name: nameOf(text), synonym: synonymOf(props[1]), types: typesOf(props[1]) } : null;
}

// A register's fields as its tables give them: { kind (the dump folder), name,
// dims, resources, attrs: [{ name, synonym, types, quals }], periodic (an
// information register with Период), registrar (subordinate to a recorder),
// balance (an accumulation register of balances), chartOfAccounts (of an
// accounting register: the name of its chart) }; defined types resolved
// through read(rel). null without a descriptor.
export function parseRegisterMeta(text, kind, read = () => null) {
  if (!text) return null;
  const meta = { kind, name: nameOf(text), dims: [], resources: [], attrs: [], periodic: false, registrar: false, balance: false, chartOfAccounts: '' };
  for (const m of text.matchAll(/<(Dimension|Resource|Attribute) uuid="[^"]*">([\s\S]*?)<\/(?:Dimension|Resource|Attribute)>/g)) {
    const name = nameOf(m[2]);
    if (!name) continue;
    const a = { name, synonym: synonymOf(m[2]), types: typesOf(m[2]) };
    const quals = qualifiersOf(m[2]);
    if (quals) a.quals = quals;
    resolveTyped(a, read);
    (m[1] === 'Dimension' ? meta.dims : m[1] === 'Resource' ? meta.resources : meta.attrs).push(a);
  }
  const periodicity = propOf(text, 'InformationRegisterPeriodicity');
  meta.periodic = kind !== 'InformationRegisters' || (!!periodicity && !/^Nonperiodical$/i.test(periodicity));
  meta.registrar = kind !== 'InformationRegisters' || propOf(text, 'WriteMode') === 'RecorderSubordinate';
  meta.balance = kind === 'AccumulationRegisters' && propOf(text, 'RegisterType') !== 'Turnovers';
  const chart = /<ChartOfAccounts>ChartOfAccounts\.([^<]+)<\/ChartOfAccounts>/.exec(text);
  if (chart) meta.chartOfAccounts = chart[1].trim();
  return meta;
}

// The resources and attributes of an information register: what its
// ПолучитьПоследнее returns, [{ name, synonym, types }].
export function parseRegisterFields(text) {
  const out = [];
  for (const m of String(text || '').matchAll(/<(Resource|Attribute) uuid="[^"]*">([\s\S]*?)<\/\1>/g)) {
    const name = nameOf(m[2]);
    if (name) out.push({ name, synonym: synonymOf(m[2]), types: typesOf(m[2]) });
  }
  return out;
}
