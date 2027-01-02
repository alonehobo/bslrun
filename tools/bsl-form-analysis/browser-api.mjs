// Browser side of the form analysis: finds the configuration and its
// extensions through the host io, runs the interpreter in a worker that reads
// modules synchronously from the host's file endpoint (one pass over exactly
// the modules the code reaches), builds the overlays and paints origin marks.
import { ConfigIndex, FORM_KINDS } from './config-index.mjs';
import { FormAnalyzer } from './form-interpreter.mjs';
import { analyzeExtensionCode, extensionCodeEffects } from './extension-code.mjs';
import { buildOverlay, mergeExtensions, formItemDetails } from './form-overlay.mjs';
import { mockHash, UNKNOWN_VALUE } from './mocks.mjs';
import { mergeObjectMeta, refTarget, parseEnumValues, parsePredefined, parseTypedObject, parseRegisterFields, resolveTypes, commonAttributeNames, parseCommonAttribute } from './object-meta.mjs';
import { parseFormXml } from './form-model.mjs';
import { evaluateFully, evaluateVariants } from './query-from-code.mjs';
import { objectSetColumns } from './dcs-object-sets.mjs';
import { queryFieldsAt, valueShapeAt } from './value-shape.mjs';
import { runDynamic } from './dynamic-debug.mjs';
import { staticCheck } from './static-check.mjs';
import { hostRun, HOST_LIMITS, evaluateFilled } from './code-run.mjs';
import { substituteTestContexts } from './test-substitute.mjs';
import { checkObject, OBJECT_FOLDERS, configurationPlan, cachedConfigurationPlan, checkConfigurationBatch, configurationCursor } from './object-check.mjs';
import { externalLocation, externalKind, externalRel, mountExternal, mountLoose, wrapFragment, wrapInPlace, pickLines, LOOSE_REL } from './external-module.mjs';
export { externalLocation };

const KIND_DIRS = {};
for (const [ru, dir] of Object.entries(FORM_KINDS)) if (/[а-я]/.test(ru) && !KIND_DIRS[dir]) KIND_DIRS[dir] = ru[0].toUpperCase() + ru.slice(1);
KIND_DIRS.ChartsOfCharacteristicTypes = 'ПланВидовХарактеристик';
KIND_DIRS.InformationRegisters = 'РегистрСведений';
KIND_DIRS.AccumulationRegisters = 'РегистрНакопления';
KIND_DIRS.DataProcessors = 'Обработка';
KIND_DIRS.DocumentJournals = 'ЖурналДокументов';
KIND_DIRS.BusinessProcesses = 'БизнесПроцесс';
KIND_DIRS.ExchangePlans = 'ПланОбмена';
KIND_DIRS.ChartsOfAccounts = 'ПланСчетов';

// ".../<root>/Documents/X/Forms/Y/Ext/Form.xml" -> { root, formName, rel }
export function formLocation(formPath) {
  const p = String(formPath).replace(/\\/g, '/');
  let m = /^(.*)\/(\w+)\/([^/]+)\/Forms\/([^/]+)\/Ext\/Form\.xml$/i.exec(p);
  if (m && KIND_DIRS[m[2]]) return { root: m[1], formName: KIND_DIRS[m[2]] + '.' + m[3] + '.Форма.' + m[4] };
  m = /^(.*)\/CommonForms\/([^/]+)\/Ext\/Form\.xml$/i.exec(p);
  if (m) return { root: m[1], formName: 'ОбщаяФорма.' + m[2] };
  return null;
}

// The default forms an object's descriptor names: "Справочник.X.ФормаВыбора".
const DEFAULT_FORMS = {
  формаобъекта: 'DefaultObjectForm', objectform: 'DefaultObjectForm', формасписка: 'DefaultListForm', listform: 'DefaultListForm',
  формавыбора: 'DefaultChoiceForm', choiceform: 'DefaultChoiceForm', формазаписи: 'DefaultRecordForm', recordform: 'DefaultRecordForm',
  формагруппы: 'DefaultFolderForm', folderform: 'DefaultFolderForm', формавыборагруппы: 'DefaultFolderChoiceForm', folderchoiceform: 'DefaultFolderChoiceForm',
  форма: 'DefaultForm', form: 'DefaultForm',
};

// The Form.xml of a form the code opens by name ("Документ.X.Форма.Y",
// "ОбщаяФорма.Y", a default form "Справочник.X.ФормаВыбора"), looked up in
// the configuration of the open form and its extensions; null when the
// configuration has no such form (a form the platform generates).
export async function formPathByName({ io, formPath, name, decode }) {
  const job = await discover({ io, formPath, decode });
  if (!job || !name) return null;
  const sep = job.sep;
  const parts = String(name).split('.');
  const dirs = [job.roots[''], ...job.extensions.map((e) => job.roots[e])];
  const exists = async (rel) => {
    for (const d of dirs) {
      const p = d + sep + rel.split('/').join(sep);
      const [text] = await readTexts(io, [p], decode);
      if (text) return p;
    }
    return null;
  };
  if (parts.length === 2 && /^(общаяформа|commonform)$/i.test(parts[0])) return exists('CommonForms/' + parts[1] + '/Ext/Form.xml');
  const dir = parts.length >= 3 ? FORM_KINDS[parts[0].toLowerCase()] : null;
  if (!dir) return null;
  if (parts.length === 4 && /^(форма|form)$/i.test(parts[2])) return exists(dir + '/' + parts[1] + '/Forms/' + parts[3] + '/Ext/Form.xml');
  if (parts.length !== 3) return null;
  const tag = DEFAULT_FORMS[parts[2].toLowerCase()];
  if (tag) {
    for (const d of dirs) {
      const [descriptor] = await readTexts(io, [d + sep + dir + sep + parts[1] + '.xml'], decode);
      const m = descriptor && new RegExp('<' + tag + '>[^<]*\\.([^.<]+)</' + tag + '>').exec(descriptor);
      if (m) { const p = await exists(dir + '/' + parts[1] + '/Forms/' + m[1] + '/Ext/Form.xml'); if (p) return p; }
    }
  }
  // A form named as the default one ("ФормаВыбора" in Forms).
  return exists(dir + '/' + parts[1] + '/Forms/' + parts[2] + '/Ext/Form.xml');
}

// The data set of a window opened by the code: its own set, the parameters
// the code passed as Параметры.*.
export function windowMocks(own, params) {
  const data = { ...((own && own.data) || {}) };
  for (const [k, v] of Object.entries(params || {})) data['Параметры.' + k] = v;
  return { ...(own || {}), data };
}

const baseName = (dir) => dir.replace(/[\\/]+$/, '').split(/[\\/]/).pop();
const parentDir = (dir) => dir.replace(/[\\/]+$/, '').replace(/[\\/][^\\/]+$/, '');

async function readTexts(io, paths, decode) {
  if (io.readMany) {
    const bytes = await io.readMany(paths, 64 * 1024 * 1024, '');
    return bytes.map((b) => (b ? decode(b) : null));
  }
  return Promise.all(paths.map((p) => io.readBytes(p, 64 * 1024 * 1024).then((b) => (b ? decode(b) : null))));
}

// The form of an external data processor or report (<dir>/<Name>/Forms/<Form>/Ext/Form.xml beside
// <dir>/<Name>.xml): its job as a form of a processor (report) of the configuration `base` (a path,
// or a function resolving one), mounted where that configuration's would be — or of no configuration:
// the object's own attributes, templates and modules are read all the same. null for another form.
async function externalFormJob({ io, formPath, decode, base }) {
  const m = /^(.*?)[\\/]([^\\/]+)[\\/]Forms[\\/]([^\\/]+)[\\/]Ext[\\/]Form\.xml$/i.exec(String(formPath));
  if (!m) return null;
  const sep = /\\/.test(formPath) ? '\\' : '/';
  const [xml] = await readTexts(io, [m[1] + sep + m[2] + '.xml'], decode);
  const kind = externalKind(xml);
  if (!kind) return null;
  const root = typeof base === 'function' ? await Promise.resolve(base()).catch(() => null) : base;
  const conf = root ? await configurationOf({ io, root: String(root).replace(/[\\/]/g, sep), sep, decode }).catch(() => null) : null;
  const job = conf || { roots: {}, extensions: [], commonModules: [], sep, openedExtension: '' };
  return { ...job, roots: { ...job.roots, '#ext': m[1] }, formName: (kind === 'report' ? 'Отчет.' : 'Обработка.') + m[2] + '.Форма.' + m[3],
    external: { name: m[2], kind }, openGlobals: !conf };
}

// The folder the analysis keeps its caches in: the configuration's, else the external object's.
const cacheRoot = (job) => job.roots[''] ?? job.roots['#ext'];

