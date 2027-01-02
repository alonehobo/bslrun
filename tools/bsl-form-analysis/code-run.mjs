// A method of a module run by the analysis with the values the caller gives
// (check_code run): the method's arguments, the answers to the conditions and
// calls the analysis cannot decide, the data a form's code reads. No 1C runs:
// the interpreter (or the compiler, for a closed effect-free function) computes
// the result; what it cannot decide comes back as a question to answer in mocks
// and run again. The step before starting a slow 1C base.
import { evaluateAt, evaluateFully, moduleOf, PARAM_QUESTION, DIALOG_QUESTION } from './query-from-code.mjs';
import { LOOP_QUESTION } from './form-interpreter.mjs';
import { mockClock, mockKey, unpackMocks } from './mocks.mjs';
import { fillArgs, fillStep } from './mock-fill.mjs';

const RUN_DISPLAY = 4000;
const RUN_QUESTIONS = 40;
const runClip = (s, n = RUN_DISPLAY) => (typeof s === 'string' && s.length > n ? s.slice(0, n) + '…' : s);

// job: { rel, owner, method (name) | line (1-based, inside the method; one method of the
//        module needs neither), variable (its value at line instead of the result),
//        expression (a text of line), args: { Параметр: value },
//        mocks: { conditions, values, data, objects, options, roles, environment, … },
//        shift (lines put before the caller's text: wrapFragment) }
// Values: number, boolean, null (Неопределено), "дд.ММ.гггг[ чч:мм:сс]" or { date } — a date,
// "Справочник.X.Метка" — a reference, "<пусто>" / "<заполнено>", arrays and objects —
// Массив and Структура, { $qfcTyped: 'string', value } — a string as it is, { $qfcTyped: 'map',
// value: [[key, value], …] } — Соответствие, { $qfcTyped: 'table', rows } — ТаблицаЗначений (mockValue).
// -> { method, line, target, status, value, engine, questions, errors, effects, … }
//    status: done — the value is computed and nothing is left to answer; needs-answers —
//    questions decide the value or an effect; raised — the code raises an exception (error);
//    not-reached — the line is not reached with these answers; failed — the analysis
//    could not run the method (error).
// expect: what the run must give (checkRun); its verdict is check: { passed, failures }.
// cases: [{ name, args, mocks, expect }] — the method run once per case (runCases).
// coverage: true — the branches the run took (coverage); cases ask it unless false.
export function runMethod(index, job) {
  if (job.cases != null) return runCases(index, job);
  const r = runOne(index, job);
  if (job.expect != null) r.check = checkRun(r, job.expect);
  if (r.coverage) r.coverage = coverageReport([r.coverage]);
  return r;
}

