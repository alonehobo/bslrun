// A metadata object of the dump checked whole before a run (validate_object): what its parts name of
// each other and of the configuration.
//   - the descriptor (Documents/Заказ.xml): the types of its attributes name objects of the configuration,
//     its forms and templates are on disk, its default forms are its own;
//   - each module (object, manager, record set, value manager, forms', commands'): the static check
//     (static-check.mjs) — names, members, query texts, divisions, form handlers;
//   - each form: the data paths of its items name attributes of the object (Объект.Реквизит,
//     Объект.ТабличнаяЧасть.Реквизит);
//   - each data composition schema (dcs-check.mjs).
// The structure of Form.xml is checked by the page (validate_form): the result lists the forms, and the
// spreadsheet templates for a check against the code that fills them.
//
// objectParts(index, { dir, name, owner }) -> { descriptor, modules: [rel], forms: [{ name, xml, module }],
//   templates: [{ name, rel, type }] }
// checkObject(index, { dir, name, owner }) -> { files: [{ path, kind, errors, parseErrors }],
//   spreadsheets: [rel], forms: [rel], checked: { modules, forms, schemas, spreadsheets, other_templates, predefined } }
//   (checked: what was read, so that no errors says something)

import { DIR_TAGS } from './config-index.mjs';
import { staticCheck, queryMeta, objectNames, configSpellLexicon } from './static-check.mjs';
import { SpellLexicon, metadataSpelling, suspectNames } from './identifier-spelling.mjs';
import { checkDcs, lookalike, unescape } from './dcs-check.mjs';
import { parseFormXml } from './form-model.mjs';
import { OBJECT_EXTRA, checkQuery } from './query-check.mjs';
import { closestNames } from './static-check.mjs';
import { checkFormLinks } from './object-extension-check.mjs';

const MODULES = ['ObjectModule', 'ManagerModule', 'RecordSetModule', 'ValueManagerModule'];
// The objects a type of the dump names: its prefix -> [dir, the kind in a message].
const TYPE_KINDS = {
  Catalog: ['Catalogs', 'Справочник'], Document: ['Documents', 'Документ'], Enum: ['Enums', 'Перечисление'],
  ChartOfCharacteristicTypes: ['ChartsOfCharacteristicTypes', 'ПланВидовХарактеристик'], ChartOfAccounts: ['ChartsOfAccounts', 'ПланСчетов'],
  ChartOfCalculationTypes: ['ChartsOfCalculationTypes', 'ПланВидовРасчета'], BusinessProcess: ['BusinessProcesses', 'БизнесПроцесс'],
  Task: ['Tasks', 'Задача'], ExchangePlan: ['ExchangePlans', 'ПланОбмена'], DocumentJournal: ['DocumentJournals', 'ЖурналДокументов'],
  InformationRegister: ['InformationRegisters', 'РегистрСведений'], AccumulationRegister: ['AccumulationRegisters', 'РегистрНакопления'],
  AccountingRegister: ['AccountingRegisters', 'РегистрБухгалтерии'], CalculationRegister: ['CalculationRegisters', 'РегистрРасчета'],
  DefinedType: ['DefinedTypes', 'ОпределяемыйТип'], Characteristic: ['ChartsOfCharacteristicTypes', 'Характеристика'],
  Constant: ['Constants', 'Константа'],
};
// The descriptor's object kind by its folder, for the default forms (Document.Заказ.Form.Х).
const DIR_KIND = { Catalogs: 'Catalog', Documents: 'Document', Enums: 'Enum', ChartsOfCharacteristicTypes: 'ChartOfCharacteristicTypes',
  ChartsOfAccounts: 'ChartOfAccounts', ChartsOfCalculationTypes: 'ChartOfCalculationTypes', BusinessProcesses: 'BusinessProcess', Tasks: 'Task',
  ExchangePlans: 'ExchangePlan', DocumentJournals: 'DocumentJournal', InformationRegisters: 'InformationRegister',
  AccumulationRegisters: 'AccumulationRegister', AccountingRegisters: 'AccountingRegister', CalculationRegisters: 'CalculationRegister',
  Reports: 'Report', DataProcessors: 'DataProcessor', FilterCriteria: 'FilterCriterion', SettingsStorages: 'SettingsStorage' };
// The folders of the dump an object of validate_object is in.
export const OBJECT_FOLDERS = Object.keys(DIR_TAGS);
// The object a form's main attribute holds: cfg:DocumentObject.Заказ -> Documents/Заказ.
const OBJECT_TYPES = { CatalogObject: 'Catalogs', DocumentObject: 'Documents', ChartOfCharacteristicTypesObject: 'ChartsOfCharacteristicTypes',
  ChartOfAccountsObject: 'ChartsOfAccounts', ChartOfCalculationTypesObject: 'ChartsOfCalculationTypes', BusinessProcessObject: 'BusinessProcesses',
  TaskObject: 'Tasks', ExchangePlanObject: 'ExchangePlans', DataProcessorObject: 'DataProcessors', ReportObject: 'Reports',
  ExternalDataProcessorObject: 'DataProcessors', ExternalReportObject: 'Reports' };

const lineAt = (text, offset) => text.slice(0, offset).split('\n').length;
const exists = (index, owner, rel) => index.source.read(owner, rel) != null;
// A form or template of the dump in any of its formats: an ordinary form is Form.bin, a binary or text template
// Template.bin, Template.txt …
const FORM_FILES = ['Form.xml', 'Form.bin'];
const TEMPLATE_FILES = ['Template.xml', 'Template.bin', 'Template.txt', 'Template.htm', 'Template.html', 'Template.zip', 'Template.addin', 'Template.mxl'];
const existsAny = (index, owner, dir, files) => files.some((f) => exists(index, owner, dir + '/Ext/' + f));
// The standard attributes as Form.xml writes them, in English.
const STANDARD_EN = new Set(['ref', 'deletionmark', 'predefined', 'predefineddataname', 'dataversion', 'presentation', 'code', 'description', 'parent',
  'owner', 'isfolder', 'number', 'date', 'posted', 'pointintime', 'started', 'completed', 'headtask', 'executed', 'businessprocess', 'routepoint',
  'thisnode', 'sentno', 'receivedno', 'type', 'order', 'valuetype', 'actionperiodisbasic', 'offbalance', 'linenumber', 'period', 'recorder',
  'active', 'recordtype', 'extdimensiontypes', 'leadingcalculationtypes', 'displacingcalculationtypes', 'basecalculationtypes', 'rowscount', 'registerrecords']);

export function objectParts(index, { dir, name, owner = '' }) {
  const base = dir + '/' + name;
  const descriptor = base + '.xml';
  const text = index.source.read(owner, descriptor) || '';
  const child = childNames(text);
  const moduleNames = dir === 'CommonModules' ? ['Module'] : dir === 'CommonCommands' ? ['CommandModule'] : [...MODULES, 'Module'];
  const modules = moduleNames.map((m) => base + '/Ext/' + m + '.bsl').filter((rel) => exists(index, owner, rel));
  const forms = child.Form.map((f) => ({ name: f, xml: base + '/Forms/' + f + '/Ext/Form.xml', module: base + '/Forms/' + f + '/Ext/Form/Module.bsl' }))
    .map((f) => ({ ...f, module: exists(index, owner, f.module) ? f.module : null }));
  if (dir === 'CommonForms') { const xml = base + '/Ext/Form.xml', module = base + '/Ext/Form/Module.bsl'; forms.unshift({ name, xml, module: exists(index, owner, module) ? module : null }); }
  for (const c of child.Command) { const rel = base + '/Commands/' + c + '/Ext/CommandModule.bsl'; if (exists(index, owner, rel)) modules.push(rel); }
  const templates = child.Template.map((t) => {
    const desc = index.source.read(owner, base + '/Templates/' + t + '.xml') || '';
    const type = (/<TemplateType>([^<]+)</.exec(desc) || [])[1] || '';
    return { name: t, rel: base + '/Templates/' + t + '/Ext/Template.xml', type };
  });
  if (dir === 'CommonTemplates') templates.push({ name, rel: base + '/Ext/Template.xml', type: (/<TemplateType>([^<]+)</.exec(text) || [])[1] || '' });
  return { descriptor, text, modules, forms, templates };
}