// The file of a module the analysis names ({ owner, rel }): of the external object when mounted.
function jobFile(job, at) {
  if (!at) return '';
  let owner = at.owner, rel = at.rel;
  if (job.external && owner === '') {
    const folder = job.external.kind === 'report' ? 'Reports' : 'DataProcessors';
    const head = folder + '/' + job.external.name;
    if (rel === head + '.xml' || rel.startsWith(head + '/')) { owner = '#ext'; rel = rel.slice(folder.length + 1); }
  }
  const dir = job.roots[owner];
  return dir == null ? '' : dir + job.sep + rel.replace(/\//g, job.sep);
}

// Configuration root, extensions and common module names for a form file.
export async function discover({ io, formPath, decode }) {
  const loc = formLocation(formPath);
  if (!loc) return null;
  const sep = /\\/.test(formPath) ? '\\' : '/';
  const job = await configurationOf({ io, root: loc.root.replace(/\//g, sep), sep, decode });
  return job && { formName: loc.formName, ...job };
}

// A module of a dump: its configuration's (or extension's) root and its path
// in it ("Documents/X/Ext/ManagerModule.bsl"); null outside a dump.
export function moduleLocation(modulePath) {
  const p = String(modulePath).replace(/\\/g, '/');
  const rootModule = /^(.*?)\/(Ext\/(?:ManagedApplicationModule|OrdinaryApplicationModule|SessionModule|ExternalConnectionModule)[.]bsl)$/i.exec(p);
  if(rootModule)return {root:rootModule[1],rel:rootModule[2]};
  const m = /^(.*?)\/((?:CommonModules|CommonForms)\/[^/]+\/Ext\/.+\.bsl|[A-Za-z]+\/[^/]+\/(?:Ext|(?:Forms|Commands)\/[^/]+\/Ext)\/.+\.bsl)$/.exec(p);
  return m ? { root: m[1], rel: m[2] } : null;
}

// An extension whose base configuration is not found.
export const BASE_MISSING = 'Не найдена базовая конфигурация расширения — укажите её в настройках проекта';

// The configuration a dump root belongs to: the roots of the configuration and
// its extensions, their common modules; openedExtension when root is an extension.
// The base of an extension is the one the host finds (io.baseConfigurations: the base bound to
// the project — the registry, .v8-project.json — or found around it), else <root>/../../cf.
// Without one the extension is its own configuration, the names of the base not reported
// (openGlobals) and baseMissing set: the reason to show.
async function configurationOf({ io, root, sep, decode, base: givenBase }) {
  const [rootConf] = await readTexts(io, [root + sep + 'Configuration.xml'], decode);
  if (!rootConf) return null;
  const isExtension = /<ConfigurationExtensionPurpose>/.test(rootConf);
  let base = root;
  let extDirs = [];
  if (isExtension) {
    const bases = givenBase ? [String(givenBase).replace(/[\\/]/g, sep)] : io.baseConfigurations ? await io.baseConfigurations(root).catch(() => []) : [];
    base = bases[0] || parentDir(parentDir(root)) + sep + 'cf';
    const [baseConf] = await readTexts(io, [base + sep + 'Configuration.xml'], decode);
    if (!baseConf || /<ConfigurationExtensionPurpose>/.test(baseConf)) {
      if (givenBase) throw new Error('base: Configuration.xml unavailable or not a base configuration.');
      const commonModules = [...rootConf.matchAll(/<CommonModule>([^<]+)<\/CommonModule>/g)].map((m) => m[1]);
      return { roots: { '': root }, extensions: [], commonModules, sep, openedExtension: '', openGlobals: true, baseMissing: BASE_MISSING };
    }
  }
  if (io.extensionConfigurations) extDirs = await io.extensionConfigurations(base).catch(() => []);
  if (isExtension) {
    // Opening a task's copy selects its sources even when the base lists an older copy of the same extension.
    const name = baseName(root).toLowerCase();
    const at = extDirs.findIndex((d) => baseName(d).toLowerCase() === name);
    if (at < 0) extDirs = [...extDirs, root];
    else extDirs = extDirs.flatMap((d, i) => i === at ? [root] : baseName(d).toLowerCase() === name ? [] : [d]);
  }
  const confs = await readTexts(io, [base, ...extDirs].map((d) => d + sep + 'Configuration.xml'), decode);
  if (!confs[0] || /<ConfigurationExtensionPurpose>/.test(confs[0])) return null;
  const commonModules = [];
  confs.forEach((t) => { if (t) for (const m of t.matchAll(/<CommonModule>([^<]+)<\/CommonModule>/g)) commonModules.push(m[1]); });
  const roots = { '': base };
  const extensions = [];
  extDirs.forEach((d, i) => { if (confs[i + 1]) { roots[baseName(d)] = d; extensions.push(baseName(d)); } });
  return { roots, extensions, commonModules, sep, openedExtension: isExtension ? baseName(root) : '' };
}

// The value a variable holds at a line of a module (the query text a method
// assembles), computed in the worker. line: 1-based; variable: '' for the
// method's result; expression: a text of the line to compute instead;
// mocks: answers to the questions of an earlier run ({ conditions, values }).
// variants: several answer sets computed with one index (a table of results);
// range: [from, to] lines for the debugger (evaluateAt().variables).
// debugStop: { line, only } — a stop of the 1C debugger in the method: the
// questions it answers (debug-stop.mjs); only — just the target at the stop.
// Resolves evaluateAt's result, or with variants an array of them.
// base: the dump an external data processor or report (<Name>.xml beside <Name>/) runs against, as
// checkModuleStatic takes it — a path, or a function resolving one (asked only for an external object).
// text: of a module of no export (a new one, a .bsl file of its own): the code runs as a common module of
// base, or of no configuration — what it asks of one is asked of the user. A module of an export is read by its path.
export async function evaluateInModule({ io, modulePath, text, line, variable, expression, range, decode, scriptUrl, fileUrl, batchUrl, mocks, variants, debugStop, dynamic, base, filled, fill }) {
  const job = text == null ? await moduleJob({ io, modulePath, decode, base }) : await looseJob({ io, text, decode, base });
  return runInWorker(scriptUrl, { ...job, line, variable: variable || '', expression: expression || '', range: range || null, mocks: mocks || null, variants: variants || null, debugStop: debugStop || null, dynamic: dynamic || null,
      // filled: the mocks read from a base; fill: { fill, fill_state, fill_answer }, one step of reading them (code-run.mjs evaluateFilled).
      mocks_base: filled || null, ...(fill || {}) },
    fileUrl, batchUrl, { type: 'evaluate' });
}

// The value tables an object module (a report's) hands its data composition
// schema as external data sets (dcs-object-sets.mjs), in the worker: the
// structure ПроцессорКомпоновкиДанных.Инициализировать gets, each table's
// columns with their types. Resolves objectSetColumns' result.
export async function objectSetsInModule({ io, modulePath, decode, scriptUrl, fileUrl, batchUrl, base }) {
  const job = await moduleJob({ io, modulePath, decode, base });
  return runInWorker(scriptUrl, job, fileUrl, batchUrl, { type: 'objectSets' });
}

// The fields of the query selection a variable holds at a line, in the worker (queryFieldsAt):
// [{ name, type, types }] or null. text: the module's text in the editor, unsaved too.
export async function queryFieldsInModule({ io, modulePath, text, line, variable, decode, scriptUrl, fileUrl, batchUrl, base }) {
  const job = await moduleJob({ io, modulePath, decode, base });
  return runInWorker(scriptUrl, { ...job, text: text == null ? null : String(text), line, variable }, fileUrl, batchUrl, { type: 'queryFields' });
}

// The composition of the value a variable holds at a line, in the worker (valueShapeAt): the
// fields, columns or items for the hover, or null. text: the module's text in the editor.
export async function valueShapeInModule({ io, modulePath, text, line, variable, limit, decode, scriptUrl, fileUrl, batchUrl, base }) {
  const job = await moduleJob({ io, modulePath, decode, base });
  return runInWorker(scriptUrl, { ...job, text: text == null ? null : String(text), line, variable, limit: limit || 0 }, fileUrl, batchUrl, { type: 'valueShape' });
}

// The worker's job for a module: of the dump it is in ({ ...configuration, rel, owner }), or of an
// external object mounted as DataProcessors/<Name> (Reports/) over base, when there is one
// (external: the worker mounts it; openGlobals: without base the configuration's names are unknown).
async function moduleJob({ io, modulePath, decode, base }) {
  const sep = /\\/.test(modulePath) ? '\\' : '/';
  const ext = externalLocation(modulePath);
  if (ext) {
    const [xml] = await readTexts(io, [ext.dir + sep + ext.name + '.xml'], decode);
    const kind = externalKind(xml);
    if (kind) {
      const root = typeof base === 'function' ? await Promise.resolve(base()).catch(() => null) : base;
      const conf = root ? await configurationOf({ io, root: String(root).replace(/[\\/]/g, sep), sep, decode }).catch(() => null) : null;
      const job = conf || { roots: {}, extensions: [], commonModules: [], sep, openedExtension: '' };
      return { ...job, roots: { ...job.roots, '#ext': ext.dir }, rel: externalRel(kind, ext.name, ext.tail), owner: '',
        external: { name: ext.name, kind }, openGlobals: !conf };
    }
  }
  const loc = moduleLocation(modulePath);
  if (!loc) throw new Error('Модуль не в выгрузке конфигурации: путь не распознан');
  const job = await configurationOf({ io, root: loc.root.replace(/\//g, sep), sep, decode });
  if (!job) throw new Error('Не найден Configuration.xml выгрузки модуля');
  return { ...job, rel: loc.rel, owner: job.openedExtension };
}

// The worker's job for code of no export (loose: the worker mounts it, mountLoose).
async function looseJob({ io, text, decode, base }) {
  const root = typeof base === 'function' ? await Promise.resolve(base()).catch(() => null) : base;
  const conf = root ? await configurationOf({ io, root: String(root).replace(/[\\/]/g, '\\'), sep: '\\', decode }).catch(() => null) : null;
  return { ...(conf || { roots: {}, extensions: [], commonModules: [], sep: '\\', openedExtension: '' }), rel: LOOSE_REL, owner: '',
    loose: { context: 'server' }, openGlobals: !conf, text: wrapInPlace(text) };
}

// The static check of a module (static-check.mjs), in the worker: names,
// metadata, members of values whose type the code shows, parameters of calls.
// text: the module's text in the editor, unsaved too (null: the file's).
// Resolves { errors: [{ message, line, col, endCol, method, kind, source }], parseErrors }.
// An external data processor or report (<Name>.xml beside <Name>/) is checked as a processor of the
// configuration its project is bound to — base: the dump the host found (contextConfigurationRoot);
// without one, the names of a configuration are not reported (openGlobals).
// lines: [from, to] — only the errors of these lines (a selected fragment, checked with its module).
// Without modulePath, or for a .bsl file of no export, text (or the file's) is checked as a common
// module of base (server; client with context 'client'); a fragment without methods of its own runs
// in a procedure.
// run: { method, line, variable, expression, args, mocks } — the method run with these values instead
// of the check (code-run.mjs); resolves runMethod's result. Its lines are the caller's text's.
export async function checkModuleStatic({ io, modulePath, text, decode, scriptUrl, fileUrl, batchUrl, base, lines, context, fresh = false, run: runJob = null }) {
  const sep = /\\/.test(modulePath || base || '') || !modulePath ? '\\' : '/';
  const run = async (job) => (runJob ? runInWorker(scriptUrl, { ...job, run: runJob }, fileUrl, batchUrl, { type: 'check', fresh })
    : pickLines(await runInWorker(scriptUrl, job, fileUrl, batchUrl, { type: 'check', fresh }), { lines }));
  const ofBase = async () => (base ? configurationOf({ io, root: String(base).replace(/[\\/]/g, sep), sep, decode }) : null);
  const none = { roots: {}, extensions: [], commonModules: [], sep, openedExtension: '' };
  const ext = modulePath ? externalLocation(modulePath) : null;
  if (ext) {
    const [xml] = await readTexts(io, [ext.dir + sep + ext.name + '.xml'], decode);
    const kind = externalKind(xml);
    if (kind) {
      const conf = await ofBase();
      const job = conf || none;
      return run({
        ...job, roots: { ...job.roots, '#ext': ext.dir }, rel: externalRel(kind, ext.name, ext.tail), owner: '',
        external: { name: ext.name, kind }, openGlobals: !conf, text: text == null ? null : String(text),
      });
    }
  }
  const loc = modulePath ? moduleLocation(modulePath) : null;
  const job = loc ? await configurationOf({ io, root: loc.root.replace(/\//g, sep), sep, decode }) : null;
  if (job) {
    const r = await run({ ...job, rel: loc.rel, owner: job.openedExtension, text: text == null ? null : String(text) });
    return job.baseMissing ? { ...r, warning: job.baseMissing } : r;
  }
  // Code of no export.
  let code = text;
  if (code == null) {
    if (!modulePath) throw new Error('Нет ни пути модуля, ни текста кода');
    [code] = await readTexts(io, [modulePath], decode);
    if (code == null) throw new Error('Модуль не прочитан: ' + modulePath);
  }
  const conf = await ofBase();
  if (base && !conf) throw new Error('Не найден Configuration.xml конфигурации: ' + base);
  const fragment = wrapFragment(code);
  const result = await runInWorker(scriptUrl, { ...(conf || none), rel: LOOSE_REL, owner: '', loose: { context: context === 'client' ? 'client' : 'server' },
    openGlobals: !conf, text: fragment.text, ...(runJob ? { run: { ...runJob, shift: fragment.shift } } : {}) }, fileUrl, batchUrl, { type: 'check', fresh });
  return runJob ? result : pickLines(result, { lines, shift: fragment.shift });
}

// yaxunit run_module replace (test-substitute.mjs), in the worker: the test module's text with copies
// of the methods on the paths to the changed modules (replace: their .bsl paths in the configuration or
// its extensions). base: the configuration of the test module's extension, as checkModuleStatic takes it.
// contexts: server, client or both (the test module's own by default). Resolves { results: { server?, client? } }
// of substituteTest; a refusal rejects with its code in the message.
export async function substituteTestModule({ io, modulePath, base, replace, contexts, decode, scriptUrl, fileUrl, batchUrl }) {
  const sep = /\\/.test(modulePath) ? '\\' : '/';
  const loc = moduleLocation(modulePath);
  if (!loc) throw new Error('INVALID_ARGUMENT: path: the test module is not in a configuration export.');
  const conf = await configurationOf({ io, root: loc.root.replace(/[\\/]/g, sep), sep, decode, base: base || null });
  if (!conf) throw new Error('NOT_FOUND: no Configuration.xml of the test module.');
  if (conf.baseMissing) throw new Error('NOT_FOUND: ' + conf.baseMissing);
  const same = (a, b) => String(a).replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase() === String(b).replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase();
  const ownerOf = (root) => Object.keys(conf.roots).find((o) => same(conf.roots[o], root));
  const changed = (replace || []).map((p) => {
    const at = moduleLocation(p);
    const owner = at ? ownerOf(at.root) : undefined;
    if (owner === undefined) throw new Error('INVALID_ARGUMENT: replace: ' + p + ' is not a module of the configuration or its extensions.');
    return { owner, rel: at.rel };
  });
  return runInWorker(scriptUrl, { ...conf, rel: loc.rel, owner: conf.openedExtension, replace: changed, contexts: contexts || null }, fileUrl, batchUrl, { type: 'substitute', fresh: true });
}

// A metadata object checked whole (object-check.mjs), in the worker: its descriptor, modules, forms'
// data paths, data composition schemas. objectPath: the descriptor (<root>/Documents/Заказ.xml), the
// object's folder or a file inside it; an external data processor or report: its <Name>.xml, folder
// or a file inside, checked against base (the dump its project is bound to) as checkModuleStatic does.
// validateForm, validateTemplate: the page's validate_form and validate_template checks (finishObjectCheck),
// run on the object's forms and spreadsheet templates.
// Resolves { root, external, base, catalog, files: [{ path (absolute), kind ('descriptor'|'module'|'form'|
// 'schema'|'template'), errors, parseErrors, structure }] } — only the files with something to report.
// platform: what that platform does not load is reported (else the platform of each file's format; platform-compat.js).
export async function checkObjectStatic({ io, objectPath, decode, scriptUrl, fileUrl, batchUrl, base, validateForm, adviseForm, validateTemplate, maxObjects, batchCursor, platform = '', fresh = false }) {
  const path = String(objectPath || '').replace(/[\\/]+$/, '');
  if (!path) throw new Error('Не указан путь объекта');
  const sep = /\\/.test(path) ? '\\' : '/';
  const segs = path.split(/[\\/]/);
  const stem = (i) => segs.slice(0, i + 1).join(sep);
  const run = (job, object) => runInWorker(scriptUrl, { ...job, object: { ...object, platform } }, fileUrl, batchUrl, { type: 'checkObject', fresh });
  // Configuration.xml or its directory: declared objects are checked in bounded batches.
  const configRoot = /(?:^|[\\/])Configuration[.]xml$/i.test(path) ? path.slice(0,path.lastIndexOf(sep)) : path;
  const [configurationXml] = await readTexts(io,[configRoot+sep+'Configuration.xml'],decode);
  if(configurationXml != null) {
    const moduleNames=xml=>{try{const doc=globalThis.WorkbenchXml.parse(xml).documentElement;const cfg=doc.localName==='Configuration'?doc:doc.children.find(c=>c.localName==='Configuration');const children=cfg&&cfg.children.find(c=>c.localName==='ChildObjects');return children?children.children.filter(c=>c.localName==='CommonModule'&&/^[\p{L}_][\p{L}\p{N}_]*$/u.test(c.textContent.trim())).map(c=>c.textContent.trim()):[];}catch{return [];}};
    const job={roots:{'':configRoot},extensions:[],commonModules:moduleNames(configurationXml),sep,openedExtension:''};
    if(base){const baseRoot=String(base).replace(/[\\/]/g,sep);const [mainXml]=await readTexts(io,[baseRoot+sep+'Configuration.xml'],decode);if(!mainXml)throw new Error('base: Configuration.xml unavailable.');if(baseRoot.toLowerCase()!==configRoot.toLowerCase()){const owner=configRoot.split(/[\\/]/).pop();job.roots={'':baseRoot,[owner]:configRoot};job.extensions=[owner];job.openedExtension=owner;job.commonModules=[...moduleNames(mainXml),...moduleNames(configurationXml)];}}
    const r=await run({...job,owner:job.openedExtension},{configuration:true,maxObjects:maxObjects||8,batchCursor:batchCursor||'',root:configRoot,base:base?job.roots['']:null});
    return finishObjectCheck(r,{io,decode,abs:rel=>configRoot+sep+rel.replace(/\//g,sep),validateForm,validateTemplate,root:configRoot,external:false,base:base?job.roots['']:null,format:{context:'config',version:rootVersion(configurationXml)}});
  }
  if(maxObjects!==undefined||batchCursor)throw Object.assign(new Error('INVALID_ARGUMENT: max_objects/batch_cursor are for a configuration root; for one file omit them.'),{code:'INVALID_ARGUMENT'});
  // An external object: the nearest folder (or the path) with <Name>.xml of one.
  const stems = [];
  for (let i = segs.length - 1; i >= 1 && i >= segs.length - 7; i--) { const s = stem(i).replace(/\.xml$/i, ''); if (!stems.includes(s)) stems.push(s); }
  const xmls = await readTexts(io, stems.map((s) => s + '.xml'), decode);
  const at = xmls.findIndex((x) => externalKind(x));
  if (at >= 0) {
    const kind = externalKind(xmls[at]);
    const dir = stems[at].slice(0, stems[at].lastIndexOf(sep));
    const name = stems[at].slice(dir.length + 1);
    const conf = base ? await configurationOf({ io, root: String(base).replace(/[\\/]/g, sep), sep, decode }) : null;
    if (base && !conf) throw new Error('Не найден Configuration.xml конфигурации: ' + base);
    const job = conf || { roots: {}, extensions: [], commonModules: [], sep, openedExtension: '' };
    const folder = kind === 'report' ? 'Reports' : 'DataProcessors';
    const r = await run({ ...job, roots: { ...job.roots, '#ext': dir }, owner: '', external: { name, kind }, openGlobals: !conf }, { dir: folder, name });
    // DataProcessors/<Name>/… of the mounted object is <dir>/<Name>/…
    const abs = (rel) => dir + sep + rel.slice(folder.length + 1).replace(/\//g, sep);
    return finishObjectCheck(r, { io, decode, abs, validateForm, validateTemplate, adviseForm, descriptor: stems[at] + '.xml', configurationXml: conf ? conf.roots[''] + sep + 'Configuration.xml' : '', root: dir, external: true, base: conf ? conf.roots[''] : null, format: { context: 'external', version: rootVersion(xmls[at]) } });
  }
  // An object of a dump: the rightmost folder of a kind whose parent has Configuration.xml.
  for (let i = segs.length - 2; i >= 1; i--) {
    if (!OBJECT_FOLDERS.includes(segs[i])) continue;
    const root = stem(i - 1);
    const job = await configurationOf({ io, root, sep, decode, base });
    if (!job) continue;
    const name = segs[i + 1].replace(/\.xml$/i, '');
    const r = await run({ ...job, owner: job.openedExtension }, { dir: segs[i], name });
    const [conf] = await readTexts(io, [root + sep + 'Configuration.xml'], decode);
    const abs = (rel) => root + sep + rel.replace(/\//g, sep);
    const checked = await finishObjectCheck(r, { io, decode, abs, validateForm, validateTemplate, adviseForm, descriptor: root + sep + segs[i] + sep + name + '.xml', configurationXml: job.roots[''] + sep + 'Configuration.xml', root, external: false, base: job.openedExtension ? job.roots[''] : null, format: { context: 'config', version: rootVersion(conf) } });
    return job.baseMissing ? { ...checked, warning: job.baseMissing } : checked;
  }
  throw new Error('Путь не указывает на объект выгрузки конфигурации или внешнюю обработку: ' + path);
}

// The format version of a dump's root file (<MetaDataObject version="2.17">).
const rootVersion = (xml) => (/<MetaDataObject\b[^>]*\sversion="(\d+\.\d+)"/.exec(String(xml || '').slice(0, 8192)) || [])[1] || '';

// The worker's result with the dump's paths and the errors of the forms' and spreadsheet templates'
// structure (validate_form: validateForm(xml, { context, formatVersion }) -> { errors: [{ message, element }] };
// validate_template: validateTemplate(xml) -> { errors: [message] }); their warnings are for files being
// written, not reported here.
async function finishObjectCheck(r, { io, decode, abs, validateForm, validateTemplate, adviseForm, descriptor, configurationXml, root, external, base, format }) {
  const files = new Map();
  const entry = (path, kind) => files.get(path) || files.set(path, { path, kind, errors: [], parseErrors: [], structure: [] }).get(path);
  for (const f of r.files) {
    const sep = /\\/.test(root) ? '\\' : '/';
    const file = f.kind === 'inherited-form-module' && base ? String(base).replace(/[\\/]/g, sep) + sep + f.path.replace(/\//g, sep) : abs(f.path);
    const row=entry(file,f.kind);row.errors=row.errors.concat(f.errors||[]);row.parseErrors=row.parseErrors.concat(f.parseErrors||[]);
  }
  for (const m of r.misencoded || []) entry(m.path, 'file').structure.push({ message: m.message, element: '' });
  if (validateForm && r.forms.length) {
    const paths = r.forms.map(abs);
    // The layout advice of one object's forms; a batch of a configuration gives none (no descriptor here).
    const [object, configuration] = adviseForm && descriptor ? await readTexts(io, [descriptor, configurationXml || descriptor], decode) : [];
    (await readTexts(io, paths, decode)).forEach((xml, i) => {
      if (xml == null) return;
      let v;
      try { v = validateForm(xml, { context: format.context, formatVersion: format.version }); } catch (err) { v = { errors: [{ message: String((err && err.message) || err) }] }; }
      if (v.errors && v.errors.length) entry(paths[i], 'form').structure = v.errors.map((x) => ({ message: x.message, element: x.element || '', ...(x.line ? { line: x.line } : {}) }));
      if (!adviseForm || !descriptor) return;
      let advice = [];
      try { advice = adviseForm(xml, { object: object || '', configuration: configurationXml ? configuration || '' : '' }) || []; } catch { /* no advice on a form that does not read */ }
      if (advice.length) entry(paths[i], 'form').layout = advice;
    });
  }
  if (validateTemplate && r.spreadsheets && r.spreadsheets.length) {
    const paths = r.spreadsheets.map(abs);
    (await readTexts(io, paths, decode)).forEach((xml, i) => {
      if (xml == null) return;
      let v;
      try { v = validateTemplate(xml); } catch (err) { v = { errors: [String((err && err.message) || err)] }; }
      if (v.errors && v.errors.length) entry(paths[i], 'template').structure = v.errors.map((x) => ({ message: String(x), element: '' }));
    });
  }
  return { root, external, base, catalog: r.catalog, ...(r.checked ? { checked: r.checked } : {}), ...(r.coverage?{coverage:r.coverage,unchecked:(r.unchecked||[]).map(x=>({...x,path:abs(x.path)}))}:{}), files: [...files.values()] };
}

// A source whose module of the job reads as the editor's text: the shared
// caches keep the file's, the parse of this one is not shared.
function editedSource(source, job) {
  if (job.text == null) return source;
  const read = (owner, rel) => (owner === job.owner && rel === job.rel ? job.text : source.read(owner, rel));
  const own = source.cacheKey ? source.cacheKey(job.owner, job.rel) : null;
  const parseCache = source.parseCache && own ? {
    has: (key) => !key.startsWith(own) && source.parseCache.has(key),
    get: (key) => source.parseCache.get(key),
    set: (key, mod) => { if (!key.startsWith(own)) source.parseCache.set(key, mod); },
  } : source.parseCache;
  return Object.assign(Object.create(source), { read, parseCache });
}

// A synchronous source over a reader (worker XHR, Node fs, a test map).
// `shared` keeps file texts and parsed modules between analyses.
// `files` lists every file the analysis depends on, the ones it got from the
// shared caches too: a result is reused only while they all keep their stamps.
// readSync(path) gives the text, null for a missing file, undefined when the
// read failed (not remembered: the next analysis reads it again).
export function readerSource(job, readSync, shared) {
  const files = new Set();
  const path = (owner, rel) => {
    const dir = job.roots[owner];
    return dir == null ? null : dir + job.sep + rel.replace(/\//g, job.sep);
  };
  const parsed = shared ? {
    has: (key) => shared.parsed.has(key),
    get: (key) => { files.add(key.replace(/\|client$/, '')); return shared.parsed.get(key); },
    set: (key, mod) => shared.parsed.set(key, mod),
  } : null;
  return {
    extensions: job.extensions,
    read(owner, rel) {
      const p = path(owner, rel);
      if (p == null) return null;
      files.add(p);
      if (shared && shared.texts.has(p)) return shared.texts.get(p);
      const text = readSync(p);
      if (text === undefined) return null;
      if (shared) shared.texts.set(p, text);
      return text;
    },
    cacheKey: shared ? path : null,
    parseCache: parsed,
    commonModules: () => job.commonModules,
    // Read ahead by the page (functionalOptionContentFor); its files are the result's too.
    functionalOptionContent: job.foContent ? () => { for (const p of job.foFiles || []) files.add(p); return new Map(job.foContent); } : null,
    files,
  };
}

// pure: constant call results; pureDeps: result key -> the files of the
// analysis that computed it (they join the files of one that reuses it).
export function newSharedCache() {
  return { texts: new Map(), parsed: new Map(), stamps: new Map(), pure: new Map(), pureDeps: new Map() };
}

function clearShared(shared) {
  // The plans of configurations (cachedConfigurationPlan) stay: each is checked against its files' stamps when used.
  for (const k of ['texts', 'parsed', 'stamps', 'pure', 'pureDeps']) if (shared[k]) shared[k].clear();
}

// Drops what changed on disk since it was read; stat(paths) -> stamps or null.
export function validateShared(shared, stat, roots = null) {
  const prefixes = roots && roots.map((p) => String(p).replace(/\\/g, '/').replace(/\/+$/, '') + '/');
  const paths = [...new Set([...shared.texts.keys(), ...shared.stamps.keys()])]
    .filter((p) => !prefixes || prefixes.some((r) => p.replace(/\\/g, '/').startsWith(r)));
  if (!paths.length) return 0;
  const stamps = stat(paths);
  if (!stamps) { clearShared(shared); return -1; }
  let changed = 0;
  paths.forEach((p, i) => {
    if ((stamps[i] || '') !== (shared.stamps.get(p) || '')) {
      shared.texts.delete(p);
      shared.parsed.delete(p);
      shared.parsed.delete(p + '|client');
      shared.stamps.delete(p);
      changed++;
    }
  });
  // Cached call results may come from any changed module.
  if (changed) { shared.pure.clear(); if (shared.pureDeps) shared.pureDeps.clear(); }
  return changed;
}

// Stamps of the files an analysis or an event read first: what the next
// validateShared compares. Without them the shared caches are dropped.
function stampFresh(shared, stat, files) {
  const fresh = files.filter((p) => !shared.stamps.has(p));
  const stamps = fresh.length ? stat(fresh) : [];
  if (stamps) fresh.forEach((p, i) => shared.stamps.set(p, stamps[i] || ''));
  else clearShared(shared);
  return !!stamps;
}

// The shared cache of constant call results as the analyzer sees it: a hit
// adds the files that result came from to this analysis' files.
function pureCacheOf(shared, files) {
  if (!shared.pureDeps) shared.pureDeps = new Map();
  const merged = new Set([files]); // file sets already added: each once per analysis
  return {
    has: (key) => shared.pure.has(key),
    get: (key) => {
      const deps = shared.pureDeps.get(key);
      if (deps && !merged.has(deps)) { merged.add(deps); for (const p of deps) files.add(p); }
      return shared.pure.get(key);
    },
    set: (key, value) => { shared.pure.set(key, value); shared.pureDeps.set(key, files); },
  };
}

export function analyzeSync(job, readSync, shared, retainOpening = false) {
  const source = readerSource(job, readSync, shared);
  const index = new ConfigIndex(job.external ? mountExternal(source, job.external) : source);
  const options = { ...(job.options || {}), mocks: job.mocks || null };
  // Call results depend on the data set and on the configuration with its extensions.
  if (shared) { options.pureCache = pureCacheOf(shared, source.files); options.pureCachePrefix = activeRoots(job).join('|') + '|' + mockHash(job.mocks) + '|' + (options.skipBsp ? 'skip-bsp|' : '') + (options.extensionOnly ? 'extensions|' : ''); }
  const analyzer = options.extensionOnly ? null : new FormAnalyzer(index, job.formName, options);
  const report = analyzer ? analyzer.run() : analyzeExtensionCode(index, job.formName, options).report;
  // Absolute module paths, for links from an element to the code that made it.
  const fileOf = (at) => jobFile(job, at);
  for (const e of report.effects) {
    if (e.at) e.file = fileOf(e.at);
    if (e.handlerAt) e.handlerFile = fileOf(e.handlerAt);
  }
  for (const p of report.procedures || []) p.file = fileOf(p.at);
  const xml = index.formXml(job.formName);
  return { report, formXml: xml, files: [...source.files],
    ...(retainOpening && analyzer ? { live: { analyzer, source, state: {}, opening: true, key: analysisIdentity(job, true) } } : {}) };
}

function activeRoots(job) { return ['', ...(job.extensions || []), '#ext'].map((o) => job.roots[o]).filter((r) => r != null); }

// Internal identity of execution inputs, independent of a page/session token.
// Preserve extension order and exact mock data; a short hash alone is not enough
// to lend mutable interpreter state to another request.
function analysisIdentity(job, opening = false) {
  const options = { ...(job.options || {}) };
  delete options.replay; delete options.typed;
  if (opening) delete options.newObject;
  return JSON.stringify([job.formName, job.sep, activeRoots(job), job.extensions, job.commonModules, options, job.mocks || null, job.foContent || null]);
}

// The host's file endpoint, synchronously: the text, null for a missing (or
// hidden) file — the hosts answer 404 — and undefined when the read failed.
function xhrReader(fileUrl) {
  return (path) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', fileUrl + '?p=' + encodeURIComponent(path), false);
    xhr.overrideMimeType('text/plain; charset=utf-8');
    try { xhr.send(null); } catch { return undefined; }
    if (xhr.status === 404 || xhr.status === 403) return null;
    if (xhr.status !== 200) return undefined;
    return xhr.responseText.replace(/^﻿/, '');
  };
}

// Whether the bytes of a file are UTF-8 (asked only for a text that came with replacement characters).
function xhrUtf8(fileUrl, path) {
  const xhr = new XMLHttpRequest();
  xhr.open('GET', fileUrl + '?p=' + encodeURIComponent(path), false);
  xhr.responseType = 'arraybuffer';
  try { xhr.send(null); } catch { return true; }
  if (xhr.status !== 200 || !xhr.response) return true;
  try { new TextDecoder('utf-8', { fatal: true }).decode(xhr.response); return true; } catch { return false; }
}

// The host's batch 'dir-files' verb, synchronously: the names of the files of a folder; null when the
// host has no batch endpoint, [] for a folder that is absent or a host without the verb.
function xhrList(batchUrl) {
  if (!batchUrl) return null;
  return (dir) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', batchUrl, false);
    xhr.setRequestHeader('Content-Type', 'text/plain;charset=UTF-8');
    try { xhr.send('dir-files\n' + dir); } catch { return []; }
    return xhr.status === 200 && xhr.responseText ? xhr.responseText.split('\n').filter(Boolean) : [];
  };
}

// Whether the host serves files to this worker: a cheap existence check of
// the configuration's root file.
function xhrServes(fileUrl, path) {
  const xhr = new XMLHttpRequest();
  xhr.open('GET', fileUrl + '?p=' + encodeURIComponent(path) + '&exists=1', false);
  try { xhr.send(null); } catch { return false; }
  return xhr.status === 200 && xhr.responseText.trim() === '1';
}

// The host's dictionary for the spelling check of names (identifier-spelling.mjs): the batch verb 'spell'
// (Windows' spell checker, packages/1c-form-viewer/native/spell-check.h); null without one — no batch
// endpoint, or none of the language (501): only Latin/Cyrillic lookalikes are checked.
function xhrSpell(batchUrl, lang = 'ru-RU') {
  if (!batchUrl) return null;
  const spell = (words) => {
    if (spell.status === 'unavailable' || !words.length) return null;
    const answers = new Map();
    // The native endpoint limits one request to 5000 words. Leave room for larger modules.
    for (let start = 0; start < words.length; start += 1500) {
      const part = words.slice(start, start + 1500);
      const text = xhrBatch(batchUrl, ['spell', lang, ...part]);
      if (text == null) { spell.status = 'unavailable'; return null; }
      const lines = text.split(/\r?\n/);
      for (let i = 0; i < part.length; i++) {
        const [mark, ...suggest] = (lines[i] || '').split('\t');
        // Missing or malformed answers must never turn into "known word".
        if (mark !== '+' && mark !== '-') { spell.status = 'unavailable'; return null; }
        answers.set(part[i], { known: mark === '+', suggest });
      }
    }
    spell.status = 'ready';
    return answers;
  };
  spell.status = 'not-used';
  return spell;
}

// The spelling check of a check job: on unless the job says spelling: false.
function jobSpelling(msg) {
  if (msg.job && msg.job.spelling === false) return null;
  return { spell: xhrSpell(msg.batchUrl) };
}

// The host's batch 'stat' verb, synchronously: "size:mtime" per path, '' when missing.
function xhrStat(batchUrl) {
  return (paths) => {
    if (!batchUrl) return null;
    const xhr = new XMLHttpRequest();
    xhr.open('POST', batchUrl, false);
    xhr.setRequestHeader('Content-Type', 'text/plain;charset=UTF-8');
    try { xhr.send(['stat', ...paths].join('\n')); } catch { return null; }
    if (xhr.status !== 200) return null;
    const lines = xhr.responseText.split('\n');
    return paths.map((p, i) => lines[i] || '');
  };
}

// The files an analysis of a configuration read, kept by the host between
// sessions: the next worker's first analysis takes their texts in one batch
// read (the host reads them in parallel) instead of one request per file.
// Stamps come first, so a file changed after it was read is dropped by the
// next validateShared. Without the host's batch verbs nothing changes.
const FILE_LIST_KEY = 'bsl-form-analysis-files-v1';
const FILE_LIST_MAX = 30000;
const fileListKey = (job) => FILE_LIST_KEY + ':' + activeRoots(job).join('|') + (job.options?.skipBsp ? ':skip-bsp' : '') + (job.options?.extensionOnly ? ':extensions' : '');

function xhrBatch(batchUrl, lines, binary) {
  if (!batchUrl) return null;
  const xhr = new XMLHttpRequest();
  xhr.open('POST', batchUrl, false);
  if (binary) xhr.responseType = 'arraybuffer';
  xhr.setRequestHeader('Content-Type', 'text/plain;charset=UTF-8');
  try { xhr.send(lines.join('\n')); } catch { return null; }
  return xhr.status === 200 ? (binary ? xhr.response : xhr.responseText) : null;
}

// Texts of a batch read: int32 length (little endian, -1: none) and the bytes, per path.
export function batchTexts(buffer, paths) {
  const view = new DataView(buffer);
  const decoder = new TextDecoder('utf-8');
  const out = [];
  let at = 0;
  for (let i = 0; i < paths.length; i++) {
    if (at + 4 > buffer.byteLength) { out.push(undefined); continue; }
    const length = view.getInt32(at, true);
    at += 4;
    if (length < 0) { out.push(null); continue; }
    out.push(decoder.decode(new Uint8Array(buffer, at, length)).replace(/^﻿/, ''));
    at += length;
  }
  return out;
}

// Before the first analysis of a configuration in this worker; known takes the kept list.
export function prefetchFiles(shared, job, batchUrl, stat, known, batch = xhrBatch) {
  const dir = cacheRoot(job);
  const list = batch(batchUrl, ['cache-get', dir, fileListKey(job)], false);
  if (!list) return 0;
  const listed = list.split('\n').filter(Boolean);
  for (const p of listed) known.add(p);
  const paths = listed.filter((p) => !shared.texts.has(p));
  if (!paths.length) return 0;
  const stamps = stat(paths);
  if (!stamps) return 0;
  const buffer = batch(batchUrl, ['read', '0', '', ...paths], true);
  if (!buffer) return 0;
  const texts = batchTexts(buffer, paths);
  let n = 0;
  paths.forEach((p, i) => {
    if (texts[i] === undefined) return;
    shared.texts.set(p, texts[i]);
    shared.stamps.set(p, stamps[i] || '');
    n++;
  });
  return n;
}

// The descriptors of all common modules (their flags say where a global method runs): the analysis reads each,
// thousands of files in a large configuration; one batch instead of a request each. Absent ones are kept as absent.
export function prefetchCommonModules(shared, job, batchUrl, batch = xhrBatch) {
  const paths = [];
  for (const owner of Object.keys(job.roots || {})) {
    const dir = job.roots[owner];
    if (dir == null) continue;
    for (const name of job.commonModules || []) {
      const p = dir + job.sep + 'CommonModules' + job.sep + name + '.xml';
      if (!shared.texts.has(p)) paths.push(p);
    }
  }
  if (paths.length < 2) return 0;
  const buffer = batch(batchUrl, ['read', '0', '', ...paths], true);
  if (!buffer) return 0;
  const texts = batchTexts(buffer, paths);
  let n = 0;
  paths.forEach((p, i) => {
    if (texts[i] === undefined) return;
    shared.texts.set(p, texts[i]);
    n++;
  });
  return n;
}

// prefetch() runs once, before the first read of a common module's descriptor through source.
export function prefetchOnDemand(source, prefetch) {
  const read = source.read;
  let done = false;
  source.read = function (owner, rel) {
    if (!done && /^CommonModules\/[^/]+\.xml$/i.test(rel)) {
      done = true;
      try { prefetch(); } catch { /* read one by one */ }
    }
    return read.call(this, owner, rel);
  };
  return source;
}

// After an analysis: the files it read join the kept list.
export function rememberFiles(job, batchUrl, files, known, batch = xhrBatch) {
  const fresh = files.filter((p) => !known.has(p));
  if (!fresh.length) return false;
  for (const p of fresh) { known.delete(p); known.add(p); }
  const all = [...known].slice(-FILE_LIST_MAX);
  batch(batchUrl, ['cache-put', cacheRoot(job), fileListKey(job), all.join('\n')], false);
  return true;
}

// Worker entry: { type: 'analyze', id, job, fileUrl, batchUrl } ->
// { type: 'result', id, result } | { type: 'error', id, message }.
// The worker lives for the page: parsed modules and constant call results
// carry over to the next form, checked against the files' stamps first.
// An element's event in the interactive preview: the analyzer with the form's
// current data as mocks runs the handler chain.
// live (optional): the analyzer an earlier event of the same form left,
// { analyzer, source, state } — the event runs on it with what the user entered
// since; the result's `live` is the analyzer for the next event.
// steps (optional): the events of the session before this one, [{ event, state }]
// (createFormSession). Without an analyzer to go on from (undo, a changed module,
// a restarted worker, a failed event) they run again from the opening, so the
// event sees the form as the user does: its items, module variables and data.
export function analyzeEventSync(job, readSync, shared, event, live, steps) {
  let replayed = 0;
  if (!live && steps && steps.length && job.parts) {
    for (const step of steps) live = eventOn(jobForState(job, step.state), readSync, shared, step.event, live).live;
    replayed = steps.length;
  }
  const result = eventOn(job, readSync, shared, event, live);
  result.replayed = replayed;
  if (replayed) result.reused = false;
  return result;
}

// The job of an event for the data the page holds then: the data set, what the
// opening computed and what the user entered (job.parts: { base, created, replay }).
export function jobForState(job, state) {
  const { base, created, replay } = job.parts;
  return { ...job, options: { ...(job.options || {}), newObject: true, replay, typed: replay ? { ...(state || {}) } : null },
    mocks: { ...base, data: replay ? { ...(base.data || {}) } : { ...created, ...(base.data || {}), ...(state || {}) } }, state: { ...(state || {}) } };
}

function eventOn(job, readSync, shared, event, live) {
  if (live?.opening && (!job.options?.replay || live.key !== analysisIdentity(job, true) || !live.analyzer.canResumeOpening(job.options))) live = null;
  const state = job.state || {};
  const since = live ? typedSince(live.state, state) : null;
  let analyzer, source;
  if (since) {
    ({ analyzer, source } = live);
    if (live.opening) {
      analyzer.options.newObject = job.options.newObject;
      analyzer.options.replay = false;
      analyzer.finishOpening(since);
    } else analyzer.nextEvent(since);
  } else {
    source = readerSource(job, readSync, shared);
    analyzer = new FormAnalyzer(new ConfigIndex(job.external ? mountExternal(source, job.external) : source), job.formName, { ...(job.options || {}), mocks: job.mocks || null });
  }
  const report = analyzer.runEvent(event);
  if (job.options?.extensionOnly) report.effects = extensionCodeEffects(analyzer.index, job.formName, report.effects, job.customElements);
  for (const e of report.effects) {
    const file = jobFile(job, e.at);
    if (file) e.file = file;
  }
  // The call tree's methods link to their modules too.
  const walk = (n) => {
    const file = jobFile(job, n.at);
    if (file) n.file = file;
    for (const c of n.children || []) walk(c);
  };
  if (report.trace) walk(report.trace.root);
  // The data as the page keeps it after this event (createFormSession: what
  // the handlers assigned joins what the user entered).
  const after = { ...state };
  for (const v of report.values) if (v.raw !== undefined) after[v.path] = v.raw;
  return { report, files: [...source.files], reused: !!since, fromOpening: !!(since && live.opening), live: { analyzer, source, state: after } };
}

// The values entered since an analyzer's last event (path -> raw): a value
// taken back is null (empty), changed rows replace the collection's rows.
function typedSince(before, now) {
  const out = {};
  for (const k of Object.keys(before || {})) if (!(k in now)) out[k] = null;
  for (const [k, v] of Object.entries(now)) {
    if (JSON.stringify(v) === JSON.stringify(before[k])) continue;
    out[k] = v;
  }
  return out;
}

export function workerMain(scope) {
  // The list of system enumerations, when the build has it (next to this script).
  try { if (!scope.BslSystemEnums && typeof scope.importScripts === 'function') scope.importScripts('bsl-system-enums.js'); } catch { /* not in this build */ }
  // The code's names of form item properties and their values (Form.xml of the "+ Код" view).
  try { if (!scope.BslFormItemNames && typeof scope.importScripts === 'function') scope.importScripts('bsl-form-item-names.js'); } catch { /* not in this build */ }
  // The query builder's parser for СхемаЗапроса.
  try { if (!scope.BslQueryBuilderCore && typeof scope.importScripts === 'function') scope.importScripts('query-builder-core.js'); } catch { /* without it a schema stays unknown */ }
  const shared = newSharedCache();
  const served = new Set(); // configuration roots the host was seen to serve
  const kept = new Map(); // fileListKey -> the files of its analyses (prefetched once per worker)
  // The analyzer of the interactive form's last event: the next event of the
  // same input session goes on from it ({ id, key, token, analyzer, source, state }).
  let live = null;
  let opening = null; // one unconsumed opening, never shared by two sessions
  scope.onmessage = async (event) => {
    const msg = event.data || {};
    if (msg.type === 'formOverlay') {
      try {
        const { result, xml, exts, dict } = msg.job;
        const view = result ? codeOverlay(result, dict) : extensionOverlay(xml, exts, dict);
        scope.postMessage({ type: 'result', id: msg.id, result: view });
      } catch (err) {
        scope.postMessage({ type: 'error', id: msg.id, message: String(err.message || err) });
      }
      return;
    }
    if (msg.type === 'event') {
      // Taken: an event that fails leaves no analyzer to go on from.
      const s = msg.session || null;
      const prev = live;
      live = null;
      try {
        const t0 = Date.now();
        const reader = xhrReader(msg.fileUrl);
        const stat = xhrStat(msg.batchUrl);
        // A changed module: the analyzer holds the old one.
        const changed = validateShared(shared, stat, activeRoots(msg.job));
        if (changed) opening = null;
        const identity = analysisIdentity(msg.job);
        let reuse = !changed && s && prev && prev.id === s.id && prev.key === s.key && prev.identity === identity && prev.token === s.after ? prev : null;
        if (!reuse && !changed && s && !s.after && !s.steps?.length && opening && s.openingToken === opening.token) {
          reuse = opening; opening = null;
        }
        const result = analyzeEventSync(msg.job, reader, shared, msg.event, reuse, s && s.steps);
        // What the handler read first keeps its place in the caches.
        const stamped = stampFresh(shared, stat, result.files);
        if (!stamped) opening = null;
        if (s && stamped) live = { ...result.live, id: s.id, key: s.key, identity, token: s.token };
        scope.postMessage({ type: 'result', id: msg.id, result: { report: result.report, seconds: (Date.now() - t0) / 1000, reused: result.reused, fromOpening: result.fromOpening, replayed: result.replayed } });
      } catch (err) {
        scope.postMessage({ type: 'error', id: msg.id, message: String(err && err.stack || err) });
      }
      return;
    }
    if (msg.type === 'objectSets') {
      try {
        const reader = xhrReader(msg.fileUrl);
        const stat = xhrStat(msg.batchUrl);
        if (validateShared(shared, stat, activeRoots(msg.job))) { opening = null; live = null; }
        const source = readerSource(msg.job, reader, shared);
        const mounted = msg.job.external ? mountExternal(source, msg.job.external) : source;
        const result = objectSetColumns(new ConfigIndex(mounted), msg.job);
        if (!stampFresh(shared, stat, [...source.files])) { opening = null; live = null; }
        scope.postMessage({ type: 'result', id: msg.id, result });
      } catch (err) {
        scope.postMessage({ type: 'error', id: msg.id, message: String((err && err.message) || err) });
      }
      return;
    }
    if (msg.type === 'queryFields' || msg.type === 'valueShape') {
      try {
        const stat = xhrStat(msg.batchUrl);
        if (validateShared(shared, stat, activeRoots(msg.job))) { opening = null; live = null; }
        const source = readerSource(msg.job, xhrReader(msg.fileUrl), shared);
        const mounted = msg.job.external ? mountExternal(source, msg.job.external) : source;
        const result = (msg.type === 'valueShape' ? valueShapeAt : queryFieldsAt)(new ConfigIndex(editedSource(mounted, msg.job)), msg.job);
        if (!stampFresh(shared, stat, [...source.files])) { opening = null; live = null; }
        scope.postMessage({ type: 'result', id: msg.id, result });
      } catch (err) {
        scope.postMessage({ type: 'error', id: msg.id, message: String((err && err.message) || err) });
      }
      return;
    }
    if (msg.type === 'substitute') {
      try {
        clearShared(shared); opening = null; live = null;
        const source = readerSource(msg.job, xhrReader(msg.fileUrl), shared);
        const result = substituteTestContexts(new ConfigIndex(source), msg.job);
        scope.postMessage({ type: 'result', id: msg.id, result });
      } catch (err) {
        scope.postMessage({ type: 'error', id: msg.id, message: (err && err.code ? err.code + ': ' : '') + String((err && err.message) || err) });
      }
      return;
    }
    if (msg.type === 'evaluate') {
      try {
        // The platform's names: a call of anything else is of the configuration's code.
        try { if (!scope.BslPlatformCatalog && typeof scope.importScripts === 'function') scope.importScripts('bsl-platform-catalog.js'); } catch { /* told apart no more */ }
        const reader = xhrReader(msg.fileUrl);
        const stat = xhrStat(msg.batchUrl);
        if (validateShared(shared, stat, activeRoots(msg.job))) { opening = null; live = null; }
        const source = readerSource(msg.job, reader, shared);
        // An external object (moduleJob) is mounted where the configuration's would be.
        const index = new ConfigIndex(msg.job.external ? mountExternal(source, msg.job.external)
          : msg.job.loose ? editedSource(mountLoose(source, msg.job.loose), msg.job) : source);
        const result = msg.job.dynamic ? runDynamic(index, { ...msg.job, ...msg.job.dynamic })
          : msg.job.variants ? evaluateVariants(index, msg.job)
            : msg.job.fill || msg.job.mocks_base ? evaluateFilled(index, msg.job) : evaluateFully(index, msg.job);
        if (!stampFresh(shared, stat, [...source.files])) { opening = null; live = null; }
        scope.postMessage({ type: 'result', id: msg.id, result });
      } catch (err) {
        scope.postMessage({ type: 'error', id: msg.id, message: String((err && err.message) || err) });
      }
      return;
    }
    // A source-check request must not acquire unrelated provenance from earlier jobs.
    if (msg.fresh && (msg.type === 'check' || msg.type === 'checkObject')) { clearShared(shared); opening = null; live = null; }
    if (msg.type === 'check') {
      try {
        // The platform's types for the static check: a large table, loaded on its first use.
        try { if (!scope.BslPlatformCatalog && typeof scope.importScripts === 'function') scope.importScripts('bsl-platform-catalog.js'); } catch { /* without it the platform's names are not checked */ }
        const reader = xhrReader(msg.fileUrl);
        const stat = xhrStat(msg.batchUrl);
        if (validateShared(shared, stat, activeRoots(msg.job))) { opening = null; live = null; }
        try { prefetchCommonModules(shared, msg.job, msg.batchUrl); } catch { /* read one by one */ }
        const source = readerSource(msg.job, reader, shared);
        const mounted = msg.job.external ? mountExternal(source, msg.job.external) : msg.job.loose ? mountLoose(source, msg.job.loose) : source;
        const checked = new ConfigIndex(editedSource(mounted, msg.job));
        const spelling = msg.job.run ? null : jobSpelling(msg);
        const result = msg.job.run ? hostRun(checked, { ...msg.job.run, rel: msg.job.rel, owner: msg.job.owner })
          : staticCheck(checked, { rel: msg.job.rel, owner: msg.job.owner, openGlobals: !!msg.job.openGlobals, spelling });
        if (!msg.job.run) {
          result.catalog = !!scope.BslPlatformCatalog;
          result.spelling = spelling ? (spelling.spell ? spelling.spell.status : 'unavailable') : 'disabled';
        }
        stampFresh(shared, stat, [...source.files]);
        scope.postMessage({ type: 'result', id: msg.id, result });
      } catch (err) {
        scope.postMessage({ type: 'error', id: msg.id, message: String((err && err.message) || err) });
      }
      return;
    }
    if (msg.type === 'checkObject') {
      try {
        // The platform's types and the expression language of a data composition schema, on their first use.
        // And the object editor's reading of a descriptor (checkDescriptor), the type names the form validator knows.
        for (const [name, script] of [['BslPlatformCatalog', 'bsl-platform-catalog.js'], ['DcsExprCatalog', 'dcs-expr-catalog.js'], ['DcsExpr', 'dcs-expr.js'],
          ['WorkbenchXml', 'workbench-xml.js'], ['MetadataEditCore', 'metadata-edit.js'], ['MetadataEdit', 'metadata-edit-ops.js'], ['MetadataCreate', 'metadata-create.js'],
          ['WorkbenchSpec', 'workbench-spec-metadata.js'], ['FormValidate', 'form-validate.js'], ['PlatformCompat', 'platform-compat.js']]) {
          const loaded = name === 'WorkbenchSpec' ? scope.WorkbenchSpec && scope.WorkbenchSpec.metadata : scope[name];
          try { if (!loaded && typeof scope.importScripts === 'function') scope.importScripts(script); } catch { /* that part stays unchecked */ }
        }
        // The XDTO model of a platform, when the platform check first asks for it (platform-xdto-<platform>.js).
        if (scope.PlatformCompat && !scope.PlatformXdtoLoad && typeof scope.importScripts === 'function')
          scope.PlatformXdtoLoad = (platform) => scope.importScripts('platform-xdto-' + String(platform).replace(/[^0-9.]/g, '') + '.js');
        const reader = xhrReader(msg.fileUrl);
        const stat = xhrStat(msg.batchUrl);
        if (validateShared(shared, stat, activeRoots(msg.job))) { opening = null; live = null; }
        // An object check also names files the platform will not read: a descriptor whose bytes are not
        // the encoding it declares, and (source.list) files the configuration does not list.
        const misencoded = new Map();
        const checked = (path) => {
          const text = reader(path);
          if (shared && shared.misencoded) shared.misencoded.delete(path);
          if (text && /\.xml$/i.test(path) && text.indexOf(String.fromCharCode(0xFFFD)) >= 0 && scope.FormValidate && scope.FormValidate.encodingIssue && !xhrUtf8(msg.fileUrl, path)) {
            const issue = scope.FormValidate.encodingIssue(text, 'windows-1251');
            if (issue) misencoded.set(path, issue);
          }
          return text;
        };
        const source = readerSource(msg.job, checked, shared);
        // The descriptors of all common modules come in one batch read, but only when the check first asks for
        // one (a module checked, the global modules looked up): an object of no modules — most of a batch of a
        // configuration root — does not wait for thousands of files.
        prefetchOnDemand(source, () => prefetchCommonModules(shared, msg.job, msg.batchUrl));
        const list = xhrList(msg.batchUrl);
        if (list) source.list =(owner, rel) => { const dir = msg.job.roots[owner]; return dir == null ? [] : list(dir + msg.job.sep + rel.replace(/\//g, msg.job.sep)); };
        const mounted = msg.job.external ? mountExternal(source, msg.job.external) : source;
        let result;
        const index=new ConfigIndex(mounted);
        if(msg.job.object.configuration){
          if(!scope.WorkbenchXml&&typeof scope.importScripts==='function')scope.importScripts('workbench-xml.js');
          if(!scope.WorkbenchXml)throw new Error('Strict XML parser unavailable for configuration check.');
          // The plan is kept between batches while its files keep their stamps (the host's batch 'stat').
          const dirOf=msg.job.roots[msg.job.owner||''],abs=(rel)=>dirOf+msg.job.sep+rel.replace(/\//g,msg.job.sep);
          const plan=cachedConfigurationPlan(shared,index,{owner:msg.job.owner,parse:scope.WorkbenchXml.parse,key:JSON.stringify([msg.job.roots,msg.job.owner||'']),stamps:dirOf==null?null:(rels)=>stat(rels.map(abs))});
          const paging=await configurationCursor(plan,{root:msg.job.object.root,base:msg.job.object.base,limit:msg.job.object.maxObjects,cursor:msg.job.object.batchCursor});
          result=checkConfigurationBatch(index,{owner:msg.job.owner,plan,start:paging.start,limit:paging.limit,parse:scope.WorkbenchXml.parse,spelling:jobSpelling(msg),platform:msg.job.object.platform||''});
          Object.assign(result.coverage,{next_batch:paging.next_batch,object_list_revision:paging.object_list_revision});
        }else result=checkObject(index, { ...msg.job.object, owner: msg.job.owner, openGlobals: !!msg.job.openGlobals, spelling: jobSpelling(msg) });
        result.catalog = !!scope.BslPlatformCatalog;
        // A text read before stays in the shared cache: the file is asked again while it is kept as misread.
        for (const p of source.files) if (/\.xml$/i.test(p) && !misencoded.has(p) && shared && (shared.misencoded || (shared.misencoded = new Map())).has(p)) misencoded.set(p, shared.misencoded.get(p));
        if (shared) for (const [p, issue] of misencoded) (shared.misencoded || (shared.misencoded = new Map())).set(p, issue);
        if (misencoded.size) result.misencoded = [...misencoded].map(([path, message]) => ({ path, message }));
        stampFresh(shared, stat, [...source.files]);
        scope.postMessage({ type: 'result', id: msg.id, result });
      } catch (err) {
        scope.postMessage({ type: 'error', id: msg.id, message: String((err && err.message) || err) });
      }
      return;
    }
    if (msg.type !== 'analyze') return;
    try {
      const reader = xhrReader(msg.fileUrl);
      const stat = xhrStat(msg.batchUrl);
      // A worker the host does not serve files to sees nothing: say so.
      const root = msg.job.roots[''] != null ? msg.job.roots[''] + msg.job.sep + 'Configuration.xml'
        : msg.job.roots['#ext'] + msg.job.sep + msg.job.external.name + '.xml';
      if (!served.has(root)) {
        if (!xhrServes(msg.fileUrl, root)) {
          scope.postMessage({ type: 'error', id: msg.id, message: 'worker-io' });
          return;
        }
        served.add(root);
      }
      const t0 = Date.now();
      const changed = validateShared(shared, stat, activeRoots(msg.job));
      if (changed) live = null;
      opening = null;
      const listKey = fileListKey(msg.job);
      if (!kept.has(listKey)) {
        kept.set(listKey, new Set());
        try { prefetchFiles(shared, msg.job, msg.batchUrl, stat, kept.get(listKey)); } catch { /* read one by one */ }
      }
      const cachedBefore = shared.texts.size;
      const result = analyzeSync(msg.job, reader, shared, true);
      const stamped = stampFresh(shared, stat, result.files);
      if (stamped) try { rememberFiles(msg.job, msg.batchUrl, result.files, kept.get(listKey)); } catch { /* the list is a hint */ }
      if (!stamped) live = null;
      if (stamped && result.live && result.report.refused !== true && !result.report.notes.some((n) => /^(error|parse|budget):/.test(n))) opening = { ...result.live, token: msg.id };
      const files = {};
      for (const p of result.files) files[p] = shared.stamps.get(p) || '';
      scope.postMessage({ type: 'result', id: msg.id, result: {
        report: result.report, formXml: result.formXml, files, stamped,
        openingToken: opening ? msg.id : null,
        stats: { seconds: (Date.now() - t0) / 1000, files: result.files.length, fromCache: cachedBefore, invalidated: changed },
      } });
    } catch (err) {
      scope.postMessage({ type: 'error', id: msg.id, message: String(err && err.stack || err) });
    }
  };
}

const results = new Map(); // formPath#mocks -> Promise<result>, oldest first
const RESULTS_KEPT = 24;
let worker = null;
let workerUrl = '';
let nextId = 1;
const pending = new Map();

// Ends the worker; what it was still to answer is rejected, not left waiting.
function dropWorker(message) {
  if (worker) worker.terminate();
  worker = null;
  for (const p of pending.values()) p.reject(new Error(message));
  pending.clear();
}

function getWorker(scriptUrl) {
  if (worker && workerUrl === scriptUrl) return worker;
  if (worker) dropWorker('Фоновый поток анализа перезапущен');
  worker = new Worker(scriptUrl);
  workerUrl = scriptUrl;
  worker.onmessage = (event) => {
    const msg = event.data || {};
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.type === 'result') p.resolve(msg.result);
    else if (msg.message === 'worker-io') {
      p.reject(new Error('Хост не отдаёт файлы фоновому потоку'));
      dropWorker('Хост не отдаёт файлы фоновому потоку');
    } else p.reject(new Error(msg.message));
  };
  worker.onerror = (e) => dropWorker(e.message || 'worker error');
  return worker;
}

// The step budget counts the interpreter's own steps, not the work of a native RegExp or of a
// host call inside one: a job past this has the worker ended, and the jobs behind it are not
// left waiting for an answer that never comes.
const WORKER_JOB_MS = 120000;
// A run of the code: what the interpreter gets through in that time (about 30 s).
// A run may take the seconds it asks for and what the reading of the sources needs.
const jobTime = (job) => (job && job.run ? Math.max(WORKER_JOB_MS, (Math.min(HOST_LIMITS.seconds.max, Number(job.run.limits && job.run.limits.seconds) || 0) + 30) * 1000) : WORKER_JOB_MS);

function runInWorker(scriptUrl, job, fileUrl, batchUrl, extra, signal) {
  if (signal) {
    return new Promise((resolve, reject) => {
      signal.throwIfAborted();
      // A cancellable job owns its worker, so stopping it cannot interrupt a
      // different form's events or a module analysis.
      const w = new Worker(scriptUrl);
      const id = nextId++;
      const finish = (fn, value) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        w.terminate();
        fn(value);
      };
      const abort = () => finish(reject, signal.reason);
      const timer = setTimeout(() => finish(reject, new Error('Истекло время расчёта формы')), jobTime(job));
      signal.addEventListener('abort', abort, { once: true });
      w.onerror = (e) => finish(reject, new Error(e.message || 'Ошибка фонового потока'));
      w.onmessage = ({ data }) => {
        if (data.id !== id) return;
        if (data.type === 'result') finish(resolve, data.result);
        else finish(reject, new Error(data.message === 'worker-io' ? 'Хост не отдаёт файлы фоновому потоку' : data.message));
      };
      try {
        const abs = (u) => u ? new URL(u, globalThis.location?.href).href : '';
        w.postMessage({ type: 'analyze', id, job, fileUrl: abs(fileUrl), batchUrl: abs(batchUrl), ...extra });
      } catch (err) { finish(reject, err); }
    });
  }
  return new Promise((resolve, reject) => {
    let w;
    try { w = getWorker(scriptUrl); } catch (err) { reject(err); return; }
    const id = nextId++;
    const timer = setTimeout(() => {
      if (pending.has(id)) dropWorker('Анализ формы не уложился в ' + jobTime(job) / 1000 + ' с: фоновый поток остановлен');
    }, jobTime(job));
    const done = (fn) => (value) => { clearTimeout(timer); fn(value); };
    pending.set(id, { resolve: done(resolve), reject: done(reject) });
    const abs = (u) => (u ? new URL(u, typeof location !== 'undefined' ? location.href : undefined).href : '');
    try {
      w.postMessage({ type: 'analyze', id, job, fileUrl: abs(fileUrl), batchUrl: abs(batchUrl), ...(extra || {}) });
    } catch (err) { pending.delete(id); reject(err); }
  });
}

// Runs an element's event of an analyzed form with its current data.
// result: of analyzeForm; event: { item, command, event, handlers };
// state: data path -> mock value (what the user typed or chose).
// session (optional): { id, after, token } of createFormSession — the worker
// goes on from the analyzer of the event `after` named instead of opening the
// form again, and keeps this one's as `token`.
// Resolves { report, seconds, reused }.
export function runFormEvent({ result, scriptUrl, fileUrl, batchUrl, event, state, mocks, session }) {
  if (!result || !result.job) return Promise.reject(new Error('Нет результата анализа формы'));
  const base = mocks || result.job.mocks || {};
  // What the creation code computed (form attributes, Объект fields) holds
  // unless the user changed it; the rest of a new object is empty.
  const created = {};
  for (const v of (result.report && result.report.values) || []) if (v.raw !== undefined) created[v.path] = v.raw;
  // The opening is replayed first (form attributes, items made by the code, their
  // properties) when a data set describes the object; what the user entered goes on top.
  const replay = !!(base.data && Object.keys(base.data).length);
  // A replayed opening starts from the data set itself: what the opening computed
  // (ПодключеныОбработчикиЛокализация and the like) would change the course of it.
  const job = jobForState({ ...result.job, parts: { base, created, replay } }, state || {});
  if (job.options.extensionOnly) {
    const effects = result.report.effects || [];
    job.customElements = {
      items: effects.filter(e => e.op === 'addItem').map(e => e.name.toLowerCase()),
      commands: effects.filter(e => e.op === 'addCommand').map(e => e.name.toLowerCase()),
    };
  }
  // The analyzer goes on only for the same form and data set.
  const live = session ? { ...session, openingToken: result.openingToken, key: result.job.formName + '|' + Object.values(result.job.roots).join('|') + '|' + mockHash(base) + '|' + replay } : null;
  return runInWorker(scriptUrl, job, fileUrl, batchUrl, { type: 'event', event, session: live });
}

// The code view of a form after interactive events: the creation effects,
// then each event's effects in order, the conditional appearance evaluated
// with the current data and the values shown in the fields.
export function interactiveOverlay(result, runtime, dict) {
  const m = mergedOf(result.formXml);
  const report = { ...result.report, effects: result.report.effects.concat(runtime.effects || []) };
  const d = formData(result, runtime.state);
  return buildOverlay({ xml: m.xml, extensionChanges: m, report, mode: 'code', dict, state: d.state, objects: d.objects });
}

export function formItemInfo(xml, name, event) { return formItemDetails(xml, name, event); }

// The interactive form of the "+ Код" view, shared by the hosts: what the
// user enters in fields and tables and the effects of the handlers it runs,
// applied over the form after its creation code; undo; a recorded scenario
// of actions that can be replayed.
//   opts: { path, result (analyzeForm), dict, mocks() -> the data set or null,
//           baseView() -> the code view before any input (codeOverlay),
//           runEvent({ result, event, state, mocks, session }) -> Promise<{ report, seconds }> (runFormEvent),
//           fieldChoices(dataPath, xml) -> Promise<[{ value, text }]>,
//           onUpdate({ tabs }) — redraw (tabs: Pages id -> page id the last event switched),
//           onBusy() — the busy flag changed,
//           onOpenForm(open) — a handler opened a window (report.formOpens: name, params, notify…)
//             or asked the user ({ dialog }: report.dialogs — a question or a warning, one at a time),
//           onClose(closing) — a handler closed this form ({ result, choice }) }
// s.deliver(open, result, chosen): the window opened by this form closed with
// its result: the continuation or ОбработкаВыбора of this form runs.
// s.answerDialog(dialog, button): the user pressed a button of a question the
// code asked (null: closed it); the event ran with the default answer, another
// one runs it again with that answer (kept for the session's next events too).
// The session's fields (state, texts, effects, overlay, busy, last, rows) are
// read by the hosts; actions: { kind: change|click|cell|add|delete|activate, ... }.
let formSessions = 0;
export function createFormSession(opts) {
  const clone = (x) => JSON.parse(JSON.stringify(x === undefined ? null : x));
  const handlersSet = (h) => !!(h && (h.main || h.override || (h.before && h.before.length) || (h.after && h.after.length)));
  const cache = new WeakMap();
  const s = {
    path: opts.path, result: opts.result, state: {}, texts: {}, effects: [], overlay: null,
    busy: false, last: '', rows: {}, history: [], log: [],
    // The last action's result for the view (eventOutcome): { kind, text, details }.
    outcome: null,
    // Why a field shows «?»: data path -> the expression the analysis could not compute.
    whys: {},
    // The worker's analyzer after the last event: the next one goes on from it.
    token: '',
    // The events run so far with the data they ran on: the worker runs them
    // again when it has no analyzer to go on from.
    steps: [],
    // The buttons pressed in the questions of the code: question key -> button key.
    answers: {},
    // The messages to the user (Сообщить) of the opening and the actions so far, as 1C lists them
    // under the form: [{ text, cond, src }].
    messages: [],
  };
  const openingMessages = () => messagesOf(opts.result && opts.result.report);
  s.messages = openingMessages();
  s.clearMessages = () => { s.messages = []; opts.onUpdate && opts.onUpdate({ tabs: {}, messages: true }); };
  const sid = 's' + (++formSessions) + ':' + Date.now().toString(36);
  let events = 0;
  const view = () => s.overlay || opts.baseView();
  const info = (name, event) => {
    const v = view();
    if (!v) return null;
    let c = cache.get(v);
    if (!c) { c = new Map(); cache.set(v, c); }
    const key = name + '|' + (event || 'OnChange');
    if (!c.has(key)) c.set(key, formItemDetails(v.xml, name, event || 'OnChange'));
    return c.get(key);
  };
  const tableRows = (table) => {
    const tables = (view() && view().tables) || {};
    for (const t of Object.values(tables)) if (t.name === table) return { path: t.path, rows: clone(t.rows || []) };
    return null;
  };
  let chain = Promise.resolve();
  // The questions and warnings of the last event still to be shown.
  let dialogQueue = [];
  const nextDialog = () => {
    const d = dialogQueue.shift();
    if (d && opts.onOpenForm) opts.onOpenForm({ dialog: d, name: d.title || (d.kind === 'warning' ? 'Предупреждение' : 'Вопрос'), src: d.src });
  };

  // Runs an event in the worker and puts its result into the session.
  function run(event, name) {
    if (Object.keys(s.answers).length) event = { ...event, answers: { ...s.answers } };
    const h = event.handlers;
    const any = handlersSet(h) || !!event.choice;
    s.busy = true;
    s.running = name;
    s.since = Date.now();
    opts.onBusy && opts.onBusy();
    const token = sid + ':' + (++events);
    const session = { id: sid, after: s.token, token, steps: s.steps.slice() };
    const sent = clone(s.state);
    const job = any ? opts.runEvent({ result: s.result, event, state: s.state, mocks: opts.mocks(), session }) : Promise.resolve({ report: { effects: [] }, seconds: 0 });
    let tabs = {};
    let opened = [];
    let closing = null;
    // Whatever happens to the event or to the redraw of its result, the
    // session is no longer busy afterwards.
    return job.then((res) => {
      if (any) { s.token = token; s.steps.push({ event: clone(event), state: sent }); }
      const effects = (res.report && res.report.effects) || [];
      s.effects = s.effects.concat(effects);
      // What the handler assigned becomes the form's data for the next events
      // and the fields; a typed text of such a field gives way.
      // A value it computed and the analysis could not shows as «?».
      const assigned = new Set();
      const unknown = [];
      const changed = [];
      // The form's data the event changed, before and after: the summary of the event.
      const changes = [];
      // What the form showed before: the data set, what the opening computed, what was entered.
      const before = formData(s.result, s.state).state;
      for (const v of (res.report && res.report.values) || []) {
        if (v.raw === undefined) continue;
        if (v.raw === UNKNOWN_VALUE && s.state[v.path] !== UNKNOWN_VALUE) unknown.push(v);
        const differs = JSON.stringify(before[v.path]) !== JSON.stringify(v.raw);
        if (differs) changes.push({ path: v.path, before: dataValueText(before[v.path]), after: v.raw === UNKNOWN_VALUE ? '?' : v.text != null ? v.text : dataValueText(v.raw),
          unknown: v.raw === UNKNOWN_VALUE, why: v.why || '' });
        if (v.raw === UNKNOWN_VALUE) s.whys[v.path] = v.why || '';
        else { delete s.whys[v.path]; if (differs) changed.push(v.path); }
        s.state[v.path] = v.raw;
        assigned.add(String(v.path).toLowerCase());
      }
      for (const n of Object.keys(s.texts)) {
        const i = info(n);
        if (i && assigned.has(String(i.dataPath).toLowerCase())) delete s.texts[n];
      }
      const props = effects.filter((e) => e.op === 'setProp' || e.op === 'setFormProp');
      const applied = props.filter((e) => !e.cond.length).length;
      const handler = any ? (h.override || h.main || (h.after && h.after[0]) || (h.before && h.before[0]) || (event.choice && event.choice.handlers.main) || '') : '';
      // A choice the element refused leaves the field as it was.
      if (event.choice && !(event.choice.path in s.state)) delete s.texts[name];
      s.outcome = eventOutcome({ name, handler: any ? handler : '', report: res.report || {}, applied, conditional: props.length - applied, changed, unknown, seconds: res.seconds });
      s.outcome.changes = changes;
      s.messages = s.messages.concat(messagesOf(res.report));
      s.outcome.trace = (res.report && res.report.trace) || null;
      s.outcome.effects = effects;
      // Windows the handler opened and a close of this form, for the host after the redraw.
      const report = res.report || {};
      opened = (report.formOpens || []).filter((o) => !o.answered && !o.cond);
      closing = report.closing && !report.closing.cond ? report.closing : null;
      for (const o of (report.formOpens || []).filter((x) => !x.answered && x.cond)) s.outcome.details.push('форма ' + o.name + ' открывается по условию — не открыта' + (o.src ? ' — ' + o.src : ''));
      // The questions of the code: shown one by one after the redraw; the event
      // went on with the default button (or the one pressed before).
      const dialogs = report.dialogs || [];
      dialogQueue = dialogs.filter((d) => !d.cond && (d.kind === 'warning' || !d.answered));
      for (const d of dialogs.filter((x) => x.kind === 'question')) {
        const b = (d.buttons || []).find((x) => x.value === d.answer);
        s.outcome.details.push('вопрос «' + d.text + '»' + (d.cond ? ' задаётся по условию' : '') + ': ' + (d.answered ? 'ответ' : 'ответ по умолчанию') + ' «' + (b ? b.text : d.answer) + '»' + (d.src ? ' — ' + d.src : ''));
      }
      s.last = s.outcome.text;
      const shown = interactiveOverlay(s.result, { effects: s.effects, state: s.state }, opts.dict);
      for (const [id, n] of Object.entries(shown.ids || {})) if (Object.prototype.hasOwnProperty.call(s.texts, n)) (shown.values = shown.values || {})[id] = s.texts[n];
      s.overlay = shown;
      // Pages this event switched (ТекущаяСтраница) show their new page after the redraw.
      const switched = new Set(effects.filter((e) => e.op === 'setProp' && !e.cond.length && /^(текущаястраница|currentpage)$/i.test(e.prop)).map((e) => String(e.item).toLowerCase()));
      for (const [id, page] of Object.entries(shown.pages || {})) if (switched.has(String((shown.ids || {})[id] || '').toLowerCase())) tabs[id] = page;
    }).catch((error) => {
      s.outcome = { kind: 'error', text: name + ': ошибка — ' + String((error && error.message) || error), details: [] };
      s.last = s.outcome.text;
    }).then(() => {
      s.busy = false;
      s.running = '';
      opts.onBusy && opts.onBusy();
      opts.onUpdate && opts.onUpdate({ tabs });
      for (const o of opened) opts.onOpenForm && opts.onOpenForm(o);
      if (closing && opts.onClose) opts.onClose(closing);
      nextDialog();
    });
  }

  // One user action: remembered for undo and the scenario, then run.
  function act(action) {
    const step = () => {
      s.history.push({ state: clone(s.state), texts: { ...s.texts }, effects: s.effects.slice(), rows: { ...s.rows }, overlay: s.overlay, last: s.last, outcome: s.outcome, whys: { ...s.whys }, messages: s.messages.slice(), log: s.log.length, token: s.token, steps: s.steps.length });
      s.log.push(clone(action));
      return perform(action);
    };
    chain = chain.then(step, step);
    return chain;
  }

  function perform(a) {
    if (a.answers) Object.assign(s.answers, a.answers);
    switch (a.kind) {
      case 'change': {
        const i = info(a.name);
        if (!i || !i.dataPath) return Promise.resolve();
        // A value chosen (list, calendar) passes the element's ОбработкаВыбора first,
        // which puts it into the data unless it refuses.
        const c = a.choice ? info(a.name, 'ChoiceProcessing') : null;
        const choice = c && handlersSet(c.handlers) ? { value: a.value, path: i.dataPath, handlers: c.handlers } : null;
        if (!choice) s.state[i.dataPath] = a.value;
        if (a.text !== undefined && a.text !== null) s.texts[a.name] = a.text; else delete s.texts[a.name];
        return run({ handlers: i.handlers, item: a.name, event: 'OnChange', ...(choice ? { choice } : {}) }, a.name);
      }
      case 'click': {
        const i = info(a.name, 'Click');
        if (!i || (!i.command && !handlersSet(i.handlers))) return Promise.resolve();
        // A button runs its command's Действие(Команда); a hyperlink decoration
        // has no command, its own Нажатие(Элемент) runs instead.
        return run({ handlers: i.handlers, ...(i.command ? { command: i.command } : { item: a.name }), event: 'Click' }, a.name);
      }
      case 'activate': {
        s.rows[a.table] = a.index;
        const t = info(a.table, 'OnActivateRow');
        if (t && handlersSet(t.handlers)) return run({ handlers: t.handlers, item: a.table, event: 'OnActivateRow', row: { table: a.table, index: a.index } }, a.table);
        opts.onUpdate && opts.onUpdate({ tabs: {} });
        return Promise.resolve();
      }
      case 'cell': {
        const rows = tableRows(a.table);
        const i = info(a.column);
        if (!rows || !i || !i.dataPath) return Promise.resolve();
        while (rows.rows.length <= a.index) rows.rows.push({});
        rows.rows[a.index][i.dataPath.split('.').pop()] = a.value;
        s.state[rows.path] = rows.rows;
        s.rows[a.table] = a.index;
        return run({ handlers: i.handlers, item: a.column, event: 'OnChange', row: { table: a.table, index: a.index } }, a.column);
      }
      case 'add': {
        const rows = tableRows(a.table);
        if (!rows) return Promise.resolve();
        rows.rows.push({});
        s.state[rows.path] = rows.rows;
        const index = rows.rows.length - 1;
        s.rows[a.table] = index;
        // ПриНачалеРедактирования(Элемент, НоваяСтрока, Копирование).
        const t = info(a.table, 'OnStartEdit');
        return run({ handlers: t ? t.handlers : null, item: a.table, event: 'OnStartEdit', row: { table: a.table, index }, args: [true, false] }, a.table);
      }
      case 'delete': {
        const rows = tableRows(a.table);
        if (!rows || a.index >= rows.rows.length) return Promise.resolve();
        rows.rows.splice(a.index, 1);
        s.state[rows.path] = rows.rows;
        s.rows[a.table] = Math.min(a.index, rows.rows.length - 1);
        const t = info(a.table, 'AfterDeleteRow');
        return run({ handlers: t ? t.handlers : null, item: a.table, event: 'AfterDeleteRow' }, a.table);
      }
      // A window this form opened closed: its result goes to the continuation
      // (ОписаниеОповещения of ОткрытьФорму), the form's ОбработкаВыбора, or
      // the owner item's choice (ОповеститьОВыборе).
      case 'deliver': {
        const o = a.open || {};
        if (o.modal) return Promise.resolve();
        if (o.notify) return run({ handlers: { main: o.notify.proc, before: [], after: [] }, event: 'Continuation', args: [a.result, o.notify.extra] }, 'форма ' + o.name + ' закрыта');
        if (!a.chosen) return Promise.resolve();
        if (o.choice) return run({ handlers: o.choice, event: 'ChoiceProcessing', args: [a.result, null] }, 'выбор из формы ' + o.name);
        if (o.owner) return perform({ kind: 'change', name: o.owner, value: a.result, text: null, choice: true });
        return Promise.resolve();
      }
      default: return Promise.resolve();
    }
  }

  // Back to the state before the last action.
  s.undo = () => {
    if (s.busy || !s.history.length) return false;
    const h = s.history.pop();
    Object.assign(s, { state: h.state, texts: h.texts, effects: h.effects, rows: h.rows, overlay: h.overlay, last: h.last, outcome: h.outcome, whys: h.whys, messages: h.messages, token: h.token });
    s.steps.length = h.steps;
    s.log.length = h.log;
    opts.onUpdate && opts.onUpdate({ tabs: {} });
    return true;
  };
  s.canUndo = () => !s.busy && s.history.length > 0;
  s.scenario = () => clone(s.log);
  // Replays a scenario from the form as opened; resolves when the last action is done.
  s.replay = (actions) => {
    Object.assign(s, { state: {}, texts: {}, effects: [], overlay: null, rows: {}, history: [], log: [], last: '', outcome: null, whys: {}, token: '', steps: [], answers: {}, messages: openingMessages() });
    let p = Promise.resolve();
    for (const a of actions || []) p = p.then(() => act(a));
    return p;
  };
  s.act = act;
  s.deliver = (open, result, chosen) => act({ kind: 'deliver', open: clone(open), result: result === undefined ? null : result, chosen: !!chosen });
  s.answerDialog = (dialog, button) => {
    const changed = dialog && dialog.kind === 'question' && button != null && button !== dialog.answer;
    if (!changed) { nextDialog(); return Promise.resolve(); }
    s.answers[dialog.key] = button;
    // The last action again, from the state before it, with the answer.
    dialogQueue = [];
    const last = s.log[s.log.length - 1];
    if (!last || !s.undo()) return Promise.resolve();
    return act({ ...last, answers: { ...(last.answers || {}), [dialog.key]: button } });
  };

  // The interaction the form's layer (applyMarks) talks to.
  s.interaction = () => {
    const v = view();
    if (!v || !v.ids) return null;
    return {
      ids: v.ids,
      info: (name) => info(name),
      selected: (name) => {
        const i = info(name);
        if (!i || !i.choices.length || !Object.prototype.hasOwnProperty.call(s.state, i.dataPath)) return -1;
        return i.choices.indexOf(s.state[i.dataPath]);
      },
      value: (name) => { const i = info(name); return i && i.dataPath && Object.prototype.hasOwnProperty.call(s.state, i.dataPath) ? s.state[i.dataPath] : undefined; },
      // Why the field shows «?»: the expression the analysis could not compute ('' when not known).
      why: (name) => { const i = info(name); return i && i.dataPath && Object.prototype.hasOwnProperty.call(s.whys, i.dataPath) ? s.whys[i.dataPath] : null; },
      hasValue: (name) => { const i = info(name); return !!(i && i.dataPath && Object.prototype.hasOwnProperty.call(s.state, i.dataPath)); },
      editable: (name) => { const i = info(name); return !!(i && i.dataPath && !/^Items\./.test(i.dataPath)); },
      // The field's own choice list when it has one, with the enumeration's presentations.
      choices: (name) => {
        const i = info(name);
        // The list the code gave the field (СписокВыбора), as it was last left.
        const set = (opts.result.report.effects || []).concat(s.effects).filter((e) => e.op === 'setProp' && e.item === name && e.prop === 'СписокВыбора' && e.list && !(e.cond || []).length).pop();
        if (set && set.list.length) return Promise.resolve(set.list.filter((c) => c.text != null && c.value !== undefined));
        return Promise.resolve(opts.fieldChoices(i.dataPath, v.xml)).then((all) => {
          if (!i.choices || !i.choices.length) return all;
          const byValue = new Map((all || []).map((c) => [String(c.value).toLowerCase(), c]));
          return i.choices.filter((x) => x != null).map((x) => byValue.get(String(x).toLowerCase()) || { value: x, text: String(x).replace(/^Перечисления?\.[^.]+\./, '') });
        });
      },
      onChange: (name, value, item, text, chosen) => { act({ kind: 'change', name, value, text: text === undefined ? null : text, ...(chosen ? { choice: true } : {}) }); },
      onClick: (name) => {
        const i = info(name, 'Click');
        if (!i || !handlersSet(i.handlers)) return false;
        act({ kind: 'click', name });
        return true;
      },
      selectedRow: (table) => (Object.prototype.hasOwnProperty.call(s.rows, table) ? s.rows[table] : -1),
      cellEditable: (table, column) => { const i = info(column); return !!(i && i.dataPath && i.dataPath.split('.').length > 2); },
      cellChoices: (table, column) => { const i = info(column); return i && i.dataPath ? Promise.resolve(opts.fieldChoices(i.dataPath, v.xml)).catch(() => []) : Promise.resolve([]); },
      onActivateRow: (table, index) => { act({ kind: 'activate', table, index }); },
      onCellChange: (table, index, column, value, text) => { act({ kind: 'cell', table, index, column, value, text: text === undefined ? null : text }); },
      onAddRow: (table) => { act({ kind: 'add', table }); },
      onDeleteRow: (table, index) => { act({ kind: 'delete', table, index }); },
    };
  };
  return s;
}


// The bundle's content hash (build-browser.mjs): results of another analyzer are not reused.
// The ES modules run directly (Node tools, tests) have no such stamp.
const CACHE_KEY = 'bsl-form-analysis-' + (typeof ANALYZER_BUILD === 'string' ? ANALYZER_BUILD : 'source');

// Whether every file the result was computed from still has its stamp.
async function stillValid(io, files) {
  const paths = Object.keys(files || {});
  if (!paths.length || !io.statMany) return false;
  // statMany answers null for a missing file; the worker stored ''.
  const stamps = await io.statMany(paths).catch(() => null);
  return !!stamps && paths.every((p, i) => (stamps[i] || '') === (files[p] || ''));
}

// Whether the files a result of analyzeForm was computed from are still the same.
export const resultCurrent = (io, result) => stillValid(io, result && result.files);

// The content of the functional options (metadata path -> option names) of a
// configuration and its extensions, read in one batch instead of a thousand
// synchronous reads in the worker; kept for the page while its files stay.
const foContents = new Map();
async function functionalOptionContentFor(io, job, decode) {
  const owners = ['', ...job.extensions];
  const key = owners.map((o) => job.roots[o]).join('|');
  const cached = foContents.get(key);
  if (cached) { const c = await cached.catch(() => null); if (c && await stillValid(io, c.files)) return c; }
  const promise = (async () => {
    const file = (o, rel) => job.roots[o] + job.sep + rel.replace(/\//g, job.sep);
    const confPaths = owners.map((o) => file(o, 'Configuration.xml'));
    const confs = await readTexts(io, confPaths, decode);
    const names = [];
    const seen = new Set();
    owners.forEach((o, i) => {
      for (const m of (confs[i] || '').matchAll(/<FunctionalOption>([^<]+)<\/FunctionalOption>/g)) {
        const n = m[1].trim();
        if (!seen.has(n)) { seen.add(n); names.push([o, n]); }
      }
    });
    const paths = names.map(([o, n]) => file(o, 'FunctionalOptions/' + n + '.xml'));
    const texts = paths.length ? await readTexts(io, paths, decode) : [];
    const content = new Map();
    names.forEach(([, n], i) => {
      for (const m of (texts[i] || '').matchAll(/<xr:Object>([^<]+)<\/xr:Object>/g)) {
        const k = m[1].trim().toLowerCase();
        if (!content.has(k)) content.set(k, []);
        content.get(k).push(n);
      }
    });
    const all = [...confPaths, ...paths];
    const stamps = io.statMany ? await io.statMany(all).catch(() => null) : null;
    return { entries: [...content], files: Object.fromEntries(all.map((p, i) => [p, (stamps && stamps[i]) || ''])) };
  })();
  foContents.set(key, promise);
  promise.catch(() => { if (foContents.get(key) === promise) foContents.delete(key); });
  return promise;
}

// Main-thread API. Resolves { report, formXml, job, files, stats, cached } or rejects.
// A result is reused while none of the files it was computed from changed:
// from this page's memory, then from the host's persistent cache.
// base: the configuration a form of an external data processor or report runs against (a path, or a
// function resolving one — asked only for such a form); without it the form is analysed on its own.
export function analyzeForm({ io, formPath, decode, fileUrl, batchUrl, scriptUrl, options, mocks, base, signal }) {
  const optionKey = options && Object.keys(options).length ? JSON.stringify(options) : '';
  const resultKey = formPath + '#' + mockHash(mocks) + optionKey;
  const previous = results.get(resultKey);
  const promise = (async () => {
    signal?.throwIfAborted();
    if (previous) {
      // The same result object again: the views built from it stay valid.
      const old = await previous.catch(() => null);
      const valid = old && await stillValid(io, old.files);
      signal?.throwIfAborted();
      if (valid) { old.cached = 'memory'; return old; }
    }
    const external = await externalFormJob({ io, formPath, decode, base });
    signal?.throwIfAborted();
    if (!external && !formLocation(formPath)) throw new Error('Форма не в выгрузке конфигурации и не внешнего отчёта или обработки: анализ кода недоступен');
    const job = external || await discover({ io, formPath, decode });
    signal?.throwIfAborted();
    if (!job) throw new Error('Не найден Configuration.xml выгрузки формы: анализ кода недоступен');
    job.options = options || {};
    job.mocks = mocks || null;
    const cacheDir = cacheRoot(job);
    // The same extension name can refer to the base's checkout or to a task's copy.
    const cacheKey = CACHE_KEY + ':' + JSON.stringify([job.formName, activeRoots(job), mockHash(mocks)]) + optionKey;
    if (io.cacheGet) {
      const text = await Promise.resolve(io.cacheGet(cacheDir, cacheKey)).catch(() => null);
      let stored = null;
      try { stored = text ? JSON.parse(text) : null; } catch { stored = null; }
      const valid = stored && await stillValid(io, stored.files);
      signal?.throwIfAborted();
      if (valid) return { ...stored, job, cached: 'disk' };
    }
    const fo = !job.options.extensionOnly && job.roots[''] != null ? await functionalOptionContentFor(io, job, decode).catch(() => null) : null;
    if (fo) { job.foContent = fo.entries; job.foFiles = Object.keys(fo.files); }
    const result = await runInWorker(scriptUrl, job, fileUrl, batchUrl, null, signal);
    if (signal) result.openingToken = null;
    // A missing file is a stamp too (''): if it appears later, the result is stale.
    if (io.cachePut && result.stamped) {
      Promise.resolve(io.cachePut(cacheDir, cacheKey, JSON.stringify({ report: result.report, formXml: result.formXml, files: result.files, stats: result.stats }))).catch(() => {});
    }
    return { ...result, job, cached: '' };
  })();
  // The page keeps the results of its last forms and data sets, not of all.
  const remember = () => {
    results.delete(resultKey);
    results.set(resultKey, promise);
    while (results.size > RESULTS_KEPT) results.delete(results.keys().next().value);
  };
  if (signal) promise.then(remember, () => {});
  else {
    remember();
    promise.catch(() => { if (results.get(resultKey) === promise) results.delete(resultKey); });
  }
  return promise;
}

export function forgetForm(formPath) { for (const k of [...results.keys()]) if (k.startsWith(formPath + '#')) results.delete(k); }

export function xmlOverlay(xml, dict) {
  return buildOverlay({ xml, mode: 'xml', dict });
}

// The extensions' resulting form, with marks of what each extension did.
export function extensionOverlay(base, exts, dict) {
  const m = mergeExtensions(base, exts);
  return buildOverlay({ xml: m.xml, extensionChanges: m, mode: 'xml', dict });
}

export function formOverlayInWorker({ scriptUrl, result, xml, exts, dict, signal }) {
  return runInWorker(scriptUrl, { result, xml, exts, dict }, '', '', { type: 'formOverlay' }, signal);
}

// The extensions' resulting form plus what the creation code does.
// The form's data the views evaluate the conditional appearance with and
// show in the fields: the data set, then what the creation code computed,
// then what the user typed (state); the set's referenced objects.
export function formData(result, state) {
  const mocks = (result.job && result.job.mocks) || {};
  const data = { ...(mocks.data || {}) };
  for (const v of (result.report && result.report.values) || []) if (v.raw !== undefined) data[v.path] = v.raw;
  return { state: { ...data, ...(state || {}) }, objects: mocks.objects || null };
}

// The form with its extensions merged, once per analysed form: each event of
// the interactive preview draws over it again.
const mergedForms = new WeakMap();
function mergedOf(formXml) {
  let m = mergedForms.get(formXml);
  if (!m) { m = mergeExtensions(formXml.base, formXml.exts); mergedForms.set(formXml, m); }
  return m;
}

// Built once per result (a result from the page's memory comes back as the same object).
const codeViews = new WeakMap();
export function codeOverlay(result, dict) {
  const kept = codeViews.get(result);
  if (kept && kept.dict === dict && kept.formXml === result.formXml && kept.report === result.report) return kept.view;
  const m = mergedOf(result.formXml);
  const d = formData(result, null);
  const view = buildOverlay({ xml: m.xml, extensionChanges: m, report: result.report, mode: 'code', dict, state: d.state, objects: d.objects });
  codeViews.set(result, { dict, formXml: result.formXml, report: result.report, view });
  return view;
}

// The two sides of "the configuration's form against ours": both are standalone
// forms with their own XML conditional appearance. side 'ext' is the
// extensions' resulting form, 'code' adds what the creation code does (when
// the source has an analysis report). source: { formXml: { base, exts }, report? }
export function baseDiffSides(source, dict, side) {
  const x = source.formXml;
  const code = side !== 'ext' && !!source.report;
  const before = buildOverlay({ xml: x.base, mode: 'xml', dict }).xml;
  const after = code ? codeOverlay(source, dict).xml : extensionOverlay(x.base, x.exts, dict).xml;
  const names = x.exts.map((e) => e.name).join(', ');
  const label = (names ? 'расширения ' + names : 'основная конфигурация') + (code ? ' + код' : '');
  return { before, after, label };
}

// The configuration's form and the forms of the extensions that adopt it, read
// without the code analysis: what the "+ Расширения" view is built from.
export async function formVariants({ io, formPath, decode, signal }) {
  const job = await discover({ io, formPath, decode });
  signal?.throwIfAborted();
  if (!job) return null;
  const loc = formLocation(formPath);
  const rel = String(formPath).replace(/\\/g, '/').slice(loc.root.length + 1);
  const owners = ['', ...job.extensions];
  const pathOf = (o, r) => job.roots[o] + job.sep + r.replace(/\//g, job.sep);
  // The extensions' form modules: the configuration's handlers they intercept.
  const moduleRel = /Form\.xml$/i.test(rel) ? rel.replace(/Form\.xml$/i, 'Form/Module.bsl') : '';
  const [texts, modules] = await Promise.all([
    readTexts(io, owners.map((o) => pathOf(o, rel)), decode),
    // A missing module is no error.
    moduleRel ? readTexts(io, owners.map((o) => pathOf(o, moduleRel)), decode).catch(() => []) : [],
  ]);
  signal?.throwIfAborted();
  if (!texts[0]) return null;
  const baseModule = modules.shift() || '';
  return {
    base: texts[0], basePath: pathOf('', rel),
    // The configuration's form module: its handlers, when the open form is an extension's.
    baseModule, baseModulePath: baseModule ? pathOf('', moduleRel) : '',
    exts: job.extensions.map((name, i) => ({ name, path: pathOf(name, rel), text: texts[i + 1], module: modules[i] || '', modulePath: modules[i] ? pathOf(name, moduleRel) : '' })).filter((e) => e.text),
    openedExtension: job.openedExtension,
  };
}

// ---------- what the code did, told to the user ----------
// The hosts show a status line under their toolbar (renderCodeStatus): the
// analysis running, its summary (codeSummary), the result of the last action
// in the interactive form (eventOutcome); the list of effects opens in a panel
// (openEffectsPanel). Nothing of it is a tooltip only.

const isVisibilityProp = (p) => /^(видимость|visible)$/i.test(String(p || ''));
const isAccessProp = (p) => /^(доступность|enabled|толькопросмотр|readonly)$/i.test(String(p || ''));
const isFalse = (v) => /^(ложь|false)$/i.test(String(v == null ? '' : v).replace(/^"|"$/g, ''));
const secondsText = (s) => (Number(s) || 0).toFixed(1).replace('.', ',') + ' с';

// The group of an effect in the list and the summary.
function effectGroup(e) {
  switch (e.op) {
    case 'addItem': case 'move': case 'removeItem': return 'items';
    case 'setProp': return isVisibilityProp(e.prop) || isAccessProp(e.prop) ? 'visibility' : 'props';
    case 'addAttribute': case 'removeAttribute': return 'attributes';
    case 'addCommand': case 'setCommandProp': return 'commands';
    case 'setAction': return 'handlers';
    case 'setFormProp': return /^действие /i.test(e.prop || '') ? 'handlers' : 'form';
    case 'conditionalAppearance': return 'ca';
    default: return 'other';
  }
}
const EFFECT_GROUPS = [
  ['items', 'Элементы: добавлены, перенесены, удалены'], ['visibility', 'Видимость и доступность'], ['props', 'Другие свойства элементов'],
  ['attributes', 'Реквизиты формы'], ['commands', 'Команды'], ['handlers', 'Обработчики событий'], ['form', 'Свойства формы'],
  ['ca', 'Условное оформление'], ['other', 'Прочее'],
];

// One effect as a line of text, as the command-line report prints it.
export function effectText(e) {
  switch (e.op) {
    case 'addAttribute': return 'реквизит ' + (e.path ? e.path + '.' : '') + e.name + (e.type ? ': ' + e.type : '') + (e.title ? ' «' + e.title + '»' : '');
    case 'removeAttribute': return 'удалён реквизит ' + (e.name || e.path || '');
    case 'addItem': return 'новый элемент ' + e.name + (e.itemType ? ' (' + e.itemType + ')' : '') + (e.parent ? ' в ' + e.parent : '') + (e.before ? ' перед ' + e.before : '');
    case 'move': return e.item + ' перенесён в ' + e.parent + (e.before ? ' перед ' + e.before : '');
    case 'removeItem': return 'удалён элемент ' + e.item;
    case 'setProp': return e.item + '.' + e.prop + ' = ' + (e.value === undefined ? '?' : e.value);
    case 'setAction': return e.item + '.' + e.event + ' → ' + e.handler;
    case 'addCommand': return 'команда ' + e.name;
    case 'setCommandProp': return 'команда ' + e.command + '.' + e.prop + ' = ' + e.value;
    case 'setFormProp': return 'форма.' + e.prop + ' = ' + e.value;
    case 'conditionalAppearance': return 'оформление [' + (e.fields || []).join(', ') + ']' + ((e.filter || []).length ? ' при ' + e.filter.join('; ') : '')
      + ' → ' + Object.entries(e.appearance || {}).map(([k, v]) => k + '=' + v).join(', ');
    default: return e.op + ' ' + (e.item || e.name || '');
  }
}

// The element an effect is about, to show it in the form.
const effectItem = (e) => e.item || (e.op === 'addItem' ? e.name : '') || (e.fields && e.fields[0]) || '';

// What the creation code did, in numbers, for the status line.
//   result: of analyzeForm. { text, counts, warn, notes }
export function codeSummary(result) {
  const r = (result && result.report) || {};
  const fx = r.effects || [];
  // Elements, attributes and commands are counted once however many paths reach them.
  const sets = { added: new Set(), hidden: new Set(), shown: new Set(), changed: new Set(), attributes: new Set(), commands: new Set() };
  const counts = { ca: 0, conditional: 0, undecided: (r.dependsOn || []).length };
  const low = (x) => String(x || '').toLowerCase();
  for (const e of fx) {
    if ((e.cond || []).length) counts.conditional++;
    if (e.op === 'addItem') sets.added.add(low(e.name));
    else if (e.op === 'setProp' && isVisibilityProp(e.prop)) sets[isFalse(e.value) ? 'hidden' : 'shown'].add(low(e.item));
    else if (e.op === 'addAttribute') sets.attributes.add(low((e.path ? e.path + '.' : '') + e.name));
    else if (e.op === 'addCommand') sets.commands.add(low(e.name));
    else if (e.op === 'conditionalAppearance') counts.ca++;
    else sets.changed.add(low(e.item || e.command || e.prop));
  }
  for (const k of Object.keys(sets)) counts[k] = sets[k].size;
  const parts = [];
  if (counts.added) parts.push('новых элементов ' + counts.added);
  if (counts.hidden) parts.push('скрыто ' + counts.hidden);
  if (counts.shown) parts.push('показано ' + counts.shown);
  if (counts.attributes) parts.push('реквизитов ' + counts.attributes);
  if (counts.commands) parts.push('команд ' + counts.commands);
  if (counts.changed) parts.push('элементов с другими свойствами ' + counts.changed);
  if (counts.ca) parts.push('правил оформления ' + counts.ca);
  let text = fx.length ? 'Код формы при открытии: ' + parts.join(', ') : 'Код формы при открытии ничего не меняет';
  if (result?.job?.options?.extensionOnly) text += ' (только доработки)';
  else if (result?.job?.options?.skipBsp) text += ' (с пропуском БСП)';
  if (counts.conditional) text += '; ' + counts.conditional + ' из ' + fx.length + ' изменений — по условию' + (counts.undecided ? ', не решено условий: ' + counts.undecided + ' (их можно задать в «Данные»)' : '');
  // The calls cut by the step limit read as one line: the analysis did not finish them.
  const cut = (r.notes || []).filter((n) => /^budget:/.test(n)).map((n) => n.replace(/^budget:\s*/, '').replace(/: вызов прерван по лимиту шагов/, ''));
  const notes = (r.notes || []).filter((n) => /^(error|исключение|отказ|не вызывается):/.test(n))
    .concat(cut.length ? ['лимит шагов: анализ прервал вызовов ' + cut.length + ', их результат неизвестен — ' + cut.slice(0, 3).join('; ') + (cut.length > 3 ? '; …' : '')] : []);
  if (r.refused === true) text += '. В 1С форма не откроется (Отказ)';
  const stats = result && result.stats;
  const how = result && result.cached ? 'из кэша' : stats ? secondsText(stats.seconds) : '';
  const data = result && result.job && result.job.mocks ? 'с набором данных' : 'без данных';
  text += ' · ' + [how, data].filter(Boolean).join(', ');
  const missing = result && result.job && result.job.baseMissing;
  if (missing) return { text: missing + '. ' + text, counts, total: fx.length, warn: true, notes: [missing, ...notes] };
  return { text, counts, total: fx.length, warn: notes.length > 0 || r.refused === true, notes };
}

// The messages to the user of a run: [{ text, cond, src }].
export function messagesOf(report) {
  return ((report && report.actions) || []).filter((a) => a.kind === 'message').map((a) => ({ text: String(a.text), cond: !!a.cond, src: a.src || '' }));
}

const ACTION_TEXT = {
  write: (a) => 'запись в базу не воспроизводится: ' + a.text,
  close: () => 'закрытие формы не воспроизводится',
  message: (a) => 'сообщение пользователю: «' + a.text + '»',
};

// The result of one action in the interactive form, for the status line:
// what changed, what the analysis could not compute and why, what 1C would
// do that the preview does not (write, close), messages and errors.
//   { kind: 'ok' | 'none' | 'warn' | 'error' | 'info', text, details: [string] }
export function eventOutcome({ name, handler, report, applied, conditional, changed, unknown, seconds }) {
  if (!handler) return { kind: 'info', text: name + ': обработчика нет — пересчитано только условное оформление', details: [] };
  const head = name + (handler && handler !== name ? ' (' + handler + ')' : '');
  const details = [];
  const parts = [];
  if (applied) parts.push('свойств элементов изменено ' + applied);
  if (conditional) parts.push('по условию ' + conditional);
  const short = (p) => String(p).split('.').pop();
  changed = [...new Set(changed.map(short))];
  if (changed.length) parts.push('изменены значения: ' + changed.slice(0, 4).join(', ') + (changed.length > 4 ? ' и ещё ' + (changed.length - 4) : ''));
  if (changed.length > 4) details.push('изменены значения: ' + changed.join(', '));
  if (unknown.length) {
    parts.push('не вычислено: ' + unknown.map((v) => short(v.path)).join(', '));
    for (const v of unknown) details.push('«?» в ' + String(v.path).split('.').pop() + (v.why ? ': анализ не вычислил ' + v.why : ': значение вычисляет код, анализ его не знает')
      + ' — задайте его в «Данные» или возьмите набор «Из базы»');
  }
  const actions = report.actions || [];
  const notDone = actions.filter((a) => a.kind !== 'message');
  for (const a of actions) details.push((ACTION_TEXT[a.kind] || ((x) => x.text))(a) + (a.cond ? ' (по условию)' : '') + (a.src ? ' — ' + a.src : ''));
  const problems = (report.notes || []).filter((n) => /^(error|исключение|budget):/.test(n));
  for (const n of problems) details.push(n.replace(/^error:/, 'ошибка анализа:').replace(/^budget:/, 'лимит:'));
  for (const n of (report.notes || []).filter((x) => /^assumption: (Вопрос|ВопросАсинх|ОткрытьФорму|обработчик ожидания|выполнено продолжение)/.test(x) || /ответ на вопрос|форма .* закрыта/.test(x)))
    details.push('допущение: ' + n.replace(/^assumption: /, ''));
  if (notDone.length) parts.push(notDone.some((a) => a.kind === 'write') ? 'запись в базу не воспроизводится' : 'закрытие формы не воспроизводится');
  const messages = actions.filter((a) => a.kind === 'message');
  if (messages.length) parts.push('сообщение «' + messages[0].text + '»' + (messages.length > 1 ? ' и ещё ' + (messages.length - 1) : ''));
  // A window the handler opened is its visible result, not «nothing».
  const opens = (report.formOpens || []).filter((o) => !o.answered);
  if (opens.length) parts.unshift('открыта форма ' + String(opens[0].name).split('.').pop() + (opens[0].cond ? ' (по условию)' : '') + (opens.length > 1 ? ' и ещё ' + (opens.length - 1) : ''));
  const nothing = !applied && !conditional && !changed.length && !unknown.length && !opens.length;
  if (nothing) parts.unshift('в форме ничего не изменилось');
  if (problems.length) parts.push('ошибка анализа');
  const kind = problems.length ? 'error' : unknown.length || notDone.length ? 'warn' : nothing ? 'none' : 'ok';
  return { kind, text: head + ': ' + parts.join('; ') + ' · ' + secondsText(seconds), details };
}

const STATUS_STYLE = `
.bfa-status { display: flex; align-items: flex-start; gap: 8px; padding: 4px 10px; font: 12px/1.45 'Segoe UI', system-ui, sans-serif;
  border-top: 1px solid var(--app-line, #c8ccd2); background: var(--app-head, #eef3fd); color: var(--app-text, #1f2328); }
/* The window's theme tokens (app-tokens.css); the fallbacks are the light theme. */
.bfa-status[hidden] { display: none; }
.bfa-status.bfa-st-warn { background: color-mix(in srgb, var(--app-caution, #f7b500) 16%, var(--app-head, #fff)); }
.bfa-status.bfa-st-error { background: color-mix(in srgb, var(--app-error, #c42b1c) 14%, var(--app-head, #fff)); }
.bfa-status.bfa-st-none { background: var(--app-bar, #f0f1f3); }
.bfa-status .bfa-st-i { flex: none; width: 14px; height: 14px; margin-top: 2px; border-radius: 50%; }
.bfa-status .bfa-st-i.bfa-spin { border: 2px solid color-mix(in srgb, var(--app-focus, #2563eb) 25%, transparent); border-top-color: var(--app-focus, #2563eb); animation: bfa-spin .8s linear infinite; box-sizing: border-box; }
.bfa-status .bfa-st-i.bfa-ok { background: var(--app-ok, #16a34a); }
.bfa-status .bfa-st-i.bfa-warn { background: var(--app-caution-line, #d97706); }
.bfa-status .bfa-st-i.bfa-error { background: var(--app-error, #dc2626); }
.bfa-status .bfa-st-i.bfa-none, .bfa-status .bfa-st-i.bfa-info { background: var(--app-neutral, #9ca3af); }
.bfa-status .bfa-st-body { flex: 1; min-width: 0; }
.bfa-status .bfa-st-text { overflow-wrap: anywhere; }
.bfa-status ul { margin: 2px 0 0; padding-left: 18px; }
.bfa-status li { overflow-wrap: anywhere; }
.bfa-status button { flex: none; font: inherit; color: inherit; background: var(--app-btn, #fff); border: 1px solid var(--app-btn-line, rgba(127,127,127,.45)); border-radius: 4px; padding: 0 8px; height: 22px; cursor: pointer; }
.bfa-status button:hover { background: var(--app-bar-hover, rgba(127,127,127,.15)); }
@keyframes bfa-spin { to { transform: rotate(360deg); } }
`;

function ensureStyle(doc, id, css) {
  if (!doc || doc.getElementById(id)) return;
  const style = doc.createElement('style');
  style.id = id;
  style.textContent = css;
  (doc.head || doc.documentElement).appendChild(style);
}

const WINDOW_STYLE = `
.bfa-fw-backdrop { position: fixed; inset: 0; z-index: 60; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,.18); }
.bfa-fw { display: flex; flex-direction: column; width: min(900px, calc(100vw - 48px)); height: min(640px, calc(100vh - 48px)); min-width: 280px; min-height: 160px;
  resize: both; overflow: hidden; background: #f2f2f2; border: 1px solid #9a9a9a; box-shadow: 0 6px 24px rgba(0,0,0,.28); outline: none; }
.bfa-fw-head { flex: none; display: flex; align-items: center; gap: 8px; height: 30px; padding: 0 4px 0 10px; background: #fff; border-bottom: 1px solid #d0d0d0;
  font: 13px 'Segoe UI', Arial, sans-serif; color: #333; }
.bfa-fw-title { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.bfa-fw-close { width: 28px; height: 24px; border: 0; background: transparent; font-size: 18px; line-height: 1; color: #555; cursor: pointer; }
.bfa-fw-close:hover { background: #e81123; color: #fff; }
.bfa-fw-status { flex: none; font: 12px 'Segoe UI', Arial, sans-serif; color: #555; background: #f7f7f7; overflow-wrap: anywhere; }
.bfa-fw-status:not(:empty) { padding: 3px 10px; border-bottom: 1px solid #e0e0e0; }
.bfa-fw-status.bfa-fw-error { color: #a1260d; }
.bfa-fw-body { flex: 1; min-height: 0; display: flex; overflow: hidden; font-size: 13px; line-height: 1.35; font-family: 'Segoe UI', Tahoma, Arial, sans-serif; color: #252525; }
.bfa-fw.bfa-fw-q { width: min(460px, calc(100vw - 48px)); height: auto; min-height: 0; resize: none; }
.bfa-fw-qtext { padding: 16px 16px 8px; font: 13px/1.4 'Segoe UI', Tahoma, Arial, sans-serif; color: #252525; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 50vh; overflow-y: auto; }
.bfa-fw-qnote { padding: 0 16px 10px; font: 12px/1.35 'Segoe UI', Arial, sans-serif; color: #6b6b6b; }
.bfa-fw-qbar { display: flex; justify-content: flex-end; gap: 8px; padding: 10px 16px 14px; }
.bfa-fw-qbar button { min-width: 76px; height: 24px; padding: 0 12px; font: 13px 'Segoe UI', Arial, sans-serif; background: #fff; border: 1px solid #a8a8a8; border-radius: 3px; cursor: pointer; }
.bfa-fw-qbar button:hover { background: #f0f0f0; }
.bfa-fw-qbar button.bfa-fw-def { border-color: #3a7bd5; box-shadow: inset 0 0 0 1px #3a7bd5; font-weight: 600; }
`;

// Windows the handlers of the "+ Код" view open (ОткрытьФорму), shared by the
// hosts: each shows the opened form with its own creation code and interactive
// session, modal over the form that opened it; the parameters the code passed
// are its Параметры. Closing it, by its code (Закрыть, ОповеститьОВыборе) or by
// the cross (Неопределено), gives the result to the opener's session (deliver).
//   opts: { document, io, decode, fileUrl, batchUrl, scriptUrl, dict,
//           render(body, view, win) — the host draws the form's view.xml into body
//             (win.ctx: its metadata context, win.path),
//           context(path) -> Promise<context|null> — the form's metadata context (optional),
//           marksOff() -> whether origin marks are hidden (optional) }
// open(request, owner, fromPath): request — an entry of report.formOpens; owner —
// the session of the form that opened it; fromPath — that form's Form.xml.
export function createFormWindows(opts) {
  const doc = opts.document;
  const stack = [];
  const status = (win, text, error) => {
    win.status.textContent = text || '';
    win.status.classList.toggle('bfa-fw-error', !!error);
  };
  const remove = (win) => {
    const i = stack.indexOf(win);
    if (i < 0) return false;
    // The windows it opened go with it.
    for (const w of stack.splice(i)) { w.closed = true; w.el.remove(); }
    if (stack.length) stack[stack.length - 1].frame.focus();
    return true;
  };
  const close = (win, closing) => {
    if (!remove(win)) return;
    win.owner.deliver(win.open, closing ? closing.result : null, !!(closing && closing.choice));
  };
  const draw = (win) => {
    const view = (win.session && win.session.overlay) || win.overlay;
    if (!view) return;
    try { opts.render(win.body, view, win); } catch (error) { status(win, 'Форма не нарисована: ' + String((error && error.message) || error), true); return; }
    applyMarks(win.body, view.marks, view.values, win.session ? win.session.interaction() : null, view.tables);
    // The renderer rewrites the host's classes.
    win.body.classList.add('bfa-fw-body');
    win.body.classList.toggle('fp-src-marks-off', !!(opts.marksOff && opts.marksOff()));
  };
  const session = (win) => createFormSession({
    path: win.path, result: win.result, dict: opts.dict,
    mocks: () => win.mocks,
    baseView: () => win.overlay,
    runEvent: (job) => runFormEvent({ ...job, scriptUrl: opts.scriptUrl, fileUrl: opts.fileUrl, batchUrl: opts.batchUrl }),
    fieldChoices: (dataPath, xml) => fieldChoices({ io: opts.io, formPath: win.path, dataPath, xml, decode: opts.decode }),
    onBusy: () => { if (!win.closed && win.session && win.session.busy) status(win, (win.session.running || 'Событие') + '…'); },
    onUpdate: () => {
      if (win.closed) return;
      const o = win.session.outcome;
      status(win, o ? o.text : '', !!(o && o.kind === 'error'));
      draw(win);
    },
    onOpenForm: (request) => { if (!win.closed) open(request, win.session, win.path); },
    onClose: (closing) => close(win, closing),
  });
  // A question or a warning of the code ({ dialog }): the buttons of the
  // question; the event already ran with the default one (dialog.answer), so
  // another button runs it again (owner.answerDialog).
  function openDialog(request, owner) {
    ensureStyle(doc, 'bfa-fw-style', WINDOW_STYLE);
    const d = request.dialog;
    const el = doc.createElement('div');
    el.className = 'bfa-fw-backdrop';
    el.innerHTML = '<div class="bfa-fw bfa-fw-q" role="alertdialog" aria-modal="true" tabindex="-1"><div class="bfa-fw-head"><span class="bfa-fw-title"></span>'
      + '<button type="button" class="bfa-fw-close" title="Закрыть (Esc)">&times;</button></div>'
      + '<div class="bfa-fw-qtext"></div><div class="bfa-fw-qnote"></div><div class="bfa-fw-qbar"></div></div>';
    const win = { open: request, owner, el, frame: el.firstChild, closed: false, session: null, overlay: null };
    const title = el.querySelector('.bfa-fw-title');
    title.textContent = request.name;
    title.title = request.name + (d.src ? ' — ' + d.src : '');
    el.querySelector('.bfa-fw-qtext').textContent = d.text || '';
    const def = (d.buttons || []).find((b) => b.value === d.answer);
    el.querySelector('.bfa-fw-qnote').textContent = d.kind === 'question'
      ? 'Код выполнен с ответом «' + (def ? def.text : d.answer) + '»' + (d.answered ? '' : ' (по умолчанию)') + '; другая кнопка выполнит действие заново с её ответом.' + (d.src ? ' ' + d.src : '')
      : (d.src || '');
    const answer = (button) => { if (remove(win)) owner.answerDialog(d, button); };
    const bar = el.querySelector('.bfa-fw-qbar');
    let focus = null;
    for (const b of d.buttons || []) {
      const button = doc.createElement('button');
      button.type = 'button';
      button.textContent = b.text;
      if (b.value === d.answer) { button.classList.add('bfa-fw-def'); focus = button; }
      button.addEventListener('click', () => answer(b.value));
      bar.appendChild(button);
    }
    el.querySelector('.bfa-fw-close').addEventListener('click', () => answer(null));
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || stack[stack.length - 1] !== win) return;
      e.preventDefault();
      e.stopPropagation();
      answer(null);
    });
    (doc.body || doc.documentElement).appendChild(el);
    stack.push(win);
    (focus || win.frame).focus();
    return win;
  }
  function open(request, owner, fromPath) {
    if (request && request.dialog) return openDialog(request, owner);
    ensureStyle(doc, 'bfa-fw-style', WINDOW_STYLE);
    const el = doc.createElement('div');
    el.className = 'bfa-fw-backdrop';
    el.innerHTML = '<div class="bfa-fw" role="dialog" aria-modal="true" tabindex="-1"><div class="bfa-fw-head"><span class="bfa-fw-title"></span>'
      + '<button type="button" class="bfa-fw-close" title="Закрыть без результата (Esc)">&times;</button></div>'
      + '<div class="bfa-fw-status"></div><div class="bfa-fw-body"></div></div>';
    const win = { open: request, owner, el, frame: el.firstChild, body: el.querySelector('.bfa-fw-body'), status: el.querySelector('.bfa-fw-status'),
      closed: false, path: '', mocks: null, result: null, overlay: null, ctx: null, session: null };
    const title = el.querySelector('.bfa-fw-title');
    title.textContent = request.name;
    title.title = request.name + (request.src ? ' — открыта из ' + request.src : '');
    el.querySelector('.bfa-fw-close').addEventListener('click', () => close(win, null));
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || stack[stack.length - 1] !== win) return;
      e.preventDefault();
      e.stopPropagation();
      close(win, null);
    });
    (doc.body || doc.documentElement).appendChild(el);
    stack.push(win);
    win.frame.focus();
    status(win, request.modal ? 'Открывается… Результат этой формы в код не вернётся: её открыли синхронно (ОткрытьФормуМодально, Ждать ОткрытьФормуАсинх)' : 'Открывается…');
    (async () => {
      const path = await formPathByName({ io: opts.io, formPath: fromPath, name: request.name, decode: opts.decode });
      if (win.closed) return;
      if (!path) throw new Error('формы нет в выгрузке: её формирует платформа или имя вычисляется кодом');
      win.path = path;
      const own = await mockStore(opts.io, path, opts.batchUrl).active().catch(() => null);
      win.mocks = windowMocks(own, request.params);
      const [result, ctx] = await Promise.all([
        analyzeForm({ io: opts.io, formPath: path, decode: opts.decode, fileUrl: opts.fileUrl, batchUrl: opts.batchUrl, scriptUrl: opts.scriptUrl, mocks: win.mocks, options: owner?.result?.job?.options }),
        opts.context ? Promise.resolve(opts.context(path)).catch(() => null) : null,
      ]);
      if (win.closed) return;
      win.result = result;
      win.ctx = ctx;
      win.overlay = codeOverlay(result, opts.dict);
      win.session = session(win);
      status(win, result.report.refused ? 'Форма не открывается: её код установил Отказ' : '');
      draw(win);
    })().catch((error) => { if (!win.closed) status(win, 'Форма не открыта: ' + String((error && error.message) || error), true); });
    return win;
  }
  return {
    open,
    closeAll: () => { if (stack.length) remove(stack[0]); },
    redraw: () => { for (const w of stack) draw(w); },
    get count() { return stack.length; },
  };
}

// The status line: el is the host's container (kept by the host in its layout).
//   st: null (hidden) or { kind: 'running' | 'ok' | 'none' | 'warn' | 'error' | 'info',
//        text, details?: [string], since?: ms timestamp (running: elapsed seconds shown),
//        effects?: number (a button «Что сделал код (N)»), onEffects?(),
//        buttons?: [{ label, onClick }] — more buttons before it }
export function renderCodeStatus(el, st) {
  if (!el) return;
  const doc = el.ownerDocument;
  ensureStyle(doc, 'bfa-status-style', STATUS_STYLE);
  if (el.__bfaTimer) { clearInterval(el.__bfaTimer); el.__bfaTimer = null; }
  if (!st) { el.hidden = true; el.innerHTML = ''; return; }
  const buttons = st.buttons || [];
  const key = JSON.stringify([st.kind, st.text, st.details || [], st.effects || 0, st.since || 0, buttons.map((b) => b.label)]);
  el.hidden = false;
  el.classList.add('bfa-status');
  for (const k of ['warn', 'error', 'none']) el.classList.toggle('bfa-st-' + k, st.kind === k);
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  if (el.__bfaKey !== key) {
    el.__bfaKey = key;
    const details = st.details || [];
    el.innerHTML = '<span class="bfa-st-i ' + (st.kind === 'running' ? 'bfa-spin' : 'bfa-' + st.kind) + '"></span>'
      + '<div class="bfa-st-body"><div class="bfa-st-text"></div>' + (details.length ? '<ul hidden>' + details.map((d) => '<li>' + htmlEsc(d) + '</li>').join('') + '</ul>' : '') + '</div>'
      + (details.length ? '<button type="button" class="bfa-st-more">Подробнее (' + details.length + ')</button>' : '')
      + buttons.map((b, i) => '<button type="button" class="bfa-st-b" data-i="' + i + '">' + htmlEsc(b.label) + '</button>').join('')
      + (st.effects ? '<button type="button" class="bfa-st-fx">Что сделал код (' + st.effects + ')</button>' : '');
    el.querySelectorAll('.bfa-st-b').forEach((b) => { b.onclick = () => buttons[Number(b.dataset.i)].onClick(); });
    const more = el.querySelector('.bfa-st-more');
    if (more) more.onclick = () => { const ul = el.querySelector('ul'); ul.hidden = !ul.hidden; more.textContent = (ul.hidden ? 'Подробнее (' : 'Скрыть (') + details.length + ')'; };
    const fx = el.querySelector('.bfa-st-fx');
    if (fx) fx.onclick = () => st.onEffects && st.onEffects();
    // Problems are shown at once: a warning is what the user needs to read.
    if (details.length && (st.kind === 'warn' || st.kind === 'error') && more) more.click();
  }
  const label = el.querySelector('.bfa-st-text');
  const paint = () => { label.textContent = st.text + (st.since ? ' ' + secondsText((Date.now() - st.since) / 1000) : ''); };
  paint();
  if (st.kind === 'running' && st.since) el.__bfaTimer = setInterval(() => { if (!el.isConnected) { clearInterval(el.__bfaTimer); el.__bfaTimer = null; return; } paint(); }, 250);
}

const MESSAGES_STYLE = `
.bfa-msgs { display: flex; flex-direction: column; border-top: 1px solid #c8ccd2; background: #fff; color: #1f2328; font: 12px/18px 'Segoe UI', system-ui, sans-serif; }
.bfa-msgs[hidden] { display: none; }
.bfa-msgs-head { display: flex; align-items: center; gap: 6px; padding: 2px 4px 2px 10px; background: #f2f2f2; border-bottom: 1px solid #e0e0e0; color: #4d4d4d; }
.bfa-msgs-head b { flex: 1; font-weight: 600; }
.bfa-msgs-head button { border: 0; background: transparent; cursor: pointer; font-size: 15px; line-height: 1; padding: 1px 6px; border-radius: 3px; color: #6b7280; }
.bfa-msgs-head button:hover { background: #e3e5e8; color: #1f2328; }
/* Five lines are seen; more scroll, the last one in view. */
.bfa-msgs-list { max-height: 90px; overflow-y: auto; padding: 0; margin: 0; list-style: none; }
.bfa-msgs-list li { display: flex; gap: 6px; align-items: flex-start; padding: 0 10px; line-height: 18px; }
.bfa-msgs-list li::before { content: ''; flex: none; width: 6px; height: 6px; margin-top: 6px; align-self: flex-start; border-radius: 50%; background: #2563eb; }
.bfa-msgs-list li.bfa-msg-cond::before { background: #d97706; }
.bfa-msgs-list .bfa-msg-t { flex: 1; min-width: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
.bfa-msgs-list .bfa-msg-c { flex: none; color: #b45309; font-size: 11px; line-height: 18px; }
`;

// The panel of messages under the form, as 1C shows Сообщить: el is the host's container.
//   messages: [{ text, cond, src }] (none: hidden); onClose() — the × clears them.
export function renderCodeMessages(el, messages, onClose) {
  if (!el) return;
  ensureStyle(el.ownerDocument, 'bfa-msgs-style', MESSAGES_STYLE);
  const list = messages || [];
  if (!list.length) { el.hidden = true; el.innerHTML = ''; el.__bfaKey = ''; return; }
  const key = JSON.stringify(list);
  el.hidden = false;
  el.classList.add('bfa-msgs');
  if (el.__bfaKey === key) return;
  el.__bfaKey = key;
  el.innerHTML = '<div class="bfa-msgs-head"><b>Сообщения:</b><button type="button" class="bfa-msgs-close" title="Закрыть и очистить сообщения">×</button></div>'
    + '<ul class="bfa-msgs-list" role="log">' + list.map((m) => '<li' + (m.cond ? ' class="bfa-msg-cond"' : '') + (m.src ? ' title="' + htmlEsc(m.src) + '"' : '') + '>'
      + '<span class="bfa-msg-t">' + htmlEsc(m.text) + '</span>' + (m.cond ? '<span class="bfa-msg-c">по условию</span>' : '') + '</li>').join('') + '</ul>';
  el.querySelector('.bfa-msgs-close').onclick = () => onClose && onClose();
  const ul = el.querySelector('.bfa-msgs-list');
  ul.scrollTop = ul.scrollHeight;
}

const FX_STYLE = `
.bfa-fx { position: fixed; z-index: 9999; right: 12px; top: 64px; width: 520px; max-width: calc(100vw - 24px); height: 70vh; display: flex; flex-direction: column;
  background: #fff; color: #1f2328; border: 1px solid #d0d4da; border-radius: 8px; box-shadow: 0 12px 36px rgba(15,23,42,.25);
  font: 12px/1.4 'Segoe UI', system-ui, sans-serif; resize: both; overflow: hidden; }
.bfa-fx-head { display: flex; align-items: center; gap: 8px; padding: 8px 8px 8px 12px; border-bottom: 1px solid #e3e5e8; cursor: move; user-select: none; }
.bfa-fx-head b { flex: 1; min-width: 0; font-size: 13px; overflow-wrap: anywhere; }
.bfa-fx-head button, .bfa-fx-bar label { font: inherit; }
.bfa-fx-head button { border: 0; background: transparent; cursor: pointer; font-size: 16px; line-height: 1; padding: 2px 6px; border-radius: 4px; color: #6b7280; }
.bfa-fx-head button:hover { background: #eef1f5; color: #1f2328; }
.bfa-fx-bar { display: flex; align-items: center; gap: 10px; padding: 6px 12px; border-bottom: 1px solid #e3e5e8; background: #f5f6f8; }
.bfa-fx-bar input[type=search] { flex: 1; height: 24px; padding: 0 6px; border: 1px solid #c9cdd3; border-radius: 4px; font: inherit; }
.bfa-fx-list { flex: 1; overflow-y: auto; overflow-x: hidden; padding: 4px 0 10px; }
.bfa-fx-r .bfa-fx-src { flex: none; color: #6b7280; font-size: 11px; white-space: nowrap; }
.bfa-fx-g { margin: 8px 12px 2px; font-weight: 600; color: #6b7280; font-size: 11px; text-transform: uppercase; letter-spacing: .03em; }
.bfa-fx-r { display: flex; flex-wrap: wrap; gap: 0 8px; align-items: baseline; padding: 3px 12px; cursor: pointer; }
.bfa-fx-r:hover { background: #eef1f5; }
/* The text keeps a readable column; a long source link moves under it. */
.bfa-fx-r .bfa-fx-t { flex: 1 1 240px; min-width: 0; overflow-wrap: anywhere; }
.bfa-fx-r .bfa-fx-c { display: block; color: #b45309; font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: help; }
/* The condition is one line; a click on it opens the whole text. */
.bfa-fx-r .bfa-fx-c.bfa-open { white-space: normal; overflow-wrap: anywhere; cursor: zoom-out; }
.bfa-fx-r a { flex: none; margin-left: auto; color: #2563eb; font-size: 11px; text-decoration: none; white-space: nowrap; }
.bfa-fx-r a:hover { text-decoration: underline; }
.bfa-fx-r .bfa-fx-o { flex: none; width: 8px; height: 8px; border-radius: 2px; margin-top: 4px; }
.bfa-fx-empty { padding: 24px 12px; color: #6b7280; text-align: center; }
`;
const ORIGIN_COLOR = { code: '#d97706', ext: '#7c3aed', bsp: '#0891b2', ca: '#16a34a' };

// The list of what the code did: the creation code's effects and those of the
// actions in the interactive form, grouped, with their condition and the module
// line (a link the host opens: a[data-code-file][data-code-line], class
// form-code-source-link). A click on a row calls onPick(item name).
//   { document, effects, eventEffects?: [], onPick?(name), sourceLinks? (false: the module line as text) }
export function openEffectsPanel({ document: doc, effects, eventEffects, onPick, sourceLinks = true }) {
  ensureStyle(doc, 'bfa-fx-style', FX_STYLE);
  const old = doc.querySelector('.bfa-fx');
  if (old) old.remove();
  const panel = doc.createElement('div');
  panel.className = 'bfa-fx';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Что сделал код формы');
  panel.innerHTML = '<div class="bfa-fx-head"><b>Что сделал код формы</b><button type="button" class="bfa-fx-close" title="Закрыть (Esc)">×</button></div>'
    + '<div class="bfa-fx-bar"><input type="search" placeholder="Поиск: элемент, свойство, модуль"><label><input type="checkbox" class="bfa-fx-sure"> только без условий</label></div>'
    + '<div class="bfa-fx-list"></div>';
  doc.body.appendChild(panel);
  const list = panel.querySelector('.bfa-fx-list');
  const search = panel.querySelector('input[type=search]');
  const sure = panel.querySelector('.bfa-fx-sure');
  const rows = [];
  const add = (e, phase) => rows.push({ e, phase, group: effectGroup(e), text: effectText(e), hay: (effectText(e) + ' ' + (e.src || '') + ' ' + (e.cond || []).join(' ')).toLowerCase() });
  (effects || []).forEach((e) => add(e, 'open'));
  (eventEffects || []).forEach((e) => add(e, 'event'));
  const originOf = (e) => (e.origin === 'bsp' ? 'bsp' : e.origin ? 'ext' : e.op === 'conditionalAppearance' ? 'ca' : 'code');
  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const shown = rows.filter((r) => (!q || r.hay.includes(q)) && (!sure.checked || !(r.e.cond || []).length));
    const h = [];
    const section = (title, items) => {
      if (!items.length) return;
      h.push('<div class="bfa-fx-g">' + htmlEsc(title) + ' — ' + items.length + '</div>');
      for (const r of items) {
        const e = r.e;
        const i = rows.indexOf(r);
        h.push('<div class="bfa-fx-r" data-i="' + i + '"><span class="bfa-fx-o" style="background:' + ORIGIN_COLOR[originOf(e)] + '"></span><span class="bfa-fx-t">' + htmlEsc(r.text)
          + ((e.cond || []).length ? '<span class="bfa-fx-c" title="Показать условие целиком">если ' + htmlEsc(e.cond.join(' И ')) + '</span>' : '') + '</span>'
          + (sourceLinks && e.file && e.at && e.at.line ? '<a href="#" class="form-code-source-link" data-code-file="' + htmlEsc(e.file) + '" data-code-line="' + e.at.line + '" title="' + htmlEsc(e.file + ':' + e.at.line) + '">' + htmlEsc(e.src || '') + '</a>'
            : e.src ? '<span class="bfa-fx-src">' + htmlEsc(e.src) + '</span>' : '') + '</div>');
      }
    };
    const events = shown.filter((r) => r.phase === 'event');
    section('После действий в форме', events);
    for (const [g, title] of EFFECT_GROUPS) section(title, shown.filter((r) => r.phase === 'open' && r.group === g));
    list.innerHTML = h.length ? h.join('') : '<div class="bfa-fx-empty">' + (rows.length ? 'Ничего не найдено' : 'Код формы ничего не изменил') + '</div>';
  };
  search.oninput = draw;
  sure.onchange = draw;
  list.onclick = (ev) => {
    if (ev.target.closest('a')) return;
    const cond = ev.target.closest('.bfa-fx-c');
    if (cond) { cond.classList.toggle('bfa-open'); return; }
    const row = ev.target.closest('.bfa-fx-r');
    if (!row) return;
    const name = effectItem(rows[Number(row.dataset.i)].e);
    if (name && onPick) onPick(name);
  };
  const close = () => { panel.remove(); doc.removeEventListener('keydown', onKey, true); };
  const onKey = (ev) => { if (ev.key === 'Escape' && panel.isConnected) { ev.stopPropagation(); close(); } };
  doc.addEventListener('keydown', onKey, true);
  panel.querySelector('.bfa-fx-close').onclick = close;
  draggable(doc, panel);
  draw();
  search.focus();
  return { close, panel };
}

// A value of the form's data as text for the summary of an event: rows of a
// table are counted, a reference shows its presentation, nothing is «пусто».
export function dataValueText(raw) {
  if (raw === undefined || raw === null || raw === '') return 'пусто';
  if (raw === UNKNOWN_VALUE) return '?';
  if (typeof raw === 'boolean') return raw ? 'Да' : 'Нет';
  if (Array.isArray(raw)) return 'строк: ' + raw.length;
  if (typeof raw === 'object') {
    const t = raw.presentation || raw.Представление || raw.text || raw.ref;
    return t ? String(t) : JSON.stringify(raw).slice(0, 120);
  }
  return String(raw);
}

const EV_STYLE = `
.bfa-ev .bfa-ev-tabs { display: flex; gap: 2px; padding: 6px 12px 0; border-bottom: 1px solid #e3e5e8; background: #f5f6f8; }
.bfa-ev .bfa-ev-tabs button { font: inherit; border: 1px solid transparent; border-bottom: 0; background: transparent; padding: 4px 10px; border-radius: 5px 5px 0 0; cursor: pointer; color: #4b5563; }
.bfa-ev .bfa-ev-tabs button.bfa-on { background: #fff; border-color: #e3e5e8; color: #1f2328; font-weight: 600; margin-bottom: -1px; }
.bfa-ev table { border-collapse: collapse; width: 100%; }
.bfa-ev th { text-align: left; font-weight: 600; color: #6b7280; padding: 4px 12px; border-bottom: 1px solid #e3e5e8; position: sticky; top: 0; background: #fff; }
.bfa-ev td { padding: 4px 12px; border-bottom: 1px solid #f0f1f3; vertical-align: top; overflow-wrap: anywhere; }
.bfa-ev td.bfa-ev-old { color: #6b7280; text-decoration: line-through; }
.bfa-ev td.bfa-ev-q { color: #b45309; font-style: italic; }
.bfa-ev .bfa-tr { padding-left: 14px; }
/* A call's name keeps its line; the link, steps and result wrap under it. */
.bfa-ev .bfa-tr-n { display: flex; flex-wrap: wrap; gap: 0 6px; align-items: baseline; padding: 2px 12px 2px 0; cursor: default; }
.bfa-ev .bfa-tr-n:hover { background: #eef1f5; }
.bfa-ev .bfa-tr-t { width: 14px; flex: none; text-align: center; color: #6b7280; cursor: pointer; user-select: none; }
.bfa-ev .bfa-tr-name { flex: 0 1 auto; min-width: 0; max-width: calc(100% - 20px); font-family: Consolas, 'Cascadia Mono', monospace; font-size: 11.5px; overflow-wrap: anywhere; }
.bfa-ev .bfa-tr-skip .bfa-tr-name { color: #6b7280; }
.bfa-ev .bfa-tr-meta { color: #6b7280; font-size: 11px; white-space: nowrap; }
.bfa-ev .bfa-tr-res { color: #0b5394; font-size: 11px; overflow-wrap: anywhere; }
.bfa-ev .bfa-tr-note { color: #b45309; font-size: 11px; }
.bfa-ev .bfa-tr-hit > .bfa-tr-n .bfa-tr-name { background: #fff3bf; }
`;

// The run of the last action in the interactive form: which form data it
// changed (before → after; «?» with the expression the analysis could not
// compute) and the tree of the calls it made (the module line of each method,
// whether it ran under a condition, the value it gave, calls not followed and
// why). Links to module lines as in openEffectsPanel.
//   { document, outcome (createFormSession's s.outcome), sourceLinks?, tab?: 'changes' | 'trace' }
export function openEventPanel({ document: doc, outcome, sourceLinks = true, tab }) {
  ensureStyle(doc, 'bfa-fx-style', FX_STYLE);
  ensureStyle(doc, 'bfa-ev-style', EV_STYLE);
  const old = doc.querySelector('.bfa-fx');
  if (old) old.remove();
  const changes = (outcome && outcome.changes) || [];
  const trace = outcome && outcome.trace;
  const count = (n) => (n.children || []).reduce((k, c) => k + 1 + count(c), 0);
  const calls = trace ? count(trace.root) : 0;
  const panel = doc.createElement('div');
  panel.className = 'bfa-fx bfa-ev';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Ход обработчика');
  panel.innerHTML = '<div class="bfa-fx-head"><b></b><button type="button" class="bfa-fx-close" title="Закрыть (Esc)">×</button></div>'
    + '<div class="bfa-ev-tabs"><button type="button" data-tab="changes">Изменения реквизитов (' + changes.length + ')</button>'
    + '<button type="button" data-tab="trace">Дерево вызовов (' + calls + ')</button></div>'
    + '<div class="bfa-fx-bar"><input type="search" placeholder="Поиск"></div><div class="bfa-fx-list"></div>';
  panel.querySelector('b').textContent = 'Ход обработчика: ' + ((outcome && outcome.text) || '').replace(/ · [^·]*$/, '').split(':')[0];
  doc.body.appendChild(panel);
  const list = panel.querySelector('.bfa-fx-list');
  const search = panel.querySelector('input[type=search]');
  let current = tab || (changes.length ? 'changes' : 'trace');
  const link = (n) => (sourceLinks && n.file && n.at && n.at.line
    ? '<a href="#" class="form-code-source-link" data-code-file="' + htmlEsc(n.file) + '" data-code-line="' + n.at.line + '" title="' + htmlEsc(n.file + ':' + n.at.line) + '">' + htmlEsc(n.src || '') + '</a>'
    : n.src ? '<span class="bfa-fx-src">' + htmlEsc(n.src) + '</span>' : '');
  const drawChanges = (q) => {
    const rows = changes.filter((c) => !q || (c.path + ' ' + c.before + ' ' + c.after).toLowerCase().includes(q));
    if (!rows.length) return '<div class="bfa-fx-empty">' + (changes.length ? 'Ничего не найдено' : 'Обработчик не изменил данные формы') + '</div>';
    return '<table><thead><tr><th>Реквизит</th><th>Было</th><th>Стало</th></tr></thead><tbody>'
      + rows.map((c) => '<tr><td>' + htmlEsc(c.path) + '</td><td class="bfa-ev-old">' + htmlEsc(c.before) + '</td>'
        + (c.unknown ? '<td class="bfa-ev-q">? не вычислено' + (c.why ? ': ' + htmlEsc(c.why) : '') + '</td>' : '<td>' + htmlEsc(c.after) + '</td>') + '</tr>').join('')
      + '</tbody></table>';
  };
  // A node shows when it or one of its calls matches; the first two levels are open.
  const drawNode = (n, depth, q) => {
    const kids = (n.children || []).map((c) => drawNode(c, depth + 1, q)).filter(Boolean);
    const hit = !!q && String(n.name).toLowerCase().includes(q);
    if (q && !hit && !kids.length) return '';
    const open = depth < 2 || (q && kids.length);
    const meta = [n.cond ? 'по условию' : '', n.steps ? 'шагов: ' + n.steps : ''].filter(Boolean).join(', ');
    return '<div class="bfa-tr' + (n.skipped ? ' bfa-tr-skip' : '') + (hit ? ' bfa-tr-hit' : '') + '">'
      + '<div class="bfa-tr-n"><span class="bfa-tr-t">' + (kids.length ? (open ? '▾' : '▸') : '') + '</span>'
      + '<span class="bfa-tr-name">' + htmlEsc(n.name) + '</span>' + link(n)
      + (meta ? '<span class="bfa-tr-meta">' + meta + '</span>' : '')
      + (n.result ? '<span class="bfa-tr-res">→ ' + htmlEsc(n.result) + '</span>' : '')
      + (n.note ? '<span class="bfa-tr-note">' + htmlEsc(n.note) + '</span>' : '') + '</div>'
      + (kids.length ? '<div class="bfa-tr-c"' + (open ? '' : ' hidden') + '>' + kids.join('') + '</div>' : '') + '</div>';
  };
  const drawTrace = (q) => {
    if (!trace) return '<div class="bfa-fx-empty">Обработчика нет: дерево вызовов пусто</div>';
    const body = (trace.root.children || []).map((c) => drawNode(c, 0, q)).filter(Boolean).join('');
    return (body || '<div class="bfa-fx-empty">' + (calls ? 'Ничего не найдено' : 'Обработчик ничего не вызвал') + '</div>')
      + (trace.truncated ? '<div class="bfa-fx-empty">Дерево обрезано: показаны первые вызовы</div>' : '');
  };
  const draw = () => {
    panel.querySelectorAll('.bfa-ev-tabs button').forEach((b) => b.classList.toggle('bfa-on', b.dataset.tab === current));
    const q = search.value.trim().toLowerCase();
    list.innerHTML = current === 'changes' ? drawChanges(q) : drawTrace(q);
  };
  panel.querySelector('.bfa-ev-tabs').onclick = (ev) => { const b = ev.target.closest('button'); if (b) { current = b.dataset.tab; draw(); } };
  search.oninput = draw;
  list.onclick = (ev) => {
    const t = ev.target.closest('.bfa-tr-t');
    if (!t) return;
    const c = t.closest('.bfa-tr').querySelector(':scope > .bfa-tr-c');
    if (!c) return;
    c.hidden = !c.hidden;
    t.textContent = c.hidden ? '▸' : '▾';
  };
  const close = () => { panel.remove(); doc.removeEventListener('keydown', onKey, true); };
  const onKey = (ev) => { if (ev.key === 'Escape' && panel.isConnected) { ev.stopPropagation(); close(); } };
  doc.addEventListener('keydown', onKey, true);
  panel.querySelector('.bfa-fx-close').onclick = close;
  draggable(doc, panel);
  draw();
  return { close, panel };
}

// The panel moves by its title.
function draggable(doc, panel) {
  const head = panel.querySelector('.bfa-fx-head');
  head.onmousedown = (ev) => {
    if (ev.target.closest('button')) return;
    const r = panel.getBoundingClientRect();
    const dx = ev.clientX - r.left, dy = ev.clientY - r.top;
    const move = (m) => { Object.assign(panel.style, { left: Math.max(0, m.clientX - dx) + 'px', top: Math.max(0, m.clientY - dy) + 'px', right: 'auto' }); };
    const up = () => { doc.removeEventListener('mousemove', move); doc.removeEventListener('mouseup', up); };
    doc.addEventListener('mousemove', move);
    doc.addEventListener('mouseup', up);
  };
}

const MARK_STYLE = `
.bfa-unknown-value { font-style: italic; background: rgba(217,119,6,.10) !important; }
.fp-src-mark { outline: 1px solid var(--fp-src-color, #d97706) !important; outline-offset: -1px; }
.fp-src-mark.fp-src-cond { outline-style: dashed !important; }
.fp-src-mark[data-src-origin="code"] { --fp-src-color: #d97706; }
.fp-src-mark[data-src-origin="ext"] { --fp-src-color: #7c3aed; }
.fp-src-mark[data-src-origin="bsp"] { --fp-src-color: #0891b2; }
.fp-src-mark[data-src-origin="ca"] { --fp-src-color: #16a34a; }
.fp-src-marks-off .fp-src-mark { outline: none !important; }
/* The selection's own frame wins over the mark of where the element came from. */
.fp-item.selected.fp-src-mark { outline: 2px solid var(--fp-focus) !important; outline-offset: -2px; }
.bfa-interactive .fp-input-btn-caret-down, .bfa-interactive .fp-input-btn-caret-down-85 { cursor: pointer; }
.bfa-choice-list { position: fixed; z-index: 1000; background: #fff; color: #333; border: 1px solid #a0a0a0;
  box-shadow: 1px 2px 8px rgba(0, 0, 0, 0.18); padding: 2px 0; box-sizing: border-box; max-height: 300px; overflow-y: auto; }
.bfa-choice-entry { padding: 3px 8px; white-space: nowrap; cursor: default; }
.fp-table-mock tr.bfa-hidden { display: none; }
.form-code-conds { margin-top: 6px; }
.form-code-conds-title { font-weight: 600; margin-bottom: 2px; }
.form-code-cond { display: flex; gap: 6px; align-items: center; padding: 1px 0; }
.form-code-cond > span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: Consolas, monospace; font-size: 11px; }
.fp-table-mock tr.bfa-trow { height: 22px; }
.fp-table-mock tr.bfa-tfill td { padding: 0; border: 0; background: transparent; }
.fp-table-mock tr.bfa-trow td { height: 22px; padding: 0 4px; border-bottom: 1px solid #ececec; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: default; }
.fp-table-mock tr.bfa-trow.bfa-selected td { background: #fbed9e; }
.fp-table-mock tr.bfa-trow td .bfa-cell { width: 100%; box-sizing: border-box; border: 0; background: transparent; font: inherit; color: inherit; padding: 0; height: 20px; outline: none; }
.fp-table-mock tr.bfa-trow td .bfa-cell:focus { background: #fff; box-shadow: inset 0 0 0 1px #8ab4f8; }
.bfa-choice-entry:hover, .bfa-choice-entry.selected { background: #ffe9a8; }
.bfa-interactive .fp-item[data-field-kind="date"] .fp-choice-button { cursor: pointer; }
.bfa-interactive .fp-check-switch .fp-switch { cursor: pointer; }
.fp-switch.bfa-on::before { background: #4a8ed8; }
.fp-switch.bfa-on .fp-switch-knob { left: auto; right: 0; }
.fp-clean85 .fp-switch.bfa-on::before { border-color: #4a8ed8; background: #4a8ed8; }
.fp-clean85 .fp-switch.bfa-on .fp-switch-knob { left: auto; right: 6px; background: #fff; }
/* Taxi as 1C:Enterprise paints it at run time (8.3.27 TestClient captures),
 * not as the EDT editor does: values of fields are 13px #333 (labels stay
 * 13px #4d4d4d); a checked box has a heavy green tick reaching past its
 * top right corner; a tumbler's current button is flat white with green text
 * on grey sibling buttons; a switcher's on track is green. Paint only: every
 * box keeps the size the layout gave it. */
.fp-taxi.bfa-interactive input.fp-input, .fp-taxi.bfa-interactive textarea.fp-input { font-size: 13px; color: #333; }
.fp-taxi.bfa-interactive .fp-check:checked::after {
  left: -1px; top: -4px; width: 18px; height: 18px; border: 0; transform: none;
  background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 -3 18 18'%3E%3Cpath d='M3.5 5.35 7.5 9.85 15.4-.5' fill='none' stroke='%23009646' stroke-width='2.45' stroke-linejoin='round'/%3E%3C/svg%3E") no-repeat;
}
.fp-taxi.bfa-interactive .fp-segmented-item { background: linear-gradient(180deg, #fff 0, #fff 2px, #fcfcfc 2px, #e5e5e5 100%); color: #4d4d4d; }
.fp-taxi.bfa-interactive .fp-segmented-item.active { background: #fff; color: #009646; font-weight: 400; }
/* The renderer's GDI raster of a caption has the ink of the first paint
 * baked in: the pressed button shows its own text in green instead. */
.fp-taxi.bfa-interactive .fp-segmented-item.active .fp-gdi-painted { color: inherit !important; }
.fp-taxi.bfa-interactive .fp-segmented-item.active .fp-gdi-painted::before,
.fp-taxi.bfa-interactive .fp-segmented-item.active .fp-gdi-painted::after { content: none; }
.fp-taxi.bfa-interactive .fp-switch::before { left: 2px; right: 2px; background: #b1b1b1; }
.fp-taxi.bfa-interactive .fp-switch.bfa-on::before { background: #009646; }
.fp-taxi.bfa-interactive .fp-switch-knob { border-color: #a5a8a9; box-shadow: 0 1px 1px rgba(0, 0, 0, 0.15); }
/* A drop-down list and the calendar as Taxi opens them at run time (8.3.27):
 * a #666 frame; 29px rows, the text 17px in, the current value on #facc1f.
 * The calendar: an #737373 frame, 31px cells ruled #dedede (54px months,
 * 35px days), weekends #ff4a00, other months' days #b2b2b2, the chosen month
 * and day on #606060, the day with the 2px focus frame #facc1f. */
.bfa-choice-list.bfa-taxi { border-color: #666; padding: 0; }
.bfa-choice-list.bfa-taxi .bfa-choice-entry { height: 29px; line-height: 29px; padding: 0 17px; }
.bfa-choice-list.bfa-taxi .bfa-choice-entry.selected { background: #facc1f; }
.bfa-choice-list.bfa-taxi .bfa-choice-entry:hover:not(.selected) { background: #fdf0b8; }
.bfa-calendar { padding: 11px 10px 10px 11px; user-select: none; max-height: none; overflow: visible; border-color: #737373; color: #4d4d4d; }
.bfa-cal-body { display: flex; align-items: flex-start; gap: 6px; }
.bfa-calendar table { border-collapse: collapse; }
.bfa-calendar td { height: 30px; padding: 0; border: 1px solid #dedede; text-align: center; cursor: default; white-space: nowrap; }
.bfa-cal-side td { width: 53px; }
.bfa-cal-grid td { width: 34px; }
.bfa-cal-year, .bfa-cal-month { text-align: left !important; position: relative; }
.bfa-cal-year { padding-left: 14px !important; cursor: pointer !important; }
.bfa-cal-month { padding-left: 9px !important; }
.bfa-cal-drop::after { content: ''; position: absolute; right: 3px; bottom: 3px; border-left: 4px solid transparent; border-bottom: 4px solid #6b6b6b; }
.bfa-cal-nav { cursor: pointer !important; font-size: 15px; }
.bfa-cal-week { color: #4d4d4d; }
.bfa-cal-week.weekend, .bfa-cal-day.weekend { color: #ff4a00; }
.bfa-cal-day.other { color: #b2b2b2; }
.bfa-cal-pick.selected, .bfa-cal-day.selected { background: #606060; color: #dadada; font-weight: 400; }
.bfa-cal-day.selected { box-shadow: inset 0 0 0 2px #facc1f; }
.bfa-cal-pick:hover:not(.selected), .bfa-cal-day:hover:not(.selected), .bfa-cal-nav:hover { background: #f2f2f2; }
.bfa-cal-today span { color: #4d94cc; border-bottom: 1px dashed #4d94cc; cursor: pointer; }
`;
const ORIGIN_TITLE = { code: 'код', ext: 'расширение', bsp: 'БСП', ca: 'условное оформление' };

const observed = new WeakMap();

// Paints origin marks over a rendered form: outline only, no layout change.
// The form redraws parts of itself (a page switch, a highlight); the marks are
// painted again after each such change. `values` (item id -> text) fill the
// fields' editors, inside their boxes.
// interaction (optional): the interactive preview — fields of the form's data
// become editable and report changes, buttons report clicks:
// { ids: {id: name}, editable(name), onChange(name, value, item), onClick(name),
//   choices(name) -> Promise<[{ value, text }]>, info(name) -> { choices } }.
// tables (optional): the rows of the form's tables (buildOverlay's `tables`),
// drawn into the rendered tables' bodies.
export function applyMarks(container, marks, values, interaction, tables) {
  if (!container) return;
  container.__bfaInteraction = interaction || null;
  const paint = () => {
    paintMarks(container, watch ? watch.marks : marks);
    paintValues(container, watch ? watch.values : values);
    paintInteraction(container, watch ? watch.values : values);
    paintTables(container, watch ? watch.tables : tables);
    paintViewStatus(container, watch ? watch.tables : tables);
  };
  let watch = observed.get(container);
  if (watch) { watch.marks = marks; watch.values = values; watch.tables = tables; }
  paint();
  if (!watch && typeof MutationObserver !== 'undefined' && typeof requestAnimationFrame !== 'undefined') {
    watch = { marks, values, tables, pending: false };
    new MutationObserver(() => {
      if (watch.pending) return;
      watch.pending = true;
      // A hidden page (a background preview) gets no animation frames.
      const doc = container.ownerDocument;
      (doc && doc.hidden ? (fn) => setTimeout(fn, 0) : requestAnimationFrame)(() => {
        watch.pending = false;
        paintMarks(container, watch.marks); paintValues(container, watch.values); paintInteraction(container, watch.values); paintTables(container, watch.tables);
        paintViewStatus(container, watch.tables);
      });
    }).observe(container, { childList: true, subtree: true });
    observed.set(container, watch);
  }
}

// The preview draws a list's view status (СостояниеПросмотра) with the sample
// filters of the designer («Поле1: Значение1»); with the form's real data no
// filter is set, and 1C shows the status empty.
function paintViewStatus(container, tables) {
  if (!tables || !Object.keys(tables).length) return;
  for (const c of container.querySelectorAll('.fp-chips')) { const own = c.closest('.fp-item'); const n = own && own.dataset.tag === 'ViewStatusAddition' ? own : c; if (n.style.display !== 'none') n.style.display = 'none'; }
}

// After an event that changed only the form's data (Заполнить fills a field):
// the drawn form stays and its fields, tables and marks take the new view's.
// drawn: the view the form was drawn from; next: the view after the event.
// False when the form itself changed (an item's property, the appearance,
// a value gone) and must be drawn again.
export function repaintValues(container, drawn, next, interaction) {
  if (!container || !drawn || !next || drawn.xml !== next.xml) return false;
  const now = next.values || {};
  for (const id of Object.keys(drawn.values || {})) if (!(id in now)) return false;
  applyMarks(container, next.marks, next.values, interaction, next.tables);
  return true;
}

// A 1C colour of the conditional appearance as CSS: web colours by name,
// #rrggbb as is, style colours as a generic accent.
function cssColor(value, background) {
  const v = String(value || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v;
  let m = /^web:(\w+)$/i.exec(v);
  if (m) return m[1].toLowerCase();
  m = /^\{?(\d+),\s*(\d+),\s*(\d+)\}?$/.exec(v);
  if (m) return 'rgb(' + m[1] + ',' + m[2] + ',' + m[3] + ')';
  if (/^style:/i.test(v)) return background ? '#fff3c4' : '#c00000';
  return '';
}

// Rows of the data in the rendered tables (their empty mock row hides). A row
// can be selected; in the interactive preview its cells are editable.
// Redrawn only when the rows or the selection change, so the observer that
// repaints after the renderer does not loop on these rows.
function paintTables(container, tables) {
  const doc = container.ownerDocument;
  const ia = container.__bfaInteraction;
  for (const [id, t] of Object.entries(tables || {})) {
    const item = container.querySelector('.fp-item[data-id="' + id + '"]');
    const table = item && item.querySelector('.fp-table-mock table');
    const body = table && table.tBodies[0];
    if (!body) continue;
    const heads = [...table.querySelectorAll('thead th')];
    const selected = ia && ia.selectedRow ? ia.selectedRow(t.name) : -1;
    const editable = (col) => !!(ia && ia.cellEditable && ia.cellEditable(t.name, col.name));
    const sig = JSON.stringify([t.texts, t.appearance, heads.map((h) => h.dataset.id), selected, !!ia]);
    const drawn = body.querySelectorAll('tr.bfa-trow').length;
    if (body.dataset.bfaRows === sig && drawn === t.rows.length) continue;
    body.dataset.bfaRows = sig;
    body.querySelectorAll('tr.bfa-trow, tr.bfa-tfill').forEach((r) => r.remove());
    body.querySelectorAll('tr').forEach((r) => r.classList.toggle('bfa-hidden', t.rows.length > 0));
    t.rows.forEach((row, i) => {
      const tr = doc.createElement('tr');
      tr.className = 'bfa-trow' + (i === selected ? ' bfa-selected' : '');
      tr.dataset.row = String(i);
      tr.dataset.table = t.name;
      tr.tabIndex = -1;
      // A column group's header stands over its visible columns: a cell for
      // each of them when they match its width, else one cell as wide as the
      // header with their texts (a group shown in one cell).
      for (const th of heads) {
        const span = th.colSpan || 1;
        const own = t.columns.find((c) => c.id === th.dataset.id);
        const inGroup = own ? [] : t.columns.filter((c) => c.group != null && c.group === th.dataset.id && !c.hidden);
        if (inGroup.length && inGroup.length === span) { for (const c of inGroup) tr.appendChild(cellOf(c)); continue; }
        const td = inGroup.length ? cellOf(null) : cellOf(own);
        if (inGroup.length) td.textContent = td.title = inGroup.map((c) => (t.texts[i] || {})[c.id] || '').filter(Boolean).join(' ');
        if (span > 1) td.colSpan = span;
        tr.appendChild(td);
      }
      body.appendChild(tr);
      function cellOf(col) {
        const td = doc.createElement('td');
        if (col) {
          const look = (t.appearance[i] || {})[col.id] || {};
          const text = (t.texts[i] || {})[col.id] || '';
          const fieldKey = Object.keys(row || {}).find((k) => k.toLowerCase() === col.field.toLowerCase());
          const raw = fieldKey ? row[fieldKey] : undefined;
          if (look.Visible === 'false') { /* hidden by the appearance */ }
          else if (editable(col) && look.ReadOnly !== 'true') {
            const input = doc.createElement('input');
            input.className = 'bfa-cell';
            if (typeof raw === 'boolean') { input.type = 'checkbox'; input.checked = raw; input.style.width = 'auto'; } else input.value = text;
            input.dataset.column = col.name;
            td.appendChild(input);
          } else td.textContent = text;
          if (look.TextColor) td.style.color = cssColor(look.TextColor, false);
          if (look.BackColor) td.style.background = cssColor(look.BackColor, true);
          td.title = text;
        }
        return td;
      }
    });
    // A table stretched to its box (a footer pins it to the bottom) gives the
    // spare height to its auto rows: a blank filler takes it, as the hidden
    // empty row did, so the data rows keep their height.
    if (t.rows.length) {
      const fill = doc.createElement('tr');
      fill.className = 'bfa-tfill';
      const td = doc.createElement('td');
      td.colSpan = heads.reduce((n, th) => n + (th.colSpan || 1), 0) || 1;
      fill.appendChild(td);
      body.appendChild(fill);
    }
  }
}

// A radio button field's options: round radios or a tumbler's buttons.
const radioOptions = (item) => {
  const radios = item.querySelectorAll('input[type="radio"]');
  return [...(radios.length ? radios : item.querySelectorAll('.fp-segmented-item'))];
};
function markOption(options, at) {
  options.forEach((o, i) => {
    if (o.type === 'radio') { if (o.checked !== (i === at)) o.checked = i === at; }
    else o.classList.toggle('active', i === at);
  });
}

// A check box's value: what the user set, else the text the field shows.
function checkValue(value, text) {
  if (typeof value === 'boolean') return value;
  const t = String(value !== undefined ? value : text === undefined ? '' : text).trim().toLowerCase();
  return /^(да|истина|true)$/.test(t) ? true : /^(нет|ложь|false)$/.test(t) ? false : null;
}

function paintInteraction(container, values) {
  const ia = container.__bfaInteraction;
  container.classList.toggle('bfa-interactive', !!ia);
  if (!ia) return;
  for (const item of container.querySelectorAll('.fp-item[data-id]')) {
    const name = ia.ids[item.getAttribute('data-id')];
    if (!name || !ia.editable(name)) continue;
    item.querySelectorAll('input.fp-input, textarea.fp-input').forEach((i) => { if (i.readOnly) i.readOnly = false; });
    item.querySelectorAll('input[type="checkbox"], input[type="radio"]').forEach((i) => { if (i.disabled) i.disabled = false; });
    item.querySelectorAll('.fp-segmented-item').forEach((b) => { if (b.disabled) b.disabled = false; });
    // A check box drawn as a tumbler (its true and false buttons) or a
    // switcher: the value shows as the pressed button or the knob's side.
    if (item.dataset.tag === 'CheckBoxField') {
      const shown = values && values[item.getAttribute('data-id')];
      let on = checkValue(ia.value ? ia.value(name) : undefined, shown);
      // Neither the code nor the data gave it a value: 1C shows the type's
      // default, false (a tumbler's false button pressed, a switcher off).
      if (on === null && shown !== '?') on = false;
      if (on !== null) {
        item.querySelectorAll('.fp-switch').forEach((sw) => { if (sw.classList.contains('bfa-on') !== on) sw.classList.toggle('bfa-on', on); });
        const segs = [...item.querySelectorAll('.fp-segmented-item')];
        if (segs.length) markOption(segs, on ? 0 : 1);
      }
      continue;
    }
    // A radio button field keeps the option the user chose across redraws;
    // before that it shows the value the creation code gave it.
    let at = ia.selected ? ia.selected(name) : -1;
    // The value is known (entered, or given by the code or the data set): an
    // option shows checked only when it is that value; two radio button fields
    // bound to one attribute show one choice between them.
    let known = !!(ia.hasValue && ia.hasValue(name));
    const options = radioOptions(item);
    if (!known && options.length && values && values[item.getAttribute('data-id')] !== undefined) {
      known = true;
      const info = ia.info(name);
      const text = String(values[item.getAttribute('data-id')]);
      const plainChoice = (c) => String(c).replace(/^Перечисления?\.[^.]+\./, '');
      at = info && info.choices ? info.choices.findIndex((c) => c != null && plainChoice(c) === plainChoice(text)) : -1;
      if (at < 0) at = options.findIndex((o) => (o.type === 'radio' ? (o.parentElement || o).textContent : o.textContent).trim() === text);
    } else if (!known && options.length) {
      // No value from the code or the data: the attribute holds its type's
      // default, as 1C shows a new object. The choice values carry the type:
      // the option of '', 0 or false is checked; an empty reference matches none.
      known = true;
      const info = ia.info(name);
      at = info && info.choices ? info.choices.findIndex((c) => c === '' || c === 0 || c === false) : -1;
    }
    if (at >= 0 || known) markOption(options, at);
  }
  if (container.__bfaListening) return;
  container.__bfaListening = true;
  const itemOf = (el) => {
    // A command in a popup menu (More, a submenu) is an entry of its own, not
    // the menu's button it sits in.
    const item = el.closest && (el.closest('.fp-popup-entry[data-id]') || el.closest('.fp-item[data-id]'));
    const cur = container.__bfaInteraction;
    return item && cur ? { item, name: cur.ids[item.getAttribute('data-id')], ia: cur } : null;
  };
  // An open popup menu (More, a submenu) is moved to the page body: its
  // command entries run their handlers when the menu is this preview's.
  const doc = container.ownerDocument;
  if (doc) doc.addEventListener('click', (e) => {
    const entry = e.target.closest && e.target.closest('.fp-popup-entry[data-id]');
    if (!entry || !container.isConnected || container.contains(entry)) return;
    const panel = entry.closest('.fp-popup-menu');
    const owns = (n) => !!(n._fpPortalPanels && n._fpPortalPanels.includes(panel));
    if (!panel || !(owns(container) || [...container.querySelectorAll('*')].some(owns))) return;
    const cur = container.__bfaInteraction;
    const name = cur && cur.ids[entry.getAttribute('data-id')];
    if (name && cur.onClick) cur.onClick(name);
  }, true);
  container.addEventListener('change', (e) => {
    const t = e.target;
    const hit = itemOf(t);
    if (!hit || !hit.name || !hit.ia.editable(hit.name)) return;
    let value;
    if (t.type === 'checkbox') value = !!t.checked;
    else if (t.type === 'radio') {
      const radios = [...hit.item.querySelectorAll('input[type="radio"]')];
      const info = hit.ia.info(hit.name);
      value = info && info.choices ? info.choices[radios.indexOf(t)] : radios.indexOf(t);
    } else {
      const text = String(t.value || '').trim();
      const listed = (t.__bfaChoices || []).find((c) => c.text === text || c.value === text);
      const digits = text.replace(/[\s\u00a0]/g, '');
      value = listed ? listed.value : text === '' ? '<пусто>' : /^-?\d+([.,]\d+)?$/.test(digits) ? Number(digits.replace(',', '.')) : text;
      hit.ia.onChange(hit.name, value, hit.item, listed ? listed.text : text, !!listed);
      return;
    }
    hit.ia.onChange(hit.name, value, hit.item);
  });
  // An enumeration field offers its values in a 1C-style list under the
  // field, opened by the field's own drop-down button (or Alt+Down, F4).
  const openChoices = (input) => {
    const hit = itemOf(input);
    if (!hit || !hit.name || !hit.ia.editable(hit.name) || !hit.ia.choices) return;
    Promise.resolve(input.__bfaChoices && input.__bfaChoices.length ? input.__bfaChoices : hit.ia.choices(hit.name)).then((list) => {
      if (!list || !list.length) return;
      input.__bfaChoices = list;
      showChoiceList(input, list, (c) => {
        input.value = c.text;
        hit.ia.onChange(hit.name, c.value, hit.item, c.text, true);
      });
    }, () => {});
  };
  // A date field's choice button opens a month calendar; the day chosen keeps
  // the time the field had.
  container.addEventListener('mousedown', (e) => {
    const btn = e.target.closest && e.target.closest('.fp-item[data-field-kind="date"] .fp-choice-button');
    if (!btn) return;
    const wrap = btn.closest('.fp-input-wrap') || btn.parentElement;
    const input = wrap && wrap.querySelector('input.fp-input');
    const hit = input && itemOf(input);
    if (!hit || !hit.name || !hit.ia.editable(hit.name)) return;
    e.preventDefault();
    if (closeChoiceList(input)) return;
    showCalendar(input, (text) => {
      input.value = text;
      hit.ia.onChange(hit.name, text, hit.item, text, true);
    });
  });
  container.addEventListener('mousedown', (e) => {
    const btn = e.target.closest && e.target.closest('.fp-input-btn-caret-down, .fp-input-btn-caret-down-85');
    if (!btn) return;
    const wrap = btn.closest('.fp-input-wrap') || btn.parentElement;
    const input = wrap && wrap.querySelector('input.fp-input, textarea.fp-input');
    const hit = input && itemOf(input);
    if (!hit || !hit.name || !hit.ia.editable(hit.name)) return;
    e.preventDefault();
    if (closeChoiceList(input)) return;
    openChoices(input);
  });
  // A number field's adjustment buttons step its value by one, keeping the
  // fraction digits it shows.
  container.addEventListener('mousedown', (e) => {
    const btn = e.target.closest && e.target.closest('.fp-spin-up, .fp-spin-down');
    if (!btn) return;
    const wrap = btn.closest('.fp-input-wrap') || btn.parentElement;
    const input = wrap && wrap.querySelector('input.fp-input');
    const hit = input && itemOf(input);
    if (!hit || !hit.name || !hit.ia.editable(hit.name)) return;
    e.preventDefault();
    const digits = String(input.value || '').replace(/[\s ]/g, '');
    if (digits && !/^-?\d+([.,]\d+)?$/.test(digits)) return;
    const fraction = (/[.,](\d+)$/.exec(digits) || ['', ''])[1].length;
    const value = Number(digits.replace(',', '.') || 0) + (btn.classList.contains('fp-spin-up') ? 1 : -1);
    const text = value.toFixed(fraction).replace('.', ',');
    input.value = text;
    hit.ia.onChange(hit.name, Number(value.toFixed(fraction)), hit.item, text, false);
  });
  container.addEventListener('keydown', (e) => {
    const t = e.target;
    if (!t.matches || !t.matches('input.fp-input')) return;
    if (e.key === 'F4' || (e.altKey && e.key === 'ArrowDown')) { e.preventDefault(); openChoices(t); }
  });
  // Table rows: select, edit a cell, add with the table's «Добавить», delete with Delete.
  const tableOf = (el) => {
    const item = el.closest && el.closest('.fp-item[data-tag="Table"][data-id]');
    const cur = container.__bfaInteraction;
    return item && cur ? { item, name: cur.ids[item.getAttribute('data-id')], ia: cur } : null;
  };
  container.addEventListener('click', (e) => {
    const t = e.target;
    const tr = t.closest && t.closest('tr.bfa-trow');
    const cur = container.__bfaInteraction;
    if (tr && cur && cur.onActivateRow) {
      if (cur.selectedRow(tr.dataset.table) !== Number(tr.dataset.row)) cur.onActivateRow(tr.dataset.table, Number(tr.dataset.row));
      if (t.matches('input.bfa-cell') && cur.cellChoices) {
        Promise.resolve(cur.cellChoices(tr.dataset.table, t.dataset.column)).then((list) => {
          if (list && list.length) showChoiceList(t, list, (c) => { t.value = c.text; cur.onCellChange(tr.dataset.table, Number(tr.dataset.row), t.dataset.column, c.value, c.text); });
        }, () => {});
      }
      return;
    }
    const add = t.closest && t.closest('.fp-item[data-id="_stdAdd"]');
    const owner = add && tableOf(add);
    if (owner && owner.name && owner.ia.onAddRow) { e.preventDefault(); e.stopPropagation(); owner.ia.onAddRow(owner.name); }
  }, true);
  container.addEventListener('change', (e) => {
    const t = e.target;
    if (!t.matches || !t.matches('input.bfa-cell')) return;
    const tr = t.closest('tr.bfa-trow');
    const cur = container.__bfaInteraction;
    if (!tr || !cur || !cur.onCellChange) return;
    e.stopPropagation();
    const text = String(t.value || '').trim();
    const digits = text.replace(/[\s\u00a0]/g, '');
    const value = t.type === 'checkbox' ? !!t.checked : text === '' ? '<пусто>' : /^-?\d+([.,]\d+)?$/.test(digits) ? Number(digits.replace(',', '.')) : text;
    cur.onCellChange(tr.dataset.table, Number(tr.dataset.row), t.dataset.column, value, t.type === 'checkbox' ? undefined : text);
  }, true);
  container.addEventListener('keydown', (e) => {
    const tr = e.target.closest && e.target.closest('tr.bfa-trow');
    const cur = container.__bfaInteraction;
    if (e.key === 'Delete' && tr && !e.target.matches('input') && cur && cur.onDeleteRow) { e.preventDefault(); cur.onDeleteRow(tr.dataset.table, Number(tr.dataset.row)); }
  });
  container.addEventListener('click', (e) => {
    const t = e.target;
    // A switcher check box turns over on a click.
    const sw = t.closest && t.closest('.fp-check-switch .fp-switch');
    if (sw) {
      const hit = itemOf(sw);
      if (hit && hit.name && hit.ia.editable(hit.name)) {
        const on = !sw.classList.contains('bfa-on');
        sw.classList.toggle('bfa-on', on);
        hit.ia.onChange(hit.name, on, hit.item);
        e.preventDefault();
      }
      return;
    }
    // A hyperlink decoration is a span.fp-link, not an <a>.
    if (!t.closest || !t.closest('button, .fp-button, [role="button"], a, .fp-link')) return;
    const hit = itemOf(t);
    const seg = t.closest('.fp-segmented-item');
    if (seg && hit && hit.name && hit.ia.editable(hit.name)) {
      // A tumbler: its buttons are the options of a radio button field.
      const options = radioOptions(hit.item);
      const at = options.indexOf(seg);
      markOption(options, at);
      // A tumbler check box: its first button is true.
      if (hit.item.dataset.tag === 'CheckBoxField') { hit.ia.onChange(hit.name, at === 0, hit.item); e.preventDefault(); return; }
      const info = hit.ia.info(hit.name);
      hit.ia.onChange(hit.name, info && info.choices && at < info.choices.length ? info.choices[at] : at, hit.item);
      e.preventDefault();
      return;
    }
    if (!hit || !hit.name || !hit.ia.onClick) return;
    // A menu entry's own click still closes its menu.
    if (hit.ia.onClick(hit.name) && !hit.item.classList.contains('fp-popup-entry')) { e.preventDefault(); e.stopPropagation(); }
  }, true);
}

// The one open choice list: { el, input, cleanup }.
let choiceList = null;
function closeChoiceList(input) {
  if (!choiceList) return false;
  const same = choiceList.input === input;
  choiceList.cleanup();
  choiceList = null;
  return same;
}
function showChoiceList(input, list, pick) {
  closeChoiceList(null);
  const doc = input.ownerDocument;
  const win = doc.defaultView;
  const anchor = input.closest('.fp-input-wrap') || input;
  const r = anchor.getBoundingClientRect();
  const cs = win.getComputedStyle(input);
  const el = doc.createElement('div');
  el.className = 'bfa-choice-list' + (input.closest('.fp-taxi') ? ' bfa-taxi' : '');
  el.setAttribute('role', 'listbox');
  el.style.font = cs.font;
  el.style.minWidth = Math.round(r.width) + 'px';
  const current = String(input.value || '').trim();
  let active = -1;
  list.forEach((c, i) => {
    const row = doc.createElement('div');
    row.className = 'bfa-choice-entry';
    row.setAttribute('role', 'option');
    row.textContent = c.text;
    if (c.text === current) { row.classList.add('selected'); active = i; }
    row.addEventListener('mousedown', (e) => { e.preventDefault(); closeChoiceList(null); pick(c); });
    el.appendChild(row);
  });
  doc.body.appendChild(el);
  const h = el.offsetHeight;
  const below = win.innerHeight - r.bottom;
  el.style.left = Math.max(0, Math.min(r.left, win.innerWidth - el.offsetWidth)) + 'px';
  el.style.top = (below < h && r.top > below ? Math.max(0, r.top - h) : r.bottom) + 'px';
  if (active >= 0) el.children[active].scrollIntoView({ block: 'nearest' });
  const rows = () => [...el.children];
  const onDown = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) closeChoiceList(null); };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeChoiceList(null); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active = Math.max(0, Math.min(list.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1)));
      rows().forEach((x, i) => x.classList.toggle('selected', i === active));
      el.children[active].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); const c = list[active]; closeChoiceList(null); pick(c); }
  };
  const onScroll = (e) => { if (!el.contains(e.target)) closeChoiceList(null); };
  doc.addEventListener('mousedown', onDown, true);
  doc.addEventListener('keydown', onKey, true);
  doc.addEventListener('scroll', onScroll, true);
  win.addEventListener('resize', onScroll);
  choiceList = { el, input, cleanup() {
    el.remove();
    doc.removeEventListener('mousedown', onDown, true);
    doc.removeEventListener('keydown', onKey, true);
    doc.removeEventListener('scroll', onScroll, true);
    win.removeEventListener('resize', onScroll);
  } };
}

// A date field's text: { y, m (0-11), d, time } from «дд.ММ.гггг[ чч:мм:сс]»;
// null when it holds no date.
export function parseDateText(text) {
  const m = /^\s*(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}:\d{2}(?::\d{2})?))?\s*$/.exec(String(text || ''));
  if (!m || Number(m[3]) <= 1) return null;
  return { y: Number(m[3]), m: Number(m[2]) - 1, d: Number(m[1]), time: m[4] || '' };
}
// The text of a day chosen in the calendar; the time of the field stays.
export function calendarText(y, m, d, time) {
  const p = (n) => String(n).padStart(2, '0');
  return p(d) + '.' + p(m + 1) + '.' + y + (time ? ' ' + time : '');
}

const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const MONTHS_SHORT = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'];
// The calendar of a date field as 1C draws it: on the left the year and the
// months in two columns (Jan-Jun, Jul-Dec) with «Сегодня» under them, the year
// cell switching to twelve years; on the right the month, its arrows and the
// weeks from Monday. Arrows move the day, PageUp/PageDown the month, Enter or
// a click chooses it.
function showCalendar(input, pick) {
  closeChoiceList(null);
  const doc = input.ownerDocument;
  const win = doc.defaultView;
  const anchor = input.closest('.fp-input-wrap') || input;
  const r = anchor.getBoundingClientRect();
  const now = new Date();
  const was = parseDateText(input.value);
  const time = was ? was.time : '';
  let cur = was ? new Date(was.y, was.m, was.d) : new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const el = doc.createElement('div');
  el.className = 'bfa-choice-list bfa-calendar' + (input.closest('.fp-taxi') ? ' bfa-taxi' : '');
  el.style.font = win.getComputedStyle(input).font;
  const choose = (day) => { closeChoiceList(null); pick(calendarText(day.getFullYear(), day.getMonth(), day.getDate(), time)); };
  // The same day in another month, cut to that month's length.
  const toMonth = (y, m) => new Date(y, m, Math.min(cur.getDate(), new Date(y, m + 1, 0).getDate()));
  let years = false;
  const cell = (tr, cls, text, onDown, span) => {
    const td = tr.insertCell();
    td.className = cls;
    if (text != null) td.textContent = text;
    if (span) td.colSpan = span;
    if (onDown) td.addEventListener('mousedown', (e) => { e.preventDefault(); onDown(); });
    return td;
  };
  const draw = () => {
    el.textContent = '';
    const body = doc.createElement('div');
    body.className = 'bfa-cal-body';
    const left = doc.createElement('table');
    left.className = 'bfa-cal-side';
    cell(left.insertRow(), 'bfa-cal-year bfa-cal-drop', years ? (cur.getFullYear() - 5) + '–' + (cur.getFullYear() + 6) : String(cur.getFullYear()),
      () => { years = !years; draw(); }, 2);
    for (let r = 0; r < 6; r++) {
      const tr = left.insertRow();
      for (const k of [r, r + 6]) {
        if (years) {
          const y = cur.getFullYear() - 5 + k;
          cell(tr, 'bfa-cal-pick' + (y === cur.getFullYear() ? ' selected' : ''), String(y), () => { cur = toMonth(y, cur.getMonth()); years = false; draw(); });
        } else {
          cell(tr, 'bfa-cal-pick' + (k === cur.getMonth() ? ' selected' : ''), MONTHS_SHORT[k], () => { cur = toMonth(cur.getFullYear(), k); draw(); });
        }
      }
    }
    const today = cell(left.insertRow(), 'bfa-cal-today', null, () => choose(now), 2);
    const link = doc.createElement('span');
    link.textContent = 'Сегодня';
    today.appendChild(link);
    const grid = doc.createElement('table');
    grid.className = 'bfa-cal-grid';
    const head = grid.insertRow();
    cell(head, 'bfa-cal-month bfa-cal-drop', MONTHS[cur.getMonth()], null, 5);
    cell(head, 'bfa-cal-nav', '‹', () => { cur = toMonth(cur.getFullYear(), cur.getMonth() - 1); draw(); });
    cell(head, 'bfa-cal-nav', '›', () => { cur = toMonth(cur.getFullYear(), cur.getMonth() + 1); draw(); });
    const wr = grid.insertRow();
    ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].forEach((w, i) => cell(wr, 'bfa-cal-week' + (i >= 5 ? ' weekend' : ''), w));
    const first = new Date(cur.getFullYear(), cur.getMonth(), 1);
    const start = new Date(first);
    start.setDate(1 - ((first.getDay() + 6) % 7));
    const same = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
    for (let w = 0; w < 6; w++) {
      const tr = grid.insertRow();
      for (let i = 0; i < 7; i++) {
        const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + i);
        const td = cell(tr, 'bfa-cal-day', String(day.getDate()), () => choose(day));
        if (day.getMonth() !== cur.getMonth()) td.classList.add('other');
        if (i >= 5) td.classList.add('weekend');
        if (same(day, cur)) td.classList.add('selected');
        if (same(day, now)) td.classList.add('today');
      }
    }
    body.append(left, grid);
    el.appendChild(body);
  };
  draw();
  doc.body.appendChild(el);
  const h = el.offsetHeight;
  const below = win.innerHeight - r.bottom;
  // Under the field from its left edge, as 1C opens it.
  el.style.left = Math.max(0, Math.min(r.left, win.innerWidth - el.offsetWidth)) + 'px';
  el.style.top = (below < h && r.top > below ? Math.max(0, r.top - h) : r.bottom) + 'px';
  const onDown = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) closeChoiceList(null); };
  const STEP = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
  const PAGE = { PageUp: -1, PageDown: 1 };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeChoiceList(null); return; }
    if (STEP[e.key]) { e.preventDefault(); cur = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + STEP[e.key]); draw(); }
    else if (PAGE[e.key]) { e.preventDefault(); cur = toMonth(cur.getFullYear(), cur.getMonth() + PAGE[e.key]); draw(); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(cur); }
  };
  const onScroll = (e) => { if (!el.contains(e.target)) closeChoiceList(null); };
  doc.addEventListener('mousedown', onDown, true);
  doc.addEventListener('keydown', onKey, true);
  doc.addEventListener('scroll', onScroll, true);
  win.addEventListener('resize', onScroll);
  choiceList = { el, input, cleanup() {
    el.remove();
    doc.removeEventListener('mousedown', onDown, true);
    doc.removeEventListener('keydown', onKey, true);
    doc.removeEventListener('scroll', onScroll, true);
    win.removeEventListener('resize', onScroll);
  } };
}