function runOne(index, job) {
  const { rel, owner = '' } = job;
  const shift = job.shift || 0;
  const mod = moduleOf(index, rel);
  if (!mod) throw new Error('Модуль не поддерживается для запуска: ' + rel);
  const parsed = owner ? mod.exts.find((x) => x.owner === owner) : mod.base;
  if (!parsed) throw new Error('Нет текста модуля: ' + rel);
  const methods = [...parsed.methods.values()];
  let method = null;
  if (job.method) {
    method = parsed.methods.get(String(job.method).toLowerCase()) || null;
    if (!method) throw new Error('Метод «' + job.method + '» не найден в модуле. Есть: ' + methods.map((m) => m.name).slice(0, 60).join(', '));
  }
  const at = Number.isSafeInteger(job.line) && job.line > 0 ? job.line + shift : 0;
  if (at) {
    const holder = methods.find((m) => m.line <= at && at <= (m.endLine || m.line));
    if (!holder) throw new Error('Строка ' + (at - shift) + ' не внутри процедуры или функции');
    if (method && holder !== method) throw new Error('Строка ' + (at - shift) + ' в методе ' + holder.name + ', не в ' + method.name);
    method = holder;
  }
  // One method (a function given as code, statements wrapped in their procedure): that one.
  if (!method && methods.length === 1) method = methods[0];
  if (!method) throw new Error('Укажите method (имя процедуры или функции) или line внутри неё. Есть: ' + methods.map((m) => m.name).slice(0, 60).join(', '));
  if ((job.variable || job.expression) && !at) throw new Error('variable и expression вычисляются в строке: укажите line');
  if (method.parseError) throw new Error('Метод ' + method.name + ' не разобран: ' + method.parseError);

  const given = job.mocks && typeof job.mocks === 'object' ? job.mocks : {};
  const values = { ...(given.values || {}) };
  const params = new Map(method.params.map((p) => [p.lname, p.name]));
  for (const [name, value] of Object.entries(job.args || {})) {
    const p = params.get(name.toLowerCase());
    if (!p) throw new Error('У метода ' + method.name + ' нет параметра «' + name + '». Параметры: ' + (method.params.map((x) => x.name).join(', ') || 'нет'));
    // An argument as the data set spells it: "Справочник.X.Метка" a reference, "дд.ММ.гггг" a date.
    values[PARAM_QUESTION + p] = typeof value === 'string' ? { $qfcTyped: 'ref', value } : value;
  }
  // No tables given: the queries run over tables made up with the simplest values (run.generate false: asked instead).
  const generate = !given.tables && job.generate !== false;
  // The clock: the mocks' or this computer's (a run is repeatable with mocks.now).
  const mocks = { ...given, values, now: given.now ?? Date.now(), ...(generate ? { generate: { rows: job.rows || 1 } } : {}) };
  if (given.now != null && !mockClock(given.now)) throw new Error('now: дата «ДД.ММ.ГГГГ чч:мм:сс» или «ГГГГ-ММ-ДДTчч:мм:сс+03:00», получено ' + JSON.stringify(given.now));
  const variable = job.variable || '';
  const expression = job.expression || '';
  const r = evaluateAt(index, { rel, owner, line: at || method.line, variable: expression ? '' : variable, expression, mocks, executionInfo: true, effects: true, allQuestions: true, coverage: !!job.coverage, ...(job.view ? { view: job.view } : {}), ...(job.needs ? { needs: job.needs } : {}),
    // limits { steps, depth }: a run in full, held by these alone.
    ...(job.limits ? { budget: { full: true, maxSteps: job.limits.steps, maxDepth: job.limits.depth, maxKept: 100_000_000, ...(job.limits.seconds ? { seconds: job.limits.seconds, deadline: job.limits.deadline || Date.now() + job.limits.seconds * 1000 } : {}) } } : {}) });

  const questions = [];
  const seen = new Set();
  const ask = (question, kind, extra) => {
    if (seen.has(question) || questions.length >= RUN_QUESTIONS) return;
    seen.add(question);
    questions.push({ question, kind, ...extra });
  };
  const own = new Set([...r.conditions, ...r.values]);
  // The data the run lacks go first: many of the other questions come of them.
  // A query over mocks.tables that lacked a table, a field or a parameter: given in mocks.tables (or the query's parameter).
  // A file or a response of HTTP the mocks do not give.
  const outside = (g) => g.kind === 'file' || g.kind === 'http';
  for (const g of (r.queryGaps || []).filter(outside)) ask((g.kind === 'file' ? 'Файл: ' : 'Ответ HTTP: ') + g.name, g.kind, { answer_in: g.kind === 'file' ? 'mocks.files' : 'mocks.http', name: g.name, own: true });
  for (const g of (r.queryGaps || []).filter((x) => !outside(x))) ask((g.kind === 'row' ? 'Строка таблицы данных: ' : g.kind === 'table' ? 'Таблица запроса: ' : g.kind === 'param' ? 'Параметр запроса: &' : g.kind === 'order' ? 'Порядок видов в базе: ' : 'Поле запроса: ') + g.name, 'query-' + g.kind,
    { answer_in: g.kind === 'param' ? 'Запрос.УстановитьПараметр в коде' : g.kind === 'order' ? 'mocks.typeOrder' : 'mocks.tables', name: g.name, own: true });
  for (const c of [...r.conditions, ...r.otherConditions]) ask(c, 'condition', { answer_in: 'mocks.conditions', answer: 'true | false', own: own.has(c) });
  // A dialog the mocks answer is not asked again.
  const replied = new Set(Object.keys(values).map(mockKey));
  const dialogs = (r.dialogs || []).filter((d) => !replied.has(mockKey(d.question)));
  for (const d of dialogs) ask(d.question, 'dialog', { answer_in: 'mocks.values', text: runClip(d.text, 300), variants: (d.variants || []).map((v) => v.value), own: !!d.own });
  for (const v of [...r.values, ...r.otherValues]) {
    if (v.startsWith(PARAM_QUESTION)) ask(v, 'param', { answer_in: 'args', name: v.slice(PARAM_QUESTION.length), own: true });
    else if (v.startsWith(LOOP_QUESTION)) ask(v, 'loop', { answer_in: 'mocks.values', answer: 'число проходов', own: own.has(v) });
    else if (v.startsWith(DIALOG_QUESTION)) ask(v, 'dialog', { answer_in: 'mocks.values', own: own.has(v) });
    else ask(v, 'value', { answer_in: 'mocks.values', value_kind: (r.valueKinds || {})[v] || 'any', own: own.has(v) });
  }
  for (const x of r.notComputed || []) ask(x.name, 'value', { answer_in: x.kind === 'data' ? 'mocks.data' : x.kind === 'call' ? 'mocks.calls' : 'mocks.values', value_kind: 'any', own: true });
  const total = new Set([...r.conditions, ...r.otherConditions, ...r.values, ...r.otherValues, ...dialogs.map((d) => d.question), ...(r.notComputed || []).map((x) => x.name)]).size + (r.queryGaps || []).length;

  // Lines of the caller's text: those of the module run, less the lines put before it.
  const back = (n) => (shift && n > shift ? n - shift : n);
  const ownTag = String(parsed.name || '').replace(/\/Ext\/.*$/, '').replace(/^CommonModules\//, '');
  const backAt = (s) => (shift && typeof s === 'string' ? s.replace(/^(.*):(\d+)$/, (m, src, n) => (src === ownTag ? src + ':' + back(+n) : m)) : s);
  const backText = (s) => (shift && typeof s === 'string' ? s.replace(/\((\d+)\)\}/g, (m, n) => '(' + back(+n) + ')}') : s);
  const raised = r.error && !r.incomplete;
  const status = r.error && r.incomplete ? 'failed' : raised ? 'raised' : !r.found ? 'not-reached'
    : (r.kind === 'unknown' || r.partial || (r.notComputed || []).length || questions.length) ? 'needs-answers' : 'done';
  const errors = (r.errors || []).map((e) => ({ line: e.path === parsed.name ? back(e.line) : e.line, method: e.method || '', module: e.module || '', message: e.message,
    ...(e.conds && e.conds.length ? { when: e.conds } : {}), ...(e.handled ? { handled: true } : {}), ...(e.warning ? { warning: true } : {}) }));
  return {
    method: method.name,
    line: shift && method.line <= shift ? null : back(method.line),
    kind: method.isFunc ? 'function' : 'procedure',
    target: expression ? 'expression' : variable ? 'variable' : 'result',
    ...(expression ? { expression } : {}), ...(variable ? { variable } : {}), ...(at ? { at: at - shift } : {}),
    status,
    ...(status === 'raised' || status === 'failed' ? { error: backText(r.error) } : {}),
    value: r.found ? { kind: r.kind, display: runClip(r.display || ''), ...(r.text != null ? { text: runClip(r.text, job.textLimit || RUN_DISPLAY) } : {}), ...(r.partial ? { partial: true } : {}) } : null,
    ...(job.view ? { view: r.view } : {}),
    engine: r.execution ? r.execution.engine : 'interpreter',
    ...(r.execution && r.execution.reason && r.execution.engine !== 'compiled' ? { engine_reason: r.execution.reason } : {}),
    ...(r.unsupported && r.unsupported.length ? { not_supported: r.unsupported } : {}),
    questions,
    ...(total > questions.length ? { questions_more: total - questions.length } : {}),
    answered: r.answered || [],
    ...(r.resolved && r.resolved.length ? { args_from_calls: r.resolved.map((x) => ({ question: x.question, from: x.from, display: runClip(x.display || '', 300) })) } : {}),
    ...(r.reachedBy && r.reachedBy.length ? { reached_by: r.reachedBy } : {}),
    ...(r.deadAfter ? { dead_after: back(r.deadAfter) } : {}),
    ...(r.generatedTables && Object.keys(r.generatedTables).length ? { generated_tables: r.generatedTables } : {}),
    errors,
    effects: (r.effects || []).map((x) => ({ ...x, at: backAt(x.at), text: runClip(x.text, 1000) })),
    notes: (r.notes || []).slice(0, 20),
    // The branches of the module run (not of the modules it calls), in the caller's lines.
    ...(r.coverage ? { coverage: r.coverage.filter((e) => e.path === parsed.name && !(shift && e.line <= shift)).map((e) => ({ ...e, line: back(e.line) })) } : {}),
  };
}

