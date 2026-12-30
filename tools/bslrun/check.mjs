// `bslrun check`: the modules of dumps, external objects and loose files checked for CI. Finds what a static
// analyser of texts does not see: names and members against the metadata, and what 1C raises when the methods run.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { moduleLocation } from '../bsl-form-analysis/browser-api.mjs';
import { externalLocation, externalKind, nodeExtensionDirs } from '../bsl-form-analysis/external-module.mjs';

export const LEVELS = ['error', 'warning', 'note'];
const SKIP = new Set(['.git', 'node_modules']);
const slash = (p) => p.split(path.sep).join('/');

function walk(target, out) {
  const st = fs.statSync(target, { throwIfNoEntry: false });
  if (!st) throw new Error('Нет файла или каталога: ' + target);
  if (st.isFile()) { out.add(target); return; }
  for (const e of fs.readdirSync(target, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(path.join(target, e.name), out); }
    else if (/\.bsl$/i.test(e.name)) out.add(path.join(target, e.name));
  }
}

/** The .bsl files changed since the branch left `ref`, with the uncommitted and new ones. */
function changedFiles(ref, paths) {
  const dir = fs.statSync(paths[0]).isDirectory() ? paths[0] : path.dirname(paths[0]);
  const git = (...a) => {
    const r = spawnSync('git', ['-C', dir, '-c', 'core.quotepath=off', ...a], { encoding: 'utf8', maxBuffer: 256 << 20 });
    if (r.status !== 0) throw new Error('git ' + a[0] + ': ' + (r.stderr || (r.error && r.error.message) || '').trim());
    return r.stdout;
  };
  const top = git('rev-parse', '--show-toplevel').trim();
  const from = git('merge-base', '--end-of-options', ref, 'HEAD').trim();
  const list = git('-C', top, 'diff', '--name-only', '--diff-filter=ACMRT', '-z', from, '--', ...paths) + git('-C', top, 'ls-files', '--others', '--exclude-standard', '-z', '--', ...paths);
  return new Set(list.split('\0').filter((f) => /\.bsl$/i.test(f)).map((f) => path.resolve(top, f)));
}

/** What a file is: a module of a dump (an extension's: over its configuration), of an external object, or a loose text. */
function taskOf(file, roots, { base, extensions }) {
  const ext = externalLocation(file);
  if (ext) {
    const xml = path.join(ext.dir, ext.name + '.xml');
    if (fs.existsSync(xml) && externalKind(fs.readFileSync(xml, 'utf8'))) return { kind: 'external', file, dir: ext.dir };
  }
  const at = moduleLocation(slash(file));
  if (!at) return { kind: 'loose', file };
  if (!roots.has(at.root)) {
    let xml = '';
    try { xml = fs.readFileSync(path.join(at.root, 'Configuration.xml'), 'utf8'); } catch { /* a part of a dump */ }
    let root = path.resolve(at.root), owner = '', dirs = extensions, missing = false;
    if (/<ConfigurationExtensionPurpose>/.test(xml)) {
      const own = root;
      owner = path.basename(own);
      root = base || path.resolve(own, '..', '..', 'cf');
      missing = !fs.existsSync(path.join(root, 'Configuration.xml'));
      dirs = dirs.length ? dirs : nodeExtensionDirs(fs, path, root);
      if (!dirs.some((d) => path.resolve(d) === own)) dirs = [...dirs, own];
    } else if (!dirs.length) dirs = nodeExtensionDirs(fs, path, root);
    roots.set(at.root, { root, owner, extensions: dirs, missing });
  }
  const { root, owner, extensions: dirs, missing } = roots.get(at.root);
  if (missing) return { kind: 'missing', file, failure: 'Не найдена конфигурация расширения ' + owner + ': укажите --base' };
  return { kind: 'dump', file, root, rel: at.rel, owner, extensions: dirs };
}

/** Runs the tasks on workers. A method over the time limit ends its worker; the module goes on without it on a new one. */
function runTasks(tasks, options, onDone) {
  return new Promise((resolve) => {
    const queue = [...tasks];
    let left = tasks.length;
    if (!left) { resolve(); return; }
    const settle = (task, answer) => { onDone(task, answer); if (!--left) resolve(); };
    const start = () => {
      const worker = new Worker(new URL('./check-worker.mjs', import.meta.url), { workerData: { options }, resourceLimits: { maxOldGenerationSizeMb: 4096 } });
      let task = null, state = null, timer = null;
      const watch = () => { clearTimeout(timer); timer = setTimeout(() => lose('не уложился в ' + options.timeout + ' с'), options.timeout * 1000); };
      const give = () => {
        clearTimeout(timer);
        if (!queue.length) { task = null; worker.terminate(); return; }
        task = queue.shift();
        state = task.state ||= { found: [], unfinished: [], done: [], method: null, ms: 0 };
        worker.postMessage({ ...task, state: undefined, done: state.done });
        watch();
      };
      // The worker is over: a hang, a crash, the memory.
      const lose = (why) => {
        clearTimeout(timer);
        const was = task;
        task = null;
        worker.terminate();
        if (!was) return;
        if (state.method) {
          state.unfinished.push({ method: state.method.name, line: state.method.line, message: why });
          state.done.push(state.method.lname);
          state.method = null;
          queue.unshift(was);
        } else settle(was, { failure: 'проверка модуля: ' + why });
        if (queue.length) start();
      };
      worker.on('message', (a) => {
        if (!task) return;
        if (a.found) state.found.push(...a.found);
        if (a.unfinished) state.unfinished.push(...a.unfinished);
        if (state.method) state.done.push(state.method.lname);
        state.method = a.method || null;
        if (!a.done) { watch(); return; }
        const was = task;
        task = null;
        settle(was, { ...a, found: state.found, unfinished: state.unfinished });
        give();
      });
      worker.on('error', (e) => lose('сбой: ' + e.message));
      worker.on('exit', () => lose('проверка прервана'));
      give();
    };
    for (let i = Math.min(options.jobs, tasks.length); i > 0; i--) start();
  });
}