const jobs = new Map(); // formPath -> Promise<job>
function jobFor(io, formPath, decode) {
  if (!jobs.has(formPath)) {
    const job = discover({ io, formPath, decode }).catch(() => null);
    jobs.set(formPath, job);
    // A form not found now (a host not ready, a dump being written) is looked for again next time.
    job.then((j) => { if (!j && jobs.get(formPath) === job) jobs.delete(formPath); });
  }
  return jobs.get(formPath);
}

const xmlUnesc = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

const reEsc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The <Type> block of the element whose start is at `at` in `text`, ending
// before `stop` (the element's end): '' when it has none of its own.
const typeAt = (text, at, stop) => {
  const from = text.indexOf('<Type>', at);
  const end = from >= 0 ? text.indexOf('</Type>', from) : -1;
  return from >= 0 && end > 0 && (stop < 0 || end < stop) ? text.slice(from, end) : '';
};

// The declared type of the data a field shows, as its <Type> block, or ''.
// dataPath is the field's DataPath: Объект.Поле (an object attribute),
// Объект.ТЧ.Колонка (a tabular-section column, or an additional column the
// form declares for it), Реквизит or Реквизит.Колонка (a form attribute and a
// column of its table). objectTexts: the object's metadata descriptors (base
// and extensions); xml: the form. Anything else has no type here, so a column
// never takes a type from another column or from the object's form attribute.
export function fieldTypeText(objectTexts, xml, dataPath) {
  const parts = String(dataPath || '').split('.');
  if (/^Объект$/i.test(parts[0]) && parts.length === 2) {
    for (const text of objectTexts) {
      if (!text) continue;
      // The header's attributes: the tabular sections hold columns of the same names.
      const head = text.replace(/<TabularSection\b[\s\S]*?<\/TabularSection>/g, '');
      const at = head.search(new RegExp('<Name>' + reEsc(parts[1]) + '</Name>'));
      const type = at >= 0 ? typeAt(head, at, head.indexOf('</Properties>', at)) : '';
      if (type) return type;
    }
    return '';
  }
  if (/^Объект$/i.test(parts[0]) && parts.length === 3) {
    for (const text of objectTexts) {
      for (const m of String(text || '').matchAll(/<TabularSection\b[\s\S]*?<\/TabularSection>/g)) {
        const ts = m[0];
        const own = /<Properties>\s*(?:<ObjectBelonging>[^<]*<\/ObjectBelonging>\s*)?<Name>([^<]+)<\/Name>/.exec(ts);
        if (!own || own[1] !== parts[1]) continue;
        const cols = ts.indexOf('<ChildObjects>');
        const at = cols >= 0 ? ts.slice(cols).search(new RegExp('<Name>' + reEsc(parts[2]) + '</Name>')) : -1;
        const type = at >= 0 ? typeAt(ts, cols + at, ts.indexOf('</Properties>', cols + at)) : '';
        if (type) return type;
      }
    }
    // A column the form adds to the tabular section.
    const add = xml ? new RegExp('<AdditionalColumns table="' + reEsc(parts[0] + '.' + parts[1]) + '"[^>]*>([\\s\\S]*?)</AdditionalColumns>', 'i').exec(xml) : null;
    const col = add ? new RegExp('<Column name="' + reEsc(parts[2]) + '"[\\s\\S]*?</Column>').exec(add[1]) : null;
    return col ? typeAt(col[0], 0, -1) : '';
  }
  if (!xml || /^Объект$/i.test(parts[0]) || parts.length > 2) return '';
  const attr = new RegExp('<Attribute name="' + reEsc(parts[0]) + '"[\\s\\S]*?</Attribute>').exec(xml);
  if (!attr) return '';
  if (parts.length === 1) {
    const cols = attr[0].indexOf('<Columns>');
    return typeAt(attr[0], 0, cols);
  }
  const col = new RegExp('<Column name="' + reEsc(parts[1]) + '"[\\s\\S]*?</Column>').exec(attr[0]);
  return col ? typeAt(col[0], 0, -1) : '';
}

