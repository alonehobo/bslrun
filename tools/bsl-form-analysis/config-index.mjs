// Module index over a Designer XML dump: the main configuration plus
// extensions. Modules are parsed lazily and merged with extension
// interceptors (&Перед/&После/&Вместо/&ИзменениеИКонтроль).
// Files come from a synchronous source adapter, so the same index works over
// the file system (Node) and over a prefetched cache (browser):
//   source.extensions        -> extension names, in application order
//   source.read(owner, rel)  -> text or null; owner is '' for the configuration
//                               or an extension name; rel uses '/'
//   source.commonModules()   -> names of all common modules (configuration and extensions)
import { parseModule, hasClientBranches } from './bsl-parser.mjs';
import { registerFieldsOf, resolveTypes, qualifiersOf, mergeObjectMeta, commonAttributeNames, parseCommonAttribute } from './object-meta.mjs';

// Manager collection (Документы) and singular form-name kind (Документ) -> dump directory.
// Lookups take a lower-cased name from the code: no prototype, so «constructor» is no collection.
const table = (o) => Object.assign(Object.create(null), o);
export const COLLECTIONS = table({
  'документы': 'Documents', 'documents': 'Documents',
  'справочники': 'Catalogs', 'catalogs': 'Catalogs',
  'регистрысведений': 'InformationRegisters', 'informationregisters': 'InformationRegisters',
  'регистрынакопления': 'AccumulationRegisters', 'accumulationregisters': 'AccumulationRegisters',
  'регистрыбухгалтерии': 'AccountingRegisters', 'accountingregisters': 'AccountingRegisters',
  'регистрырасчета': 'CalculationRegisters', 'calculationregisters': 'CalculationRegisters',
  'перечисления': 'Enums', 'enums': 'Enums',
  'хранилищанастроек': 'SettingsStorages', 'settingsstorages': 'SettingsStorages',
  'обработки': 'DataProcessors', 'dataprocessors': 'DataProcessors',
  'отчеты': 'Reports', 'reports': 'Reports',
  'планывидовхарактеристик': 'ChartsOfCharacteristicTypes', 'chartsofcharacteristictypes': 'ChartsOfCharacteristicTypes',
  'планысчетов': 'ChartsOfAccounts', 'chartsofaccounts': 'ChartsOfAccounts',
  'планывидоврасчета': 'ChartsOfCalculationTypes', 'chartsofcalculationtypes': 'ChartsOfCalculationTypes',
  'бизнеспроцессы': 'BusinessProcesses', 'businessprocesses': 'BusinessProcesses',
  'задачи': 'Tasks', 'tasks': 'Tasks',
  'планыобмена': 'ExchangePlans', 'exchangeplans': 'ExchangePlans',
  'константы': 'Constants', 'constants': 'Constants',
  'журналыдокументов': 'DocumentJournals', 'documentjournals': 'DocumentJournals',
  'определяемыетипы': 'DefinedTypes', 'definedtypes': 'DefinedTypes',
  'общиеформы': 'CommonForms', 'commonforms': 'CommonForms',
  'общиекоманды': 'CommonCommands', 'commoncommands': 'CommonCommands',
  'общиемодули': 'CommonModules', 'commonmodules': 'CommonModules',
});

export const FORM_KINDS = table({
  'документ': 'Documents', 'document': 'Documents', 'справочник': 'Catalogs', 'catalog': 'Catalogs',
  'регистрсведений': 'InformationRegisters', 'informationregister': 'InformationRegisters',
  'регистрнакопления': 'AccumulationRegisters', 'accumulationregister': 'AccumulationRegisters',
  'регистрбухгалтерии': 'AccountingRegisters', 'accountingregister': 'AccountingRegisters',
  'регистррасчета': 'CalculationRegisters', 'calculationregister': 'CalculationRegisters',
  'обработка': 'DataProcessors', 'dataprocessor': 'DataProcessors', 'отчет': 'Reports', 'report': 'Reports',
  'перечисление': 'Enums', 'enum': 'Enums',
  'планвидовхарактеристик': 'ChartsOfCharacteristicTypes', 'chartofcharacteristictypes': 'ChartsOfCharacteristicTypes',
  'плансчетов': 'ChartsOfAccounts', 'chartofaccounts': 'ChartsOfAccounts',
  'планвидоврасчета': 'ChartsOfCalculationTypes', 'chartofcalculationtypes': 'ChartsOfCalculationTypes',
  'журналдокументов': 'DocumentJournals', 'documentjournal': 'DocumentJournals',
  'бизнеспроцесс': 'BusinessProcesses', 'businessprocess': 'BusinessProcesses',
  'задача': 'Tasks', 'task': 'Tasks', 'планобмена': 'ExchangePlans', 'exchangeplan': 'ExchangePlans',
});

