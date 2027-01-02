#!/usr/bin/env node
// Bundles the analyzer's ES modules into one plain script for the preview
// hosts: packages/1c-preview-core/browser/bsl-form-analysis.js. In a page it
// defines window.BslFormAnalysis; loaded as a worker it serves analysis
// requests. `--check` fails when the bundle is out of date.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, '../../packages/1c-preview-core/browser/bsl-form-analysis.js');
const ORDER = ['bsl-parser', 'object-meta', 'config-index', 'metadata', 'mocks', 'bsl-arg-types', 'bsl-names', 'bsl-expr-check', 'bsl-type-order', 'bsl-map-order', 'bsl-enum-titles', 'bsl-shapes', 'bsl-timezone', 'query-run', 'mock-needs', 'query-gen', 'bsl-host', 'bsl-db-objects', 'bsl-tool-objects', 'bsl-regex', 'bsl-binary', 'bsl-platform', 'bsl-declension', 'bsl-titles', 'bsl-builtins', 'bsl-strings', 'bsl-objects', 'bsl-markup', 'bsl-hash', 'bsl-xml', 'bsl-xpath', 'bsl-html', 'bsl-xslt', 'bsl-dom', 'bsl-items', 'bsl-formatted-doc', 'bsl-gantt', 'bsl-xdto', 'bsl-files', 'bsl-client', 'bsl-tabdoc-look', 'bsl-tabdoc-draw', 'bsl-tabdoc-edit', 'bsl-tabdoc', 'bsl-intern', 'bsl-jobs', 'bsl-period', 'bsl-dcs-query', 'bsl-chart', 'bsl-dcs-functions', 'bsl-dcs-balance', 'bsl-dcs', 'bsl-query-schema', 'bsl-query-builder', 'bsl-host-objects', 'bsp-adapter', 'effect-summary', 'form-model', 'bsl-item-props', 'form-interpreter', 'extension-code', 'debug-stop', 'bsl-compiled', 'value-inspection', 'query-from-code', 'mock-fill', 'code-run', 'query-result-types', 'dcs-object-sets', 'value-shape', 'dynamic-values', 'dynamic-debug', 'form-overlay', 'db-collect', 'db-pg-source', 'query-check', 'division-check', 'query-assemble', 'meta-guard', 'template-check', 'identifier-spelling', 'form-assignment-check', 'static-check', 'dcs-check', 'bsl-dcs-sheet', 'object-extension-check', 'object-check', 'external-module', 'test-substitute', 'browser-api'];
const API = ['LOOSE_REL', 'substituteTest', 'substituteTestModule', 'staticCheck', 'checkObject', 'configurationPlan', 'checkConfigurationBatch', 'configurationCursor', 'fsSource', 'nodeExternalSource', 'externalKind', 'externalRel',
  'nodeExtensionDirs', 'mountExternal', 'mountLoose', 'wrapFragment', 'pickLines', 'newSharedCache', 'validateShared', 'parseModule', 'ConfigIndex', 'FormAnalyzer', 'buildOverlay', 'parseXml', 'serializeXml', 'formLocation', 'discover', 'analyzeSync', 'analyzeForm', 'resultCurrent', 'forgetForm', 'xmlOverlay', 'codeOverlay', 'extensionOverlay', 'formOverlayInWorker', 'baseDiffSides', 'formVariants', 'runFormEvent', 'interactiveOverlay', 'formItemInfo', 'createFormSession', 'formPathByName', 'windowMocks', 'createFormWindows', 'evaluateInModule', 'objectSetsInModule', 'queryFieldsInModule', 'valueShapeInModule', 'checkModuleStatic', 'runMethod', 'hostRun', 'MockNeeds', 'fillStep', 'fillLinkRef', 'checkObjectStatic', 'moduleLocation', 'externalLocation', 'projectBinding', 'externalBinding', 'extensionBinding', 'nodeBindingIo', 'fieldChoices', 'formDataSchema', 'formData', 'analyzeEventSync', 'applyMarks', 'repaintValues', 'workerMain', 'openMockPanel', 'mockStore', 'mockFilePath', 'collectFormData', 'dbAsciiJson', 'dbPgSource', 'dbDumpMeta', 'codeSummary', 'eventOutcome', 'effectText', 'renderCodeStatus', 'renderCodeMessages', 'messagesOf', 'openEffectsPanel', 'openEventPanel', 'dataValueText', 'dcsReport', 'chartSvg', 'dcsLookOf', 'formatValue'];

export function bundle() {
  // The modules share one scope: a top-level name declared in two of them
  // silently takes the later one (exprText of bsl-query-schema replaced the
  // parser's, every condition text came out empty in the browser).
  const owner = new Map();
  const parts = ORDER.map((name) => {
    const whole = fs.readFileSync(path.join(here, name + '.mjs'), 'utf8');
    // A module imported but not put into the bundle fails only when its function is called.
    for (const m of whole.matchAll(/^import [^;]+? from '\.\/([\w-]+)\.mjs';/gm)) if (!ORDER.includes(m[1])) throw new Error(`${name}.mjs imports ${m[1]}.mjs, which is not in ORDER`);
    const src = whole
      .replace(/^import [^;]+;\r?\n/gm, '')
      .replace(/^export \{[^}]*\};?\r?\n/gm, '')
      .replace(/^export (?=(const|let|function|class|async function) )/gm, '');
    for (const m of src.matchAll(/^(?:async function\*?|function\*?|const|let|var|class)\s+([\p{L}_$][\p{L}\p{N}_$]*)/gmu)) {
      if (owner.has(m[1]) && owner.get(m[1]) !== name) throw new Error(`${m[1]} is declared in both ${owner.get(m[1])}.mjs and ${name}.mjs: they share the bundle's scope`);
      owner.set(m[1], name);
    }
    return '// ---- ' + name + '.mjs ----\n' + src.trim() + '\n';
  });
  // The persistent cache of analysis results is keyed by this: a changed analyzer
  // drops the results of the previous one even though the forms' files did not change.
  const build = createHash('sha256').update(parts.join('')).digest('hex').slice(0, 16);
  return [
    '/* Generated by tools/bsl-form-analysis/build-browser.mjs from tools/bsl-form-analysis/*.mjs - do not edit.',
    ' * Static analysis of a managed form\'s creation code (BSL) and its overlay on Form.xml for the preview.',
    ' * In a page: window.BslFormAnalysis. As a dedicated worker: answers { type: \'analyze\' } messages. */',
    '(function (root) {',
    '\'use strict\';',
    'var ANALYZER_BUILD = \'' + build + '\';',
    ...parts,
    'var api = { ' + API.join(', ') + ' };',
    'root.BslFormAnalysis = api;',
    'if (typeof module === \'object\' && module && module.exports) module.exports = api;',
    'if (typeof WorkerGlobalScope !== \'undefined\' && root instanceof WorkerGlobalScope) workerMain(root);',
    '})(typeof globalThis !== \'undefined\' ? globalThis : this);',
    '',
  ].join('\n');
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = bundle();
  if (process.argv.includes('--check')) {
    const current = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
    if (current !== text) { console.error('bsl-form-analysis.js is out of date: node tools/bsl-form-analysis/build-browser.mjs'); process.exit(1); }
    console.log('bsl-form-analysis.js is up to date');
  } else {
    fs.writeFileSync(out, text);
    console.log('written', path.relative(process.cwd(), out), text.length, 'bytes');
  }
}