// The values an enumeration-typed field can take, from the metadata (see
// fieldTypeText for the fields it knows).
// Resolves [{ value: 'Перечисления.X.Имя', text: synonym }] or [].
export async function fieldChoices({ io, formPath, decode, dataPath, xml }) {
  const job = await jobFor(io, formPath, decode);
  if (!job || !dataPath) return [];
  const owners = ['', ...job.extensions];
  let objectTexts = [];
  if (/^Объект\./i.test(dataPath)) {
    const parts = job.formName.split('.');
    const dir = FORM_KINDS[parts[0].toLowerCase()];
    if (!dir) return [];
    objectTexts = await readTexts(io, owners.map((o) => job.roots[o] + job.sep + dir + job.sep + parts[1] + '.xml'), decode);
  }
  const typeText = fieldTypeText(objectTexts, xml, dataPath);
  const em = /cfg:EnumRef\.([^<\s]+)/.exec(typeText);
  if (!em) return [];
  const enumTexts = await readTexts(io, owners.map((o) => job.roots[o] + job.sep + 'Enums' + job.sep + em[1] + '.xml'), decode);
  const out = [];
  const seen = new Set();
  for (const text of enumTexts) {
    if (!text) continue;
    for (const m of text.matchAll(/<EnumValue\b[^>]*>\s*<Properties>\s*(?:<ObjectBelonging>[^<]*<\/ObjectBelonging>\s*)?<Name>([^<]+)<\/Name>([\s\S]*?)<\/Properties>/g)) {
      if (seen.has(m[1])) continue;
      seen.add(m[1]);
      const syn = /<v8:lang>ru<\/v8:lang>\s*<v8:content>([^<]*)<\/v8:content>/.exec(m[2]);
      out.push({ value: 'Перечисления.' + em[1] + '.' + m[1], text: syn ? xmlUnesc(syn[1]) : m[1] });
    }
  }
  return out;
}