// expect: what a run must give. kind — the value's type (Строка, Число, Дата, Булево, Неопределено,
// Null or str, num, date, bool, undef, null, ref…); value — a number, a boolean, null, a string (the
// text of a string, else the value as shown; "дд.ММ.гггг" — a date at midnight); status; error — a part
// of the exception's text (the run must raise); errors — false: no error of the platform; effects —
// parts of texts each of which some action must hold (["Принято"]); [] — no action at all.
const EXPECT_KINDS = { 'строка': 'str', 'string': 'str', 'число': 'num', 'number': 'num', 'дата': 'date', 'date': 'date',
  'булево': 'bool', 'boolean': 'bool', 'неопределено': 'undef', 'undefined': 'undef', 'null': 'null' };
const EXPECT_KEYS = new Set(['status', 'kind', 'value', 'error', 'errors', 'effects']);
const expectNumber = (s) => Number(String(s).replace(/[\s ]/g, '').replace(',', '.'));
const expectDate = (s) => String(s).trim().replace(/^(\d{2}\.\d{2}\.\d{4})$/, '$1 0:00:00').replace(/ 0(\d):/, ' $1:');
export function checkRun(r, expect) {
  if (!expect || typeof expect !== 'object' || Array.isArray(expect)) throw new Error('expect: объект { status, kind, value, error, errors, effects }');
  for (const k of Object.keys(expect)) if (!EXPECT_KEYS.has(k)) throw new Error('expect: нет ключа «' + k + '». Есть: ' + [...EXPECT_KEYS].join(', '));
  const failures = [];
  const v = r.value;
  const shown = v ? (v.text != null ? '"' + v.text + '"' : v.display) + ' (' + v.kind + ')' : 'нет значения';
  const status = expect.status || (expect.error != null ? 'raised' : null);
  if (status && r.status !== status) failures.push('статус ' + r.status + ', ожидался ' + status + (r.error ? ': ' + r.error : ''));
  if (expect.error != null && !String(r.error || '').toLowerCase().includes(String(expect.error).toLowerCase()))
    failures.push('исключение «' + (r.error || 'нет') + '» не содержит «' + expect.error + '»');
  if (expect.kind != null) {
    const want = EXPECT_KINDS[String(expect.kind).toLowerCase()] || String(expect.kind);
    if (!v || v.kind !== want) failures.push('тип ' + (v ? v.kind : 'нет значения') + ', ожидался ' + want + ' — значение ' + shown);
  }
  if ('value' in expect) {
    const e = expect.value;
    const ok = !v ? false
      : e === null ? v.kind === 'undef' || v.kind === 'null'
      : typeof e === 'boolean' ? v.kind === 'bool' && v.display === (e ? 'Истина' : 'Ложь')
      : typeof e === 'number' ? v.kind === 'num' && expectNumber(v.display) === e
      : v.kind === 'str' ? v.text === String(e)
      : v.kind === 'date' ? expectDate(v.display) === expectDate(e)
      : v.display === String(e);
    if (!ok) failures.push('значение ' + shown + ', ожидалось ' + JSON.stringify(e));
  }
  if (expect.errors === false || expect.errors === 0) {
    const real = (r.errors || []).filter((x) => !x.handled && !x.warning);
    if (real.length) failures.push('ошибки выполнения: ' + real.map((x) => 'строка ' + x.line + ': ' + x.message).join('; '));
  }
  if (Array.isArray(expect.effects)) {
    const texts = (r.effects || []).filter((x) => x.kind !== 'assumed').map((x) => String(x.text || ''));
    if (!expect.effects.length && texts.length) failures.push('действия не ожидались: ' + texts.join('; '));
    for (const part of expect.effects) if (!texts.some((t) => t.toLowerCase().includes(String(part).toLowerCase())))
      failures.push('нет действия с «' + part + '»' + (texts.length ? ' (есть: ' + texts.join('; ') + ')' : ''));
  }
  // An answer the run still needs: a pass is not proven, a failure may be of the answers missing.
  if (r.status === 'needs-answers' && !expect.status) failures.unshift('нужны ответы (' + (r.questions || []).length + '): результат не окончательный');
  return { passed: !failures.length, failures };
}

