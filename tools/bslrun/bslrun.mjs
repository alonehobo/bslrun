#!/usr/bin/env node
// bslrun: the command line over api.mjs (run, eval) and check.mjs (check).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { layerMocks } from '../bsl-form-analysis/mock-layers.mjs';
import { fillArgs, fillNeeds } from '../bsl-form-analysis/mock-fill.mjs';
import { cutTables, mockFile, mockFolders, mockNames, questionsFile } from './mock-files.mjs';
import { Worker, isMainThread, workerData } from 'node:worker_threads';

export const VERSION = '0.2.0';
const USAGE = `bslrun ${VERSION} — запуск и проверка кода 1С по XML-выгрузке, без платформы

  bslrun run <модуль.bsl> [Метод] [параметры]   выполнить метод (или операторы файла без методов)
  bslrun eval "<выражение>" [параметры]         вычислить выражение
  bslrun check <каталог или модуль>... [параметры]   найти ошибки; для CI
  bslrun mocks [каталог]                        моки из папки mocks каталога базы

run:
  --arg Имя=значение   параметр метода; значение — JSON или строка (повторяется)
  --args файл.json     параметры метода объектом
  --cases файл.json    случаи [{ name, args, mocks, expect }]
  --line N             выполнить до строки N; вместе с --var или --expr
  --var Имя            значение переменной в строке
  --expr "текст"       значение выражения в строке

run, eval:
  --mocks файл.json    ответы на вопросы: conditions, values, tables, ...
                       (повторяется: следующий файл ложится поверх предыдущих);
                       имя без пути ищется в папке mocks рядом с выгрузкой и выше
  --questions файл     записать, каких данных не хватило: файл читает обработка СборМока
  --base каталог       выгрузка конфигурации для кода вне выгрузки
  --ext каталог        выгрузка расширения (повторяется; по умолчанию src/cfe рядом)
  --steps N, --depth N предел шагов (100 млн) и вложенности вызовов (5000)
  --seconds N          предел времени (не задан)
  --html файл.html     показать результат страницей: табличный документ, таблицы, объекты
  --json               полный результат в JSON

check:
  --changed ref        только .bsl, изменённые после ответвления от ref (git), с незакоммиченными
  --report формат=файл отчёт в файл: sarif, junit, gitlab, sonar, json, text (повторяется)
  --fail-on уровень    код 1 при error (по умолчанию), warning или never
  --baseline файл      не сообщать об ошибках из базового списка
  --write-baseline файл  записать найденное в базовый список и завершиться с кодом 0
  --static, --run      только статическая проверка или только выполнение методов
  --method Имя         выполнить только этот метод (повторяется)
  --deep               выполнять вызываемые методы глубже (намного дольше)
  --spelling           искать опечатки в именах (словарь Windows)
  --jobs N, --timeout сек  потоки (до 4) и предел на один метод (60)
  --base, --ext, --mocks   как у run
  --quiet              в консоль только итог

Код возврата check: 0 — ошибок нет, 1 — есть ошибки уровня --fail-on, 2 — неверный вызов или есть непроверенные модули.
Код возврата run и eval: 0 — выполнено, 1 — исключение или не пройден случай, 2 — неверный вызов, 3 — нужны ответы.
`;

class UsageError extends Error {}

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { throw new UsageError(f + ': ' + e.message); } };
/** The mocks of the files, each over those before it; a name is looked for in the folders mocks above the places. */
function readMocks(names, places) {
  let mocks;
  for (const name of names) {
    let file;
    try { file = mockFile(name, places); } catch (e) { throw new UsageError('--mocks: ' + e.message); }
    const over = readJson(file);
    try { mocks = layerMocks([mocks, over]); } catch (e) { throw new UsageError(file + ': ' + e.message); }
  }
  return mocks;
}