export const INTERCEPT_WORD = { before: 'Перед', after: 'После', instead: 'Вместо', change: 'ИзменениеИКонтроль' };
export const INTERCEPT = table({
  'перед': 'before', 'before': 'before', 'после': 'after', 'after': 'after',
  'вместо': 'instead', 'around': 'instead', 'изменениеиконтроль': 'change', 'changeandvalidate': 'change',
});

// Dump directory -> the tag of Configuration.xml's ChildObjects that lists its objects.
export const DIR_TAGS = table({
  Documents: 'Document', Catalogs: 'Catalog', CommonModules: 'CommonModule', InformationRegisters: 'InformationRegister',
  AccumulationRegisters: 'AccumulationRegister', AccountingRegisters: 'AccountingRegister', CalculationRegisters: 'CalculationRegister',
  Enums: 'Enum', DataProcessors: 'DataProcessor', Reports: 'Report', ChartsOfCharacteristicTypes: 'ChartOfCharacteristicTypes',
  ChartsOfAccounts: 'ChartOfAccounts', ChartsOfCalculationTypes: 'ChartOfCalculationTypes', BusinessProcesses: 'BusinessProcess',
  Tasks: 'Task', ExchangePlans: 'ExchangePlan', Constants: 'Constant', DocumentJournals: 'DocumentJournal', DefinedTypes: 'DefinedType',
  Subsystems: 'Subsystem', CommonForms: 'CommonForm', CommonAttributes: 'CommonAttribute', FunctionalOptions: 'FunctionalOption',
  SessionParameters: 'SessionParameter', Roles: 'Role', CommonCommands: 'CommonCommand', CommonTemplates: 'CommonTemplate',
  CommonPictures: 'CommonPicture', StyleItems: 'StyleItem', FilterCriteria: 'FilterCriterion', SettingsStorages: 'SettingsStorage',
  EventSubscriptions: 'EventSubscription', ScheduledJobs: 'ScheduledJob', XDTOPackages: 'XDTOPackage', WebServices: 'WebService',
  HTTPServices: 'HTTPService', CommandGroups: 'CommandGroup', Languages: 'Language', DocumentNumerators: 'DocumentNumerator',
  Sequences: 'Sequence', FunctionalOptionsParameters: 'FunctionalOptionsParameter', ExternalDataSources: 'ExternalDataSource',
  WSReferences: 'WSReference', Styles: 'Style',
  Bots: 'Bot', PaletteColors: 'PaletteColor', IntegrationServices: 'IntegrationService',
  WebSocketClients: 'WebSocketClient', Queues: 'Queue',
});

// An extension holds only the objects its Configuration.xml lists: files of
// other objects are neither read (most of an analysis' reads would miss) nor
// part of the extension when a stale copy lies in its folder. The reads go
// through a text cache for descriptors, which the metadata model reads often.
function extensionAwareSource(source) {
  const lists = new Map();
  for (const owner of source.extensions || []) {
    const conf = source.read(owner, 'Configuration.xml');
    const at = conf ? conf.indexOf('<ChildObjects>') : -1;
    if (at < 0) continue;
    const names = new Set();
    for (const m of conf.slice(at).matchAll(/<([A-Za-z]+)>([^<]+)<\/\1>/g)) names.add(m[1] + '.' + m[2].trim().toLowerCase());
    lists.set(owner, names);
  }
  const texts = new Map();
  const read = (owner, rel) => {
    const names = owner ? lists.get(owner) : null;
    if (names) {
      const m = /^([^/]+)\/([^/.]+)/.exec(rel);
      const tag = m && DIR_TAGS[m[1]];
      if (tag && !names.has(tag + '.' + m[2].toLowerCase())) return null;
    }
    if (!/\.xml$/i.test(rel)) return source.read(owner, rel);
    const key = owner + '\n' + rel;
    if (!texts.has(key)) texts.set(key, source.read(owner, rel));
    return texts.get(key);
  };
  return Object.assign(Object.create(source), { read });
}