// The ways each branch of the module went over the runs: true and false both are covered;
// fork — the condition was not decided (both ways run under assumptions, not proven by data).
export function coverageReport(runs) {
  const by = new Map();
  for (const list of runs) for (const e of list || []) {
    const key = e.line + '|' + e.text;
    const was = by.get(key) || { line: e.line, method: e.method, text: e.text, ways: new Set() };
    for (const w of e.ways) was.ways.add(w);
    by.set(key, was);
  }
  const branches = [...by.values()].sort((a, b) => a.line - b.line).map((e) => {
    const missing = ['true', 'false'].filter((w) => !e.ways.has(w));
    return { line: e.line, method: e.method, text: e.text, ways: [...e.ways], ...(missing.length ? { missing } : {}) };
  });
  const ways = branches.length * 2;
  const covered = branches.reduce((n, b) => n + 2 - (b.missing ? b.missing.length : 0), 0);
  return { branches, covered, ways };
}

// cases: the method run once per case; run's own args, mocks and expect are shared, a case's are
// laid over them (args and each section of mocks by key). -> { status: 'cases', cases, passed, failed, coverage }.
const RUN_MAX_CASES = 30;
// Each section of the second data set over that of the first, by key: a table given again replaces the table.
function mergeMocks(a, b) {
  a = unpackMocks(a); b = unpackMocks(b);
  const out = { ...(a || {}) };
  for (const [k, v] of Object.entries(b || {})) out[k] = v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k]) ? { ...out[k], ...v } : v;
  return out;
}