// The names of the descriptor's own ChildObjects: forms, templates, commands.
// A form's or template's name is an identifier: an HTTP service's URL template holds its path in <Template>.
const CHILD_NAMES = /<(Form|Template)>\s*([\p{L}_][\p{L}\p{N}_]*)\s*<\/\1>/gu;
function childNames(text) {
  const out = { Form: [], Template: [], Command: [] };
  const at = text.indexOf('<ChildObjects>');
  if (at < 0) return out;
  for (const m of text.slice(at).matchAll(CHILD_NAMES)) out[m[1]].push(m[2].trim());
  for (const m of text.slice(at).matchAll(/<Command uuid="[^"]*">\s*(?:<InternalInfo[\s\S]*?<\/InternalInfo>\s*)?<Properties>\s*(?:<ObjectBelonging>[^<]*<\/ObjectBelonging>\s*)?<Name>([^<]+)<\/Name>/g)) out.Command.push(m[1].trim());
  return out;
}

// skipModules: the parts besides the modules only.
// openGlobals: no configuration is known (an external object of no base) — its names are not reported.
// Configuration batches check a stable list of declared objects, not a frozen file snapshot.
// The caller supplies the strict XML parser; no file names are guessed from the directory listing.
export function configurationPlan(index, { owner = '', parse }) {
  if (typeof parse !== 'function') throw new Error('Configuration validation requires a strict XML parser.');
  const conf = index.source.read(owner, 'Configuration.xml');
  if (conf == null) throw new Error('Нет Configuration.xml');
  const tagDirs = Object.assign(Object.create(null), Object.fromEntries(Object.entries(DIR_TAGS).map(([dir, tag]) => [tag, dir])));
  const objects = [{ dir: '', name: 'Configuration', configurationRoot: true }], issues = [], registry = [], sources = ['Configuration.xml'];
  const seen = new Set();
  const addIssue = (path, message) => issues.push({ path, kind: 'descriptor', errors: [error(1, message, 'compile')], parseErrors: [] });
  function entries(text, descriptor, expected, prefix = '') {
    let doc; try { doc = parse(text).documentElement; } catch (e) { addIssue(descriptor, 'Некорректный XML: ' + (e.message || e)); return; }
    if(doc.namespaceURI!==''&&doc.namespaceURI!=='http://v8.1c.ru/8.3/MDClasses'){addIssue(descriptor,'Неподдерживаемое пространство имён метаданных: '+doc.namespaceURI);return;}
    const container = doc.localName === 'MetaDataObject' ? doc.children.find(c => c.localName === expected && c.namespaceURI === doc.namespaceURI) : doc.localName === expected ? doc : null;
    if (!container) { addIssue(descriptor, 'Ожидалось описание ' + expected); return; }
    const children = container.children.find(c => c.localName === 'ChildObjects' && c.namespaceURI === container.namespaceURI);
    if (!children) return;
    for (const child of children.children) {
      const dir = tagDirs[child.localName], name = child.textContent.trim();
      if (!dir || child.namespaceURI !== container.namespaceURI) { addIssue(descriptor, 'Неподдерживаемый вид дочернего объекта: ' + child.localName); continue; }
      if (child.children.length || !/^[\p{L}_][\p{L}\p{N}_]*$/u.test(name)) { addIssue(descriptor, 'Недопустимое имя объекта: ' + name.slice(0,200)); continue; }
      const object = { dir: prefix + dir, name }, rel = object.dir + '/' + name + '.xml', key = rel.toLowerCase();
      if (seen.has(key)) { addIssue(descriptor, 'Повторное включение объекта: ' + rel); continue; }
      seen.add(key); objects.push(object);
      if (objects.length > 200000) throw new Error('Configuration object-list exceeds 200000 entries.');
      if (dir === 'Subsystems') {
        const xml = index.source.read(owner, rel);
        sources.push(rel);
        if (xml != null) { registry.push({ path: rel, text: xml }); entries(xml, rel, 'Subsystem', object.dir + '/' + name + '/'); }
      }
    }
  }
  entries(conf, 'Configuration.xml', 'Configuration');
  return { objects, issues, registry: [{ path: 'Configuration.xml', text: conf }, ...registry], sources };
}

// The plan of a configuration of thousands of subsystems takes seconds to build, and every batch needs it: a
// caller that keeps `cache` between calls gets the plan back while every file it was built from (sources: those
// read and those listed but absent) has the stamp it had. stamps(rels) -> one string per path ('' for an absent
// file), or null when the host cannot say: then the plan is built anew.
export function cachedConfigurationPlan(cache, index, { owner = '', parse, stamps = null, key = owner }) {
  const plans = cache ? (cache.plans || (cache.plans = new Map())) : null;
  const hit = plans && plans.get(key);
  if (hit && stamps) {
    const now = stamps(hit.plan.sources);
    if (now && now.length === hit.stamps.length && now.every((s, i) => s === hit.stamps[i])) { hit.plan.cached = true; return hit.plan; }
  }
  if (plans) plans.delete(key);
  const plan = configurationPlan(index, { owner, parse });
  plan.cached = false;
  // Stamped right after the build, as the shared text cache stamps what an analysis read.
  const known = plans && stamps ? stamps(plan.sources) : null;
  if (known && known.length === plan.sources.length) {
    plans.set(key, { plan, stamps: known });
    // A plan holds the texts of the subsystems: two configurations at most.
    while (plans.size > 2) plans.delete(plans.keys().next().value);
  }
  return plan;
}

export async function configurationCursor(plan, { root, base = '', limit = 8, cursor = '', hash }) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 32) throw new Error('max_objects must be1..32.');
  const source = JSON.stringify({root:String(root).replace(/\\/g,'/').toLowerCase(),base:String(base||'').replace(/\\/g,'/').toLowerCase(),limit,registry:plan.registry,objects:plan.objects});
  const digest = hash ? await hash(source) : Array.from(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(source)))).map(b=>b.toString(16).padStart(2,'0')).join('');
  const prefix='cfg:'+digest+':';let start=0;
  if(cursor){if(!String(cursor).startsWith(prefix)||!/^\d+$/.test(String(cursor).slice(prefix.length)))throw new Error('STALE_CONFIGURATION_CURSOR: declared object list/context changed.');start=Number(String(cursor).slice(prefix.length));}
  if(!Number.isSafeInteger(start)||start<0||start>=plan.objects.length)throw new Error('INVALID_CONFIGURATION_CURSOR: batch exceeds object list.');
  const end=Math.min(plan.objects.length,start+limit);
  return {start,limit,next_batch:end<plan.objects.length?prefix+end:null,object_list_revision:'configuration-list:'+digest};
}

export function checkConfigurationBatch(index, { owner = '', plan, start = 0, limit = 8, parse, spelling = null, platform = '' }) {
  if (!plan || !Number.isInteger(start) || start < 0 || start >= plan.objects.length || !Number.isInteger(limit) || limit < 1 || limit > 32) throw new Error('Invalid configuration batch.');
  const end = Math.min(plan.objects.length, start + limit), files = start === 0 ? [...plan.issues] : [], forms = [], spreadsheets = [], unchecked = [];
  for (const object of plan.objects.slice(start,end)) {
    const rel = object.configurationRoot ? 'Configuration.xml' : object.dir + '/' + object.name + '.xml';
    const text = index.source.read(owner, rel);
    if (text == null) { files.push({path:rel,kind:'descriptor',errors:[error(1,'Отсутствует описание объекта: '+rel,'compile')],parseErrors:[]});continue; }
    if (object.configurationRoot) {
      const root = [...formatVersion(text), ...childDescriptor(text, ownName(text)), ...descriptorTypeNames(text), ...objectRefs(index, text), ...rootRefs(index, text), ...extensionModes(index, owner, text), ...unlistedFiles(index, owner, plan)];
      const refused = platformRefusals(index, owner, [rel], platform, unchecked);
      if (refused.length) root.push(...refused[0][1]);
      if (root.length) files.push({ path: rel, kind: 'descriptor', errors: root, parseErrors: [] });
      for (const module of ['ManagedApplicationModule','OrdinaryApplicationModule','SessionModule','ExternalConnectionModule']) {
        const path = 'Ext/'+module+'.bsl'; if(index.source.read(owner,path)==null)continue;
        const checked = staticCheck(index,{rel:path,owner,spelling}); if(checked.errors.length||checked.parseErrors.length)files.push({path,kind:'module',errors:checked.errors,parseErrors:checked.parseErrors});
      }
      continue;
    }
    try { const doc=parse(text).documentElement;const expected=DIR_TAGS[object.dir.split('/').pop()];const node=doc.localName==='MetaDataObject'?doc.children.find(c=>c.namespaceURI===doc.namespaceURI&&c.localName===expected):doc.localName===expected?doc:null;if(!node||(doc.namespaceURI!==''&&doc.namespaceURI!=='http://v8.1c.ru/8.3/MDClasses'))throw new Error('Ожидалось описание '+expected); } catch(e) { files.push({path:rel,kind:'descriptor',errors:[error(1,'Некорректный XML: '+(e.message||e),'compile')],parseErrors:[]});continue; }
    const result = checkObject(index,{...object,owner,spelling,platform});files.push(...result.files);forms.push(...result.forms);spreadsheets.push(...result.spreadsheets);unchecked.push(...(result.unchecked || []));
    const parts = objectParts(index,{...object,owner});
    for(const form of parts.forms)if(index.source.read(owner,form.xml)==null&&!adoptedCommonForm(object.dir,parts.text))unchecked.push({path:form.xml,reason:'Managed XML layout absent; binary/ordinary form is not semantically checked.'});
    for(const template of parts.templates)if(index.source.read(owner,template.rel)==null||(!result.spreadsheets.includes(template.rel)&&!(/DataCompositionSchema/.test(template.type))))unchecked.push({path:template.rel,reason:'Only spreadsheet XML and DCS templates have semantic validators.'});
  }
  return {files,forms,spreadsheets,unchecked,coverage:{scope:'configuration',validation:'source-static; metadata properties are not a full platform schema check',consistency:'declared-object-list; source contents checked at each batch',total_objects:plan.objects.length,from:start,to:end,more_objects:end<plan.objects.length}};
}

// A register documents write has a document that writes it (its RegisterRecords): the platform refuses the dump of
// one with none. Every document's descriptor is read for that, so a configuration of many documents is not checked.
const RECORDED = { AccumulationRegisters: 'AccumulationRegister', AccountingRegisters: 'AccountingRegister', CalculationRegisters: 'CalculationRegister',
  InformationRegisters: 'InformationRegister' };
const RECORDERS_LIMIT = 400;
function recorderErrors(index, text, dir, name, unchecked, descriptor) {
  const kind = RECORDED[dir];
  if (!kind || (dir === 'InformationRegisters' && !/<WriteMode>RecorderSubordinate<\/WriteMode>/.test(text))) return [];
  const docs = objectNames(index, 'Document');
  if (!docs) return [];
  if (docs.size > RECORDERS_LIMIT) { unchecked.push({ path: descriptor, reason: 'The recorder of the register is not checked: the configuration has more than ' + RECORDERS_LIMIT + ' documents.' }); return []; }
  const written = index.staticNames.memo('recorders', () => {
    const out = new Set();
    for (const doc of docs.values()) for (const t of index.staticNames.all('Documents/' + doc + '.xml')) {
      const m = /<RegisterRecords>([\s\S]*?)<\/RegisterRecords>/.exec(t);
      if (m) for (const i of m[1].matchAll(/>\s*([A-Za-z]+\.[^<\s]+)\s*</g)) out.add(i[1].toLowerCase());
    }
    return out;
  });
  if (written.has((kind + '.' + name).toLowerCase())) return [];
  return [error(1, 'Ни один документ не является регистратором регистра ' + kind + '.' + name + ' (RegisterRecords документа): платформа не загрузит выгрузку', 'compile')];
}

// The format of the dump (MetaDataObject version): N.N, and none newer than the newest a platform writes (2.22, 8.5.4).
function formatVersion(text) {
  const m = /<MetaDataObject\b[^>]*\sversion="([^"]*)"/.exec(text.slice(0, 8192));
  if (!m) return [];
  const v = /^(\d+)\.(\d+)$/.exec(m[1]);
  if (!v) return [error(1, 'Версия формата выгрузки «' + m[1] + '» — не N.N', 'compile')];
  if (Number(v[1]) * 100 + Number(v[2]) > 222) return [error(1, 'Версия формата выгрузки ' + m[1] + ' новее известных (до 2.22, платформа 8.5.4): платформа старше её не загрузит', 'compile', { severity: 'warning', certain: false })];
  return [];
}

// The objects the configuration's own properties name one by one (DefaultLanguage, DefaultStyle, default forms...):
// a property whose whole text is Kind.Name of a kind the dump has folders for.
// The main configuration bounds an extension's modes: one with a higher compatibility mode or another interface
// mode loads into the base, then the database update refuses it (8.3.27, 8.5.1).
const compatRank = m => { const r = /^Version8_(\d+)(?:_(\d+))?$/.exec(m || ''); return r ? Number(r[1]) * 1000 + Number(r[2] || 0) : 0; };
function extensionModes(index, owner, text) {
  if (!owner || !/<ConfigurationExtensionPurpose>/.test(text)) return [];
  const base = index.source.read('', 'Configuration.xml');
  if (!base) return [];
  const prop = (xml, tag) => ((new RegExp('<' + tag + '>([^<]*)</' + tag + '>').exec(xml) || [])[1] || '').trim();
  const lineOf = tag => { const at = text.indexOf('<' + tag + '>'); return at < 0 ? 1 : text.slice(0, at).split('\n').length; };
  const out = [], own = prop(text, 'ConfigurationExtensionCompatibilityMode'), main = prop(base, 'CompatibilityMode');
  if (compatRank(own) && compatRank(main) && compatRank(own) > compatRank(main))
    out.push(error(lineOf('ConfigurationExtensionCompatibilityMode'), 'Режим совместимости расширения ' + own + ' выше режима основной конфигурации ' + main + ': расширение загрузится, но обновление конфигурации базы данных откажет', 'compile'));
  const ownUi = prop(text, 'InterfaceCompatibilityMode'), mainUi = prop(base, 'InterfaceCompatibilityMode');
  if (ownUi && mainUi && ownUi !== mainUi)
    out.push(error(lineOf('InterfaceCompatibilityMode'), 'Режим совместимости интерфейса расширения ' + ownUi + ' не совпадает с режимом основной конфигурации ' + mainUi + ': обновление конфигурации базы данных откажет', 'compile'));
  return out;
}