// A method compiled for the client: &НаКлиенте.
export function isClientMethod(m) {
  return !!m && (m.annotations || []).some((a) => a.lname === 'наклиенте' || a.lname === 'atclient');
}

// The folder of a template: of an object, or a common one (ОбщиеМакеты).
function templateDir(collection, name, template) {
  if (/^(ОбщиеМакеты|CommonTemplates)$/i.test(collection)) return 'CommonTemplates/' + name;
  const dir = COLLECTIONS[collection.toLowerCase()];
  return dir ? dir + '/' + name + '/Templates/' + template : null;
}

export class MergedModule {
  constructor(name, kind, base, exts) {
    this.name = name;
    this.kind = kind;
    this.base = base;
    this.exts = exts;
    this.entries = new Map();
    const entry = (lname) => {
      let e = this.entries.get(lname);
      if (!e) { e = { base: null, ext: null, before: [], after: [], instead: [], change: null }; this.entries.set(lname, e); }
      return e;
    };
    if (base) for (const [lname, m] of base.methods) if (!lname.includes('#')) entry(lname).base = m;
    for (const ext of exts) {
      for (const m of ext.methods.values()) {
        const hook = m.annotations.find((a) => INTERCEPT[a.lname] && a.args.length);
        if (hook) {
          const e = entry(hook.args[0].toLowerCase());
          const kind = INTERCEPT[hook.lname];
          if (kind === 'change') e.change = m; else e[kind].push(m);
        }
        // An interceptor is also a method of its own name, which code may call directly.
        if (!m.lname.includes('#') && (!hook || hook.args[0].toLowerCase() !== m.lname) && !entry(m.lname).ext) entry(m.lname).ext = m;
      }
    }
  }
  get(lname) { return this.entries.get(lname) || null; }
  modules() { return [this.base, ...this.exts].filter(Boolean); }
}

export class ConfigIndex {
  constructor(source) {
    this.source = extensionAwareSource(source);
    this.cache = new Map();
    this.commonModuleNames = new Map();
    for (const name of source.commonModules()) this.commonModuleNames.set(name.toLowerCase(), name);
  }

  // ctx: the compilation, server or (thin) client; a module without client
  // preprocessor branches has one.
  parseFile(owner, rel, ctx = 'server') {
    const key = 'file:' + (ctx === 'client' ? 'client:' : '') + owner + ':' + rel;
    if (this.cache.has(key)) return this.cache.get(key);
    // A source may share parsed modules between analyses (one worker, many
    // forms): source.parseCache keyed by source.cacheKey(owner, rel).
    const sharedKey = this.source.parseCache && this.source.cacheKey ? this.source.cacheKey(owner, rel) : null;
    const shared = sharedKey && ctx === 'client' ? sharedKey + '|client' : sharedKey;
    if (shared && this.source.parseCache.has(shared)) {
      const cached = this.source.parseCache.get(shared);
      this.cache.set(key, cached);
      return cached;
    }
    const text = this.source.read(owner, rel);
    if (ctx === 'client' && text != null && !hasClientBranches(text)) {
      const same = this.parseFile(owner, rel, 'server');
      this.cache.set(key, same);
      // Shared too: the next analysis does not compare the two compilations again.
      if (shared) this.source.parseCache.set(shared, same);
      return same;
    }
    const mod = text == null ? null : parseModule(text, (owner ? owner + ':' : '') + rel, { context: ctx });
    if (mod) {
      mod.owner = owner;
      // No branch of the preprocessor: one text for the server, the client and the external connection.
      mod.oneCompilation = !/#[^\S\n]*(?:Если|If)/iu.test(text);
    }
    this.cache.set(key, mod);
    if (shared) this.source.parseCache.set(shared, mod);
    return mod;
  }