/** How far a run asked of the MCP goes: run.limits over these; a wrong one is refused. */
export const HOST_LIMITS = { steps: { value: 100_000_000, max: 2_000_000_000 }, depth: { value: 300, max: 2000 }, seconds: { value: 45, max: 240 } };
export function hostLimits(given) {
  if (given != null && (typeof given !== 'object' || Array.isArray(given))) throw new Error('limits: { steps, depth, seconds }');
  for (const k of Object.keys(given || {})) if (!HOST_LIMITS[k]) throw new Error('limits: нет предела «' + k + '». Есть: ' + Object.keys(HOST_LIMITS).join(', '));
  return Object.fromEntries(Object.entries(HOST_LIMITS).map(([k, { value, max }]) => {
    const n = given && given[k] != null ? given[k] : value;
    if (!Number.isSafeInteger(n) || n < 1 || n > max) throw new Error('limits.' + k + ': целое число от 1 до ' + max.toLocaleString('ru-RU'));
    return [k, n];
  }));
}
/** A run asked of the MCP: limits as given within its bounds, mocks over those of the file (mocks_base, read by the host). */
export function hostRun(index, job) {
  const { mocks_base: base, mocks_file: file, limits: given, fill, fill_state: state, fill_answer: answer, ...rest } = job;
  if (base != null && (typeof base !== 'object' || Array.isArray(base))) throw new Error('mocks_file: в файле не объект JSON с данными: { "tables": {…}, "values": {…} }');
  const limits = hostLimits(given);
  limits.deadline = Date.now() + limits.seconds * 1000;
  const hint = (r) => {
    const m = r && r.error && /^(?:превышен предел шагов|(превышено время)|(вложенность вызовов))/.exec(r.error);
    if (m) r.error += '. Предел меняет run.limits.' + (m[1] ? 'seconds' : m[2] ? 'depth' : 'steps') + ' (не больше ' + HOST_LIMITS[m[1] ? 'seconds' : m[2] ? 'depth' : 'steps'].max.toLocaleString('ru-RU') + ')';
    return r;
  };
  // fill: one step of filling the mocks from a base (mock-fill.mjs); the host reads what the step asks and calls again.
  if (fill != null) {
    if (rest.cases) throw new Error('fill наполняет мок одним запуском: cases запустите потом, с готовым mocks_file');
    rest.args = fillArgs(rest.args);
    return { fill: fillStep({ fill, base, args: rest.args, mocks: rest.mocks, run: (mocks, needs) => hint(runMethod(index, { ...rest, limits, needs, mocks: mergeMocks(mocks, rest.mocks) })) }, { state, answer }) };
  }
  const r = runMethod(index, { ...rest, limits, ...(base ? { mocks: mergeMocks(base, rest.mocks) } : {}) });
  if (r.status === 'cases') r.cases.forEach(hint);
  return hint(r);
}
/** «Вычислить выражение» over the mocks read from a base; job.fill: one step of filling them (mock-fill.mjs) instead. */
export function evaluateFilled(index, job) {
  const { mocks_base: base = null, fill, fill_state: state, fill_answer: answer, mocks: own, ...rest } = job;
  const run = (mocks, needs) => evaluateFully(index, { ...rest, needs, mocks: mergeMocks(mocks, own || {}) });
  return fill ? { fill: fillStep({ fill, base, args: (own && own.values) || {}, mocks: own, run }, { state, answer }) } : run(base, null);
}
function runCases(index, job) {
  if (!Array.isArray(job.cases) || !job.cases.length) throw new Error('cases: непустой массив [{ name, args, mocks, expect }]');
  if (job.cases.length > RUN_MAX_CASES) throw new Error('cases: не больше ' + RUN_MAX_CASES + ' случаев за вызов');
  const { cases: list, expect: shared, ...common } = job;
  const coverage = job.coverage !== false;
  const results = [];
  const covers = [];
  let first = null;
  for (let i = 0; i < list.length; i++) {
    const c = list[i] || {};
    const name = c.name || 'случай ' + (i + 1);
    const expect = c.expect != null ? { ...(shared || {}), ...c.expect } : shared;
    let r;
    try {
      r = runOne(index, { ...common, args: { ...(common.args || {}), ...(c.args || {}) }, mocks: mergeMocks(common.mocks, c.mocks), coverage });
    } catch (e) {
      // A wrong method or parameter name is the same for every case: refused as one run is.
      if (i === 0) throw e;
      results.push({ name, status: 'failed', error: e.message, ...(expect ? { check: { passed: false, failures: [e.message] } } : {}) });
      continue;
    }
    if (!first) first = r;
    if (r.coverage) covers.push(r.coverage);
    results.push({
      name, status: r.status, value: r.value, engine: r.engine,
      ...(r.error ? { error: r.error } : {}),
      ...(r.questions.length ? { questions: r.questions.slice(0, 10) } : {}),
      ...(r.questions.length > 10 || r.questions_more ? { questions_more: Math.max(0, r.questions.length - 10) + (r.questions_more || 0) } : {}),
      ...(r.errors.length ? { errors: r.errors } : {}),
      ...(r.effects.length ? { effects: r.effects } : {}),
      ...(r.generated_tables ? { generated_tables: r.generated_tables } : {}),
      ...(expect ? { check: checkRun(r, expect) } : {}),
    });
  }
  const checked = results.filter((x) => x.check);
  return {
    method: first ? first.method : '', line: first ? first.line : null, kind: first ? first.kind : '', target: first ? first.target : 'result',
    status: 'cases',
    cases: results,
    passed: checked.filter((x) => x.check.passed).length,
    failed: checked.filter((x) => !x.check.passed).length,
    ...(coverage ? { coverage: coverageReport(covers) } : {}),
  };
}