function rootRefs(index, text) {
  const out = [];
  const at = text.indexOf('<ChildObjects>');
  const head = at < 0 ? text : text.slice(0, at);
  for (const m of head.matchAll(/<([A-Za-z]+)>\s*([A-Za-z]+)\.([^<.\s]+)\s*<\/\1>/g)) {
    if (!TAG_DIR[m[2]]) continue;
    const list = objectNames(index, m[2]) || new Map();
    if (list.has(m[3].toLowerCase())) continue;
    out.push(error(lineAt(text, m.index), 'Объект ' + m[2] + '.' + m[3] + ' (' + m[1] + ') не найден в конфигурации', 'compile', { suggest: closestNames(m[3], [...list.values()]) }));
  }
  return out;
}

// Descriptors on disk the configuration does not list (a source that lists folders: source.list): the platform
// loads the dump without them.
function unlistedFiles(index, owner, plan) {
  const out = [];
  if (typeof index.source.list !== 'function') return out;
  const known = new Set(plan.objects.map((o) => (o.dir + '/' + o.name).toLowerCase()));
  for (const dir of Object.keys(DIR_TAGS)) {
    for (const file of index.source.list(owner, dir) || []) {
      if (!/\.xml$/i.test(file) || known.has((dir + '/' + file.slice(0, -4)).toLowerCase())) continue;
      out.push(error(1, 'Файл ' + dir + '/' + file + ' есть, а объект ' + DIR_TAGS[dir] + '.' + file.slice(0, -4) + ' не зарегистрирован в Configuration.xml (ChildObjects): платформа загрузит выгрузку без него', 'compile'));
    }
  }
  for (const o of plan.objects) {
    if (o.dir.split('/').pop() !== 'Subsystems') continue;
    const dir = o.dir + '/' + o.name + '/Subsystems';
    for (const file of index.source.list(owner, dir) || []) {
      if (!/\.xml$/i.test(file) || known.has((dir + '/' + file.slice(0, -4)).toLowerCase())) continue;
      out.push(error(1, 'Файл ' + dir + '/' + file + ' есть, а подсистема ' + file.slice(0, -4) + ' не перечислена в ' + o.dir + '/' + o.name + '.xml (ChildObjects): платформа загрузит выгрузку без неё', 'compile'));
    }
  }
  return out;
}

export function checkObject(index, { dir, name, owner = '', skipModules = false, openGlobals = false, spelling = null, platform = '' }) {
  const parts = objectParts(index, { dir, name, owner });
  const files = [], unchecked = [];
  const add = (path, kind, errors, parseErrors = []) => { if (errors.length || parseErrors.length) files.push({ path, kind, errors, parseErrors }); };
  if (!parts.text) throw new Error('Нет описания объекта: ' + parts.descriptor);

  // An object the configuration does not list: the platform loads the dump without it and says nothing.
  // A mounted external object reads as DataProcessors/<file name>.xml with the tag renamed; its own file says what it is.
  const external = isExternal(index.source.originalDescriptor?.(owner, parts.descriptor) ?? parts.text);
  const listed = !dir.includes('/') && !openGlobals && !external && index.source.read(owner, 'Configuration.xml') != null ?objectNames(index, DIR_TAGS[dir] || dir) || new Map() : null;
  if (listed && !listed.has(name.toLowerCase()))
    add(parts.descriptor, 'descriptor', [error(1, 'Объект ' + (DIR_TAGS[dir] || dir) + '.' + name + ' не зарегистрирован в Configuration.xml (ChildObjects): платформа загрузит выгрузку без него', 'compile')]);
  add(parts.descriptor, 'descriptor', recorderErrors(index, parts.text, dir, name, unchecked, parts.descriptor));
  add(parts.descriptor, 'descriptor', strayModules(index, owner, dir, name));
  // A borrowed command runs the module of the base one.
  if (dir === 'CommonCommands' && parts.text != null && !adoptedText(parts.text)) add(parts.descriptor, 'descriptor', commandModule(index, owner, name));
  for (const f of parts.forms) {
    const folder = f.xml.replace(/\/Ext\/Form\.xml$/, '');
    const d = /\/Forms\/[^/]+$/.test(folder) ? index.source.read(owner, folder + '.xml') : null;
    if (d) add(folder + '.xml', 'descriptor', childDescriptor(d, f.name));
  }
  for (const t of parts.templates) {
    const folder = t.rel.replace(/\/Ext\/Template\.xml$/, '');
    const d = /\/Templates\/[^/]+$/.test(folder) ? index.source.read(owner, folder + '.xml') : null;
    if (d) add(folder + '.xml', 'descriptor', childDescriptor(d, t.name));
  }

  add(parts.descriptor, 'descriptor', [...checkDescriptor(index, parts, { dir, name, owner }), ...loadRefusals(index, parts, { dir, name, owner }), ...(spelling ? descriptorSpelling(index, parts.text, name, spelling) : [])]);
  const predefined = dir + '/' + name + '/Ext/Predefined.xml';
  const predefinedText = index.source.read(owner, predefined);
  if (predefinedText) add(predefined, 'descriptor', checkPredefined(predefinedText));
  // A handler Form.xml names and the module lacks: reported at the line of Form.xml that names it.
  const formErrors = new Map(parts.forms.map((f) => [f.xml, []]));
  const formOf = new Map(parts.forms.filter((f) => f.module).map((f) => [f.module, f.xml]));
  let modules = 0, schemas = 0;
  for (const rel of skipModules ? [] : [...parts.modules, ...parts.forms.map((f) => f.module).filter(Boolean)]) {
    modules++;
    let r;
    try { r = staticCheck(index, { rel, owner, openGlobals, spelling }); } catch (err) { add(rel, 'module', [error(1, String(err.message || err), 'compile')]); continue; }
    const xml = formOf.get(rel);
    const moved = xml ? r.errors.filter((e) => e.formLine) : [];
    for (const e of moved) {
      const { formLine, ...rest } = e;
      formErrors.get(xml).push({ ...rest, line: formLine, col: 1, endCol: 0, method: '', path: xml,
        message: e.message.replace(/^(Не найден обработчик \S+) \((.*), Form\.xml:\d+\)$/, '$1 в модуле формы Ext/Form/Module.bsl ($2)') });
    }
    add(rel, 'module', moved.length ? r.errors.filter((e) => !e.formLine) : r.errors, r.parseErrors);
  }
  // What each form rule actually covered, for coverage.rules.
  const seen = { forms: 0, handlers: 0, unresolved: 0, extension: false, base: false, adopted: 0, references: 0, inherited: 0 };
  for (const f of parts.forms) {
    const xml = index.source.read(owner, f.xml);
    const links = xml ? checkFormLinks(index, { xml, rel: f.xml, owner }) : { errors: [], unchecked: [] };
    unchecked.push(...links.unchecked);
    if (xml) {
      seen.forms++; seen.handlers += links.handlers || 0; seen.unresolved += links.inherited || 0; seen.references += links.references || 0;
      if (links.extension) seen.extension = true; if (links.baseAvailable) seen.base = true; if (links.adopted) seen.adopted++;
    }
    add(f.xml, 'form', [...formErrors.get(f.xml).filter(e => !/^Не найден обработчик /.test(e.message)), ...links.errors, ...(xml ? checkFormPaths(index, xml) : []), ...(xml ? hierarchyPaths(index, xml, owner) : []),
      ...(xml && !openGlobals && (!links.extension || links.baseAvailable) ? listQueries(index, xml) : []), ...(xml && spelling ? formSpelling(index, xml, parts.text, spelling) : [])]);
    // A borrowed form runs the base module even when its extension has no module.
    const inheritedModule = f.xml.replace(/\/Ext\/Form\.xml$/, '/Ext/Form/Module.bsl');
    if (!skipModules && owner && index.source.read('', inheritedModule) != null) {
      const base = staticCheck(index, { rel: inheritedModule, openGlobals });
      const errors = base.errors.filter(e => e.source === 'form' && !e.formLine);
      add(inheritedModule, 'inherited-form-module', errors);
      modules++; seen.inherited++;
    }
    const folder = f.xml.replace(/\/Ext\/Form\.xml$/, '');
    if (spelling && /\/Forms\/[^/]+$/.test(folder)) { const d = index.source.read(owner, folder + '.xml'); if (d) add(folder + '.xml', 'descriptor', descriptorSpelling(index, d, '', spelling)); }
  }
  if (seen.extension && seen.forms && !skipModules && (!owner || !seen.base))
    unchecked.push({ path: parts.descriptor, reason: 'Base form modules are not checked against the extension forms: base configuration is absent (pass base).' });
  // A template's name and synonym are in its own description (Templates/Х.xml), not the object's.
  for (const t of spelling ? parts.templates : []) {
    const rel = t.rel.replace(/\/Ext\/Template\.xml$/, '.xml');
    if (!/\/Templates\/[^/]+\.xml$/.test(rel)) continue;
    const d = index.source.read(owner, rel);
    if (d) add(rel, 'descriptor', descriptorSpelling(index, d, '', spelling));
  }
  const spreadsheets = [];
  for (const t of parts.templates) {
    const xml = index.source.read(owner, t.rel);
    if (!xml) continue;
    if (/DataCompositionSchema/.test(t.type) || /<DataCompositionSchema[\s>]/.test(xml.slice(0, 2000))) {
      schemas++;
      add(t.rel, 'schema', checkDcs(xml, queryMeta(index)).map((e) => {
        const x = error(e.line, e.message, 'runtime', e.severity ? { severity: e.severity, certain: false } : {});
        if (e.candidates) { const s = closestNames(e.name || '', e.candidates()); if (s.length) x.suggest = s; }
        return x;
      }));
    } else if (/SpreadsheetDocument/.test(t.type) || /<document[\s>]/.test(xml.slice(0, 2000))) spreadsheets.push(t.rel);
  }
  const forms = parts.forms.map((f) => f.xml).filter((rel) => exists(index, owner, rel));
  // What the platform does not read in the object's XML: its descriptor, the forms and templates with their descriptors.
  const xmlFiles = [parts.descriptor, predefined];
  for (const f of parts.forms) xmlFiles.push(f.xml.replace(/\/Ext\/Form\.xml$/, '.xml'), f.xml);
  for (const t of parts.templates) xmlFiles.push(t.rel.replace(/\/Ext\/Template\.xml$/, '.xml'), t.rel);
  for (const extra of ['Rights.xml', 'CommandInterface.xml']) xmlFiles.push(dir + '/' + name + '/Ext/' + extra);
  for (const [rel, errors] of platformRefusals(index, owner, xmlFiles, platform, unchecked)) add(rel, rel === parts.descriptor || /\/(?:Forms|Templates)\/[^/]+\.xml$/.test(rel) ? 'descriptor' : /\/Form\.xml$/.test(rel) ? 'form' : 'platform', errors);
  for (const [folder, filename] of [['Roles', 'Rights.xml'], ['Subsystems', 'CommandInterface.xml'], ['XDTOPackages', 'Package.xml']]) if (dir.split('/').pop() === folder) {
    const rel = dir + '/' + name + '/Ext/' + filename, text = index.source.read(owner, rel);
    if (text == null) continue;
    if (filename !== 'Package.xml') add(rel, 'references', objectReferenceErrors(index, text, owner, filename));
    unchecked.push({ path: rel, reason: filename === 'Package.xml' ? 'This XML payload has no semantic validator.' : 'Metadata references checked; full platform schema, rights/RLS and interface behavior are not validated.' });
  }
  return { files, spreadsheets, forms, unchecked,
    coverage: { scope: 'object', validation: 'source-static; metadata properties are not a full platform schema check',
      rules: formRules(seen, { skipModules, owner }) },
    checked: { modules, forms: forms.length, schemas, spreadsheets: spreadsheets.length,
    other_templates: parts.templates.length - schemas - spreadsheets.length, predefined_file: !!predefinedText } };
}