  merged(key, kind, name, rel, file = (owner, r) => this.parseFile(owner, r)) {
    if (this.cache.has(key)) return this.cache.get(key);
    const base = file('', rel);
    const exts = this.source.extensions.map((e) => file(e, rel)).filter(Boolean);
    const merged = base || exts.length ? new MergedModule(name, kind, base, exts) : null;
    this.cache.set(key, merged);
    return merged;
  }

  isCommonModule(lname) { return this.commonModuleNames.has(lname); }

  // The compilation flags of a common module (its XML): server, externalConnection,
  // client, serverCall, global; reuse — the reuse of return values (DuringRequest,
  // DuringSession) or null; null when the module's description is not there.
  // Asked at each call of a common module's function: kept by the name as given.
  commonModuleFlags(name) {
    const fast = (this.flagsByName ||= new Map());
    if (fast.has(name)) return fast.get(name);
    const flags = this.commonModuleFlagsOf(name);
    fast.set(name, flags);
    return flags;
  }

  // The configuration runs as a managed application: no ordinary client.
  managedOnly() {
    if (!this.cache.has('managed-only')) this.cache.set('managed-only', /<DefaultRunMode>ManagedApplication</.test(this.source.read('', 'Configuration.xml') || ''));
    return this.cache.get('managed-only');
  }

  commonModuleFlagsOf(name) {
    const canonical = this.commonModuleNames.get(String(name).toLowerCase());
    if (!canonical) return null;
    const key = 'cmflags:' + canonical.toLowerCase();
    if (this.cache.has(key)) return this.cache.get(key);
    let flags = null;
    for (const owner of ['', ...this.source.extensions]) {
      const xml = this.source.read(owner, 'CommonModules/' + canonical + '.xml');
      if (!xml) continue;
      const on = (tag) => new RegExp('<' + tag + '>true</' + tag + '>').test(xml);
      const reuse = (xml.match(/<ReturnValuesReuse>(DuringRequest|DuringSession)<\/ReturnValuesReuse>/) || [])[1] || null;
      /* «Вызов сервера» is the server's: without «Сервер» the Designer greys it out and the module stays a
       * client one, though the XML may keep true (a client module of ВремСинтетика does). The ordinary
       * application's client compiles the module on the client as the managed one does. */
      flags = { server: on('Server'), externalConnection: on('ExternalConnection'),
        client: on('ClientManagedApplication') || on('ClientOrdinaryApplication'), managedClient: on('ClientManagedApplication'), serverCall: on('Server') && on('ServerCall'), global: on('Global'), reuse };
      break;
    }
    this.cache.set(key, flags);
    return flags;
  }

  // Asked at each call through a module's name: kept by the name as given.
  commonModule(name, ctx = 'server') {
    const fast = ctx === 'client' ? (this.clientModulesByName ||= new Map()) : (this.serverModulesByName ||= new Map());
    let module = fast.get(name);
    if (module === undefined) { module = this.commonModuleOf(name, ctx); fast.set(name, module); }
    return module;
  }

  commonModuleOf(name, ctx) {
    const canonical = this.commonModuleNames.get(name.toLowerCase());
    if (!canonical) return null;
    const client = ctx === 'client';
    const module = this.merged('cm:' + (client ? 'client:' : '') + canonical.toLowerCase(), 'common', canonical,
      'CommonModules/' + canonical + '/Ext/Module.bsl', (o, r) => this.parseFile(o, r, client ? 'client' : 'server'));
    // The compilation, for what is kept per module and method (cached call results).
    if (module && client) module.ctx = 'client';
    return module;
  }

