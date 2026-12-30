// A worker of `bslrun check`: takes modules one at a time and answers with what was found in each.
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import { execFileSync } from 'node:child_process';
import { parentPort, workerData } from 'node:worker_threads';
import { ConfigIndex, fsSource } from '../bsl-form-analysis/config-index.mjs';
import { moduleOf } from '../bsl-form-analysis/query-from-code.mjs';
import { checkModule } from '../bsl-form-analysis/code-check.mjs';
import { staticCheck } from '../bsl-form-analysis/static-check.mjs';
import { nodeExternalSource, externalBinding, nodeBindingIo, nodeExtensionDirs } from '../bsl-form-analysis/external-module.mjs';
import { windowsSpell } from '../bsl-form-analysis/win-spell.mjs';
import { openCode } from './api.mjs';

const { options } = workerData;
// An error met inside a called method is reported where that method is checked, so the calls are followed for their
// values only, and not far. Steps, not time: the result is the same on any machine. --deep: the analyzer's own limits.
const BUDGET = options.deep ? null : { maxSteps: 300_000, maxDepth: 5, callSteps: 50_000, nestedCallSteps: 10_000, pureSteps: 5_000, pureDepth: 3 };
Error.stackTraceLimit = 0; // the interpreter cuts calls by exceptions, their stacks are costly and unread
// The parsed modules an index keeps grow with the dump: over this much the index starts anew.
const HEAP_LIMIT = 1500 * 1024 * 1024;
const spelling = options.spelling ? { spell: windowsSpell() } : null;
const RUNS = new Set(['type', 'data']); // 1C raises no error: a value converted on assignment, a division that may meet 0
let open = null; // { key, index, … } of the last module: the modules of one dump come together

function openTask(task) {
  if (task.kind === 'dump') {
    const key = JSON.stringify([path.resolve(task.root), ...task.extensions.map((dir) => path.resolve(dir))]);
    if (!open || open.key !== key || v8.getHeapStatistics().used_heap_size > HEAP_LIMIT)
      open = { key, index: new ConfigIndex(fsSource(fs, path, task.root, task.extensions)) };
    return { index: open.index, rel: task.rel, owner: task.owner, openGlobals: false, shift: 0 };
  }
  open = null;
  if (task.kind === 'external') {
    const root = options.base || externalBinding(task.dir, nodeBindingIo(fs, execFileSync)).root;
    const extensionDirs = options.extensions.length || !root ? options.extensions : nodeExtensionDirs(fs, path, root);
    const ext = nodeExternalSource(fs, path, fsSource, { modulePath: task.file, root, extensionDirs });
    if (ext) return { index: new ConfigIndex(ext.source), rel: ext.rel, owner: '', openGlobals: !root, shift: 0 };
  }
  const m = openCode(fs.readFileSync(task.file, 'utf8'), { base: options.base, extensions: options.extensions });
  return { index: m.index, rel: m.rel, owner: '', openGlobals: !m.root, shift: m.shift };
}

function check(task) {
  const { index, rel, owner, openGlobals, shift } = openTask(task);
  const found = [];
  const unfinished = [];
  const sourceLine = (line) => Math.max(1, (line || 1) - shift);
  const add = (e) => found.push({ ...e, line: sourceLine(e.line) });
  if (options.static && !task.done.length) {
    const r = staticCheck(index, { rel, owner, openGlobals, spelling, assembleMs: 30_000 }); // a busy CI machine checks the same texts
    for (const e of r.errors) {
      add({ rule: e.kind === 'runtime' ? 'static' : e.kind, level: e.kind === 'spelling' ? 'note' : e.certain && !RUNS.has(e.kind) && !e.advice ? 'error' : 'warning',
        line: e.line, col: e.col, endCol: e.endCol, method: e.method || '', message: e.message, when: [], context: e.context || [] });
    }
    for (const e of r.parseErrors) add({ rule: 'compile', level: 'error', line: e.line, method: e.method || '', message: e.message, when: [], context: [] });
  }
  const mod = options.run ? moduleOf(index, rel) : null;
  if (mod) {
    const parsed = owner ? mod.exts.find((x) => x.owner === owner) : mod.base;
    if (!parsed) throw new Error('Нет текста модуля: ' + rel);
    for (const e of parsed.errors) add({ rule: 'compile', level: 'error', line: e.line, method: e.method || '', message: e.message, when: [], context: [] });
    const wanted = new Set(options.methods.map((m) => m.toLowerCase()));
    const own = (owner ? owner + ':' : '') + rel;
    // One at a time: the parent sees the method a worker hangs on, and the module goes on without it.
    for (const m of new Set(parsed.methods.values())) {
      if ((wanted.size && !wanted.has(m.lname)) || task.done.includes(m.lname)) continue;
      parentPort.postMessage({ id: task.id, method: { name: m.name, lname: m.lname, line: sourceLine(m.line) }, found: found.splice(0), unfinished: unfinished.splice(0) });
      const r = checkModule(index, { rel, owner, methods: [m.name], mocks: options.mocks, deep: options.deep, budget: BUDGET });
      for (const e of r.errors) {
        if (e.path !== own) continue; // --deep: an error of another module belongs to its own check
        add({ rule: 'execution', level: e.warning || e.handled || e.conds.length ? 'warning' : 'error', line: e.line, method: e.method || '',
          message: e.message, when: e.conds, context: e.handled ? ['попытка'] : [] });
      }
      for (const x of r.methods) if (x.error && !/^\{/.test(x.error)) unfinished.push({ method: x.name, line: sourceLine(x.line), message: x.error });
    }
  }
  return { done: true, found, unfinished, executed: !!mod };
}

parentPort.on('message', (task) => {
  const started = Date.now();
  let answer;
  try { answer = check(task); } catch (e) { open = null; answer = { done: true, failure: String((e && e.message) || e) }; }
  parentPort.postMessage({ id: task.id, ms: Date.now() - started, ...answer });
});