/* Coverage of the form rules: checked, partial (part left unresolved, also listed
 * in unchecked), skipped or not-applicable, with the reason when not checked. */
function formRules(seen, { skipModules, owner }) {
  const rule = (status, extra = {}) => ({ status, ...extra });
  const noForms = rule('not-applicable', { reason: 'No managed form layout.' });
  const noBase = 'Base configuration is absent (pass base).';
  return {
    form_handler_bindings: !seen.forms ? noForms
      : seen.unresolved ? rule('partial', { forms: seen.forms, handlers: seen.handlers, unresolved: seen.unresolved, reason: noBase + ' Handlers missing from the extension module are not resolved.' })
        : rule('checked', { forms: seen.forms, handlers: seen.handlers }),
    extension_form_links: !seen.extension ? rule('not-applicable', { reason: 'Not an extension.' })
      : !seen.adopted ? rule('not-applicable', { reason: 'No adopted forms.' })
        : !seen.base ? rule('partial', { adopted: seen.adopted, reason: noBase + ' ExtendedConfigurationObject is checked for presence and format only.' })
          : rule('checked', { adopted: seen.adopted }),
    predefined_references: !seen.extension ? rule('not-applicable', { reason: 'Not an extension: base values need no borrowing.' })
      : !seen.forms ? noForms : rule('checked', { references: seen.references }),
    inherited_form_module: !seen.extension ? rule('not-applicable', { reason: 'Not an extension.' })
      : !seen.forms ? noForms
        : skipModules ? rule('skipped', { reason: 'Modules are skipped.' })
          : !owner || !seen.base ? rule('skipped', { reason: noBase })
            : rule('checked', { modules: seen.inherited }),
  };
}

// Named references only: UUID commands belong to the platform's own command catalog.
function objectReferenceErrors(index, text, owner, filename) {
  // Keep offsets while ignoring text that is not XML markup.
  const markup = text.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g, s => s.replace(/[^\r\n]/g, ' '));
  const out = [], seen = new Set(), dirs = Object.fromEntries(Object.entries(DIR_TAGS).map(([dir, tag]) => [tag, dir]));
  const read = rel => index.source.read(owner, rel) ?? (owner ? index.source.read('', rel) : null);
  const inExtension = filename === 'CommandInterface.xml' && /<ConfigurationExtensionPurpose>/.test(index.source.read(owner, 'Configuration.xml') || '');
  function check(reference, offset) {
    const value = reference.trim().replace(/&#(x[0-9a-f]+|[0-9]+);/gi, (_, code) => {
      const n = code[0].toLowerCase() === 'x' ? parseInt(code.slice(1), 16) : Number(code);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '\ufffd';
    }).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    if (!value || /^\d*:[0-9a-f-]{36}$/i.test(value) || seen.has(value)) return;
    seen.add(value);
    const p = value.split('.'), kind = p.shift(), name = p.shift();
    let message = '';
    if (kind === 'Configuration') {
      const config = read('Configuration.xml'), own = config && /<Name>([^<]+)<\/Name>/.exec(config);
      if (name && own && own[1] !== name) message = 'объект не найден в конфигурации';
    } else if (dirs[kind] && name) {
      const names = objectNames(index, kind);
      let rel = dirs[kind] + '/' + name, xml = read(rel + '.xml');
      if (names ? !names.has(name.toLowerCase()) : !xml) message = 'объект не найден в конфигурации';
      // The command interface of an extension names what the extension has: an object of the base it does not
      // borrow is an unknown command to the import («Неизвестная команда»), a standard one (OpenList) as well.
      else if (inExtension && index.source.read(owner, rel + '.xml') == null) message = 'объект не заимствован в расширение: заимствуйте его (borrow_object ' + rel + '.xml), иначе платформа не загрузит расширение';
      else if (xml) {
        const descriptor = xml;
        while (p.length >= 2 && !message) {
          const member = p.shift(), memberName = p.shift();
          if (member === 'Subsystem') {
            const listed = [...xml.matchAll(/<Subsystem>([^<]+)<\/Subsystem>/g)].some(m => m[1].trim().toLowerCase() === memberName.toLowerCase());
            rel += '/Subsystems/' + memberName; xml = read(rel + '.xml');
            if (!listed || !xml) message = 'подчинённая подсистема ' + memberName + ' не найдена';
          } else if (member === 'Command' && !childNames(descriptor).Command.some(n => n.toLowerCase() === memberName.toLowerCase()))
            message = inExtension && childNames(index.source.read('', dirs[kind] + '/' + name + '.xml') || '').Command.some(n => n.toLowerCase() === memberName.toLowerCase())
              ? 'команда ' + memberName + ' не заимствована в расширение: заимствуйте её (borrow_member на ' + dirs[kind] + '/' + name + '.xml, node_id=Command.' + memberName + '), иначе платформа не загрузит расширение («Неизвестная команда»)'
              : 'команда ' + memberName + ' не найдена у объекта';
        }
      }
    }
    if (message) out.push(error(lineAt(text, offset), value + ': ' + message, 'compile'));
  }
  if (filename === 'Rights.xml') {
    for (const m of markup.matchAll(/<(?:[\w.-]+:)?object\b[^>]*>[\s\S]*?<(?:[\w.-]+:)?name\b[^>]*>([^<]+)<\/(?:[\w.-]+:)?name>/g)) check(m[1], m.index);
  } else {
    for (const m of markup.matchAll(/<(?:[\w.-]+:)?(?:Command|Value)\b[^>]*\bname=["']([^"']+)["']/g)) check(m[1], m.index);
    for (const m of markup.matchAll(/<(?:[\w.-]+:)?Subsystem\b[^>]*>([^<]+)<\/(?:[\w.-]+:)?Subsystem>/g)) check(m[1], m.index);
  }
  return out;
}

// Typos in names and synonyms (identifier-spelling.mjs) of a descriptor: never certain, an object's own
// name no proof of its words (exclude).
function descriptorSpelling(index, text, exclude, spelling) {
  const lexicon = configSpellLexicon(index).without(exclude ? [exclude] : []);
  return metadataSpelling(text, { lexicon, spell: spelling.spell || null }).map((f) => spellingError(f.line, f.message, f));
}

// Typos in the names a form declares: its attributes and commands (its items take theirs from them).
function formSpelling(index, xml, objectText, spelling) {
  const names = [];
  for (const m of xml.matchAll(/<(Attribute|Command) name="([^"]+)"/g)) names.push({ name: m[2], line: lineAt(xml, m.index) });
  if (!names.length) return [];
  const lexicon = configSpellLexicon(index);
  // The object's own names: a form's attribute repeats them.
  const own = new SpellLexicon(lexicon);
  for (const m of String(objectText || '').matchAll(/<Name>([^<]+)<\/Name>/g)) own.addName(m[1]);
  return suspectNames(names, { lexicon: own, spell: spelling.spell || null })
    .map((f) => spellingError(f.line, 'Возможна опечатка в имени ' + f.name + ': ' + f.word + ' → ' + f.to, { suggest: [f.fixed], basis: f.basis }));
}

const spellingError = (line, message, f) => error(line, message, 'spelling', { source: 'spelling', certain: false, context: ['опечатка'], severity: 'info',
  suggest: f.suggest || [], basis: f.basis });

/* The platform check (tools/platform-compat-core.mjs as platform-compat.js, globalThis.PlatformCompat) of XML files:
 * what the platform asked for (platform) or the one of each file's format refuses to load — elements its model does not
 * declare, values it does not have, a newer format or compatibility mode. The model of a platform is the script
 * platform-xdto-<platform>.js (globalThis.PlatformXdto), loaded by the host's globalThis.PlatformXdtoLoad(platform).
 * Without them the check is listed in unchecked. → [[rel, errors]] */
function platformRefusals(index, owner, rels, platform, unchecked) {
  const g = typeof globalThis !== 'undefined' ? globalThis : {}, compat = g.PlatformCompat, out = [], seen = new Set();
  const skip = (reason) => { if (unchecked && !unchecked.some((u) => u.reason === reason)) unchecked.push({ path: rels[0], reason }); };
  if (!compat) { skip('The platform check (what the platform does not load) is not shipped with this host: platform-compat.js.'); return out; }
  const target = platform ? compat.platformOf(platform) : null;
  let own = '';
  for (const rel of rels) {
    if (!rel || seen.has(rel) || !/\.xml$/i.test(rel)) continue;
    seen.add(rel);
    let text = index.source.read(owner, rel);
    if (text == null) continue;
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    // A template has no format of its own: the object's (its descriptor comes first).
    const format = compat.formatOf(text);
    if (format && !own) own = format;
    const p = target || compat.platformOfFormat(format || own || descriptorFormat(index, owner, rel));
    if (!(g.PlatformXdto && g.PlatformXdto[p.platform]) && typeof g.PlatformXdtoLoad === 'function') { try { g.PlatformXdtoLoad(p.platform); } catch { /* listed below */ } }
    const model = compat.modelOfSnapshots(g.PlatformXdto, p.platform);
    if (!model) { skip('The XDTO model of ' + p.platform + ' is not shipped with this host (platform-xdto-' + p.platform + '.js): what it does not load is not checked.'); continue; }
    let problems;
    try { problems = compat.checkXml(text, { platform: p, model, file: rel }).problems; } catch { continue; } // malformed XML: reported by the other checks
    if (problems.length) out.push([rel, problems.map((x) => error(x.line || 1, p.platform + ' не загрузит: ' + x.message + (x.path ? ' (' + x.path + ')' : ''), 'platform'))]);
  }
  return out;
}
/* The format of the dump around a file without one: Configuration.xml of its owner. */
function descriptorFormat(index, owner) {
  const text = index.source.read(owner, 'Configuration.xml');
  return (text && (/<MetaDataObject\b[^>]*\sversion="([^"]+)"/.exec(text) || [])[1]) || '';
}