  // A form module holds both compilations: client methods from the client
  // one, the rest from the server one.
  formFile(owner, rel) {
    const server = this.parseFile(owner, rel, 'server');
    const client = server ? this.parseFile(owner, rel, 'client') : null;
    if (!server || !client || client === server) return server;
    const key = 'formfile:' + owner + ':' + rel;
    if (this.cache.has(key)) return this.cache.get(key);
    const mod = { ...server, methods: new Map() };
    for (const [l, m] of server.methods) if (!isClientMethod(m)) mod.methods.set(l, m);
    for (const [l, m] of client.methods) if (isClientMethod(m) || !mod.methods.has(l)) mod.methods.set(l, m);
    this.cache.set(key, mod);
    return mod;
  }

  // A text document template of an object (Документы.X.ПолучитьМакет("Y")):
  // its text, an extension's own one first; null when there is none.
  templateText(collection, name, template) {
    const dir = templateDir(collection, name, template);
    if (!dir) return null;
    const rel = dir + '/Ext/Template.txt';
    for (const owner of [...this.source.extensions].reverse().concat('')) {
      const text = this.source.read(owner, rel);
      if (text != null) return text.replace(/^﻿/, '');
    }
    return null;
  }

  // A template of an object kept as Template.xml (an extension's own one first): { kind ('dcs' — a data
  // composition schema, 'spreadsheet' — a spreadsheet document), text }; null when there is none or the
  // template is of another kind.
  templateXml(collection, name, template) {
    const dir = templateDir(collection, name, template);
    if (!dir) return null;
    const rel = dir + '/Ext/Template.xml';
    for (const owner of [...this.source.extensions].reverse().concat('')) {
      const text = this.source.read(owner, rel);
      if (text == null) continue;
      const head = text.slice(0, 2000);
      const kind = /<DataCompositionSchema[\s>]/.test(head) ? 'dcs' : /xmlns="http:\/\/v8\.1c\.ru\/8\.2\/data\/spreadsheet"/.test(head) ? 'spreadsheet' : /<AppearanceTemplate[\s>]/.test(head) ? 'look' : null;
      return kind ? { kind, text } : null;
    }
    return null;
  }

  // The object module of a form's owner ("Документ.X.Форма.Y" -> Documents/X/Ext/ObjectModule.bsl).
  objectModule(formName) {
    const parts = String(formName).split('.');
    const dir = parts.length === 4 ? FORM_KINDS[parts[0].toLowerCase()] : null;
    if (!dir) return null;
    return this.merged('obj:' + dir + '/' + parts[1].toLowerCase(), 'object', dir + '.' + parts[1] + '.МодульОбъекта', dir + '/' + parts[1] + '/Ext/ObjectModule.bsl');
  }

  // The object module of an object by its folder, the module of a register's record sets.
  objectModuleOf(dir, name) { return this.merged('obj:' + dir + '/' + name.toLowerCase(), 'object', dir + '.' + name + '.МодульОбъекта', dir + '/' + name + '/Ext/ObjectModule.bsl'); }
  recordSetModule(dir, name) { return this.merged('set:' + dir + '/' + name.toLowerCase(), 'recordset', dir + '.' + name + '.МодульНабораЗаписей', dir + '/' + name + '/Ext/RecordSetModule.bsl'); }

  sessionModule() { return this.merged('session', 'session', 'МодульСеанса', 'Ext/SessionModule.bsl'); }

  managerModule(collection, name) {
    const dir = COLLECTIONS[collection.toLowerCase()];
    if (!dir) return null;
    return this.merged('mgr:' + dir + '/' + name.toLowerCase(), 'manager', dir + '.' + name, dir + '/' + name + '/Ext/ManagerModule.bsl');
  }

  // "Документ.X.Форма.Y" or "ОбщаяФорма.Y" -> relative form directory.
  formDir(fullName) {
    const parts = fullName.split('.');
    if (parts.length === 2 && /^(общаяформа|commonform)$/i.test(parts[0])) return 'CommonForms/' + parts[1];
    if (parts.length === 4 && /^(форма|form)$/i.test(parts[2])) {
      const dir = FORM_KINDS[parts[0].toLowerCase()];
      if (dir) return dir + '/' + parts[1] + '/Forms/' + parts[3];
    }
    return null;
  }

  formModule(fullName) {
    const dir = this.formDir(fullName);
    if (!dir) return null;
    return this.merged('form:' + dir.toLowerCase(), 'form', fullName, dir + '/Ext/Form/Module.bsl', (o, r) => this.formFile(o, r));
  }