/** Two passes may meet one error: the more certain one stays. */
function merge(found) {
  const by = new Map();
  for (const e of found) {
    const key = e.line + '|' + e.message.toLowerCase();
    const was = by.get(key);
    if (!was) by.set(key, e);
    else {
      const [a, b] = LEVELS.indexOf(e.level) < LEVELS.indexOf(was.level) ? [e, was] : [was, e];
      by.set(key, { ...a, col: a.col || b.col, endCol: a.col ? a.endCol : b.endCol });
    }
  }
  return [...by.values()].sort((a, b) => a.line - b.line);
}

/** The same through edits elsewhere in the module: no line number in it; `n` tells equal ones apart. */
const fingerprint = (e, n) => createHash('sha256').update([e.path, e.rule, e.method, e.message, n].join('\n')).digest('hex').slice(0, 32);

/**
 * options: { paths, changed (a git ref), base, extensions, methods, mocks, deep, static, run, spelling, jobs, timeout, baseline (a set of
 * fingerprints), onProgress }. -> { issues: [{ path, line, col, endCol, method, rule, level, message, when, context, fingerprint }], known,
 * unfinished, failures: [{ path, message }], modules, executed, seconds }
 */
export async function checkPaths(given, { cwd = process.cwd() } = {}) {
  const started = Date.now();
  const options = { extensions: [], methods: [], mocks: null, deep: false, static: true, run: true, spelling: false, timeout: 60,
    jobs: Math.max(1, Math.min(4, os.availableParallelism() - 1)), base: '', ...given };
  const files = new Set();
  for (const p of options.paths) walk(path.resolve(cwd, p), files);
  if (options.changed) {
    const changed = changedFiles(options.changed, options.paths.map((p) => path.resolve(cwd, p)));
    // Windows: git and the walk may spell the drive and the case differently.
    const norm = (f) => { const real = fs.realpathSync.native(f); return process.platform === 'win32' ? real.toLowerCase() : real; };
    const set = new Set([...changed].filter((f) => fs.existsSync(f)).map(norm));
    for (const f of files) if (!set.has(norm(f))) files.delete(f);
  }
  const roots = new Map();
  const tasks = [...files].sort().map((f, id) => ({ id, ...taskOf(f, roots, options) }));
  const show = (f) => { const r = path.relative(cwd, f); return slash(!r.startsWith('..') && !path.isAbsolute(r) ? r : f); };
  const issues = [], failures = [], unfinished = [];
  let executed = 0;
  const done = (task, a) => {
    const at = show(task.file);
    if (a.failure) { failures.push({ path: at, message: a.failure }); return; }
    if (a.executed) executed++;
    for (const e of merge(a.found)) issues.push({ path: at, ...e });
    for (const u of a.unfinished) unfinished.push({ path: at, ...u });
  };
  for (const t of tasks) if (t.kind === 'missing') done(t, t);
  let checked = 0;
  const { baseline, onProgress, ...plain } = options;
  await runTasks(tasks.filter((t) => t.kind !== 'missing'), plain, (task, a) => {
    done(task, a);
    if (onProgress) onProgress({ path: show(task.file), ms: a.ms || null, failure: a.failure || '', done: ++checked, total: tasks.length });
  });
  const order = (a, b) => (a.path === b.path ? (a.line || 0) - (b.line || 0) : a.path < b.path ? -1 : 1);
  issues.sort(order); failures.sort(order); unfinished.sort(order);
  const same = new Map();
  for (const e of issues) {
    const key = [e.path, e.rule, e.method, e.message].join('\n');
    same.set(key, (same.get(key) || 0) + 1);
    e.fingerprint = fingerprint(e, same.get(key));
  }
  const fresh = baseline ? issues.filter((e) => !baseline.has(e.fingerprint)) : issues;
  return { issues: fresh, known: issues.length - fresh.length, failures, unfinished, modules: tasks.length, executed, seconds: (Date.now() - started) / 1000 };
}