const error = (line, message, kind, extra = {}) => ({ line, col: 1, endCol: 0, message, kind, method: '', source: 'config', certain: true, context: [], ...extra });

// A type of the configuration in an object of no base: nothing to check it against, and a build in a base without
// the object refuses the file. A warning, once per type, so a clean answer does not read as «the type exists».
const unboundType = (line, kind, name, attr) => error(line, 'Тип ' + kind + '.' + name + (attr ? ' (' + attr + ')' : '')
  + ': конфигурация не привязана, существование объекта не проверено', 'compile',
  { certain: false, severity: 'warning', context: ['без базы: сборка в базе без этого объекта откажет; передайте params.base'] });

// The descriptor: types of the configuration's objects, forms and templates on disk, default forms.
function checkDescriptor(index, parts, { dir, name, owner }) {
  const text = parts.text;
  const out = [];
  const seen = new Set();
  for (const m of text.matchAll(/<v8:Type(?:Set)?(?:\s[^>]*)?>cfg:([A-Za-z]+?)(Ref|Object|Manager|Selection|List|RecordSet|RecordKey|RecordManager|TabularSection|TabularSectionRow)?\.([^<\s.]+)[^<\s]*<\/v8:Type(?:Set)?>/g)) {
    const kind = TYPE_KINDS[m[1]];
    if (!kind) continue;
    // null: no configuration at hand (an external object of no base); an empty list: none of the kind.
    const list = objectNames(index, kind[0]);
    if (list && list.has(m[3].toLowerCase())) continue;
    const key = m[1] + '.' + m[3];
    if (seen.has(key)) continue;
    seen.add(key);
    const attr = attributeAt(text, m.index);
    if (!list) { out.push(unboundType(lineAt(text, m.index), kind[1], m[3], attr)); continue; }
    out.push(error(lineAt(text, m.index), 'Тип ' + kind[1] + '.' + m[3] + (attr ? ' (' + attr + ')' : '') + ': объект не найден в конфигурации', 'compile',
      { suggest: closestNames(m[3], [...list.values()]) }));
  }
  const forms = new Set();
  for (const f of parts.forms) {
    forms.add(f.name.toLowerCase());
    // A borrowed common form keeps the base layout until it is changed: the Designer writes no Form.xml for it.
    if (!adoptedCommonForm(dir, text) && !existsAny(index, owner, f.xml.replace(/\/Ext\/Form\.xml$/, ''), FORM_FILES)) out.push(error(lineAt(text, text.indexOf('<Form>' + f.name + '</Form>')), 'Форма ' + f.name + ' описана, а файла ' + f.xml + ' нет', 'compile'));
  }
  for (const t of parts.templates) {
    if (!existsAny(index, owner, t.rel.replace(/\/Ext\/Template\.xml$/, ''), TEMPLATE_FILES)) out.push(error(lineAt(text, text.indexOf('<Template>' + t.name + '</Template>')), 'Макет ' + t.name + ' описан, а файла ' + t.rel + ' нет', 'compile'));
  }
  // Default forms: Document.Заказ.Form.Х of this object, CommonForm.Х of the configuration.
  const kind = DIR_KIND[dir];
  for (const m of text.matchAll(/<(Default\w*Form|Auxiliary\w*Form)>([^<]+)<\/\1>/g)) {
    const ref = m[2].trim();
    const own = new RegExp('^(?:External)?' + kind + '\\.' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\.Form\\.(.+)$').exec(ref);
    const common = /^CommonForm\.(.+)$/.exec(ref);
    if (own && !forms.has(own[1].toLowerCase())) out.push(error(lineAt(text, m.index), 'Форма по умолчанию ' + own[1] + ' (' + m[1] + ') не найдена у объекта', 'compile', { suggest: closestNames(own[1], parts.forms.map((f) => f.name)) }));
    if (common) { const list = objectNames(index, 'CommonForms'); if (list && list.size && !list.has(common[1].toLowerCase())) out.push(error(lineAt(text, m.index), 'Общая форма ' + common[1] + ' (' + m[1] + ') не найдена', 'compile')); }
  }
  // The main schema references a template of its report.
  const templates = new Map(parts.templates.map((t) => [t.name.toLowerCase(), t.type]));
  for (const m of text.matchAll(/<(MainDataCompositionSchema|MainAnalyticsSystemSchema)>([^<]+)<\/\1>/g)) {
    const own = new RegExp('^(?:External)?' + kind + '\\.' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\.Template\\.(.+)$').exec(m[2].trim());
    const analytics = m[1] === 'MainAnalyticsSystemSchema';
    if (!own) {
      if (analytics) out.push(error(lineAt(text, m.index), 'Основная схема системы аналитики должна ссылаться на макет этого отчёта', 'compile'));
      continue;
    }
    const type = templates.get(own[1].toLowerCase());
    const schema = analytics ? 'Основная схема системы аналитики' : 'Основная схема компоновки данных';
    if (type === undefined) out.push(error(lineAt(text, m.index), schema + ' ' + own[1] + ' не найдена среди макетов объекта', 'compile', { suggest: closestNames(own[1], parts.templates.map((t) => t.name)) }));
    else if (analytics && type && type !== 'AnalyticsSystemSchema') out.push(error(lineAt(text, m.index), schema + ' ' + own[1] + ' должна ссылаться на макет типа AnalyticsSystemSchema', 'compile'));
  }
  // A form's or template's description beside its folder (Forms/Х.xml, Templates/Х.xml): the dump does not load
  // without it.
  for (const f of parts.forms) {
    const folder = f.xml.replace(/\/Ext\/Form\.xml$/, '');
    if (!/\/Forms\/[^/]+$/.test(folder) || !existsAny(index, owner, folder, FORM_FILES) || exists(index, owner, folder + '.xml')) continue;
    out.push(error(lineAt(text, text.indexOf('<Form>' + f.name + '</Form>')), 'Форма ' + f.name + ' описана, а файла описания ' + folder + '.xml нет', 'compile'));
  }
  for (const t of parts.templates) {
    const folder = t.rel.replace(/\/Ext\/Template\.xml$/, '');
    if (!/\/Templates\/[^/]+$/.test(folder) || !existsAny(index, owner, folder, TEMPLATE_FILES) || exists(index, owner, folder + '.xml')) continue;
    out.push(error(lineAt(text, text.indexOf('<Template>' + t.name + '</Template>')), 'Макет ' + t.name + ' описан, а файла описания ' + folder + '.xml нет', 'compile'));
  }
  // A form or template registered twice.
  const at = text.indexOf('<ChildObjects>');
  if (at >= 0) {
    const once = new Set();
    for (const m of text.slice(at).matchAll(CHILD_NAMES)) {
      const key = m[1] + ':' + m[2].trim().toLowerCase();
      if (once.has(key)) out.push(error(lineAt(text, at + m.index), (m[1] === 'Form' ? 'Повторно описана форма ' : 'Повторно описан макет ') + m[2].trim(), 'compile'));
      once.add(key);
    }
  }
  const descriptor = index.source.originalDescriptor?.(owner, parts.descriptor) ?? text;
  // The descriptor as the object editor reads it (workbench-spec-metadata.js, where loaded): its structure, the
  // properties its kind has, flags and choices within their values, lists of objects written as lists.
  const spec = globalThis.WorkbenchSpec && globalThis.WorkbenchSpec.metadata;
  if (spec && spec.check) {
    // The external object is mounted as a configuration object for symbol resolution.
    try { for (const d of spec.check(descriptor)) out.push(specError(descriptor, d)); }
    catch (e) { out.push(error(1, 'Описание объекта не прочитано: ' + String((e && e.message) || e), 'compile')); }
  }
  out.push(...descriptorTypeNames(text));
  out.push(...fileName(descriptor, name));
  out.push(...commandGroup(index, text, dir));
  out.push(...methodRef(index, text, dir));
  out.push(...subscription(text, dir));
  out.push(...objectRefs(index, text));
  out.push(...attributeNames(text, dir));
  return out;
}

// A common command belongs to a group of the command interface, one of the platform's or a command group of the
// configuration: the platform refuses a command of no group or of an unknown one.
const COMMAND_GROUPS = ['NavigationPanelImportant', 'NavigationPanelOrdinary', 'NavigationPanelSeeAlso', 'ActionsPanelCreate', 'ActionsPanelReports',
  'ActionsPanelTools', 'FormNavigationPanelImportant', 'FormNavigationPanelGoTo', 'FormNavigationPanelSeeAlso', 'FormCommandBarImportant', 'FormCommandBarCreateBasedOn'];
// A common command runs its module's ОбработкаКоманды: one without the module does nothing (two production
// configurations have none such). The module is asked of the source; a source that cannot say stays silent.
function commandModule(index, owner, name) {
  const rel = 'CommonCommands/' + name + '/Ext/CommandModule.bsl';
  if (index.source.read(owner, rel) != null) return [];
  if (typeof index.source.list === 'function' && index.source.list(owner, 'CommonCommands/' + name + '/Ext').some((f) => /^CommandModule\.bsl$/i.test(f))) return [];
  return [error(1, 'У общей команды нет модуля (' + rel + '): команда ничего не выполнит', 'runtime', { severity: 'warning', certain: false })];
}

function commandGroup(index, text, dir) {
  if (dir !== 'CommonCommands') return [];
  const m = /<Group\s*\/>|<Group>([^<]*)<\/Group>/.exec(text);
  if (!m) return [];
  const value = (m[1] || '').trim(), line = lineAt(text, m.index);
  if (!value) return [error(line, 'У общей команды не указана группа (Group): платформа не загрузит выгрузку', 'compile')];
  const own = /^CommandGroup\.(.+)$/.exec(value);
  if (own) {
    const list = objectNames(index, 'CommandGroup');
    return !list || list.has(own[1].toLowerCase()) ? [] : [error(line, 'Группа команд ' + own[1] + ' (Group) не найдена в конфигурации', 'compile', { suggest: closestNames(own[1], [...list.values()]) })];
  }
  return COMMAND_GROUPS.includes(value) ? [] : [error(line, 'Неизвестная группа команды «' + value + '» (Group): допустимо ' + COMMAND_GROUPS.join(', ') + ' или CommandGroup.Имя', 'compile', { suggest: closestNames(value, COMMAND_GROUPS) })];
}

// The method a scheduled job runs and a subscription calls: CommonModule.Модуль.Метод of a module the configuration
// has (the platform refuses another shape and an unknown module); a method the module lacks loads and fails at the run.
const METHOD_REFS = { ScheduledJobs: 'MethodName', EventSubscriptions: 'Handler' };
function methodRef(index, text, dir) {
  const tag = METHOD_REFS[dir];
  const m = tag && new RegExp('<' + tag + '>([^<]*)</' + tag + '>').exec(text);
  if (!m || !m[1].trim()) return [];
  const value = m[1].trim(), line = lineAt(text, m.index);
  const parts = /^CommonModule\.([^.\s]+)\.([^.\s]+)$/.exec(value);
  if (!parts) return [error(line, 'Метод «' + value + '» (' + tag + '): ожидается CommonModule.Модуль.Метод', 'compile')];
  const modules = objectNames(index, 'CommonModule');
  if (!modules) return [];
  if (!modules.has(parts[1].toLowerCase())) return [error(line, 'Общий модуль ' + parts[1] + ' (' + tag + ') не найден в конфигурации', 'compile', { suggest: closestNames(parts[1], [...modules.values()]) })];
  const code = index.staticNames.read('CommonModules/' + modules.get(parts[1].toLowerCase()) + '/Ext/Module.bsl');
  if (code == null) return [];
  const declared = new RegExp('(?:^|[^\\p{L}\\p{N}_])(?:Процедура|Функция|Procedure|Function)\\s+' + parts[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\([^)]*\\)\\s*(Экспорт|Export)?', 'iu').exec(code);
  if (!declared) return [error(line, 'В общем модуле ' + parts[1] + ' нет метода ' + parts[2] + ' (' + tag + ')', 'runtime', { severity: 'warning', certain: false })];
  if (!declared[1]) return [error(line, 'Метод ' + parts[2] + ' общего модуля ' + parts[1] + ' (' + tag + ') не экспортный', 'runtime', { severity: 'warning', certain: false })];
  return [];
}

// A subscription names its source and its event: the platform refuses one without them, and reads an event it does
// not know as none.
const SUBSCRIPTION_EVENTS = ['OnWrite', 'BeforeWrite', 'BeforeDelete', 'FormGetProcessing', 'Filling', 'Posting', 'OnSetNewNumber', 'UndoPosting',
  'FillCheckProcessing', 'OnCopy', 'OnSetNewCode', 'ChoiceDataGetProcessing', 'PresentationFieldsGetProcessing', 'PresentationGetProcessing',
  'OnSendNodeDataToSlave', 'OnSendDataToMaster', 'OnSendDataToSlave', 'OnReceiveDataFromMaster', 'OnReceiveDataFromSlave'];
function subscription(text, dir) {
  if (dir !== 'EventSubscriptions') return [];
  const out = [];
  const source = /<Source\s*\/>|<Source>([\s\S]*?)<\/Source>/.exec(text);
  if (source && !/<v8:Type(?:Set)?>/.test(source[1] || '')) out.push(error(lineAt(text, source.index), 'У подписки на событие не задан источник (Source): платформа не загрузит выгрузку', 'compile'));
  const event = /<Event\s*\/>|<Event>([^<]*)<\/Event>/.exec(text);
  const value = event ? (event[1] || '').trim() : '';
  if (event && !value) out.push(error(lineAt(text, event.index), 'У подписки на событие не задано событие (Event): платформа не загрузит выгрузку', 'compile'));
  else if (event && !SUBSCRIPTION_EVENTS.includes(value)) out.push(error(lineAt(text, event.index), 'Событие подписки «' + value + '» не встречается среди событий платформы: она прочитает его как незаданное', 'compile',
    { severity: 'warning', certain: false, suggest: closestNames(value, SUBSCRIPTION_EVENTS) }));
  return out;
}

// The module files an object's Ext folder holds: a module under another name is not loaded and the platform says nothing.
const MODULE_FILES = ['ObjectModule.bsl', 'ManagerModule.bsl', 'RecordSetModule.bsl', 'ValueManagerModule.bsl', 'Module.bsl', 'CommandModule.bsl'];
function strayModules(index, owner, dir, name) {
  if (typeof index.source.list !== 'function') return [];
  return (index.source.list(owner, dir + '/' + name + '/Ext') || []).filter((f) => /\.bsl$/i.test(f) && !MODULE_FILES.includes(f))
    .map((f) => error(1, 'Файл ' + dir + '/' + name + '/Ext/' + f + ' не является модулем объекта (' + MODULE_FILES.join(', ') + '): платформа его не загрузит', 'compile', { severity: 'warning', certain: false }));
}

// An external data processor or report: its file is named freely and no configuration lists it.
const isExternal = (text) => /<External(?:DataProcessor|Report)[\s>]/.test(text.slice(0, 3000));
const specError = (text, d) => error(lineAt(text, d.at), d.message, 'compile', d.level === 'warning' ? { severity: 'warning', certain: false } : {});

// A type name the platform does not know (form-validate.js, where loaded): xs:decimall, cfg:CatalogReff.Х.
function descriptorTypeNames(text) {
  const issue = globalThis.FormValidate && globalThis.FormValidate.typeNameIssue;
  const out = [], seen = new Set();
  if (!issue) return out;
  for (const m of text.matchAll(/<v8:Type(?:Set)?(?:\s[^>]*)?>([^<]+)<\/v8:Type(?:Set)?>/g)) {
    const message = issue(m[1]);
    if (!message || seen.has(m[1])) continue;
    seen.add(m[1]);
    const attr = attributeAt(text, m.index);
    out.push(error(lineAt(text, m.index), message + (attr ? ' (' + attr + ')' : ''), 'compile'));
  }
  return out;
}

// The object's own Properties come first in its descriptor; a borrowed object's start with ObjectBelonging, so
// the first <Properties><Name> of the text may be a member's.
function ownNameMatch(text) {
  const at = text.indexOf('<Properties>');
  return at < 0 ? null : /^<Properties>(?:(?!<\/Properties>)[\s\S])*?<Name>([^<]*)<\/Name>/.exec(text.slice(at));
}
const ownName = (text) => ((ownNameMatch(text) || [])[1] || '').trim();
function ownProperties(text) {
  const at = text.indexOf('<Properties>'), end = at < 0 ? -1 : text.indexOf('</Properties>', at);
  return end < 0 ? '' : text.slice(at, end);
}
const adoptedText = (text) => /<ObjectBelonging>\s*Adopted\s*<\/ObjectBelonging>/.test(ownProperties(String(text || '')));
const adoptedCommonForm = (dir, text) => String(dir).split('/').pop() === 'CommonForms' && adoptedText(text);
// The format of a dump file: the version of its root element (2.20 → '2.20'), not of the XML declaration.
const fileVersion = (text) => (/<[A-Za-z][\w:]*\b[^>]*?\sversion="(\d+\.\d+)"/.exec(String(text || '').replace(/^\uFEFF?<\?xml[^>]*\?>/, '').slice(0, 4096)) || [])[1] || '';
const versionRank = (v) => { const m = /^(\d+)\.(\d+)$/.exec(v || ''); return m ? Number(m[1]) * 100 + Number(m[2]) : 0; };

// What the import of a dump refuses although each file reads as XML — each seen refused by the platform
// (8.3.27 and 8.5.1 loads of extensions), named here before a load of minutes says only «Ошибка загрузки».
const MODULE_PROPERTY = { 'ObjectModule.bsl': 'ObjectModule', 'ManagerModule.bsl': 'ManagerModule', 'RecordSetModule.bsl': 'RecordSetModule',
  'ValueManagerModule.bsl': 'ValueManagerModule', 'Module.bsl': 'Module', 'CommandModule.bsl': 'CommandModule' };
const FILL_TYPES = ['xs:decimal', 'xs:string', 'xs:boolean', 'xs:dateTime'];
function loadRefusals(index, parts, { dir, name, owner }) {
  const text = parts.text, out = [], kind = dir.split('/').pop(), adopted = adoptedText(text), version = fileVersion(text);
  const nameLine = () => { const m = ownNameMatch(text); return m ? lineAt(text, text.indexOf('<Properties>') + m[0].lastIndexOf('<Name>')) : 1; };
  // A module of a borrowed object is declared in its InternalInfo (2.19 and later): a file alone is not loaded,
  // and the whole load fails without naming it.
  if (adopted && versionRank(version) >= 219) {
    const states = new Set([...text.split('<Properties>')[0].matchAll(/<xr:Property>\s*([^<\s]+)\s*<\/xr:Property>/g)].map((m) => m[1]));
    for (const [file, property] of Object.entries(MODULE_PROPERTY)) {
      if (states.has(property) || index.source.read(owner, dir + '/' + name + '/Ext/' + file) == null) continue;
      out.push(error(1, 'Модуль Ext/' + file + ' есть, а в описании заимствованного объекта он не объявлен (InternalInfo, xr:PropertyState ' + property
        + '): платформа не загрузит расширение; объявите его — add_interceptor на метод модуля или borrow_object с modules', 'compile'));
    }
  }
  // A widened type is MultiState with xr:ExtendedProperty / xr:ExtendValue. Written by hand as Extended with a plain
  // <Type>, it loads without a message and the platform ignores the added types.
  if (kind !== 'StyleItems') for (const m of text.matchAll(/<xr:Property>\s*(Type|Source|CommandParameterType)\s*<\/xr:Property>\s*<xr:State>\s*Extended\s*<\/xr:State>/g)) {
    const from = text.indexOf('<Properties>', m.index), to = from < 0 ? -1 : text.indexOf('</Properties>', from), own = to < 0 ? '' : text.slice(from, to);
    const node = new RegExp('<' + m[1] + '\\b[^>]*>').exec(own);
    if (!node || /ExtendedProperty/.test(node[0]) || !/<ObjectBelonging>\s*Adopted\s*</.test(own)) continue;
    const member = (/<Name>([^<]*)<\/Name>/.exec(own) || [])[1] || '';
    out.push(error(lineAt(text, from + node.index), 'Расширение типа ' + (member ? member + ' ' : '') + 'записано как State Extended с обычным <' + m[1] + '>: платформа загрузит его без ошибки и не добавит типы; '
      + 'нужны State MultiState и <' + m[1] + ' xsi:type="xr:ExtendedProperty"> с xr:ExtendValue — верните тип основной конфигурации, уберите эту пометку и задайте добавляемые типы через set_property ' + m[1], 'runtime'));
  }
  // An information register of its own needs a dimension, a resource or an attribute.
  if (!adopted && kind === 'InformationRegisters' && !/<(?:Dimension|Resource|Attribute)\s+uuid=/.test(text))
    out.push(error(nameLine(), 'Регистр сведений без измерений, ресурсов и реквизитов: платформа не загрузит выгрузку', 'compile'));
  // The fill value of a member is a value of its type: 0 (xs:decimal) of a string or a reference fails the import.
  // An empty one (<FillValue xsi:type="xs:string"/>) is what the Designer writes for a reference: no value at all.
  for (const m of text.matchAll(/<FillValue\b[^>]*\bxsi:type="(xs:\w+)"[^>]*?(?:\/>|>([^<]*)<\/FillValue>)/g)) {
    if (!FILL_TYPES.includes(m[1]) || !String(m[2] || '').trim()) continue;
    const from = text.lastIndexOf('<Properties>', m.index), to = text.indexOf('</Properties>', m.index);
    const type = from < 0 || to < 0 ? null : /<Type>([\s\S]*?)<\/Type>/.exec(text.slice(from, m.index));
    if (!type || /<v8:TypeSet>/.test(type[1]) || new RegExp('<v8:Type>\\s*' + m[1] + '\\s*</v8:Type>').test(type[1])) continue;
    const member = (/<Name>([^<]*)<\/Name>/.exec(text.slice(from, m.index)) || [])[1] || '';
    out.push(error(lineAt(text, m.index), 'Значение заполнения ' + (member ? member + ' ' : '') + 'типа ' + m[1] + ', а в типе реквизита его нет: платформа не загрузит выгрузку; укажите <FillValue xsi:nil="true"/> или значение его типа', 'compile'));
  }
  // One format for the whole dump: a file of another version fails the load («Версия формата загружаемого файла …
  // отличается от версии формата ранее загруженных файлов»).
  const dump = fileVersion(index.source.read(owner, 'Configuration.xml')) || version;
  const files = [[parts.descriptor, text]];
  for (const f of parts.forms) { const folder = f.xml.replace(/\/Ext\/Form\.xml$/, ''); files.push([f.xml, null]); if (/\/Forms\/[^/]+$/.test(folder)) files.push([folder + '.xml', null]); }
  for (const t of parts.templates) { const folder = t.rel.replace(/\/Ext\/Template\.xml$/, ''); if (/\/Templates\/[^/]+$/.test(folder)) files.push([folder + '.xml', null]); }
  for (const file of ['Predefined.xml', 'CommandInterface.xml', 'Rights.xml', 'Help.xml', 'Content.xml']) files.push([dir + '/' + name + '/Ext/' + file, null]);
  const seen = new Set();
  for (const [rel, given] of files) {
    if (seen.has(rel)) continue;
    seen.add(rel);
    const own = given != null ? given : index.source.read(owner, rel), v = fileVersion(own);
    if (dump && v && v !== dump) out.push(error(1, 'Версия формата ' + rel + ' — ' + v + ', а выгрузки — ' + dump + ': платформа не загрузит файл другой версии; пересоздайте его в формате ' + dump, 'compile'));
  }
  return out;
}

// The query of a dynamic list (its own text, ManualQuery): a field its tables do not have. The platform refuses
// «Рег.НетПоля» with a message; «Рег.Контрагент.НетПоля», through a reference, stops the load of the whole dump
// (8.3.27, /LoadConfigFromFiles and ibcmd alike) with code 0 and no message: modules and forms of other objects
// are lost. The form's own part alone: BaseForm is the base configuration's.
export function listQueries(index, xml) {
  const out = [];
  const body = xml.split(/<BaseForm\b/)[0];
  for (const m of body.matchAll(/<Attribute name="([^"]+)"[^>]*>((?:(?!<\/Attribute>)[\s\S])*?)<QueryText>([^<]*)<\/QueryText>/g)) {
    if (/<ManualQuery>\s*false\s*</.test(m[2])) continue;
    const text = unescape(m[3]);
    if (!text.trim()) continue;
    const first = lineAt(xml, m.index + m[0].length - '</QueryText>'.length - m[3].length);
    const r = checkQuery(text, queryMeta(index), { whole: true });
    const what = 'Ошибка в запросе динамического списка ' + m[1] + ': ';
    if (r.syntax) { out.push(error(first + r.syntax.line - 1, what + r.syntax.message, 'runtime')); continue; }
    for (const p of r.problems) {
      const path = /^Поле не найдено "([^"]+)"$/.exec(p.message);
      const lost = path && path[1].split('.').length > 2;
      const suggest = p.candidates ? closestNames(p.name || '', p.candidates()) : [];
      out.push(error(first + p.line - 1, what + p.message + (lost ? '. Такую выгрузку платформа загружает без сообщения и не полностью: теряются модули и формы других объектов' : ''), 'runtime', suggest.length ? { suggest } : {}));
    }
  }
  return out;
}