  // The data shape of a metadata object (dir: Documents, Catalogs, ...):
  // attributes and tabular sections of the configuration and the extensions
  // that add to it, defined types resolved. null when there is no descriptor.
  objectMeta(dir, name) {
    const key = 'meta:' + dir + '/' + String(name).toLowerCase();
    if (this.cache.has(key)) return this.cache.get(key);
    const rel = dir + '/' + name + '.xml', none = 'meta:' + rel;
    if (this.cache.has(none)) return null;
    // Defined types of the configuration, else of an extension that has its own.
    const readType = (r) => { for (const owner of ['', ...this.source.extensions]) { const t = this.source.read(owner, r); if (t) return t; } return null; };
    const meta = mergeObjectMeta(['', ...this.source.extensions].map((owner) => this.source.read(owner, rel)), dir, readType, this.commonAttributes());
    // A name in letters of another case may be the one a source does not find.
    this.cache.set(meta ? key : none, meta);
    return meta;
  }

  /** Whether the values of a catalog have parents: 'folders', 'items' — items under items, false — not, null — there is no descriptor. */
  hierarchical(dir, name) {
    for (const owner of ['', ...this.source.extensions]) { const t = this.source.read(owner, dir + '/' + name + '.xml'), own = t && /<Hierarchical>\s*(true|false)\s*</.exec(t); if (own) return own[1] === 'true' && (/<HierarchyType>\s*HierarchyOfItems/.test(t) ? 'items' : 'folders'); if (t) return false; }
    return null;
  }

  // The fields of a register's table (Остатки, СрезПоследних and the like included): [{ name, types }].
  registerFields(dir, name) {
    const key = 'register:' + dir + '/' + String(name).toLowerCase();
    if (!this.cache.has(key)) {
      const own = ['', ...this.source.extensions].flatMap((owner) => registerFieldsOf(this.source.read(owner, dir + '/' + name + '.xml')))
        // A defined type is the types it stands for.
        .map((f) => {
          if (!f.types.some((t) => /DefinedType\./.test(t))) return f;
          const read = (rel) => ['', ...this.source.extensions].map((o) => this.source.read(o, rel)).find(Boolean), one = f.types.map((t) => /DefinedType\.(.+)$/.exec(t)).find(Boolean);
          const quals = f.quals || qualifiersOf(read('DefinedTypes/' + one[1] + '.xml') || '');
          return { ...f, types: resolveTypes(f.types, read), ...(quals ? { quals } : {}) };
        });
      const totals = own.filter((f) => f.resource).flatMap((f) => ['Остаток', 'НачальныйОстаток', 'КонечныйОстаток', 'Приход', 'Расход', 'Оборот', 'ОборотДт', 'ОборотКт', 'ОстатокДт', 'ОстатокКт'].map((t) => ({ name: f.name + t, types: ['xs:decimal'], total: true })));
      this.cache.set(key, own.length ? [...own, ...totals, { name: 'Период', types: ['xs:dateTime'] }, { name: 'Активность', types: ['xs:boolean'] }, { name: 'НомерСтроки', types: ['xs:decimal'] }] : null);
    }
    return this.cache.get(key);
  }

  // What the functional options make unavailable: their Content as metadata
  // paths (lower case: 'document.заказклиента.attribute.склад') -> [option names],
  // over the configuration and the extensions; read once.
  functionalOptionContent() {
    if (this.cache.has('fo-content')) return this.cache.get('fo-content');
    if (this.source.functionalOptionContent) {
      const given = this.source.functionalOptionContent();
      this.cache.set('fo-content', given);
      return given;
    }
    const out = new Map();
    const seen = new Set();
    for (const owner of ['', ...this.source.extensions]) {
      const config = this.source.read(owner, 'Configuration.xml') || '';
      for (const m of config.matchAll(/<FunctionalOption>([^<]+)<\/FunctionalOption>/g)) {
        const name = m[1].trim();
        if (seen.has(name)) continue;
        seen.add(name);
        const text = this.source.read(owner, 'FunctionalOptions/' + name + '.xml') || '';
        for (const o of text.matchAll(/<xr:Object>([^<]+)<\/xr:Object>/g)) {
          const key = o[1].trim().toLowerCase();
          if (!out.has(key)) out.set(key, []);
          out.get(key).push(name);
        }
      }
    }
    this.cache.set('fo-content', out);
    return out;
  }