async function check(argv, out, err) {
  const { checkPaths, LEVELS } = await import('./check.mjs');
  const { FORMATS, text } = await import('./reports.mjs');
  const o = { paths: [], extensions: [], methods: [], mockFiles: [] };
  const reports = [];
  let failOn = 'error', baseline = '', writeBaseline = '', quiet = false, only = '';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => { if (++i >= argv.length) throw new UsageError('нет значения у ' + a); return argv[i]; };
    const number = () => { const n = Number(next()); if (!Number.isSafeInteger(n) || n < 1) throw new UsageError(a + ': целое число с 1'); return n; };
    if (a === '--changed') o.changed = next();
    else if (a === '--report') {
      const m = /^(\w+)=(.+)$/.exec(next());
      if (!m || !Object.hasOwn(FORMATS, m[1])) throw new UsageError('--report формат=файл, форматы: ' + Object.keys(FORMATS).join(', '));
      reports.push({ format: m[1], file: m[2] });
    } else if (a === '--fail-on') { failOn = next(); if (!['error', 'warning', 'never'].includes(failOn)) throw new UsageError('--fail-on: error, warning или never'); }
    else if (a === '--baseline') baseline = next();
    else if (a === '--write-baseline') writeBaseline = next();
    else if (a === '--static' || a === '--run') { if (only && only !== a) throw new UsageError('--static и --run вместе не задаются'); only = a; }
    else if (a === '--method') o.methods.push(next());
    else if (a === '--deep') o.deep = true;
    else if (a === '--spelling') o.spelling = true;
    else if (a === '--jobs') o.jobs = number();
    else if (a === '--timeout') o.timeout = number();
    else if (a === '--base') o.base = next();
    else if (a === '--ext') o.extensions.push(next());
    else if (a === '--mocks') o.mockFiles.push(next());
    else if (a === '--quiet') quiet = true;
    else if (a.startsWith('--')) throw new UsageError('неизвестный параметр ' + a);
    else o.paths.push(a);
  }
  if (!o.paths.length) throw new UsageError('нет каталога или модуля');
  if (only) { o.static = only === '--static'; o.run = only === '--run'; }
  if (baseline && writeBaseline) throw new UsageError('--baseline и --write-baseline вместе не задаются');
  if (baseline) {
    const list = readJson(baseline).issues;
    if (!Array.isArray(list)) throw new UsageError(baseline + ': не базовый список bslrun');
    o.baseline = new Set(list.map((e) => e.fingerprint));
  }
  // CI logs: a line now and then shows that a long check goes on.
  let told = Date.now();
  o.onProgress = (p) => { if (Date.now() - told > 30_000) { told = Date.now(); err('проверено ' + p.done + ' из ' + p.total); } };
  const { mockFiles, ...options } = o;
  if (mockFiles.length) options.mocks = readMocks(mockFiles, [...o.paths, ...(o.base ? [o.base] : [])]);
  const r = await checkPaths(options);
  if (writeBaseline) {
    if (r.failures.length) { for (const f of r.failures) err(f.path + ': не проверен: ' + f.message); return 2; }
    fs.writeFileSync(writeBaseline, JSON.stringify({ version: 1, issues: r.issues.map((e) => ({ fingerprint: e.fingerprint, path: e.path, method: e.method, rule: e.rule, message: e.message })) }, null, 1) + '\n');
    out('Базовый список: ' + r.issues.length + ' -> ' + writeBaseline);
    return 0;
  }
  for (const { format, file } of reports) fs.writeFileSync(file, FORMATS[format](r, VERSION));
  const shownText = text(r);
  out(quiet ? shownText.slice(shownText.lastIndexOf('\n') + 1) : shownText);
  if (r.failures.length) return 2;
  return failOn !== 'never' && r.issues.some((e) => LEVELS.indexOf(e.level) <= LEVELS.indexOf(failOn)) ? 1 : 0;
}

const QUESTION_SECONDS = 60;
const RUN_ONLY = new Set(['--arg', '--args', '--cases', '--line', '--var', '--expr']);