// What a data set of the form can hold, for its editor: the object's
// attributes and tabular sections with their kinds (bool, num, str, date,
// enum with its values, ref with the referenced object's attributes, one level
// deep), and the form's own attributes.
//   { object: { title, attributes: [field], tabular: [{ name, synonym, attributes: [field] }] }, form: [field] }
//   field: { name, synonym, path, kind, enum?: [{ value, text }],
//            ref?: { collection, name, title, attributes: [field], predefined: [{ name, text }] } }
//   external: keys of data outside the object the code reads (report.externalReads) ->
//   schema.external: [field] (a register is kind 'record' with fields)
export async function formDataSchema({ io, formPath, decode, xml, external }) {
  const job = await jobFor(io, formPath, decode);
  if (!job) return null;
  const owners = ['', ...job.extensions];
  const file = (owner, rel) => job.roots[owner] + job.sep + rel.replace(/\//g, job.sep);
  const texts = new Map();
  const readAll = (rel) => {
    if (!texts.has(rel)) texts.set(rel, readTexts(io, owners.map((o) => file(o, rel)), decode));
    return texts.get(rel);
  };
  // The common attributes of the configuration and the extensions, read once.
  let commons = null;
  const commonsOf = () => commons || (commons = (async () => {
    const configs = await readAll('Configuration.xml');
    const out = [];
    for (let i = 0; i < owners.length; i++) {
      for (const name of commonAttributeNames(configs[i])) {
        if (out.some((c) => c.name === name)) continue;
        const c = parseCommonAttribute((await readAll('CommonAttributes/' + name + '.xml'))[i]);
        if (c) out.push(c);
      }
    }
    return out;
  })());
  const metaOf = async (dir, name) => {
    const list = await readAll(dir + '/' + name + '.xml');
    const defined = new Set();
    for (const t of list) if (t) for (const m of t.matchAll(/DefinedType\.([^<\s]+)/g)) defined.add(m[1]);
    const defs = new Map();
    await Promise.all([...defined].map(async (d) => { const [x] = await readAll('DefinedTypes/' + d + '.xml'); defs.set('DefinedTypes/' + d + '.xml', x); }));
    return mergeObjectMeta(list, dir, (r) => defs.get(r) || null, await commonsOf());
  };
  const enumOf = async (name) => {
    const seen = new Set();
    const out = [];
    for (const t of await readAll('Enums/' + name + '.xml')) for (const v of parseEnumValues(t)) {
      if (seen.has(v.name)) continue;
      seen.add(v.name);
      out.push({ value: 'Перечисления.' + name + '.' + v.name, text: xmlUnesc(v.synonym || v.name) });
    }
    return out;
  };
  const predefinedOf = async (dir, name) => {
    const seen = new Set();
    const out = [];
    for (const t of await readAll(dir + '/' + name + '/Ext/Predefined.xml')) for (const p of parsePredefined(t)) {
      if (seen.has(p.name)) continue;
      seen.add(p.name);
      out.push({ name: p.name, text: xmlUnesc(p.description || p.name) });
    }
    return out;
  };
  const describe = async (a, path, deep) => {
    const type = a.types[0] || '';
    const f = { name: a.name, synonym: xmlUnesc(a.synonym || ''), path, kind: 'str' };
    if (/boolean/.test(type)) f.kind = 'bool';
    else if (/decimal/.test(type)) f.kind = 'num';
    else if (/dateTime/.test(type)) f.kind = 'date';
    else if (/string/.test(type)) f.kind = 'str';
    else {
      const target = refTarget(type);
      if (target && target.dir === 'Enums') { f.kind = 'enum'; f.enum = await enumOf(target.name); }
      else if (target) {
        f.kind = 'ref';
        f.ref = { collection: target.collection, name: target.name, title: target.name, attributes: [],
          predefined: /^(Catalogs|ChartsOfCharacteristicTypes|ChartsOfAccounts|ChartsOfCalculationTypes)$/.test(target.dir) ? await predefinedOf(target.dir, target.name) : [] };
        if (deep) {
          const meta = await metaOf(target.dir, target.name);
          if (meta) {
            f.ref.title = xmlUnesc(meta.synonym || meta.name);
            f.ref.attributes = await Promise.all(meta.attributes.map((x) => describe(x, x.name, false)));
          }
        }
      } else if (a.types.length) f.kind = 'other';
    }
    return f;
  };
  const parts = job.formName.split('.');
  const dir = FORM_KINDS[(parts[0] || '').toLowerCase()];
  const meta = dir && parts.length === 4 ? await metaOf(dir, parts[1]) : null;
  const object = meta ? {
    title: xmlUnesc(meta.synonym || meta.name),
    attributes: await Promise.all(meta.attributes.map((a) => describe(a, 'Объект.' + a.name, true))),
    tabular: await Promise.all(meta.tabular.map(async (t) => ({ name: t.name, synonym: xmlUnesc(t.synonym || t.name), path: 'Объект.' + t.name,
      attributes: await Promise.all(t.attributes.map((a) => describe(a, a.name, false))) }))),
  } : null;
  const model = parseFormXml(xml || '');
  const form = await Promise.all([...model.attributes.values()].filter((a) => !a.main && a.type)
    .map((a) => describe({ name: a.name, synonym: '', types: [a.type] }, a.name, true)));
  const outside = await Promise.all((external || []).map(async (key) => {
    const [kind, name] = String(key).split('.');
    const typed = async (dir, title) => {
      const [text] = await readAll(dir + '/' + name + '.xml');
      const t = parseTypedObject(text);
      const f = await describe({ name: key, synonym: title + ' «' + xmlUnesc((t && t.synonym) || name) + '»', types: t ? resolveTypes(t.types, () => null) : [] }, key, true);
      return f;
    };
    if (kind === 'Константы') return typed('Constants', 'Константа');
    if (kind === 'ПараметрыСеанса') return typed('SessionParameters', 'Параметр сеанса');
    if (kind === 'РегистрыСведений') {
      const [text] = await readAll('InformationRegisters/' + name + '.xml');
      const fields = await Promise.all(parseRegisterFields(text).map((a) => describe(a, a.name, false)));
      return { name: key, synonym: 'Последняя запись регистра «' + name + '»', path: key, kind: 'record', fields };
    }
    if (key === 'ТекущийПользователь') {
      const [users] = await readAll('Catalogs/Пользователи.xml');
      return describe({ name: key, synonym: 'Текущий пользователь', types: users ? ['cfg:CatalogRef.Пользователи'] : [] }, key, true);
    }
    if (key === 'ТекущаяДата') return { name: key, synonym: 'Текущая дата', path: key, kind: 'date' };
    return { name: key, synonym: key === 'ИмяПользователя' ? 'Имя пользователя' : key === 'ПолноеИмяПользователя' ? 'Полное имя пользователя' : key, path: key, kind: 'str' };
  }));
  return { object, form, external: outside };
}

// A field showing «?» says why: the value the code computes and the analysis does not know.
function markUnknown(container, box, id, text) {
  const unknown = text === '?';
  if (!box.classList || (!unknown && !box.classList.contains('bfa-unknown-value'))) return;
  box.classList.toggle('bfa-unknown-value', unknown);
  if (unknown) {
    const ui = container.__bfaInteraction;
    const name = ui && ui.ids ? ui.ids[id] : '';
    const why = name && ui.why ? ui.why(name) : null;
    if (!box.hasAttribute('data-bfa-title')) box.setAttribute('data-bfa-title', box.title || '');
    box.title = 'Значение вычисляет код формы, анализ его не знает' + (why ? ': ' + why : '') + '. Задайте его в «Данные» или возьмите набор «Из базы».';
  } else if (box.hasAttribute('data-bfa-title')) {
    box.title = box.getAttribute('data-bfa-title');
    box.removeAttribute('data-bfa-title');
  }
}

function paintValues(container, values) {
  for (const [id, text] of Object.entries(values || {})) {
    const item = container.querySelector('.fp-item[data-id="' + id + '"]');
    if (!item) continue;
    const box = item.querySelector('input.fp-input, textarea.fp-input');
    if (box) {
      if (box.value !== text) box.value = text;
      markUnknown(container, box, id, text);
      continue;
    }
    const check = item.querySelector('input[type="checkbox"]');
    if (check) check.checked = text === 'Да';
  }
}

function paintMarks(container, marks) {
  const doc = container.ownerDocument;
  if (doc && !doc.getElementById('fp-src-mark-style')) {
    const style = doc.createElement('style');
    style.id = 'fp-src-mark-style';
    style.textContent = MARK_STYLE;
    (doc.head || doc.documentElement).appendChild(style);
  }
  container.querySelectorAll('.fp-src-mark').forEach((el) => {
    el.classList.remove('fp-src-mark', 'fp-src-cond');
    el.removeAttribute('data-src-origin');
    if (el.hasAttribute('data-src-title')) { el.title = el.getAttribute('data-src-title'); el.removeAttribute('data-src-title'); }
  });
  for (const [id, m] of Object.entries(marks || {})) {
    const nodes = container.querySelectorAll('.fp-item[data-id="' + id + '"], th[data-id="' + id + '"], .fp-popup-entry[data-id="' + id + '"]');
    const origin = m.origins.some((o) => o.startsWith('ext:')) ? 'ext' : m.origins.includes('bsp') ? 'bsp' : m.origins.includes('code') ? 'code' : 'ca';
    const names = m.origins.map((o) => (o.startsWith('ext:') ? 'расширение ' + o.slice(4) : ORIGIN_TITLE[o] || o));
    const tip = m.name + ' — ' + names.join(', ') + (m.conditional ? ' (по условию)' : '') + '\n' + m.notes.join('\n');
    nodes.forEach((el) => {
      el.classList.add('fp-src-mark');
      if (m.conditional) el.classList.add('fp-src-cond');
      el.setAttribute('data-src-origin', origin);
      if (!el.hasAttribute('data-src-title')) el.setAttribute('data-src-title', el.title || '');
      el.title = tip;
    });
  }
}


const PANEL_STYLE = `
.bfa-win { --w-bg: #ffffff; --w-fg: #1f2328; --w-mute: #6b7280; --w-line: #e3e5e8; --w-soft: #f5f6f8; --w-side: #f7f8fa; --w-hover: #eef1f5;
  --w-acc: #2563eb; --w-acc-soft: #e8efff; --w-acc-fg: #ffffff; --w-on: #0b5394; --w-warn: #b45309; --w-warn-soft: #fff4e0; --w-err: #b91c1c;
  --w-input: #ffffff; --w-input-line: #c9cdd3; --w-sel: #fff3bf; --w-shadow: 0 18px 50px rgba(15,23,42,.28), 0 2px 8px rgba(15,23,42,.12);
  position: fixed; z-index: 10000; display: flex; flex-direction: column; box-sizing: border-box; min-width: 640px; min-height: 380px;
  background: var(--w-bg); color: var(--w-fg); border: 1px solid var(--w-line); border-radius: 8px; box-shadow: var(--w-shadow);
  font: 12.5px/1.35 'Segoe UI', system-ui, sans-serif; resize: both; overflow: hidden; }
.bfa-win.bfa-dark { --w-bg: #1f2124; --w-fg: #d8dadd; --w-mute: #9097a0; --w-line: #34373c; --w-soft: #26292d; --w-side: #232528; --w-hover: #2c3035;
  --w-acc: #4c8dff; --w-acc-soft: #22324f; --w-on: #8ab4f8; --w-warn: #f0b04a; --w-warn-soft: #3a2f1c; --w-err: #f87171;
  --w-input: #17191b; --w-input-line: #41454b; --w-sel: #3d3a22; --w-shadow: 0 18px 50px rgba(0,0,0,.55); }
.bfa-win.bfa-max { left: 8px !important; top: 8px !important; width: calc(100vw - 16px) !important; height: calc(100vh - 16px) !important; resize: none; }
.bfa-win *, .bfa-win *::before, .bfa-win *::after { box-sizing: border-box; }
.bfa-win svg { width: 14px; height: 14px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.bfa-win [hidden] { display: none !important; }
.bfa-win button { font: inherit; color: inherit; }
.bfa-win input, .bfa-win select, .bfa-win textarea { font: inherit; color: var(--w-fg); background: var(--w-input); border: 1px solid var(--w-input-line); border-radius: 4px; }
.bfa-win input, .bfa-win select { height: 26px; padding: 0 7px; min-width: 0; }
.bfa-win input:focus, .bfa-win select:focus, .bfa-win textarea:focus { outline: none; border-color: var(--w-acc); box-shadow: 0 0 0 2px var(--w-acc-soft); }
.bfa-win input::placeholder { color: var(--w-mute); opacity: .8; }

.bfa-b { display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 10px; border: 1px solid var(--w-input-line); border-radius: 5px;
  background: var(--w-bg); cursor: pointer; white-space: nowrap; }
.bfa-b:hover:not(:disabled) { background: var(--w-hover); }
.bfa-b:disabled { opacity: .45; cursor: default; }
.bfa-b.bfa-primary { background: var(--w-acc); border-color: var(--w-acc); color: var(--w-acc-fg); font-weight: 600; padding: 0 16px; }
.bfa-b.bfa-primary:hover:not(:disabled) { filter: brightness(1.08); background: var(--w-acc); }
.bfa-b.bfa-quiet { border-color: transparent; background: transparent; }
.bfa-b.bfa-quiet:hover:not(:disabled) { background: var(--w-hover); }
.bfa-b.bfa-danger:hover:not(:disabled) { color: var(--w-err); }
.bfa-ib { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; padding: 0; border: 0; border-radius: 5px; background: transparent; cursor: pointer; color: var(--w-mute); }
.bfa-ib:hover:not(:disabled) { background: var(--w-hover); color: var(--w-fg); }
.bfa-ib:disabled { opacity: .35; cursor: default; }
.bfa-grp { display: inline-flex; }
.bfa-grp > .bfa-b { border-radius: 0; margin-left: -1px; }
.bfa-grp > .bfa-b:first-child { border-radius: 5px 0 0 5px; margin-left: 0; }
.bfa-grp > .bfa-b:last-child { border-radius: 0 5px 5px 0; }
.bfa-sp { flex: 1; }

.bfa-title { display: flex; align-items: center; gap: 8px; height: 38px; padding: 0 6px 0 12px; border-bottom: 1px solid var(--w-line); cursor: move; user-select: none; flex: none; }
.bfa-title .bfa-logo { color: var(--w-acc); display: inline-flex; }
.bfa-title b { font-size: 13.5px; font-weight: 600; }
.bfa-title .bfa-state { color: var(--w-mute); font-size: 12px; }
.bfa-bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 8px 12px; border-bottom: 1px solid var(--w-line); background: var(--w-soft); flex: none; }
.bfa-bar .bfa-lbl { color: var(--w-mute); }
.bfa-bar .bfa-set { min-width: 220px; max-width: 340px; font-weight: 600; }
.bfa-bar .bfa-sep { width: 1px; align-self: stretch; background: var(--w-line); margin: 0 2px; }
.bfa-strip { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid var(--w-line); background: var(--w-acc-soft); flex: none; }
.bfa-strip input { flex: 1; max-width: 420px; }
.bfa-strip .bfa-q { font-weight: 600; }

.bfa-main { display: flex; flex: 1; min-height: 0; }
.bfa-nav { width: 236px; flex: none; display: flex; flex-direction: column; border-right: 1px solid var(--w-line); background: var(--w-side); }
.bfa-search { padding: 10px 10px 6px; position: relative; }
.bfa-search input { width: 100%; padding-left: 26px; }
.bfa-search svg { position: absolute; left: 18px; top: 16px; color: var(--w-mute); }
.bfa-nav-list { overflow: auto; padding: 2px 6px 10px; flex: 1; }
.bfa-nav-h { margin: 12px 8px 4px; font-size: 11px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--w-mute); }
.bfa-nav-i { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 30px; padding: 4px 8px; border: 0; border-radius: 5px; background: transparent; cursor: pointer; text-align: left; }
.bfa-nav-i:hover { background: var(--w-hover); }
.bfa-nav-i.bfa-cur { background: var(--w-acc-soft); color: var(--w-on); font-weight: 600; }
.bfa-nav-i.bfa-cur svg { color: var(--w-acc); }
.bfa-nav-i svg { color: var(--w-mute); }
.bfa-nav-i .bfa-nt { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bfa-nav-i.bfa-sub { padding-left: 30px; }
.bfa-nav-i.bfa-dim { opacity: .4; }
.bfa-badge { flex: none; min-width: 20px; padding: 1px 6px; border-radius: 9px; background: var(--w-line); color: var(--w-mute); font-size: 11px; font-weight: 600; text-align: center; }
.bfa-badge.bfa-has { background: var(--w-acc); color: var(--w-acc-fg); }
.bfa-badge.bfa-warn { background: var(--w-warn); color: #fff; }
.bfa-badge.bfa-hit { background: var(--w-sel); color: var(--w-fg); }

.bfa-pane { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.bfa-pane-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 12px 16px 10px; border-bottom: 1px solid var(--w-line); flex: none; }
.bfa-pane-head h3 { margin: 0; font-size: 15px; font-weight: 600; }
.bfa-pane-head p { margin: 2px 0 0; color: var(--w-mute); }
.bfa-pane-head .bfa-hd { flex: 1; min-width: 220px; }
.bfa-tools { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.bfa-tools .bfa-cnt { display: inline-flex; align-items: center; gap: 6px; color: var(--w-mute); }
.bfa-tools .bfa-cnt input { width: 70px; }
.bfa-pane-body { flex: 1; overflow: auto; padding: 6px 16px 16px; }
.bfa-pane-body.bfa-flush { padding: 0; overflow: hidden; display: flex; }
.bfa-empty { margin: 36px auto; max-width: 440px; text-align: center; color: var(--w-mute); }
.bfa-empty b { display: block; color: var(--w-fg); font-size: 13.5px; margin-bottom: 6px; }
.bfa-empty .bfa-tools { justify-content: center; margin-top: 14px; }
.bfa-info { margin: 10px 0 4px; padding: 8px 12px; border-radius: 6px; background: var(--w-soft); color: var(--w-mute); }
.bfa-info.bfa-warn-box { background: var(--w-warn-soft); color: var(--w-warn); }

.bfa-props { display: flex; flex-direction: column; }
.bfa-p { display: grid; grid-template-columns: minmax(180px, 36%) minmax(0, 1fr) 56px; align-items: center; gap: 10px; min-height: 36px; padding: 4px 6px 4px 10px;
  border-bottom: 1px solid var(--w-line); border-left: 3px solid transparent; }
.bfa-p:hover { background: var(--w-soft); }
.bfa-p.bfa-on { border-left-color: var(--w-acc); }
.bfa-p.bfa-on .bfa-t { color: var(--w-on); font-weight: 600; }
.bfa-k { min-width: 0; }
.bfa-k .bfa-t { display: block; overflow-wrap: anywhere; }
.bfa-k small { display: block; color: var(--w-mute); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bfa-k code, .bfa-p code { font: 11.5px Consolas, 'Cascadia Mono', monospace; overflow-wrap: anywhere; }
.bfa-v { min-width: 0; display: flex; align-items: center; gap: 6px; }
.bfa-v > input, .bfa-v > select { width: 100%; max-width: 440px; }
.bfa-x { display: flex; justify-content: flex-end; gap: 2px; }
.bfa-p:not(.bfa-on) .bfa-clr { visibility: hidden; }
.bfa-nest { margin: 0 0 6px 22px; border-left: 2px solid var(--w-acc-soft); padding-left: 6px; }
.bfa-nest-h { padding: 8px 10px 4px; color: var(--w-mute); font-weight: 600; }
.bfa-kind { display: inline-block; margin-top: 2px; padding: 0 6px; border-radius: 3px; background: var(--w-soft); color: var(--w-mute); font-size: 10.5px; }

.bfa-seg { display: inline-flex; border: 1px solid var(--w-input-line); border-radius: 5px; overflow: hidden; flex: none; }
.bfa-seg button { height: 24px; padding: 0 12px; border: 0; border-left: 1px solid var(--w-input-line); background: var(--w-input); cursor: pointer; }
.bfa-seg button:first-child { border-left: 0; }
.bfa-seg button:hover { background: var(--w-hover); }
.bfa-seg button.bfa-sel { background: var(--w-acc); color: var(--w-acc-fg); }
.bfa-seg button.bfa-sel[data-v=""] { background: var(--w-line); color: var(--w-fg); }

.bfa-tab { display: flex; flex: 1; min-width: 0; min-height: 0; }
.bfa-gridbox { flex: 1; min-width: 0; overflow: auto; }
.bfa-grid { border-collapse: separate; border-spacing: 0; font-size: 12px; }
.bfa-grid th, .bfa-grid td { border-right: 1px solid var(--w-line); border-bottom: 1px solid var(--w-line); padding: 0; white-space: nowrap; text-align: left; }
.bfa-grid th { position: sticky; top: 0; z-index: 2; background: var(--w-soft); font-weight: 600; padding: 6px 8px; max-width: 220px; overflow: hidden; text-overflow: ellipsis; }
.bfa-grid th small { display: block; font-weight: 400; color: var(--w-mute); font-size: 10.5px; }
.bfa-grid .bfa-n { position: sticky; left: 0; z-index: 1; width: 44px; min-width: 44px; padding: 0 8px; text-align: right; color: var(--w-mute); background: var(--w-bg); cursor: pointer; }
.bfa-grid th.bfa-n { z-index: 3; background: var(--w-soft); }
.bfa-grid td input, .bfa-grid td select { width: 150px; height: 28px; border: 0; border-radius: 0; background: transparent; padding: 0 8px; }
.bfa-grid td input:focus, .bfa-grid td select:focus { box-shadow: inset 0 0 0 2px var(--w-acc); }
.bfa-grid td select { width: 110px; }
.bfa-grid td input[type=number] { width: 110px; }
.bfa-grid tr.bfa-cur td { background: var(--w-sel); }
.bfa-grid tr.bfa-cur td.bfa-n { color: var(--w-fg); font-weight: 600; }
.bfa-grid tr:hover td.bfa-n { color: var(--w-fg); }
.bfa-card { width: 360px; flex: none; border-left: 1px solid var(--w-line); display: flex; flex-direction: column; background: var(--w-bg); }
.bfa-card-h { display: flex; align-items: center; gap: 4px; padding: 8px 8px 8px 14px; border-bottom: 1px solid var(--w-line); background: var(--w-soft); font-weight: 600; }
.bfa-card-b { flex: 1; overflow: auto; padding: 0 8px 12px; }
.bfa-card .bfa-p { grid-template-columns: minmax(110px, 42%) minmax(0, 1fr) 26px; gap: 8px; padding-left: 6px; }

.bfa-json { display: flex; flex-direction: column; gap: 8px; height: 100%; }
.bfa-json textarea { flex: 1; min-height: 240px; width: 100%; padding: 10px; resize: none; font: 12px/1.45 Consolas, 'Cascadia Mono', monospace; tab-size: 2; }
.bfa-json .bfa-err { color: var(--w-err); }

.bfa-switch { display: flex; align-items: flex-start; gap: 10px; padding: 10px 6px; border-bottom: 1px solid var(--w-line); cursor: pointer; }
.bfa-switch input { margin: 2px 0 0; width: 16px; height: 16px; flex: none; accent-color: var(--w-acc); }
.bfa-switch small { display: block; color: var(--w-mute); }
.bfa-h4 { margin: 18px 0 6px; font-size: 13px; font-weight: 600; }
.bfa-ptable { width: 100%; border-collapse: collapse; }
.bfa-ptable th { text-align: left; font-weight: 600; color: var(--w-mute); padding: 4px 6px; border-bottom: 1px solid var(--w-line); }
.bfa-ptable td { padding: 4px 6px; border-bottom: 1px solid var(--w-line); }
.bfa-ptable td input { width: 100%; }

.bfa-foot { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-top: 1px solid var(--w-line); background: var(--w-soft); flex: none; }
.bfa-note { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--w-mute); }
.bfa-note.bfa-bad { color: var(--w-err); }
.bfa-keys { color: var(--w-mute); font-size: 11px; margin-right: 6px; }
`;

const ICON = {
  db: '<svg viewBox="0 0 16 16"><ellipse cx="8" cy="3.8" rx="5" ry="1.9"/><path d="M3 3.8v8.4c0 1 2.2 1.9 5 1.9s5-.9 5-1.9V3.8M3 8c0 1 2.2 1.9 5 1.9S13 9 13 8"/></svg>',
  plus: '<svg viewBox="0 0 16 16"><path d="M8 3v10M3 8h10"/></svg>',
  copy: '<svg viewBox="0 0 16 16"><rect x="5.5" y="5.5" width="8" height="8" rx="1.2"/><path d="M10.5 3.5v-.3c0-.4-.3-.7-.7-.7H3.2c-.4 0-.7.3-.7.7v6.6c0 .4.3.7.7.7h.3"/></svg>',
  edit: '<svg viewBox="0 0 16 16"><path d="M10.5 2.8l2.7 2.7L6 12.7l-3.4.7.7-3.4z"/></svg>',
  trash: '<svg viewBox="0 0 16 16"><path d="M2.8 4.3h10.4M6.3 4.3V2.8h3.4v1.5M4.3 4.3l.6 8.9h6.2l.6-8.9"/></svg>',
  close: '<svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
  max: '<svg viewBox="0 0 16 16"><rect x="3" y="3" width="10" height="10" rx="1"/></svg>',
  sun: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="2.8"/><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1"/></svg>',
  moon: '<svg viewBox="0 0 16 16"><path d="M13 9.6A5.3 5.3 0 016.4 3a5.3 5.3 0 106.6 6.6z"/></svg>',
  restore: '<svg viewBox="0 0 16 16"><rect x="3" y="5.5" width="7.5" height="7.5" rx="1"/><path d="M5.5 5.5V3.8c0-.4.3-.8.8-.8h5.9c.4 0 .8.3.8.8v5.9c0 .4-.3.8-.8.8h-1.7"/></svg>',
  search: '<svg viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.3"/><path d="M10.2 10.2l3.3 3.3"/></svg>',
  rec: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="4.5" fill="currentColor" stroke="none"/></svg>',
  play: '<svg viewBox="0 0 16 16"><path d="M5 3.3v9.4l7.3-4.7z" fill="currentColor"/></svg>',
  form: '<svg viewBox="0 0 16 16"><rect x="2.5" y="2.5" width="11" height="11" rx="1.2"/><path d="M5 6h6M5 8.5h6M5 11h3.5"/></svg>',
  object: '<svg viewBox="0 0 16 16"><path d="M4 2.5h5.5l2.5 2.5v8.5H4z"/><path d="M9.5 2.5V5H12M6 8h4M6 10.5h4"/></svg>',
  table: '<svg viewBox="0 0 16 16"><rect x="2.5" y="3" width="11" height="10" rx="1"/><path d="M2.5 6.3h11M2.5 9.6h11M6.5 6.3V13"/></svg>',
  globe: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.5"/><path d="M2.5 8h11M8 2.5c1.6 1.6 2.3 3.4 2.3 5.5S9.6 11.9 8 13.5C6.4 11.9 5.7 10.1 5.7 8S6.4 4.1 8 2.5"/></svg>',
  window: '<svg viewBox="0 0 16 16"><rect x="2.5" y="3" width="11" height="10" rx="1"/><path d="M2.5 5.8h11"/></svg>',
  fn: '<svg viewBox="0 0 16 16"><path d="M5.5 13c1.6 0 1.7-1.2 2-3.5l.6-4.5C8.4 3 8.7 2.8 10.5 2.8M5.3 6.5h5"/></svg>',
  branch: '<svg viewBox="0 0 16 16"><circle cx="4.5" cy="4" r="1.5"/><circle cx="4.5" cy="12" r="1.5"/><circle cx="11.5" cy="6.5" r="1.5"/><path d="M4.5 5.5v5M11.5 8c0 2-2 2.5-5.5 3.3"/></svg>',
  shield: '<svg viewBox="0 0 16 16"><path d="M8 2.3l5 1.9v3.6c0 3-2.1 5.1-5 5.9-2.9-.8-5-2.9-5-5.9V4.2z"/></svg>',
  code: '<svg viewBox="0 0 16 16"><path d="M6 4.5L2.5 8 6 11.5M10 4.5L13.5 8 10 11.5"/></svg>',
  warn: '<svg viewBox="0 0 16 16"><path d="M8 2.5l6 10.5H2z"/><path d="M8 6.5v3M8 11.3v.2"/></svg>',
  up: '<svg viewBox="0 0 16 16"><path d="M4 10l4-4 4 4"/></svg>',
  down: '<svg viewBox="0 0 16 16"><path d="M4 6l4 4 4-4"/></svg>',
  right: '<svg viewBox="0 0 16 16"><path d="M6 4l4 4-4 4"/></svg>',
  left: '<svg viewBox="0 0 16 16"><path d="M10 4L6 8l4 4"/></svg>',
  card: '<svg viewBox="0 0 16 16"><rect x="2.5" y="3" width="11" height="10" rx="1"/><path d="M9 3v10M10.8 6h1M10.8 8.5h1"/></svg>',
  erase: '<svg viewBox="0 0 16 16"><path d="M6.2 12.8L2.7 9.3a1 1 0 010-1.4l5.6-5.6a1 1 0 011.4 0l3.6 3.6a1 1 0 010 1.4l-5.5 5.5zM6.2 12.8h7.3M5 6l5 5"/></svg>',
};

const htmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const KIND_TITLE = { bool: 'Булево', num: 'Число', str: 'Строка', date: 'Дата', enum: 'Перечисление', ref: 'Ссылка', other: 'Значение', record: 'Запись' };

// A window to edit data sets: named sets; the form's data by its metadata (the
// object's attributes and tabular sections, the referenced objects' attributes
// one level deep, the form's attributes); full rights; the conditions the code
// depends on (true / false / not set) and the raw JSON for the rest. Each kind
// of data is a section of its own; a tabular section is a grid with a card of
// its current row for wide tables.
//   store: { load() -> Promise<{ active, sets }>, save(state) -> Promise }
//   schema: formDataSchema() result or a promise of it (optional)
//   onApply(set) is called with the active set (or null) after Apply.
//   calls (optional): calls of the form's code with an unknown result ([{ text, count }]);
//   the set's calls give them a value.
//   forms (optional): names of the forms the code opens; the set's forms give their results.
//   scenario (optional): { current() -> actions entered in the form }: the set keeps a
//   scenario (its `scenario` section); «Повторить сценарий» applies the set with
//   onApply(set, { replay: actions }).
//   fromForm() (optional): the data the interactive form holds now: { data: path -> value,
//   objects } — the set the form was opened with, what the user entered and the
//   handlers assigned; a button replaces the active set's data and objects with it.
//   fromBase(how) (optional): a new set from the infobase (see collectFormData); how.source is
//   'auto', 'pg' or 'com'; it answers { set, notes, label, via } (via: what read it).
export function openMockPanel({ document: doc, dependsOn, store, onApply, schema, fromForm, fromBase, calls: unknownCalls, forms: openedForms, scenario }) {
  const win = doc.defaultView;
  let st = doc.getElementById('bfa-panel-style');
  if (!st) {
    st = doc.createElement('style');
    st.id = 'bfa-panel-style';
    (doc.head || doc.documentElement).appendChild(st);
  }
  st.textContent = PANEL_STYLE;
  doc.querySelectorAll('.bfa-panel, .bfa-win').forEach((x) => (x.__bfaClose ? x.__bfaClose() : x.remove()));
  const panel = doc.createElement('div');
  panel.className = 'bfa-win';
  panel.tabIndex = -1;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Данные для анализа кода');
  panel.innerHTML = '<div class="bfa-title"><span class="bfa-logo">' + ICON.db + '</span><b>Данные для анализа кода</b><span class="bfa-state"></span><span class="bfa-sp"></span>'
    + '<button type="button" class="bfa-ib bfa-theme"></button>'
    + '<button type="button" class="bfa-ib bfa-maxb" title="Развернуть">' + ICON.max + '</button>'
    + '<button type="button" class="bfa-ib bfa-close" title="Закрыть без сохранения (Esc)">' + ICON.close + '</button></div>'
    + '<div class="bfa-bar"><span class="bfa-lbl">Набор</span><select class="bfa-set" title="Набор данных"></select>'
    + '<span class="bfa-grp"><button type="button" class="bfa-b bfa-new" title="Новый пустой набор">' + ICON.plus + 'Новый</button>'
    + '<button type="button" class="bfa-b bfa-copy" title="Копия текущего набора">' + ICON.copy + 'Копия</button>'
    + '<button type="button" class="bfa-b bfa-ren" title="Переименовать набор">' + ICON.edit + '</button>'
    + '<button type="button" class="bfa-b bfa-danger bfa-del" title="Удалить набор">' + ICON.trash + '</button></span>'
    + '<span class="bfa-sp"></span>'
    + '<span class="bfa-grp bfa-scn"><button type="button" class="bfa-b bfa-scn-save" title="Запомнить в наборе действия, введённые в форме">' + ICON.rec + 'Записать сценарий</button>'
    + '<button type="button" class="bfa-b bfa-scn-play" title="Применить набор и повторить его сценарий в форме">' + ICON.play + 'Повторить</button></span>'
    + '<span class="bfa-sep"></span>'
    + '<button type="button" class="bfa-b bfa-from-form" title="Заменить данные набора тем, что сейчас в форме: данные, с которыми она открыта, введённое и присвоенное обработчиками">' + ICON.form + 'Из формы</button>'
    + '<button type="button" class="bfa-b bfa-from-base" title="Новый набор из информационной базы: константы, функциональные опции, параметры сеанса, объект и связанные объекты, которые читает код формы. Роли не читаются">' + ICON.db + 'Из базы…</button></div>'
    + '<div class="bfa-strip bfa-db" hidden>' + ICON.db + '<span>Объект из базы</span>'
    + '<input class="bfa-db-number" placeholder="Номер документа (с датой: 00-000326 от 23.09.2026), код элемента или UUID; если не указано, новый объект">'
    + '<select class="bfa-db-source" title="Откуда читать. PostgreSQL — прямо из базы данных, без 1С и за секунды, но без параметров сеанса, функций базы и заполнения нового объекта. 1С — через COM-соединение: всё, но первое подключение до минуты">'
    + '<option value="auto">Авто</option><option value="pg">PostgreSQL</option><option value="com">1С (COM)</option></select>'
    + '<button type="button" class="bfa-b bfa-primary bfa-db-load">Загрузить</button><button type="button" class="bfa-b bfa-db-latest" title="Последний документ или первый элемент">Последний</button>'
    + '<span class="bfa-sp"></span><button type="button" class="bfa-ib bfa-db-cancel" title="Скрыть">' + ICON.close + '</button></div>'
    + '<div class="bfa-strip bfa-ask" hidden><span class="bfa-q"></span><input class="bfa-ask-in"><span class="bfa-sp"></span>'
    + '<button type="button" class="bfa-b bfa-primary bfa-ask-ok">OK</button><button type="button" class="bfa-b bfa-ask-no">Отмена</button></div>'
    + '<div class="bfa-main"><nav class="bfa-nav"><div class="bfa-search">' + ICON.search + '<input type="search" class="bfa-filter" placeholder="Поиск по всем разделам"></div>'
    + '<div class="bfa-nav-list"></div></nav>'
    + '<section class="bfa-pane"><div class="bfa-pane-head"><div class="bfa-hd"><h3></h3><p></p></div><div class="bfa-tools"></div></div><div class="bfa-pane-body"></div></section></div>'
    + '<div class="bfa-foot"><span class="bfa-note"></span><span class="bfa-sp"></span><span class="bfa-keys">Ctrl+Enter — применить</span>'
    + '<button type="button" class="bfa-b bfa-off" title="Анализировать форму без набора данных">Без данных</button>'
    + '<button type="button" class="bfa-b bfa-cancel">Отмена</button>'
    + '<button type="button" class="bfa-b bfa-primary bfa-apply">Применить</button></div>';
  doc.body.appendChild(panel);
  const $ = (sel) => panel.querySelector(sel);

  // ---- the window: position, size, maximize; kept between openings ----
  const GEOM = 'bfa-mock-window-v1';
  const readGeom = () => { try { return JSON.parse(win.localStorage.getItem(GEOM) || 'null'); } catch (e) { return null; } };
  const saveGeom = () => {
    try {
      const r = panel.getBoundingClientRect();
      win.localStorage.setItem(GEOM, JSON.stringify(panel.classList.contains('bfa-max') ? { ...(readGeom() || {}), max: true } : { x: r.left, y: r.top, w: r.width, h: r.height, max: false }));
    } catch (e) { /* no storage */ }
  };
  const place = () => {
    const vw = win.innerWidth;
    const vh = win.innerHeight;
    const g = readGeom() || {};
    const w = Math.min(g.w || 1120, vw - 16);
    const h = Math.min(g.h || 720, vh - 16);
    const x = g.x != null ? Math.min(Math.max(0, g.x), vw - Math.min(w, 200)) : (vw - w) / 2;
    const y = g.y != null ? Math.min(Math.max(0, g.y), vh - 60) : Math.max(8, (vh - h) / 2);
    Object.assign(panel.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
    setMax(!!g.max);
  };
  function setMax(on) {
    panel.classList.toggle('bfa-max', on);
    $('.bfa-maxb').innerHTML = on ? ICON.restore : ICON.max;
    $('.bfa-maxb').title = on ? 'Восстановить' : 'Развернуть';
  }
  // The window's own theme: light unless the user picked dark here; the host's theme does not change it.
  const THEME = 'bfa-mock-theme';
  const setTheme = (dark) => {
    panel.classList.toggle('bfa-dark', dark);
    $('.bfa-theme').innerHTML = dark ? ICON.sun : ICON.moon;
    $('.bfa-theme').title = dark ? 'Светлая тема' : 'Тёмная тема';
  };
  try { setTheme(win.localStorage.getItem(THEME) === 'dark'); } catch (e) { setTheme(false); }
  $('.bfa-theme').onclick = () => {
    const dark = !panel.classList.contains('bfa-dark');
    setTheme(dark);
    try { win.localStorage.setItem(THEME, dark ? 'dark' : 'light'); } catch (e) { /* no storage */ }
  };
  $('.bfa-maxb').onclick = () => { setMax(!panel.classList.contains('bfa-max')); saveGeom(); };
  $('.bfa-title').ondblclick = (e) => { if (!e.target.closest('button')) $('.bfa-maxb').onclick(); };
  $('.bfa-title').onpointerdown = (e) => {
    if (e.button !== 0 || e.target.closest('button') || panel.classList.contains('bfa-max')) return;
    const r = panel.getBoundingClientRect();
    const dx = e.clientX - r.left;
    const dy = e.clientY - r.top;
    const move = (m) => {
      panel.style.left = Math.min(Math.max(-r.width + 120, m.clientX - dx), win.innerWidth - 120) + 'px';
      panel.style.top = Math.min(Math.max(0, m.clientY - dy), win.innerHeight - 40) + 'px';
    };
    const up = () => { doc.removeEventListener('pointermove', move); doc.removeEventListener('pointerup', up); saveGeom(); };
    doc.addEventListener('pointermove', move);
    doc.addEventListener('pointerup', up);
    e.preventDefault();
  };
  place();
  if (win.ResizeObserver) {
    let timer = 0;
    new win.ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(() => { if (panel.isConnected) saveGeom(); }, 300); }).observe(panel);
  }

  // ---- state ----
  let state = { active: 'Основной', sets: { 'Основной': {} } };
  // The user changed something in the window (a field, a row, a set).
  let touched = false;
  panel.addEventListener('input', () => { touched = true; }, true);
  panel.addEventListener('change', () => { touched = true; }, true);
  let work = {};
  let meta;
  let section = 'object';
  let query = '';
  let jsonDraft = null;
  let cardOn = true;
  const expanded = new Set();
  const cursor = {};
  const clone = (x) => JSON.parse(JSON.stringify(x || {}));
  const current = () => state.sets[state.active] || (state.sets[state.active] = {});
  const data = () => (work.data || (work.data = {}));
  const objects = () => (work.objects || (work.objects = {}));
  const refKey = (ref, name) => ref.collection + '.' + ref.name + '.' + name;
  const refName = (ref, key) => (typeof key === 'string' && key.startsWith(ref.collection + '.' + ref.name + '.') ? key.slice(ref.collection.length + ref.name.length + 2) : null);
  const setValue = (bag, key, value) => { if (value === undefined) delete bag[key]; else bag[key] = value; };
  const has = (bag, key) => !!bag && bag[key] !== undefined;
  const note = (text, bad) => { const n = $('.bfa-note'); n.textContent = text || ''; n.title = text || ''; n.classList.toggle('bfa-bad', !!bad); };
  const renderSets = () => {
    $('.bfa-set').innerHTML = Object.keys(state.sets).map((n) => '<option' + (n === state.active ? ' selected' : '') + '>' + htmlEsc(n) + '</option>').join('');
  };

  // An inline question in place of prompt()/confirm(): text (initial given) or yes/no.
  let answer = null;
  const ask = (question, initial) => new Promise((resolve) => {
    if (answer) answer(null);
    const bar = $('.bfa-ask');
    const input = $('.bfa-ask-in');
    $('.bfa-q').textContent = question;
    input.hidden = initial == null;
    input.value = initial == null ? '' : initial;
    bar.hidden = false;
    answer = (v) => { answer = null; bar.hidden = true; resolve(v); };
    (initial == null ? $('.bfa-ask-ok') : input).focus();
    if (initial != null) input.select();
  });
  $('.bfa-ask-ok').onclick = () => answer && answer($('.bfa-ask-in').hidden ? true : $('.bfa-ask-in').value.trim() || null);
  $('.bfa-ask-no').onclick = () => answer && answer(null);
  $('.bfa-ask-in').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('.bfa-ask-ok').onclick(); } };

  // ---- controls: a value of a field ----
  const fieldsById = new Map();
  let nextId = 0;
  const bind = (entry) => { const id = String(nextId++); fieldsById.set(id, entry); return id; };
  function control(f, value, id, compact) {
    // A value the form's code computed and the analysis could not: shown as is, kept until edited.
    if (value === UNKNOWN_VALUE) return '<input data-id="' + id + '" value="' + htmlEsc(value) + '" title="Значение вычислил код формы, анализ его не знает. Очистите или задайте значение.">';
    const sel = (opts) => '<select data-id="' + id + '">' + opts.map(([v, t]) => '<option value="' + htmlEsc(v) + '"' + (v === value || String(v) === String(value) && value !== undefined ? ' selected' : '') + '>' + htmlEsc(t) + '</option>').join('') + '</select>';
    if (f.kind === 'bool') {
      if (compact) return sel([['', '—'], ['true', 'Да'], ['false', 'Нет']]);
      return seg(id, value === true ? 'true' : value === false ? 'false' : '', [['', 'не задано'], ['true', 'Да'], ['false', 'Нет']]);
    }
    if (f.kind === 'enum') return sel([['', compact ? '—' : 'не задано'], ['<пусто>', '‹пусто›'], ...(f.enum || []).map((e) => [e.value, e.text])]);
    if (f.kind === 'ref') {
      const name = value === '<пусто>' || value === '<заполнено>' ? value : refName(f.ref, value) || (value ? String(value) : '');
      const listId = 'bfa-ref-' + id;
      // Suggestions: the objects the set describes, then the predefined items of the dump.
      const known = Object.keys(objects()).map((k) => refName(f.ref, k)).filter(Boolean);
      const predefined = (f.ref.predefined || []).filter((p) => !known.includes(p.name));
      return '<input data-id="' + id + '" list="' + listId + '" value="' + htmlEsc(name) + '" placeholder="' + (compact ? '' : predefined.length ? 'предопределённый или имя объекта' : 'имя объекта, ‹пусто›, ‹заполнено›') + '">'
        + '<datalist id="' + listId + '"><option value="<пусто>"><option value="<заполнено>">' + known.map((k) => '<option value="' + htmlEsc(k) + '">').join('')
        + predefined.map((p) => '<option value="' + htmlEsc(p.name) + '" label="' + htmlEsc(p.text + ' (предопределённый)') + '">').join('') + '</datalist>';
    }
    if (f.kind === 'num') return '<input data-id="' + id + '" type="number" step="any" value="' + (typeof value === 'number' ? value : '') + '"' + (compact ? '' : ' placeholder="не задано"') + '>';
    return '<input data-id="' + id + '" value="' + htmlEsc(value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)) + '"'
      + (f.kind === 'date' ? ' placeholder="дд.мм.гггг"' : compact ? '' : ' placeholder="не задано"') + '>';
  }
  function seg(id, value, opts) {
    return '<span class="bfa-seg" data-seg="' + id + '">' + opts.map(([v, t]) => '<button type="button" data-v="' + htmlEsc(v) + '"' + (v === value ? ' class="bfa-sel"' : '') + '>' + htmlEsc(t) + '</button>').join('') + '</span>';
  }
  function readControl(f, t) {
    if (t === '') return undefined;
    if (t === UNKNOWN_VALUE) return t;
    if (f.kind === 'bool') return t === 'true';
    if (f.kind === 'num') return Number(t);
    if (f.kind === 'ref') return t === '<пусто>' || t === '<заполнено>' ? t : refKey(f.ref, t.trim());
    return t;
  }
  const matches = (text) => !query || String(text).toLowerCase().includes(query);
  const kindChip = (f) => '<span class="bfa-kind">' + htmlEsc(f.kind === 'ref' ? 'Ссылка · ' + f.ref.title : KIND_TITLE[f.kind] || f.kind) + '</span>';
  // A property row: the field's title, its control, clear and expand buttons.
  function prop(f, bag, key, depth, where) {
    const value = bag[key];
    const id = bind({ f, bag: () => bag, key, where });
    const title = f.synonym || f.name;
    const objKey = f.kind === 'ref' && typeof value === 'string' && refName(f.ref, value) ? value : null;
    const canOpen = f.kind === 'ref' && depth === 0 && f.ref.attributes.length;
    let html = '<div class="bfa-p' + (value !== undefined ? ' bfa-on' : '') + '" data-row="' + id + '"><div class="bfa-k" title="' + htmlEsc(f.path || f.name) + '"><span class="bfa-t">' + htmlEsc(title) + '</span>'
      + (f.synonym && f.synonym !== f.name ? '<small>' + htmlEsc(f.name) + '</small>' : '') + (where === 'card' ? '' : kindChip(f)) + '</div>'
      + '<div class="bfa-v">' + control(f, value, id, false) + '</div><div class="bfa-x">'
      + (canOpen ? '<button type="button" class="bfa-ib" data-act="open" data-ref="' + id + '"' + (objKey ? '' : ' disabled') + ' title="' + htmlEsc(objKey ? 'Реквизиты объекта «' + refName(f.ref, objKey) + '»' : 'Укажите объект, чтобы задать его реквизиты') + '">' + (objKey && expanded.has(objKey) ? ICON.down : ICON.right) + '</button>' : '')
      + '<button type="button" class="bfa-ib bfa-clr" data-act="clear" data-ref="' + id + '" title="Не задавать">' + ICON.erase + '</button></div></div>';
    if (objKey && canOpen && expanded.has(objKey)) {
      const obj = objects()[objKey] || (objects()[objKey] = {});
      html += '<div class="bfa-nest"><div class="bfa-nest-h">' + htmlEsc(f.ref.title + ' «' + refName(f.ref, objKey) + '»') + '</div>' + f.ref.attributes.map((a) => prop(a, obj, a.name, 1, where)).join('') + '</div>';
    }
    return html;
  }
  const propList = (fields, bag) => {
    const shown = fields.filter((f) => matches((f.synonym || '') + ' ' + f.name));
    return shown.length ? '<div class="bfa-props">' + shown.map((f) => prop(f, bag, f.path, 0)).join('') + '</div>' : noMatch();
  };
  const noMatch = () => '<div class="bfa-empty"><b>Ничего не найдено</b>По запросу «' + htmlEsc(query) + '» в этом разделе нет полей.</div>';

  // Data of the set the metadata no longer has: object and form attributes,
  // attributes of referenced objects ([{ where, key, drop() }]).
  function staleData() {
    if (!meta) return [];
    const out = [];
    const d = work.data || {};
    const fields = [...(meta.object ? meta.object.attributes : []), ...meta.form];
    const known = new Set([...fields.map((f) => f.path.toLowerCase()), ...(meta.object ? meta.object.tabular.map((t) => t.path.toLowerCase()) : []),
      ...(meta.external || []).map((f) => f.path.toLowerCase())]);
    for (const k of Object.keys(d)) {
      const own = /^объект\./i.test(k);
      const formAttr = !k.includes('.');
      if ((own || formAttr) && !known.has(k.toLowerCase())) out.push({ where: own ? 'реквизит объекта' : 'реквизит формы', key: k, drop: () => { delete d[k]; } });
    }
    const refs = [...fields, ...(meta.external || [])].filter((f) => f.kind === 'ref' && f.ref.attributes.length);
    for (const [key, obj] of Object.entries(work.objects || {})) {
      const f = refs.find((x) => refName(x.ref, key));
      if (!f) continue;
      const names = new Set(f.ref.attributes.map((a) => a.name.toLowerCase()));
      for (const a of Object.keys(obj || {})) if (!names.has(a.toLowerCase())) out.push({ where: f.ref.title + ' «' + refName(f.ref, key) + '»', key: a, drop: () => { delete obj[a]; } });
    }
    return out;
  }

  // ---- sections ----
  const callRows = () => {
    const listed = (unknownCalls || []).filter((c) => c && c.text);
    return [...Object.keys(work.calls || {}).filter((k) => !listed.some((c) => c.text === k)).map((text) => ({ text })), ...listed];
  };
  const formNames = () => [...new Set([...(openedForms || []), ...Object.keys(work.forms || {})])];
  const condRows = () => {
    const conds = work.conditions || {};
    const listed = new Set((dependsOn || []).map((d) => d.text));
    return [...Object.keys(conds).filter((k) => !listed.has(k)).map((text) => ({ text, effects: null })), ...(dependsOn || []).slice(0, 200)];
  };
  const countSet = (fields, bag) => fields.filter((f) => has(bag, f.path)).length;
  // Each section: id, nav title and icon, group, counters, search keys, render().
  function sections() {
    const out = [];
    const d = work.data || {};
    if (meta && meta.object) {
      out.push({ id: 'object', icon: ICON.object, title: 'Реквизиты объекта', head: 'Реквизиты объекта «' + meta.object.title + '»',
        hint: 'Значения, с которыми форма открывает объект. Не заданное код видит пустым или выясняет по условию.',
        badge: () => [countSet(meta.object.attributes, d), meta.object.attributes.length], keys: meta.object.attributes.map((f) => (f.synonym || '') + ' ' + f.name),
        render: () => ({ body: propList(meta.object.attributes, data()) }) });
      for (const t of meta.object.tabular) {
        out.push({ id: 'tab:' + t.path, group: 'Табличные части', icon: ICON.table, title: t.synonym || t.name, head: 'Табличная часть «' + (t.synonym || t.name) + '»', tab: t,
          hint: t.attributes.length + ' колон. — поиск слева оставляет в таблице только подходящие колонки.',
          badge: () => (Array.isArray(d[t.path]) ? [d[t.path].length] : null), keys: [t.synonym + ' ' + t.name, ...t.attributes.map((c) => (c.synonym || '') + ' ' + c.name)],
          render: () => renderTab(t) });
      }
    }
    if (meta && meta.form.length) {
      out.push({ id: 'form', icon: ICON.form, title: 'Реквизиты формы', group: 'Форма', hint: 'Собственные реквизиты формы, кроме основного.',
        badge: () => [countSet(meta.form, d), meta.form.length], keys: meta.form.map((f) => (f.synonym || '') + ' ' + f.name), render: () => ({ body: propList(meta.form, data()) }) });
    }
    if (meta && meta.external && meta.external.length) {
      out.push({ id: 'external', icon: ICON.globe, title: 'Данные вне объекта', group: 'Форма', head: 'Данные вне объекта, которые читает код',
        hint: 'Константы, параметры сеанса, регистры сведений и данные сеанса.',
        badge: () => [meta.external.filter((f) => has(d, f.path)).length, meta.external.length], keys: meta.external.map((f) => (f.synonym || '') + ' ' + f.name), render: renderExternal });
    }
    const names = formNames();
    if (names.length) {
      out.push({ id: 'forms', icon: ICON.window, title: 'Открываемые формы', group: 'Код', head: 'Формы, которые открывает код',
        hint: 'Результат выбора или закрытия формы. Не задано — продолжение после закрытия не выполняется.',
        badge: () => [names.filter((n) => has(work.forms, n)).length, names.length], keys: names, render: renderForms });
    }
    const calls = callRows();
    if (calls.length) {
      out.push({ id: 'calls', icon: ICON.fn, title: 'Вызовы', group: 'Код', head: 'Вызовы с неизвестным результатом',
        hint: 'Запросы и функции, которые анализ не вычисляет. Значение: Истина, Ложь, число или текст.',
        badge: () => [calls.filter((c) => has(work.calls, c.text)).length, calls.length], keys: calls.map((c) => c.text), render: renderCalls });
    }
    const conds = condRows();
    out.push({ id: 'conds', icon: ICON.branch, title: 'Условия', group: 'Код', head: 'Условия, от которых зависит код',
      hint: 'Неизвестные анализу условия. Заданное значение выбирает ветку кода.',
      badge: () => [conds.filter((c) => has(work.conditions, c.text)).length, conds.length], keys: conds.map((c) => c.text), render: renderConds });
    out.push({ id: 'rights', icon: ICON.shield, title: 'Права и БСП', group: 'Окружение', hint: 'Права пользователя, запрет изменения и дополнительные реквизиты БСП.',
      badge: () => { const n = (work.fullRights === false ? 1 : 0) + (work.changeProhibited ? 1 : 0) + (Array.isArray(work.properties) ? work.properties.length : 0); return n ? [n] : null; },
      keys: ['полные права роли', 'период закрыт дата запрета изменения', 'дополнительные реквизиты', ...(work.properties || []).map((p) => (p.name || '') + ' ' + (p.title || ''))], render: renderRights });
    out.push({ id: 'json', icon: ICON.code, title: 'JSON набора', group: 'Окружение', hint: 'Набор целиком: функциональные опции (options), роли (roles), объекты (objects) и всё остальное.',
      badge: () => null, keys: [], render: renderJson });
    const stale = staleData();
    if (stale.length) {
      out.unshift({ id: 'stale', icon: ICON.warn, title: 'Нет в метаданных', warn: true, hint: 'Значения набора, которых больше нет в метаданных формы.',
        badge: () => [stale.length], keys: stale.map((x) => x.key + ' ' + x.where), render: () => renderStale(stale) });
    }
    return out;
  }

  let secs = [];
  function renderNav() {
    const hits = (s) => s.keys.filter((k) => matches(k)).length;
    let group = null;
    $('.bfa-nav-list').innerHTML = meta === undefined ? '<div class="bfa-info">Читаем метаданные формы…</div>' : secs.map((s) => {
      let html = '';
      if ((s.group || null) !== group) { group = s.group || null; if (group) html += '<div class="bfa-nav-h">' + htmlEsc(group) + '</div>'; }
      const b = s.badge();
      const n = query ? hits(s) : 0;
      const badge = query ? (n ? '<span class="bfa-badge bfa-hit">' + n + '</span>' : '')
        : s.warn ? '<span class="bfa-badge bfa-warn">' + b[0] + '</span>'
        : b ? '<span class="bfa-badge' + (b[0] ? ' bfa-has' : '') + '">' + (b.length > 1 ? b[0] + '/' + b[1] : b[0]) + '</span>' : '';
      return html + '<button type="button" class="bfa-nav-i' + (s.id === section ? ' bfa-cur' : '') + (query && !n && s.keys.length ? ' bfa-dim' : '') + '" data-sec="' + htmlEsc(s.id) + '" title="' + htmlEsc(s.head || s.title) + '">'
        + s.icon + '<span class="bfa-nt">' + htmlEsc(s.title) + '</span>' + badge + '</button>';
    }).join('');
    const total = Object.keys(work.data || {}).length + Object.keys(work.conditions || {}).length + Object.keys(work.calls || {}).length + Object.keys(work.forms || {}).length;
    $('.bfa-state').textContent = '— ' + state.active + (total ? ' · задано ' + total : '');
  }
  const updateNav = () => { secs = sections(); renderNav(); };
  function renderPane() {
    fieldsById.clear();
    secs = sections();
    if (meta !== undefined && !secs.some((s) => s.id === section)) section = secs[0].id;
    renderNav();
    const s = secs.find((x) => x.id === section);
    const body = $('.bfa-pane-body');
    if (!s) { $('.bfa-pane-head h3').textContent = 'Данные формы'; $('.bfa-pane-head p').textContent = ''; $('.bfa-tools').innerHTML = ''; body.innerHTML = '<div class="bfa-empty"><b>Читаем метаданные формы…</b></div>'; return; }
    $('.bfa-pane-head h3').textContent = s.head || s.title;
    $('.bfa-pane-head p').textContent = s.hint || '';
    const out = s.render();
    $('.bfa-tools').innerHTML = out.tools || '';
    body.classList.toggle('bfa-flush', !!out.flush);
    body.innerHTML = out.body;
    if (meta === null && (section === 'conds')) body.insertAdjacentHTML('afterbegin', '<div class="bfa-info">Метаданные формы не найдены: данные объекта задаются в разделе «JSON набора».</div>');
  }
  const goTo = (id) => { section = id; renderPane(); $('.bfa-pane-body').scrollTop = 0; };

  function renderExternal() {
    const d = data();
    const rows = meta.external.filter((f) => matches((f.synonym || '') + ' ' + f.name) || (f.fields || []).some((x) => matches(x.name)));
    if (!rows.length) return { body: noMatch() };
    return { body: '<div class="bfa-props">' + rows.map((f) => {
      if (f.kind !== 'record') return prop(f, d, f.path, 0);
      const rec = d[f.path] && typeof d[f.path] === 'object' && !Array.isArray(d[f.path]) ? d[f.path] : null;
      const id = bind({ record: f });
      return '<div class="bfa-p' + (rec ? ' bfa-on' : '') + '"><div class="bfa-k" title="' + htmlEsc(f.path) + '"><span class="bfa-t">' + htmlEsc(f.synonym) + '</span>' + kindChip(f) + '</div>'
        + '<div class="bfa-v">' + seg(id, rec ? '1' : '', [['', 'не задана'], ['1', 'Задать запись']]) + '</div><div class="bfa-x"></div></div>'
        + (rec ? '<div class="bfa-nest">' + f.fields.map((x) => prop(x, rec, x.name, 1)).join('') + '</div>' : '');
    }).join('') + '</div>' };
  }
  const textValue = (v) => (v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v));
  function renderForms() {
    const names = formNames().filter(matches);
    if (!names.length) return { body: noMatch() };
    return { body: '<div class="bfa-props">' + names.map((name) => {
      const id = bind({ form: name });
      const v = (work.forms || {})[name];
      return '<div class="bfa-p' + (v !== undefined ? ' bfa-on' : '') + '"><div class="bfa-k"><code>' + htmlEsc(name) + '</code></div>'
        + '<div class="bfa-v"><input data-id="' + id + '" value="' + htmlEsc(textValue(v)) + '" placeholder="не задано: продолжение не выполняется"></div>'
        + '<div class="bfa-x"><button type="button" class="bfa-ib bfa-clr" data-act="clear" data-ref="' + id + '" title="Не задавать">' + ICON.erase + '</button></div></div>';
    }).join('') + '</div>' };
  }
  function renderCalls() {
    const rows = callRows().filter((c) => matches(c.text));
    if (!rows.length) return { body: noMatch() };
    return { body: '<div class="bfa-props">' + rows.map((c) => {
      const id = bind({ call: c.text });
      const v = (work.calls || {})[c.text];
      return '<div class="bfa-p' + (v !== undefined ? ' bfa-on' : '') + '"><div class="bfa-k" title="' + htmlEsc(c.text) + '"><code>' + htmlEsc(c.text) + '</code>' + (c.count > 1 ? '<small>вызовов: ' + c.count + '</small>' : '') + '</div>'
        + '<div class="bfa-v"><input data-id="' + id + '" value="' + htmlEsc(textValue(v)) + '" placeholder="Истина, Ложь, число, текст"></div>'
        + '<div class="bfa-x"><button type="button" class="bfa-ib bfa-clr" data-act="clear" data-ref="' + id + '" title="Не задавать">' + ICON.erase + '</button></div></div>';
    }).join('') + '</div>' };
  }
  function renderConds() {
    const all = condRows();
    if (!all.length) return { body: '<div class="bfa-empty"><b>Условий нет</b>Код формы не зависит от неизвестных условий.</div>' };
    const rows = all.filter((c) => matches(c.text));
    const conds = work.conditions || {};
    const set = all.filter((c) => has(conds, c.text)).length;
    return {
      tools: '<button type="button" class="bfa-b" data-act="conds-all" data-v="true">Все — Истина</button><button type="button" class="bfa-b" data-act="conds-all" data-v="false">Все — Ложь</button>'
        + '<button type="button" class="bfa-b bfa-quiet" data-act="conds-all" data-v=""' + (set ? '' : ' disabled') + '>' + ICON.erase + 'Сбросить</button>',
      body: rows.length ? '<div class="bfa-props">' + rows.map((c) => {
        const id = bind({ cond: c.text });
        const v = conds[c.text];
        return '<div class="bfa-p' + (v !== undefined ? ' bfa-on' : '') + '"><div class="bfa-k" title="' + htmlEsc(c.text) + '"><code>' + htmlEsc(c.text) + '</code>'
          + '<small>' + (c.effects == null ? 'задано в наборе' : 'влияет на ' + c.effects + ' эф.') + '</small></div>'
          + '<div class="bfa-v">' + seg(id, v === true ? 'true' : v === false ? 'false' : '', [['', 'не задано'], ['true', 'Истина'], ['false', 'Ложь']]) + '</div><div class="bfa-x"></div></div>';
      }).join('') + '</div>' : noMatch(),
    };
  }
  const PROP_TYPES = ['Строка', 'Число', 'Булево', 'Дата'];
  function renderRights() {
    const list = Array.isArray(work.properties) ? work.properties : [];
    return { body: '<label class="bfa-switch"><input type="checkbox" data-flag="fullRights"' + (work.fullRights !== false ? ' checked' : '') + '><span><b>Полные права</b>'
      + '<small>ПравоДоступа() и РольДоступна() для ролей, не заданных явно в разделе «JSON набора» (roles), возвращают Истина.</small></span></label>'
      + '<label class="bfa-switch"><input type="checkbox" data-flag="changeProhibited"' + (work.changeProhibited === true ? ' checked' : '') + '><span><b>Период закрыт</b>'
      + '<small>Дата запрета изменения (БСП) делает форму только для просмотра.</small></span></label>'
      + '<div class="bfa-h4">Дополнительные реквизиты объекта (БСП)</div>'
      + (list.length ? '<table class="bfa-ptable"><tr><th>Имя</th><th>Заголовок</th><th style="width:150px">Тип</th><th style="width:34px"></th></tr>' + list.map((p, i) => '<tr>'
        + '<td><input data-prop="' + i + '" data-key="name" value="' + htmlEsc(p.name || '') + '" placeholder="имя"></td>'
        + '<td><input data-prop="' + i + '" data-key="title" value="' + htmlEsc(p.title || '') + '" placeholder="заголовок"></td>'
        + '<td><input data-prop="' + i + '" data-key="type" list="bfa-prop-types" value="' + htmlEsc(p.type || 'Строка') + '"></td>'
        + '<td><button type="button" class="bfa-ib" data-act="prop-del" data-i="' + i + '" title="Убрать">' + ICON.trash + '</button></td></tr>').join('') + '</table>'
        : '<div class="bfa-info">Дополнительных реквизитов нет.</div>')
      + '<datalist id="bfa-prop-types">' + PROP_TYPES.map((t) => '<option value="' + t + '">').join('') + '</datalist>'
      + '<div class="bfa-tools" style="margin-top:8px"><button type="button" class="bfa-b" data-act="prop-add">' + ICON.plus + 'Реквизит</button></div>' };
  }
  const jsonText = () => {
    const rest = clone(work);
    delete rest.conditions; delete rest.fullRights;
    return JSON.stringify(rest, null, 2);
  };
  function renderJson() {
    return {
      tools: '<button type="button" class="bfa-b" data-act="json-format" title="Разобрать и переформатировать">Форматировать</button>',
      body: '<div class="bfa-json"><textarea class="bfa-json-text" spellcheck="false">' + htmlEsc(jsonDraft != null ? jsonDraft : jsonText()) + '</textarea>'
        + '<div class="bfa-err"></div><div class="bfa-info">Условия и полные права задаются в своих разделах и здесь не показываются.</div></div>',
    };
  }
  function renderStale(stale) {
    return {
      tools: '<button type="button" class="bfa-b" data-act="stale-all">' + ICON.trash + 'Убрать все</button>',
      body: '<div class="bfa-props">' + stale.map((x, i) => '<div class="bfa-p"><div class="bfa-k"><span class="bfa-t">' + htmlEsc(x.key) + '</span><small>' + htmlEsc(x.where) + '</small></div><div class="bfa-v"></div>'
        + '<div class="bfa-x"><button type="button" class="bfa-ib" data-act="stale" data-i="' + i + '" title="Убрать из набора">' + ICON.trash + '</button></div></div>').join('') + '</div>',
    };
  }

  // ---- a tabular section: a grid of rows and the card of the current row ----
  const rowsOf = (t) => (Array.isArray((work.data || {})[t.path]) ? work.data[t.path] : null);
  const columnsOf = (t) => {
    if (!query || matches(t.synonym + ' ' + t.name)) return t.attributes;
    const cols = t.attributes.filter((c) => matches((c.synonym || '') + ' ' + c.name));
    return cols.length ? cols : t.attributes;
  };
  function renderTab(t) {
    const list = rowsOf(t);
    const n = list ? list.length : 0;
    const cur = list && n ? Math.min(cursor[t.path] || 0, n - 1) : -1;
    const tools = '<span class="bfa-cnt">Строк <input type="number" min="0" step="1" data-act="rows" value="' + (list ? n : '') + '" placeholder="—"></span>'
      + '<span class="bfa-grp"><button type="button" class="bfa-b" data-act="row-add" title="Добавить строку">' + ICON.plus + 'Строка</button>'
      + '<button type="button" class="bfa-b" data-act="row-dup" title="Скопировать текущую строку"' + (cur < 0 ? ' disabled' : '') + '>' + ICON.copy + '</button>'
      + '<button type="button" class="bfa-b" data-act="row-up" title="Выше"' + (cur < 1 ? ' disabled' : '') + '>' + ICON.up + '</button>'
      + '<button type="button" class="bfa-b" data-act="row-down" title="Ниже"' + (cur < 0 || cur >= n - 1 ? ' disabled' : '') + '>' + ICON.down + '</button>'
      + '<button type="button" class="bfa-b bfa-danger" data-act="row-del" title="Удалить строку"' + (cur < 0 ? ' disabled' : '') + '>' + ICON.trash + '</button></span>'
      + '<button type="button" class="bfa-b' + (cardOn ? ' bfa-primary' : '') + '" data-act="card" title="Редактировать текущую строку карточкой — удобно для широких таблиц">' + ICON.card + 'Карточка</button>'
      + '<button type="button" class="bfa-b bfa-quiet" data-act="tab-unset" title="Не задавать табличную часть: форма получит её как есть"' + (list ? '' : ' disabled') + '>' + ICON.erase + 'Не задавать</button>';
    if (!list) {
      return { tools, body: '<div class="bfa-empty"><b>Табличная часть не задана</b>Код получит её такой, какой её даёт форма. Задайте строки, чтобы проверить код на данных.'
        + '<div class="bfa-tools"><button type="button" class="bfa-b bfa-primary" data-act="row-add">' + ICON.plus + 'Добавить строку</button><button type="button" class="bfa-b" data-act="tab-empty">Задать пустой</button></div></div>' };
    }
    return { tools, flush: true, body: '<div class="bfa-tab"><div class="bfa-gridbox">' + gridHtml(t) + '</div>' + (cardOn ? '<aside class="bfa-card">' + cardHtml(t) + '</aside>' : '') + '</div>' };
  }
  function gridHtml(t) {
    const list = rowsOf(t) || [];
    const cols = columnsOf(t);
    const cur = Math.min(cursor[t.path] || 0, list.length - 1);
    if (!list.length) return '<div class="bfa-empty"><b>Строк нет</b>Табличная часть задана пустой.<div class="bfa-tools"><button type="button" class="bfa-b bfa-primary" data-act="row-add">' + ICON.plus + 'Добавить строку</button></div></div>';
    return '<table class="bfa-grid"><thead><tr><th class="bfa-n">№</th>' + cols.map((c) => '<th title="' + htmlEsc(c.name + ' · ' + (KIND_TITLE[c.kind] || c.kind)) + '">' + htmlEsc(c.synonym || c.name)
      + (c.synonym && c.synonym !== c.name ? '<small>' + htmlEsc(c.name) + '</small>' : '') + '</th>').join('') + '</tr></thead><tbody>'
      + list.map((r, i) => '<tr data-rowi="' + i + '"' + (i === cur ? ' class="bfa-cur"' : '') + '><td class="bfa-n">' + (i + 1) + '</td>'
        + cols.map((c) => '<td>' + control(c, r[c.name], bind({ f: c, bag: () => r, key: c.name, where: 'grid', tab: t, row: i }), true) + '</td>').join('') + '</tr>').join('')
      + '</tbody></table>';
  }
  function cardHtml(t) {
    const list = rowsOf(t) || [];
    if (!list.length) return '<div class="bfa-card-h">Карточка строки</div><div class="bfa-card-b"><div class="bfa-empty">Нет строк</div></div>';
    const i = Math.min(cursor[t.path] || 0, list.length - 1);
    const r = list[i];
    const cols = columnsOf(t);
    return '<div class="bfa-card-h"><span class="bfa-sp">Строка ' + (i + 1) + ' из ' + list.length + '</span>'
      + '<button type="button" class="bfa-ib" data-act="card-prev" title="Предыдущая строка"' + (i ? '' : ' disabled') + '>' + ICON.left + '</button>'
      + '<button type="button" class="bfa-ib" data-act="card-next" title="Следующая строка"' + (i < list.length - 1 ? '' : ' disabled') + '>' + ICON.right + '</button></div>'
      + '<div class="bfa-card-b"><div class="bfa-props">' + cols.map((c) => prop(c, r, c.name, 1, 'card')).join('') + '</div></div>';
  }
  const curTab = () => { const s = secs.find((x) => x.id === section); return s && s.tab; };
  // Re-render a part of the tabular section, keeping the scroll of the grid and the card.
  function refreshTab(part) {
    const t = curTab();
    if (!t) return;
    const box = $('.bfa-gridbox');
    const card = $('.bfa-card');
    if (part === 'all' || !box) {
      const sx = box ? box.scrollLeft : 0;
      const sy = box ? box.scrollTop : 0;
      renderPane();
      const nb = $('.bfa-gridbox');
      if (nb) { nb.scrollLeft = sx; nb.scrollTop = sy; }
      return;
    }
    if (part === 'grid') { const sx = box.scrollLeft; const sy = box.scrollTop; box.innerHTML = gridHtml(t); box.scrollLeft = sx; box.scrollTop = sy; }
    if (part === 'card' && card) { const sy = card.querySelector('.bfa-card-b') ? card.querySelector('.bfa-card-b').scrollTop : 0; card.innerHTML = cardHtml(t); const b = card.querySelector('.bfa-card-b'); if (b) b.scrollTop = sy; }
  }
  function selectRow(t, i) {
    if ((cursor[t.path] || 0) === i) return;
    cursor[t.path] = i;
    panel.querySelectorAll('.bfa-grid tr[data-rowi]').forEach((tr) => tr.classList.toggle('bfa-cur', Number(tr.dataset.rowi) === i));
    refreshTab('card');
    const n = (rowsOf(t) || []).length;
    const tools = $('.bfa-tools');
    tools.querySelector('[data-act="row-up"]').disabled = i < 1;
    tools.querySelector('[data-act="row-down"]').disabled = i >= n - 1;
  }

  // ---- events of the pane ----
  const pane = $('.bfa-pane');
  pane.addEventListener('focusin', (e) => {
    const tr = e.target.closest && e.target.closest('.bfa-grid tr[data-rowi]');
    const t = tr && curTab();
    if (t) selectRow(t, Number(tr.dataset.rowi));
  });
  pane.addEventListener('change', (e) => {
    const el = e.target;
    const t = curTab();
    if (el.dataset.act === 'rows' && t) {
      const n = el.value === '' ? null : Math.max(0, Math.floor(Number(el.value)));
      const d = data();
      if (n == null) delete d[t.path];
      else { const rows = rowsOf(t) || []; d[t.path] = Array.from({ length: n }, (_, i) => rows[i] || {}); }
      refreshTab('all');
      return;
    }
    if (el.dataset.flag) {
      if (el.dataset.flag === 'fullRights') { if (el.checked) delete work.fullRights; else work.fullRights = false; }
      else if (el.checked) work.changeProhibited = true; else delete work.changeProhibited;
      updateNav();
      return;
    }
    if (el.dataset.prop != null) {
      work.properties[Number(el.dataset.prop)][el.dataset.key] = el.value.trim();
      updateNav();
      return;
    }
    if (el.classList.contains('bfa-json-text')) { parseJson(); return; }
    const entry = fieldsById.get(el.dataset.id);
    if (!entry) return;
    if (entry.call || entry.form) {
      // A call's or a form's result: Истина/Ложь, a number, a metadata value or a text.
      const v = el.value.trim();
      const sec = entry.call ? 'calls' : 'forms';
      const key = entry.call || entry.form;
      const bag = work[sec] || (work[sec] = {});
      if (v === '') delete bag[key];
      else bag[key] = /^(истина|true)$/i.test(v) ? true : /^(ложь|false)$/i.test(v) ? false : /^-?\d+([.,]\d+)?$/.test(v) ? Number(v.replace(',', '.')) : v;
      if (!Object.keys(bag).length) delete work[sec];
      el.closest('.bfa-p').classList.toggle('bfa-on', v !== '');
      updateNav();
      return;
    }
    if (entry.f) setField(entry, readControl(entry.f, el.value), el);
  });
  // A value of a field: a new referenced object opens for its attributes; any
  // other value keeps the editor as it is (the focus moves on to the next cell).
  function setField(entry, value, el) {
    setValue(entry.bag(), entry.key, value);
    const f = entry.f;
    if (f.kind === 'ref' && f.ref.attributes.length && typeof value === 'string' && refName(f.ref, value)) {
      if (!objects()[value]) objects()[value] = {};
      expanded.add(value);
      const body = $('.bfa-pane-body');
      const sy = body.scrollTop;
      renderPane();
      $('.bfa-pane-body').scrollTop = sy;
      return;
    }
    const r = el && el.closest('.bfa-p');
    if (r) r.classList.toggle('bfa-on', value !== undefined);
    if (entry.where === 'grid') refreshTab('card');
    else if (entry.where === 'card') refreshTab('grid');
    updateNav();
  }
  pane.addEventListener('input', (e) => { if (e.target.classList.contains('bfa-json-text')) jsonDraft = e.target.value; });
  pane.addEventListener('click', (e) => {
    const segBtn = e.target.closest('.bfa-seg button');
    if (segBtn) {
      const entry = fieldsById.get(segBtn.parentElement.dataset.seg);
      const v = segBtn.dataset.v;
      segBtn.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('bfa-sel', b === segBtn));
      if (!entry) return;
      if (entry.cond) {
        const conds = work.conditions || (work.conditions = {});
        if (v === '') delete conds[entry.cond]; else conds[entry.cond] = v === 'true';
        if (!Object.keys(conds).length) delete work.conditions;
        segBtn.closest('.bfa-p').classList.toggle('bfa-on', v !== '');
        renderNav();
        $('.bfa-tools [data-act="conds-all"][data-v=""]').disabled = !work.conditions;
      } else if (entry.record) {
        // A register record: on with its fields, off without it.
        if (v) data()[entry.record.path] = data()[entry.record.path] || {}; else delete data()[entry.record.path];
        renderPane();
      } else if (entry.f) setField(entry, readControl(entry.f, v), segBtn);
      return;
    }
    const tr = e.target.closest('.bfa-grid tr[data-rowi]');
    if (tr && e.target.closest('td.bfa-n')) { const t = curTab(); if (t) selectRow(t, Number(tr.dataset.rowi)); return; }
    const btn = e.target.closest('[data-act]');
    if (!btn || btn.disabled || btn.tagName === 'INPUT') return;
    const act = btn.dataset.act;
    const t = curTab();
    const list = t && rowsOf(t);
    const cur = t ? Math.min(cursor[t.path] || 0, list ? list.length - 1 : 0) : 0;
    if (act === 'clear') {
      const entry = fieldsById.get(btn.dataset.ref);
      if (!entry) return;
      if (entry.f) { setValue(entry.bag(), entry.key, undefined); }
      else { const sec = entry.call ? 'calls' : 'forms'; if (work[sec]) { delete work[sec][entry.call || entry.form]; if (!Object.keys(work[sec]).length) delete work[sec]; } }
      if (entry.where === 'card') refreshTab('all'); else { const sy = $('.bfa-pane-body').scrollTop; renderPane(); $('.bfa-pane-body').scrollTop = sy; }
    } else if (act === 'open') {
      const entry = fieldsById.get(btn.dataset.ref);
      const key = entry && entry.bag()[entry.key];
      if (!key) return;
      if (expanded.has(key)) expanded.delete(key); else expanded.add(key);
      const sy = $('.bfa-pane-body').scrollTop; renderPane(); $('.bfa-pane-body').scrollTop = sy;
    } else if (act === 'row-add' && t) {
      const d = data();
      if (!Array.isArray(d[t.path])) d[t.path] = [];
      d[t.path].push({});
      cursor[t.path] = d[t.path].length - 1;
      refreshTab('all');
      const box = $('.bfa-gridbox');
      if (box) box.scrollTop = box.scrollHeight;
      const first = panel.querySelector('.bfa-grid tr.bfa-cur input, .bfa-grid tr.bfa-cur select');
      if (first) first.focus();
    } else if (act === 'tab-empty' && t) { data()[t.path] = []; refreshTab('all'); }
    else if (act === 'tab-unset' && t) { delete data()[t.path]; refreshTab('all'); }
    else if (act === 'row-dup' && list) { list.splice(cur + 1, 0, clone(list[cur])); cursor[t.path] = cur + 1; refreshTab('all'); }
    else if (act === 'row-del' && list) { list.splice(cur, 1); cursor[t.path] = Math.max(0, cur - (cur >= list.length ? 1 : 0)); refreshTab('all'); }
    else if ((act === 'row-up' || act === 'row-down') && list) {
      const j = act === 'row-up' ? cur - 1 : cur + 1;
      if (j < 0 || j >= list.length) return;
      [list[cur], list[j]] = [list[j], list[cur]];
      cursor[t.path] = j;
      refreshTab('all');
    } else if (act === 'card') { cardOn = !cardOn; try { win.localStorage.setItem('bfa-mock-card', cardOn ? '1' : '0'); } catch (err) { /* no storage */ } refreshTab('all'); }
    else if ((act === 'card-prev' || act === 'card-next') && t) {
      selectRow(t, cur + (act === 'card-prev' ? -1 : 1));
      const row = panel.querySelector('.bfa-grid tr.bfa-cur');
      if (row) row.scrollIntoView({ block: 'nearest' });
    } else if (act === 'conds-all') {
      const v = btn.dataset.v;
      if (v === '') delete work.conditions;
      else { const conds = work.conditions || (work.conditions = {}); for (const c of condRows()) if (matches(c.text)) conds[c.text] = v === 'true'; }
      renderPane();
    } else if (act === 'prop-add') {
      if (!Array.isArray(work.properties)) work.properties = [];
      work.properties.push({ name: 'Реквизит' + (work.properties.length + 1), title: '', type: 'Строка' });
      renderPane();
    } else if (act === 'prop-del') {
      work.properties.splice(Number(btn.dataset.i), 1);
      if (!work.properties.length) delete work.properties;
      renderPane();
    } else if (act === 'json-format') { if (parseJson()) renderPane(); }
    else if (act === 'stale' || act === 'stale-all') {
      const stale = staleData();
      for (const x of act === 'stale-all' ? stale : [stale[Number(btn.dataset.i)]]) if (x) x.drop();
      renderPane();
    }
  });
  try { cardOn = win.localStorage.getItem('bfa-mock-card') !== '0'; } catch (err) { /* no storage */ }

  // ---- JSON ----
  // The JSON section's text: parsed into the set; conditions and rights stay.
  function parseJson() {
    if (jsonDraft == null) return true;
    const err = $('.bfa-json .bfa-err');
    try {
      const rest = JSON.parse(jsonDraft || '{}');
      work = { ...rest, ...(work.conditions ? { conditions: work.conditions } : {}), ...(work.fullRights === false ? { fullRights: false } : {}) };
      jsonDraft = null;
      if (err) err.textContent = '';
      updateNav();
      return true;
    } catch (e) {
      if (err) err.textContent = 'JSON не разобран: ' + e.message;
      return false;
    }
  }

  // ---- navigation and search ----
  $('.bfa-nav-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sec]');
    if (!b) return;
    if (section === 'json' && !parseJson()) { note('JSON набора не разобран — исправьте его или отмените правку', true); return; }
    goTo(b.dataset.sec);
  });
  $('.bfa-filter').addEventListener('input', () => {
    query = $('.bfa-filter').value.trim().toLowerCase();
    secs = sections();
    const s = secs.find((x) => x.id === section);
    // The current section has nothing: the first one that has.
    if (query && s && s.keys.length && !s.keys.some(matches)) {
      const hit = secs.find((x) => x.keys.some(matches));
      if (hit && (section !== 'json' || parseJson())) section = hit.id;
    }
    renderPane();
  });

  // ---- the set ----
  const collect = () => {
    if (!parseJson()) throw new Error('JSON набора не разобран: исправьте его в разделе «JSON набора»');
    const set = clone(work);
    // Objects nobody describes are left out.
    if (set.objects) for (const k of Object.keys(set.objects)) if (!Object.keys(set.objects[k] || {}).length) delete set.objects[k];
    if (set.objects && !Object.keys(set.objects).length) delete set.objects;
    if (set.data && !Object.keys(set.data).length) delete set.data;
    if (set.conditions && !Object.keys(set.conditions).length) delete set.conditions;
    if (set.fullRights !== false) delete set.fullRights;
    return set;
  };
  const isEmpty = (set) => !set || !Object.keys(set).length;
  const keep = () => { state.sets[state.active] = collect(); };
  const guarded = (run) => { try { keep(); } catch (err) { note(err.message, true); if (section !== 'json') goTo('json'); return false; } run(); return true; };
  const renderSet = () => {
    work = clone(current());
    jsonDraft = null;
    expanded.clear();
    for (const k of Object.keys(cursor)) delete cursor[k];
    renderPane();
  };
  const close = () => {
    if (answer) answer(null);
    panel.remove();
  };
  // The sets as saved: closing without Apply asks when they differ.
  let savedJson = null;
  const snapshot = () => JSON.stringify({ ...state, sets: { ...state.sets, [state.active]: collect() } });
  const dirty = () => {
    if (savedJson == null) return touched;
    try { return snapshot() !== savedJson; } catch (err) { return true; }
  };
  const tryClose = async () => {
    if (dirty() && !(await ask('Закрыть без сохранения? Правки наборов будут потеряны.', null))) return;
    close();
  };
  panel.__bfaClose = close;
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      if (answer) answer(null);
      else if (!$('.bfa-db').hidden) $('.bfa-db').hidden = true;
      else tryClose();
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('.bfa-apply').onclick(); }
  });
  $('.bfa-close').onclick = tryClose;
  $('.bfa-cancel').onclick = tryClose;
  // A save that failed keeps the window and says why.
  const save = async () => {
    try { await store.save(state); return true; } catch (err) { note('Набор не сохранён: ' + String((err && err.message) || err), true); return false; }
  };
  $('.bfa-set').onchange = () => {
    const next = $('.bfa-set').value;
    if (!guarded(() => { state.active = next; renderSet(); })) renderSets();
  };
  const freeName = (base) => { let name = base; for (let i = 2; state.sets[name]; i++) name = base + ' (' + i + ')'; return name; };
  const addSet = async (copy) => {
    const name = await ask(copy ? 'Имя копии набора' : 'Имя нового набора', freeName(copy ? state.active + ' (копия)' : 'Набор ' + (Object.keys(state.sets).length + 1)));
    if (!name) return;
    guarded(() => {
      state.sets[name] = copy ? clone(state.sets[state.active]) : state.sets[name] || {};
      state.active = name;
      renderSets(); renderSet();
      note('Набор «' + name + '» создан — «Применить» сохранит его');
    });
  };
  $('.bfa-new').onclick = () => addSet(false);
  $('.bfa-copy').onclick = () => addSet(true);
  $('.bfa-ren').onclick = async () => {
    const old = state.active;
    const name = await ask('Новое имя набора «' + old + '»', old);
    if (!name || name === old) return;
    if (state.sets[name]) { note('Набор «' + name + '» уже есть', true); return; }
    guarded(() => {
      state.sets = Object.fromEntries(Object.entries(state.sets).map(([k, v]) => [k === old ? name : k, v]));
      state.active = name;
      renderSets(); renderNav();
    });
  };
  $('.bfa-del').onclick = async () => {
    const single = Object.keys(state.sets).length < 2;
    if (!await ask(single ? 'Очистить единственный набор «' + state.active + '»?' : 'Удалить набор «' + state.active + '»?', null)) return;
    if (single) state.sets[state.active] = {};
    else { delete state.sets[state.active]; state.active = Object.keys(state.sets)[0]; }
    renderSets(); renderSet();
  };
  $('.bfa-apply').onclick = async () => {
    try { keep(); } catch (err) { note(err.message, true); return; }
    state.enabled = true;
    if (!await save()) return;
    close();
    onApply(isEmpty(current()) ? null : current());
  };
  $('.bfa-off').onclick = async () => {
    state.enabled = false;
    if (!await save()) return;
    close();
    onApply(null);
  };
  // A scenario: the actions entered in the form, kept in the set.
  $('.bfa-scn').hidden = !scenario;
  if (scenario) {
    $('.bfa-scn-save').onclick = () => {
      const actions = scenario.current() || [];
      if (!actions.length) { note('В форме ещё нет действий', true); return; }
      work.scenario = actions;
      jsonDraft = null;
      note('Сценарий: ' + actions.length + ' действ. — «Применить» сохранит набор');
      if (section === 'json') renderPane();
    };
    $('.bfa-scn-play').onclick = async () => {
      try { keep(); } catch (err) { note(err.message, true); return; }
      const set = current();
      if (!set.scenario || !set.scenario.length) { note('В наборе нет сценария', true); return; }
      state.enabled = true;
      if (!await save()) return;
      close();
      onApply(set, { replay: set.scenario });
    };
  }
  $('.bfa-from-form').hidden = typeof fromForm !== 'function';
  $('.bfa-from-form').onclick = async () => {
    const form = fromForm() || {};
    const values = form.data || {};
    const keys = Object.keys(values).filter((k) => values[k] !== undefined);
    if (!keys.length) { note('В форме нет данных', true); return; }
    if (Object.keys(work.data || {}).length && !await ask('Заменить данные набора «' + state.active + '» данными формы?', null)) return;
    if (!parseJson()) { note('JSON набора не разобран', true); return; }
    work.data = clone(Object.fromEntries(keys.map((k) => [k, values[k]])));
    // The referenced objects the form's data came with stay described.
    if (form.objects && Object.keys(form.objects).length) work.objects = { ...clone(form.objects), ...(work.objects || {}) };
    expanded.clear();
    note('Из формы: ' + keys.length + ' знач. — «Применить» сохранит набор');
    renderPane();
  };
  // A new set from the infobase: the values the form's code reads, the object
  // by its number (or none: a new object). The current set's rights and roles
  // carry over; the base does not give them.
  const fromBaseButton = $('.bfa-from-base');
  fromBaseButton.hidden = typeof fromBase !== 'function';
  if (!scenario && fromBaseButton.hidden && $('.bfa-from-form').hidden) $('.bfa-sep').hidden = true;
  fromBaseButton.onclick = () => { $('.bfa-db').hidden = !$('.bfa-db').hidden; if (!$('.bfa-db').hidden) $('.bfa-db-number').focus(); };
  $('.bfa-db-cancel').onclick = () => { $('.bfa-db').hidden = true; };
  try { const saved = localStorage.getItem('bfa-db-source'); if (saved) $('.bfa-db-source').value = saved; } catch (e) {}
  const loadFromBase = async (how) => {
    const buttons = [$('.bfa-db-load'), $('.bfa-db-latest'), fromBaseButton, $('.bfa-apply')];
    buttons.forEach((b) => { b.disabled = true; });
    note('');
    try {
      const source = $('.bfa-db-source').value;
      try { localStorage.setItem('bfa-db-source', source); } catch (e) {}
      const { set, notes, label, via } = await fromBase({ ...how, source, progress: (text) => note(text) });
      try { keep(); } catch (err) { note(err.message, true); return; }
      const carry = {};
      for (const k of ['roles', 'fullRights', 'changeProhibited']) if (current()[k] !== undefined) carry[k] = current()[k];
      const name = freeName('Из базы: ' + (label || (how.number ? how.number : how.latest ? 'последний' : 'новый объект')));
      state.sets[name] = { ...clone(set), ...carry };
      state.active = name;
      renderSets(); renderSet();
      $('.bfa-db').hidden = true;
      note('Из базы' + (via ? ' (' + via + ')' : '') + ': данных ' + Object.keys(set.data || {}).length + ', ФО ' + Object.keys(set.options || {}).length
        + ', объектов ' + Object.keys(set.objects || {}).length + (notes && notes.length ? ', замечаний ' + notes.length : '') + ' — «Применить» сохранит набор');
      if (notes && notes.length) $('.bfa-note').title = notes.join('\n');
    } catch (err) {
      note('База: ' + (err && err.message || err), true);
    } finally {
      buttons.forEach((b) => { b.disabled = false; });
    }
  };
  $('.bfa-db-load').onclick = () => { const number = $('.bfa-db-number').value.trim(); loadFromBase(number ? { number } : {}); };
  $('.bfa-db-latest').onclick = () => loadFromBase({ latest: true });
  $('.bfa-db-number').onkeydown = (e) => { if (e.key === 'Enter') $('.bfa-db-load').onclick(); };

  meta = undefined;
  renderPane();
  Promise.resolve(schema).then((s) => { meta = s || null; renderPane(); }, () => { meta = null; renderPane(); });
  Promise.resolve(store.load()).then((loaded) => {
    // Edits made before the sets came keep their place.
    if (touched) { note('Наборы загрузились после начала правок: показаны правки, «Применить» сохранит их', true); return; }
    if (loaded && loaded.sets && Object.keys(loaded.sets).length) state = loaded;
    renderSets(); renderSet();
    savedJson = snapshot();
  }, () => { renderSets(); renderSet(); savedJson = snapshot(); });
  panel.focus();
  return panel;
}

