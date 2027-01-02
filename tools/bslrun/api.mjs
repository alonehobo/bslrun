// bslrun: 1C:Enterprise code run over a Designer XML dump, without the platform. The Node API over the
// interpreter (tools/bsl-form-analysis): a module of a dump, of an external data processor or report,
// a loose .bsl file or a text is opened, then a method of it is run or checked.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import '../../packages/1c-preview-core/browser/dcs-standard-looks.js';
import { ConfigIndex, fsSource } from '../bsl-form-analysis/config-index.mjs';
import { runPage, valueHtml } from './html.mjs';
import { runMethod } from '../bsl-form-analysis/code-run.mjs';
import { layerMocks } from '../bsl-form-analysis/mock-layers.mjs';
import { checkModule } from '../bsl-form-analysis/code-check.mjs';
import { staticCheck } from '../bsl-form-analysis/static-check.mjs';
import { moduleLocation } from '../bsl-form-analysis/browser-api.mjs';
import { nodeExternalSource, externalLocation, externalBinding, nodeBindingIo, nodeExtensionDirs, mountLoose, wrapFragment, LOOSE_REL } from '../bsl-form-analysis/external-module.mjs';

/** The check of folders and modules for CI: many modules on several threads. */
export { checkPaths } from './check.mjs';

const NO_CONFIGURATION = { extensions: [], read: () => null, commonModules: () => [] };

/** The folder of a dump's Configuration.xml: the one given or <project>/src/cf. */
function dumpRoot(dir) {
  const abs = path.resolve(dir);
  const nested = path.join(abs, 'src', 'cf');
  const root = [abs, nested].find((d) => fs.existsSync(path.join(d, 'Configuration.xml')));
  if (!root) throw new Error('Нет выгрузки конфигурации (Configuration.xml): ' + abs);
  return root;
}

/** A text of code (methods, or statements alone) as a common module of the configuration `base`, or of none. */
export function openCode(code, { base = '', extensions = [], context = 'server' } = {}) {
  const { text, shift } = wrapFragment(String(code).replace(/^\uFEFF/, ''));
  const root = base ? dumpRoot(base) : '';
  const source = root ? fsSource(fs, path, root, extensions.length ? extensions : nodeExtensionDirs(fs, path, root)) : NO_CONFIGURATION;
  const loose = mountLoose(source, { context });
  const read = (owner, rel) => (owner === '' && rel === LOOSE_REL ? text : loose.read(owner, rel));
  return { index: new ConfigIndex(Object.assign(Object.create(loose), { read })), rel: LOOSE_REL, shift, root: root || null };
}

/** A .bsl file: of a dump (its root is found by the path), of an external object, or a loose one. */
export function openModule(file, { base = '', extensions = [], context = 'server' } = {}) {
  const abs = path.resolve(file);
  if (!fs.existsSync(abs)) throw new Error('Нет файла: ' + abs);
  if (externalLocation(abs)) {
    const root = base ? dumpRoot(base) : externalBinding(externalLocation(abs).dir, nodeBindingIo(fs, execFileSync)).root;
    const dirs = extensions.length || !root ? extensions : nodeExtensionDirs(fs, path, root);
    const ext = nodeExternalSource(fs, path, fsSource, { modulePath: abs, root, extensionDirs: dirs });
    if (ext) return { index: new ConfigIndex(ext.source), rel: ext.rel, shift: 0, root: root || null };
  }
  const at = moduleLocation(abs.split(path.sep).join('/'));
  if (at) {
    const dirs = extensions.length ? extensions : nodeExtensionDirs(fs, path, at.root);
    return { index: new ConfigIndex(fsSource(fs, path, at.root, dirs)), rel: at.rel, shift: 0, root: at.root };
  }
  return openCode(fs.readFileSync(abs, 'utf8'), { base, extensions, context });
}

export { layerMocks };

/** The limits of a run: statements and nested calls. The depth is what the stack of Node holds; the command line gives more of it. */
export const LIMITS = { steps: 100_000_000, depth: 300 };

/** Runs a method; html: true adds html, the page of its result. job: { method | line, variable, expression, args, mocks, expect, cases, coverage, limits, … } (code-run.mjs). */
export function run(module, job = {}) {
  const { html = false, ...rest } = job;
  // Several mocks: each over those before it (the data of the system, the document).
  if (Array.isArray(rest.mocks)) rest.mocks = layerMocks(rest.mocks);
  const r = runMethod(module.index, { ...rest, limits: { ...LIMITS, ...job.limits }, rel: module.rel, shift: module.shift, ...(html && !job.cases ? { view: valueHtml } : {}) });
  if (!html || job.cases) return r;
  const { view, ...out } = r;
  return { ...out, html: runPage(r, html === true ? '' : html) };
}

/** The value of an expression, over the configuration `base` when given. */
export function evaluate(expression, { args, mocks, limits, html, needs, ...options } = {}) {
  const module = openCode('Функция Выражение() Экспорт\nВозврат ' + expression + ';\nКонецФункции', options);
  return run(module, { method: 'Выражение', args, mocks, limits, ...(needs ? { needs } : {}), html: html && (html === true ? expression : html) });
}

// Deep diagnostics in called modules keep their own lines.
function sourceLines(module, result) {
  if (!module.shift) return result;
  const adjust = (e) => e.path && e.path !== module.rel ? e : { ...e, line: Math.max(1, e.line - module.shift) };
  return { ...result, errors: result.errors.map(adjust), parseErrors: result.parseErrors.map(adjust),
    ...(result.methods ? { methods: result.methods.map(adjust) } : {}) };
}

/** Errors of a module found without running it (names, metadata, types, parameters of calls). */
export const checkStatic = (module, options = {}) => sourceLines(module, staticCheck(module.index, { rel: module.rel, openGlobals: !module.root, ...options }));

/** Errors of the platform the methods meet when run with unknown parameters. */
export const checkRuntime = (module, options = {}) => sourceLines(module, checkModule(module.index, { rel: module.rel, ...options }));