  // The common attributes of the configuration and the extensions, parsed.
  commonAttributes() {
    if (this.cache.has('common-attributes')) return this.cache.get('common-attributes');
    const out = [];
    for (const owner of ['', ...this.source.extensions]) {
      for (const name of commonAttributeNames(this.source.read(owner, 'Configuration.xml'))) {
        if (out.some((c) => c.name === name)) continue;
        const c = parseCommonAttribute(this.source.read(owner, 'CommonAttributes/' + name + '.xml'));
        if (c) out.push(c);
      }
    }
    this.cache.set('common-attributes', out);
    return out;
  }

  // The object a form belongs to: "Документ.X.Форма.Y" -> objectMeta.
  formOwnerMeta(fullName) {
    const parts = String(fullName).split('.');
    const dir = parts.length === 4 ? FORM_KINDS[parts[0].toLowerCase()] : null;
    return dir ? this.objectMeta(dir, parts[1]) : null;
  }

  formXml(fullName) {
    const dir = this.formDir(fullName);
    if (!dir) return { base: null, exts: [] };
    const rel = dir + '/Ext/Form.xml';
    return {
      base: this.source.read('', rel),
      exts: this.source.extensions.map((e) => ({ name: e, text: this.source.read(e, rel), module: this.source.read(e, dir + '/Ext/Form/Module.bsl') || '' })).filter((e) => e.text),
    };
  }
}

// File-system source for Node: root is the configuration dump, extensions are
// extension dump directories (their base names become the extension names).
export function fsSource(fs, path, root, extensionDirs = []) {
  const dirs = new Map([['', root], ...extensionDirs.map((d) => [path.basename(d), d])]);
  // Names of 1C do not tell letter case, a folder of Linux does: there a path not found is looked up by the names of its folders.
  const strict = new Map(), listed = new Map();
  const tells = (dir) => {
    if (!strict.has(dir)) { let same = true; try { same = fs.existsSync(path.join(dir, 'CONFIGURATION.XML')); } catch { /* a host without existsSync */ } strict.set(dir, !same); }
    return strict.get(dir);
  };
  const names = (dir) => {
    if (!listed.has(dir)) { let own = []; try { own = fs.readdirSync(dir); } catch { /* none */ } listed.set(dir, new Map(own.map((n) => [n.toLowerCase(), n]))); }
    return listed.get(dir);
  };
  const real = (owner, rel) => {
    let at = dirs.get(owner);
    if (at == null || !tells(at)) return null;
    for (const part of rel.split('/').filter(Boolean)) { const own = names(at).get(part.toLowerCase()); if (!own) return null; at = path.join(at, own); }
    return at;
  };
  return {
    extensions: extensionDirs.map((d) => path.basename(d)),
    read(owner, rel) {
      try { return fs.readFileSync(path.join(dirs.get(owner), rel), 'utf8'); } catch { /* not so spelled */ }
      const file = real(owner, rel);
      try { return file ? fs.readFileSync(file, 'utf8') : null; } catch { return null; }
    },
    // The files of a folder of the dump (the descriptors beside the object folders), [] when there is none.
    list(owner, rel) {
      const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).filter((e) => !e.isDirectory()).map((e) => e.name);
      try { return files(path.join(dirs.get(owner), rel)); } catch { /* not so spelled */ }
      const dir = real(owner, rel);
      try { return dir ? files(dir) : []; } catch { return []; }
    },
    commonModules() {
      const out = [];
      for (const dir of dirs.values()) {
        try { for (const e of fs.readdirSync(path.join(dir, 'CommonModules'), { withFileTypes: true })) if (e.isDirectory()) out.push(e.name); } catch { /* none */ }
      }
      return out;
    },
  };
}