// Where a form's mock sets live: src/.form-mocks/<form name>.json for a
// conventional src/cf, src/cfe/<extension> tree, else <configuration>/.form-mocks.
export function mockFilePath(formPath) {
  const loc = formLocation(formPath);
  if (!loc) return null;
  const sep = /\\/.test(formPath) ? '\\' : '/';
  const parts = loc.root.split('/');
  let base = loc.root;
  const i = parts.map((x) => x.toLowerCase()).lastIndexOf('src');
  if (i >= 0 && /^(cf|cfe)$/i.test(parts[i + 1] || '')) base = parts.slice(0, i + 1).join('/');
  return (base + '/.form-mocks/' + loc.formName + '.json').replace(/\//g, sep);
}

// Mock sets of a form: a JSON file beside the configuration (shared through
// git), written by the host's form-mocks-put verb; the host's persistent
// cache is the fallback where the host cannot write it.
export function mockStore(io, formPath, batchUrl) {
  const loc = formLocation(formPath);
  const file = mockFilePath(formPath);
  const dir = loc ? loc.root : '';
  const key = 'bsl-form-mocks-v1:' + (loc ? loc.formName : formPath);
  const decode = (b) => new TextDecoder('utf-8').decode(b).replace(/^\ufeff/, '');
  return {
    file,
    async load() {
      if (file && io.readMany) {
        const [bytes] = await io.readMany([file], 16 * 1024 * 1024, '').catch(() => [null]);
        if (bytes) return JSON.parse(decode(bytes));
      }
      if (!io.cacheGet) return null;
      const text = await io.cacheGet(dir, key);
      return text ? JSON.parse(text) : null;
    },
    async save(state) {
      const text = JSON.stringify(state, null, 2);
      if (file && batchUrl) {
        const response = await fetch(batchUrl, { method: 'POST', cache: 'no-store',
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: 'form-mocks-put\n' + file + '\n' + text }).catch(() => null);
        if (response && response.ok) return 'file';
      }
      if (io.cachePut) await io.cachePut(dir, key, JSON.stringify(state));
      return 'cache';
    },
    async active() {
      const st = await this.load().catch(() => null);
      if (!st || st.enabled === false) return null;
      const set = st && st.sets && st.sets[st.active];
      return set && Object.keys(set).length ? set : null;
    },
  };
}