function parse(command, argv) {
  const o = { rest: [], args: {}, extensions: [], mockFiles: [], limits: isMainThread ? {} : { depth: 5000 } };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => { if (++i >= argv.length) throw new UsageError('нет значения у ' + a); return argv[i]; };
    if (command === 'eval' && RUN_ONLY.has(a)) throw new UsageError(a + ' доступен только для run');
    if (a === '--arg') {
      const m = /^([^=]+)=([\s\S]*)$/.exec(next());
      if (!m) throw new UsageError('--arg Имя=значение');
      let value = m[2];
      try { value = JSON.parse(m[2]); } catch { /* a string as typed */ }
      o.args[m[1].trim()] = value;
    } else if (a === '--args') Object.assign(o.args, readJson(next()));
    else if (a === '--mocks') o.mockFiles.push(next());
    else if (a === '--cases') o.cases = readJson(next());
    else if (a === '--line') { o.line = Number(next()); if (!Number.isSafeInteger(o.line) || o.line < 1) throw new UsageError('--line: номер строки с 1'); }
    else if (a === '--var') o.variable = next();
    else if (a === '--expr') o.expression = next();
    else if (a === '--base') o.base = next();
    else if (a === '--ext') o.extensions.push(next());
    else if (a === '--steps' || a === '--depth' || a === '--seconds') { const n = Number(next()); if (!Number.isSafeInteger(n) || n < 1) throw new UsageError(a + ': целое число с 1'); o.limits[a.slice(2)] = n; }
    else if (a === '--html') o.html = next();
    else if (a === '--questions') o.questions = next();
    else if (a === '--json') o.json = true;
    else if (a.startsWith('--')) throw new UsageError('неизвестный параметр ' + a);
    else o.rest.push(a);
  }
  return o;
}

const shown = (v) => (v ? (v.text != null ? v.text : v.display) : '');

function print(r, out) {
  if (r.status === 'cases') {
    for (const c of r.cases) {
      const ok = c.check ? (c.check.passed ? 'пройден' : 'НЕ ПРОЙДЕН') : c.status;
      out(c.name + ': ' + ok + (c.value && !c.error ? ' = ' + shown(c.value) : ''));
      if (!c.check && c.error) out('  ' + c.error);
      for (const f of (c.check && c.check.failures) || []) out('  ' + f);
    }
    const unchecked = r.cases.filter((c) => !c.check);
    if (unchecked.length) out('Без expect: ' + unchecked.length + ', исключений: ' + unchecked.filter((c) => c.status === 'raised').length);
    const summary = unchecked.length === r.cases.length ? 'Запусков ' + unchecked.length : 'Пройдено ' + r.passed + ', не пройдено ' + r.failed;
    out(summary + (r.coverage ? ', ветвей ' + r.coverage.covered + ' из ' + r.coverage.ways : ''));
    return;
  }
  for (const e of r.effects) out((e.kind === 'message' ? '' : e.kind === 'stored' ? '[записано в таблицы мока] ' : e.kind === 'refused' ? '[отказ] ' : e.kind === 'assumed' ? '[допущение] ' : '[не выполнено] ') + e.text + (e.conditional ? ' (по условию)' : ''));
  for (const e of r.errors) out('Ошибка, строка ' + e.line + ': ' + e.message + (e.when ? ' — при: ' + e.when.join('; ') : ''));
  if (r.error) out((r.status === 'failed' ? 'Не выполнено: ' : 'Исключение: ') + r.error);
  else if (r.status === 'not-reached') out('Строка не достигнута');
  else if (r.value && (r.kind === 'function' || r.target !== 'result')) out('= ' + shown(r.value));
  for (const t of r.not_supported || []) out('Не поддерживается: ' + t);
  if (r.truncated) out('Из базы прочитаны не все строки, результат может быть неточным: ' + r.truncated.join(', '));
  if (r.questions.length) out('Нужны ответы:');
  for (const q of r.questions) out('  ' + q.question + ' -> ' + q.answer_in);
}

function exitCode(r) {
  if (r.status === 'cases') {
    if (r.failed || r.cases.some((c) => c.status === 'failed' || (!c.check && c.status === 'raised'))) return 1;
    return r.cases.some((c) => !c.check && c.status !== 'done') ? 3 : 0;
  }
  return r.status === 'done' ? 0 : r.status === 'raised' || r.status === 'failed' ? 1 : 3;
}