// <main>.Parent needs the hierarchy of the object: a catalog or a chart of characteristic types without
// <Hierarchical>true</Hierarchical> in its descriptor (a borrowed one: the extension's) has no Parent, and the import
// refuses «Неверный путь к данным: "Объект.Parent"». The Designer keeps Hierarchical in a borrowed object.
function hierarchyPaths(index, xml, owner) {
  const body = xml.split(/<BaseForm\b/)[0];
  const main = /<Attribute name="([^"]+)"[^>]*>(?:(?!<\/Attribute>)[\s\S])*?<v8:Type>cfg:(CatalogObject|ChartOfCharacteristicTypesObject)\.([^<]+)<\/v8:Type>(?:(?!<\/Attribute>)[\s\S])*?<MainAttribute>true<\/MainAttribute>/.exec(body);
  if (!main) return [];
  const folder = main[2] === 'CatalogObject' ? 'Catalogs' : 'ChartsOfCharacteristicTypes', rel = folder + '/' + main[3] + '.xml';
  const descriptor = index.source.read(owner, rel);
  if (descriptor == null || /<Hierarchical>\s*true\s*<\/Hierarchical>/.test(ownProperties(descriptor))) return [];
  const at = body.search(new RegExp('<DataPath>\\s*' + main[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\.Parent\\s*</DataPath>'));
  if (at < 0) return [];
  return [error(lineAt(xml, at), 'Путь к данным ' + main[1] + '.Parent, а в описании ' + rel + ' нет <Hierarchical>true</Hierarchical>'
    + (adoptedText(descriptor) ? ' (заимствованному объекту иерархию задаёт расширение)' : '') + ': платформа не загрузит форму («Неверный путь к данным»)', 'compile')];
}

// The name a descriptor carries is the name of its file: the platform reads the object under the name inside,
// and what the configuration lists under the file's name is then missing. An external object's file is named freely.
function fileName(text, name) {
  if (isExternal(text)) return [];
  // The object's own Properties come first; a borrowed object's start with ObjectBelonging, and the first
  // <Properties><Name> is then a member's.
  const at = text.indexOf('<Properties>'), m = ownNameMatch(text);
  if (!m || m[1].trim() === name) return [];
  return [error(lineAt(text, at + m[0].lastIndexOf('<Name>')), 'Имя в описании «' + m[1].trim() + '» не совпадает с именем файла «' + name + '»: платформа не найдёт объект ' + name, 'compile')];
}

// The own file of a form or a template (Forms/Х.xml, Templates/Х.xml): its structure and its name.
function childDescriptor(text, name) {
  const out = [];
  const spec = globalThis.WorkbenchSpec && globalThis.WorkbenchSpec.metadata;
  if (spec && spec.check) {
    try { for (const d of spec.check(text)) out.push(specError(text, d)); }
    catch (e) { out.push(error(1, 'Описание не прочитано: ' + String((e && e.message) || e), 'compile')); }
  }
  out.push(...fileName(text, name));
  return out;
}

// The objects a descriptor names in its references (BasedOn, RegisterRecords, Owners, Content, a functional option's
// Use, Numerator, ChartOfAccounts...): Kind.Name[.member] of the configuration or of its extensions.
const TAG_DIR = Object.fromEntries(Object.entries(DIR_TAGS).map(([d, t]) => [t, d]));
const REF_SINGLE_TAGS = ['Numerator', 'ChartOfAccounts', 'ExtDimensionTypes', 'ChartOfCalculationTypes', 'CharacteristicExtValues',
  'Task', 'BusinessProcess', 'Schedule', 'SettingsStorage', 'VariantsStorage', 'Location'];
// The kinds a list of objects takes: an owner of a catalog, a register a document writes.
const LIST_KINDS = {
  Owners: ['Catalog', 'ChartOfCharacteristicTypes', 'ChartOfAccounts', 'ChartOfCalculationTypes', 'ExchangePlan'],
  RegisterRecords: ['InformationRegister', 'AccumulationRegister', 'AccountingRegister', 'CalculationRegister'],
};
function objectRefs(index, text) {
  const out = [];
  const seen = new Set();
  const check = (prop, at, kind, name, listed = false) => {
    // An item of a list of objects names a kind of the dump: «Catalogs.Товары» is refused whole.
    if (!TAG_DIR[kind]) {
      if (listed && !seen.has(prop + '|' + kind)) { seen.add(prop + '|' + kind); out.push(error(lineAt(text, at), 'Неизвестный вид объекта ' + kind + ' в ссылке ' + kind + '.' + name + ' (' + prop + ')', 'compile', { suggest: closestNames(kind, Object.keys(TAG_DIR)) })); }
      return;
    }
    if (listed && LIST_KINDS[prop] && !LIST_KINDS[prop].includes(kind) && !seen.has(prop + '|' + kind)) {
      seen.add(prop + '|' + kind);
      out.push(error(lineAt(text, at), 'Объект вида ' + kind + ' (' + kind + '.' + name + ') не может быть в ' + prop + ': допустимо ' + LIST_KINDS[prop].join(', '), 'compile'));
      return;
    }
    // Configuration.xml lists the objects by kind; none of a kind there, an empty list; no configuration, no check.
    const list = objectNames(index, kind) || (index.staticNames.lists.size ? new Map() : null);
    if (!list || list.has(name.toLowerCase())) return;
    const key = prop + '|' + kind + '.' + name;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(error(lineAt(text, at), 'Объект ' + kind + '.' + name + ' (' + prop + ') не найден в конфигурации', 'compile',
      { suggest: closestNames(name, [...list.values()]) }));
  };
  for (const m of text.matchAll(/<([A-Za-z]+)>((?:\s*<xr:Item xsi:type="xr:MDObjectRef">[^<]*<\/xr:Item>)+)\s*<\/\1>/g)) {
    for (const item of m[2].matchAll(/>\s*([A-Za-z]+)\.([^<.\s]+)/g)) check(m[1], m.index + m[1].length + 2 + item.index, item[1], item[2], true);
  }
  for (const m of text.matchAll(new RegExp('<(' + REF_SINGLE_TAGS.join('|') + ')>\\s*([A-Za-z]+)\\.([^<.\\s]+)[^<]*</\\1>', 'g'))) check(m[1], m.index, m[2], m[3]);
  return out;
}

// The names of an object's attributes and tabular sections, and of a tabular section's attributes: identifiers,
// unique (1C compares names ignoring case), none of them a standard attribute's of the object.
// The Russian names (a configuration of the Russian script variant; the English ones are not checked).
const STANDARD_NAMES = {
  Catalogs: ['Ссылка', 'ПометкаУдаления', 'Предопределенный', 'ИмяПредопределенныхДанных', 'ВерсияДанных', 'Код', 'Наименование'],
  Documents: ['Ссылка', 'ПометкаУдаления', 'ВерсияДанных', 'Номер', 'Дата', 'Проведен'],
};
// A tabular section's: НомерСтроки; Ссылка too in a catalog's or a document's (a data processor's has none).
const TABULAR_STANDARD = (dir) => (dir === 'Catalogs' || dir === 'Documents' ? ['номерстроки', 'ссылка'] : ['номерстроки']);
function attributeNames(text, dir) {
  const out = [];
  const sections = [];
  for (const m of text.matchAll(/<TabularSection uuid="[^"]*">/g)) {
    const end = text.indexOf('</TabularSection>', m.index);
    sections.push([m.index, end < 0 ? text.length : end]);
  }
  const inSection = (i) => sections.findIndex(([a, b]) => i > a && i < b);
  // Code and description of no length, a number of none: the standard attribute is not used.
  const unused = new Set();
  if (/<CodeLength>0<\/CodeLength>/.test(text)) unused.add('код').add('code');
  if (/<DescriptionLength>0<\/DescriptionLength>/.test(text)) unused.add('наименование').add('description');
  if (/<NumberLength>0<\/NumberLength>/.test(text)) unused.add('номер').add('number');
  const standard = new Map((STANDARD_NAMES[dir] || []).filter((n) => !unused.has(n.toLowerCase())).map((n) => [n.toLowerCase(), n]));
  const groups = new Map(); // -1: the object's own, i: the tabular section's
  for (const m of text.matchAll(/<(Attribute|TabularSection) uuid="[^"]*">\s*(?:<InternalInfo>[\s\S]*?<\/InternalInfo>\s*)?<Properties>\s*(?:<ObjectBelonging>[^<]*<\/ObjectBelonging>\s*)?<Name>([^<]*)<\/Name>/g)) {
    const nameAt = m.index + m[0].lastIndexOf('<Name>');
    const owner = m[1] === 'TabularSection' ? -1 : inSection(m.index);
    const name = m[2].trim();
    const line = lineAt(text, nameAt);
    const what = m[1] === 'TabularSection' ? 'табличной части' : 'реквизита';
    if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(name)) { out.push(error(line, 'Недопустимое имя ' + what + ' "' + name + '": имя — идентификатор (буквы, цифры, _; не с цифры)', 'compile')); continue; }
    const l = name.toLowerCase();
    if (owner < 0 && standard.has(l)) out.push(error(line, 'Имя ' + what + ' ' + name + ' совпадает с именем стандартного реквизита ' + standard.get(l), 'compile'));
    if (owner >= 0 && TABULAR_STANDARD(dir).includes(l)) out.push(error(line, 'Имя реквизита табличной части ' + name + ' совпадает с именем стандартного реквизита', 'compile'));
    const seen = groups.get(owner) || groups.set(owner, new Set()).get(owner);
    if (seen.has(l)) out.push(error(line, 'Повторяется имя ' + what + ' ' + name, 'compile'));
    seen.add(l);
  }
  return out;
}

// Ext/Predefined.xml: the names of predefined items are unique in the object (its groups' items too).
function checkPredefined(text) {
  const out = [];
  const seen = new Set();
  for (const m of text.matchAll(/<Item id="[^"]*">\s*<Name>([^<]+)<\/Name>/g)) {
    const l = m[1].trim().toLowerCase();
    if (seen.has(l)) out.push(error(lineAt(text, m.index + m[0].lastIndexOf('<Name>')),'Повторяется имя предопределенного элемента ' + m[1].trim(), 'compile'));
    seen.add(l);
  }
  return out;
}

// The attribute (or tabular section) whose type a position of the descriptor is in.
function attributeAt(text, at) {
  const head = text.slice(0, at);
  const m = [...head.matchAll(/<(Attribute|TabularSection|Dimension|Resource|AddressingAttribute) uuid="[^"]*">[\s\S]*?<Name>([^<]+)<\/Name>/g)].pop();
  return m ? m[2] : '';
}

// What a form's Form.xml names of the object and of itself:
//   - data paths of its items: Объект.Реквизит and
//     Объект.ТабличнаяЧасть.Реквизит of the object an attribute of the form holds (its main one or another
//     of an object type; an external object's own);
//   - the types of its attributes and parameters: objects of the configuration;
//   - the item its additions (a search string's, a view status's) belong to;
//   - the items and fields its conditional appearance names: a warning, since the platform skips such an
//     item or filter (working configurations keep stale ones), but an error for a Latin lookalike.
function checkFormPaths(index, xml) {
  const form = parseFormXml(xml);
  const out = [];
  out.push(...formTypes(index, xml));
  // An addition's source names an item of the form.
  const itemNames = new Set([...xml.matchAll(/<\w+ name="([^"]+)" id="-?\d+"/g)].map((m) => m[1].toLowerCase()));
  for (const m of xml.matchAll(/<AdditionSource>\s*<Item>([^<]+)<\/Item>/g)) {
    const name = m[1].trim();
    if (!itemNames.has(name.toLowerCase())) out.push(error(lineAt(xml, m.index + m[0].indexOf('<Item>')), 'Дополнение ссылается на элемент ' + name + ', которого нет в форме', 'compile', { suggest: closestNames(name, [...form.items.values()].map((i) => i.name)) }));
  }
  // The conditional appearance: an item it formats or a field its filter compares that the form lacks is a
  // warning — working configurations keep those of an item the code creates or of an attribute removed long
  // ago, and the platform loads such a form and skips them; a Russian name with a Latin lookalike letter
  // (Суммa) is an error.
  const appearance = /<ConditionalAppearance>([\s\S]*?)<\/ConditionalAppearance>/.exec(xml);
  const appearanceAt = appearance ? appearance.index + '<ConditionalAppearance>'.length : 0;
  const appearanceIssue = (at, message, name, suggest) => {
    const warning = !lookalike(name);
    out.push(error(lineAt(xml, appearanceAt + at), message + (warning ? ' (платформа пропустит его в оформлении)' : ''), 'runtime',
      { suggest, ...(warning ? { severity: 'warning', certain: false } : {}) }));
  };
  if (appearance) {
    for (const m of appearance[1].matchAll(/<dcsset:selection>([\s\S]*?)<\/dcsset:selection>/g)) {
      for (const f of m[1].matchAll(/<dcsset:field>([^<]+)<\/dcsset:field>/g)) {
        const name = f[1].trim();
        // A field of a table's row (Товары.Цена), not an item: not checked.
        if (!name || name.includes('.') || itemNames.has(name.toLowerCase())) continue;
        appearanceIssue(m.index + '<dcsset:selection>'.length + f.index, 'Условное оформление: нет элемента формы ' + name, name,
          closestNames(name, [...form.items.values()].map((i) => i.name)));
      }
    }
  }
  const objects = new Map(); // attribute lname -> { meta, fields, tabular }
  for (const [l, a] of form.attributes) {
    const m = /^cfg:(\w+Object)\.(.+)$/.exec(a.type || '');
    const dir = m && OBJECT_TYPES[m[1]];
    if (!dir) continue;
    const meta = index.objectMeta(dir, m[2]);
    if (!meta) continue;
    const fields = new Map();
    const addF = (n) => fields.set(String(n).toLowerCase(), n);
    for (const x of meta.attributes) addF(x.name);
    for (const t of meta.tabular) addF(t.name);
    for (const n of OBJECT_EXTRA) addF(n);
    for (const n of extraNames(index, dir, m[2])) addF(n);
    objects.set(l, { dir, fields, tabular: new Map(meta.tabular.map((t) => [t.name.toLowerCase(), t])) });
  }
  if (!objects.size) return out;
  // Columns a form adds to a tabular section's table (<AdditionalColumns table="Объект.Товары">).
  const added = new Map();
  for (const m of xml.matchAll(/<AdditionalColumns table="([^"]+)">([\s\S]*?)<\/AdditionalColumns>/g)) {
    const set = added.get(m[1].toLowerCase()) || added.set(m[1].toLowerCase(), new Set()).get(m[1].toLowerCase());
    for (const c of m[2].matchAll(/<Column name="([^"]+)"/g)) set.add(c[1].toLowerCase());
  }
  // A name the platform gives (in English); a report's or a data processor's own properties.
  const platformName = (o, field) => STANDARD_EN.has(field.toLowerCase()) || (/^[A-Za-z]+$/.test(field) && (o.dir === 'Reports' || o.dir === 'DataProcessors'));
  // path of the object an attribute holds -> the error's text, or null when it names the object's data.
  const pathError = (path) => {
    // Объект.Товары[0].Цена: a row of a table by its index.
    const parts = path.replace(/\[[^\]]*\]/g, '').split('.');
    const o = objects.get(parts[0].toLowerCase());
    if (!o || parts.length < 2) return null;
    const field = parts[1];
    if (!o.fields.has(field.toLowerCase()) && !platformName(o, field)) return { text: 'нет реквизита ' + field + ' у объекта', suggest: closestNames(field, [...o.fields.values()]) };
    const ts = o.tabular.get(field.toLowerCase());
    if (ts && parts.length >= 3) {
      const col = parts[2];
      const cols = new Map([...ts.attributes.map((x) => x.name), 'НомерСтроки', 'Ссылка'].map((n) => [n.toLowerCase(), n]));
      const extra = added.get((parts[0] + '.' + field).toLowerCase()) || new Set();
      const known = (c) => cols.has(c.toLowerCase()) || extra.has(c.toLowerCase()) || platformName(o, c);
      // A total of a column in the table's footer: TotalСумма.
      if (!known(col) && !(/^Total./.test(col) && known(col.slice(5)))) return { text: 'нет реквизита ' + col + ' в табличной части ' + ts.name, suggest: closestNames(col, [...cols.values()]) };
    }
    return null;
  };
  const seen = new Set();
  for (const item of form.items.values()) {
    const path = item.dataPath;
    if (!path || seen.has(path.toLowerCase())) continue;
    seen.add(path.toLowerCase());
    const e = pathError(path);
    if (e) out.push(error(lineAt(xml, Math.max(0, xml.indexOf('<DataPath>' + path + '</DataPath>'))), 'Путь к данным ' + path + ' (элемент ' + item.name + '): ' + e.text, 'runtime', { suggest: e.suggest }));
  }
  // The filter of the conditional appearance: a field of the object's data.
  if (appearance) {
    for (const m of appearance[1].matchAll(/<dcsset:(left|right) xsi:type="dcscor:Field">([^<]+)<\/dcsset:\1>/g)) {
      const path = m[2].trim();
      const e = pathError(path);
      if (e) appearanceIssue(m.index, 'Условное оформление: поле отбора ' + path + ' — ' + e.text, path, e.suggest);
    }
  }
  return out;
}

// The types a form's attributes, their columns and its parameters hold: cfg:CatalogRef.Товары names a catalog
// of the configuration (DataProcessorObject.Х, ReportObject.Х its data processors and reports).
const FORM_TYPE_KINDS = { ...TYPE_KINDS, DataProcessor: ['DataProcessors', 'Обработка'], Report: ['Reports', 'Отчет'] };
function formTypes(index, xml) {
  const out = [];
  const seen = new Set();
  for (const m of xml.matchAll(/<v8:Type(?:Set)?(?:\s[^>]*)?>cfg:([A-Za-z]+?)(Ref|Object|Manager|Selection|List|RecordSet|RecordKey|RecordManager|TabularSection|TabularSectionRow)?\.([^<\s.]+)[^<]*<\/v8:Type(?:Set)?>/g)) {
    const kind = FORM_TYPE_KINDS[m[1]];
    if (!kind) continue;
    const list = objectNames(index, kind[0]);
    if (list && list.has(m[3].toLowerCase())) continue;
    const key = m[1] + '.' + m[3];
    if (seen.has(key)) continue;
    seen.add(key);
    if (!list) { out.push(unboundType(lineAt(xml, m.index), kind[1], m[3])); continue; }
    out.push(error(lineAt(xml, m.index), 'Тип ' + kind[1] + '.' + m[3] + ': объект не найден в конфигурации', 'compile', { suggest: closestNames(m[3], [...list.values()]) }));
  }
  return out;
}

// Common attributes and other fields of an object its descriptor's attributes leave out.
function extraNames(index, dir, name) {
  const meta = queryMeta(index);
  return meta.extra ? meta.extra(dir, name) : [];
}