function listMocks(argv, out) {
  if (argv.length > 1) throw new UsageError('лишний параметр ' + argv.at(-1));
  const folders = mockFolders([argv[0] || '.']);
  if (!folders.length) out('Папки mocks нет');
  for (const folder of folders) {
    out(folder);
    for (const name of mockNames(folder)) {
      const stat = fs.statSync(path.join(folder, name));
      out('  ' + name.replace(/\.json$/i, '') + '  ' + Math.ceil(stat.size / 1024) + ' КБ, ' + stat.mtime.toISOString().slice(0, 10));
    }
  }
  return 0;
}

export async function main(argv, out = console.log, err = console.error) {
  const [command, ...rest] = argv;
  if (!command || command === 'help' || command === '--help' || command === '-h') { out(USAGE); return command ? 0 : 2; }
  if (command === '--version') { out(VERSION); return 0; }
  try {
    if (command === 'check') return await check(rest, out, err);
    if (command === 'mocks') return listMocks(rest, out);
    if (command !== 'run' && command !== 'eval') throw new UsageError('неизвестная команда ' + command);
    const o = parse(command, rest);
    const { openModule, evaluate, run } = await import('./api.mjs');
    const place = { base: o.base, extensions: o.extensions };
    if (!o.rest.length) throw new UsageError(command === 'eval' ? 'нет выражения' : 'нет модуля');
    if (o.rest.length > (command === 'eval' ? 1 : 2)) throw new UsageError('лишний параметр ' + o.rest.at(-1));
    if (o.html && o.cases) throw new UsageError('--html показывает один запуск, не случаи');
    const mocks = readMocks(o.mockFiles, [...(command === 'run' ? [path.dirname(o.rest[0])] : []), ...(o.base ? [o.base] : []), '.']);
    o.args = fillArgs(o.args);
    // While data are missing the code may go round every way there is: what is asked by then is enough for the next pass.
    if (o.questions && !o.limits.seconds) o.limits.seconds = QUESTION_SECONDS;
    const module = command === 'eval' ? null : openModule(o.rest[0], place);
    const go = (given, needs = null) => (command === 'eval' ? evaluate(o.rest[0], { ...place, mocks: given, limits: o.limits, html: !!o.html, needs })
      : run(module, { method: o.rest[1], args: o.args, mocks: given, cases: o.cases, line: o.line, variable: o.variable, expression: o.expression, limits: o.limits, html: !!o.html, ...(needs ? { needs } : {}) }));
    let whole = null;
    const lacked = o.questions ? fillNeeds(mocks, o.args, (given, needs) => (whole = go(mocks, needs))) : null;
    const { html, ...r } = whole || go(mocks);
    const cut = cutTables(mocks);
    if (cut.length) r.truncated = cut;
    if (o.questions && lacked.needs.length && /^превышено время/.test(r.error || '')) r.error += '. Данные, которые код успел запросить, записаны в ' + o.questions + ': соберите их и повторите запуск. Время меняет --seconds';
    if (o.html) { fs.mkdirSync(path.dirname(path.resolve(o.html)), { recursive: true }); fs.writeFileSync(o.html, html); }
    if (o.questions) fs.writeFileSync(o.questions, questionsFile(r, lacked, o.mockFiles));
    if (o.json) out(JSON.stringify(r, null, 2)); else print(r, out);
    return exitCode(r);
  } catch (e) {
    err('bslrun: ' + e.message + (e instanceof UsageError ? '\nСправка: bslrun help' : ''));
    return 2;
  }
}

if (!isMainThread && workerData && workerData.bslrun) {
  const { parentPort } = await import('node:worker_threads');
  parentPort.postMessage(await main(workerData.bslrun));
} else if (isMainThread && process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const argv = process.argv.slice(2);
  // run and eval go on a thread of their own: its stack holds deep recursion of the code.
  if (argv[0] === 'run' || argv[0] === 'eval') {
    const worker = new Worker(new URL(import.meta.url), { workerData: { bslrun: argv }, resourceLimits: { stackSizeMb: 256, maxOldGenerationSizeMb: 4096 } });
    worker.on('error', (e) => { console.error('bslrun: ' + (e.code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'не хватило памяти (4 ГБ)' : e.message)); process.exitCode = 1; });
    worker.on('message', (code) => { process.exitCode = code; });
  } else process.exitCode = await main(argv);
}
